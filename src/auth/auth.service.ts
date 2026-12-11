import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger,
  NotFoundException, UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, Role } from '@prisma/client';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { OTP_TTL_SEC, OTP_RESEND_ALERT_SEC } from '../common/constants';
import { normalizeIndianMobile } from '../common/phone.util';
import { NotificationsService } from '../notifications/notifications.service';
import { OtpService } from '../otp/otp.service';
import { PrismaService } from '../prisma/prisma.service';
import { FirebaseService } from './firebase.service';

// TODO: move to the Setting table when pricing is configurable.
const DEFAULT_PRICE_PER_CAN_PAISE = 2000;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  // Wrong admin codes per phone number (kept in memory: fine for a single server).
  private readonly adminFails = new Map<string, { count: number; lockedUntil: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly firebase: FirebaseService,
    private readonly otp: OtpService,
    private readonly notifications: NotificationsService,
  ) {
    if (this.otpPolicy() && this.config.get('NODE_ENV') === 'production') {
      this.logger.warn(
        'STATIC OTP LOGIN IS ACTIVE IN PRODUCTION. Anyone who knows the code can log in as any allowed number. ' +
          'Remove STATIC_OTP_ENABLED now that the admin OTP flow is available.',
      );
    }
  }

  // ---------- manual OTP (admin relays the code) ----------

  /**
   * Asks for an OTP. Every number gets the same answer, so the response never reveals whether the
   * number is registered or is the admin. An admin does not get a code: the admin uses ADMIN_LOGIN_CODE.
   */
  async requestOtp(mobileNumber: string) {
    const mobile = normalizeIndianMobile(mobileNumber);
    if (!mobile) throw new BadRequestException('Invalid mobile number');

    const user = await this.prisma.user.findUnique({ where: { mobileNumber: mobile }, select: { role: true } });
    if (user?.role !== Role.ADMIN) await this.otp.request(mobile);

    return { ok: true, expiresInSec: OTP_TTL_SEC, resendAfterSec: OTP_RESEND_ALERT_SEC };
  }

  async verifyOtpLogin(mobileNumber: string, otp: string, name?: string, role?: Role) {
    const mobile = normalizeIndianMobile(mobileNumber);
    if (!mobile) throw new BadRequestException('Invalid mobile number');

    const user = await this.prisma.user.findUnique({ where: { mobileNumber: mobile }, select: { role: true } });
    if (user?.role === Role.ADMIN) {
      this.checkAdminCode(mobile, otp);
      return this.loginOrRegister(mobile);
    }

    const requestId = await this.otp.check(mobile, otp);
    if (!requestId) throw new UnauthorizedException('Invalid or expired OTP');

    // A new user still has to send a name and a role: that attempt throws REGISTRATION_REQUIRED and the OTP stays valid.
    const session = await this.loginOrRegister(mobile, name, role);
    await this.otp.consume(requestId);
    return session;
  }

  private checkAdminCode(mobile: string, code: string) {
    const now = Date.now();
    let state = this.adminFails.get(mobile);
    if (state && state.lockedUntil && state.lockedUntil <= now) {
      this.adminFails.delete(mobile);
      state = undefined;
    }
    if (state && state.lockedUntil > now) {
      throw new HttpException('Too many wrong codes. Try again in a few minutes.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const expected = this.config.get<string>('ADMIN_LOGIN_CODE');
    if (!expected || !safeEqual(expected, code)) {
      const count = (state?.count ?? 0) + 1;
      this.adminFails.set(mobile, { count, lockedUntil: count >= 5 ? now + 15 * 60_000 : 0 });
      throw new UnauthorizedException('Invalid or expired OTP');
    }
    this.adminFails.delete(mobile);
  }

  // ---------- older login paths (Firebase, and the temporary fixed OTP) ----------

  async loginWithFirebase(idToken: string, name?: string, role?: Role) {
    const phone = await this.firebase.verifyPhone(idToken);
    const mobile = normalizeIndianMobile(phone);
    if (!mobile) throw new BadRequestException('Only Indian mobile numbers are supported');
    return this.loginOrRegister(mobile, name, role);
  }

  /**
   * Which fixed-OTP login (if any) is allowed right now.
   * - Local dev: DEV_OTP_ENABLED (never honoured in production).
   * - Temporary, also in production: STATIC_OTP_ENABLED + STATIC_OTP_CODE (optionally limited to STATIC_OTP_ALLOWED_NUMBERS).
   * The app no longer uses it; switch STATIC_OTP_ENABLED off.
   */
  private otpPolicy(): { code: string; allowed: Set<string> | null } | null {
    const isProd = this.config.get('NODE_ENV') === 'production';
    if (!isProd && this.config.get('DEV_OTP_ENABLED') === 'true') {
      return { code: this.config.get<string>('DEV_OTP_CODE') ?? '123456', allowed: null };
    }
    if (this.config.get('STATIC_OTP_ENABLED') === 'true') {
      const code = this.config.get<string>('STATIC_OTP_CODE');
      if (!code) return null;
      const list = (this.config.get<string>('STATIC_OTP_ALLOWED_NUMBERS') ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => normalizeIndianMobile(x))
        .filter((x): x is string => !!x);
      return { code, allowed: list.length ? new Set(list) : null };
    }
    return null;
  }

  async loginWithDevOtp(mobileNumber: string, otp: string, name?: string, role?: Role) {
    const policy = this.otpPolicy();
    if (!policy) throw new NotFoundException(); // endpoint does not exist when no fixed-OTP mode is on

    if (!safeEqual(policy.code, otp)) throw new UnauthorizedException('Invalid OTP');

    const mobile = normalizeIndianMobile(mobileNumber);
    if (!mobile) throw new BadRequestException('Invalid mobile number');

    // Same message as a wrong code, so the allowlist is not revealed.
    if (policy.allowed && !policy.allowed.has(mobile)) throw new UnauthorizedException('Invalid OTP');

    // The fixed OTP must never open an admin account.
    const existing = await this.prisma.user.findUnique({ where: { mobileNumber: mobile }, select: { role: true } });
    if (existing?.role === Role.ADMIN) throw new UnauthorizedException('Invalid OTP');

    return this.loginOrRegister(mobile, name, role);
  }

  // ---------- shared ----------

  private async loginOrRegister(mobileNumber: string, name?: string, role?: Role) {
    const existing = await this.prisma.user.findUnique({ where: { mobileNumber } });

    if (existing) {
      // The role is fixed at registration. A different requested role is rejected, never applied.
      if (role && role !== existing.role) {
        throw new ConflictException(`This number is already registered as a ${existing.role.toLowerCase()}`);
      }
      return this.buildSession(existing);
    }

    // Nobody can register as admin through the API, whatever the request says.
    if (role === Role.ADMIN) throw new ForbiddenException('Invalid role');

    if (!name || !role) {
      throw new NotFoundException({ code: 'REGISTRATION_REQUIRED', message: 'Name and role are required to register' });
    }

    try {
      const user = await this.prisma.user.create({
        data: {
          name: name.trim(),
          mobileNumber,
          role,
          ...(role === Role.VENDOR
            ? { vendorProfile: { create: { pricePerCanPaise: DEFAULT_PRICE_PER_CAN_PAISE } } }
            : {}),
        },
      });

      // Ring the admin: a vendor needs approval, so that one uses the loud channel.
      void this.notifications.notifyAdmins({
        title: role === Role.VENDOR ? 'New vendor needs approval' : 'New customer registered',
        body: `${user.name} · ${user.mobileNumber}`,
        channel: role === Role.VENDOR ? 'offers' : 'orders',
        data: { type: 'ADMIN_NEW_USER', userId: user.id },
      });
      return this.buildSession(user);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('Number already registered, please log in again');
      }
      throw e;
    }
  }

  // ---------- tokens ----------

  private async buildSession(user: { id: string; name: string; mobileNumber: string; role: Role }) {
    const tokens = await this.issueTokens(user.id);
    return { ...tokens, user: { id: user.id, name: user.name, mobileNumber: user.mobileNumber, role: user.role } };
  }

  private async issueTokens(userId: string) {
    const accessToken = await this.jwt.signAsync(
      { sub: userId },
      {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: this.config.get<string>('ACCESS_TOKEN_TTL') ?? '15m',
      },
    );

    const refreshToken = randomBytes(48).toString('hex');
    const days = Number(this.config.get('REFRESH_TOKEN_TTL_DAYS') ?? 30);
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
      },
    });
    return { accessToken, refreshToken };
  }

  async refresh(rawToken: string) {
    const rec = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(rawToken) } });
    if (!rec) throw new UnauthorizedException();

    if (rec.revokedAt) {
      // A rotated token was presented again: possible theft. Revoke every session of this user.
      await this.prisma.refreshToken.updateMany({
        where: { userId: rec.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException();
    }
    if (rec.expiresAt < new Date()) throw new UnauthorizedException();

    // Atomic rotation: only one concurrent request can consume the token.
    const consumed = await this.prisma.refreshToken.updateMany({
      where: { id: rec.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (consumed.count !== 1) throw new UnauthorizedException();

    const user = await this.prisma.user.findUnique({ where: { id: rec.userId } });
    if (!user) throw new UnauthorizedException();
    return this.issueTokens(user.id);
  }

  async logout(rawToken: string) {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: sha256(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }
}

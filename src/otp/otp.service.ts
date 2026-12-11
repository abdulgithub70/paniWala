import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { randomInt, timingSafeEqual } from 'crypto';
import {
  OTP_MAX_ATTEMPTS, OTP_MAX_PER_HOUR, OTP_RESEND_ALERT_SEC, OTP_TTL_SEC,
} from '../common/constants';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Manual OTP relay. The backend creates a random code and rings the admin; the admin sends the code to
 * the user by WhatsApp or SMS from the admin screen. No paid SMS service is involved.
 */
@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationsService) {}

  /**
   * Creates a code for this number, or reuses the one that is still valid.
   * Asking again after OTP_RESEND_ALERT_SEC keeps the same code but rings the admin once more.
   */
  async request(mobileNumber: string): Promise<void> {
    const now = new Date();
    const lastHour = new Date(now.getTime() - 60 * 60 * 1000);

    const recent = await this.prisma.otpRequest.findMany({
      where: { mobileNumber, createdAt: { gte: lastHour } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, expiresAt: true, consumedAt: true },
    });
    const active = recent.find((r) => !r.consumedAt && r.expiresAt > now);

    if (active) {
      const ageSec = (now.getTime() - active.createdAt.getTime()) / 1000;
      if (ageSec >= OTP_RESEND_ALERT_SEC) this.alertAdmins(mobileNumber, active.id, true);
      return;
    }

    if (recent.length >= OTP_MAX_PER_HOUR) {
      throw new HttpException('Too many OTP requests. Please try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const created = await this.prisma.otpRequest.create({
      data: {
        mobileNumber,
        code: String(randomInt(100000, 1_000_000)),
        expiresAt: new Date(now.getTime() + OTP_TTL_SEC * 1000),
      },
      select: { id: true },
    });
    this.alertAdmins(mobileNumber, created.id, false);
  }

  /** The code itself is never put in a push message: the admin opens the app to read it. */
  private alertAdmins(mobileNumber: string, requestId: string, again: boolean) {
    void this.notifications.notifyAdmins({
      title: again ? 'OTP requested again' : 'New OTP request',
      body: `${mobileNumber} is waiting for an OTP. Open the admin screen.`,
      channel: 'offers', // the loud ringing channel
      ttlSec: OTP_TTL_SEC,
      data: { type: 'ADMIN_OTP_REQUEST', requestId },
    });
  }

  /**
   * Returns the id of the request if the code is right, otherwise null.
   * Does NOT use the code up: the caller calls consume() once the login really succeeded
   * (a new user still has to give a name and a role after the OTP).
   */
  async check(mobileNumber: string, code: string): Promise<string | null> {
    const now = new Date();
    const req = await this.prisma.otpRequest.findFirst({
      where: { mobileNumber, consumedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
    });
    if (!req) return null;

    if (!safeEqual(req.code, code)) {
      const attempts = req.attempts + 1;
      await this.prisma.otpRequest.update({
        where: { id: req.id },
        data: attempts >= OTP_MAX_ATTEMPTS ? { attempts, consumedAt: now } : { attempts },
      });
      return null;
    }
    return req.id;
  }

  async consume(id: string): Promise<void> {
    await this.prisma.otpRequest.updateMany({ where: { id, consumedAt: null }, data: { consumedAt: new Date() } });
  }

  // ---- for the admin screen ----
  listActive() {
    return this.prisma.otpRequest.findMany({
      where: { consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, mobileNumber: true, code: true, createdAt: true, expiresAt: true, sentAt: true },
    });
  }

  async markSent(id: string) {
    const res = await this.prisma.otpRequest.updateMany({ where: { id, sentAt: null }, data: { sentAt: new Date() } });
    return { ok: true, updated: res.count };
  }

  @Cron(CronExpression.EVERY_HOUR)
  async cleanup() {
    try {
      const old = new Date(Date.now() - 24 * 60 * 60 * 1000);
      await this.prisma.otpRequest.deleteMany({ where: { createdAt: { lt: old } } });
    } catch (e) {
      this.logger.error('OTP cleanup failed', e instanceof Error ? e.message : String(e));
    }
  }
}

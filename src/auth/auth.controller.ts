import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { DevAuthDto, FirebaseAuthDto, OtpRequestDto, OtpVerifyDto, RefreshDto } from './dto/auth.dto';

@Throttle({ default: { limit: 10, ttl: 60_000 } })
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Step 1 of login: the admin is alerted and sends the code by WhatsApp or SMS. */
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('otp/request')
  requestOtp(@Body() dto: OtpRequestDto) {
    return this.auth.requestOtp(dto.mobileNumber);
  }

  /** Step 2: the user types the code. A new user sends name and role together with it. */
  @HttpCode(200)
  @Post('otp/verify')
  verifyOtp(@Body() dto: OtpVerifyDto) {
    return this.auth.verifyOtpLogin(dto.mobileNumber, dto.otp, dto.name, dto.role);
  }

  @HttpCode(200)
  @Post('firebase')
  firebase(@Body() dto: FirebaseAuthDto) {
    return this.auth.loginWithFirebase(dto.idToken, dto.name, dto.role);
  }

  /** Temporary fixed-OTP login. Returns 404 unless a fixed OTP mode is switched on. */
  @HttpCode(200)
  @Post('dev')
  dev(@Body() dto: DevAuthDto) {
    return this.auth.loginWithDevOtp(dto.mobileNumber, dto.otp, dto.name, dto.role);
  }

  @HttpCode(200)
  @Post('refresh')
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @HttpCode(200)
  @Post('logout')
  logout(@Body() dto: RefreshDto) {
    return this.auth.logout(dto.refreshToken);
  }
}

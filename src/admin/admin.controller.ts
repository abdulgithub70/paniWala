import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { OtpService } from '../otp/otp.service';
import { AdminService } from './admin.service';
import { UsersQueryDto, VendorsQueryDto, VendorStatusBodyDto } from './dto/admin.dto';

/** Everything here needs a logged-in user whose role is ADMIN in the database (the guard reads it from the DB). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService, private readonly otp: OtpService) {}

  @Get('summary')
  summary() {
    return this.admin.summary();
  }

  @Get('users')
  users(@Query() q: UsersQueryDto) {
    return this.admin.users(q.role, q.q);
  }

  @Get('vendors')
  vendors(@Query() q: VendorsQueryDto) {
    return this.admin.vendors(q.status);
  }

  @HttpCode(200)
  @Post('vendors/:userId/status')
  setVendorStatus(@Param('userId', ParseUUIDPipe) userId: string, @Body() dto: VendorStatusBodyDto) {
    return this.admin.setVendorStatus(userId, dto.status);
  }

  /** Active OTP codes with the phone number they belong to, so the admin can send them. */
  @Get('otp-requests')
  otpRequests() {
    return this.otp.listActive();
  }

  @HttpCode(200)
  @Post('otp-requests/:id/sent')
  otpSent(@Param('id', ParseUUIDPipe) id: string) {
    return this.otp.markSent(id);
  }
}

import { IsIn, IsNotEmpty, IsOptional, IsString, Length } from 'class-validator';

// Only these two roles can be chosen at registration. ADMIN accounts are created by hand with the create-admin script.
const SELF_SERVICE_ROLES = ['CUSTOMER', 'VENDOR'] as const;
type SelfServiceRole = (typeof SELF_SERVICE_ROLES)[number];

export class FirebaseAuthDto {
  @IsString() @IsNotEmpty()
  idToken: string;

  /** Required only on first login (registration). */
  @IsOptional() @IsString() @Length(2, 60)
  name?: string;

  @IsOptional() @IsIn(SELF_SERVICE_ROLES)
  role?: SelfServiceRole;
}

export class DevAuthDto {
  @IsString() @IsNotEmpty()
  mobileNumber: string;

  @IsString() @IsNotEmpty()
  otp: string;

  @IsOptional() @IsString() @Length(2, 60)
  name?: string;

  @IsOptional() @IsIn(SELF_SERVICE_ROLES)
  role?: SelfServiceRole;
}

export class OtpRequestDto {
  @IsString() @IsNotEmpty() @Length(10, 16)
  mobileNumber: string;
}

export class OtpVerifyDto {
  @IsString() @IsNotEmpty() @Length(10, 16)
  mobileNumber: string;

  /** 6-digit OTP for users, the secret admin code for an admin. */
  @IsString() @Length(4, 64)
  otp: string;

  @IsOptional() @IsString() @Length(2, 60)
  name?: string;

  @IsOptional() @IsIn(SELF_SERVICE_ROLES)
  role?: SelfServiceRole;
}

export class RefreshDto {
  @IsString() @IsNotEmpty()
  refreshToken: string;
}

export class DeviceTokenDto {
  @IsString() @Length(20, 4096)
  token: string;
}

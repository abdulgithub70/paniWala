import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class UsersQueryDto {
  @IsOptional() @IsIn(['CUSTOMER', 'VENDOR'])
  role?: 'CUSTOMER' | 'VENDOR';

  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxLength(50)
  q?: string;
}

export class VendorsQueryDto {
  @IsOptional() @IsIn(['PENDING', 'APPROVED', 'SUSPENDED'])
  status?: 'PENDING' | 'APPROVED' | 'SUSPENDED';
}

export class VendorStatusBodyDto {
  /** "Reject" in the screen is the same as SUSPENDED. */
  @IsIn(['APPROVED', 'SUSPENDED'])
  status: 'APPROVED' | 'SUSPENDED';
}

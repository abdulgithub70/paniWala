import { Controller, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { DeliveryCompletionService } from './delivery-completion.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.CUSTOMER)
@Controller('orders')
export class DeliveryController {
  constructor(private readonly delivery: DeliveryCompletionService) {}

  /** "I received my water": completes the order and frees the vendor for the next one. */
  @HttpCode(200)
  @Post(':id/confirm-delivery')
  confirm(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.delivery.confirmByCustomer(user.id, id);
  }
}

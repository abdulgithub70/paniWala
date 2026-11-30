import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { DeliveryCompletionService } from './delivery-completion.service';
import { DeliveryController } from './delivery.controller';
import { DispatchService } from './dispatch.service';
import { DispatchSweeper } from './dispatch.sweeper';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { VendorOrdersController } from './vendor-orders.controller';
import { VendorOrdersService } from './vendor-orders.service';

@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [OrdersController, VendorOrdersController, DeliveryController],
  providers: [OrdersService, VendorOrdersService, DispatchService, DispatchSweeper, DeliveryCompletionService],
})
export class OrdersModule {}

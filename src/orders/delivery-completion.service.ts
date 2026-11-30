import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { OrderStatus } from '@prisma/client';
import { AUTO_COMPLETE_ACTIVE_SEC, AUTO_COMPLETE_ARRIVED_SEC } from '../common/constants';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { advisoryLock } from './order-lock';

const OPEN: OrderStatus[] = [OrderStatus.ACCEPTED, OrderStatus.ON_THE_WAY, OrderStatus.ARRIVED];

/**
 * Two ways to close an order when the vendor forgets to tap "Delivered":
 *  1. the customer taps "I received my water",
 *  2. the server completes it by itself after a while (so the vendor is free for the next order).
 */
@Injectable()
export class DeliveryCompletionService {
  private readonly logger = new Logger(DeliveryCompletionService.name);
  private running = false;

  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationsService) {}

  /** The customer confirms the water arrived. Calling it twice is harmless. */
  async confirmByCustomer(customerId: string, orderId: string) {
    const vendorId = await this.prisma.$transaction(
      async (tx) => {
        await advisoryLock(tx, orderId);
        const order = await tx.order.findFirst({ where: { id: orderId, customerId } });
        if (!order) throw new NotFoundException();
        if (order.status === OrderStatus.DELIVERED) return null; // already done
        if (!OPEN.includes(order.status)) {
          throw new ConflictException('This order cannot be marked as delivered');
        }
        await tx.order.update({ where: { id: orderId }, data: { status: OrderStatus.DELIVERED } });
        await tx.orderEvent.create({ data: { orderId, status: OrderStatus.DELIVERED, actorId: customerId } });
        return order.vendorId;
      },
      { maxWait: 10_000, timeout: 15_000 },
    );

    if (vendorId) {
      void this.notifications.notifyUser(vendorId, {
        title: 'ऑर्डर पूरा हुआ / Order completed',
        body: 'ग्राहक ने पानी मिलने की पुष्टि की। / The customer confirmed delivery.',
        channel: 'orders',
        data: { type: 'ORDER_COMPLETED', orderId },
      });
    }
    return { ok: true };
  }

  /** Every 30 seconds: complete orders whose vendor never tapped the last buttons. */
  @Interval(30_000)
  async autoComplete() {
    if (this.running) return;
    this.running = true;
    try {
      const now = Date.now();
      const arrivedCutoff = new Date(now - AUTO_COMPLETE_ARRIVED_SEC * 1000);
      const activeCutoff = new Date(now - AUTO_COMPLETE_ACTIVE_SEC * 1000);

      const stale = await this.prisma.order.findMany({
        where: {
          OR: [
            { status: OrderStatus.ARRIVED, updatedAt: { lt: arrivedCutoff } },
            { status: { in: [OrderStatus.ACCEPTED, OrderStatus.ON_THE_WAY] }, updatedAt: { lt: activeCutoff } },
          ],
        },
        select: { id: true },
        take: 50,
      });

      for (const o of stale) {
        try {
          await this.completeOne(o.id, arrivedCutoff, activeCutoff);
        } catch (e) {
          this.logger.error(`auto-complete failed for ${o.id}`, e instanceof Error ? e.message : String(e));
        }
      }
    } catch (e) {
      this.logger.error('auto-complete sweep failed', e instanceof Error ? e.message : String(e));
    } finally {
      this.running = false;
    }
  }

  private async completeOne(orderId: string, arrivedCutoff: Date, activeCutoff: Date) {
    const result = await this.prisma.$transaction(
      async (tx) => {
        await advisoryLock(tx, orderId);
        const order = await tx.order.findUnique({ where: { id: orderId } });
        if (!order || !order.vendorId || !OPEN.includes(order.status)) return null;

        // Re-check under the lock: the vendor may have tapped a button a moment ago.
        const cutoff = order.status === OrderStatus.ARRIVED ? arrivedCutoff : activeCutoff;
        if (order.updatedAt >= cutoff) return null;

        await tx.order.update({ where: { id: orderId }, data: { status: OrderStatus.DELIVERED } });
        // No actorId: a missing actor in the history means "completed by the system".
        await tx.orderEvent.create({ data: { orderId, status: OrderStatus.DELIVERED } });
        return { customerId: order.customerId, vendorId: order.vendorId };
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
    if (!result) return;

    this.logger.log(`Order ${orderId} completed automatically`);
    void this.notifications.notifyUser(result.customerId, {
      title: 'Order delivered',
      body: 'Your order was marked as delivered. If you did not get your water, please contact the vendor.',
      channel: 'orders',
      data: { type: 'ORDER_UPDATE', orderId },
    });
    void this.notifications.notifyUser(result.vendorId, {
      title: 'ऑर्डर पूरा हुआ / Order completed',
      body: 'आपका ऑर्डर अपने आप पूरा मान लिया गया। / Your order was completed automatically.',
      channel: 'orders',
      data: { type: 'ORDER_COMPLETED', orderId },
    });
  }
}

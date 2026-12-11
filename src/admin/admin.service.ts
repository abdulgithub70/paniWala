import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, VendorStatus } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const IST_OFFSET_MS = 330 * 60 * 1000;
function istStartOfToday(): Date {
  const local = Date.now() + IST_OFFSET_MS;
  return new Date(Math.floor(local / 86_400_000) * 86_400_000 - IST_OFFSET_MS);
}

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationsService) {}

  async summary() {
    const now = new Date();
    const [customers, vendors, pendingVendors, onlineVendors, waitingOtps, ordersToday] = await Promise.all([
      this.prisma.user.count({ where: { role: 'CUSTOMER' } }),
      this.prisma.user.count({ where: { role: 'VENDOR' } }),
      this.prisma.vendorProfile.count({ where: { status: 'PENDING' } }),
      this.prisma.vendorProfile.count({ where: { isOnline: true } }),
      this.prisma.otpRequest.count({ where: { consumedAt: null, sentAt: null, expiresAt: { gt: now } } }),
      this.prisma.order.count({ where: { createdAt: { gte: istStartOfToday() } } }),
    ]);
    return { customers, vendors, pendingVendors, onlineVendors, waitingOtps, ordersToday };
  }

  users(role?: 'CUSTOMER' | 'VENDOR', q?: string) {
    const where: Prisma.UserWhereInput = { role: role ?? { in: ['CUSTOMER', 'VENDOR'] } };
    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { mobileNumber: { contains: q.replace(/\s/g, '') } },
      ];
    }
    return this.prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true, name: true, mobileNumber: true, role: true, createdAt: true,
        vendorProfile: { select: { status: true, isOnline: true } },
      },
    });
  }

  vendors(status?: VendorStatus) {
    return this.prisma.vendorProfile.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        userId: true, status: true, isOnline: true, pricePerCanPaise: true, createdAt: true, lastLocationUpdate: true,
        user: { select: { name: true, mobileNumber: true } },
      },
    });
  }

  /** Approve or suspend ("reject") a vendor. Suspending also takes the vendor offline and erases the stored position. */
  async setVendorStatus(userId: string, status: 'APPROVED' | 'SUSPENDED') {
    const data: Prisma.VendorProfileUpdateManyMutationInput =
      status === 'SUSPENDED'
        ? { status, isOnline: false, latitude: null, longitude: null, locationAccuracy: null, lastLocationUpdate: null }
        : { status };

    const res = await this.prisma.vendorProfile.updateMany({ where: { userId }, data });
    if (res.count !== 1) throw new NotFoundException('Vendor not found');

    void this.notifications.notifyUser(userId, {
      title: status === 'APPROVED' ? 'खाता मंज़ूर हुआ / Account approved' : 'खाता बंद किया गया / Account suspended',
      body:
        status === 'APPROVED'
          ? 'अब आप ऑनलाइन जा सकते हैं। / You can go online now.'
          : 'कृपया सहायता से संपर्क करें। / Please contact support.',
      channel: 'orders',
      data: { type: 'VENDOR_STATUS', status },
    });
    return { ok: true, status };
  }
}

import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service';

// Bump this text whenever the backend changes in a way the app depends on.
// /health shows it, so you can see at a glance that Render is really running the new code.
const FEATURES = 'status-flow-v2+auto-complete+customer-confirm';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @SkipThrottle()
  @Get()
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: 'ok',
        db: 'up',
        time: new Date().toISOString(),
        features: FEATURES,
        commit: process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? 'local', // set automatically by Render
      };
    } catch {
      // Never leak connection details in the response.
      throw new ServiceUnavailableException({ status: 'error', db: 'down' });
    }
  }
}

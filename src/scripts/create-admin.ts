/**
 * Creates (or promotes) the admin account:
 *   npx ts-node src/scripts/create-admin.ts 9876543210 "Owner Name"
 * The admin then logs in in the app with this phone number and the secret ADMIN_LOGIN_CODE.
 */
import { PrismaClient } from '@prisma/client';
import { normalizeIndianMobile } from '../common/phone.util';

async function main() {
  const [rawMobile, ...nameParts] = process.argv.slice(2);
  const mobile = normalizeIndianMobile(rawMobile ?? '');
  const name = nameParts.join(' ').trim();
  if (!mobile || name.length < 2) {
    console.error('Usage: npx ts-node src/scripts/create-admin.ts <10-digit mobile> "<name>"');
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.upsert({
      where: { mobileNumber: mobile },
      update: { role: 'ADMIN', name },
      create: { mobileNumber: mobile, name, role: 'ADMIN' },
      select: { id: true, mobileNumber: true, role: true },
    });
    console.log(`Admin ready: ${user.mobileNumber} (${user.role})`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

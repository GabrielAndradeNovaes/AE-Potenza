import './load-env';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const MS_PER_DAY = 24 * 60 * 60 * 1000;

async function main(): Promise<void> {
  const now = new Date();
  const refreshExpiredCutoff = new Date(now.getTime() - 7 * MS_PER_DAY);
  const refreshRevokedCutoff = new Date(now.getTime() - 30 * MS_PER_DAY);
  const notificationCutoff = new Date(now.getTime() - 90 * MS_PER_DAY);

  const [refreshRes, idempotencyRes, notificationsRes] = await Promise.all([
    prisma.refreshToken.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: refreshExpiredCutoff } },
          { revokedAt: { lt: refreshRevokedCutoff } },
        ],
      },
    }),
    prisma.idempotencyKey.deleteMany({
      where: { expiresAt: { lt: now } },
    }),
    prisma.notificationDelivery.deleteMany({
      where: { createdAt: { lt: notificationCutoff } },
    }),
  ]);

  console.warn(
    `[cleanup] Higiene efemera concluida (audit_logs intacto): refresh_tokens=${refreshRes.count}, idempotency_keys=${idempotencyRes.count}, notification_deliveries=${notificationsRes.count}.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(
      '[cleanup] Falha na limpeza efemera:',
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

import './load-env';
import {
  AuditAction,
  evaluatePasswordStrength,
  isValidCpf,
  normalizeCpf,
  normalizeEmail,
} from '@potenza/shared';
import { PrismaClient, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

const ARGON2_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

async function main(): Promise<void> {
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'Gestor Global AE Potenza';
  const rawCpf = process.env.BOOTSTRAP_ADMIN_CPF?.trim() || '';
  const rawEmail = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim() || '';
  const rawPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD || '';

  if (!rawCpf || !rawEmail || !rawPassword) {
    throw new Error(
      'Defina BOOTSTRAP_ADMIN_CPF, BOOTSTRAP_ADMIN_EMAIL e BOOTSTRAP_ADMIN_PASSWORD no ambiente antes de executar o bootstrap.',
    );
  }

  if (!isValidCpf(rawCpf)) {
    throw new Error('BOOTSTRAP_ADMIN_CPF invalido (digitos verificadores incorretos).');
  }

  const cpf = normalizeCpf(rawCpf);
  const email = normalizeEmail(rawEmail);

  const strength = evaluatePasswordStrength(rawPassword);
  if (!strength.valid) {
    throw new Error(
      'BOOTSTRAP_ADMIN_PASSWORD deve ter minimo 8 caracteres, letra maiuscula, minuscula e numero.',
    );
  }

  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ cpf }, { email }],
    },
    select: { id: true, role: true, allStores: true },
  });

  if (existing) {
    console.warn(
      `[bootstrap-admin] Usuario ja existente (id=${existing.id}, role=${existing.role}, allStores=${existing.allStores}). Nenhuma alteracao aplicada.`,
    );
    return;
  }

  const passwordHash = await argon2.hash(rawPassword, ARGON2_OPTIONS);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        fullName,
        cpf,
        email,
        passwordHash,
        role: UserRole.GESTOR,
        allStores: true,
        mustChangePassword: true,
        isActive: true,
      },
      select: {
        id: true,
        fullName: true,
        role: true,
        allStores: true,
        mustChangePassword: true,
      },
    });

    await tx.auditLog.create({
      data: {
        entity: 'users',
        entityId: user.id,
        action: AuditAction.BOOTSTRAP_ADMIN_CREATED,
        actorId: user.id,
        actorRole: UserRole.GESTOR,
        afterJson: {
          fullName: user.fullName,
          role: user.role,
          allStores: user.allStores,
          mustChangePassword: user.mustChangePassword,
        },
      },
    });

    return user;
  });

  console.warn(
    `[bootstrap-admin] Primeiro GESTOR Global criado com sucesso (id=${created.id}, mustChangePassword=${created.mustChangePassword}).`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(
      '[bootstrap-admin] Falha no bootstrap:',
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

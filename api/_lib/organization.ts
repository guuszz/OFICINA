import { prisma } from './prisma.js';

interface LegacyUser {
  id: string;
  email: string;
  name: string | null;
}

function organizationName(user: LegacyUser): string {
  const owner = user.name?.trim() || user.email.split('@')[0];
  return `Oficina de ${owner}`;
}

function organizationSlug(user: LegacyUser): string {
  const base = (user.name || user.email.split('@')[0])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'oficina';
  return `${base}-${user.id.slice(-8).toLowerCase()}`;
}

/**
 * Faz o backfill sob demanda das contas criadas antes do multi-tenant.
 * Os clientes legados passam a pertencer à organização recém-criada.
 */
export async function ensureDefaultMembership(user: LegacyUser) {
  const existing = await prisma.organizationMember.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: 'asc' },
    include: { organization: true },
  });
  if (existing) return existing;

  return prisma.$transaction(async (tx) => {
    const organization = await tx.organization.create({
      data: {
        name: organizationName(user),
        slug: organizationSlug(user),
      },
    });
    const membership = await tx.organizationMember.create({
      data: {
        userId: user.id,
        organizationId: organization.id,
        role: 'OWNER',
      },
      include: { organization: true },
    });
    await tx.cliente.updateMany({
      where: { userId: user.id, organizationId: null },
      data: { organizationId: organization.id },
    });
    return membership;
  });
}

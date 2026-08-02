import { prisma } from '../_lib/prisma';
import { resetMemoryRateLimits } from '../_lib/rate-limit';

export async function resetDatabase() {
  resetMemoryRateLimits();
  await prisma.ordem.deleteMany();
  await prisma.veiculo.deleteMany();
  await prisma.cliente.deleteMany();
  await prisma.organizationInvite.deleteMany();
  await prisma.organizationMember.deleteMany();
  await prisma.organization.deleteMany();
  await prisma.user.deleteMany();
}

export async function disconnectDatabase() {
  await prisma.$disconnect();
}

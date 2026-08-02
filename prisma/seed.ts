import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const DEFAULT_EMAIL = 'demo@oficina.local';
const DEFAULT_PASSWORD = 'OficinaDemo@2026';

export interface SeedResult {
  email: string;
  clientes: number;
  veiculos: number;
  ordens: number;
}

export async function seedDemoData(prisma: PrismaClient): Promise<SeedResult> {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_SEED !== '1') {
    throw new Error(
      'Seed demonstrativo bloqueado em produção. Defina ALLOW_PRODUCTION_SEED=1 conscientemente para continuar.'
    );
  }

  const email = (process.env.SEED_DEMO_EMAIL ?? DEFAULT_EMAIL).trim().toLowerCase();
  const password = process.env.SEED_DEMO_PASSWORD ?? DEFAULT_PASSWORD;
  const passwordHash = await bcrypt.hash(password, 10);

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { email },
      update: {
        name: 'Oficina Demonstração',
        password: passwordHash,
      },
      create: {
        email,
        name: 'Oficina Demonstração',
        password: passwordHash,
      },
    });

    const organization = await tx.organization.upsert({
      where: { slug: 'oficina-demonstracao' },
      update: { name: 'Oficina Demonstração' },
      create: {
        id: 'seed-organization-demo',
        name: 'Oficina Demonstração',
        slug: 'oficina-demonstracao',
      },
    });
    await tx.organizationMember.upsert({
      where: {
        userId_organizationId: {
          userId: user.id,
          organizationId: organization.id,
        },
      },
      update: { role: 'OWNER' },
      create: {
        userId: user.id,
        organizationId: organization.id,
        role: 'OWNER',
      },
    });

    // O usuário demo é descartável: cada execução restaura exatamente o mesmo cenário.
    await tx.cliente.deleteMany({ where: { organizationId: organization.id } });

    await tx.cliente.create({
      data: {
        id: 'seed-cliente-ana',
        userId: user.id,
        organizationId: organization.id,
        nome: 'Ana Souza',
        telefone: '(77) 99911-2233',
        email: 'ana.souza@example.com',
        createdAt: new Date('2026-01-10T12:00:00.000Z'),
        veiculos: {
          create: {
            id: 'seed-veiculo-corolla',
            placa: 'ABC1D23',
            marca: 'Toyota',
            modelo: 'Corolla XEi',
            cor: '#1F2937',
            tipo: 'Sedan',
            createdAt: new Date('2026-01-11T12:00:00.000Z'),
            ordens: {
              create: [
                {
                  id: 'seed-ordem-revisao',
                  descricao: 'Revisão completa de 60.000 km',
                  valor: 780,
                  status: 'Concluida',
                  createdAt: new Date('2026-02-01T12:00:00.000Z'),
                  updatedAt: new Date('2026-02-02T12:00:00.000Z'),
                },
                {
                  id: 'seed-ordem-freios',
                  descricao: 'Troca das pastilhas de freio dianteiras',
                  valor: 420.5,
                  status: 'EmAndamento',
                  createdAt: new Date('2026-03-15T12:00:00.000Z'),
                  updatedAt: new Date('2026-03-15T12:00:00.000Z'),
                },
              ],
            },
          },
        },
      },
    });

    await tx.cliente.create({
      data: {
        id: 'seed-cliente-bruno',
        userId: user.id,
        organizationId: organization.id,
        nome: 'Bruno Lima',
        telefone: '(77) 98822-3344',
        email: 'bruno.lima@example.com',
        createdAt: new Date('2026-01-20T12:00:00.000Z'),
        veiculos: {
          create: [
            {
              id: 'seed-veiculo-hb20',
              placa: 'BRA2E19',
              marca: 'Hyundai',
              modelo: 'HB20 Comfort',
              cor: '#E5E7EB',
              tipo: 'Hatch',
              createdAt: new Date('2026-01-21T12:00:00.000Z'),
              ordens: {
                create: {
                  id: 'seed-ordem-oleo',
                  descricao: 'Troca de óleo e filtro',
                  valor: 260,
                  status: 'Aberta',
                  createdAt: new Date('2026-04-05T12:00:00.000Z'),
                  updatedAt: new Date('2026-04-05T12:00:00.000Z'),
                },
              },
            },
            {
              id: 'seed-veiculo-cg',
              placa: 'MOT4A21',
              marca: 'Honda',
              modelo: 'CG 160 Titan',
              cor: '#DC2626',
              tipo: 'Moto',
              createdAt: new Date('2026-01-22T12:00:00.000Z'),
              ordens: {
                create: {
                  id: 'seed-ordem-relacao',
                  descricao: 'Inspeção do kit de transmissão',
                  valor: 190,
                  status: 'Cancelada',
                  createdAt: new Date('2026-04-02T12:00:00.000Z'),
                  updatedAt: new Date('2026-04-03T12:00:00.000Z'),
                },
              },
            },
          ],
        },
      },
    });

    return {
      email,
      clientes: 2,
      veiculos: 3,
      ordens: 4,
    };
  });
}

async function main() {
  const prisma = new PrismaClient();

  try {
    const result = await seedDemoData(prisma);
    console.info(
      `Seed concluído: ${result.clientes} clientes, ${result.veiculos} veículos e ${result.ordens} ordens para ${result.email}.`
    );
  } finally {
    await prisma.$disconnect();
  }
}

const entrypoint = process.argv[1];
if (entrypoint && import.meta.url === pathToFileURL(entrypoint).href) {
  main().catch((error) => {
    console.error('Falha ao executar o seed demonstrativo:', error);
    process.exitCode = 1;
  });
}

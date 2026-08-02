import { execFileSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const docker = process.platform === 'win32' ? 'docker.exe' : 'docker';
const manageDocker = process.env.SKIP_TEST_DB_DOCKER !== '1';
const connectionUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://oficina:oficina_test@localhost:54329/oficina_test?schema=public';
const database = decodeURIComponent(new URL(connectionUrl).pathname.replace(/^\//, ''));
const drillDirectory = resolve('.backup-drill');
const encryptionKey = Buffer.alloc(32, 7).toString('base64');
const prismaCli = resolve('node_modules/prisma/build/index.js');
const tsxCli = resolve('node_modules/tsx/dist/cli.mjs');

function run(command, args, extraEnv = {}) {
  execFileSync(command, args, {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: connectionUrl,
      TEST_DATABASE_URL: connectionUrl,
      ...extraEnv,
    },
    stdio: 'inherit',
    windowsHide: true,
  });
}

async function counts(client) {
  const [users, organizations, members, invitations, clientes, veiculos, ordens] =
    await Promise.all([
    client.user.count(),
    client.organization.count(),
    client.organizationMember.count(),
    client.organizationInvite.count(),
    client.cliente.count(),
    client.veiculo.count(),
    client.ordem.count(),
    ]);
  return {
    users,
    organizations,
    members,
    invitations,
    clientes,
    veiculos,
    ordens,
  };
}

try {
  if (manageDocker) {
    run(docker, ['compose', '-f', 'docker-compose.test.yml', 'up', '-d', '--wait']);
  }

  run(process.execPath, [prismaCli, 'db', 'push', '--skip-generate']);
  run(process.execPath, [tsxCli, 'prisma/seed.ts'], { NODE_ENV: 'test' });
  process.env.DATABASE_URL = connectionUrl;
  process.env.NODE_ENV = 'test';

  const { PrismaClient } = await import('@prisma/client');
  const source = new PrismaClient();
  const before = await counts(source);

  run(process.execPath, ['scripts/backup-database.mjs'], {
    NODE_ENV: 'test',
    BACKUP_DIR: drillDirectory,
    BACKUP_NAME: 'drill',
    BACKUP_ENCRYPTION_KEY: encryptionKey,
    BACKUP_RETENTION_DAYS: '1',
  });

  await source.ordem.deleteMany();
  await source.veiculo.deleteMany();
  await source.cliente.deleteMany();
  await source.user.deleteMany();
  await source.$disconnect();

  run(
    process.execPath,
    ['scripts/restore-database.mjs', resolve(drillDirectory, 'drill.dump.enc')],
    {
      NODE_ENV: 'test',
      RESTORE_DATABASE_URL: connectionUrl,
      RESTORE_CONFIRM: database,
      BACKUP_ENCRYPTION_KEY: encryptionKey,
    }
  );

  const restored = new PrismaClient();
  const after = await counts(restored);
  await restored.$disconnect();

  if (JSON.stringify(after) !== JSON.stringify(before)) {
    throw new Error(
      `Drill de recuperação falhou. Antes: ${JSON.stringify(before)}; depois: ${JSON.stringify(after)}.`
    );
  }

  console.info(
    JSON.stringify({
      event: 'backup.restore_drill_passed',
      encrypted: true,
      counts: after,
    })
  );
} finally {
  await rm(drillDirectory, { recursive: true, force: true });
  if (manageDocker) {
    try {
      run(docker, [
        'compose',
        '-f',
        'docker-compose.test.yml',
        'down',
        '--volumes',
      ]);
    } catch {
      // Preserva o erro original se a limpeza também falhar.
    }
  }
}

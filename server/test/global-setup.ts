import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const isWindows = process.platform === 'win32';
const dockerCommand = isWindows ? 'docker.exe' : 'docker';
const shouldManageDocker = process.env.SKIP_TEST_DB_DOCKER !== '1';
const prismaCli = resolve(process.cwd(), 'node_modules/prisma/build/index.js');

function run(command: string, args: string[]) {
  try {
    execFileSync(command, args, {
      cwd: process.cwd(),
      env: process.env,
      stdio: 'inherit',
    });
  } catch (error) {
    if (command === dockerCommand) {
      throw new Error(
        [
          'Não foi possível iniciar o PostgreSQL de teste pelo Docker.',
          'Confirme que o Docker Desktop está aberto e que o backend WSL 2 está funcionando.',
          'No CI, use SKIP_TEST_DB_DOCKER=1 com TEST_DATABASE_URL apontando para o serviço PostgreSQL.',
        ].join(' ')
      );
    }
    throw error;
  }
}

export default async function setup() {
  if (shouldManageDocker) {
    run(dockerCommand, ['compose', '-f', 'docker-compose.test.yml', 'up', '-d', '--wait']);
  }

  run(process.execPath, [prismaCli, 'db', 'push', '--skip-generate']);

  return async () => {
    if (shouldManageDocker) {
      run(dockerCommand, ['compose', '-f', 'docker-compose.test.yml', 'down', '--volumes']);
    }
  };
}

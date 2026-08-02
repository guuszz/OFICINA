import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const isWindows = process.platform === 'win32';
const dockerCommand = isWindows ? 'docker.exe' : 'docker';
const prismaCli = resolve(process.cwd(), 'node_modules/prisma/build/index.js');
const shouldManageDocker = process.env.SKIP_TEST_DB_DOCKER !== '1';

function run(command: string, args: string[]) {
  execFileSync(command, args, {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
  });
}

export default async function globalSetup() {
  try {
    if (shouldManageDocker) {
      run(dockerCommand, ['compose', '-f', 'docker-compose.test.yml', 'up', '-d', '--wait']);
    }

    run(process.execPath, [prismaCli, 'db', 'push', '--skip-generate']);
    run(process.execPath, [prismaCli, 'db', 'seed']);
  } catch (error) {
    if (shouldManageDocker) {
      run(dockerCommand, ['compose', '-f', 'docker-compose.test.yml', 'down', '--volumes']);
    }
    throw error;
  }
}

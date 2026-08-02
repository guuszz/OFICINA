import { execFileSync } from 'node:child_process';

export default async function globalTeardown() {
  if (process.env.SKIP_TEST_DB_DOCKER === '1') return;

  execFileSync(process.platform === 'win32' ? 'docker.exe' : 'docker', [
    'compose',
    '-f',
    'docker-compose.test.yml',
    'down',
    '--volumes',
  ], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
}

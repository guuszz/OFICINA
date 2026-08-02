import { spawn, spawnSync } from 'node:child_process';
import { basename, dirname, resolve } from 'node:path';

const POSTGRES_IMAGE = process.env.POSTGRES_TOOLS_IMAGE ?? 'postgres:16-alpine';

function connectionEnvironment(connectionUrl, dockerMode) {
  const url = new URL(connectionUrl);
  const originalHost = url.hostname;
  const localHost = originalHost === 'localhost' || originalHost === '127.0.0.1';

  return {
    PGHOST: dockerMode && localHost ? 'host.docker.internal' : originalHost,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, '')),
    PGSSLMODE: url.searchParams.get('sslmode') ?? (localHost ? 'disable' : 'require'),
  };
}

function commandExists(command) {
  if (process.env.POSTGRES_TOOLS_MODE === 'docker') return false;
  return spawnSync(command, ['--version'], { stdio: 'ignore' }).status === 0;
}

function run(command, args, env) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env,
      stdio: 'inherit',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${command} terminou com código ${code ?? 'desconhecido'}.`));
    });
  });
}

export function databaseName(connectionUrl) {
  return decodeURIComponent(new URL(connectionUrl).pathname.replace(/^\//, ''));
}

export async function runPostgresTool({
  tool,
  args,
  connectionUrl,
  archivePath,
}) {
  const absoluteArchive = archivePath ? resolve(archivePath) : undefined;

  if (commandExists(tool)) {
    const env = {
      ...process.env,
      ...connectionEnvironment(connectionUrl, false),
    };
    await run(tool, args, env);
    return { mode: 'local', image: null };
  }

  const docker = process.platform === 'win32' ? 'docker.exe' : 'docker';
  const pgEnv = connectionEnvironment(connectionUrl, true);
  const dockerArgs = [
    'run',
    '--rm',
    '--add-host',
    'host.docker.internal:host-gateway',
    ...Object.keys(pgEnv).flatMap((name) => ['-e', name]),
  ];

  let mappedArgs = args;
  if (absoluteArchive) {
    const archiveDirectory = dirname(absoluteArchive);
    dockerArgs.push('-v', `${archiveDirectory}:/backup`);
    mappedArgs = args.map((value) =>
      value === absoluteArchive ? `/backup/${basename(absoluteArchive)}` : value
    );
  }

  dockerArgs.push(POSTGRES_IMAGE, tool, ...mappedArgs);
  await run(docker, dockerArgs, { ...process.env, ...pgEnv });
  return { mode: 'docker', image: POSTGRES_IMAGE };
}

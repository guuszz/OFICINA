import 'dotenv/config';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { decryptArchive, readEncryptionKey } from './backup-crypto.mjs';
import { databaseName, runPostgresTool } from './postgres-tools.mjs';

async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

const archiveArgument = process.argv[2];
if (!archiveArgument) {
  throw new Error('Uso: npm run db:restore -- caminho/backup.dump[.enc]');
}

const connectionUrl = process.env.RESTORE_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connectionUrl) throw new Error('RESTORE_DATABASE_URL ou DATABASE_URL não configurada.');
const targetDatabase = databaseName(connectionUrl);
if (process.env.RESTORE_CONFIRM !== targetDatabase) {
  throw new Error(
    `Restauração bloqueada. Defina RESTORE_CONFIRM=${targetDatabase} para confirmar o destino.`
  );
}
if (
  process.env.NODE_ENV === 'production' &&
  process.env.ALLOW_PRODUCTION_RESTORE !== '1'
) {
  throw new Error(
    'Restauração em produção bloqueada. Defina ALLOW_PRODUCTION_RESTORE=1 após validar o plano de recuperação.'
  );
}

const archivePath = resolve(archiveArgument);
const metadata = JSON.parse(await readFile(`${archivePath}.json`, 'utf8'));
if (metadata.archive !== archivePath.split(/[\\/]/).at(-1)) {
  throw new Error('Metadados não correspondem ao arquivo informado.');
}
const actualChecksum = await sha256(archivePath);
if (actualChecksum !== metadata.sha256) {
  throw new Error('Checksum SHA-256 inválido. O backup pode estar corrompido ou adulterado.');
}

let restorePath = archivePath;
let decryptedPath;
if (metadata.encrypted) {
  const key = readEncryptionKey();
  if (!key) throw new Error('BACKUP_ENCRYPTION_KEY obrigatória para restaurar este backup.');
  decryptedPath = `${archivePath}.restore.tmp`;
  await decryptArchive(archivePath, decryptedPath, key);
  restorePath = decryptedPath;
}

try {
  await runPostgresTool({
    tool: 'pg_restore',
    args: ['--list', restorePath],
    connectionUrl,
    archivePath: restorePath,
  });
  await runPostgresTool({
    tool: 'pg_restore',
    args: [
      '--clean',
      '--if-exists',
      '--no-owner',
      '--no-privileges',
      '--exit-on-error',
      '--single-transaction',
      `--dbname=${targetDatabase}`,
      restorePath,
    ],
    connectionUrl,
    archivePath: restorePath,
  });
} finally {
  if (decryptedPath) await rm(decryptedPath, { force: true });
}

console.info(
  JSON.stringify({
    event: 'restore.completed',
    archive: archivePath,
    targetDatabase,
    checksumVerified: true,
  })
);

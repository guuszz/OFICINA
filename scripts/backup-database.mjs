import 'dotenv/config';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  mkdir,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { readEncryptionKey, encryptArchive } from './backup-crypto.mjs';
import { databaseName, runPostgresTool } from './postgres-tools.mjs';

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function safeName(value) {
  if (!/^[A-Za-z0-9._-]+$/.test(value)) {
    throw new Error('BACKUP_NAME contém caracteres não permitidos.');
  }
  return value;
}

async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function applyRetention(directory, retentionDays, keepNames) {
  if (!Number.isInteger(retentionDays) || retentionDays < 1) {
    throw new Error('BACKUP_RETENTION_DAYS deve ser um número inteiro maior que zero.');
  }
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;

  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (
      !entry.isFile() ||
      keepNames.has(entry.name) ||
      !/^oficina-.*\.(dump|dump\.enc|json)$/.test(entry.name)
    ) {
      continue;
    }
    const path = resolve(directory, entry.name);
    if ((await stat(path)).mtimeMs < cutoff) await rm(path);
  }
}

const connectionUrl = process.env.DATABASE_URL;
if (!connectionUrl) throw new Error('DATABASE_URL não configurada.');

const encryptionKey = readEncryptionKey();
if (!encryptionKey && process.env.ALLOW_UNENCRYPTED_BACKUP !== '1') {
  throw new Error(
    'BACKUP_ENCRYPTION_KEY obrigatória. Use ALLOW_UNENCRYPTED_BACKUP=1 apenas com dados locais descartáveis.'
  );
}

const directory = resolve(process.env.BACKUP_DIR ?? 'backups');
await mkdir(directory, { recursive: true });
const requestedName = process.env.BACKUP_NAME
  ? safeName(process.env.BACKUP_NAME)
  : `oficina-${timestamp()}`;
const plainPath = resolve(directory, `${requestedName}.dump.tmp`);
const finalPath = resolve(
  directory,
  `${requestedName}.${encryptionKey ? 'dump.enc' : 'dump'}`
);

let tool;
try {
  tool = await runPostgresTool({
    tool: 'pg_dump',
    args: [
      '--format=custom',
      '--compress=9',
      '--no-owner',
      '--no-privileges',
      '--file',
      plainPath,
    ],
    connectionUrl,
    archivePath: plainPath,
  });

  if (encryptionKey) {
    await encryptArchive(plainPath, finalPath, encryptionKey);
    await rm(plainPath, { force: true });
  } else {
    await rename(plainPath, finalPath);
  }
} catch (error) {
  await rm(plainPath, { force: true });
  await rm(finalPath, { force: true });
  throw error;
}

const archiveStat = await stat(finalPath);
const metadata = {
  version: 1,
  createdAt: new Date().toISOString(),
  archive: basename(finalPath),
  database: databaseName(connectionUrl),
  format: 'postgresql-custom',
  encrypted: Boolean(encryptionKey),
  encryption: encryptionKey ? 'AES-256-GCM' : null,
  sha256: await sha256(finalPath),
  sizeBytes: archiveStat.size,
  tool,
};
const metadataPath = `${finalPath}.json`;
await writeFile(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, {
  encoding: 'utf8',
  mode: 0o600,
});

await applyRetention(
  directory,
  Number(process.env.BACKUP_RETENTION_DAYS ?? '30'),
  new Set([basename(finalPath), basename(metadataPath)])
);

console.info(
  JSON.stringify({
    event: 'backup.completed',
    archive: finalPath,
    metadata: metadataPath,
    sizeBytes: archiveStat.size,
    encrypted: metadata.encrypted,
    sha256: metadata.sha256,
  })
);

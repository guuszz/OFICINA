import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { appendFile, open, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('OFBK1');
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = MAGIC.length + IV_LENGTH;

export function readEncryptionKey() {
  const encoded = process.env.BACKUP_ENCRYPTION_KEY;
  if (!encoded) return null;
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32) {
    throw new Error('BACKUP_ENCRYPTION_KEY deve ser uma chave de 32 bytes em Base64.');
  }
  return key;
}

export async function encryptArchive(source, destination, key) {
  const iv = randomBytes(IV_LENGTH);
  const file = await open(destination, 'w');
  await file.write(Buffer.concat([MAGIC, iv]));
  await file.close();

  const cipher = createCipheriv('aes-256-gcm', key, iv);
  await pipeline(
    createReadStream(source),
    cipher,
    createWriteStream(destination, { flags: 'a' })
  );
  await appendFile(destination, cipher.getAuthTag());
}

export async function decryptArchive(source, destination, key) {
  const details = await stat(source);
  if (details.size <= HEADER_LENGTH + TAG_LENGTH) {
    throw new Error('Arquivo de backup criptografado inválido.');
  }

  const file = await open(source, 'r');
  const header = Buffer.alloc(HEADER_LENGTH);
  const tag = Buffer.alloc(TAG_LENGTH);
  await file.read(header, 0, HEADER_LENGTH, 0);
  await file.read(tag, 0, TAG_LENGTH, details.size - TAG_LENGTH);
  await file.close();

  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('Assinatura do backup criptografado inválida.');
  }

  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    header.subarray(MAGIC.length)
  );
  decipher.setAuthTag(tag);
  await pipeline(
    createReadStream(source, {
      start: HEADER_LENGTH,
      end: details.size - TAG_LENGTH - 1,
    }),
    decipher,
    createWriteStream(destination)
  );
}

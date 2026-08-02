import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const dist = resolve(process.cwd(), 'dist');
const manifestPath = resolve(dist, 'manifest.webmanifest');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));

const requiredManifestValues = {
  name: 'OFICINA — Gestão de oficina mecânica',
  short_name: 'OFICINA',
  start_url: '/',
  scope: '/',
  display: 'standalone',
};

for (const [field, expected] of Object.entries(requiredManifestValues)) {
  if (manifest[field] !== expected) {
    throw new Error(`Manifest PWA inválido: "${field}" deveria ser "${expected}".`);
  }
}

const requiredIcons = [
  { size: 192, purpose: 'any' },
  { size: 512, purpose: 'any' },
  { size: 512, purpose: 'maskable' },
];

for (const requirement of requiredIcons) {
  const icon = manifest.icons?.find(
    (candidate) =>
      candidate.sizes === `${requirement.size}x${requirement.size}` &&
      candidate.purpose === requirement.purpose
  );
  if (!icon) {
    throw new Error(
      `Manifest PWA sem ícone ${requirement.size}x${requirement.size} (${requirement.purpose}).`
    );
  }

  const iconPath = resolve(dist, icon.src.replace(/^\//, ''));
  const png = await readFile(iconPath);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width !== requirement.size || height !== requirement.size) {
    throw new Error(`Dimensões incorretas em ${icon.src}: ${width}x${height}.`);
  }
}

const index = await readFile(resolve(dist, 'index.html'), 'utf8');
if (!index.includes('rel="manifest"') || !index.includes('apple-touch-icon')) {
  throw new Error('index.html não referencia manifest e ícone Apple.');
}

const workerPath = resolve(dist, 'sw.js');
await stat(workerPath);
const worker = await readFile(workerPath, 'utf8');
if (!worker.includes("url.pathname.startsWith('/api/')")) {
  throw new Error('O service worker precisa excluir explicitamente as rotas /api do cache.');
}

console.info('PWA validada: manifest, ícones, instalação e política de cache.');

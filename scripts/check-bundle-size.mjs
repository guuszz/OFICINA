import { readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const assetsDirectory = resolve(process.cwd(), 'dist/assets');
const budgets = [
  {
    label: 'aplicação principal',
    pattern: /^index-.*\.js$/,
    maximumBytes: 350 * 1024,
  },
  {
    label: 'gerador de PDF sob demanda',
    pattern: /^OrdemPdf-.*\.js$/,
    maximumBytes: 1_550 * 1024,
  },
];

const files = await readdir(assetsDirectory);

for (const budget of budgets) {
  const filename = files.find((file) => budget.pattern.test(file));
  if (!filename) {
    throw new Error(`Chunk "${budget.label}" não foi encontrado em dist/assets.`);
  }

  const { size } = await stat(resolve(assetsDirectory, filename));
  const sizeKb = size / 1024;
  const maximumKb = budget.maximumBytes / 1024;

  if (size > budget.maximumBytes) {
    throw new Error(
      `Bundle "${budget.label}" excedeu o orçamento: ${sizeKb.toFixed(1)} kB > ${maximumKb.toFixed(0)} kB.`
    );
  }

  console.info(
    `Bundle "${budget.label}": ${sizeKb.toFixed(1)} kB / ${maximumKb.toFixed(0)} kB.`
  );
}

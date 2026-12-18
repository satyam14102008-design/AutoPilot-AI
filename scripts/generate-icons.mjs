import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const outDir = resolve(root, 'public/icons');

if (!existsSync(outDir)) {
  mkdirSync(outDir, { recursive: true });
}

const fullSvg = readFileSync(resolve(root, 'src/assets/logo.svg'));
const smallSvg = readFileSync(resolve(root, 'src/assets/logo-16.svg'));

const targets = [
  { size: 16, source: smallSvg },
  { size: 32, source: fullSvg },
  { size: 48, source: fullSvg },
  { size: 128, source: fullSvg },
];

for (const { size, source } of targets) {
  await sharp(source, { density: Math.max(72, size * 4) })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(resolve(outDir, `icon-${size}.png`));
  console.log(`Generated public/icons/icon-${size}.png`);
}

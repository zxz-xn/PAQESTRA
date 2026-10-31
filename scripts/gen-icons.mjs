#!/usr/bin/env node
/**
 * Renders app/build/icon.svg into every Windows icon size.
 *
 *   app/build/icon.png  512x512 PNG (taskbar / tray / docs)
 *   app/build/icon.ico  multi-size ICO (16/24/32/48/64/128/256)
 *
 * The SVG is the single source of truth; the raster files are generated and
 * committed so a clean checkout can package without running this script.
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appDir = join(root, 'app');
const requireFromApp = createRequire(join(appDir, 'package.json'));
const sharp = requireFromApp('sharp');
const pngToIcoModule = requireFromApp('png-to-ico');
const pngToIco = pngToIcoModule.default ?? pngToIcoModule;

const svgPath = join(appDir, 'build', 'icon.svg');
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const pngSizes = { 'icon.png': 512, 'icon-256.png': 256 };

async function render(size) {
  const svg = readFileSync(svgPath);
  return sharp(svg, { density: Math.max(72, Math.ceil((size / 1024) * 72 * 4)) })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function main() {
  mkdirSync(join(appDir, 'build'), { recursive: true });
  const pngBuffers = [];
  for (const size of icoSizes) {
    const buffer = await render(size);
    pngBuffers.push(buffer);
    console.log(`rendered ${size}x${size}`);
  }
  const ico = await pngToIco(pngBuffers);
  writeFileSync(join(appDir, 'build', 'icon.ico'), ico);
  console.log(`wrote app/build/icon.ico (${ico.length} bytes, ${icoSizes.length} sizes)`);

  for (const [name, size] of Object.entries(pngSizes)) {
    const buffer = await render(size);
    writeFileSync(join(appDir, 'build', name), buffer);
    console.log(`wrote app/build/${name} (${buffer.length} bytes)`);
  }
}

main().catch((error) => {
  console.error(`Icon generation failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});

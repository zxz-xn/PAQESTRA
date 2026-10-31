#!/usr/bin/env node
/**
 * Computes SHA-256 checksums for release artifacts in app/dist and writes
 * app/dist/sha256.txt in `sha256sum` compatible format.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'app', 'dist');
const pattern = /(Setup-.*\.exe|portable\.zip)$/i;

function sha256(path) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(path);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function main() {
  if (!existsSync(dist)) {
    throw new Error(`No ${dist} directory. Run \`npm run dist\` first.`);
  }
  const files = readdirSync(dist)
    .filter((name) => pattern.test(name))
    .map((name) => ({ name, path: join(dist, name), size: statSync(join(dist, name)).size }))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (files.length === 0) {
    throw new Error('No installer or portable zip found in app/dist. Run `npm run dist` first.');
  }
  const lines = [];
  for (const file of files) {
    const digest = await sha256(file.path);
    lines.push(`${digest}  ${file.name}`);
    console.log(`${digest}  ${file.name}  (${(file.size / 1024 / 1024).toFixed(1)} MiB)`);
  }
  const destination = join(dist, 'sha256.txt');
  writeFileSync(destination, `${lines.join('\n')}\n`, 'utf8');
  console.log(`\nWrote ${destination}`);
}

main().catch((error) => {
  console.error(`Checksum generation failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});

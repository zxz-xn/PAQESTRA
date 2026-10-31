#!/usr/bin/env node
/**
 * Builds the Python sidecar with PyInstaller into sidecar/dist/paqestra-sidecar.
 * The Electron packaging step picks that directory up via extraResources.
 *
 * Environment:
 *   PAQESTRA_SKIP_SIDECAR_BUILD=1  skip entirely (CI cache / already built)
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { dirSizeBytes, findPython, formatBytes, repoRoot, run } from './py-utils.mjs';

const root = repoRoot();
const sidecarDir = join(root, 'sidecar');
const script = join(sidecarDir, 'build.py');
const output = join(sidecarDir, 'dist', 'paqestra-sidecar');

function main() {
  if (process.env.PAQESTRA_SKIP_SIDECAR_BUILD === '1') {
    console.log('Skipping sidecar build (PAQESTRA_SKIP_SIDECAR_BUILD=1)');
    if (!existsSync(output)) {
      throw new Error(`Skipping the sidecar build is not allowed because ${output} does not exist.`);
    }
    return;
  }
  if (!existsSync(script)) {
    throw new Error(`Missing ${script}. The Python sidecar is not implemented yet.`);
  }
  const python = findPython(root);
  console.log(`Building sidecar with Python: ${python.command} (${python.version})`);
  run(python.command, [...python.prefix, script, '--clean'], { cwd: sidecarDir });
  const executable = join(output, process.platform === 'win32' ? 'paqestra-sidecar.exe' : 'paqestra-sidecar');
  if (!existsSync(executable)) {
    throw new Error(`PyInstaller finished but ${executable} is missing. Check the build log above.`);
  }
  console.log(`Sidecar built: ${executable}`);
  console.log(`Sidecar size: ${formatBytes(dirSizeBytes(output))}`);
}

try {
  main();
} catch (error) {
  console.error(`\nSidecar build failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

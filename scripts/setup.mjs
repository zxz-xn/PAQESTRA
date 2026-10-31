#!/usr/bin/env node
/**
 * One-time developer/CI preparation:
 *   1. verify Node.js and Python versions
 *   2. create sidecar/.venv when missing
 *   3. install the sidecar (with dev extras) into that venv
 *   4. install the Electron app dependencies
 *
 * CI can call the individual steps instead; this script is the local shortcut.
 */
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { capture, findPython, isWindows, run } from './py-utils.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sidecarDir = join(root, 'sidecar');
const appDir = join(root, 'app');

const venvPython = join(sidecarDir, '.venv', isWindows ? 'Scripts' : 'bin', isWindows ? 'python.exe' : 'python');

function npmCommand() {
  return isWindows ? 'npm.cmd' : 'npm';
}

function main() {
  const nodeVersion = process.versions.node;
  const [nodeMajor, nodeMinor] = nodeVersion.split('.').map(Number);
  if (nodeMajor < 20 || (nodeMajor === 20 && nodeMinor < 19)) {
    throw new Error(`Node.js >= 20.19 is required (found ${nodeVersion}). Install the LTS release from nodejs.org.`);
  }
  console.log(`Node.js ${nodeVersion}`);

  const python = findPython(root);
  console.log(`Python ${python.version} (${python.command}${python.prefix.length ? ` ${python.prefix.join(' ')}` : ''})`);

  if (!existsSync(venvPython)) {
    console.log(`\nCreating ${join('sidecar', '.venv')} ...`);
    run(python.command, [...python.prefix, '-m', 'venv', join(sidecarDir, '.venv')]);
  } else {
    console.log(`Reusing existing virtual environment: ${venvPython}`);
  }

  // Some virtual environments (for example ones created by uv) ship without
  // pip. Bootstrap it before installing anything.
  if (capture(venvPython, ['-m', 'pip', '--version'], root) === null) {
    run(venvPython, ['-m', 'ensurepip', '--upgrade']);
  }
  run(venvPython, ['-m', 'pip', 'install', '--upgrade', 'pip']);
  run(venvPython, ['-m', 'pip', 'install', './sidecar[dev]']);
  run(venvPython, ['-c', 'import pymobiledevice3, pytest; print("pymobiledevice3", pymobiledevice3.__version__)']);

  if (existsSync(join(appDir, 'package-lock.json'))) {
    run(npmCommand(), ['ci', '--prefix', 'app']);
  } else {
    run(npmCommand(), ['install', '--prefix', 'app']);
  }

  console.log('\nSetup complete. Next steps:');
  console.log('  npm run dev            start the app in development mode');
  console.log('  npm run check          lint + typecheck + unit tests + sidecar tests');
  console.log('  npm run build          build sidecar and renderer');
}

try {
  main();
} catch (error) {
  console.error(`\nSetup failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

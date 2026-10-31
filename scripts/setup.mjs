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
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sidecarDir = join(root, 'sidecar');
const appDir = join(root, 'app');

const isWindows = process.platform === 'win32';
const venvPython = join(sidecarDir, '.venv', isWindows ? 'Scripts' : 'bin', isWindows ? 'python.exe' : 'python');

function run(command, args, options = {}) {
  process.stdout.write(`\n> ${command} ${args.join(' ')}\n`);
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    cwd: options.cwd ?? root,
    env: { ...process.env, ...(options.env ?? {}) },
    shell: isWindows && options.shell !== false
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = new Error(`Command failed with exit code ${result.status}: ${command} ${args.join(' ')}`);
    error.exitCode = result.status ?? 1;
    throw error;
  }
}

function capture(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', shell: isWindows });
  if (result.status !== 0) return null;
  return `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
}

function findPython() {
  if (process.env.PACESYNC_PYTHON) {
    const version = capture(process.env.PACESYNC_PYTHON, ['--version']);
    if (version) return { command: process.env.PACESYNC_PYTHON, version, prefix: [] };
    throw new Error(`PACESYNC_PYTHON="${process.env.PACESYNC_PYTHON}" is not a working Python interpreter`);
  }
  const candidates = isWindows
    ? [
        { command: 'python', prefix: [] },
        { command: 'py', prefix: ['-3.12'] },
        { command: 'py', prefix: ['-3'] }
      ]
    : [
        { command: 'python3', prefix: [] },
        { command: 'python', prefix: [] }
      ];
  for (const candidate of candidates) {
    const version = capture(candidate.command, [...candidate.prefix, '--version']);
    if (!version) continue;
    const match = /Python (\d+)\.(\d+)\.(\d+)/.exec(version);
    if (!match) continue;
    const [major, minor] = [Number(match[1]), Number(match[2])];
    if (major < 3 || (major === 3 && minor < 10)) continue;
    return { command: candidate.command, version: `${major}.${minor}.${match[3]}`, prefix: candidate.prefix };
  }
  throw new Error(
    'Python 3.10+ was not found. Install Python 3.12 from python.org (tick "Add python.exe to PATH") and re-run `npm run setup`. ' +
      'On Windows you can also set PACESYNC_PYTHON to the full path of python.exe.'
  );
}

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

  const python = findPython();
  console.log(`Python ${python.version} (${python.command}${python.prefix.length ? ` ${python.prefix.join(' ')}` : ''})`);

  if (!existsSync(venvPython)) {
    console.log(`\nCreating ${join('sidecar', '.venv')} ...`);
    run(python.command, [...python.prefix, '-m', 'venv', join(sidecarDir, '.venv')]);
  } else {
    console.log(`Reusing existing virtual environment: ${venvPython}`);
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

#!/usr/bin/env node
/**
 * One-command build.
 *
 *   node scripts/build.mjs            sidecar + renderer/main/preload bundles
 *   node scripts/build.mjs --dist     ...and electron-builder installers
 *   node scripts/build.mjs --skip-sidecar
 *
 * Produces:
 *   sidecar/dist/pacesync-sidecar/    PyInstaller onedir payload
 *   app/out/                          electron-vite output
 *   app/dist/                         installer + portable zip (with --dist)
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { capture, dirSizeBytes, findPython, formatBytes, isWindows, repoRoot, run } from './py-utils.mjs';

const root = repoRoot();
const appDir = join(root, 'app');
const sidecarOutput = join(root, 'sidecar', 'dist', 'pacesync-sidecar', isWindows ? 'pacesync-sidecar.exe' : 'pacesync-sidecar');

function ensureAppDependencies() {
  const electronBinary = join(
    appDir,
    'node_modules',
    'electron',
    'dist',
    isWindows ? 'electron.exe' : 'electron'
  );
  if (existsSync(join(appDir, 'node_modules')) && existsSync(electronBinary)) return;
  console.log('Installing app dependencies ...');
  const npm = isWindows ? 'npm.cmd' : 'npm';
  if (existsSync(join(appDir, 'package-lock.json'))) {
    run(npm, ['ci', '--prefix', 'app'], { cwd: root });
  } else {
    run(npm, ['install', '--prefix', 'app'], { cwd: root });
  }
}

function buildSidecar() {
  if (process.env.PACESYNC_SKIP_SIDECAR_BUILD === '1') {
    if (!existsSync(sidecarOutput)) {
      throw new Error('PACESYNC_SKIP_SIDECAR_BUILD=1 but the sidecar payload does not exist.');
    }
    console.log('Skipping sidecar build (already present).');
    return;
  }
  const python = findPython(root);
  console.log(`Building sidecar (${python.version}) ...`);
  run(python.command, [...python.prefix, join('build.py'), '--clean'], { cwd: join(root, 'sidecar') });
  if (!existsSync(sidecarOutput)) {
    throw new Error(`Sidecar build did not produce ${sidecarOutput}`);
  }
}

function buildApp() {
  const npm = isWindows ? 'npm.cmd' : 'npm';
  run(npm, ['--prefix', 'app', 'run', 'build'], { cwd: root });
}

function packageApp() {
  const npm = isWindows ? 'npm.cmd' : 'npm';
  run(npm, ['--prefix', 'app', 'run', 'dist'], { cwd: root });
}

function reportArtifacts(dist) {
  if (!existsSync(dist)) return;
  const files = readdirSync(dist)
    .filter((name) => /\.(exe|zip|blockmap|yml)$/i.test(name))
    .map((name) => ({ name, size: statSync(join(dist, name)).size }))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (files.length === 0) return;
  console.log('\nArtifacts:');
  for (const file of files) {
    console.log(`  ${file.name}  ${formatBytes(file.size)}`);
  }
}

function main() {
  const distMode = process.argv.includes('--dist');
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < 20) throw new Error(`Node.js >= 20 is required (found ${process.versions.node}).`);
  ensureAppDependencies();
  buildSidecar();
  buildApp();
  if (distMode) packageApp();
  console.log(`\nSidecar payload: ${formatBytes(dirSizeBytes(join(root, 'sidecar', 'dist', 'pacesync-sidecar')))}`);
  console.log(`Renderer bundles: ${formatBytes(dirSizeBytes(join(appDir, 'out')))}`);
  if (distMode) reportArtifacts(join(appDir, 'dist'));
  console.log('\nBuild complete.');
}

try {
  main();
} catch (error) {
  console.error(`\nBuild failed: ${error instanceof Error ? error.message : String(error)}`);
  if (error && typeof error === 'object' && 'exitCode' in error) process.exit(error.exitCode);
  process.exit(1);
}

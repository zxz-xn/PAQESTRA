#!/usr/bin/env node
/**
 * Synchronises the version from the root package.json (the single source of
 * truth) into app/package.json and the Python package. Refuses to run when the
 * versions would diverge silently.
 *
 * Usage: node scripts/sync-version.mjs [--check]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check');

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function main() {
  const rootPkg = readJson(join(root, 'package.json'));
  const version = rootPkg.version;
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Root package.json version "${version}" is not valid SemVer.`);
  }

  const problems = [];

  const appPkgPath = join(root, 'app', 'package.json');
  const appPkg = readJson(appPkgPath);
  if (appPkg.version !== version) {
    problems.push(`app/package.json is ${appPkg.version}, expected ${version}`);
    if (!checkOnly) {
      appPkg.version = version;
      writeJson(appPkgPath, appPkg);
    }
  }

  const initPath = join(root, 'sidecar', 'pacesync_sidecar', '__init__.py');
  let init = null;
  try {
    init = readFileSync(initPath, 'utf8');
  } catch {
    problems.push('sidecar/pacesync_sidecar/__init__.py not found');
  }
  if (init !== null) {
    const match = /__version__\s*=\s*"([^"]+)"/.exec(init);
    if (!match) {
      problems.push('__version__ missing in sidecar/pacesync_sidecar/__init__.py');
    } else if (match[1] !== version) {
      problems.push(`sidecar __version__ is ${match[1]}, expected ${version}`);
      if (!checkOnly) {
        writeFileSync(
          initPath,
          init.replace(/__version__\s*=\s*"([^"]+)"/, `__version__ = "${version}"`),
          'utf8'
        );
      }
    }
  }

  const pyprojectPath = join(root, 'sidecar', 'pyproject.toml');
  try {
    const pyproject = readFileSync(pyprojectPath, 'utf8');
    const match = /^version\s*=\s*"([^"]+)"/m.exec(pyproject);
    if (!match) {
      problems.push('version missing in sidecar/pyproject.toml');
    } else if (match[1] !== version) {
      problems.push(`sidecar/pyproject.toml is ${match[1]}, expected ${version}`);
      if (!checkOnly) {
        writeFileSync(
          pyprojectPath,
          pyproject.replace(/^version\s*=\s*"([^"]+)"/m, `version = "${version}"`),
          'utf8'
        );
      }
    }
  } catch {
    problems.push('sidecar/pyproject.toml not found');
  }

  if (checkOnly) {
    if (problems.length > 0) {
      console.error('Version mismatch:');
      for (const problem of problems) console.error(`  - ${problem}`);
      process.exit(1);
    }
    console.log(`Version is consistent: ${version}`);
    return;
  }
  console.log(
    problems.length === 0
      ? `Version already consistent: ${version}`
      : `Synchronised version ${version} (fixed: ${problems.length} file(s))`
  );
}

try {
  main();
} catch (error) {
  console.error(`Version sync failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

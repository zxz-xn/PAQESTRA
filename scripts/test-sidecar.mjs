#!/usr/bin/env node
/** Runs the Python sidecar test suite with the same interpreter the build uses. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { capture, findPython, repoRoot, run } from './py-utils.mjs';

const root = repoRoot();
const sidecarDir = join(root, 'sidecar');

try {
  if (!existsSync(join(sidecarDir, 'tests'))) {
    throw new Error('sidecar/tests does not exist.');
  }
  const python = findPython(root);
  console.log(`Running sidecar tests with ${python.command} (${python.version})`);
  const hasPytest = capture(python.command, [...python.prefix, '-c', 'import pytest'], sidecarDir);
  if (hasPytest === null) {
    throw new Error(
      'pytest is not installed for this interpreter. Run `npm run setup` first (or `python -m pip install "./sidecar[dev]"`).'
    );
  }
  run(python.command, [...python.prefix, '-m', 'pytest', '-q'], { cwd: sidecarDir });
  console.log('\nSidecar tests passed.');
} catch (error) {
  console.error(`\nSidecar tests failed: ${error instanceof Error ? error.message : String(error)}`);
  if (error && typeof error === 'object' && 'exitCode' in error) process.exit(error.exitCode);
  process.exit(1);
}

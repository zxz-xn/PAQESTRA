#!/usr/bin/env node
/**
 * Saves a PAQESTRA diagnostic report (or any app log) into logs/ with a
 * timestamped, device-tagged filename, without printing the content.
 *
 * Usage:
 *   Get-Clipboard -Raw | node scripts/save-diagnostic.mjs
 *   Get-Content .\report.txt -Raw | node scripts/save-diagnostic.mjs
 *   node scripts/save-diagnostic.mjs --clipboard
 *   node scripts/save-diagnostic.mjs --file .\report.txt
 *
 * The file name is diagnostics-YYYYMMDD-HHMMSS-<tag>.txt where <tag> is the
 * last 4 characters of the first redacted/plain UDID in the report, or
 * "manual" when no UDID is found.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const logsDir = join(root, 'logs');
const MAX_KEPT_FILES = 50;

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function timestamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

function readInput() {
  const file = argValue('--file');
  if (file) return readFileSync(file, 'utf8');
  if (process.argv.includes('--clipboard')) {
    if (process.platform !== 'win32') throw new Error('--clipboard is only supported on Windows');
    return execFileSync('powershell', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], {
      encoding: 'utf8'
    });
  }
  return readFileSync(0, 'utf8');
}

function detectTag(text) {
  const redacted = /\*\*\*([0-9A-Fa-f]{4})/.exec(text);
  if (redacted) return redacted[1].toUpperCase();
  const udid = /\b[0-9A-Fa-f]{8}-[0-9A-Fa-f]{16}\b/.exec(text);
  if (udid) return udid[0].slice(-4).toUpperCase();
  const serial = /\b[0-9A-Fa-f]{24}\b/.exec(text);
  if (serial) return serial[0].slice(-4).toUpperCase();
  return 'manual';
}

function uniquePath(baseName) {
  const dot = baseName.lastIndexOf('.');
  const stem = baseName.slice(0, dot);
  const extension = baseName.slice(dot);
  let candidate = join(logsDir, baseName);
  for (let index = 2; existsSync(candidate); index += 1) {
    candidate = join(logsDir, `${stem}-${index}${extension}`);
  }
  return candidate;
}

function pruneOldFiles() {
  const files = readdirSync(logsDir)
    .filter((name) => name !== 'README.md')
    .map((name) => ({
      name,
      path: join(logsDir, name),
      mtime: statSync(join(logsDir, name)).mtimeMs
    }))
    .sort((a, b) => b.mtime - a.mtime);
  for (const file of files.slice(MAX_KEPT_FILES)) {
    try {
      unlinkSync(file.path);
    } catch {
      // best effort
    }
  }
}

function main() {
  const content = readInput();
  if (!content || !content.trim()) {
    console.error('No diagnostic text received. Pipe a report into stdin or use --file/--clipboard.');
    process.exit(1);
  }
  const tag = argValue('--tag') ?? detectTag(content);
  const name = argValue('--name') ?? `diagnostics-${timestamp()}-${tag}.txt`;
  mkdirSync(logsDir, { recursive: true });
  const destination = uniquePath(name);
  writeFileSync(destination, content.endsWith('\n') ? content : `${content}\n`, 'utf8');
  pruneOldFiles();
  console.log(destination);
}

try {
  main();
} catch (error) {
  console.error(`Could not save the log: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

/**
 * Development helper: talks to the Python sidecar over stdio and prints the raw
 * JSON-RPC exchanges. Useful when debugging without the Electron UI.
 *
 *   node scripts/rpc-smoke.mjs [--python <path>] [--data-dir <path>]
 *
 * It starts the sidecar, sends app.version / device.list / diagnostics.report,
 * then shuts it down. No device is required.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function argValue(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const dataDir = argValue('--data-dir', mkdtempSync(join(tmpdir(), 'paqestra-rpc-')));
const exe = argValue('--exe', '');
const venvPython = join(
  root,
  'sidecar',
  '.venv',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'
);
const python = argValue('--python', process.env.PAQESTRA_PYTHON ?? (existsSync(venvPython) ? venvPython : 'python'));
const command = exe || python;
const commandArgs = exe
  ? ['--rpc', '--data-dir', dataDir, '--log-level', 'info']
  : ['-m', 'paqestra_sidecar', '--rpc', '--data-dir', dataDir, '--log-level', 'info'];

const child = spawn(command, commandArgs, {
  cwd: exe ? dirname(exe) : join(root, 'sidecar'),
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true
});
console.log(`sidecar: ${command}`);

let buffer = '';
let nextId = 1;
const pending = new Map();

function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 20_000);
    pending.set(id, { resolve, reject, timer });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
}

child.stdout.setEncoding('utf8');
child.stdout.on('data', (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf('\n');
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (line) {
      try {
        const message = JSON.parse(line);
        if (message.id && pending.has(Number(message.id))) {
          const { resolve, reject, timer } = pending.get(Number(message.id));
          pending.delete(Number(message.id));
          clearTimeout(timer);
          if (message.error) reject(new Error(JSON.stringify(message.error)));
          else resolve(message.result);
        } else {
          console.log('event', JSON.stringify(message));
        }
      } catch (error) {
        console.error('malformed line', line, error.message);
      }
    }
    newline = buffer.indexOf('\n');
  }
});
child.stderr.setEncoding('utf8');
child.stderr.on('data', (chunk) => process.stderr.write(chunk));

function shutdown() {
  try {
    child.stdin.end();
  } catch {
    // ignore
  }
  setTimeout(() => {
    if (child.exitCode === null) child.kill();
    try {
      rmSync(dataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }, 2_500).unref();
}

try {
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  for (const [method, params] of [
    ['app.version', undefined],
    ['device.list', undefined],
    ['diagnostics.report', undefined]
  ]) {
    const result = await request(method, params);
    console.log(`\n=== ${method} ===`);
    console.log(JSON.stringify(result, null, 2));
  }
  console.log('\nSidecar responded to every request.');
} catch (error) {
  console.error(`\nRPC smoke test failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  shutdown();
}

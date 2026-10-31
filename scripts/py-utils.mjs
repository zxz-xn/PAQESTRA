#!/usr/bin/env node
/**
 * Shared helpers for the repository's build scripts. Keeping Python discovery
 * in one place means `npm run build`, `npm run test:sidecar` and CI all agree.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const isWindows = process.platform === 'win32';

export function repoRoot() {
  return process.env.PACESYNC_REPO_ROOT ?? process.cwd();
}

export function sidecarVenvPython(root) {
  return join(root, 'sidecar', '.venv', isWindows ? 'Scripts' : 'bin', isWindows ? 'python.exe' : 'python');
}

/**
 * Windows requires a shell to launch `.cmd`/`.bat` shims such as npm, but a
 * shell splits arguments on spaces unless they are quoted. Everything else
 * (absolute interpreter paths, `py` launcher) is spawned directly.
 */
function needsShell(command) {
  return isWindows && /\.(cmd|bat)$/i.test(command);
}

function shellQuote(value) {
  if (!/[\s"&|<>^()%!]/.test(value)) return value;
  return `"${value.replace(/"/g, '\\"')}"`;
}

function spawnPlan(command, args, base) {
  if (!needsShell(command)) {
    return { file: command, args, options: { ...base, shell: false } };
  }
  return {
    file: shellQuote(command),
    args: args.map(shellQuote),
    options: { ...base, shell: true }
  };
}

export function capture(command, args, cwd) {
  const plan = spawnPlan(command, args, {
    encoding: 'utf8',
    cwd,
    env: process.env
  });
  const result = spawnSync(plan.file, plan.args, plan.options);
  if (result.status !== 0) return null;
  return `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
}

/** Finds a usable Python 3.10+ interpreter, preferring the sidecar venv. */
export function findPython(root) {
  const venv = sidecarVenvPython(root);
  if (existsSync(venv)) {
    const version = capture(venv, ['--version'], root);
    if (version) return { command: venv, prefix: [], version, venv: true };
  }
  if (process.env.PACESYNC_PYTHON) {
    const version = capture(process.env.PACESYNC_PYTHON, ['--version'], root);
    if (version) return { command: process.env.PACESYNC_PYTHON, prefix: [], version, venv: false };
    throw new Error(`PACESYNC_PYTHON is set but not executable: ${process.env.PACESYNC_PYTHON}`);
  }
  const candidates = isWindows
    ? [
        // Prefer the documented 3.12 runtime when the launcher is available;
        // pymobiledevice3 publishes wheels for it, newer interpreters do not
        // always do and would build from source.
        { command: 'py', prefix: ['-3.12'] },
        { command: 'python', prefix: [] },
        { command: 'py', prefix: ['-3'] }
      ]
    : [
        { command: 'python3.12', prefix: [] },
        { command: 'python3', prefix: [] },
        { command: 'python', prefix: [] }
      ];
  for (const candidate of candidates) {
    const version = capture(candidate.command, [...candidate.prefix, '--version'], root);
    if (!version) continue;
    const match = /Python (\d+)\.(\d+)/.exec(version);
    if (!match) continue;
    const major = Number(match[1]);
    const minor = Number(match[2]);
    if (major > 3 || (major === 3 && minor >= 10)) {
      return { command: candidate.command, prefix: candidate.prefix, version, venv: false };
    }
  }
  throw new Error(
    'Python 3.10+ was not found. Run `npm run setup` (it creates sidecar/.venv) or install Python 3.12 from python.org.'
  );
}

export function run(command, args, options = {}) {
  process.stdout.write(`> ${command} ${args.join(' ')}\n`);
  const plan = spawnPlan(command, args, {
    stdio: 'inherit',
    cwd: options.cwd,
    env: { ...process.env, ...(options.env ?? {}) }
  });
  const result = spawnSync(plan.file, plan.args, plan.options);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = new Error(`Command failed (exit ${result.status}): ${command} ${args.join(' ')}`);
    error.exitCode = result.status ?? 1;
    throw error;
  }
}

export function dirSizeBytes(directory) {
  if (!existsSync(directory)) return 0;
  let total = 0;
  for (const name of readdirSync(directory)) {
    const full = join(directory, name);
    const stats = statSync(full);
    total += stats.isDirectory() ? dirSizeBytes(full) : stats.size;
  }
  return total;
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GiB`;
}

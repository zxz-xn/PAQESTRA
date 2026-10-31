import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import { AppError, toAppErrorPayload, type AppErrorPayload } from '@shared/errors';
import { MAX_RPC_LINE_BYTES } from '@shared/channels';
import {
  isRpcNotification,
  isRpcResponse,
  NOTIFICATION_METHODS,
  type RpcEvent,
  type RpcMethodName,
  type RpcParams,
  type RpcResult,
} from '@shared/rpc';
import type { LogLevel } from '@shared/types';
import type { LogStore } from './logger';
import type { Paths } from './paths';

const READY_TIMEOUT_MS = 20_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 120_000;
const DEVICE_REQUEST_TIMEOUT_MS = 240_000;
const MAX_RESTARTS = 3;
const RESTART_WINDOW_MS = 30_000;

const LONG_RUNNING_METHODS = new Set<string>([
  'device.connect',
  'device.info',
  'diagnostics.report',
  'location.set',
  'location.clear',
]);

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
  timer: NodeJS.Timeout;
  method: string;
}

export class SidecarError extends AppError {
  constructor(payload: AppErrorPayload) {
    super(payload);
    this.name = 'SidecarError';
  }
}

export interface SidecarStatus {
  state: 'starting' | 'ready' | 'unavailable' | 'stopped';
  version: string | null;
  restarts: number;
}

/**
 * Owns the Python sidecar process and the line-delimited JSON-RPC channel.
 * Requests are multiplexed over stdio; notifications are forwarded as events.
 */
export class SidecarManager {
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly eventListeners = new Set<(event: RpcEvent) => void>();
  private readonly stateListeners = new Set<(status: SidecarStatus) => void>();
  private readyResolvers: Array<{ resolve: () => void; reject: (error: unknown) => void }> = [];
  private readyTimer: NodeJS.Timeout | null = null;
  private restartTimestamps: number[] = [];
  private shuttingDown = false;
  private status: SidecarStatus = { state: 'stopped', version: null, restarts: 0 };
  private readonly log: LogStore;
  private readonly paths: Paths;
  private readonly logLevel: LogLevel;
  private startedAt = 0;
  private startPromise: Promise<void> | null = null;
  private versionInfo: { sidecarVersion: string; pythonVersion: string; dataDir: string } | null =
    null;

  constructor(paths: Paths, log: LogStore, logLevel: LogLevel) {
    this.paths = paths;
    this.log = log;
    this.logLevel = logLevel;
  }

  getStatus(): SidecarStatus {
    return { ...this.status };
  }

  getVersionInfo(): { sidecarVersion: string; pythonVersion: string; dataDir: string } | null {
    return this.versionInfo ? { ...this.versionInfo } : null;
  }

  onEvent(listener: (event: RpcEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  onStateChange(listener: (status: SidecarStatus) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /** Starts the sidecar, or waits for an in-flight start / ready handshake. */
  async ensureReady(): Promise<void> {
    if (this.status.state === 'ready') return;
    if (this.startPromise) return this.startPromise;
    if (this.status.state === 'starting') return this.waitForReady();
    await this.start();
  }

  async start(): Promise<void> {
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.doStart().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async doStart(): Promise<void> {
    if (this.child) return;
    this.shuttingDown = false;
    this.setStatus({ state: 'starting', version: null, restarts: this.status.restarts });
    const command = this.resolveCommand();
    this.log.info('sidecar', `starting sidecar: ${command.file} ${command.args.join(' ')}`);
    let child: ChildProcessWithoutNullStreams;
    try {
      const childEnv: NodeJS.ProcessEnv = {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        PYTHONIOENCODING: 'utf-8',
        PACESYNC_DATA_DIR: this.paths.dataDir,
      };
      // Never inherit a host-wide ELECTRON_RUN_AS_NODE: the Python sidecar does
      // not care, but only the JS test harness may run in Node mode.
      delete childEnv.ELECTRON_RUN_AS_NODE;
      if (command.runAsNode) childEnv.ELECTRON_RUN_AS_NODE = '1';
      child = spawn(command.file, command.args, {
        cwd: command.cwd,
        env: childEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (error) {
      throw new SidecarError({
        code: 'E_SIDECAR_UNAVAILABLE',
        message: 'Could not launch the Pacesync sidecar process.',
        hint: 'Reinstall Pacesync. If you run from source, make sure Python 3.12+ and the sidecar dependencies are installed (npm run setup).',
        detail: String(error),
        retriable: true,
      });
    }
    this.child = child;
    this.buffer = '';
    this.startedAt = Date.now();
    this.attach(child);
    await this.waitForReady();
  }

  async stop(): Promise<void> {
    this.shuttingDown = true;
    const child = this.child;
    if (!child) {
      this.setStatus({ state: 'stopped', version: null, restarts: this.status.restarts });
      return;
    }
    try {
      // Best effort: ask the sidecar to restore the real location and exit.
      if (this.status.state === 'ready') {
        await this.request('sim.stop', { clear: true }, 6_000).catch(() => undefined);
        await this.request('location.clear', {}, 4_000).catch(() => undefined);
      }
    } catch {
      // Ignore: the process is terminated below regardless.
    }
    this.closeChild(child, 'shutdown');
    this.child = null;
    this.rejectPending(
      new SidecarError({
        code: 'E_SIDECAR_UNAVAILABLE',
        message: 'The Pacesync sidecar was shut down.',
        hint: 'Restart Pacesync to reconnect.',
        retriable: true,
      }),
    );
    this.setStatus({ state: 'stopped', version: null, restarts: this.status.restarts });
  }

  async request<M extends RpcMethodName>(
    method: M,
    params?: RpcParams<M>,
    timeoutMs?: number,
  ): Promise<RpcResult<M>> {
    if (!this.child || this.status.state !== 'ready') {
      throw new SidecarError({
        code: 'E_SIDECAR_UNAVAILABLE',
        message: 'The Pacesync background service is not ready.',
        hint: 'Wait a few seconds and retry. If the problem persists, open Settings → Logs and export the log bundle.',
        retriable: true,
      });
    }
    const id = this.nextId++;
    const timeout =
      timeoutMs ??
      (LONG_RUNNING_METHODS.has(method) ? DEVICE_REQUEST_TIMEOUT_MS : DEFAULT_REQUEST_TIMEOUT_MS);
    return new Promise<RpcResult<M>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new SidecarError({
            code: 'E_TIMEOUT',
            message: `The operation timed out after ${Math.round(timeout / 1000)}s.`,
            hint: 'Check the USB connection and the Diagnostics page, then retry.',
            detail: method,
            retriable: true,
          }),
        );
      }, timeout);
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
        method,
      });
      const line = JSON.stringify({ jsonrpc: '2.0', id, method, params: params ?? undefined });
      this.writeLine(line);
    });
  }

  private resolveCommand(): { file: string; args: string[]; cwd: string; runAsNode: boolean } {
    if (process.env.PACESYNC_SIDECAR_PATH) {
      const override = process.env.PACESYNC_SIDECAR_PATH;
      if (!existsSync(override) || !statSync(override).isFile()) {
        throw new SidecarError({
          code: 'E_SIDECAR_UNAVAILABLE',
          message: 'PACESYNC_SIDECAR_PATH does not point to a file.',
          hint: 'Unset PACESYNC_SIDECAR_PATH or point it at the sidecar executable.',
          detail: override,
        });
      }
      const args = ['--rpc', '--data-dir', this.paths.dataDir, '--log-level', this.logLevel];
      // `.mjs`/`.js` targets are test harnesses executed with Electron's Node.
      if (/\.(mjs|js)$/i.test(override)) {
        return {
          file: process.execPath,
          args: [override, ...args],
          cwd: this.paths.dataDir,
          runAsNode: true,
        };
      }
      return { file: override, args, cwd: this.paths.dataDir, runAsNode: false };
    }

    const packaged = join(
      this.paths.resourcesDir,
      'sidecar',
      process.platform === 'win32' ? 'pacesync-sidecar.exe' : 'pacesync-sidecar',
    );
    if (app.isPackaged && existsSync(packaged)) {
      return {
        file: packaged,
        args: ['--rpc', '--data-dir', this.paths.dataDir, '--log-level', this.logLevel],
        cwd: this.paths.dataDir,
        runAsNode: false,
      };
    }

    // Development: run the module from the sidecar source tree. Prefer the
    // repository virtual environment so `npm run dev` works right after
    // `npm run setup` even when `python` on PATH is a different interpreter.
    const sidecarDir = this.paths.sidecarDirDev;
    const venvPython = join(
      sidecarDir,
      '.venv',
      process.platform === 'win32' ? 'Scripts' : 'bin',
      process.platform === 'win32' ? 'python.exe' : 'python',
    );
    const python =
      process.env.PACESYNC_PYTHON ??
      (existsSync(venvPython) ? venvPython : process.platform === 'win32' ? 'python' : 'python3');
    return {
      file: python,
      args: [
        '-m',
        'pacesync_sidecar',
        '--rpc',
        '--data-dir',
        this.paths.dataDir,
        '--log-level',
        this.logLevel,
      ],
      cwd: existsSync(sidecarDir) ? sidecarDir : process.cwd(),
      runAsNode: false,
    };
  }

  private attach(child: ChildProcessWithoutNullStreams): void {
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => this.onStdout(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      for (const line of chunk.split(/\r?\n/)) {
        if (line.trim()) this.log.log('debug', 'sidecar-stderr', line.trim(), 'sidecar');
      }
    });
    child.on('error', (error) => {
      this.log.error('sidecar', `sidecar process error: ${String(error)}`);
      this.onExit(1, null);
    });
    child.on('exit', (code, signal) => {
      this.onExit(code, signal);
    });
    child.stdin.on('error', () => {
      // Broken pipe surfaces as an exit event; ignore here.
    });
  }

  private onStdout(chunk: string): void {
    this.buffer += chunk;
    if (Buffer.byteLength(this.buffer, 'utf8') > MAX_RPC_LINE_BYTES) {
      this.log.error('sidecar', 'sidecar emitted an oversized protocol line; restarting');
      this.buffer = '';
      if (this.child) this.closeChild(this.child, 'oversized-line');
      return;
    }
    let newlineIndex = this.buffer.indexOf('\n');
    while (newlineIndex >= 0) {
      const line = this.buffer.slice(0, newlineIndex).trim();
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (line) this.handleLine(line);
      newlineIndex = this.buffer.indexOf('\n');
    }
  }

  private handleLine(line: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      this.log.warn('sidecar', `ignored malformed protocol line: ${String(error)}`);
      return;
    }
    if (isRpcResponse(parsed)) {
      const id = typeof parsed.id === 'number' ? parsed.id : Number(parsed.id);
      const pending = this.pending.get(id);
      if (!pending) return;
      this.pending.delete(id);
      clearTimeout(pending.timer);
      if ('error' in parsed) {
        const data = parsed.error.data;
        pending.reject(
          new SidecarError({
            code: data?.code ?? 'E_INTERNAL',
            message: parsed.error.message || data?.message || 'The sidecar reported an error.',
            hint: data?.hint ?? 'Open the Diagnostics page for details.',
            ...(data?.detail ? { detail: data.detail } : {}),
            retriable: data?.retriable ?? false,
          }),
        );
        return;
      }
      pending.resolve(parsed.result);
      return;
    }
    if (isRpcNotification(parsed)) {
      this.handleNotification(parsed.method, parsed.params);
      return;
    }
    this.log.warn('sidecar', 'ignored unknown protocol message');
  }

  private handleNotification(method: string, params: unknown): void {
    const type = NOTIFICATION_METHODS[method];
    if (!type) {
      this.log.warn('sidecar', `unknown sidecar notification: ${method}`);
      return;
    }
    if (method === 'log') {
      const payload = params as {
        entry?: { level: LogLevel; scope: string; message: string; time: string; source?: string };
      };
      if (payload?.entry) {
        this.log.addSidecarEntry({
          time: payload.entry.time,
          level: payload.entry.level,
          scope: payload.entry.scope,
          message: payload.entry.message,
          source: 'sidecar',
        });
      }
      return;
    }
    if (method === 'sidecar.ready') {
      const payload = params as {
        version?: string;
        protocolVersion?: number;
        pythonVersion?: string;
        dataDir?: string;
      };
      this.versionInfo = {
        sidecarVersion: payload?.version ?? 'unknown',
        pythonVersion: payload?.pythonVersion ?? 'unknown',
        dataDir: payload?.dataDir ?? this.paths.dataDir,
      };
      this.setStatus({
        state: 'ready',
        version: payload?.version ?? null,
        restarts: this.status.restarts,
      });
      if (this.readyTimer) {
        clearTimeout(this.readyTimer);
        this.readyTimer = null;
      }
      for (const waiter of this.readyResolvers.splice(0)) waiter.resolve();
      this.sendEvent({
        type: 'sidecar.ready',
        version: payload?.version ?? 'unknown',
        protocolVersion: payload?.protocolVersion ?? 1,
      });
      return;
    }
    this.sendEvent({ type, ...(params as object) } as RpcEvent);
  }

  private sendEvent(event: RpcEvent): void {
    for (const listener of this.eventListeners) {
      try {
        listener(event);
      } catch (error) {
        this.log.warn('sidecar', `event listener failed: ${String(error)}`);
      }
    }
  }

  private writeLine(line: string): void {
    const child = this.child;
    if (!child || child.killed) return;
    try {
      child.stdin.write(`${line}\n`, 'utf8');
    } catch (error) {
      this.log.error('sidecar', `failed to write to sidecar: ${String(error)}`);
    }
  }

  private waitForReady(): Promise<void> {
    if (this.status.state === 'ready') return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const waiter = { resolve, reject };
      this.readyResolvers.push(waiter);
      this.readyTimer = setTimeout(() => {
        this.readyResolvers = this.readyResolvers.filter((item) => item !== waiter);
        reject(
          new SidecarError({
            code: 'E_SIDECAR_UNAVAILABLE',
            message: 'The Pacesync background service did not become ready in time.',
            hint: 'Check that Python 3.12+ and the sidecar dependencies are installed, then restart Pacesync. Details are in the log.',
            retriable: true,
          }),
        );
      }, READY_TIMEOUT_MS);
    });
  }

  private onExit(code: number | null, signal: NodeJS.Signals | null): void {
    this.child = null;
    if (this.readyTimer) {
      clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }
    this.rejectPending(
      new SidecarError({
        code: 'E_SIDECAR_CRASHED',
        message: 'The Pacesync background service stopped unexpectedly.',
        hint: 'Pacesync restarts it automatically. If this keeps happening, export the log bundle from the Logs page.',
        detail: `exit code ${String(code)}${signal ? ` signal ${signal}` : ''}`,
        retriable: true,
      }),
    );
    for (const waiter of this.readyResolvers.splice(0)) {
      waiter.reject(
        new SidecarError({
          code: 'E_SIDECAR_UNAVAILABLE',
          message: 'The Pacesync background service exited during startup.',
          hint: 'Export the log bundle from the Logs page and check the sidecar section.',
          retriable: true,
        }),
      );
    }
    if (this.shuttingDown) {
      this.setStatus({ state: 'stopped', version: null, restarts: this.status.restarts });
      return;
    }
    this.log.warn(
      'sidecar',
      `sidecar exited (code=${String(code)}, signal=${String(signal)}) after ${Date.now() - this.startedAt}ms`,
    );
    this.setStatus({ state: 'unavailable', version: null, restarts: this.status.restarts });
    const now = Date.now();
    this.restartTimestamps = this.restartTimestamps.filter(
      (stamp) => now - stamp < RESTART_WINDOW_MS,
    );
    if (this.restartTimestamps.length >= MAX_RESTARTS) {
      this.log.error('sidecar', 'sidecar crash-loop detected; automatic restart disabled');
      this.sendEvent({
        type: 'error',
        context: 'sidecar',
        error: {
          code: 'E_SIDECAR_CRASHED',
          message: 'The Pacesync background service keeps crashing.',
          hint: 'Open the Logs page, export the log bundle, and check that Python 3.12+ and the sidecar dependencies are installed.',
          retriable: false,
        },
      });
      return;
    }
    this.restartTimestamps.push(now);
    this.status.restarts += 1;
    setTimeout(() => {
      if (this.shuttingDown) return;
      this.start().catch((error: unknown) => {
        this.log.error('sidecar', `sidecar restart failed: ${String(error)}`);
        this.sendEvent({ type: 'error', context: 'sidecar', error: toAppErrorPayload(error) });
      });
    }, 1_000 * this.restartTimestamps.length);
  }

  private closeChild(child: ChildProcessWithoutNullStreams, reason: string): void {
    try {
      child.stdin.end();
    } catch {
      // ignore
    }
    const killTimer = setTimeout(() => {
      if (child.exitCode === null) {
        this.log.warn('sidecar', `force terminating sidecar (${reason})`);
        child.kill();
      }
    }, 3_000);
    killTimer.unref();
    child.once('exit', () => clearTimeout(killTimer));
  }

  private rejectPending(error: unknown): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      this.pending.delete(id);
      pending.reject(error);
    }
  }

  private setStatus(status: SidecarStatus): void {
    this.status = status;
    for (const listener of this.stateListeners) {
      try {
        listener({ ...status });
      } catch {
        // ignore listener failures
      }
    }
  }
}

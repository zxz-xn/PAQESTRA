import { BrowserWindow } from 'electron';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { redactText } from '@shared/errors';
import { CHANNELS } from '@shared/channels';
import type { LogEntry, LogLevel } from '@shared/types';

const LEVEL_ORDER: Record<LogLevel, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
};

const MAX_ENTRIES = 5000;
const MAX_LOG_FILES = 14;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

export interface LogQuery {
  level?: LogLevel;
  limit?: number;
}

/**
 * Unified application log: a bounded in-memory ring, a rotating daily file and
 * a live stream to the renderer. All values are redacted before storage.
 */
export class LogStore {
  private entries: LogEntry[] = [];
  private readonly logsDir: string;
  private currentFile: string | null = null;
  private currentSize = 0;
  private listeners = new Set<(entry: LogEntry) => void>();

  constructor(logsDir: string) {
    this.logsDir = logsDir;
    mkdirSync(logsDir, { recursive: true });
    this.pruneOldFiles();
  }

  log(level: LogLevel, scope: string, message: string, source: LogEntry['source'] = 'app'): void {
    const entry: LogEntry = {
      time: new Date().toISOString(),
      level,
      source,
      scope,
      message: redactText(message),
    };
    this.push(entry);
    this.persist(entry);
    for (const listener of this.listeners) {
      try {
        listener(entry);
      } catch {
        // A failing listener must never break logging.
      }
    }
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(CHANNELS.logsEntry, entry);
    }
  }

  debug(scope: string, message: string): void {
    this.log('debug', scope, message);
  }

  info(scope: string, message: string): void {
    this.log('info', scope, message);
  }

  warn(scope: string, message: string): void {
    this.log('warn', scope, message);
  }

  error(scope: string, message: string): void {
    this.log('error', scope, message);
  }

  addSidecarEntry(entry: LogEntry): void {
    this.log(entry.level, entry.scope, entry.message, 'sidecar');
  }

  onEntry(listener: (entry: LogEntry) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  tail(query: LogQuery = {}): LogEntry[] {
    const threshold = query.level ? LEVEL_ORDER[query.level] : 0;
    const filtered = this.entries.filter((entry) => LEVEL_ORDER[entry.level] >= threshold);
    const limit = Math.min(Math.max(query.limit ?? 1000, 1), MAX_ENTRIES);
    return filtered.slice(-limit).map((entry) => ({ ...entry }));
  }

  clear(): void {
    this.entries = [];
  }

  /** Writes a zip archive with every rotated log file plus a metadata sheet. */
  exportZip(destination: string): string {
    const files: Record<string, Uint8Array> = {};
    for (const name of readdirSync(this.logsDir)) {
      if (!name.endsWith('.log')) continue;
      const full = join(this.logsDir, name);
      try {
        files[name] = new Uint8Array(readFileSync(full));
      } catch {
        // Skip unreadable files rather than failing the whole export.
      }
    }
    const summary = [
      'Pacesync log bundle',
      `created: ${new Date().toISOString()}`,
      `entries in memory: ${this.entries.length}`,
      '',
      'This archive contains application logs only. Device identifiers are redacted.',
      '',
    ].join('\n');
    files['README.txt'] = strToU8(summary);
    const archive = zipSync(files, { level: 6 });
    writeFileSync(destination, archive);
    return destination;
  }

  private push(entry: LogEntry): void {
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_ENTRIES);
    }
  }

  private persist(entry: LogEntry): void {
    try {
      const line = `${entry.time} ${entry.level.toUpperCase().padEnd(5)} [${entry.source}/${entry.scope}] ${entry.message}\n`;
      const bytes = Buffer.byteLength(line, 'utf8');
      if (!this.currentFile || this.currentSize + bytes > MAX_FILE_BYTES) {
        this.currentFile = this.rotateFileName();
        this.currentSize = 0;
      }
      appendFileSync(this.currentFile, line, 'utf8');
      this.currentSize += bytes;
    } catch (error) {
      // Logging must not throw; report to stderr for external diagnostics only.
      process.stderr.write(`[logger] failed to write log file: ${String(error)}\n`);
    }
  }

  private rotateFileName(): string {
    const day = new Date().toISOString().slice(0, 10);
    const base = join(this.logsDir, `pacesync-${day}`);
    if (!existsSync(`${base}.log`)) return `${base}.log`;
    for (let index = 2; index < 1000; index += 1) {
      const candidate = `${base}-${index}.log`;
      if (!existsSync(candidate)) return candidate;
    }
    return `${base}-overflow.log`;
  }

  private pruneOldFiles(): void {
    try {
      const files = readdirSync(this.logsDir)
        .filter((name) => /^pacesync-.*\.log$/.test(name))
        .map((name) => ({
          name,
          path: join(this.logsDir, name),
          mtime: statSync(join(this.logsDir, name)).mtimeMs,
        }))
        .sort((a, b) => b.mtime - a.mtime);
      for (const file of files.slice(MAX_LOG_FILES)) {
        unlinkSync(file.path);
      }
    } catch {
      // Pruning is best effort.
    }
  }
}

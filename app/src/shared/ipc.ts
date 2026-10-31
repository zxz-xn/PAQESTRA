/**
 * The complete, explicit surface exposed by the preload script through
 * `contextBridge`. The renderer must not touch Node.js, Electron or the
 * filesystem directly; every capability below is validated in the main process.
 */

import type {
  AppInfo,
  AppSettings,
  FileDialogFilter,
  FileDialogResult,
  LogEntry,
  LogLevel,
  Preferences,
  UpdateCheckResult,
  WindowCommand,
} from './types';
import type { RpcEvent, RpcMethodName, RpcParams, RpcResult } from './rpc';
import type { AppErrorPayload } from './errors';

export type Unsubscribe = () => void;

/** Envelope used by every invoke-style IPC handler so errors survive transport. */
export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: AppErrorPayload };

export interface LogQuery {
  level?: LogLevel;
  limit?: number;
}

export interface LogExportResult {
  canceled: boolean;
  path: string | null;
}

export interface PacesyncApi {
  /** Static build/runtime information for the About and Settings pages. */
  readonly app: {
    getInfo(): Promise<AppInfo>;
    quit(): void;
    relaunch(): void;
    openExternal(url: string): Promise<void>;
    /** Opens a directory inside the Pacesync data directory in the OS file manager. */
    openPath(path: string): Promise<void>;
  };

  readonly window: {
    command(command: WindowCommand): Promise<void>;
    isMaximized(): Promise<boolean>;
    onMaximizedChange(callback: (maximized: boolean) => void): Unsubscribe;
  };

  readonly prefs: {
    get(): Promise<Preferences>;
    update(patch: Partial<Preferences>): Promise<Preferences>;
    onChanged(callback: (preferences: Preferences) => void): Unsubscribe;
  };

  /** Calls a sidecar JSON-RPC method; rejects with an AppErrorPayload-shaped error. */
  rpc<M extends RpcMethodName>(method: M, params?: RpcParams<M>): Promise<RpcResult<M>>;

  /** Subscribes to sidecar notifications (device, simulation, tunnel, errors). */
  onEvent(callback: (event: RpcEvent) => void): Unsubscribe;

  readonly logs: {
    tail(query?: LogQuery): Promise<LogEntry[]>;
    clear(): Promise<void>;
    export(): Promise<LogExportResult>;
    onEntry(callback: (entry: LogEntry) => void): Unsubscribe;
  };

  readonly dialogs: {
    openFile(options: { title: string; filters: FileDialogFilter[] }): Promise<FileDialogResult>;
    saveFile(options: {
      title: string;
      defaultPath?: string;
      filters: FileDialogFilter[];
    }): Promise<FileDialogResult>;
    selectDirectory(options: { title: string }): Promise<FileDialogResult>;
  };

  readonly files: {
    readText(path: string, maxBytes?: number): Promise<string>;
    writeText(path: string, content: string): Promise<void>;
  };

  readonly update: {
    check(force?: boolean): Promise<UpdateCheckResult>;
  };

  readonly diagnostics: {
    copy(text: string): Promise<void>;
    save(text: string): Promise<LogExportResult>;
  };

  readonly settings: {
    /** Reads the sidecar-owned settings (map provider, speeds, units...). */
    get(): Promise<AppSettings>;
    update(patch: Partial<AppSettings>): Promise<AppSettings>;
  };

  readonly shell: {
    /** Navigates the renderer; used by tray/menu actions. */
    onNavigate(callback: (path: string) => void): Unsubscribe;
  };
}

declare global {
  interface Window {
    pacesync: PacesyncApi;
  }
}

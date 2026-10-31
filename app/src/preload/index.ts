import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS } from '@shared/channels';
import type { AppErrorPayload } from '@shared/errors';
import type { IpcResult, PaqestraApi } from '@shared/ipc';
import type { RpcEvent, RpcMethodName, RpcParams, RpcResult } from '@shared/rpc';
import type {
  AppInfo,
  AppSettings,
  FileDialogFilter,
  LogEntry,
  Preferences,
  UpdateCheckResult,
  WindowCommand,
} from '@shared/types';

/**
 * Bridge between the sandboxed renderer and the privileged main process.
 * Only the functions listed here are exposed; no Node.js primitive is leaked.
 */
async function invoke<T>(channel: string, args?: unknown): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, args)) as IpcResult<T> | undefined;
  if (!result || typeof result !== 'object' || typeof result.ok !== 'boolean') {
    throw Object.assign(new Error('The PAQESTRA main process returned an invalid response.'), {
      code: 'E_INTERNAL',
      hint: 'Restart PAQESTRA. If the problem persists, export the log bundle.',
    } satisfies Partial<AppErrorPayload>);
  }
  if (!result.ok) {
    const error = new Error(result.error.message) as Error & AppErrorPayload;
    error.name = 'AppError';
    error.code = result.error.code;
    error.hint = result.error.hint;
    error.detail = result.error.detail;
    error.retriable = result.error.retriable ?? false;
    throw error;
  }
  return result.value;
}

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: PaqestraApi = {
  app: {
    getInfo: () => invoke<AppInfo>(CHANNELS.appGetInfo),
    quit: () => {
      void invoke<void>(CHANNELS.appQuit);
    },
    relaunch: () => {
      void invoke<void>(CHANNELS.appRelaunch);
    },
    openExternal: (url: string) => invoke<void>(CHANNELS.appOpenExternal, { url }),
    openPath: (path: string) => invoke<void>(CHANNELS.appOpenPath, { path }),
  },

  window: {
    command: (command: WindowCommand) => invoke<void>(CHANNELS.windowCommand, { command }),
    isMaximized: () => invoke<boolean>(CHANNELS.windowIsMaximized),
    onMaximizedChange: (callback) => subscribe<boolean>(CHANNELS.windowMaximizedChanged, callback),
  },

  prefs: {
    get: () => invoke<Preferences>(CHANNELS.prefsGet),
    update: (patch) => invoke<Preferences>(CHANNELS.prefsUpdate, patch),
    onChanged: (callback) => subscribe<Preferences>(CHANNELS.prefsChanged, callback),
  },

  rpc: <M extends RpcMethodName>(method: M, params?: RpcParams<M>) =>
    invoke<RpcResult<M>>(CHANNELS.rpcCall, { method, params }),

  onEvent: (callback) => subscribe<RpcEvent>(CHANNELS.rpcEvent, callback),

  logs: {
    tail: (query) => invoke<LogEntry[]>(CHANNELS.logsTail, query),
    clear: () => invoke<void>(CHANNELS.logsClear),
    export: () => invoke<{ canceled: boolean; path: string | null }>(CHANNELS.logsExport),
    onEntry: (callback) => subscribe<LogEntry>(CHANNELS.logsEntry, callback),
  },

  dialogs: {
    openFile: (options: { title: string; filters: FileDialogFilter[] }) =>
      invoke<{ canceled: boolean; path: string | null }>(CHANNELS.dialogOpenFile, options),
    saveFile: (options: { title: string; defaultPath?: string; filters: FileDialogFilter[] }) =>
      invoke<{ canceled: boolean; path: string | null }>(CHANNELS.dialogSaveFile, options),
    selectDirectory: (options: { title: string }) =>
      invoke<{ canceled: boolean; path: string | null }>(CHANNELS.dialogSelectDirectory, options),
  },

  files: {
    readText: (path: string, maxBytes?: number) =>
      invoke<string>(CHANNELS.filesReadText, { path, maxBytes }),
    writeText: (path: string, content: string) =>
      invoke<void>(CHANNELS.filesWriteText, { path, content }),
  },

  update: {
    check: (force) => invoke<UpdateCheckResult>(CHANNELS.updateCheck, { force }),
  },

  diagnostics: {
    copy: (text: string) => invoke<void>(CHANNELS.diagnosticsCopy, { text }),
    save: (text: string) =>
      invoke<{ canceled: boolean; path: string | null }>(CHANNELS.diagnosticsSave, { text }),
  },

  settings: {
    get: () => invoke<AppSettings>(CHANNELS.rpcCall, { method: 'settings.get' }),
    update: (patch: Partial<AppSettings>) =>
      invoke<AppSettings>(CHANNELS.rpcCall, { method: 'settings.set', params: { patch } }),
  },

  shell: {
    onNavigate: (callback) => subscribe<string>(CHANNELS.shellNavigate, callback),
  },
};

contextBridge.exposeInMainWorld('paqestra', api);

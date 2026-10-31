import { app, clipboard, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, normalize, relative, resolve } from 'node:path';
import { z } from 'zod';
import { CHANNELS } from '@shared/channels';
import { AppError, toAppErrorPayload } from '@shared/errors';
import type { IpcResult } from '@shared/ipc';
import type { RpcMethodName } from '@shared/rpc';
import type { AppInfo, FileDialogFilter, Preferences } from '@shared/types';
import type { LogStore } from './logger';
import type { Paths } from './paths';
import type { PreferenceStore } from './prefs';
import type { SidecarManager } from './sidecar';
import type { UpdateService } from './update';
import type { WindowController } from './window';
import {
  assertSafeExternalUrl,
  IPC_SCHEMAS,
  isKnownRpcMethod,
  RPC_PARAM_SCHEMAS,
} from './validation';

export interface IpcDependencies {
  paths: Paths;
  prefs: PreferenceStore;
  log: LogStore;
  sidecar: SidecarManager;
  windows: WindowController;
  updates: UpdateService;
  quit(): void;
  relaunch(): void;
}

const MAX_TEXT_BYTES = 10 * 1024 * 1024;
const noArgsSchema = z.undefined().optional();

type ParseableSchema<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false; error: z.ZodError };
};

/**
 * Restricts filesystem access to paths the user explicitly picked in a native
 * dialog plus the app's own data directory. The renderer never gets a general
 * filesystem capability.
 */
class PathGuard {
  private readonly allowed = new Set<string>();

  constructor(private readonly dataDir: string) {}

  allow(path: string): void {
    this.allowed.add(resolve(path));
  }

  assertAllowed(raw: string): string {
    if (!isAbsolute(raw) || raw.includes('\0')) {
      throw new AppError({
        code: 'E_IO',
        message: 'The requested file path is not valid.',
        hint: 'Pick the file with the Open dialog instead of typing a path.',
      });
    }
    const candidate = resolve(normalize(raw));
    const rel = relative(this.dataDir, candidate);
    const inDataDir = rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
    if (this.allowed.has(candidate) || inDataDir) return candidate;
    throw new AppError({
      code: 'E_IO',
      message: 'PAQESTRA only reads or writes files you selected in a file dialog.',
      hint: 'Use the Import/Export buttons to pick the file location.',
    });
  }
}

export function registerIpc(deps: IpcDependencies): void {
  const { paths, prefs, log, sidecar, windows, updates } = deps;
  const guard = new PathGuard(paths.dataDir);

  function wrap<TArgs, TResult>(
    channel: string,
    schema: ParseableSchema<TArgs>,
    handler: (args: TArgs, event: IpcMainInvokeEvent) => Promise<TResult> | TResult,
  ): void {
    ipcMain.handle(channel, async (event, rawArgs: unknown): Promise<IpcResult<TResult>> => {
      try {
        assertTrustedSender(event, windows);
        const parsed = schema.safeParse(rawArgs);
        if (!parsed.success) {
          throw new AppError({
            code: 'E_INVALID_PARAMS',
            message: `Invalid arguments for ${channel}.`,
            hint: 'Update PAQESTRA to the latest version. If the problem persists, report it with the log bundle.',
            detail: parsed.error.issues
              .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
              .join('; '),
          });
        }
        const value = await handler(parsed.data, event);
        return { ok: true, value };
      } catch (error) {
        const payload = toAppErrorPayload(error);
        log.warn('ipc', `${channel} failed: ${payload.code} ${payload.message}`);
        return { ok: false, error: payload };
      }
    });
  }

  // --------------------------------------------------------------------- app
  wrap(CHANNELS.appGetInfo, noArgsSchema, async (): Promise<AppInfo> => {
    const version = sidecar.getVersionInfo();
    return {
      name: 'PAQESTRA',
      version: app.getVersion(),
      electron: process.versions.electron ?? 'unknown',
      chrome: process.versions.chrome ?? 'unknown',
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      userDataDir: paths.dataDir,
      logsDir: paths.logsDir,
      sidecarVersion: version?.sidecarVersion ?? null,
      isPackaged: app.isPackaged,
      commit: process.env.PAQESTRA_COMMIT ?? null,
    };
  });

  wrap(CHANNELS.appQuit, noArgsSchema, () => {
    deps.quit();
  });

  wrap(CHANNELS.appRelaunch, noArgsSchema, () => {
    deps.relaunch();
  });

  wrap(CHANNELS.appOpenExternal, IPC_SCHEMAS.appOpenExternal, async ({ url }) => {
    const parsed = assertSafeExternalUrl(url);
    await shell.openExternal(parsed.toString());
  });

  wrap(CHANNELS.appOpenPath, IPC_SCHEMAS.appOpenPath, async ({ path }) => {
    const resolved = resolve(normalize(path));
    const rel = relative(paths.dataDir, resolved);
    const insideDataDir = rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
    if (!insideDataDir) {
      throw new AppError({
        code: 'E_IO',
        message: 'PAQESTRA only opens folders inside its own data directory.',
        hint: `The data directory is ${paths.dataDir}. Use the buttons on the Settings page.`,
      });
    }
    if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
      throw new AppError({
        code: 'E_IO',
        message: 'The folder does not exist yet.',
        hint: 'Run the app once so PAQESTRA can create its data directory, then retry.',
      });
    }
    const failure = await shell.openPath(resolved);
    if (failure) {
      throw new AppError({
        code: 'E_IO',
        message: 'Windows could not open the folder.',
        hint: 'Open the path manually from File Explorer.',
        detail: failure,
      });
    }
  });

  // ------------------------------------------------------------------ window
  wrap(CHANNELS.windowCommand, IPC_SCHEMAS.windowCommand, ({ command }) => {
    const win = windows.get();
    if (!win) return;
    if (command === 'minimize') win.minimize();
    if (command === 'maximize-toggle') {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    }
    if (command === 'close') win.close();
  });

  wrap(CHANNELS.windowIsMaximized, noArgsSchema, () => windows.get()?.isMaximized() ?? false);

  // ------------------------------------------------------------------- prefs
  wrap(CHANNELS.prefsGet, noArgsSchema, (): Preferences => prefs.get());

  wrap(CHANNELS.prefsUpdate, IPC_SCHEMAS.prefsUpdate, (patch): Preferences => {
    const next = prefs.update(patch as Partial<Preferences>);
    windows.applyTheme(next);
    if (patch.launchAtLogin !== undefined) {
      try {
        app.setLoginItemSettings({ openAtLogin: next.launchAtLogin });
      } catch (error) {
        log.warn('prefs', `could not update login item: ${String(error)}`);
      }
    }
    return next;
  });

  // --------------------------------------------------------------------- rpc
  wrap(CHANNELS.rpcCall, IPC_SCHEMAS.rpcCall, async ({ method, params }) => {
    if (!isKnownRpcMethod(method)) {
      throw new AppError({
        code: 'E_INVALID_PARAMS',
        message: `Unknown RPC method: ${method}`,
        hint: 'This build of PAQESTRA does not support the requested operation. Update the app.',
      });
    }
    const parsed = RPC_PARAM_SCHEMAS[method]?.safeParse(params);
    if (parsed && !parsed.success) {
      throw new AppError({
        code: 'E_INVALID_PARAMS',
        message: `Invalid parameters for ${method}.`,
        hint: 'Check the entered values and try again.',
        detail: parsed.error.issues
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('; '),
      });
    }
    await sidecar.ensureReady();
    return sidecar.request(
      method as RpcMethodName,
      (parsed && parsed.success ? parsed.data : params) as never,
    );
  });

  // -------------------------------------------------------------------- logs
  wrap(CHANNELS.logsTail, IPC_SCHEMAS.logsTail, (query) => log.tail(query ?? {}));

  wrap(CHANNELS.logsClear, noArgsSchema, () => {
    log.clear();
  });

  wrap(CHANNELS.logsExport, noArgsSchema, async () => {
    const win = windows.get();
    const options: Electron.SaveDialogOptions = {
      title: 'Export log bundle',
      defaultPath: join(
        paths.dataDir,
        `paqestra-logs-${new Date().toISOString().slice(0, 10)}.zip`,
      ),
      filters: [{ name: 'Zip archive', extensions: ['zip'] }],
    };
    const result = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { canceled: true, path: null };
    guard.allow(result.filePath);
    const written = log.exportZip(result.filePath);
    log.info('logs', 'log bundle exported');
    return { canceled: false, path: written };
  });

  // ------------------------------------------------------------- dialogs/files
  wrap(CHANNELS.dialogOpenFile, IPC_SCHEMAS.dialogOpenFile, async ({ title, filters }) => {
    const win = windows.get();
    const options: Electron.OpenDialogOptions = {
      title,
      properties: ['openFile'],
      filters: toDialogFilters(filters),
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    const file = result.filePaths[0] ?? null;
    if (file) guard.allow(file);
    return { canceled: result.canceled || !file, path: file };
  });

  wrap(
    CHANNELS.dialogSaveFile,
    IPC_SCHEMAS.dialogSaveFile,
    async ({ title, defaultPath, filters }) => {
      const win = windows.get();
      const options: Electron.SaveDialogOptions = {
        title,
        ...(defaultPath ? { defaultPath } : {}),
        filters: toDialogFilters(filters),
      };
      const result = win
        ? await dialog.showSaveDialog(win, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return { canceled: true, path: null };
      guard.allow(result.filePath);
      return { canceled: false, path: result.filePath };
    },
  );

  wrap(CHANNELS.dialogSelectDirectory, IPC_SCHEMAS.dialogSelectDirectory, async ({ title }) => {
    const win = windows.get();
    const options: Electron.OpenDialogOptions = {
      title,
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    const directory = result.filePaths[0] ?? null;
    if (directory) guard.allow(directory);
    return { canceled: result.canceled || !directory, path: directory };
  });

  wrap(CHANNELS.filesReadText, IPC_SCHEMAS.filesReadText, ({ path, maxBytes }) => {
    const allowed = guard.assertAllowed(path);
    const stats = statSync(allowed);
    if (!stats.isFile()) {
      throw new AppError({
        code: 'E_IO',
        message: 'The selected path is not a file.',
        hint: 'Choose a route file (JSON, GPX or TXT).',
      });
    }
    const limit = Math.min(maxBytes ?? MAX_TEXT_BYTES, MAX_TEXT_BYTES);
    if (stats.size > limit) {
      throw new AppError({
        code: 'E_IO',
        message: `The file is larger than ${(limit / 1024 / 1024).toFixed(0)} MB.`,
        hint: 'Route files are usually only a few kilobytes. Split or shrink the file and retry.',
      });
    }
    const buffer = readFileSync(allowed);
    if (buffer.includes(0)) {
      throw new AppError({
        code: 'E_IO',
        message: 'The file looks binary, not a route file.',
        hint: 'Choose a UTF-8 JSON, GPX or TXT route file.',
      });
    }
    return buffer.toString('utf8');
  });

  wrap(CHANNELS.filesWriteText, IPC_SCHEMAS.filesWriteText, ({ path, content }) => {
    const allowed = guard.assertAllowed(path);
    if (Buffer.byteLength(content, 'utf8') > MAX_TEXT_BYTES) {
      throw new AppError({
        code: 'E_IO',
        message: 'Refusing to write a file larger than 10 MB.',
        hint: 'Reduce the number of route points or split the route.',
      });
    }
    const extension = extname(allowed).toLowerCase();
    if (!['.json', '.gpx', '.txt', '.log', '.md'].includes(extension)) {
      throw new AppError({
        code: 'E_IO',
        message: `PAQESTRA will not write unknown file type "${extension || 'none'}".`,
        hint: 'Export routes as .json, .gpx or .txt.',
      });
    }
    mkdirSync(dirname(allowed), { recursive: true });
    writeFileSync(allowed, content, 'utf8');
  });

  // ------------------------------------------------------------------ update
  wrap(CHANNELS.updateCheck, IPC_SCHEMAS.updateCheck, async (args) => {
    const force = args?.force ?? false;
    let enabled = true;
    try {
      const settings = (await sidecar.request('settings.get')) as { updateCheckEnabled?: boolean };
      enabled = settings.updateCheckEnabled ?? true;
    } catch {
      enabled = true;
    }
    if (!enabled && !force) {
      return {
        status: 'disabled' as const,
        currentVersion: app.getVersion(),
        latestVersion: null,
        releaseUrl: null,
        checkedAt: new Date().toISOString(),
        message: 'Update checks are disabled in Settings.',
      };
    }
    return updates.check(force ?? false);
  });

  // ------------------------------------------------------------- diagnostics
  wrap(CHANNELS.diagnosticsCopy, IPC_SCHEMAS.diagnosticsCopy, ({ text }) => {
    clipboard.writeText(text);
    log.info('diagnostics', 'diagnostic report copied to clipboard');
  });

  wrap(CHANNELS.diagnosticsSave, IPC_SCHEMAS.diagnosticsSave, async ({ text }) => {
    const win = windows.get();
    const options: Electron.SaveDialogOptions = {
      title: 'Save diagnostic report',
      defaultPath: join(
        paths.dataDir,
        `paqestra-diagnostics-${new Date().toISOString().slice(0, 10)}.txt`,
      ),
      filters: [{ name: 'Text file', extensions: ['txt'] }],
    };
    const result = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { canceled: true, path: null };
    guard.allow(result.filePath);
    writeFileSync(result.filePath, text, 'utf8');
    return { canceled: false, path: result.filePath };
  });

  log.debug('ipc', 'IPC handlers registered');
}

function toDialogFilters(filters: FileDialogFilter[]): Electron.FileFilter[] {
  return filters.map((filter) => ({ name: filter.name, extensions: filter.extensions }));
}

function assertTrustedSender(event: IpcMainInvokeEvent, windows: WindowController): void {
  const win = windows.get();
  if (!win || win.isDestroyed() || event.sender !== win.webContents) {
    throw new AppError({
      code: 'E_INTERNAL',
      message: 'Rejected IPC call from an unknown window.',
      hint: 'Restart PAQESTRA. If this keeps happening, report it as a security issue.',
    });
  }
}

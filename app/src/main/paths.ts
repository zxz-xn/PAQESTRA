import { app } from 'electron';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

let cached: Paths | null = null;

export interface Paths {
  /** `%LOCALAPPDATA%\PAQESTRA` */
  dataDir: string;
  logsDir: string;
  sidecarDirDev: string;
  rendererDir: string;
  preloadFile: string;
  resourcesDir: string;
}

/**
 * Resolves every filesystem location the main process uses. Must be called
 * after the app name has been set but before Electron creates the userData
 * directory, because we deliberately relocate userData to %LOCALAPPDATA%.
 */
export function resolvePaths(): Paths {
  if (cached) return cached;

  const localAppData = process.env.LOCALAPPDATA ?? process.env.APPDATA ?? app.getPath('appData');
  const dataDir = process.env.PAQESTRA_DATA_DIR ?? join(localAppData, 'PAQESTRA');
  const logsDir = join(dataDir, 'logs');

  // Electron's default userData lives in %APPDATA% (roaming). Keep every
  // PAQESTRA artifact in one documented directory instead.
  app.setPath('userData', dataDir);
  app.setPath('sessionData', dataDir);

  const appRoot = app.getAppPath();
  const paths: Paths = {
    dataDir,
    logsDir,
    sidecarDirDev: join(appRoot, '..', 'sidecar'),
    rendererDir: join(appRoot, 'out', 'renderer'),
    preloadFile: join(appRoot, 'out', 'preload', 'index.js'),
    resourcesDir: app.isPackaged ? process.resourcesPath : join(appRoot, '..'),
  };
  cached = paths;
  return paths;
}

export function ensureRuntimeDirs(paths: Paths): void {
  mkdirSync(paths.dataDir, { recursive: true });
  mkdirSync(paths.logsDir, { recursive: true });
}

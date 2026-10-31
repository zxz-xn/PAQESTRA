import { app, BrowserWindow, nativeTheme, screen, shell } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHANNELS } from '@shared/channels';
import type { Preferences, WindowBounds } from '@shared/types';
import type { LogStore } from './logger';
import type { Paths } from './paths';
import type { PreferenceStore } from './prefs';

const MIN_WIDTH = 1024;
const MIN_HEIGHT = 700;

export interface WindowController {
  create(): BrowserWindow;
  show(): void;
  get(): BrowserWindow | null;
  applyTheme(preferences: Preferences): void;
}

export function createWindowController(
  paths: Paths,
  prefs: PreferenceStore,
  log: LogStore,
  onCloseRequested: () => void,
): WindowController {
  let window: BrowserWindow | null = null;

  const isDark = (): boolean => nativeTheme.shouldUseDarkColors;

  function initialBounds(): WindowBounds {
    const stored = prefs.get().windowBounds;
    const displays = screen.getAllDisplays();
    const visible =
      stored.x !== null &&
      stored.y !== null &&
      displays.some((display) => {
        const { x, y, width, height } = display.workArea;
        return (
          stored.x! >= x - 32 &&
          stored.y! >= y - 32 &&
          stored.x! < x + width &&
          stored.y! < y + height
        );
      });
    if (!visible) {
      return { ...stored, x: null, y: null };
    }
    return stored;
  }

  function persistBounds(win: BrowserWindow): void {
    if (win.isDestroyed()) return;
    const maximized = win.isMaximized();
    const bounds = win.getNormalBounds();
    prefs.updateWindowBounds({
      width: Math.max(bounds.width, MIN_WIDTH),
      height: Math.max(bounds.height, MIN_HEIGHT),
      x: bounds.x,
      y: bounds.y,
      maximized,
    });
  }

  function create(): BrowserWindow {
    if (window && !window.isDestroyed()) return window;
    const bounds = initialBounds();
    const win = new BrowserWindow({
      width: bounds.width,
      height: bounds.height,
      ...(bounds.x !== null && bounds.y !== null ? { x: bounds.x, y: bounds.y } : {}),
      minWidth: MIN_WIDTH,
      minHeight: MIN_HEIGHT,
      show: false,
      frame: false,
      backgroundColor: isDark() ? '#141414' : '#f5f6fa',
      title: 'PAQESTRA',
      icon: join(paths.resourcesDir, 'icon.png'),
      autoHideMenuBar: true,
      webPreferences: {
        preload: paths.preloadFile,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: false,
        spellcheck: false,
        devTools: !app.isPackaged,
        navigateOnDragDrop: false,
        safeDialogs: true,
        enableBlinkFeatures: '',
      },
    });
    window = win;

    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, url) => {
      const allowed = process.env['ELECTRON_RENDERER_URL'];
      const isDevUrl = Boolean(allowed && url.startsWith(allowed));
      const isLocal = url.startsWith(pathToFileURL(paths.rendererDir).toString());
      if (!isDevUrl && !isLocal) {
        event.preventDefault();
        if (url.startsWith('https://')) void shell.openExternal(url);
      }
    });
    win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => {
      callback(false);
    });
    win.webContents.on('render-process-gone', (_event, details) => {
      log.error(
        'window',
        `renderer process gone: reason=${details.reason} exitCode=${String(details.exitCode)}`,
      );
    });
    win.webContents.on('unresponsive', () => log.warn('window', 'renderer became unresponsive'));

    win.once('ready-to-show', () => {
      if (bounds.maximized) win.maximize();
      win.show();
    });
    win.on('maximize', () => win.webContents.send(CHANNELS.windowMaximizedChanged, true));
    win.on('unmaximize', () => win.webContents.send(CHANNELS.windowMaximizedChanged, false));
    win.on('close', (event) => {
      persistBounds(win);
      const preferences = prefs.get();
      if (preferences.closeToTray && !appIsQuitting()) {
        event.preventDefault();
        win.hide();
        onCloseRequested();
      }
    });
    win.on('closed', () => {
      window = null;
    });

    const rendererUrl = process.env['ELECTRON_RENDERER_URL'];
    if (rendererUrl) {
      void win.loadURL(rendererUrl);
    } else {
      void win.loadFile(join(paths.rendererDir, 'index.html'));
    }
    return win;
  }

  function show(): void {
    const win = window ?? create();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  function applyTheme(preferences: Preferences): void {
    nativeTheme.themeSource = preferences.theme === 'system' ? 'system' : preferences.theme;
    if (window && !window.isDestroyed()) {
      window.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#141414' : '#f5f6fa');
    }
  }

  return {
    create,
    show,
    get: () => (window && !window.isDestroyed() ? window : null),
    applyTheme,
  };
}

let quitting = false;

export function markAppQuitting(): void {
  quitting = true;
}

function appIsQuitting(): boolean {
  return quitting;
}

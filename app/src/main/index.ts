import { app as electronApp, BrowserWindow, Menu, nativeTheme } from 'electron';
import { CHANNELS } from '@shared/channels';
import type { RpcEvent } from '@shared/rpc';
import { registerIpc } from './ipc';
import { LogStore } from './logger';
import { ensureRuntimeDirs, resolvePaths } from './paths';
import { PreferenceStore } from './prefs';
import { SidecarManager } from './sidecar';
import { createTrayController } from './tray';
import { UpdateService } from './update';
import { createWindowController, markAppQuitting } from './window';

const APP_NAME = 'Pacesync';

// The window title, taskbar identity and %LOCALAPPDATA% location must be in
// place before Electron creates any of its own directories.
electronApp.setName(APP_NAME);
const paths = resolvePaths();
ensureRuntimeDirs(paths);

const log = new LogStore(paths.logsDir);
const prefs = new PreferenceStore(paths.dataDir);
const sidecar = new SidecarManager(paths, log, 'info');
const updates = new UpdateService(electronApp.getVersion(), log);
const windows = createWindowController(paths, prefs, log, () => {
  log.debug('tray', 'window hidden to tray');
});
const tray = createTrayController(paths, log);

let shutdownStarted = false;

function gracefulShutdown(relaunch: boolean): void {
  if (shutdownStarted) return;
  shutdownStarted = true;
  markAppQuitting();
  log.info('app', relaunch ? 'Pacesync is restarting' : 'Pacesync is shutting down');
  if (relaunch) electronApp.relaunch();
  const finish = (): void => {
    try {
      prefs.saveNow();
    } catch (error) {
      log.warn('app', `could not persist preferences: ${String(error)}`);
    }
    electronApp.exit(0);
  };
  Promise.race([sidecar.stop(), new Promise((resolve) => setTimeout(resolve, 5_000))])
    .catch((error: unknown) => log.warn('app', `sidecar shutdown failed: ${String(error)}`))
    .finally(finish);
}

function quit(): void {
  electronApp.quit();
}

function relaunch(): void {
  gracefulShutdown(true);
}

const singleInstance = electronApp.requestSingleInstanceLock();
if (!singleInstance) {
  electronApp.quit();
} else {
  electronApp.on('second-instance', () => {
    windows.show();
    const win = windows.get();
    if (win) win.webContents.send(CHANNELS.shellNavigate, '/devices');
  });

  electronApp.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  electronApp
    .whenReady()
    .then(() => {
      Menu.setApplicationMenu(null);
      nativeTheme.themeSource = prefs.get().theme === 'system' ? 'system' : prefs.get().theme;

      const bufferedEvents: RpcEvent[] = [];
      let rendererReady = false;

      sidecar.onEvent((event) => {
        const win = windows.get();
        if (!rendererReady || !win) {
          bufferedEvents.push(event);
          if (bufferedEvents.length > 200) bufferedEvents.splice(0, bufferedEvents.length - 200);
          return;
        }
        win.webContents.send(CHANNELS.rpcEvent, event);
      });
      sidecar.onStateChange((status) => {
        log.debug(
          'sidecar',
          `sidecar state: ${status.state}${status.version ? ` (${status.version})` : ''}`,
        );
      });

      registerIpc({ paths, prefs, log, sidecar, windows, updates, quit, relaunch });

      tray.create(
        () => windows.show(),
        () => quit(),
      );

      const win = windows.create();
      windows.applyTheme(prefs.get());
      win.webContents.once('did-finish-load', () => {
        rendererReady = true;
        for (const event of bufferedEvents.splice(0)) {
          win.webContents.send(CHANNELS.rpcEvent, event);
        }
        log.info('app', `Pacesync ${electronApp.getVersion()} renderer ready`);
      });

      sidecar.start().catch((error: unknown) => {
        log.error('sidecar', `initial sidecar start failed: ${String(error)}`);
      });
    })
    .catch((error: unknown) => {
      log.error('app', `failed to start Pacesync: ${String(error)}`);
      electronApp.exit(1);
    });

  electronApp.on('before-quit', (event) => {
    if (shutdownStarted) return;
    event.preventDefault();
    gracefulShutdown(false);
  });

  electronApp.on('window-all-closed', () => {
    if (prefs.get().closeToTray) return;
    quit();
  });

  electronApp.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) windows.create();
  });
}

process.on('uncaughtException', (error) => {
  log.error('process', `uncaught exception: ${error.stack ?? error.message}`);
});

process.on('unhandledRejection', (reason) => {
  log.error(
    'process',
    `unhandled rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`,
  );
});

import { Menu, Tray, nativeImage, app } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { LogStore } from './logger';
import type { Paths } from './paths';

export interface TrayController {
  create(showWindow: () => void, quit: () => void): void;
  destroy(): void;
}

export function createTrayController(paths: Paths, log: LogStore): TrayController {
  let tray: Tray | null = null;

  function resolveIcon(): Electron.NativeImage {
    const candidates = [
      join(paths.resourcesDir, 'icon.png'),
      join(paths.resourcesDir, 'build', 'icon.png'),
      join(app.getAppPath(), 'build', 'icon.png'),
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) {
        const image = nativeImage.createFromPath(candidate);
        if (!image.isEmpty()) return image.resize({ width: 16, height: 16 });
      }
    }
    log.warn('tray', 'tray icon not found; tray uses an empty image');
    return nativeImage.createEmpty();
  }

  return {
    create(showWindow, quit) {
      if (tray) return;
      try {
        tray = new Tray(resolveIcon());
      } catch (error) {
        log.warn('tray', `could not create tray icon: ${String(error)}`);
        return;
      }
      tray.setToolTip('Pacesync');
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Open Pacesync', click: showWindow },
          { type: 'separator' },
          { label: 'Quit Pacesync', click: quit },
        ]),
      );
      tray.on('click', showWindow);
      tray.on('double-click', showWindow);
    },
    destroy() {
      tray?.destroy();
      tray = null;
    },
  };
}

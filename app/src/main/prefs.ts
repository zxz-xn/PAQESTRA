import { BrowserWindow } from 'electron';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { DEFAULT_PREFERENCES, type Preferences, type WindowBounds } from '@shared/types';
import { CHANNELS } from '@shared/channels';

const windowBoundsSchema = z.object({
  width: z.number().int().min(1024).max(10000),
  height: z.number().int().min(700).max(10000),
  x: z.number().int().nullable(),
  y: z.number().int().nullable(),
  maximized: z.boolean(),
});

const preferencesSchema = z.object({
  language: z.enum(['en', 'zh-CN']),
  theme: z.enum(['light', 'dark', 'system']),
  disclaimerAccepted: z.boolean(),
  disclaimerVersion: z.number().int().min(0),
  minimizeToTray: z.boolean(),
  closeToTray: z.boolean(),
  launchAtLogin: z.boolean(),
  windowBounds: windowBoundsSchema,
});

export type PreferencesPatch = Partial<Preferences>;

/**
 * UI-shell preferences owned by the main process: language, theme, the
 * disclaimer acknowledgement, window geometry and OS integration flags.
 * Simulation defaults and map settings belong to the sidecar (SQLite).
 */
export class PreferenceStore {
  private readonly file: string;
  private value: Preferences;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(dataDir: string) {
    this.file = join(dataDir, 'preferences.json');
    this.value = this.load();
  }

  get(): Preferences {
    return structuredClone(this.value);
  }

  update(patch: PreferencesPatch): Preferences {
    const candidate = { ...this.value, ...patch };
    const parsed = preferencesSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new Error(
        `Invalid preferences patch: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`,
      );
    }
    this.value = parsed.data;
    this.scheduleSave();
    this.broadcast();
    return this.get();
  }

  updateWindowBounds(bounds: WindowBounds): void {
    this.update({ windowBounds: bounds });
  }

  saveNow(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(this.value, null, 2)}\n`, 'utf8');
    renameSync(tmp, this.file);
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        this.saveNow();
      } catch (error) {
        console.error('[prefs] failed to persist preferences', error);
      }
    }, 150);
  }

  private broadcast(): void {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send(CHANNELS.prefsChanged, this.value);
      }
    }
  }

  private load(): Preferences {
    if (!existsSync(this.file)) return structuredClone(DEFAULT_PREFERENCES);
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as unknown;
      const parsed = preferencesSchema.safeParse({ ...DEFAULT_PREFERENCES, ...(raw as object) });
      if (!parsed.success) {
        console.warn('[prefs] preferences.json is invalid, falling back to defaults');
        return structuredClone(DEFAULT_PREFERENCES);
      }
      // A newer disclaimer text forces re-acceptance.
      if (parsed.data.disclaimerVersion < DEFAULT_PREFERENCES.disclaimerVersion) {
        parsed.data.disclaimerAccepted = false;
        parsed.data.disclaimerVersion = DEFAULT_PREFERENCES.disclaimerVersion;
      }
      return parsed.data;
    } catch (error) {
      console.warn('[prefs] could not read preferences.json', error);
      return structuredClone(DEFAULT_PREFERENCES);
    }
  }
}

/** Sidecar-owned settings (map provider, speeds, units, data folder...). */

import { create } from 'zustand';

import type { AppSettings } from '@shared/types';
import { toAppErrorPayload } from '@shared/errors';

import { getPacesyncApi, hasPacesyncApi } from '@/lib/api';

interface SettingsState {
  settings: AppSettings | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  load(): Promise<void>;
  update(patch: Partial<AppSettings>): Promise<AppSettings>;
}

export const useSettingsStore = create<SettingsState>()((set) => ({
  settings: null,
  loading: false,
  saving: false,
  error: null,

  async load() {
    if (!hasPacesyncApi()) return;
    set({ loading: true, error: null });
    try {
      const settings = await getPacesyncApi().settings.get();
      set({ settings });
    } catch (error) {
      set({ error: toAppErrorPayload(error).message });
      throw error;
    } finally {
      set({ loading: false });
    }
  },

  async update(patch) {
    if (!hasPacesyncApi()) throw new Error('Desktop bridge unavailable');
    set({ saving: true, error: null });
    try {
      const settings = await getPacesyncApi().settings.update(patch);
      set({ settings });
      return settings;
    } catch (error) {
      set({ error: toAppErrorPayload(error).message });
      throw error;
    } finally {
      set({ saving: false });
    }
  },
}));

export function currentSettings(state: SettingsState): AppSettings | null {
  return state.settings;
}

/** Reads the current settings, loading them on demand. */
export async function ensureSettingsLoaded(): Promise<AppSettings | null> {
  const store = useSettingsStore.getState();
  if (store.settings) return store.settings;
  try {
    await store.load();
  } catch {
    return null;
  }
  return useSettingsStore.getState().settings;
}

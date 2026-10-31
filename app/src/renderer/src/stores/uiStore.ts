/** Application-wide UI state: preferences, bootstrap, diagnostics and updates. */

import { create } from 'zustand';

import { DISCLAIMER_VERSION } from '@shared/types';
import type { AppInfo, DiagnosticReport, Preferences, UpdateCheckResult } from '@shared/types';
import { toAppErrorPayload } from '@shared/errors';
import type { AppErrorPayload } from '@shared/errors';

import { getPacesyncApi, hasPacesyncApi } from '@/lib/api';

export function needsDisclaimer(prefs: Preferences | null): boolean {
  if (!prefs) return false;
  return !prefs.disclaimerAccepted || prefs.disclaimerVersion < DISCLAIMER_VERSION;
}

interface UiState {
  prefs: Preferences | null;
  appInfo: AppInfo | null;
  bridgeAvailable: boolean;
  initialized: boolean;
  loadError: AppErrorPayload | null;
  sidecarVersion: string | null;
  maximized: boolean;
  diagnosticOpen: boolean;
  diagnosticUdid: string | null;
  diagnosticReport: DiagnosticReport | null;
  diagnosticLoading: boolean;
  diagnosticError: AppErrorPayload | null;
  updateResult: UpdateCheckResult | null;
  updateError: AppErrorPayload | null;
  updateChecking: boolean;
  setPrefs(prefs: Preferences): void;
  setMaximized(maximized: boolean): void;
  setSidecarVersion(version: string | null): void;
  setBridgeAvailable(available: boolean): void;
  loadInitial(): Promise<void>;
  refreshAppInfo(): Promise<void>;
  updatePreferences(patch: Partial<Preferences>): Promise<Preferences | null>;
  openDiagnostics(udid?: string): void;
  closeDiagnostics(): void;
  runDiagnostics(udid?: string): Promise<DiagnosticReport | null>;
  checkForUpdates(force?: boolean): Promise<UpdateCheckResult | null>;
}

export const useUiStore = create<UiState>()((set, get) => ({
  prefs: null,
  appInfo: null,
  bridgeAvailable: false,
  initialized: false,
  loadError: null,
  sidecarVersion: null,
  maximized: false,
  diagnosticOpen: false,
  diagnosticUdid: null,
  diagnosticReport: null,
  diagnosticLoading: false,
  diagnosticError: null,
  updateResult: null,
  updateError: null,
  updateChecking: false,

  setPrefs: (prefs) => set({ prefs }),
  setMaximized: (maximized) => set({ maximized }),
  setSidecarVersion: (sidecarVersion) => set({ sidecarVersion }),
  setBridgeAvailable: (bridgeAvailable) => set({ bridgeAvailable }),

  async loadInitial() {
    if (!hasPacesyncApi()) {
      set({ bridgeAvailable: false, initialized: true });
      return;
    }
    set({ bridgeAvailable: true });
    const api = getPacesyncApi();
    const [prefsResult, infoResult] = await Promise.allSettled([
      api.prefs.get(),
      api.app.getInfo(),
    ]);
    const next: Partial<UiState> = { initialized: true };
    if (prefsResult.status === 'fulfilled') {
      next.prefs = prefsResult.value;
      next.loadError = null;
    } else {
      next.loadError = toAppErrorPayload(prefsResult.reason);
    }
    if (infoResult.status === 'fulfilled') {
      next.appInfo = infoResult.value;
    }
    set(next);
  },

  async refreshAppInfo() {
    if (!hasPacesyncApi()) return;
    try {
      const appInfo = await getPacesyncApi().app.getInfo();
      set({ appInfo });
    } catch {
      // The About page only needs best-effort build information.
    }
  },

  async updatePreferences(patch) {
    if (!hasPacesyncApi()) return null;
    const api = getPacesyncApi();
    try {
      const updated = await api.prefs.update(patch);
      set({ prefs: updated });
      return updated;
    } catch (error) {
      set({ loadError: toAppErrorPayload(error) });
      throw error;
    }
  },

  openDiagnostics(udid) {
    set({ diagnosticOpen: true, diagnosticUdid: udid ?? null });
    void get().runDiagnostics(udid);
  },

  closeDiagnostics() {
    set({ diagnosticOpen: false });
  },

  async runDiagnostics(udid) {
    if (!hasPacesyncApi()) return null;
    const target = udid ?? get().diagnosticUdid ?? undefined;
    set({ diagnosticLoading: true, diagnosticError: null });
    try {
      const report = await getPacesyncApi().rpc(
        'diagnostics.report',
        target ? { udid: target } : undefined,
      );
      set({ diagnosticReport: report, diagnosticLoading: false });
      return report;
    } catch (error) {
      set({ diagnosticError: toAppErrorPayload(error), diagnosticLoading: false });
      return null;
    }
  },

  async checkForUpdates(force = true) {
    if (!hasPacesyncApi()) return null;
    set({ updateChecking: true, updateError: null });
    try {
      const result = await getPacesyncApi().update.check(force);
      set({ updateResult: result, updateChecking: false });
      return result;
    } catch (error) {
      set({ updateError: toAppErrorPayload(error), updateChecking: false });
      return null;
    }
  },
}));

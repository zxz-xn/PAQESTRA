/** Bounded in-memory log buffer with client-side filtering and export. */

import { create } from 'zustand';

import type { LogEntry, LogLevel } from '@shared/types';
import { toAppErrorPayload } from '@shared/errors';
import type { LogExportResult } from '@shared/ipc';

import { MAX_LOG_ENTRIES } from '@/lib/constants';
import { getPacesyncApi, hasPacesyncApi } from '@/lib/api';

export type LogLevelFilter = 'all' | LogLevel;
export type LogSourceFilter = 'all' | 'app' | 'sidecar';

interface LogState {
  entries: LogEntry[];
  level: LogLevelFilter;
  source: LogSourceFilter;
  autoScroll: boolean;
  loading: boolean;
  exporting: boolean;
  error: string | null;
  load(limit?: number): Promise<void>;
  append(entry: LogEntry): void;
  setLevel(level: LogLevelFilter): void;
  setSource(source: LogSourceFilter): void;
  setAutoScroll(autoScroll: boolean): void;
  clear(): Promise<void>;
  exportLogs(): Promise<LogExportResult>;
}

function entryKey(entry: LogEntry): string {
  return `${entry.time}|${entry.source}|${entry.scope}|${entry.level}|${entry.message}`;
}

function mergeEntries(existing: LogEntry[], incoming: LogEntry[]): LogEntry[] {
  const seen = new Set<string>();
  const merged: LogEntry[] = [];
  for (const entry of [...incoming, ...existing]) {
    const key = entryKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(entry);
  }
  merged.sort((a, b) => a.time.localeCompare(b.time));
  return merged.length > MAX_LOG_ENTRIES ? merged.slice(merged.length - MAX_LOG_ENTRIES) : merged;
}

export const useLogStore = create<LogState>()((set) => ({
  entries: [],
  level: 'all',
  source: 'all',
  autoScroll: true,
  loading: false,
  exporting: false,
  error: null,

  async load(limit = MAX_LOG_ENTRIES) {
    if (!hasPacesyncApi()) return;
    set({ loading: true, error: null });
    try {
      const entries = await getPacesyncApi().logs.tail({ limit });
      set((state) => ({ entries: mergeEntries(state.entries, entries) }));
    } catch (error) {
      set({ error: toAppErrorPayload(error).message });
      throw error;
    } finally {
      set({ loading: false });
    }
  },

  append(entry) {
    set((state) => {
      const entries = [...state.entries, entry];
      return {
        entries:
          entries.length > MAX_LOG_ENTRIES
            ? entries.slice(entries.length - MAX_LOG_ENTRIES)
            : entries,
      };
    });
  },

  setLevel(level) {
    set({ level });
  },

  setSource(source) {
    set({ source });
  },

  setAutoScroll(autoScroll) {
    set({ autoScroll });
  },

  async clear() {
    if (!hasPacesyncApi()) return;
    try {
      await getPacesyncApi().logs.clear();
      set({ entries: [] });
    } catch (error) {
      set({ error: toAppErrorPayload(error).message });
      throw error;
    }
  },

  async exportLogs() {
    if (!hasPacesyncApi()) throw new Error('Desktop bridge unavailable');
    set({ exporting: true, error: null });
    try {
      return await getPacesyncApi().logs.export();
    } catch (error) {
      set({ error: toAppErrorPayload(error).message });
      throw error;
    } finally {
      set({ exporting: false });
    }
  },
}));

export function filterLogEntries(
  entries: LogEntry[],
  level: LogLevelFilter,
  source: LogSourceFilter,
): LogEntry[] {
  return entries.filter(
    (entry) =>
      (level === 'all' || entry.level === level) && (source === 'all' || entry.source === source),
  );
}

export function logCount(state: LogState): number {
  return state.entries.length;
}

export function currentLogFilters(state: LogState): {
  level: LogLevelFilter;
  source: LogSourceFilter;
} {
  return { level: state.level, source: state.source };
}

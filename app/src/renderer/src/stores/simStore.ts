/** Simulation session state driven by RPC results and `sim.progress` events. */

import { create } from 'zustand';

import type { RoutePoints, SimProgress, SimStatus, SimState } from '@shared/types';
import { toAppErrorPayload } from '@shared/errors';
import type { AppErrorPayload } from '@shared/errors';

import { getPacesyncApi, hasPacesyncApi } from '@/lib/api';

const IDLE_STATUS: SimStatus = { state: 'idle', sessionId: null, deviceUdid: null, progress: null };

interface StartOptions {
  points: RoutePoints;
  speedMps: number;
  tickIntervalMs: number;
  loop: boolean;
  udid?: string;
}

interface SimStateStore {
  status: SimStatus;
  progress: SimProgress | null;
  routePoints: RoutePoints | null;
  starting: boolean;
  pausing: boolean;
  resuming: boolean;
  stopping: boolean;
  lastStopCleared: boolean | null;
  lastError: AppErrorPayload | null;
  start(options: StartOptions): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  refresh(): Promise<void>;
  applyState(status: SimStatus): void;
  applyProgress(progress: SimProgress): void;
  stopBecauseDeviceGone(): Promise<void>;
}

export const useSimStore = create<SimStateStore>()((set, get) => ({
  status: IDLE_STATUS,
  progress: null,
  routePoints: null,
  starting: false,
  pausing: false,
  resuming: false,
  stopping: false,
  lastStopCleared: null,
  lastError: null,

  async start(options) {
    if (!hasPacesyncApi()) throw new Error('Desktop bridge unavailable');
    set({ starting: true, lastError: null, lastStopCleared: null });
    try {
      const result = await getPacesyncApi().rpc('sim.start', {
        points: options.points,
        speedMps: options.speedMps,
        loop: options.loop,
        tickIntervalMs: options.tickIntervalMs,
        ...(options.udid ? { udid: options.udid } : {}),
      });
      set({
        status: {
          state: result.state,
          sessionId: result.sessionId,
          deviceUdid: options.udid ?? null,
          progress: null,
        },
        progress: null,
        routePoints: options.points,
      });
    } catch (error) {
      set({ lastError: toAppErrorPayload(error) });
      throw error;
    } finally {
      set({ starting: false });
    }
  },

  async pause() {
    if (!hasPacesyncApi()) return;
    set({ pausing: true });
    try {
      const status = await getPacesyncApi().rpc('sim.pause');
      set({ status, progress: status.progress ?? get().progress });
    } catch (error) {
      set({ lastError: toAppErrorPayload(error) });
      throw error;
    } finally {
      set({ pausing: false });
    }
  },

  async resume() {
    if (!hasPacesyncApi()) return;
    set({ resuming: true });
    try {
      const status = await getPacesyncApi().rpc('sim.resume');
      set({ status, progress: status.progress ?? get().progress });
    } catch (error) {
      set({ lastError: toAppErrorPayload(error) });
      throw error;
    } finally {
      set({ resuming: false });
    }
  },

  async stop() {
    if (!hasPacesyncApi()) return;
    set({ stopping: true, lastError: null });
    try {
      const status = await getPacesyncApi().rpc('sim.stop', { clear: true });
      set({
        status,
        progress: status.state === 'idle' ? null : (status.progress ?? get().progress),
        lastStopCleared: status.state === 'idle' ? true : null,
      });
    } catch (error) {
      set({ lastError: toAppErrorPayload(error), lastStopCleared: false });
      throw error;
    } finally {
      set({ stopping: false });
    }
  },

  async refresh() {
    if (!hasPacesyncApi()) return;
    try {
      const status = await getPacesyncApi().rpc('sim.status');
      set({ status, progress: status.progress });
    } catch (error) {
      set({ lastError: toAppErrorPayload(error) });
      throw error;
    }
  },

  applyState(status) {
    const previous = get().status;
    const wasActive = previous.state !== 'idle';
    set({ status, progress: status.progress });
    if (status.state === 'idle' && wasActive && get().lastStopCleared === null) {
      set({ lastStopCleared: true });
    }
  },

  applyProgress(progress) {
    set((state) => ({
      progress,
      status: { ...state.status, progress },
    }));
  },

  async stopBecauseDeviceGone() {
    const current = get().status.state;
    if (current === 'idle') return;
    set({ stopping: true, lastStopCleared: false });
    try {
      if (hasPacesyncApi()) {
        await getPacesyncApi().rpc('sim.stop', { clear: true });
      }
    } catch {
      // The device is already gone; the sidecar still guarantees a best-effort clear.
    } finally {
      set({
        status: IDLE_STATUS,
        progress: null,
        stopping: false,
        lastStopCleared: false,
      });
    }
  },
}));

export function isSimActive(status: SimStatus): boolean {
  return status.state === 'running' || status.state === 'paused' || status.state === 'stopping';
}

export function simStateKey(state: SimState): 'idle' | 'running' | 'paused' | 'stopping' {
  return state;
}

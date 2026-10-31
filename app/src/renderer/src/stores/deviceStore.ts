/** Device discovery, readiness and the single active simulation target. */

import { create } from 'zustand';

import type { DeviceInfo, DeviceStatus, TunnelStatus } from '@shared/types';
import { toAppErrorPayload } from '@shared/errors';

import { getPaqestraApi, hasPaqestraApi } from '@/lib/api';

export type DeviceBusyKind = 'connect' | 'disconnect';

interface DeviceState {
  devices: DeviceInfo[];
  service: { available: boolean; detail: string } | null;
  statuses: Record<string, DeviceStatus>;
  tunnels: Record<string, TunnelStatus>;
  statusErrors: Record<string, string>;
  activeUdid: string | null;
  listLoading: boolean;
  listError: string | null;
  lastLoadedAt: string | null;
  busy: Record<string, DeviceBusyKind>;
  fetchDevices(): Promise<void>;
  refreshStatus(udid: string): Promise<DeviceStatus | null>;
  connect(udid: string): Promise<DeviceStatus>;
  disconnect(udid: string): Promise<void>;
  setActive(udid: string | null): void;
  addDevice(device: DeviceInfo): void;
  removeDevice(udid: string): void;
  applyStatus(status: DeviceStatus): void;
  applyTunnel(udid: string, tunnel: TunnelStatus): void;
  clearListError(): void;
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
}

export const useDeviceStore = create<DeviceState>()((set, get) => ({
  devices: [],
  service: null,
  statuses: {},
  tunnels: {},
  statusErrors: {},
  activeUdid: null,
  listLoading: false,
  listError: null,
  lastLoadedAt: null,
  busy: {},

  async fetchDevices() {
    if (!hasPaqestraApi()) return;
    set({ listLoading: true, listError: null });
    try {
      const result = await getPaqestraApi().rpc('device.list');
      const activeUdid = get().activeUdid;
      const stillPresent = activeUdid
        ? result.devices.some((device) => device.udid === activeUdid)
        : false;
      set({
        devices: result.devices,
        service: result.service,
        lastLoadedAt: new Date().toISOString(),
        activeUdid: stillPresent ? activeUdid : null,
      });
      await Promise.all(result.devices.map((device) => get().refreshStatus(device.udid)));
    } catch (error) {
      set({ listError: toAppErrorPayload(error).message });
      throw error;
    } finally {
      set({ listLoading: false });
    }
  },

  async refreshStatus(udid) {
    if (!hasPaqestraApi()) return null;
    try {
      const status = await getPaqestraApi().rpc('device.info', { udid });
      set((state) => ({
        statuses: { ...state.statuses, [udid]: status },
        statusErrors: withoutKey(state.statusErrors, udid),
      }));
      return status;
    } catch (error) {
      set((state) => ({
        statusErrors: { ...state.statusErrors, [udid]: toAppErrorPayload(error).message },
      }));
      return null;
    }
  },

  async connect(udid) {
    if (!hasPaqestraApi()) throw new Error('Desktop bridge unavailable');
    set((state) => ({ busy: { ...state.busy, [udid]: 'connect' } }));
    try {
      const status = await getPaqestraApi().rpc('device.connect', { udid });
      set((state) => ({
        statuses: { ...state.statuses, [udid]: status },
        statusErrors: withoutKey(state.statusErrors, udid),
        activeUdid: state.activeUdid ?? udid,
      }));
      return status;
    } finally {
      set((state) => ({ busy: withoutKey(state.busy, udid) }));
    }
  },

  async disconnect(udid) {
    if (!hasPaqestraApi()) throw new Error('Desktop bridge unavailable');
    set((state) => ({ busy: { ...state.busy, [udid]: 'disconnect' } }));
    try {
      await getPaqestraApi().rpc('device.disconnect', { udid });
      set((state) => ({
        statuses: withoutKey(state.statuses, udid),
        statusErrors: withoutKey(state.statusErrors, udid),
        tunnels: withoutKey(state.tunnels, udid),
        activeUdid: state.activeUdid === udid ? null : state.activeUdid,
      }));
    } finally {
      set((state) => ({ busy: withoutKey(state.busy, udid) }));
    }
  },

  setActive(udid) {
    if (udid !== null && !get().devices.some((device) => device.udid === udid)) return;
    set({ activeUdid: udid });
  },

  addDevice(device) {
    set((state) => {
      const index = state.devices.findIndex((entry) => entry.udid === device.udid);
      const devices =
        index >= 0
          ? state.devices.map((entry) => (entry.udid === device.udid ? device : entry))
          : [...state.devices, device];
      return { devices };
    });
    void get().refreshStatus(device.udid);
  },

  removeDevice(udid) {
    set((state) => ({
      devices: state.devices.filter((device) => device.udid !== udid),
      statuses: withoutKey(state.statuses, udid),
      statusErrors: withoutKey(state.statusErrors, udid),
      tunnels: withoutKey(state.tunnels, udid),
      activeUdid: state.activeUdid === udid ? null : state.activeUdid,
    }));
  },

  applyStatus(status) {
    set((state) => ({
      statuses: { ...state.statuses, [status.udid]: status },
      statusErrors: withoutKey(state.statusErrors, status.udid),
    }));
  },

  applyTunnel(udid, tunnel) {
    set((state) => ({ tunnels: { ...state.tunnels, [udid]: tunnel } }));
  },

  clearListError() {
    set({ listError: null });
  },
}));

export function selectActiveDevice(state: DeviceState): DeviceInfo | undefined {
  if (!state.activeUdid) return undefined;
  return state.devices.find((device) => device.udid === state.activeUdid);
}

export function selectActiveStatus(state: DeviceState): DeviceStatus | undefined {
  if (!state.activeUdid) return undefined;
  return state.statuses[state.activeUdid];
}

export function selectDeviceBusy(udid: string) {
  return (state: DeviceState): DeviceBusyKind | undefined => state.busy[udid];
}

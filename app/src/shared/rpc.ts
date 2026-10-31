/**
 * Typed JSON-RPC 2.0 contract between the Electron main process and the Python
 * sidecar. One request/notification per line, UTF-8, LF terminated. No local
 * TCP port is ever opened.
 *
 * See `docs/RPC.md` for the normative specification.
 */

import type {
  AppInfo,
  AppSettings,
  DeviceInfo,
  DeviceStatus,
  DiagnosticReport,
  Favorite,
  LatLng,
  LogEntry,
  LogLevel,
  RoutePoints,
  RouteValidation,
  SimProgress,
  SimStartParams,
  SimStatus,
  TunnelStatus
} from './types';
import type { AppErrorPayload } from './errors';

export type RpcId = number | string;

export interface RpcRequest {
  jsonrpc: '2.0';
  id: RpcId;
  method: string;
  params?: unknown;
}

export interface RpcResponseError {
  code: number;
  message: string;
  data?: AppErrorPayload;
}

export type RpcResponse =
  | { jsonrpc: '2.0'; id: RpcId; result: unknown }
  | { jsonrpc: '2.0'; id: RpcId | null; error: RpcResponseError };

export interface RpcNotification<P = unknown> {
  jsonrpc: '2.0';
  method: string;
  params: P;
}

export interface VersionResult {
  version: string;
  protocolVersion: number;
  sidecarVersion: string;
  pythonVersion: string;
  platform: string;
  dataDir: string;
}

export interface DeviceListResult {
  devices: DeviceInfo[];
  service: { available: boolean; detail: string };
}

export interface SetLocationParams extends LatLng {
  udid?: string;
}

export interface ClearLocationResult {
  ok: true;
  cleared: boolean;
}

export interface SimStartResult {
  sessionId: string;
  state: SimStatus['state'];
  totalDistance: number;
}

export interface FavoritesSaveParams {
  id?: number;
  kind: 'location' | 'route';
  name: string;
  lat?: number;
  lng?: number;
  points?: RoutePoints;
  speedMps?: number;
}

export interface SimStopParams {
  /** When true also clears the simulated location. Defaults to true. */
  clear?: boolean;
}

/**
 * Every request method with its params and result type. Extending this map is
 * the single place where the contract is declared for TypeScript callers.
 */
export interface RpcMethods {
  'app.version': { params: undefined; result: VersionResult };
  'app.ping': { params: undefined; result: { pong: true; uptimeMs: number } };
  'app.info': { params: undefined; result: AppInfo };
  'device.list': { params: undefined; result: DeviceListResult };
  'device.info': { params: { udid: string }; result: DeviceStatus };
  'device.connect': { params: { udid: string }; result: DeviceStatus };
  'device.disconnect': { params: { udid: string }; result: { ok: true } };
  'location.set': { params: SetLocationParams; result: { ok: true; lat: number; lng: number } };
  'location.clear': { params: { udid?: string }; result: ClearLocationResult };
  'sim.start': { params: SimStartParams; result: SimStartResult };
  'sim.pause': { params: undefined; result: SimStatus };
  'sim.resume': { params: undefined; result: SimStatus };
  'sim.stop': { params: SimStopParams | undefined; result: SimStatus };
  'sim.status': { params: undefined; result: SimStatus };
  'route.validate': { params: { points: RoutePoints }; result: RouteValidation };
  'diagnostics.report': { params: { udid?: string } | undefined; result: DiagnosticReport };
  'settings.get': { params: undefined; result: AppSettings };
  'settings.set': { params: { patch: Partial<AppSettings> }; result: AppSettings };
  'favorites.list': { params: undefined; result: { items: Favorite[] } };
  'favorites.save': { params: FavoritesSaveParams; result: Favorite };
  'favorites.delete': { params: { id: number }; result: { ok: true } };
  'log.tail': { params: { level?: LogLevel; limit?: number } | undefined; result: { entries: LogEntry[] } };
}

export type RpcMethodName = keyof RpcMethods;
export type RpcParams<M extends RpcMethodName> = RpcMethods[M]['params'];
export type RpcResult<M extends RpcMethodName> = RpcMethods[M]['result'];

export interface DeviceAddedEvent {
  type: 'device.added';
  device: DeviceInfo;
}
export interface DeviceRemovedEvent {
  type: 'device.removed';
  udid: string;
}
export interface DeviceStatusEvent {
  type: 'device.status';
  status: DeviceStatus;
}
export interface SimProgressEvent {
  type: 'sim.progress';
  progress: SimProgress;
}
export interface SimStateEvent {
  type: 'sim.state';
  status: SimStatus;
}
export interface TunnelStatusEvent {
  type: 'tunnel.status';
  udid: string;
  status: TunnelStatus;
}
export interface SidecarErrorEvent {
  type: 'error';
  error: AppErrorPayload;
  context?: string;
}
export interface SidecarLogEvent {
  type: 'log';
  entry: LogEntry;
}
export interface DirtyStateEvent {
  type: 'state.dirty';
  /** True when a previous run exited while a simulation may still be active. */
  active: boolean;
  detail: string;
}
export interface SidecarReadyEvent {
  type: 'sidecar.ready';
  version: string;
  protocolVersion: number;
}

export type RpcEvent =
  | DeviceAddedEvent
  | DeviceRemovedEvent
  | DeviceStatusEvent
  | SimProgressEvent
  | SimStateEvent
  | TunnelStatusEvent
  | SidecarErrorEvent
  | SidecarLogEvent
  | DirtyStateEvent
  | SidecarReadyEvent;

export type TunnelStatusValue = TunnelStatus;

/** Notification method names emitted by the sidecar. */
export type RpcEventMethod = RpcEvent['type'];

export function isRpcResponse(value: unknown): value is RpcResponse {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.jsonrpc !== '2.0') return false;
  return ('result' in candidate || 'error' in candidate) && ('id' in candidate);
}

export function isRpcNotification(value: unknown): value is RpcNotification {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return candidate.jsonrpc === '2.0' && typeof candidate.method === 'string' && !('id' in candidate);
}

export function isRpcEvent(value: unknown): value is RpcEvent {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.type === 'string';
}

/** Turns a raw notification method into the internal event union name. */
export const NOTIFICATION_METHODS: Readonly<Record<string, RpcEvent['type']>> = {
  'device.added': 'device.added',
  'device.removed': 'device.removed',
  'device.status': 'device.status',
  'sim.progress': 'sim.progress',
  'sim.state': 'sim.state',
  'tunnel.status': 'tunnel.status',
  error: 'error',
  log: 'log',
  'state.dirty': 'state.dirty',
  'sidecar.ready': 'sidecar.ready'
};

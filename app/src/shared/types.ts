/**
 * PAQESTRA shared domain types.
 *
 * These types describe the wire contract between the Electron main process,
 * the renderer and the Python sidecar. The Python sidecar mirrors them in
 * `sidecar/paqestra_sidecar/models.py`; `docs/RPC.md` is the human-readable
 * specification. Keep all three in sync.
 *
 * Coordinate convention: every geographic coordinate that crosses a process or
 * file boundary is WGS84 (EPSG:4326). GCJ-02 / BD-09 conversions happen only in
 * the renderer map layer.
 */

export const IPC_PROTOCOL_VERSION = 1 as const;

export type ConnectionType = 'usb' | 'network';

/** A physical point in WGS84 decimal degrees. */
export interface LatLng {
  lat: number;
  lng: number;
}

/** Immutable point list used by routes and the simulator. */
export type RoutePoints = LatLng[];

export type DeviceModel = {
  /** Marketing name reported by the device, e.g. "iPhone15,2" or "iPhone 15 Pro". */
  identifier: string;
  /** Human friendly product name when the sidecar could resolve it. */
  name: string;
  productType: string;
};

export interface DeviceInfo {
  udid: string;
  name: string;
  model: DeviceModel;
  /** iOS marketing version, e.g. "17.4.1"; empty when it could not be read. */
  iosVersion: string;
  connection: ConnectionType;
}

export type LocationChannel = 'legacy' | 'dvt' | 'unavailable';

export interface DeviceStatus {
  udid: string;
  connected: boolean;
  trusted: boolean | null;
  developerMode: boolean | null;
  ddiMounted: boolean | null;
  tunnel: 'idle' | 'starting' | 'up' | 'failed';
  locationChannel: LocationChannel;
  /** Bounded, already-redacted human readable status line (English). */
  message: string;
}

export interface TunnelStatus {
  udid: string;
  status: 'idle' | 'starting' | 'up' | 'failed';
  detail: string;
  port: number | null;
}

export type SimState = 'idle' | 'running' | 'paused' | 'stopping';

export interface SimProgress {
  sessionId: string;
  /** Index of the current route point the simulated position is on. */
  index: number;
  lat: number;
  lng: number;
  /** Meters traveled since the session started. */
  distance: number;
  totalDistance: number;
  /** Meters left in the current lap (loop) or in the whole route. */
  remaining: number;
  elapsedMs: number;
  etaMs: number;
  speedMps: number;
  /** 0..1 progress of the current lap. */
  progress: number;
  loopsCompleted: number;
}

export interface SimStatus {
  state: SimState;
  sessionId: string | null;
  deviceUdid: string | null;
  progress: SimProgress | null;
}

export interface SimStartParams {
  points: RoutePoints;
  speedMps: number;
  loop: boolean;
  /** Tick interval in milliseconds. Default 1000, minimum 200. */
  tickIntervalMs?: number;
  /** Target device; when omitted the sidecar's connected device is used. */
  udid?: string;
}

export interface RouteValidation {
  ok: boolean;
  distanceMeters: number;
  segmentCount: number;
  durationSeconds: number;
  errors: string[];
  warnings: string[];
  bbox: { minLat: number; maxLat: number; minLng: number; maxLng: number } | null;
}

export type DiagnosticStatus = 'ok' | 'warn' | 'error' | 'skipped';

export interface DiagnosticItem {
  /** Stable identifier; the renderer localizes known ids. */
  id: string;
  status: DiagnosticStatus;
  /** English label and detail produced by the sidecar. */
  title: string;
  detail: string;
  advice: string;
  /** Extra already-redacted fields for display. */
  facts: Record<string, string>;
}

export interface DiagnosticReport {
  generatedAt: string;
  platform: string;
  appVersion: string;
  sidecarVersion: string;
  items: DiagnosticItem[];
  summary: { ok: number; warn: number; error: number; skipped: number };
  /** Plain text, UTF-8, already redacted; safe to copy or open an issue with. */
  text: string;
}

export type MapProvider = 'osm' | 'amap' | 'tencent' | 'custom';
export type UnitSystem = 'metric' | 'imperial';

export interface AppSettings {
  defaultSpeedMps: number;
  tickIntervalMs: number;
  units: UnitSystem;
  mapProvider: MapProvider;
  mapCustomTileUrl: string;
  mapApiKey: string;
  updateCheckEnabled: boolean;
  /** Informational copy of the sidecar data directory. */
  dataDir: string;
}

export interface FavoriteLocation {
  id: number;
  kind: 'location';
  name: string;
  lat: number;
  lng: number;
  createdAt: string;
}

export interface FavoriteRoute {
  id: number;
  kind: 'route';
  name: string;
  points: RoutePoints;
  speedMps: number;
  createdAt: string;
}

export type Favorite = FavoriteLocation | FavoriteRoute;

export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  time: string;
  level: LogLevel;
  /** 'app' for the Electron process, 'sidecar' for the Python service. */
  source: 'app' | 'sidecar';
  scope: string;
  message: string;
}

export type ThemeMode = 'light' | 'dark' | 'system';
export type Language = 'en' | 'zh-CN';

export interface WindowBounds {
  width: number;
  height: number;
  x: number | null;
  y: number | null;
  maximized: boolean;
}

/** Preferences owned by the Electron main process (survive restarts). */
export interface Preferences {
  language: Language;
  theme: ThemeMode;
  disclaimerAccepted: boolean;
  /** Incremented when the disclaimer text changes and must be re-accepted. */
  disclaimerVersion: number;
  minimizeToTray: boolean;
  closeToTray: boolean;
  launchAtLogin: boolean;
  windowBounds: WindowBounds;
}

export const DEFAULT_PREFERENCES: Preferences = {
  language: 'zh-CN',
  theme: 'system',
  disclaimerAccepted: false,
  disclaimerVersion: 1,
  minimizeToTray: false,
  closeToTray: false,
  launchAtLogin: false,
  windowBounds: { width: 1280, height: 800, x: null, y: null, maximized: false },
};

export const DISCLAIMER_VERSION = 1;

export interface AppInfo {
  name: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  arch: string;
  userDataDir: string;
  logsDir: string;
  sidecarVersion: string | null;
  isPackaged: boolean;
  commit: string | null;
}

export interface UpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'error' | 'disabled';
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string | null;
  checkedAt: string;
  message: string;
}

export interface FileDialogFilter {
  name: string;
  extensions: string[];
}

export type WindowCommand = 'minimize' | 'maximize-toggle' | 'close';

export interface FileDialogResult {
  canceled: boolean;
  path: string | null;
}

/** Human readable formatting helpers (unit aware where it matters). */

import type { UnitSystem } from '@shared/types';

const METERS_PER_FOOT = 0.3048;
const METERS_PER_MILE = 1609.344;
const FEET_PER_MILE = METERS_PER_MILE / METERS_PER_FOOT;
const MPS_TO_KMH = 3.6;
const MPS_TO_MPH = 3600 / METERS_PER_MILE;

const EMPTY = '—';

function validNumber(value: number): boolean {
  return Number.isFinite(value);
}

/** Formats a distance, switching units automatically. */
export function formatDistance(meters: number, units: UnitSystem = 'metric'): string {
  if (!validNumber(meters) || meters < 0) return EMPTY;
  if (units === 'imperial') {
    const feet = meters / METERS_PER_FOOT;
    if (feet < FEET_PER_MILE) return `${Math.round(feet)} ft`;
    const miles = meters / METERS_PER_MILE;
    return `${miles < 10 ? miles.toFixed(2) : miles.toFixed(1)} mi`;
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(2) : km.toFixed(1)} km`;
}

/** Formats a speed given in meters per second. */
export function formatSpeed(mps: number, units: UnitSystem = 'metric'): string {
  if (!validNumber(mps) || mps < 0) return EMPTY;
  if (units === 'imperial') {
    return `${(mps * MPS_TO_MPH).toFixed(1)} mph`;
  }
  return `${(mps * MPS_TO_KMH).toFixed(1)} km/h`;
}

/** Slider label that keeps the canonical m/s value visible. */
export function formatSpeedMps(mps: number): string {
  if (!validNumber(mps)) return EMPTY;
  return `${mps.toFixed(1)} m/s`;
}

/** Formats a duration in milliseconds as `m:ss` or `h:mm:ss`. */
export function formatDuration(ms: number): string {
  if (!validNumber(ms) || ms < 0) return EMPTY;
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const paddedSeconds = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${paddedSeconds}`;
  }
  return `${minutes}:${paddedSeconds}`;
}

/** Formats a 0..1 ratio as a percentage without trailing `.0`. */
export function formatPercent(ratio: number): string {
  if (!validNumber(ratio)) return EMPTY;
  const clamped = Math.min(1, Math.max(0, ratio));
  const percent = clamped * 100;
  return `${Number.isInteger(percent) ? percent.toFixed(0) : percent.toFixed(1)}%`;
}

/** Formats a coordinate with the contract's 6 decimal places. */
export function formatCoordinate(value: number): string {
  if (!validNumber(value)) return EMPTY;
  return value.toFixed(6);
}

/** Formats a fixed-precision number, falling back to an em dash when invalid. */
export function formatNumber(value: number, fractionDigits = 1): string {
  if (!validNumber(value)) return EMPTY;
  return value.toFixed(fractionDigits);
}

/** Formats an ISO timestamp for display; invalid input yields an em dash. */
export function formatDateTime(iso: string, locale: string = 'en'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return EMPTY;
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** Short `HH:mm:ss` timestamp used by the log list. */
export function formatLogTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return EMPTY;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Formats a byte count in binary units. */
export function formatBytes(bytes: number): string {
  if (!validNumber(bytes) || bytes < 0) return EMPTY;
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unitIndex]}`;
}

/** Shortens a file path for display while keeping the last segments. */
export function shortenPath(path: string, maxLength = 60): string {
  if (path.length <= maxLength) return path;
  const tail = path.slice(-(maxLength - 1));
  return `…${tail}`;
}

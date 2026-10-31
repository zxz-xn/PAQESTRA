/** Input validation shared by the map workspace, route editor and simulator. */

import type { LatLng, RoutePoints } from '@shared/types';
import { haversineDistance } from './geo';

export const LAT_MIN = -90;
export const LAT_MAX = 90;
export const LNG_MIN = -180;
export const LNG_MAX = 180;

export const MIN_ROUTE_POINTS = 2;
export const MAX_ROUTE_POINTS = 10000;
/** Two consecutive points closer than this are rejected by the sidecar. */
export const MIN_SEGMENT_METERS = 0.5;

export const MIN_SPEED_MPS = 0.5;
export const MAX_SPEED_MPS = 30;
export const DEFAULT_SPEED_MPS = 5;
export const SPEED_STEP_MPS = 0.5;

export const MIN_TICK_MS = 200;
/** The RPC accepts up to 60s; the simulator UI exposes a 2000ms-friendly range. */
export const MAX_TICK_MS = 60000;
export const MAX_UI_TICK_MS = 5000;
export const DEFAULT_TICK_MS = 1000;
export const TICK_STEP_MS = 100;

export const MAX_ROUTE_NAME_LENGTH = 120;
export const MAX_FAVORITE_NAME_LENGTH = 80;

export const COORDINATE_PRECISION = 6;

export function isValidLat(value: number): boolean {
  return Number.isFinite(value) && value >= LAT_MIN && value <= LAT_MAX;
}

export function isValidLng(value: number): boolean {
  return Number.isFinite(value) && value >= LNG_MIN && value <= LNG_MAX;
}

export function isValidLatLng(point: LatLng): boolean {
  return isValidLat(point.lat) && isValidLng(point.lng);
}

/** Rounds to the 6 decimal places required by the RPC contract. */
export function roundCoordinate(value: number): number {
  const factor = 10 ** COORDINATE_PRECISION;
  return Math.round(value * factor) / factor;
}

export function roundPoint(point: LatLng): LatLng {
  return { lat: roundCoordinate(point.lat), lng: roundCoordinate(point.lng) };
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clampSpeed(value: number): number {
  return clamp(value, MIN_SPEED_MPS, MAX_SPEED_MPS);
}

export function clampTickInterval(value: number): number {
  return clamp(value, MIN_TICK_MS, MAX_TICK_MS);
}

export function isValidSpeed(value: number): boolean {
  return Number.isFinite(value) && value >= MIN_SPEED_MPS && value <= MAX_SPEED_MPS;
}

export function isValidTickInterval(value: number): boolean {
  return Number.isFinite(value) && value >= MIN_TICK_MS && value <= MAX_TICK_MS;
}

/**
 * Parses a single "lat,lng" pair. Accepts comma, semicolon or whitespace as
 * separator and tolerates surrounding spaces. Returns `null` when the text is
 * not a valid point.
 */
export function parseCoordinatePair(text: string): LatLng | null {
  const cleaned = text.trim();
  if (!cleaned) return null;
  const parts = cleaned.split(/[\s,;]+/).filter(Boolean);
  if (parts.length !== 2) return null;
  const lat = Number(parts[0]);
  const lng = Number(parts[1]);
  if (!isValidLat(lat) || !isValidLng(lng)) return null;
  return { lat: roundCoordinate(lat), lng: roundCoordinate(lng) };
}

export interface LatLngInputResult {
  ok: boolean;
  value?: LatLng;
  error?: 'lat' | 'lng' | 'empty';
}

/** Validates two independent coordinate input fields. */
export function parseLatLngInput(latText: string, lngText: string): LatLngInputResult {
  const latTrimmed = latText.trim();
  const lngTrimmed = lngText.trim();
  if (!latTrimmed || !lngTrimmed) return { ok: false, error: 'empty' };
  const lat = Number(latTrimmed);
  const lng = Number(lngTrimmed);
  if (!isValidLat(lat)) return { ok: false, error: 'lat' };
  if (!isValidLng(lng)) return { ok: false, error: 'lng' };
  return { ok: true, value: { lat: roundCoordinate(lat), lng: roundCoordinate(lng) } };
}

export type RouteIssueCode =
  | 'too_few_points'
  | 'too_many_points'
  | 'invalid_coordinate'
  | 'duplicate_segment';

export interface RouteIssue {
  code: RouteIssueCode;
  /** Index of the offending point or segment start, when meaningful. */
  index?: number;
}

export interface RouteValidationResult {
  ok: boolean;
  issues: RouteIssue[];
}

/**
 * Validates a point list against the same constraints the sidecar enforces
 * before a simulation may start.
 */
export function validateRoutePoints(points: RoutePoints): RouteValidationResult {
  const issues: RouteIssue[] = [];
  if (points.length < MIN_ROUTE_POINTS) {
    issues.push({ code: 'too_few_points' });
  }
  if (points.length > MAX_ROUTE_POINTS) {
    issues.push({ code: 'too_many_points' });
  }
  points.forEach((point, index) => {
    if (!isValidLatLng(point)) {
      issues.push({ code: 'invalid_coordinate', index });
    }
  });
  for (let i = 1; i < points.length; i += 1) {
    const previous = points[i - 1];
    const current = points[i];
    if (!isValidLatLng(previous) || !isValidLatLng(current)) continue;
    if (haversineDistance(previous, current) <= MIN_SEGMENT_METERS) {
      issues.push({ code: 'duplicate_segment', index: i - 1 });
    }
  }
  return { ok: issues.length === 0, issues };
}

/** Cheap check used to enable the "Start" button. */
export function isSimulatableRoute(points: RoutePoints): boolean {
  return validateRoutePoints(points).ok;
}

/** Trims a user supplied name and enforces the contract length. */
export function normalizeName(value: string, maxLength: number, fallback: string): string {
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLength);
}

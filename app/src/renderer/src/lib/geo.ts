/**
 * Geodesic helpers used by the map, the route editor and the simulator HUD.
 *
 * Every coordinate handled by this module is WGS84 decimal degrees. The map
 * layer converts to GCJ-02 / BD-09 only when rendering a provider tile layer.
 */

import type { LatLng, RoutePoints } from '@shared/types';

/** IUGG mean Earth radius in meters. */
export const EARTH_RADIUS_M = 6371008.8;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function toRadians(degrees: number): number {
  return degrees * DEG_TO_RAD;
}

export function toDegrees(radians: number): number {
  return radians * RAD_TO_DEG;
}

/**
 * Normalizes a longitude into [-180, 180).
 * `normalizeLng(180)` returns `-180`; callers that care about the exact
 * representation should compare via `Math.abs(value) === 180`.
 */
export function normalizeLng(lng: number): number {
  if (!Number.isFinite(lng)) return Number.NaN;
  const wrapped = (((lng + 180) % 360) + 360) % 360;
  return wrapped - 180;
}

/** Signed shortest longitude delta from `from` to `to`, in degrees. */
export function shortestLngDelta(from: number, to: number): number {
  return normalizeLng(to - from);
}

/** Great-circle distance in meters between two WGS84 points. */
export function haversineDistance(a: LatLng, b: LatLng): number {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const dLat = lat2 - lat1;
  const dLng = toRadians(shortestLngDelta(a.lng, b.lng));
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const clamped = Math.min(1, Math.max(0, h));
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(clamped));
}

/** Initial bearing from `a` to `b` in degrees clockwise from north (0..360). */
export function bearing(a: LatLng, b: LatLng): number {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const dLng = toRadians(shortestLngDelta(a.lng, b.lng));
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = toDegrees(Math.atan2(y, x));
  return (deg + 360) % 360;
}

/**
 * Spherical linear interpolation between two WGS84 points.
 * Handles the antimeridian and near-polar travel because the interpolation is
 * performed on 3D unit vectors rather than on naive latitude/longitude lerps.
 */
export function interpolate(a: LatLng, b: LatLng, fraction: number): LatLng {
  const t = Math.min(1, Math.max(0, fraction));
  if (t === 0) return { lat: a.lat, lng: a.lng };
  if (t === 1) return { lat: b.lat, lng: normalizeLng(b.lng) };

  const lat1 = toRadians(a.lat);
  const lng1 = toRadians(a.lng);
  const lat2 = toRadians(b.lat);
  const lng2 = toRadians(b.lng);
  const dLat = lat2 - lat1;
  const dLng = lng2 - lng1;
  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);
  const h = sinHalfLat * sinHalfLat + Math.cos(lat1) * Math.cos(lat2) * sinHalfLng * sinHalfLng;
  const d = 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
  if (d === 0) return { lat: a.lat, lng: normalizeLng(a.lng) };

  const sinD = Math.sin(d);
  const wa = Math.sin((1 - t) * d) / sinD;
  const wb = Math.sin(t * d) / sinD;

  const x = wa * Math.cos(lat1) * Math.cos(lng1) + wb * Math.cos(lat2) * Math.cos(lng2);
  const y = wa * Math.cos(lat1) * Math.sin(lng1) + wb * Math.cos(lat2) * Math.sin(lng2);
  const z = wa * Math.sin(lat1) + wb * Math.sin(lat2);

  return {
    lat: toDegrees(Math.atan2(z, Math.sqrt(x * x + y * y))),
    lng: normalizeLng(toDegrees(Math.atan2(y, x))),
  };
}

/** Cumulative distance at every point; always starts with 0 and same length as input. */
export function pathDistances(points: RoutePoints): number[] {
  const distances = new Array<number>(points.length);
  if (points.length === 0) return distances;
  distances[0] = 0;
  for (let i = 1; i < points.length; i += 1) {
    distances[i] = distances[i - 1] + haversineDistance(points[i - 1], points[i]);
  }
  return distances;
}

/** Total length of a polyline in meters. */
export function pathLength(points: RoutePoints): number {
  if (points.length < 2) return 0;
  const distances = pathDistances(points);
  return distances[distances.length - 1];
}

export interface PathPosition {
  /** Position on the polyline in WGS84. */
  point: LatLng;
  /** Index of the segment start point (0 based). */
  index: number;
  /** 0..1 position inside that segment. */
  fraction: number;
}

/**
 * Returns the point at `distance` meters along the polyline.
 * `distance` is clamped into [0, total length]. Returns `null` for an empty
 * point list; a single point is returned as-is.
 */
export function pointAtDistance(points: RoutePoints, distance: number): PathPosition | null {
  if (points.length === 0) return null;
  const first = points[0];
  if (points.length === 1)
    return { point: { lat: first.lat, lng: first.lng }, index: 0, fraction: 0 };

  const distances = pathDistances(points);
  const total = distances[distances.length - 1];
  const clamped = Math.min(Math.max(Number.isFinite(distance) ? distance : 0, 0), total);
  if (clamped === total) {
    const last = points[points.length - 1];
    return { point: { lat: last.lat, lng: last.lng }, index: points.length - 2, fraction: 1 };
  }

  for (let i = 1; i < points.length; i += 1) {
    if (clamped <= distances[i]) {
      const segmentLength = distances[i] - distances[i - 1];
      const fraction = segmentLength === 0 ? 0 : (clamped - distances[i - 1]) / segmentLength;
      return {
        point: interpolate(points[i - 1], points[i], fraction),
        index: i - 1,
        fraction,
      };
    }
  }

  const last = points[points.length - 1];
  return { point: { lat: last.lat, lng: last.lng }, index: points.length - 2, fraction: 1 };
}

export interface LatLngBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

/** Bounding box of a point list; `null` for an empty list. */
export function boundsOf(points: RoutePoints): LatLngBounds | null {
  if (points.length === 0) return null;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  let minLng = Number.POSITIVE_INFINITY;
  let maxLng = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minLat = Math.min(minLat, point.lat);
    maxLat = Math.max(maxLat, point.lat);
    minLng = Math.min(minLng, point.lng);
    maxLng = Math.max(maxLng, point.lng);
  }
  return { minLat, maxLat, minLng, maxLng };
}

/** Center of the bounding box, suitable as a default map center. */
export function centerOf(points: RoutePoints): LatLng | null {
  const bounds = boundsOf(points);
  if (!bounds) return null;
  return {
    lat: (bounds.minLat + bounds.maxLat) / 2,
    lng: (bounds.minLng + bounds.maxLng) / 2,
  };
}

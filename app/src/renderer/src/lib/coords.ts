/**
 * Coordinate system conversions required by Chinese map providers.
 *
 * Contract: every coordinate that crosses a process or file boundary is
 * WGS84. GCJ-02 (Mars coordinates, used by AMap) and BD-09 (Baidu) are applied
 * only to what is drawn on the map, and reversed before anything leaves the
 * map component.
 *
 * The algorithms below are the widely documented public formulas; they are
 * implemented here from the published description, not copied from any
 * proprietary product. Accuracy is approximately 1 meter, which is sufficient
 * for map display.
 */

import type { LatLng, MapProvider } from '@shared/types';
import { normalizeLng } from './geo';

export type CoordinateSystem = 'wgs84' | 'gcj02' | 'bd09';

const PI = Math.PI;
/** Krasovsky 1940 semi-major axis (meters), the datum used by GCJ-02. */
const KRASOVSKY_A = 6378245.0;
/** Krasovsky 1940 first eccentricity squared. */
const KRASOVSKY_EE = 0.006693421622965943;

const BD09_X_PI = (3000.0 * PI) / 180.0;
const BD09_MAGIC = 0.0065;
const BD09_MAGIC_RAD = 0.00002;
const BD09_MAGIC_THETA = 0.000003;

/** True when the coordinate falls outside the area where GCJ-02 is applied. */
export function outOfChina(lat: number, lng: number): boolean {
  return !(lng > 73.66 && lng < 135.05 && lat > 3.86 && lat < 53.55);
}

function transformLat(x: number, y: number): number {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320.0 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

/** WGS84 → GCJ-02. Outside mainland China the input is returned unchanged. */
export function wgs84ToGcj02(point: LatLng): LatLng {
  const { lat, lng } = point;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || outOfChina(lat, lng)) {
    return { lat, lng };
  }
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);

  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - KRASOVSKY_EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((KRASOVSKY_A * (1 - KRASOVSKY_EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((KRASOVSKY_A / sqrtMagic) * Math.cos(radLat) * PI);

  return { lat: lat + dLat, lng: normalizeLng(lng + dLng) };
}

/**
 * GCJ-02 → WGS84 using the standard fixed-point inverse. Three iterations
 * converge well below one meter for the area where GCJ-02 applies.
 */
export function gcj02ToWgs84(point: LatLng): LatLng {
  const { lat, lng } = point;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || outOfChina(lat, lng)) {
    return { lat, lng };
  }
  let current: LatLng = { lat, lng };
  for (let i = 0; i < 3; i += 1) {
    const converted = wgs84ToGcj02(current);
    current = {
      lat: current.lat + (lat - converted.lat),
      lng: current.lng + (lng - converted.lng),
    };
  }
  return current;
}

/** GCJ-02 → BD-09. */
export function gcj02ToBd09(point: LatLng): LatLng {
  const { lat, lng } = point;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || outOfChina(lat, lng)) {
    return { lat, lng };
  }
  const x = lng;
  const y = lat;
  const z = Math.sqrt(x * x + y * y) + BD09_MAGIC_RAD * Math.sin(y * BD09_X_PI);
  const theta = Math.atan2(y, x) + BD09_MAGIC_THETA * Math.cos(x * BD09_X_PI);
  return {
    lat: z * Math.sin(theta) + BD09_MAGIC,
    lng: normalizeLng(z * Math.cos(theta) + BD09_MAGIC),
  };
}

/** BD-09 → GCJ-02. */
export function bd09ToGcj02(point: LatLng): LatLng {
  const { lat, lng } = point;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || outOfChina(lat, lng)) {
    return { lat, lng };
  }
  const x = lng - BD09_MAGIC;
  const y = lat - BD09_MAGIC;
  const z = Math.sqrt(x * x + y * y) - BD09_MAGIC_RAD * Math.sin(y * BD09_X_PI);
  const theta = Math.atan2(y, x) - BD09_MAGIC_THETA * Math.cos(x * BD09_X_PI);
  return {
    lat: z * Math.sin(theta),
    lng: normalizeLng(z * Math.cos(theta)),
  };
}

/** WGS84 → BD-09. */
export function wgs84ToBd09(point: LatLng): LatLng {
  return gcj02ToBd09(wgs84ToGcj02(point));
}

/** BD-09 → WGS84. */
export function bd09ToWgs84(point: LatLng): LatLng {
  return gcj02ToWgs84(bd09ToGcj02(point));
}

/** Converts between any two supported coordinate systems. */
export function convertCoordinate(
  point: LatLng,
  from: CoordinateSystem,
  to: CoordinateSystem,
): LatLng {
  if (from === to) return { lat: point.lat, lng: point.lng };
  if (from === 'wgs84') {
    if (to === 'gcj02') return wgs84ToGcj02(point);
    return wgs84ToBd09(point);
  }
  if (from === 'gcj02') {
    if (to === 'wgs84') return gcj02ToWgs84(point);
    return gcj02ToBd09(point);
  }
  if (to === 'wgs84') return bd09ToWgs84(point);
  return bd09ToGcj02(point);
}

/** The coordinate system used by the tile layer of a map provider. */
export function coordinateSystemForProvider(provider: MapProvider): CoordinateSystem {
  switch (provider) {
    // Both AMap and Tencent/Tencent Maps publish their raster tiles in GCJ-02.
    case 'amap':
    case 'tencent':
      return 'gcj02';
    default:
      return 'wgs84';
  }
}

/** WGS84 → the provider's display coordinates. */
export function toProviderPoint(point: LatLng, provider: MapProvider): LatLng {
  return convertCoordinate(point, 'wgs84', coordinateSystemForProvider(provider));
}

/** Provider display coordinates → WGS84. */
export function fromProviderPoint(point: LatLng, provider: MapProvider): LatLng {
  return convertCoordinate(point, coordinateSystemForProvider(provider), 'wgs84');
}

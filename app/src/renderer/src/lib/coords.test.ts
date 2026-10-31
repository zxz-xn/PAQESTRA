import { describe, expect, it } from 'vitest';

import {
  bd09ToGcj02,
  bd09ToWgs84,
  convertCoordinate,
  coordinateSystemForProvider,
  fromProviderPoint,
  gcj02ToBd09,
  gcj02ToWgs84,
  outOfChina,
  toProviderPoint,
  wgs84ToBd09,
  wgs84ToGcj02,
} from './coords';
import { haversineDistance } from './geo';

/** A published WGS84 → GCJ-02 reference pair for Shanghai (eviltransform docs). */
const SHANGHAI_WGS = { lat: 31.1774276, lng: 121.5272106 };
const SHANGHAI_GCJ = { lat: 31.17530398364597, lng: 121.531541859215 };

const BEIJING_WGS = { lat: 39.908692, lng: 116.397477 };
const BEIJING_GCJ = { lat: 39.91009549393981, lng: 116.40372056710368 };
const BEIJING_BD = { lat: 39.91693482818266, lng: 116.41009355979178 };

const LONDON = { lat: 51.5074, lng: -0.1278 };

/** Approximate distance in meters between two close coordinates. */
function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  return haversineDistance(a, b);
}

describe('outOfChina', () => {
  it('detects mainland China coordinates', () => {
    expect(outOfChina(SHANGHAI_WGS.lat, SHANGHAI_WGS.lng)).toBe(false);
    expect(outOfChina(BEIJING_WGS.lat, BEIJING_WGS.lng)).toBe(false);
  });

  it('rejects coordinates outside the GCJ-02 area', () => {
    expect(outOfChina(LONDON.lat, LONDON.lng)).toBe(true);
    expect(outOfChina(40.7128, -74.006)).toBe(true);
  });
});

describe('WGS84 ↔ GCJ-02', () => {
  it('matches the known Shanghai reference pair within one meter', () => {
    const converted = wgs84ToGcj02(SHANGHAI_WGS);
    expect(distanceMeters(converted, SHANGHAI_GCJ)).toBeLessThan(1);
  });

  it('matches the known Beijing reference pair within one meter', () => {
    const converted = wgs84ToGcj02(BEIJING_WGS);
    expect(distanceMeters(converted, BEIJING_GCJ)).toBeLessThan(1);
  });

  it('round-trips back within one meter', () => {
    const roundTripped = gcj02ToWgs84(BEIJING_GCJ);
    expect(distanceMeters(roundTripped, BEIJING_WGS)).toBeLessThan(1);
  });

  it('does not shift coordinates outside China', () => {
    expect(wgs84ToGcj02(LONDON)).toEqual(LONDON);
    expect(gcj02ToWgs84(LONDON)).toEqual(LONDON);
  });

  it('produces a visible but bounded offset inside China', () => {
    const offset = distanceMeters(BEIJING_WGS, BEIJING_GCJ);
    expect(offset).toBeGreaterThan(100);
    expect(offset).toBeLessThan(1500);
  });
});

describe('BD-09 conversions', () => {
  it('matches the known GCJ-02 → BD-09 pair within one meter', () => {
    const converted = gcj02ToBd09(BEIJING_GCJ);
    expect(distanceMeters(converted, BEIJING_BD)).toBeLessThan(1);
  });

  it('round-trips GCJ-02 → BD-09 → GCJ-02', () => {
    const roundTripped = bd09ToGcj02(gcj02ToBd09(BEIJING_GCJ));
    expect(distanceMeters(roundTripped, BEIJING_GCJ)).toBeLessThan(1);
  });

  it('round-trips WGS84 → BD-09 → WGS84', () => {
    const roundTripped = bd09ToWgs84(wgs84ToBd09(BEIJING_WGS));
    expect(distanceMeters(roundTripped, BEIJING_WGS)).toBeLessThan(1);
  });

  it('does not shift points outside China through the BD-09 chain', () => {
    const converted = wgs84ToBd09(LONDON);
    expect(distanceMeters(converted, LONDON)).toBeLessThan(1);
  });
});

describe('convertCoordinate', () => {
  it('returns an equivalent point for identity conversions', () => {
    expect(convertCoordinate(BEIJING_WGS, 'wgs84', 'wgs84')).toEqual(BEIJING_WGS);
    expect(convertCoordinate(BEIJING_GCJ, 'gcj02', 'gcj02')).toEqual(BEIJING_GCJ);
  });

  it('supports arbitrary pairs', () => {
    const viaHelper = convertCoordinate(BEIJING_WGS, 'wgs84', 'bd09');
    const direct = wgs84ToBd09(BEIJING_WGS);
    expect(distanceMeters(viaHelper, direct)).toBeLessThan(0.01);
  });
});

describe('map provider coordinate systems', () => {
  it('maps OSM to WGS84 and Chinese providers to GCJ-02', () => {
    expect(coordinateSystemForProvider('osm')).toBe('wgs84');
    expect(coordinateSystemForProvider('custom')).toBe('wgs84');
    expect(coordinateSystemForProvider('amap')).toBe('gcj02');
    expect(coordinateSystemForProvider('tencent')).toBe('gcj02');
  });

  it('round-trips through provider coordinates', () => {
    const display = toProviderPoint(BEIJING_WGS, 'amap');
    const back = fromProviderPoint(display, 'amap');
    expect(distanceMeters(back, BEIJING_WGS)).toBeLessThan(1);
    expect(fromProviderPoint(BEIJING_WGS, 'osm')).toEqual(BEIJING_WGS);
  });
});

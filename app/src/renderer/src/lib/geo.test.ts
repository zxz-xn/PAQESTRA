import { describe, expect, it } from 'vitest';

import type { LatLng } from '@shared/types';

import {
  bearing,
  boundsOf,
  centerOf,
  EARTH_RADIUS_M,
  haversineDistance,
  interpolate,
  normalizeLng,
  pathDistances,
  pathLength,
  pointAtDistance,
  shortestLngDelta,
} from './geo';

const PARIS: LatLng = { lat: 48.8566, lng: 2.3522 };
const LONDON: LatLng = { lat: 51.5074, lng: -0.1278 };

describe('haversineDistance', () => {
  it('matches the known Paris → London distance', () => {
    expect(haversineDistance(PARIS, LONDON)).toBeCloseTo(343556.53, 1);
  });

  it('returns zero for identical points', () => {
    expect(haversineDistance(PARIS, PARIS)).toBe(0);
  });

  it('crosses the antimeridian using the short way around', () => {
    const distance = haversineDistance({ lat: 0, lng: 179.5 }, { lat: 0, lng: -179.5 });
    expect(distance).toBeCloseTo(111195.08, 1);
  });

  it('exposes the mean Earth radius', () => {
    expect(EARTH_RADIUS_M).toBeCloseTo(6371008.8, 1);
  });
});

describe('longitude helpers', () => {
  it('normalizes longitudes into [-180, 180)', () => {
    expect(normalizeLng(190)).toBeCloseTo(-170, 9);
    expect(normalizeLng(-190)).toBeCloseTo(170, 9);
    expect(normalizeLng(180)).toBeCloseTo(-180, 9);
    expect(normalizeLng(45)).toBeCloseTo(45, 9);
  });

  it('computes the shortest signed delta', () => {
    expect(shortestLngDelta(179, -179)).toBeCloseTo(2, 9);
    expect(shortestLngDelta(-179, 179)).toBeCloseTo(-2, 9);
  });

  it('produces NaN for non-finite input', () => {
    expect(Number.isNaN(normalizeLng(Number.NaN))).toBe(true);
  });
});

describe('interpolate', () => {
  it('returns the endpoints exactly', () => {
    expect(interpolate({ lat: 10, lng: 20 }, { lat: 30, lng: 40 }, 0)).toEqual({
      lat: 10,
      lng: 20,
    });
    const end = interpolate({ lat: 10, lng: 20 }, { lat: 30, lng: 40 }, 1);
    expect(end.lat).toBeCloseTo(30, 9);
    expect(end.lng).toBeCloseTo(40, 9);
  });

  it('interpolates a simple equator segment', () => {
    const mid = interpolate({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, 0.5);
    expect(mid.lat).toBeCloseTo(0, 9);
    expect(mid.lng).toBeCloseTo(0.5, 9);
  });

  it('goes across the antimeridian instead of around the globe', () => {
    const mid = interpolate({ lat: 0, lng: 179.5 }, { lat: 0, lng: -179.5 }, 0.5);
    expect(mid.lat).toBeCloseTo(0, 9);
    expect(Math.abs(mid.lng)).toBeCloseTo(180, 6);
  });

  it('clamps the fraction to [0, 1]', () => {
    const below = interpolate({ lat: 0, lng: 0 }, { lat: 0, lng: 10 }, -2);
    const above = interpolate({ lat: 0, lng: 0 }, { lat: 0, lng: 10 }, 4);
    expect(below.lng).toBeCloseTo(0, 9);
    expect(above.lng).toBeCloseTo(10, 9);
  });
});

describe('path helpers', () => {
  const points: LatLng[] = [
    { lat: 0, lng: 0 },
    { lat: 0, lng: 1 },
    { lat: 0, lng: 2 },
  ];

  it('builds cumulative distances with the correct length', () => {
    const distances = pathDistances(points);
    expect(distances).toHaveLength(3);
    expect(distances[0]).toBe(0);
    expect(distances[1]).toBeCloseTo(111195.08, 1);
    expect(distances[2]).toBeCloseTo(222390.16, 1);
  });

  it('returns zero length for fewer than two points', () => {
    expect(pathLength([])).toBe(0);
    expect(pathLength([{ lat: 1, lng: 2 }])).toBe(0);
  });

  it('returns the expected point at a distance', () => {
    const quarter = pointAtDistance(points, 111195.08 / 2);
    expect(quarter).not.toBeNull();
    expect(quarter?.point.lat).toBeCloseTo(0, 9);
    expect(quarter?.point.lng).toBeCloseTo(0.5, 7);
    expect(quarter?.index).toBe(0);
    expect(quarter?.fraction).toBeCloseTo(0.5, 6);
  });

  it('clamps out-of-range distances to the path ends', () => {
    const start = pointAtDistance(points, -100);
    const end = pointAtDistance(points, 1_000_000);
    expect(start?.point).toEqual({ lat: 0, lng: 0 });
    expect(end?.point.lat).toBeCloseTo(0, 9);
    expect(end?.point.lng).toBeCloseTo(2, 9);
    expect(end?.index).toBe(1);
  });

  it('handles empty and single point paths', () => {
    expect(pointAtDistance([], 10)).toBeNull();
    const single = pointAtDistance([{ lat: 5, lng: 6 }], 10);
    expect(single?.point).toEqual({ lat: 5, lng: 6 });
  });

  it('computes bounds and centers', () => {
    expect(boundsOf([])).toBeNull();
    expect(centerOf([])).toBeNull();
    const bounds = boundsOf([
      { lat: -1, lng: 4 },
      { lat: 3, lng: -2 },
    ]);
    expect(bounds).toEqual({ minLat: -1, maxLat: 3, minLng: -2, maxLng: 4 });
    expect(
      centerOf([
        { lat: -1, lng: 4 },
        { lat: 3, lng: -2 },
      ]),
    ).toEqual({ lat: 1, lng: 1 });
  });
});

describe('bearing', () => {
  it('points north and east correctly', () => {
    expect(bearing({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(0, 5);
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(90, 5);
  });
});

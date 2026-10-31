import { describe, expect, it } from 'vitest';

import {
  clamp,
  clampSpeed,
  clampTickInterval,
  isSimulatableRoute,
  isValidLat,
  isValidLatLng,
  isValidLng,
  isValidSpeed,
  isValidTickInterval,
  normalizeName,
  parseCoordinatePair,
  parseLatLngInput,
  roundCoordinate,
  roundPoint,
  validateRoutePoints,
} from './validators';

describe('coordinate validation', () => {
  it('accepts in-range latitudes and longitudes', () => {
    expect(isValidLat(0)).toBe(true);
    expect(isValidLat(-90)).toBe(true);
    expect(isValidLat(90)).toBe(true);
    expect(isValidLng(-180)).toBe(true);
    expect(isValidLng(180)).toBe(true);
  });

  it('rejects out-of-range or non-finite values', () => {
    expect(isValidLat(90.0001)).toBe(false);
    expect(isValidLat(-91)).toBe(false);
    expect(isValidLng(180.5)).toBe(false);
    expect(isValidLat(Number.NaN)).toBe(false);
    expect(isValidLng(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidLatLng({ lat: 10, lng: 10 })).toBe(true);
    expect(isValidLatLng({ lat: 10, lng: 200 })).toBe(false);
  });

  it('rounds to six decimals', () => {
    expect(roundCoordinate(39.123456789)).toBe(39.123457);
    expect(roundPoint({ lat: 1.0000004, lng: -2.0000006 })).toEqual({ lat: 1, lng: -2.000001 });
  });
});

describe('parseCoordinatePair', () => {
  it('accepts comma, semicolon and whitespace separators', () => {
    expect(parseCoordinatePair('39.9,116.4')).toEqual({ lat: 39.9, lng: 116.4 });
    expect(parseCoordinatePair('39.9;116.4')).toEqual({ lat: 39.9, lng: 116.4 });
    expect(parseCoordinatePair(' 39.9   116.4 ')).toEqual({ lat: 39.9, lng: 116.4 });
  });

  it('rejects malformed or out-of-range pairs', () => {
    expect(parseCoordinatePair('')).toBeNull();
    expect(parseCoordinatePair('abc')).toBeNull();
    expect(parseCoordinatePair('1,2,3')).toBeNull();
    expect(parseCoordinatePair('91,2')).toBeNull();
    expect(parseCoordinatePair('1,181')).toBeNull();
  });
});

describe('parseLatLngInput', () => {
  it('returns the parsed point', () => {
    expect(parseLatLngInput('39.9', '116.4')).toEqual({
      ok: true,
      value: { lat: 39.9, lng: 116.4 },
    });
  });

  it('distinguishes empty, latitude and longitude errors', () => {
    expect(parseLatLngInput('', '')).toEqual({ ok: false, error: 'empty' });
    expect(parseLatLngInput('91', '1')).toEqual({ ok: false, error: 'lat' });
    expect(parseLatLngInput('1', '181')).toEqual({ ok: false, error: 'lng' });
  });
});

describe('speed and tick validation', () => {
  it('accepts the documented speed range', () => {
    expect(isValidSpeed(0.5)).toBe(true);
    expect(isValidSpeed(30)).toBe(true);
    expect(isValidSpeed(0.49)).toBe(false);
    expect(isValidSpeed(30.01)).toBe(false);
    expect(isValidSpeed(Number.NaN)).toBe(false);
  });

  it('accepts the documented tick range', () => {
    expect(isValidTickInterval(200)).toBe(true);
    expect(isValidTickInterval(60000)).toBe(true);
    expect(isValidTickInterval(199)).toBe(false);
    expect(isValidTickInterval(60001)).toBe(false);
  });

  it('clamps values into range', () => {
    expect(clampSpeed(0)).toBe(0.5);
    expect(clampSpeed(99)).toBe(30);
    expect(clampTickInterval(10)).toBe(200);
    expect(clampTickInterval(999999)).toBe(60000);
    expect(clamp(Number.NaN, 1, 5)).toBe(1);
  });
});

describe('validateRoutePoints', () => {
  it('requires at least two points', () => {
    const empty = validateRoutePoints([]);
    expect(empty.ok).toBe(false);
    expect(empty.issues[0]?.code).toBe('too_few_points');
    expect(validateRoutePoints([{ lat: 1, lng: 2 }]).issues[0]?.code).toBe('too_few_points');
  });

  it('accepts a normal route', () => {
    const result = validateRoutePoints([
      { lat: 39.9, lng: 116.4 },
      { lat: 39.9005, lng: 116.4005 },
    ]);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(
      isSimulatableRoute([
        { lat: 39.9, lng: 116.4 },
        { lat: 39.9005, lng: 116.4005 },
      ]),
    ).toBe(true);
  });

  it('flags duplicate consecutive points', () => {
    const result = validateRoutePoints([
      { lat: 39.9, lng: 116.4 },
      { lat: 39.9, lng: 116.4 },
    ]);
    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe('duplicate_segment');
  });

  it('flags invalid coordinates with their index', () => {
    const result = validateRoutePoints([
      { lat: 39.9, lng: 116.4 },
      { lat: 91, lng: 116.4 },
    ]);
    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe('invalid_coordinate');
    expect(result.issues[0]?.index).toBe(1);
  });

  it('rejects routes above the maximum point count', () => {
    const points = Array.from({ length: 10001 }, (_, index) => ({
      lat: 1 + index * 0.00001,
      lng: 2,
    }));
    const result = validateRoutePoints(points);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'too_many_points')).toBe(true);
  });
});

describe('normalizeName', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeName('  Morning   jog  ', 80, 'fallback')).toBe('Morning jog');
  });

  it('falls back for empty names', () => {
    expect(normalizeName('   ', 80, 'fallback')).toBe('fallback');
  });

  it('truncates to the maximum length', () => {
    expect(normalizeName('x'.repeat(200), 20, 'fallback')).toHaveLength(20);
  });
});

import { describe, expect, it } from 'vitest';

import {
  formatBytes,
  formatCoordinate,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatLogTime,
  formatNumber,
  formatPercent,
  formatSpeed,
  formatSpeedMps,
  shortenPath,
} from './format';

const EMPTY = '\u2014';

describe('formatDistance', () => {
  it('uses meters below one kilometer', () => {
    expect(formatDistance(0)).toBe('0 m');
    expect(formatDistance(999.4)).toBe('999 m');
  });

  it('switches to kilometers with two decimals below 10 km', () => {
    expect(formatDistance(1000)).toBe('1.00 km');
    expect(formatDistance(5000)).toBe('5.00 km');
  });

  it('uses one decimal above 10 km', () => {
    expect(formatDistance(12345)).toBe('12.3 km');
  });

  it('formats imperial feet and miles', () => {
    expect(formatDistance(0.3048, 'imperial')).toBe('1 ft');
    expect(formatDistance(100, 'imperial')).toBe('328 ft');
    expect(formatDistance(1609.344, 'imperial')).toBe('1.00 mi');
  });

  it('returns an em dash for invalid or negative values', () => {
    expect(formatDistance(Number.NaN)).toBe(EMPTY);
    expect(formatDistance(-5)).toBe(EMPTY);
  });
});

describe('formatSpeed', () => {
  it('converts m/s to km/h', () => {
    expect(formatSpeed(5)).toBe('18.0 km/h');
    expect(formatSpeed(0.5)).toBe('1.8 km/h');
  });

  it('converts m/s to mph', () => {
    expect(formatSpeed(5, 'imperial')).toBe('11.2 mph');
  });

  it('keeps the canonical m/s slider label', () => {
    expect(formatSpeedMps(5)).toBe('5.0 m/s');
    expect(formatSpeedMps(Number.NaN)).toBe(EMPTY);
  });
});

describe('formatDuration', () => {
  it('formats minutes and seconds', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(59_000)).toBe('0:59');
    expect(formatDuration(59_600)).toBe('1:00');
  });

  it('adds hours when needed', () => {
    expect(formatDuration(3_600_000)).toBe('1:00:00');
    expect(formatDuration(3_661_000)).toBe('1:01:01');
  });

  it('returns an em dash for invalid or negative values', () => {
    expect(formatDuration(-1)).toBe(EMPTY);
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe(EMPTY);
  });
});

describe('formatPercent', () => {
  it('formats whole and fractional ratios', () => {
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(0.5)).toBe('50%');
    expect(formatPercent(1)).toBe('100%');
    expect(formatPercent(0.123)).toBe('12.3%');
  });

  it('clamps out-of-range ratios', () => {
    expect(formatPercent(-1)).toBe('0%');
    expect(formatPercent(3)).toBe('100%');
    expect(formatPercent(Number.NaN)).toBe(EMPTY);
  });
});

describe('number and coordinate formatting', () => {
  it('keeps six decimal places for coordinates', () => {
    expect(formatCoordinate(39.9)).toBe('39.900000');
    expect(formatCoordinate(-116.4)).toBe('-116.400000');
    expect(formatCoordinate(Number.NaN)).toBe(EMPTY);
  });

  it('formats fixed precision numbers', () => {
    expect(formatNumber(1.234, 2)).toBe('1.23');
    expect(formatNumber(Number.NaN)).toBe(EMPTY);
  });
});

describe('timestamps', () => {
  it('formats ISO timestamps', () => {
    const formatted = formatDateTime('2024-05-01T10:00:00.000Z', 'en');
    expect(formatted).toContain('2024');
  });

  it('returns an em dash for invalid timestamps', () => {
    expect(formatDateTime('not-a-date')).toBe(EMPTY);
  });

  it('formats compact log times', () => {
    expect(formatLogTime('2024-05-01T10:00:00.000Z')).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(formatLogTime('nope')).toBe(EMPTY);
  });
});

describe('formatBytes', () => {
  it('formats binary byte units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
  });

  it('returns an em dash for invalid values', () => {
    expect(formatBytes(-1)).toBe(EMPTY);
  });
});

describe('shortenPath', () => {
  it('keeps short paths intact', () => {
    expect(shortenPath('C:\\data', 20)).toBe('C:\\data');
  });

  it('shortens long paths from the front', () => {
    const longPath = `C:\\Users\\someone\\AppData\\Local\\Pacesync\\logs\\${'x'.repeat(60)}.log`;
    const shortened = shortenPath(longPath, 40);
    expect(shortened.startsWith('\u2026')).toBe(true);
    expect(shortened.length).toBe(40);
  });
});

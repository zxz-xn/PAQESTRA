import { describe, expect, it } from 'vitest';

import type { RouteDocument } from './route-formats';

import {
  DEFAULT_ROUTE_NAME,
  detectRouteFormat,
  parseRoute,
  parseRouteFile,
  RouteFormatError,
  serializeRoute,
} from './route-formats';

const SAMPLE: RouteDocument = {
  name: 'Riverside loop',
  points: [
    { lat: 39.9, lng: 116.4 },
    { lat: 39.9005, lng: 116.4005 },
    { lat: 39.901, lng: 116.401 },
  ],
  speedMps: 4.5,
  createdAt: '2024-05-01T10:00:00.000Z',
};

function expectRouteFormatError(fn: () => unknown, code: string): RouteFormatError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(RouteFormatError);
    const typed = error as RouteFormatError;
    expect(typed.code).toBe(code);
    return typed;
  }
  throw new Error('Expected a RouteFormatError to be thrown');
}

describe('detectRouteFormat', () => {
  it('recognizes supported extensions case-insensitively', () => {
    expect(detectRouteFormat('route.json')).toBe('json');
    expect(detectRouteFormat('route.GPX')).toBe('gpx');
    expect(detectRouteFormat('C:\\tracks\\walk.txt')).toBe('txt');
  });

  it('returns null for unknown extensions', () => {
    expect(detectRouteFormat('route.kml')).toBeNull();
    expect(detectRouteFormat('route')).toBeNull();
  });
});

describe('JSON routes', () => {
  it('parses a full document', () => {
    const parsed = parseRoute(serializeRoute(SAMPLE, 'json'), 'json');
    expect(parsed.name).toBe(SAMPLE.name);
    expect(parsed.speedMps).toBe(SAMPLE.speedMps);
    expect(parsed.points).toEqual(SAMPLE.points);
  });

  it('accepts a bare point array and uses the default name', () => {
    const parsed = parseRoute(
      JSON.stringify([
        { lat: 1, lng: 2 },
        { lat: 3, lng: 4 },
      ]),
      'json',
    );
    expect(parsed.name).toBe(DEFAULT_ROUTE_NAME);
    expect(parsed.points).toHaveLength(2);
  });

  it('accepts the "lon" spelling as an alias for lng', () => {
    const parsed = parseRoute(
      JSON.stringify([
        { lat: 1, lng: 2 },
        { lat: 3, lon: 4 },
      ]),
      'json',
    );
    expect(parsed.points[1]).toEqual({ lat: 3, lng: 4 });
  });

  it('round-trips a document byte for byte after re-parsing', () => {
    const text = serializeRoute(SAMPLE, 'json');
    const parsed = parseRoute(text, 'json');
    expect(serializeRoute(parsed, 'json')).toBe(text);
  });

  it('rejects malformed JSON with a helpful error', () => {
    const error = expectRouteFormatError(() => parseRoute('{oops', 'json'), 'invalid_json');
    expect(error.message).toContain('not valid JSON');
  });

  it('rejects an object without a points array', () => {
    expectRouteFormatError(() => parseRoute('{"name":"x"}', 'json'), 'invalid_shape');
  });

  it('reports the offending point index', () => {
    const error = expectRouteFormatError(
      () =>
        parseRoute(
          JSON.stringify([
            { lat: 1, lng: 2 },
            { lat: 99, lng: 2 },
          ]),
          'json',
        ),
      'invalid_point',
    );
    expect(error.message).toContain('Point 2');
  });

  it('rejects an empty point list', () => {
    expectRouteFormatError(() => parseRoute('{"points":[]}', 'json'), 'no_points');
  });

  it('rejects empty input', () => {
    expectRouteFormatError(() => parseRoute('   \n', 'json'), 'empty');
  });
});

describe('GPX routes', () => {
  const GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="PAQESTRA" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>Town walk</name></metadata>
  <trk>
    <name>Town walk</name>
    <trkseg>
      <trkpt lat="39.900000" lon="116.400000"><ele>20</ele></trkpt>
      <trkpt lat="39.900500" lon="116.400500"></trkpt>
    </trkseg>
  </trk>
</gpx>`;

  it('parses trkpt points and the track name', () => {
    const parsed = parseRoute(GPX, 'gpx');
    expect(parsed.name).toBe('Town walk');
    expect(parsed.points).toEqual([
      { lat: 39.9, lng: 116.4 },
      { lat: 39.9005, lng: 116.4005 },
    ]);
  });

  it('falls back to waypoints when no track points exist', () => {
    const waypoints = `<gpx xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="1" lon="2"/><wpt lat="3" lon="4"/></gpx>`;
    const parsed = parseRoute(waypoints, 'gpx');
    expect(parsed.points).toEqual([
      { lat: 1, lng: 2 },
      { lat: 3, lng: 4 },
    ]);
  });

  it('round-trips points and names through serialization', () => {
    const text = serializeRoute(SAMPLE, 'gpx');
    const parsed = parseRoute(text, 'gpx');
    expect(parsed.name).toBe(SAMPLE.name);
    expect(parsed.points).toEqual(SAMPLE.points);
    expect(text).toContain('version="1.1"');
    expect(text).toContain('creator="PAQESTRA"');
  });

  it('rejects non-GPX XML', () => {
    expectRouteFormatError(() => parseRoute('<kml><name>x</name></kml>', 'gpx'), 'invalid_gpx');
  });

  it('rejects malformed XML', () => {
    expectRouteFormatError(() => parseRoute('<gpx><trkpt', 'gpx'), 'invalid_gpx');
  });

  it('rejects out-of-range coordinates', () => {
    const bad = '<gpx><trkpt lat="120" lon="10"/><trkpt lat="1" lon="2"/></gpx>';
    expectRouteFormatError(() => parseRoute(bad, 'gpx'), 'invalid_point');
  });

  it('rejects a GPX file without points', () => {
    expectRouteFormatError(
      () => parseRoute('<gpx><trk><name>empty</name></trk></gpx>', 'gpx'),
      'no_points',
    );
  });
});

describe('TXT routes', () => {
  it('parses comments, blank lines and CRLF line endings', () => {
    const text =
      '# a comment\r\n\r\n39.9,116.4\r\n 39.9005 , 116.4005 \r\n# another\r\n39.901,116.401\r\n';
    const parsed = parseRoute(text, 'txt');
    expect(parsed.points).toEqual([
      { lat: 39.9, lng: 116.4 },
      { lat: 39.9005, lng: 116.4005 },
      { lat: 39.901, lng: 116.401 },
    ]);
  });

  it('parses metadata comments for name and speed', () => {
    const text = '# name: Morning jog\n# speedMps: 3.5\n1,2\n3,4\n';
    const parsed = parseRoute(text, 'txt');
    expect(parsed.name).toBe('Morning jog');
    expect(parsed.speedMps).toBe(3.5);
  });

  it('round-trips name, speed and points', () => {
    const text = serializeRoute(SAMPLE, 'txt');
    const parsed = parseRoute(text, 'txt');
    expect(parsed.name).toBe(SAMPLE.name);
    expect(parsed.speedMps).toBe(SAMPLE.speedMps);
    expect(parsed.points).toEqual(SAMPLE.points);
  });

  it('reports the 1-based line number of an invalid row', () => {
    const error = expectRouteFormatError(
      () => parseRoute('1,2\nnot-a-point\n3,4', 'txt'),
      'invalid_line',
    );
    expect(error.line).toBe(2);
    expect(error.message).toContain('Line 2');
  });

  it('rejects out-of-range coordinates', () => {
    const error = expectRouteFormatError(() => parseRoute('91,2\n3,4', 'txt'), 'invalid_line');
    expect(error.line).toBe(1);
  });
});

describe('parseRouteFile', () => {
  it('uses the extension to choose the parser', () => {
    expect(parseRouteFile(serializeRoute(SAMPLE, 'json'), 'route.json').points).toEqual(
      SAMPLE.points,
    );
    expect(parseRouteFile(serializeRoute(SAMPLE, 'gpx'), 'route.gpx').points).toEqual(
      SAMPLE.points,
    );
    expect(parseRouteFile(serializeRoute(SAMPLE, 'txt'), 'route.txt').points).toEqual(
      SAMPLE.points,
    );
  });

  it('sniffs the content when the extension is unknown', () => {
    expect(parseRouteFile(serializeRoute(SAMPLE, 'json'), 'route.dat').points).toHaveLength(3);
    expect(parseRouteFile(serializeRoute(SAMPLE, 'gpx'), 'route.dat').points).toHaveLength(3);
    expect(parseRouteFile('1,2\n3,4', 'route.dat').points).toHaveLength(2);
  });
});

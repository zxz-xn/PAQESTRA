/**
 * Route file parsing and serialization for JSON, GPX 1.1 and TXT.
 *
 * This is the single implementation of the route file formats described in
 * `docs/RPC.md` §6. Every point that is read from or written to a file is
 * WGS84; coordinate conversions never happen here.
 */

import type { LatLng, RoutePoints } from '@shared/types';
import { isValidLat, isValidLng, MAX_ROUTE_POINTS, roundCoordinate } from './validators';

export type RouteFileFormat = 'json' | 'gpx' | 'txt';

export interface RouteDocument {
  name: string;
  points: RoutePoints;
  speedMps?: number;
  createdAt?: string;
}

export type RouteFormatErrorCode =
  | 'empty'
  | 'invalid_json'
  | 'invalid_shape'
  | 'invalid_point'
  | 'too_many_points'
  | 'invalid_gpx'
  | 'no_points'
  | 'invalid_line';

export class RouteFormatError extends Error {
  readonly code: RouteFormatErrorCode;
  /** 1-based line number for line oriented formats. */
  readonly line?: number;

  constructor(code: RouteFormatErrorCode, message: string, line?: number) {
    super(message);
    this.name = 'RouteFormatError';
    this.code = code;
    if (line !== undefined) this.line = line;
  }
}

export const DEFAULT_ROUTE_NAME = 'Imported route';
const MAX_SPEED_MPS = 100;

const SUPPORTED_EXTENSIONS: Readonly<Record<string, RouteFileFormat>> = {
  json: 'json',
  gpx: 'gpx',
  txt: 'txt',
};

function pointFrom(lat: unknown, lng: unknown): LatLng | null {
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (!isValidLat(lat) || !isValidLng(lng)) return null;
  return { lat: roundCoordinate(lat), lng: roundCoordinate(lng) };
}

function checkPointCount(count: number): void {
  if (count === 0) {
    throw new RouteFormatError('no_points', 'The route does not contain any points.');
  }
  if (count > MAX_ROUTE_POINTS) {
    throw new RouteFormatError(
      'too_many_points',
      `The route has ${count} points; at most ${MAX_ROUTE_POINTS} are supported.`,
    );
  }
}

function normalizeSpeed(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  if (value <= 0 || value > MAX_SPEED_MPS) return undefined;
  return value;
}

/** Detects the format from a file name; `null` when the extension is unknown. */
export function detectRouteFormat(filename: string): RouteFileFormat | null {
  const match = /\.([a-z0-9]+)$/i.exec(filename.trim());
  if (!match) return null;
  return SUPPORTED_EXTENSIONS[match[1].toLowerCase()] ?? null;
}

function sniffFormat(text: string): RouteFileFormat {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  if (trimmed.startsWith('<')) return 'gpx';
  return 'txt';
}

export function parseRoute(text: string, format: RouteFileFormat): RouteDocument {
  if (!text || !text.trim()) {
    throw new RouteFormatError('empty', 'The file is empty.');
  }
  switch (format) {
    case 'json':
      return parseJsonRoute(text);
    case 'gpx':
      return parseGpxRoute(text);
    case 'txt':
      return parseTxtRoute(text);
  }
}

/**
 * Parses a route file, preferring the extension and falling back to content
 * sniffing when the extension is missing or unknown.
 */
export function parseRouteFile(text: string, filename?: string): RouteDocument {
  const fromExtension = filename ? detectRouteFormat(filename) : null;
  return parseRoute(text, fromExtension ?? sniffFormat(text));
}

function parseJsonRoute(text: string): RouteDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error';
    throw new RouteFormatError('invalid_json', `The file is not valid JSON: ${message}`);
  }

  let name: string = DEFAULT_ROUTE_NAME;
  let rawPoints: unknown;
  let speedMps: number | undefined;
  let createdAt: string | undefined;

  if (Array.isArray(parsed)) {
    rawPoints = parsed;
  } else if (typeof parsed === 'object' && parsed !== null) {
    const candidate = parsed as Record<string, unknown>;
    rawPoints = candidate.points;
    if (typeof candidate.name === 'string' && candidate.name.trim()) {
      name = candidate.name.trim();
    }
    speedMps = normalizeSpeed(candidate.speedMps);
    if (typeof candidate.createdAt === 'string' && candidate.createdAt.trim()) {
      createdAt = candidate.createdAt.trim();
    }
  }

  if (!Array.isArray(rawPoints)) {
    throw new RouteFormatError(
      'invalid_shape',
      'The JSON route must be an object with a "points" array or a bare array of points.',
    );
  }

  const points: RoutePoints = rawPoints.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new RouteFormatError(
        'invalid_point',
        `Point ${index + 1} is not an object with "lat" and "lng" numbers.`,
      );
    }
    const record = entry as Record<string, unknown>;
    const point = pointFrom(record.lat, record.lng ?? record.lon);
    if (!point) {
      throw new RouteFormatError(
        'invalid_point',
        `Point ${index + 1} is invalid: latitude must be -90..90 and longitude -180..180.`,
      );
    }
    return point;
  });

  checkPointCount(points.length);
  return {
    name,
    points,
    ...(speedMps !== undefined ? { speedMps } : {}),
    ...(createdAt ? { createdAt } : {}),
  };
}

function elementsByLocalName(doc: Document, localName: string): Element[] {
  const all = Array.from(doc.getElementsByTagName('*'));
  return all.filter((element) => element.localName === localName);
}

function firstTextContent(doc: Document, localName: string): string {
  const element = elementsByLocalName(doc, localName)[0];
  return element?.textContent?.trim() ?? '';
}

function parseGpxRoute(text: string): RouteDocument {
  if (typeof DOMParser === 'undefined') {
    throw new RouteFormatError('invalid_gpx', 'GPX parsing is not available in this environment.');
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new RouteFormatError('invalid_gpx', 'The file is not well-formed XML.');
  }
  const root = doc.documentElement;
  if (!root || root.localName.toLowerCase() !== 'gpx') {
    throw new RouteFormatError(
      'invalid_gpx',
      'The file is not a GPX document (missing <gpx> root).',
    );
  }

  let nodes = elementsByLocalName(doc, 'trkpt');
  if (nodes.length === 0) nodes = elementsByLocalName(doc, 'wpt');

  const points: RoutePoints = nodes.map((node, index) => {
    const lat = Number(node.getAttribute('lat'));
    const lng = Number(node.getAttribute('lon') ?? node.getAttribute('lng'));
    const point = pointFrom(lat, lng);
    if (!point) {
      throw new RouteFormatError(
        'invalid_point',
        `GPX point ${index + 1} is invalid: lat/lon attributes are missing or out of range.`,
      );
    }
    return point;
  });

  checkPointCount(points.length);
  const name = firstTextContent(doc, 'name') || DEFAULT_ROUTE_NAME;
  return { name, points };
}

function parseTxtRoute(text: string): RouteDocument {
  const lines = text.split(/\r\n|\n|\r/);
  const points: RoutePoints = [];
  let name: string = DEFAULT_ROUTE_NAME;
  let speedMps: number | undefined;
  let createdAt: string | undefined;

  lines.forEach((rawLine, lineIndex) => {
    const line = rawLine.trim();
    if (!line) return;
    if (line.startsWith('#')) {
      const meta = /^#\s*(name|speedMps|createdAt)\s*:\s*(.+)$/i.exec(line);
      if (meta) {
        const key = meta[1].toLowerCase();
        const value = meta[2].trim();
        if (key === 'name') name = value;
        if (key === 'speedmps') speedMps = normalizeSpeed(Number(value));
        if (key === 'createdat') createdAt = value;
      }
      return;
    }
    const parts = line.split(/[\s,;]+/).filter(Boolean);
    if (parts.length !== 2) {
      throw new RouteFormatError(
        'invalid_line',
        `Line ${lineIndex + 1}: expected "lat,lng" but got "${line}".`,
        lineIndex + 1,
      );
    }
    const point = pointFrom(Number(parts[0]), Number(parts[1]));
    if (!point) {
      throw new RouteFormatError(
        'invalid_line',
        `Line ${lineIndex + 1}: latitude must be -90..90 and longitude -180..180.`,
        lineIndex + 1,
      );
    }
    points.push(point);
  });

  checkPointCount(points.length);
  return {
    name,
    points,
    ...(speedMps !== undefined ? { speedMps } : {}),
    ...(createdAt ? { createdAt } : {}),
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatPointCoordinate(value: number): string {
  return roundCoordinate(value).toFixed(6);
}

/** Serializes a route document into the requested file format. */
export function serializeRoute(doc: RouteDocument, format: RouteFileFormat): string {
  checkPointCount(doc.points.length);
  const name = doc.name.trim() || DEFAULT_ROUTE_NAME;
  switch (format) {
    case 'json': {
      const payload: Record<string, unknown> = {
        name,
        points: doc.points.map((point) => ({
          lat: roundCoordinate(point.lat),
          lng: roundCoordinate(point.lng),
        })),
      };
      if (doc.speedMps !== undefined) payload.speedMps = doc.speedMps;
      if (doc.createdAt) payload.createdAt = doc.createdAt;
      return `${JSON.stringify(payload, null, 2)}\n`;
    }
    case 'gpx': {
      const trkpts = doc.points
        .map(
          (point) =>
            `      <trkpt lat="${formatPointCoordinate(point.lat)}" lon="${formatPointCoordinate(point.lng)}"></trkpt>`,
        )
        .join('\n');
      const createdAtDate = doc.createdAt ? new Date(doc.createdAt) : null;
      const metadataTime =
        createdAtDate && !Number.isNaN(createdAtDate.getTime())
          ? `\n    <time>${escapeXml(createdAtDate.toISOString())}</time>`
          : '';
      return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<gpx version="1.1" creator="Pacesync" xmlns="http://www.topografix.com/GPX/1/1"',
        '     xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
        '     xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">',
        '  <metadata>',
        `    <name>${escapeXml(name)}</name>${metadataTime}`,
        '  </metadata>',
        '  <trk>',
        `    <name>${escapeXml(name)}</name>`,
        '    <trkseg>',
        trkpts,
        '    </trkseg>',
        '  </trk>',
        '</gpx>',
        '',
      ].join('\n');
    }
    case 'txt': {
      const header = ['# Pacesync route', `# name: ${name}`];
      if (doc.speedMps !== undefined) header.push(`# speedMps: ${doc.speedMps}`);
      if (doc.createdAt) header.push(`# createdAt: ${doc.createdAt}`);
      const body = doc.points
        .map((point) => `${formatPointCoordinate(point.lat)},${formatPointCoordinate(point.lng)}`)
        .join('\n');
      return `${header.join('\n')}\n${body}\n`;
    }
  }
}

import { z } from 'zod';
import { APP_ERROR_CODES } from '@shared/errors';

const latSchema = z.number().finite().min(-90).max(90);
const lngSchema = z.number().finite().min(-180).max(180);
const pointSchema = z.object({ lat: latSchema, lng: lngSchema }).strict();
const udidSchema = z.string().min(8).max(128);

const levelSchema = z
  .enum(['trace', 'debug', 'info', 'warning', 'error'])
  .transform((value) => (value === 'warning' ? ('warn' as const) : value));

const settingsPatchSchema = z
  .object({
    defaultSpeedMps: z.number().min(0.5).max(30).optional(),
    tickIntervalMs: z.number().int().min(200).max(60000).optional(),
    units: z.enum(['metric', 'imperial']).optional(),
    mapProvider: z.enum(['osm', 'amap', 'tencent', 'custom']).optional(),
    mapCustomTileUrl: z.string().max(2048).optional(),
    mapApiKey: z.string().max(512).optional(),
    updateCheckEnabled: z.boolean().optional(),
  })
  .strict();

const favoritesSaveSchema = z.discriminatedUnion('kind', [
  z
    .object({
      id: z.number().int().positive().optional(),
      kind: z.literal('location'),
      name: z.string().min(1).max(120),
      lat: latSchema,
      lng: lngSchema,
    })
    .strict(),
  z
    .object({
      id: z.number().int().positive().optional(),
      kind: z.literal('route'),
      name: z.string().min(1).max(120),
      points: z.array(pointSchema).min(2).max(10000),
      speedMps: z.number().min(0.5).max(30).optional(),
    })
    .strict(),
]);

const allowedExternalOrigins = new Set([
  'https://github.com',
  'https://docs.github.com',
  'https://www.gnu.org',
  'https://ant.design',
  'https://leafletjs.com',
  'https://github.com/paqestra/paqestra',
]);

/** Returns a printable origin for a safe external URL, or throws. */
export function assertSafeExternalUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Invalid URL');
  }
  if (url.protocol !== 'https:') throw new Error('Only https URLs can be opened');
  if (!allowedExternalOrigins.has(url.origin) && !url.hostname.endsWith('github.com')) {
    throw new Error(`Refusing to open unexpected external URL: ${url.origin}`);
  }
  return url;
}

/**
 * Zod schemas for every renderer→main IPC argument. The main process validates
 * before forwarding anything to the sidecar, which validates again.
 */
export const IPC_SCHEMAS = {
  appOpenExternal: z.object({ url: z.string().max(2048) }).strict(),
  appOpenPath: z.object({ path: z.string().min(1).max(4096) }).strict(),
  windowCommand: z.object({ command: z.enum(['minimize', 'maximize-toggle', 'close']) }).strict(),
  prefsUpdate: z
    .object({
      language: z.enum(['en', 'zh-CN']).optional(),
      theme: z.enum(['light', 'dark', 'system']).optional(),
      disclaimerAccepted: z.boolean().optional(),
      disclaimerVersion: z.number().int().min(0).optional(),
      minimizeToTray: z.boolean().optional(),
      closeToTray: z.boolean().optional(),
      launchAtLogin: z.boolean().optional(),
    })
    .strict(),
  rpcCall: z
    .object({
      method: z.string().min(1).max(64),
      params: z.unknown().optional(),
    })
    .strict(),
  logsTail: z
    .object({
      level: z.enum(['trace', 'debug', 'info', 'warn', 'error']).optional(),
      limit: z.number().int().min(1).max(5000).optional(),
    })
    .strict()
    .optional(),
  dialogOpenFile: z
    .object({
      title: z.string().min(1).max(200),
      filters: z
        .array(
          z.object({
            name: z.string().min(1).max(80),
            extensions: z.array(z.string().min(1).max(20)).min(1),
          }),
        )
        .max(10),
    })
    .strict(),
  dialogSaveFile: z
    .object({
      title: z.string().min(1).max(200),
      defaultPath: z.string().max(4096).optional(),
      filters: z
        .array(
          z.object({
            name: z.string().min(1).max(80),
            extensions: z.array(z.string().min(1).max(20)).min(1),
          }),
        )
        .max(10),
    })
    .strict(),
  dialogSelectDirectory: z.object({ title: z.string().min(1).max(200) }).strict(),
  filesReadText: z
    .object({
      path: z.string().min(1).max(4096),
      maxBytes: z
        .number()
        .int()
        .min(1)
        .max(10 * 1024 * 1024)
        .optional(),
    })
    .strict(),
  filesWriteText: z
    .object({ path: z.string().min(1).max(4096), content: z.string().max(10 * 1024 * 1024) })
    .strict(),
  updateCheck: z.object({ force: z.boolean().optional() }).strict().optional(),
  diagnosticsCopy: z
    .object({
      text: z
        .string()
        .min(1)
        .max(2 * 1024 * 1024),
    })
    .strict(),
  diagnosticsSave: z
    .object({
      text: z
        .string()
        .min(1)
        .max(2 * 1024 * 1024),
    })
    .strict(),
} as const;

/** Per-method RPC param schemas. Unknown methods are rejected. */
export const RPC_PARAM_SCHEMAS: Record<string, z.ZodTypeAny> = {
  'app.version': z.undefined().optional(),
  'app.ping': z.undefined().optional(),
  'device.list': z.undefined().optional(),
  'device.info': z.object({ udid: udidSchema }).strict(),
  'device.connect': z.object({ udid: udidSchema }).strict(),
  'device.disconnect': z.object({ udid: udidSchema }).strict(),
  'location.set': z
    .object({ lat: latSchema, lng: lngSchema, udid: udidSchema.optional() })
    .strict(),
  'location.clear': z.object({ udid: udidSchema.optional() }).strict().optional(),
  'sim.start': z
    .object({
      points: z.array(pointSchema).min(2).max(10000),
      speedMps: z.number().min(0.5).max(30),
      loop: z.boolean(),
      tickIntervalMs: z.number().int().min(200).max(60000).optional(),
      udid: udidSchema.optional(),
    })
    .strict(),
  'sim.pause': z.undefined().optional(),
  'sim.resume': z.undefined().optional(),
  'sim.stop': z.object({ clear: z.boolean().optional() }).strict().optional(),
  'sim.status': z.undefined().optional(),
  'route.validate': z.object({ points: z.array(pointSchema).min(2).max(10000) }).strict(),
  'diagnostics.report': z.object({ udid: udidSchema.optional() }).strict().optional(),
  'settings.get': z.undefined().optional(),
  'settings.set': z.object({ patch: settingsPatchSchema }).strict(),
  'favorites.list': z.undefined().optional(),
  'favorites.save': favoritesSaveSchema,
  'favorites.delete': z.object({ id: z.number().int().positive() }).strict(),
  'log.tail': z
    .object({ level: levelSchema.optional(), limit: z.number().int().min(1).max(5000).optional() })
    .strict()
    .optional(),
};

export function isKnownRpcMethod(method: string): method is keyof typeof RPC_PARAM_SCHEMAS {
  return Object.prototype.hasOwnProperty.call(RPC_PARAM_SCHEMAS, method);
}

export function isKnownErrorCode(code: string): boolean {
  return (APP_ERROR_CODES as readonly string[]).includes(code);
}

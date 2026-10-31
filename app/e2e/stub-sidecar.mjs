/**
 * Test harness sidecar: implements the PAQESTRA JSON-RPC contract with
 * synthetic devices and simulated movement. It is used only by Playwright
 * end-to-end tests (`PAQESTRA_SIDECAR_PATH` points here); it is never shipped
 * in the installer and the production code path always launches the Python
 * sidecar.
 */
import process from 'node:process';

const dataDirArgIndex = process.argv.indexOf('--data-dir');
const dataDir = dataDirArgIndex >= 0 ? process.argv[dataDirArgIndex + 1] : process.cwd();

const startedAt = Date.now();
let nextSession = 0;

const devices = [
  {
    udid: '00008110-001A2C3E0E91801E',
    name: 'Studio iPhone 15 Pro',
    model: { identifier: 'iPhone16,1', name: 'iPhone 15 Pro', productType: 'iPhone16,1' },
    iosVersion: '17.5.1',
    connection: 'usb',
  },
  {
    udid: '00008030-000C1D2E0F3A4B5C',
    name: 'Lab iPhone 12',
    model: { identifier: 'iPhone13,2', name: 'iPhone 12', productType: 'iPhone13,2' },
    iosVersion: '16.7.8',
    connection: 'usb',
  },
];

const settings = {
  defaultSpeedMps: 5,
  tickIntervalMs: 1000,
  units: 'metric',
  mapProvider: 'amap',
  mapCustomTileUrl: '',
  mapApiKey: '',
  updateCheckEnabled: false,
  dataDir,
};

const favorites = [];
let favoriteId = 1;

let lastLocation = null;
let simulation = null;

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function notify(method, params) {
  send({ jsonrpc: '2.0', method, params });
}

function statusFor(udid) {
  const device = devices.find((item) => item.udid === udid) ?? devices[0];
  const legacy = device.iosVersion.startsWith('16');
  return {
    udid: device.udid,
    connected: true,
    trusted: true,
    developerMode: !legacy,
    ddiMounted: true,
    tunnel: legacy ? 'idle' : 'up',
    locationChannel: legacy ? 'legacy' : 'dvt',
    message: legacy
      ? 'iOS 16 device ready through the legacy simulation service.'
      : 'iOS 17+ device ready through the DVT location service.',
  };
}

function deviceInfo(device) {
  return {
    udid: device.udid,
    name: device.name,
    model: device.model,
    iosVersion: device.iosVersion,
    connection: device.connection,
  };
}

function haversine(a, b) {
  const R = 6371008.8;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function routeDistance(points) {
  let total = 0;
  for (let index = 1; index < points.length; index += 1)
    total += haversine(points[index - 1], points[index]);
  return total;
}

function interpolate(points, distanceMeters) {
  let remaining = distanceMeters;
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    const segment = haversine(from, to);
    if (remaining <= segment || index === points.length - 1) {
      const ratio = segment === 0 ? 0 : Math.min(1, remaining / segment);
      return {
        index,
        lat: Number((from.lat + (to.lat - from.lat) * ratio).toFixed(6)),
        lng: Number((from.lng + (to.lng - from.lng) * ratio).toFixed(6)),
      };
    }
    remaining -= segment;
  }
  const last = points[points.length - 1];
  return { index: points.length - 1, lat: last.lat, lng: last.lng };
}

function stopSimulation(clear) {
  if (!simulation) return;
  clearInterval(simulation.timer);
  const session = simulation;
  simulation = null;
  session.state = 'idle';
  if (clear) {
    lastLocation = null;
    notify('sim.state', {
      status: { state: 'idle', sessionId: null, deviceUdid: session.udid, progress: null },
    });
    notify('log', {
      entry: {
        time: new Date().toISOString(),
        level: 'info',
        scope: 'sim',
        source: 'sidecar',
        message: 'Simulation stopped; real location restored.',
      },
    });
  }
}

function progressFor(session, elapsedMs) {
  const total = session.totalDistance;
  const covered = Math.min(total, (elapsedMs / 1000) * session.speedMps);
  const position = interpolate(session.points, covered);
  return {
    sessionId: session.id,
    index: position.index,
    lat: position.lat,
    lng: position.lng,
    distance: Number(covered.toFixed(2)),
    totalDistance: Number(total.toFixed(2)),
    remaining: Number(Math.max(0, total - covered).toFixed(2)),
    elapsedMs,
    etaMs: Math.max(0, Math.round(((total - covered) / session.speedMps) * 1000)),
    speedMps: session.speedMps,
    progress: total === 0 ? 1 : Number((covered / total).toFixed(4)),
    loopsCompleted: session.loopsCompleted,
  };
}

function startSimulation(params) {
  const points = params.points;
  const totalDistance = routeDistance(points);
  const session = {
    id: `sim-${++nextSession}`,
    points,
    speedMps: params.speedMps,
    loop: Boolean(params.loop),
    tickIntervalMs: Math.max(200, params.tickIntervalMs ?? 1000),
    udid: params.udid ?? devices[0].udid,
    totalDistance,
    loopsCompleted: 0,
    startedAt: Date.now(),
    pausedAt: null,
    accumulatedPause: 0,
    state: 'running',
    timer: null,
  };
  const tick = () => {
    if (!simulation || simulation.id !== session.id) return;
    if (session.state !== 'running') return;
    const elapsed = Date.now() - session.startedAt - session.accumulatedPause;
    const progress = progressFor(session, elapsed);
    lastLocation = { lat: progress.lat, lng: progress.lng };
    notify('sim.progress', { progress });
    if (progress.distance >= totalDistance) {
      if (session.loop) {
        session.loopsCompleted += 1;
        session.startedAt = Date.now();
        session.accumulatedPause = 0;
      } else {
        stopSimulation(false);
        notify('sim.state', {
          status: { state: 'idle', sessionId: null, deviceUdid: session.udid, progress: null },
        });
      }
    }
  };
  session.timer = setInterval(tick, session.tickIntervalMs);
  simulation = session;
  notify('sim.state', {
    status: {
      state: 'running',
      sessionId: session.id,
      deviceUdid: session.udid,
      progress: progressFor(session, 0),
    },
  });
  return { sessionId: session.id, state: 'running', totalDistance };
}

const diagnostics = [
  [
    'sidecar',
    'ok',
    'Background service',
    'Python sidecar is running.',
    'No action required.',
    { version: '1.0.0-e2e', python: 'harness' },
  ],
  [
    'service',
    'ok',
    'Apple Mobile Device Service',
    'Service is running.',
    'No action required.',
    { service: 'Apple Mobile Device Service' },
  ],
  ['usb', 'ok', 'USB device', '2 devices visible.', 'No action required.', { devices: '2' }],
  ['trust', 'ok', 'Trust', 'Device is paired.', 'No action required.', {}],
  [
    'developer_mode',
    'ok',
    'Developer mode',
    'Developer mode is enabled.',
    'No action required.',
    {},
  ],
  ['ddi', 'ok', 'Developer Disk Image', 'Disk image is mounted.', 'No action required.', {}],
  ['tunnel', 'ok', 'RSD tunnel', 'Tunnel is up.', 'No action required.', {}],
  [
    'location_service',
    'ok',
    'Location service',
    'Location simulation service is reachable.',
    'No action required.',
    {},
  ],
  [
    'data_dir',
    'ok',
    'Data directory',
    `Writable: ${dataDir}`,
    'No action required.',
    { path: dataDir },
  ],
].map(([id, status, title, detail, advice, facts]) => ({
  id,
  status,
  title,
  detail,
  advice,
  facts,
}));

function diagnosticReport() {
  const summary = { ok: 0, warn: 0, error: 0, skipped: 0 };
  for (const item of diagnostics) summary[item.status] += 1;
  const text = [
    'PAQESTRA diagnostic report',
    `generated: ${new Date().toISOString()}`,
    '',
    ...diagnostics.map((item) => `[${item.status.toUpperCase()}] ${item.title}: ${item.detail}`),
    '',
    'Device identifiers are redacted.',
  ].join('\n');
  return {
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    appVersion: '1.0.0',
    sidecarVersion: '1.0.0-e2e',
    items: diagnostics,
    summary,
    text,
  };
}

function ok(result) {
  return { result };
}

function failure(code, message, hint) {
  const error = new Error(message);
  error.rpcError = { code: -32000, message, data: { code, message, hint, retriable: true } };
  return error;
}

const handlers = {
  'app.version': () =>
    ok({
      version: '1.0.0-e2e',
      protocolVersion: 1,
      sidecarVersion: '1.0.0-e2e',
      pythonVersion: 'harness',
      platform: process.platform,
      dataDir,
    }),
  'app.ping': () => ok({ pong: true, uptimeMs: Date.now() - startedAt }),
  'device.list': () =>
    ok({
      devices: devices.map(deviceInfo),
      service: { available: true, detail: 'Apple Mobile Device Service is running.' },
    }),
  'device.info': (params) => ok(statusFor(params.udid)),
  'device.connect': (params) => {
    const status = statusFor(params.udid);
    notify('device.status', { status });
    return ok(status);
  },
  'device.disconnect': () => ok({ ok: true }),
  'location.set': (params) => {
    lastLocation = { lat: params.lat, lng: params.lng };
    notify('log', {
      entry: {
        time: new Date().toISOString(),
        level: 'info',
        scope: 'location',
        source: 'sidecar',
        message: `Simulated location set to ${params.lat.toFixed(6)}, ${params.lng.toFixed(6)}`,
      },
    });
    return ok({ ok: true, lat: params.lat, lng: params.lng });
  },
  'location.clear': () => {
    const cleared = lastLocation !== null;
    lastLocation = null;
    return ok({ ok: true, cleared });
  },
  'sim.start': (params) => {
    if (simulation)
      throw failure('E_SIM_ALREADY_RUNNING', 'A simulation is already running.', 'Stop it first.');
    return ok(startSimulation(params));
  },
  'sim.pause': () => {
    if (!simulation)
      throw failure('E_SIM_NOT_RUNNING', 'No simulation is running.', 'Start a simulation first.');
    if (simulation.state === 'running') {
      simulation.state = 'paused';
      simulation.pausedAt = Date.now();
      notify('sim.state', {
        status: {
          state: 'paused',
          sessionId: simulation.id,
          deviceUdid: simulation.udid,
          progress: progressFor(
            simulation,
            Date.now() - simulation.startedAt - simulation.accumulatedPause,
          ),
        },
      });
    }
    return ok({
      state: simulation.state,
      sessionId: simulation.id,
      deviceUdid: simulation.udid,
      progress: progressFor(
        simulation,
        Date.now() - simulation.startedAt - simulation.accumulatedPause,
      ),
    });
  },
  'sim.resume': () => {
    if (!simulation)
      throw failure('E_SIM_NOT_RUNNING', 'No simulation is running.', 'Start a simulation first.');
    if (simulation.state === 'paused') {
      simulation.accumulatedPause += Date.now() - (simulation.pausedAt ?? Date.now());
      simulation.pausedAt = null;
      simulation.state = 'running';
      notify('sim.state', {
        status: {
          state: 'running',
          sessionId: simulation.id,
          deviceUdid: simulation.udid,
          progress: progressFor(
            simulation,
            Date.now() - simulation.startedAt - simulation.accumulatedPause,
          ),
        },
      });
    }
    return ok({
      state: simulation.state,
      sessionId: simulation.id,
      deviceUdid: simulation.udid,
      progress: null,
    });
  },
  'sim.stop': (params) => {
    stopSimulation(params?.clear !== false);
    return ok({ state: 'idle', sessionId: null, deviceUdid: devices[0].udid, progress: null });
  },
  'sim.status': () => {
    if (!simulation)
      return ok({ state: 'idle', sessionId: null, deviceUdid: null, progress: null });
    return ok({
      state: simulation.state,
      sessionId: simulation.id,
      deviceUdid: simulation.udid,
      progress: progressFor(
        simulation,
        Date.now() - simulation.startedAt - simulation.accumulatedPause,
      ),
    });
  },
  'route.validate': (params) => {
    const distance = routeDistance(params.points);
    return ok({
      ok: params.points.length >= 2 && distance > 0.5,
      distanceMeters: Number(distance.toFixed(2)),
      segmentCount: params.points.length - 1,
      durationSeconds: Number((distance / settings.defaultSpeedMps).toFixed(1)),
      errors: distance <= 0.5 ? ['Route is too short.'] : [],
      warnings: [],
      bbox: params.points.reduce(
        (acc, point) => ({
          minLat: Math.min(acc.minLat, point.lat),
          maxLat: Math.max(acc.maxLat, point.lat),
          minLng: Math.min(acc.minLng, point.lng),
          maxLng: Math.max(acc.maxLng, point.lng),
        }),
        { minLat: 90, maxLat: -90, minLng: 180, maxLng: -180 },
      ),
    });
  },
  'diagnostics.report': () => ok(diagnosticReport()),
  'settings.get': () => ok({ ...settings }),
  'settings.set': (params) => {
    Object.assign(settings, params.patch);
    return ok({ ...settings });
  },
  'favorites.list': () => ok({ items: favorites.map((item) => ({ ...item })) }),
  'favorites.save': (params) => {
    const record = {
      id: params.id ?? favoriteId++,
      kind: params.kind,
      name: params.name,
      createdAt: new Date().toISOString(),
      ...(params.kind === 'location'
        ? { lat: params.lat, lng: params.lng }
        : { points: params.points, speedMps: params.speedMps ?? settings.defaultSpeedMps }),
    };
    const index = favorites.findIndex((item) => item.id === record.id);
    if (index >= 0) favorites[index] = record;
    else favorites.push(record);
    return ok({ ...record });
  },
  'favorites.delete': (params) => {
    const index = favorites.findIndex((item) => item.id === params.id);
    if (index >= 0) favorites.splice(index, 1);
    return ok({ ok: true });
  },
  'log.tail': (params) => {
    const limit = params?.limit ?? 200;
    const entries = [
      {
        time: new Date().toISOString(),
        level: 'info',
        scope: 'device',
        source: 'sidecar',
        message: 'Device discovery poll completed (2 devices).',
      },
      {
        time: new Date().toISOString(),
        level: 'info',
        scope: 'sidecar',
        source: 'sidecar',
        message: 'Sidecar ready (harness).',
      },
    ];
    return ok({ entries: entries.slice(-limit) });
  },
};

function handleRequest(request) {
  const handler = handlers[request.method];
  if (!handler) {
    send({
      jsonrpc: '2.0',
      id: request.id,
      error: { code: -32601, message: `Method not found: ${request.method}` },
    });
    return;
  }
  Promise.resolve()
    .then(() => handler(request.params ?? {}))
    .then((response) => {
      send({ jsonrpc: '2.0', id: request.id, result: response.result });
    })
    .catch((error) => {
      const rpcError = error.rpcError ?? {
        code: -32603,
        message: error.message ?? 'Internal error',
        data: {
          code: 'E_INTERNAL',
          message: error.message ?? 'Internal error',
          hint: 'Harness failure.',
          retriable: false,
        },
      };
      send({ jsonrpc: '2.0', id: request.id, error: rpcError });
    });
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf('\n');
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (line) {
      try {
        handleRequest(JSON.parse(line));
      } catch {
        send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      }
    }
    newline = buffer.indexOf('\n');
  }
});

process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));

notify('sidecar.ready', {
  version: '1.0.0-e2e',
  protocolVersion: 1,
  pythonVersion: 'harness',
  dataDir,
});

for (const device of devices) {
  notify('device.added', { device: deviceInfo(device) });
}

setInterval(() => {
  if (process.stdin.destroyed) process.exit(0);
}, 5000).unref();

/**
 * Single subscription point for everything the main process pushes at the
 * renderer. `App` calls this exactly once; StrictMode remounts re-subscribe
 * through the normal cleanup path so there is never more than one listener.
 */

import i18n, { changeLanguage, resolveLanguage } from '@/i18n';
import { getPaqestraApi, hasPaqestraApi } from '@/lib/api';
import { navigateTo } from '@/lib/navigation';
import { notifyActionableWarning, notifyError, notifyInfo } from '@/lib/notify';

import { useDeviceStore } from './deviceStore';
import { useLogStore } from './logStore';
import { useSimStore } from './simStore';
import { useUiStore } from './uiStore';

let disconnectHandling = false;

function normalizeNavigationPath(path: string): string {
  if (!path) return '/devices';
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return normalized;
}

async function handleDeviceLoss(udid: string, deviceName: string | undefined): Promise<void> {
  const sim = useSimStore.getState();
  if (sim.status.state === 'idle' || disconnectHandling) return;
  disconnectHandling = true;
  try {
    await useSimStore.getState().stopBecauseDeviceGone();
    const active = useDeviceStore.getState().activeUdid;
    if (active === udid) useDeviceStore.getState().setActive(null);
    notifyActionableWarning({
      key: `device-lost-${udid}`,
      title: i18n.t('sim.deviceGone'),
      description: deviceName
        ? i18n.t('devices.simStopped', { name: deviceName })
        : i18n.t('errors.noActiveDevice'),
      showDiagnostics: true,
    });
  } finally {
    disconnectHandling = false;
  }
}

function showDirtyStateWarning(detail: string): void {
  notifyActionableWarning({
    key: 'state-dirty',
    title: i18n.t('events.dirtyTitle'),
    description: detail || i18n.t('events.dirtyDescription'),
    actionLabel: i18n.t('events.dirtyAction'),
    onAction: () => {
      void (async () => {
        try {
          await getPaqestraApi().rpc('location.clear', undefined);
          notifyInfo(`${i18n.t('events.dirtyRestored')} ${i18n.t('map.clearSuccess')}`);
        } catch (error) {
          notifyError(error, { key: 'state-dirty-failed', title: i18n.t('events.dirtyFailed') });
        }
      })();
    },
  });
}

function deviceNameFor(udid: string): string | undefined {
  return useDeviceStore.getState().devices.find((device) => device.udid === udid)?.name;
}

const SIMULATION_LOSS_CODES = new Set<string>([
  'E_DEVICE_DISCONNECTED',
  'E_DEVICE_NOT_FOUND',
  'E_LOCATION_SERVICE_UNAVAILABLE',
  'E_SERVICE_UNAVAILABLE',
]);

async function handleSimulationLoss(): Promise<void> {
  const sim = useSimStore.getState();
  if (sim.status.state === 'idle' || disconnectHandling) return;
  disconnectHandling = true;
  try {
    await useSimStore.getState().stopBecauseDeviceGone();
    notifyActionableWarning({
      key: 'simulation-loss',
      title: i18n.t('sim.deviceGone'),
      description: i18n.t('sim.stoppedNotCleared'),
      showDiagnostics: true,
    });
  } finally {
    disconnectHandling = false;
  }
}

export function startAppBridge(): () => void {
  if (!hasPaqestraApi()) return () => {};
  const api = getPaqestraApi();
  const unsubscribers: Array<() => void> = [];

  unsubscribers.push(
    api.onEvent((event) => {
      switch (event.type) {
        case 'device.added':
          useDeviceStore.getState().addDevice(event.device);
          break;
        case 'device.removed': {
          const name = deviceNameFor(event.udid);
          useDeviceStore.getState().removeDevice(event.udid);
          void handleDeviceLoss(event.udid, name);
          break;
        }
        case 'device.status': {
          useDeviceStore.getState().applyStatus(event.status);
          if (event.status.connected === false) {
            void handleDeviceLoss(event.status.udid, deviceNameFor(event.status.udid));
          }
          break;
        }
        case 'sim.progress':
          useSimStore.getState().applyProgress(event.progress);
          break;
        case 'sim.state':
          useSimStore.getState().applyState(event.status);
          break;
        case 'tunnel.status':
          useDeviceStore.getState().applyTunnel(event.udid, event.status);
          break;
        case 'error':
          notifyError(event.error, {
            key: `sidecar-error-${event.error.code}`,
            context: event.context,
            showDiagnostics: true,
          });
          if (SIMULATION_LOSS_CODES.has(event.error.code)) {
            void handleSimulationLoss();
          }
          break;
        case 'log':
          useLogStore.getState().append(event.entry);
          break;
        case 'state.dirty':
          if (event.active) showDirtyStateWarning(event.detail);
          break;
        case 'sidecar.ready':
          useUiStore.getState().setSidecarVersion(event.version);
          break;
        default:
          break;
      }
    }),
  );

  unsubscribers.push(
    api.logs.onEntry((entry) => {
      useLogStore.getState().append(entry);
    }),
  );

  unsubscribers.push(
    api.prefs.onChanged((prefs) => {
      useUiStore.getState().setPrefs(prefs);
      void changeLanguage(resolveLanguage(prefs.language));
    }),
  );

  unsubscribers.push(
    api.window.onMaximizedChange((maximized) => {
      useUiStore.getState().setMaximized(maximized);
    }),
  );

  unsubscribers.push(
    api.shell.onNavigate((path) => {
      navigateTo(normalizeNavigationPath(path));
    }),
  );

  return () => {
    for (const unsubscribe of unsubscribers) unsubscribe();
  };
}

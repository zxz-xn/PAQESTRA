import { GlobalOutlined } from '@ant-design/icons';
import { Alert, Button, Select, Space, Tag, Typography } from 'antd';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { RoutePoints, UnitSystem } from '@shared/types';

import { EmptyState } from '@/components/EmptyState';
import { MapView } from '@/components/MapView';
import { PageHeader } from '@/components/PageHeader';
import { SectionCard } from '@/components/SectionCard';
import { SimHud } from '@/components/SimHud';
import { formatDistance } from '@/lib/format';
import { pathLength } from '@/lib/geo';
import { notifyError, notifySuccess, notifyWarning } from '@/lib/notify';
import { navigateTo } from '@/lib/navigation';
import { validateRoutePoints } from '@/lib/validators';
import { selectActiveDevice, useDeviceStore } from '@/stores/deviceStore';
import { useRouteStore } from '@/stores/routeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useSimStore } from '@/stores/simStore';

type RouteSource = 'editor' | 'favorite';

export function SimulatorPage(): JSX.Element {
  const { t } = useTranslation();
  const settings = useSettingsStore((state) => state.settings);
  const editorPoints = useRouteStore((state) => state.points);
  const favorites = useRouteStore((state) => state.favorites);
  const loadFavorites = useRouteStore((state) => state.loadFavorites);
  const activeDevice = useDeviceStore(selectActiveDevice);
  const devices = useDeviceStore((state) => state.devices);
  const setActiveDevice = useDeviceStore((state) => state.setActive);
  const simStatus = useSimStore((state) => state.status);
  const progress = useSimStore((state) => state.progress);
  const sessionRoute = useSimStore((state) => state.routePoints);
  const starting = useSimStore((state) => state.starting);
  const pausing = useSimStore((state) => state.pausing);
  const resuming = useSimStore((state) => state.resuming);
  const stopping = useSimStore((state) => state.stopping);
  const lastStopCleared = useSimStore((state) => state.lastStopCleared);
  const startSimulation = useSimStore((state) => state.start);
  const pauseSimulation = useSimStore((state) => state.pause);
  const resumeSimulation = useSimStore((state) => state.resume);
  const stopSimulation = useSimStore((state) => state.stop);

  const [source, setSource] = useState<RouteSource>('editor');
  const [favoriteId, setFavoriteId] = useState<number | null>(null);
  const [speedMps, setSpeedMps] = useState(5);
  const [tickIntervalMs, setTickIntervalMs] = useState(1000);
  const [loop, setLoop] = useState(false);
  const [fitToken, setFitToken] = useState(1);
  const defaultsApplied = useRef(false);

  const units: UnitSystem = settings?.units ?? 'metric';
  const active = simStatus.state !== 'idle';

  useEffect(() => {
    void loadFavorites().catch(() => undefined);
  }, [loadFavorites]);

  useEffect(() => {
    if (!settings || defaultsApplied.current) return;
    defaultsApplied.current = true;
    setSpeedMps(settings.defaultSpeedMps);
    setTickIntervalMs(settings.tickIntervalMs);
  }, [settings]);

  const favorite = favorites.find((item) => item.id === favoriteId) ?? null;
  const favoritePoints: RoutePoints = favorite?.points ?? [];
  const selectedPoints = source === 'favorite' ? favoritePoints : editorPoints;
  const routePoints = active && sessionRoute ? sessionRoute : selectedPoints;
  const distance = pathLength(selectedPoints);
  const localValidation = validateRoutePoints(selectedPoints);
  const deviceAvailable = Boolean(activeDevice) || devices.length === 1;
  const canStart = !active && deviceAvailable && localValidation.ok;
  const startHint = !deviceAvailable
    ? t('sim.noActiveDeviceHint')
    : !localValidation.ok
      ? t('sim.routeInvalidHint')
      : undefined;

  const livePosition = progress ? { lat: progress.lat, lng: progress.lng } : null;

  const handleStart = async (): Promise<void> => {
    let device = activeDevice;
    if (!device) {
      const available = useDeviceStore.getState().devices;
      if (available.length === 1) {
        setActiveDevice(available[0].udid);
        device = available[0];
      }
    }
    if (!device) {
      notifyWarning(t('sim.noActiveDeviceHint'));
      return;
    }
    if (!localValidation.ok) {
      notifyWarning(t('sim.routeInvalidHint'));
      return;
    }
    try {
      await startSimulation({
        points: selectedPoints,
        speedMps,
        tickIntervalMs,
        loop,
        udid: device.udid,
      });
      setFitToken((token) => token + 1);
      notifySuccess(t('sim.started'));
    } catch (error) {
      notifyError(error, { title: t('sim.startFailed'), showDiagnostics: true });
    }
  };

  const handlePause = async (): Promise<void> => {
    try {
      await pauseSimulation();
      notifySuccess(t('sim.paused'));
    } catch (error) {
      notifyError(error, { title: t('sim.pauseFailed'), showDiagnostics: true });
    }
  };

  const handleResume = async (): Promise<void> => {
    try {
      await resumeSimulation();
      notifySuccess(t('sim.resumed'));
    } catch (error) {
      notifyError(error, { title: t('sim.resumeFailed'), showDiagnostics: true });
    }
  };

  const handleStop = async (): Promise<void> => {
    try {
      await stopSimulation();
      notifySuccess(t('sim.stopped'));
    } catch (error) {
      notifyError(error, { title: t('sim.stopFailed'), showDiagnostics: true });
    }
  };

  const sourceOptions = useMemo(
    () => [
      { value: 'editor' as const, label: t('sim.editorRoute') },
      { value: 'favorite' as const, label: t('sim.favoriteRoute') },
    ],
    [t],
  );

  return (
    <div className="ps-page ps-page--fill">
      <PageHeader
        title={t('sim.title')}
        subtitle={t('sim.subtitle')}
        extra={
          <Space size={8}>
            <Tag
              color={
                simStatus.state === 'running'
                  ? 'processing'
                  : simStatus.state === 'paused'
                    ? 'warning'
                    : 'default'
              }
            >
              {t(`simState.${simStatus.state}`)}
            </Tag>
            <Typography.Text type="secondary">
              {activeDevice ? activeDevice.name : t('sim.noActiveDevice')}
            </Typography.Text>
          </Space>
        }
      />

      <div className="ps-sim-layout">
        <SectionCard
          title={t('sim.setup')}
          extra={
            <Space size={8} wrap>
              {activeDevice ? (
                <Typography.Text type="secondary">{activeDevice.name}</Typography.Text>
              ) : (
                <Button
                  size="small"
                  onClick={() => navigateTo('/devices')}
                  data-testid="sim-go-devices"
                >
                  {t('sim.goToDevices')}
                </Button>
              )}
            </Space>
          }
          className="ps-sim-setup"
        >
          <div className="ps-sim-setup__row">
            <div className="ps-field ps-field--source">
              <label className="ps-field-label" htmlFor="sim-route-source">
                {t('sim.routeSource')}
              </label>
              <Select
                id="sim-route-source"
                value={source}
                disabled={active}
                onChange={(value: RouteSource) => {
                  setSource(value);
                  setFitToken((token) => token + 1);
                }}
                options={sourceOptions}
                data-testid="sim-route-source"
                className="ps-full-width"
              />
            </div>

            {source === 'favorite' ? (
              <div className="ps-field ps-field--source">
                <label className="ps-field-label" htmlFor="sim-favorite-route">
                  {t('sim.favoriteRoute')}
                </label>
                <Select
                  id="sim-favorite-route"
                  value={favoriteId ?? undefined}
                  disabled={active}
                  placeholder={t('sim.selectRoute')}
                  onChange={(value: number) => {
                    setFavoriteId(value);
                    setFitToken((token) => token + 1);
                  }}
                  options={favorites.map((item) => ({
                    value: item.id,
                    label: `${item.name} (${t('common.pointCount', { count: item.points.length })})`,
                  }))}
                  notFoundContent={t('sim.favoritesEmpty')}
                  data-testid="sim-favorite"
                  className="ps-full-width"
                />
              </div>
            ) : (
              <div className="ps-sim-setup__summary">
                <span className="ps-field-hint">{t('sim.routeSource')}</span>
                <strong>{t('sim.editorRoute')}</strong>
                <span>{t('common.pointCount', { count: editorPoints.length })}</span>
              </div>
            )}

            <dl className="ps-route-summary ps-route-summary--inline">
              <div>
                <dt>{t('common.distance')}</dt>
                <dd>{formatDistance(distance, units)}</dd>
              </div>
              <div>
                <dt>{t('common.points')}</dt>
                <dd>{selectedPoints.length}</dd>
              </div>
            </dl>
          </div>

          {!activeDevice ? (
            <Alert
              type="warning"
              showIcon
              message={t('sim.noActiveDeviceTitle')}
              description={t('sim.noActiveDeviceHint')}
              action={
                <Button size="small" onClick={() => navigateTo('/devices')}>
                  {t('sim.goToDevices')}
                </Button>
              }
            />
          ) : null}

          {source === 'favorite' && favorites.length === 0 ? (
            <EmptyState
              compact
              title={t('sim.favoritesEmpty')}
              description={t('sim.noRouteHint')}
            />
          ) : null}

          {source === 'editor' && editorPoints.length < 2 ? (
            <EmptyState
              compact
              icon={<GlobalOutlined />}
              title={t('sim.noEditorRoute')}
              description={t('sim.noRouteHint')}
              action={
                <Button size="small" onClick={() => navigateTo('/routes')}>
                  {t('routes.title')}
                </Button>
              }
            />
          ) : null}
        </SectionCard>

        <SectionCard
          title={t('sim.map')}
          className="ps-sim-map"
          bodyClassName="ps-sim-map__body"
          extra={
            lastStopCleared && simStatus.state === 'idle' ? (
              <Tag color="success">{t('sim.restoredBanner')}</Tag>
            ) : simStatus.state === 'running' && activeDevice ? (
              <Tag color="processing">{t('sim.runningBanner', { name: activeDevice.name })}</Tag>
            ) : null
          }
        >
          <MapView
            points={routePoints}
            provider={settings?.mapProvider ?? 'amap'}
            customTileUrl={settings?.mapCustomTileUrl ?? ''}
            apiKey={settings?.mapApiKey ?? ''}
            livePosition={livePosition}
            fitToken={fitToken}
            interactive={false}
            ariaLabel={t('sim.map')}
          />
        </SectionCard>

        <SimHud
          status={simStatus}
          progress={progress}
          units={units}
          routeTotalMeters={distance}
          speedMps={speedMps}
          tickIntervalMs={tickIntervalMs}
          loop={loop}
          canStart={canStart}
          startHint={startHint}
          starting={starting}
          pausing={pausing}
          resuming={resuming}
          stopping={stopping}
          onSpeedChange={setSpeedMps}
          onTickChange={setTickIntervalMs}
          onLoopChange={setLoop}
          onStart={() => void handleStart()}
          onPause={() => void handlePause()}
          onResume={() => void handleResume()}
          onStop={() => void handleStop()}
        />
      </div>
    </div>
  );
}

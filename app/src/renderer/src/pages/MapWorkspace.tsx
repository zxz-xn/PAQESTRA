import {
  AimOutlined,
  DeleteOutlined,
  EnvironmentOutlined,
  RedoOutlined,
  SaveOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { Alert, Button, Input, Modal, Popconfirm, Select, Space, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { MapProvider } from '@shared/types';

import { EmptyState } from '@/components/EmptyState';
import { MapView } from '@/components/MapView';
import { PageHeader } from '@/components/PageHeader';
import { RoutePointList } from '@/components/RoutePointList';
import { SectionCard } from '@/components/SectionCard';
import { useUndoRedoShortcuts } from '@/hooks/useUndoRedoShortcuts';
import { getPaqestraApi } from '@/lib/api';
import { formatCoordinate, formatDistance } from '@/lib/format';
import { notifyError, notifyInfo, notifySuccess, notifyWarning } from '@/lib/notify';
import { navigateTo } from '@/lib/navigation';
import { parseLatLngInput, MAX_ROUTE_NAME_LENGTH } from '@/lib/validators';
import { pathLength } from '@/lib/geo';
import { selectActiveDevice, useDeviceStore } from '@/stores/deviceStore';
import { useRouteStore } from '@/stores/routeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useSimStore } from '@/stores/simStore';
import { MAP_PROVIDERS } from '@/lib/constants';

export function MapWorkspacePage(): JSX.Element {
  const { t } = useTranslation();
  const settings = useSettingsStore((state) => state.settings);
  const updateSettings = useSettingsStore((state) => state.update);
  const loadSettings = useSettingsStore((state) => state.load);
  const points = useRouteStore((state) => state.points);
  const selectedIndex = useRouteStore((state) => state.selectedIndex);
  const addPoint = useRouteStore((state) => state.addPoint);
  const updatePoint = useRouteStore((state) => state.updatePoint);
  const removePoint = useRouteStore((state) => state.removePoint);
  const clearPoints = useRouteStore((state) => state.clearPoints);
  const select = useRouteStore((state) => state.select);
  const undo = useRouteStore((state) => state.undo);
  const redo = useRouteStore((state) => state.redo);
  const movePoint = useRouteStore((state) => state.movePoint);
  const canUndo = useRouteStore((state) => state.past.length > 0);
  const canRedo = useRouteStore((state) => state.future.length > 0);
  const locationFavorites = useRouteStore((state) => state.locationFavorites);
  const loadFavorites = useRouteStore((state) => state.loadFavorites);
  const saveLocationFavorite = useRouteStore((state) => state.saveLocationFavorite);
  const deleteFavorite = useRouteStore((state) => state.deleteFavorite);
  const activeDevice = useDeviceStore(selectActiveDevice);
  const simState = useSimStore((state) => state.status.state);

  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [lastAction, setLastAction] = useState<string | null>(null);
  const [settingLocation, setSettingLocation] = useState(false);
  const [clearingLocation, setClearingLocation] = useState(false);
  const [providerBusy, setProviderBusy] = useState(false);
  const [fitToken, setFitToken] = useState(1);
  const [favoriteOpen, setFavoriteOpen] = useState(false);
  const [favoriteName, setFavoriteName] = useState('');
  const [savingFavorite, setSavingFavorite] = useState(false);

  useUndoRedoShortcuts(undo, redo);

  useEffect(() => {
    if (!useSettingsStore.getState().settings) {
      void loadSettings().catch(() => undefined);
    }
  }, [loadSettings]);

  useEffect(() => {
    if (useRouteStore.getState().locationFavorites.length === 0) {
      void loadFavorites().catch(() => undefined);
    }
  }, [loadFavorites]);

  const units = settings?.units ?? 'metric';
  const provider = settings?.mapProvider ?? 'amap';
  const customTileUrl = settings?.mapCustomTileUrl ?? '';
  const apiKey = settings?.mapApiKey ?? '';
  const customMissing = provider === 'custom' && !customTileUrl.trim();
  const distance = pathLength(points);

  const handleMapClick = (point: { lat: number; lng: number }): void => {
    if (addPoint(point)) {
      select(useRouteStore.getState().points.length - 1);
      setLatitude(formatCoordinate(point.lat));
      setLongitude(formatCoordinate(point.lng));
      setLastAction(t('map.clickHint'));
    }
  };

  const handleMarkerDrag = (index: number, point: { lat: number; lng: number }): void => {
    if (updatePoint(index, point)) {
      setLatitude(formatCoordinate(point.lat));
      setLongitude(formatCoordinate(point.lng));
      select(index);
    }
  };

  const handleSelect = (index: number | null): void => {
    select(index);
    if (index !== null) {
      const point = useRouteStore.getState().points[index];
      if (point) {
        setLatitude(formatCoordinate(point.lat));
        setLongitude(formatCoordinate(point.lng));
      }
    }
  };

  const handleProviderChange = async (value: MapProvider): Promise<void> => {
    setProviderBusy(true);
    try {
      await updateSettings({ mapProvider: value });
      notifySuccess(t('map.providerSwitched'));
    } catch (error) {
      notifyError(error, { title: t('map.providerFailed'), showDiagnostics: false });
    } finally {
      setProviderBusy(false);
    }
  };

  const handleSetLocation = async (): Promise<void> => {
    const parsed = parseLatLngInput(latitude, longitude);
    if (!parsed.ok || !parsed.value) {
      notifyWarning(t('map.invalidCoordinates'));
      return;
    }
    setSettingLocation(true);
    try {
      await getPaqestraApi().rpc('location.set', {
        lat: parsed.value.lat,
        lng: parsed.value.lng,
        ...(activeDevice ? { udid: activeDevice.udid } : {}),
      });
      const message = t('map.setSuccess', {
        latitude: formatCoordinate(parsed.value.lat),
        longitude: formatCoordinate(parsed.value.lng),
      });
      setLastAction(message);
      notifySuccess(message);
    } catch (error) {
      notifyError(error, { title: t('map.setFailed'), showDiagnostics: true });
    } finally {
      setSettingLocation(false);
    }
  };

  const handleClearLocation = async (): Promise<void> => {
    setClearingLocation(true);
    try {
      await getPaqestraApi().rpc(
        'location.clear',
        activeDevice ? { udid: activeDevice.udid } : undefined,
      );
      const message = t('map.clearSuccess');
      setLastAction(message);
      notifySuccess(message);
    } catch (error) {
      notifyError(error, { title: t('map.clearFailed'), showDiagnostics: true });
    } finally {
      setClearingLocation(false);
    }
  };

  const handleClearPoints = (): void => {
    clearPoints();
    select(null);
    setLastAction(null);
    setFitToken((token) => token + 1);
  };

  const currentInputPoint = parseLatLngInput(latitude, longitude);

  const openFavoriteModal = (): void => {
    if (!currentInputPoint.ok || !currentInputPoint.value) {
      notifyWarning(t('map.invalidCoordinates'));
      return;
    }
    setFavoriteName(
      `${formatCoordinate(currentInputPoint.value.lat)}, ${formatCoordinate(currentInputPoint.value.lng)}`,
    );
    setFavoriteOpen(true);
  };

  const handleSaveLocationFavorite = async (): Promise<void> => {
    if (!currentInputPoint.ok || !currentInputPoint.value) {
      notifyWarning(t('map.invalidCoordinates'));
      return;
    }
    if (!favoriteName.trim()) {
      notifyWarning(t('routes.nameRequired'));
      return;
    }
    setSavingFavorite(true);
    try {
      const favorite = await saveLocationFavorite(favoriteName, currentInputPoint.value);
      notifySuccess(t('map.locationFavoriteSaved', { name: favorite.name }));
      setFavoriteOpen(false);
    } catch (error) {
      notifyError(error, { title: t('map.locationFavoriteSaveFailed'), showDiagnostics: true });
    } finally {
      setSavingFavorite(false);
    }
  };

  const handleLoadLocationFavorite = (id: number): void => {
    const favorite = locationFavorites.find((item) => item.id === id);
    if (!favorite) return;
    setLatitude(formatCoordinate(favorite.lat));
    setLongitude(formatCoordinate(favorite.lng));
    setLastAction(t('map.locationFavoriteLoaded', { name: favorite.name }));
    notifyInfo(t('map.locationFavoriteLoaded', { name: favorite.name }));
  };

  const handleDeleteLocationFavorite = async (id: number): Promise<void> => {
    try {
      await deleteFavorite(id);
      notifySuccess(t('map.locationFavoriteDeleted'));
    } catch (error) {
      notifyError(error, { title: t('map.locationFavoriteDeleteFailed'), showDiagnostics: true });
    }
  };

  return (
    <div className="ps-page ps-page--fill">
      <PageHeader title={t('map.title')} subtitle={t('map.subtitle')} />

      <div className="ps-map-layout">
        <section className="ps-card ps-map-card">
          <div className="ps-map-card__canvas">
            <MapView
              points={points}
              provider={provider}
              customTileUrl={customTileUrl}
              apiKey={apiKey}
              onMapClick={handleMapClick}
              onMarkerDrag={handleMarkerDrag}
              onMarkerClick={(index) => handleSelect(index)}
              selectedIndex={selectedIndex}
              fitToken={fitToken}
              ariaLabel={`${t('map.title')} — ${t('map.clickHint')}`}
            />
          </div>
          <div className="ps-map-card__footer">
            <Typography.Text type="secondary">{t('map.clickHint')}</Typography.Text>
            <Typography.Text type="secondary">{t('map.wgs84Note')}</Typography.Text>
          </div>
        </section>

        <div className="ps-map-panel">
          <SectionCard title={t('map.panel')} description={t('map.dragHint')}>
            <div className="ps-field">
              <label className="ps-field-label" htmlFor="map-provider-select">
                {t('map.provider')}
              </label>
              <Select
                id="map-provider-select"
                value={provider}
                loading={providerBusy}
                onChange={(value: MapProvider) => void handleProviderChange(value)}
                options={MAP_PROVIDERS.map((entry) => ({
                  value: entry,
                  label: t(`map.providers.${entry}`),
                }))}
                popupMatchSelectWidth={false}
                className="ps-full-width"
                data-testid="map-provider"
              />
            </div>
            {customMissing ? (
              <Alert
                type="warning"
                showIcon
                message={t('map.customUrlMissing')}
                action={
                  <Button size="small" onClick={() => navigateTo('/settings')}>
                    {t('common.openSettings')}
                  </Button>
                }
              />
            ) : null}

            <div className="ps-coord-row">
              <div className="ps-field">
                <label className="ps-field-label" htmlFor="map-lat">
                  {t('map.latitude')}
                </label>
                <Input
                  id="map-lat"
                  value={latitude}
                  onChange={(event) => setLatitude(event.target.value)}
                  placeholder="39.909230"
                  inputMode="decimal"
                  data-testid="map-lat"
                />
              </div>
              <div className="ps-field">
                <label className="ps-field-label" htmlFor="map-lng">
                  {t('map.longitude')}
                </label>
                <Input
                  id="map-lng"
                  value={longitude}
                  onChange={(event) => setLongitude(event.target.value)}
                  placeholder="116.397428"
                  inputMode="decimal"
                  data-testid="map-lng"
                />
              </div>
            </div>

            <Space size={8} wrap>
              <Button
                type="primary"
                icon={<EnvironmentOutlined />}
                loading={settingLocation}
                onClick={() => void handleSetLocation()}
                data-testid="map-set"
              >
                {settingLocation ? t('map.setting') : t('map.setLocation')}
              </Button>
              <Button
                danger
                loading={clearingLocation}
                onClick={() => void handleClearLocation()}
                data-testid="map-clear"
              >
                {clearingLocation ? t('map.clearing') : t('map.clearLocation')}
              </Button>
            </Space>

            <div className="ps-map-status" data-testid="map-status" aria-live="polite">
              {lastAction ?? `${t('map.currentStatus')}: ${t('common.none')}`}
            </div>

            <dl className="ps-status-list">
              <div>
                <dt>{t('map.activeDevice')}</dt>
                <dd>{activeDevice ? activeDevice.name : t('common.none')}</dd>
              </div>
              <div>
                <dt>{t('map.simState')}</dt>
                <dd>{t(`simState.${simState}`)}</dd>
              </div>
              <div>
                <dt>{t('map.distanceTotal')}</dt>
                <dd>{formatDistance(distance, units)}</dd>
              </div>
              <div>
                <dt>{t('common.points')}</dt>
                <dd>{t('common.pointCount', { count: points.length })}</dd>
              </div>
            </dl>
          </SectionCard>

          <SectionCard
            title={t('routes.pointList')}
            extra={
              <Space size={4} wrap>
                <Button
                  size="small"
                  icon={<UndoOutlined />}
                  disabled={!canUndo}
                  onClick={undo}
                  aria-label={t('common.undo')}
                >
                  {t('common.undo')}
                </Button>
                <Button
                  size="small"
                  icon={<RedoOutlined />}
                  disabled={!canRedo}
                  onClick={redo}
                  aria-label={t('common.redo')}
                >
                  {t('common.redo')}
                </Button>
                <Popconfirm
                  title={t('map.clearConfirm')}
                  okText={t('common.confirm')}
                  cancelText={t('common.cancel')}
                  onConfirm={handleClearPoints}
                  disabled={points.length === 0}
                >
                  <Button
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    disabled={points.length === 0}
                  >
                    {t('map.clearPoints')}
                  </Button>
                </Popconfirm>
              </Space>
            }
            bodyClassName="ps-map-panel__list"
          >
            {points.length === 0 ? (
              <EmptyState
                compact
                icon={<AimOutlined />}
                title={t('routes.noPointsTitle')}
                description={t('routes.noPointsDescription')}
              />
            ) : (
              <RoutePointList
                points={points}
                selectedIndex={selectedIndex}
                units={units}
                onSelect={handleSelect}
                onRemove={(index) => removePoint(index)}
                onReorder={movePoint}
              />
            )}
          </SectionCard>

          <SectionCard
            title={t('map.favoriteLocations')}
            extra={
              <Button
                size="small"
                icon={<SaveOutlined />}
                onClick={openFavoriteModal}
                data-testid="map-save-favorite"
              >
                {t('map.saveLocationFavorite')}
              </Button>
            }
          >
            {locationFavorites.length === 0 ? (
              <EmptyState compact title={t('map.noFavoriteLocations')} />
            ) : (
              <ul className="ps-favorites">
                {locationFavorites.map((favorite) => (
                  <li key={favorite.id} className="ps-favorite">
                    <div className="ps-favorite__text">
                      <strong>{favorite.name}</strong>
                      <span>
                        {formatCoordinate(favorite.lat)}, {formatCoordinate(favorite.lng)}
                      </span>
                    </div>
                    <Space size={4}>
                      <Button
                        size="small"
                        onClick={() => handleLoadLocationFavorite(favorite.id)}
                        data-testid="map-load-favorite"
                      >
                        {t('map.loadFavoriteLocation')}
                      </Button>
                      <Popconfirm
                        title={t('common.confirmDelete')}
                        okText={t('common.delete')}
                        cancelText={t('common.cancel')}
                        onConfirm={() => void handleDeleteLocationFavorite(favorite.id)}
                      >
                        <Button
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          data-testid="map-delete-favorite"
                        >
                          {t('map.deleteFavoriteLocation')}
                        </Button>
                      </Popconfirm>
                    </Space>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>

      <Modal
        open={favoriteOpen}
        title={t('map.saveLocationFavoriteTitle')}
        onCancel={() => setFavoriteOpen(false)}
        width={420}
        footer={
          <Space>
            <Button onClick={() => setFavoriteOpen(false)}>{t('common.cancel')}</Button>
            <Button
              type="primary"
              loading={savingFavorite}
              onClick={() => void handleSaveLocationFavorite()}
              data-testid="map-favorite-confirm"
            >
              {t('common.save')}
            </Button>
          </Space>
        }
      >
        <div className="ps-field">
          <label className="ps-field-label" htmlFor="map-favorite-name">
            {t('map.locationFavoriteName')}
          </label>
          <Input
            id="map-favorite-name"
            value={favoriteName}
            maxLength={MAX_ROUTE_NAME_LENGTH}
            onChange={(event) => setFavoriteName(event.target.value)}
            data-testid="map-favorite-name"
          />
        </div>
      </Modal>
    </div>
  );
}

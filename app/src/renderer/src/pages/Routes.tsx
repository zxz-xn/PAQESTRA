import {
  DeleteOutlined,
  ExportOutlined,
  ImportOutlined,
  NodeIndexOutlined,
  RedoOutlined,
  SaveOutlined,
  SnippetsOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Dropdown,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Space,
  Spin,
  Typography,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppError } from '@shared/errors';
import type { UnitSystem } from '@shared/types';

import { EmptyState } from '@/components/EmptyState';
import { MapView } from '@/components/MapView';
import { PageHeader } from '@/components/PageHeader';
import { RoutePointList } from '@/components/RoutePointList';
import { SectionCard } from '@/components/SectionCard';
import { useUndoRedoShortcuts } from '@/hooks/useUndoRedoShortcuts';
import { getPaqestraApi } from '@/lib/api';
import { formatDistance, formatDuration } from '@/lib/format';
import { pathLength } from '@/lib/geo';
import { notifyError, notifyInfo, notifySuccess, notifyWarning } from '@/lib/notify';
import {
  parseRoute,
  parseRouteFile,
  RouteFormatError,
  serializeRoute,
  type RouteFileFormat,
} from '@/lib/route-formats';
import {
  MAX_ROUTE_NAME_LENGTH,
  MAX_SPEED_MPS,
  MIN_SPEED_MPS,
  validateRoutePoints,
  type RouteIssue,
} from '@/lib/validators';
import { useRouteStore } from '@/stores/routeStore';
import { useSettingsStore } from '@/stores/settingsStore';

const EXPORT_FORMATS: RouteFileFormat[] = ['json', 'gpx', 'txt'];

function toDisplayError(error: unknown, title: string): unknown {
  if (error instanceof RouteFormatError) {
    return new AppError({ code: 'E_INVALID_PARAMS', message: error.message, hint: title });
  }
  return error;
}

export function RoutesPage(): JSX.Element {
  const { t } = useTranslation();
  const points = useRouteStore((state) => state.points);
  const name = useRouteStore((state) => state.name);
  const speedMps = useRouteStore((state) => state.speedMps);
  const selectedIndex = useRouteStore((state) => state.selectedIndex);
  const past = useRouteStore((state) => state.past);
  const future = useRouteStore((state) => state.future);
  const favorites = useRouteStore((state) => state.favorites);
  const favoritesLoading = useRouteStore((state) => state.favoritesLoading);
  const setName = useRouteStore((state) => state.setName);
  const setSpeed = useRouteStore((state) => state.setSpeed);
  const select = useRouteStore((state) => state.select);
  const addPoint = useRouteStore((state) => state.addPoint);
  const updatePoint = useRouteStore((state) => state.updatePoint);
  const removePoint = useRouteStore((state) => state.removePoint);
  const movePoint = useRouteStore((state) => state.movePoint);
  const clearPoints = useRouteStore((state) => state.clearPoints);
  const replacePoints = useRouteStore((state) => state.replacePoints);
  const undo = useRouteStore((state) => state.undo);
  const redo = useRouteStore((state) => state.redo);
  const loadFavorites = useRouteStore((state) => state.loadFavorites);
  const saveFavorite = useRouteStore((state) => state.saveFavorite);
  const deleteFavorite = useRouteStore((state) => state.deleteFavorite);
  const loadFavorite = useRouteStore((state) => state.loadFavorite);
  const settings = useSettingsStore((state) => state.settings);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [saveOpen, setSaveOpen] = useState(false);
  const [favoriteName, setFavoriteName] = useState('');
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [validating, setValidating] = useState(false);
  const [fitToken, setFitToken] = useState(1);
  const [validation, setValidation] = useState<{ ok: boolean; messages: string[] } | null>(null);

  useUndoRedoShortcuts(undo, redo);

  const units: UnitSystem = settings?.units ?? 'metric';
  const distance = pathLength(points);
  const estimatedMs = speedMps > 0 ? (distance / speedMps) * 1000 : 0;

  useEffect(() => {
    void loadFavorites().catch((error: unknown) => {
      notifyError(error, { title: t('routes.favoriteSaveFailed'), showDiagnostics: true });
    });
  }, [loadFavorites, t]);

  const issueMessage = useCallback(
    (issue: RouteIssue): string => {
      switch (issue.code) {
        case 'invalid_coordinate':
          return t('routes.issues.invalid_coordinate', { index: (issue.index ?? 0) + 1 });
        case 'duplicate_segment':
          return t('routes.issues.duplicate_segment', {
            first: (issue.index ?? 0) + 1,
            second: (issue.index ?? 0) + 2,
          });
        default:
          return t(`routes.issues.${issue.code}`);
      }
    },
    [t],
  );

  const handlePasteConfirm = (): void => {
    try {
      const document = parseRoute(pasteText, 'txt');
      const current = useRouteStore.getState();
      replacePoints(
        [...current.points, ...document.points],
        current.name || document.name,
        document.speedMps ?? current.speedMps,
      );
      select(0);
      setFitToken((token) => token + 1);
      setPasteOpen(false);
      setPasteText('');
      notifySuccess(t('routes.pasteSuccess', { count: document.points.length }));
    } catch (error) {
      notifyError(toDisplayError(error, t('routes.pasteEmpty')), {
        title: t('routes.pasteEmpty'),
        showDiagnostics: false,
      });
    }
  };

  const handleImport = async (): Promise<void> => {
    setImporting(true);
    try {
      const result = await getPaqestraApi().dialogs.openFile({
        title: t('routes.importTitle'),
        filters: [
          { name: t('filters.json'), extensions: ['json'] },
          { name: t('filters.gpx'), extensions: ['gpx'] },
          { name: t('filters.txt'), extensions: ['txt'] },
          { name: t('filters.all'), extensions: ['json', 'gpx', 'txt'] },
        ],
      });
      if (result.canceled || !result.path) {
        notifyInfo(t('routes.importCanceled'));
        return;
      }
      const text = await getPaqestraApi().files.readText(result.path);
      const document = parseRouteFile(text, result.path);
      replacePoints(document.points, document.name, document.speedMps);
      select(0);
      setFitToken((token) => token + 1);
      notifySuccess(
        t('routes.importSuccess', { name: document.name, count: document.points.length }),
      );
    } catch (error) {
      notifyError(toDisplayError(error, t('routes.importFailed')), {
        title: t('routes.importFailed'),
        showDiagnostics: false,
      });
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async (format: RouteFileFormat): Promise<void> => {
    if (points.length < 2) {
      notifyWarning(t('routes.exportEmpty'));
      return;
    }
    setExporting(true);
    try {
      const routeName = name.trim() || t('routes.defaultName');
      const baseName = routeName.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80);
      const result = await getPaqestraApi().dialogs.saveFile({
        title: t('routes.exportTitle'),
        defaultPath: `${baseName}.${format}`,
        filters: [{ name: t(`filters.${format}`), extensions: [format] }],
      });
      if (result.canceled || !result.path) {
        notifyInfo(t('routes.exportCanceled'));
        return;
      }
      const content = serializeRoute(
        {
          name: routeName,
          points,
          speedMps,
          createdAt: new Date().toISOString(),
        },
        format,
      );
      await getPaqestraApi().files.writeText(result.path, content);
      notifySuccess(t('routes.exportSuccess', { path: result.path }));
    } catch (error) {
      notifyError(error, { title: t('routes.exportFailed'), showDiagnostics: false });
    } finally {
      setExporting(false);
    }
  };

  const handleValidate = async (): Promise<void> => {
    const local = validateRoutePoints(points);
    if (!local.ok) {
      const messages = local.issues.map(issueMessage);
      setValidation({ ok: false, messages });
      notifyWarning(t('routes.validationFailed'));
      return;
    }
    setValidating(true);
    try {
      const result = await getPaqestraApi().rpc('route.validate', { points });
      const messages = [...result.errors, ...result.warnings];
      setValidation({ ok: result.ok, messages });
      if (result.ok) {
        notifySuccess(
          t('routes.validationOk', {
            distance: formatDistance(result.distanceMeters, units),
            duration: formatDuration(result.durationSeconds * 1000),
          }),
        );
      } else {
        notifyWarning(t('routes.validationFailed'));
      }
    } catch (error) {
      notifyError(error, { title: t('routes.validationFailed'), showDiagnostics: true });
    } finally {
      setValidating(false);
    }
  };

  const handleSaveFavorite = async (): Promise<void> => {
    if (points.length < 2) {
      notifyWarning(t('routes.noRoute'));
      return;
    }
    if (!favoriteName.trim()) {
      notifyWarning(t('routes.nameRequired'));
      return;
    }
    try {
      const favorite = await saveFavorite(favoriteName);
      notifySuccess(t('routes.favoriteSaved', { name: favorite.name }));
      setSaveOpen(false);
    } catch (error) {
      notifyError(error, { title: t('routes.favoriteSaveFailed'), showDiagnostics: true });
    }
  };

  const handleDeleteFavorite = async (id: number): Promise<void> => {
    try {
      await deleteFavorite(id);
      notifySuccess(t('routes.favoriteDeleted'));
    } catch (error) {
      notifyError(error, { title: t('routes.favoriteDeleteFailed'), showDiagnostics: true });
    }
  };

  const handleLoadFavorite = (id: number): void => {
    const favorite = useRouteStore.getState().favorites.find((item) => item.id === id);
    if (!loadFavorite(id)) {
      notifyWarning(t('routes.favoriteNoPoints'));
      return;
    }
    select(0);
    setFitToken((token) => token + 1);
    notifySuccess(t('routes.favoriteLoaded', { name: favorite?.name ?? '' }));
  };

  const handleClear = (): void => {
    clearPoints();
    select(null);
    setValidation(null);
    notifySuccess(t('routes.clearSuccess'));
  };

  return (
    <div className="ps-page ps-page--fill">
      <PageHeader
        title={t('routes.title')}
        subtitle={t('routes.subtitle')}
        extra={
          <Space size={4} wrap>
            <Button icon={<UndoOutlined />} disabled={past.length === 0} onClick={undo}>
              {t('common.undo')}
            </Button>
            <Button icon={<RedoOutlined />} disabled={future.length === 0} onClick={redo}>
              {t('common.redo')}
            </Button>
            <Popconfirm
              title={t('routes.clearConfirm')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              onConfirm={handleClear}
              disabled={points.length === 0}
            >
              <Button danger icon={<DeleteOutlined />} disabled={points.length === 0}>
                {t('routes.clear')}
              </Button>
            </Popconfirm>
          </Space>
        }
      />

      <div className="ps-route-layout">
        <section className="ps-card ps-route-map">
          <MapView
            points={points}
            provider={settings?.mapProvider ?? 'osm'}
            customTileUrl={settings?.mapCustomTileUrl ?? ''}
            apiKey={settings?.mapApiKey ?? ''}
            onMapClick={(point) => {
              addPoint(point);
              select(useRouteStore.getState().points.length - 1);
            }}
            onMarkerDrag={(index, point) => updatePoint(index, point)}
            onMarkerClick={(index) => select(index)}
            selectedIndex={selectedIndex}
            fitToken={fitToken}
            ariaLabel={t('routes.title')}
          />
        </section>

        <div className="ps-route-side">
          <SectionCard
            title={t('routes.editorRoute')}
            extra={
              <Space size={4} wrap>
                <Button
                  size="small"
                  icon={<SnippetsOutlined />}
                  onClick={() => setPasteOpen(true)}
                  data-testid="route-paste"
                >
                  {t('routes.paste')}
                </Button>
                <Button
                  size="small"
                  icon={<ImportOutlined />}
                  loading={importing}
                  onClick={() => void handleImport()}
                  data-testid="route-import"
                >
                  {t('routes.import')}
                </Button>
                <Dropdown
                  trigger={['click']}
                  menu={{
                    items: EXPORT_FORMATS.map((format) => ({
                      key: format,
                      label: t(`filters.${format}`),
                      onClick: () => void handleExport(format),
                    })),
                  }}
                >
                  <Button
                    size="small"
                    icon={<ExportOutlined />}
                    loading={exporting}
                    data-testid="route-export"
                  >
                    {t('routes.export')}
                  </Button>
                </Dropdown>
              </Space>
            }
          >
            <div className="ps-field-row">
              <div className="ps-field ps-field--grow">
                <label className="ps-field-label" htmlFor="route-name">
                  {t('routes.routeName')}
                </label>
                <Input
                  id="route-name"
                  value={name}
                  maxLength={MAX_ROUTE_NAME_LENGTH}
                  placeholder={t('routes.routeNamePlaceholder')}
                  onChange={(event) => setName(event.target.value)}
                  data-testid="route-name"
                />
              </div>
              <div className="ps-field ps-field--speed">
                <label className="ps-field-label" htmlFor="route-speed">
                  {t('routes.speed')}
                </label>
                <InputNumber
                  id="route-speed"
                  value={speedMps}
                  min={MIN_SPEED_MPS}
                  max={MAX_SPEED_MPS}
                  step={0.5}
                  onChange={(value) => {
                    if (typeof value === 'number') setSpeed(value);
                  }}
                  data-testid="route-speed"
                />
              </div>
            </div>

            <dl className="ps-route-summary">
              <div>
                <dt>{t('routes.totalDistance')}</dt>
                <dd data-testid="route-distance">{formatDistance(distance, units)}</dd>
              </div>
              <div>
                <dt>{t('routes.estimatedDuration')}</dt>
                <dd>{formatDuration(estimatedMs)}</dd>
              </div>
              <div>
                <dt>{t('common.points')}</dt>
                <dd>{t('common.pointCount', { count: points.length })}</dd>
              </div>
            </dl>

            <Space size={8} wrap className="ps-route-actions">
              <Button
                icon={<NodeIndexOutlined />}
                loading={validating}
                onClick={() => void handleValidate()}
                data-testid="route-validate"
              >
                {validating ? t('routes.validating') : t('routes.validate')}
              </Button>
              <Button
                icon={<SaveOutlined />}
                disabled={points.length < 2}
                onClick={() => {
                  setFavoriteName(name.trim());
                  setSaveOpen(true);
                }}
                data-testid="route-save-favorite"
              >
                {t('routes.saveFavorite')}
              </Button>
            </Space>

            {validation ? (
              <Alert
                className="ps-route-validation"
                type={validation.ok ? 'success' : 'warning'}
                showIcon
                message={validation.ok ? t('common.success') : t('routes.validationFailed')}
                description={
                  validation.messages.length > 0 ? (
                    <ul className="ps-route-validation__list">
                      {validation.messages.map((message, index) => (
                        <li key={`${index}-${message}`}>{message}</li>
                      ))}
                    </ul>
                  ) : undefined
                }
              />
            ) : null}
          </SectionCard>

          <SectionCard
            title={t('routes.pointList')}
            extra={
              <Typography.Text type="secondary">
                {t('common.pointCount', { count: points.length })}
              </Typography.Text>
            }
            bodyClassName="ps-route-side__list"
          >
            <RoutePointList
              points={points}
              selectedIndex={selectedIndex}
              units={units}
              onSelect={select}
              onRemove={removePoint}
              onReorder={movePoint}
            />
          </SectionCard>

          <SectionCard
            title={t('routes.favorites')}
            extra={
              favoritesLoading ? (
                <Spin size="small" />
              ) : (
                <Button size="small" onClick={() => void loadFavorites().catch(() => undefined)}>
                  {t('common.refresh')}
                </Button>
              )
            }
          >
            {favorites.length === 0 ? (
              <EmptyState compact title={t('routes.noFavorites')} />
            ) : (
              <ul className="ps-favorites">
                {favorites.map((favorite) => (
                  <li key={favorite.id} className="ps-favorite">
                    <div className="ps-favorite__text">
                      <strong>{favorite.name}</strong>
                      <span>{t('common.pointCount', { count: favorite.points.length })}</span>
                    </div>
                    <Space size={4}>
                      <Button
                        size="small"
                        onClick={() => handleLoadFavorite(favorite.id)}
                        data-testid="favorite-load"
                      >
                        {t('routes.loadFavorite')}
                      </Button>
                      <Popconfirm
                        title={t('routes.deleteFavoriteConfirm', { name: favorite.name })}
                        okText={t('common.delete')}
                        cancelText={t('common.cancel')}
                        onConfirm={() => void handleDeleteFavorite(favorite.id)}
                      >
                        <Button
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          data-testid="favorite-delete"
                        >
                          {t('routes.deleteFavorite')}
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
        open={pasteOpen}
        title={t('routes.pasteTitle')}
        onCancel={() => setPasteOpen(false)}
        width={560}
        footer={
          <Space>
            <Button onClick={() => setPasteOpen(false)}>{t('common.cancel')}</Button>
            <Button type="primary" onClick={handlePasteConfirm} data-testid="route-paste-confirm">
              {t('routes.parse')}
            </Button>
          </Space>
        }
      >
        <Typography.Paragraph type="secondary">{t('routes.pasteHint')}</Typography.Paragraph>
        <Input.TextArea
          rows={8}
          value={pasteText}
          placeholder={t('routes.pastePlaceholder')}
          onChange={(event) => setPasteText(event.target.value)}
          data-testid="route-paste-input"
          spellCheck={false}
        />
      </Modal>

      <Modal
        open={saveOpen}
        title={t('routes.saveFavoriteTitle')}
        onCancel={() => setSaveOpen(false)}
        width={440}
        footer={
          <Space>
            <Button onClick={() => setSaveOpen(false)}>{t('common.cancel')}</Button>
            <Button
              type="primary"
              onClick={() => void handleSaveFavorite()}
              data-testid="favorite-save-confirm"
            >
              {t('common.save')}
            </Button>
          </Space>
        }
      >
        <div className="ps-field">
          <label className="ps-field-label" htmlFor="favorite-name">
            {t('routes.favoriteName')}
          </label>
          <Input
            id="favorite-name"
            value={favoriteName}
            maxLength={MAX_ROUTE_NAME_LENGTH}
            onChange={(event) => setFavoriteName(event.target.value)}
            data-testid="favorite-name"
          />
        </div>
      </Modal>
    </div>
  );
}

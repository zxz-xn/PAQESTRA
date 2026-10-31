import { FolderOpenOutlined, ReloadOutlined, SyncOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Divider,
  Input,
  InputNumber,
  Segmented,
  Select,
  Slider,
  Space,
  Switch,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { Language, MapProvider, ThemeMode, UnitSystem } from '@shared/types';

import { PageHeader } from '@/components/PageHeader';
import { SectionCard } from '@/components/SectionCard';
import { changeLanguage, resolveLanguage } from '@/i18n';
import { getPaqestraApi } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { notifyError, notifySuccess, notifyWarning } from '@/lib/notify';
import { navigateTo } from '@/lib/navigation';
import { MAX_SPEED_MPS, MAX_TICK_MS, MIN_SPEED_MPS, MIN_TICK_MS } from '@/lib/validators';
import { useSettingsStore } from '@/stores/settingsStore';
import { useUiStore } from '@/stores/uiStore';

export function SettingsPage(): JSX.Element {
  const { t } = useTranslation();
  const prefs = useUiStore((state) => state.prefs);
  const appInfo = useUiStore((state) => state.appInfo);
  const updatePreferences = useUiStore((state) => state.updatePreferences);
  const openDiagnostics = useUiStore((state) => state.openDiagnostics);
  const updateResult = useUiStore((state) => state.updateResult);
  const updateError = useUiStore((state) => state.updateError);
  const updateChecking = useUiStore((state) => state.updateChecking);
  const checkForUpdates = useUiStore((state) => state.checkForUpdates);
  const settings = useSettingsStore((state) => state.settings);
  const saving = useSettingsStore((state) => state.saving);
  const loadSettings = useSettingsStore((state) => state.load);
  const updateSettings = useSettingsStore((state) => state.update);

  const [mapDraft, setMapDraft] = useState<{
    provider?: MapProvider;
    customTileUrl?: string;
    apiKey?: string;
  }>({});
  const [simDraft, setSimDraft] = useState<{ defaultSpeed?: number; tickInterval?: number }>({});

  useEffect(() => {
    if (!useSettingsStore.getState().settings) {
      void loadSettings().catch(() => undefined);
    }
  }, [loadSettings]);

  const language = resolveLanguage(prefs?.language);
  const theme = prefs?.theme ?? 'system';
  const units: UnitSystem = settings?.units ?? 'metric';
  const mapProvider = mapDraft.provider ?? settings?.mapProvider ?? 'osm';
  const customTileUrl = mapDraft.customTileUrl ?? settings?.mapCustomTileUrl ?? '';
  const apiKey = mapDraft.apiKey ?? settings?.mapApiKey ?? '';
  const defaultSpeed = simDraft.defaultSpeed ?? settings?.defaultSpeedMps ?? 5;
  const tickInterval = simDraft.tickInterval ?? settings?.tickIntervalMs ?? 1000;

  const handleLanguage = async (value: Language): Promise<void> => {
    try {
      await updatePreferences({ language: value });
      await changeLanguage(value);
      notifySuccess(t('settings.appearance.saved'));
    } catch (error) {
      notifyError(error, { title: t('settings.appearance.saveFailed'), showDiagnostics: false });
    }
  };

  const handleTheme = async (value: ThemeMode): Promise<void> => {
    try {
      await updatePreferences({ theme: value });
      notifySuccess(t('settings.appearance.saved'));
    } catch (error) {
      notifyError(error, { title: t('settings.appearance.saveFailed'), showDiagnostics: false });
    }
  };

  const handleUnits = async (value: UnitSystem): Promise<void> => {
    try {
      await updateSettings({ units: value });
      notifySuccess(t('settings.appearance.saved'));
    } catch (error) {
      notifyError(error, { title: t('settings.appearance.saveFailed'), showDiagnostics: true });
    }
  };

  const handlePreferenceToggle = async (
    key: 'launchAtLogin' | 'minimizeToTray' | 'closeToTray',
    value: boolean,
  ): Promise<void> => {
    try {
      await updatePreferences({ [key]: value });
      notifySuccess(t('settings.startup.saved'));
    } catch (error) {
      notifyError(error, { title: t('settings.startup.saveFailed'), showDiagnostics: false });
    }
  };

  const handleSaveMap = async (): Promise<void> => {
    if (mapProvider === 'custom' && !customTileUrl.trim()) {
      notifyWarning(t('settings.map.customRequired'));
      return;
    }
    try {
      await updateSettings({
        mapProvider,
        mapCustomTileUrl: customTileUrl.trim(),
        mapApiKey: apiKey.trim(),
      });
      setMapDraft({});
      notifySuccess(t('settings.map.saved'));
    } catch (error) {
      notifyError(error, { title: t('settings.map.saveFailed'), showDiagnostics: true });
    }
  };

  const handleSaveSimulation = async (): Promise<void> => {
    try {
      await updateSettings({ defaultSpeedMps: defaultSpeed, tickIntervalMs: tickInterval });
      setSimDraft({});
      notifySuccess(t('settings.simulation.saved'));
    } catch (error) {
      notifyError(error, { title: t('settings.simulation.saveFailed'), showDiagnostics: true });
    }
  };

  const handleUpdateCheckToggle = async (value: boolean): Promise<void> => {
    try {
      await updateSettings({ updateCheckEnabled: value });
    } catch (error) {
      notifyError(error, { title: t('settings.map.saveFailed'), showDiagnostics: true });
    }
  };

  const openFolder = async (path: string | null | undefined): Promise<void> => {
    if (!path) {
      notifyWarning(t('common.notAvailable'));
      return;
    }
    try {
      await getPaqestraApi().app.openPath(path);
    } catch (error) {
      notifyError(error, { title: t('settings.data.openFailed'), showDiagnostics: false });
    }
  };

  const handleCheckUpdates = async (): Promise<void> => {
    const result = await checkForUpdates(true);
    if (!result) {
      notifyError(
        updateError ?? {
          code: 'E_UPDATE_CHECK_FAILED',
          message: t('settings.updates.failed'),
          hint: t('errors.retryHint'),
        },
        { title: t('settings.updates.failed'), showDiagnostics: false },
      );
      return;
    }
    if (result.status === 'update-available' || result.status === 'up-to-date') {
      notifySuccess(t(`updateStatus.${result.status}`));
    } else if (result.status === 'error') {
      notifyWarning(t('updateStatus.error'));
    } else {
      notifyWarning(t('updateStatus.disabled'));
    }
  };

  const dataDir = settings?.dataDir || appInfo?.userDataDir || '';

  return (
    <div className="ps-page">
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />

      <div className="ps-settings-grid">
        <SectionCard
          title={t('settings.appearance.title')}
          description={t('settings.appearance.languageHint')}
        >
          <div className="ps-field">
            <label className="ps-field-label" htmlFor="settings-language-select">
              {t('settings.appearance.language')}
            </label>
            <div data-testid="settings-language">
              <Select
                id="settings-language-select"
                value={language}
                onChange={(value: Language) => void handleLanguage(value)}
                options={[
                  { value: 'en', label: 'English' },
                  { value: 'zh-CN', label: '简体中文' },
                ]}
                className="ps-full-width"
              />
            </div>
          </div>

          <div className="ps-field">
            <label className="ps-field-label" htmlFor="settings-theme-select">
              {t('settings.appearance.theme')}
            </label>
            <div data-testid="settings-theme">
              <Segmented
                id="settings-theme-select"
                block
                value={theme}
                onChange={(value) => void handleTheme(value as ThemeMode)}
                options={[
                  { value: 'light', label: t('settings.appearance.themes.light') },
                  { value: 'dark', label: t('settings.appearance.themes.dark') },
                  { value: 'system', label: t('settings.appearance.themes.system') },
                ]}
              />
            </div>
            <Typography.Text type="secondary" className="ps-field-hint">
              {t('settings.appearance.themeHint')}
            </Typography.Text>
          </div>

          <div className="ps-field">
            <label className="ps-field-label" htmlFor="settings-units-select">
              {t('settings.appearance.units')}
            </label>
            <Select
              id="settings-units-select"
              value={units}
              onChange={(value: UnitSystem) => void handleUnits(value)}
              options={[
                { value: 'metric', label: t('units.metric') },
                { value: 'imperial', label: t('units.imperial') },
              ]}
              className="ps-full-width"
              data-testid="settings-units"
            />
            <Typography.Text type="secondary" className="ps-field-hint">
              {t('settings.appearance.unitsHint')}
            </Typography.Text>
          </div>
        </SectionCard>

        <SectionCard
          title={t('settings.map.title')}
          description={t('settings.map.providerHint')}
          extra={
            <Button
              type="primary"
              loading={saving}
              onClick={() => void handleSaveMap()}
              data-testid="settings-map-save"
            >
              {t('settings.map.save')}
            </Button>
          }
        >
          <div className="ps-field">
            <label className="ps-field-label" htmlFor="settings-map-provider">
              {t('settings.map.provider')}
            </label>
            <Select
              id="settings-map-provider"
              value={mapProvider}
              onChange={(value: MapProvider) =>
                setMapDraft((draft) => ({ ...draft, provider: value }))
              }
              options={[
                { value: 'osm', label: t('map.providers.osm') },
                { value: 'amap', label: t('map.providers.amap') },
                { value: 'tencent', label: t('map.providers.tencent') },
                { value: 'custom', label: t('map.providers.custom') },
              ]}
              className="ps-full-width"
              data-testid="settings-map-provider"
            />
          </div>
          <div className="ps-field">
            <label className="ps-field-label" htmlFor="settings-custom-url">
              {t('settings.map.customUrl')}
            </label>
            <Input
              id="settings-custom-url"
              value={customTileUrl}
              placeholder={t('settings.map.customUrlPlaceholder')}
              onChange={(event) =>
                setMapDraft((draft) => ({ ...draft, customTileUrl: event.target.value }))
              }
              disabled={mapProvider !== 'custom'}
              data-testid="settings-custom-url"
            />
          </div>
          <div className="ps-field">
            <label className="ps-field-label" htmlFor="settings-api-key">
              {t('settings.map.apiKey')}
            </label>
            <Input.Password
              id="settings-api-key"
              value={apiKey}
              placeholder={t('settings.map.apiKeyPlaceholder')}
              onChange={(event) =>
                setMapDraft((draft) => ({ ...draft, apiKey: event.target.value }))
              }
              data-testid="settings-api-key"
            />
            <Typography.Text type="secondary" className="ps-field-hint">
              {t('settings.map.apiKeyHint')}
            </Typography.Text>
          </div>
        </SectionCard>

        <SectionCard
          title={t('settings.simulation.title')}
          extra={
            <Button
              type="primary"
              loading={saving}
              onClick={() => void handleSaveSimulation()}
              data-testid="settings-sim-save"
            >
              {t('settings.simulation.save')}
            </Button>
          }
        >
          <div className="ps-field">
            <label className="ps-field-label" htmlFor="settings-default-speed">
              {t('settings.simulation.defaultSpeed')}
            </label>
            <div className="ps-slider-row">
              <Slider
                min={MIN_SPEED_MPS}
                max={MAX_SPEED_MPS}
                step={0.5}
                value={defaultSpeed}
                onChange={(value) => setSimDraft((draft) => ({ ...draft, defaultSpeed: value }))}
                className="ps-slider-row__slider"
              />
              <InputNumber
                id="settings-default-speed"
                min={MIN_SPEED_MPS}
                max={MAX_SPEED_MPS}
                step={0.5}
                value={defaultSpeed}
                onChange={(value) => {
                  if (typeof value === 'number')
                    setSimDraft((draft) => ({ ...draft, defaultSpeed: value }));
                }}
                data-testid="settings-default-speed"
              />
            </div>
          </div>
          <div className="ps-field">
            <label className="ps-field-label" htmlFor="settings-tick-interval">
              {t('settings.simulation.tickInterval')}
            </label>
            <div className="ps-slider-row">
              <Slider
                min={MIN_TICK_MS}
                max={Math.min(MAX_TICK_MS, 5000)}
                step={100}
                value={tickInterval}
                onChange={(value) => setSimDraft((draft) => ({ ...draft, tickInterval: value }))}
                className="ps-slider-row__slider"
              />
              <InputNumber
                id="settings-tick-interval"
                min={MIN_TICK_MS}
                max={MAX_TICK_MS}
                step={100}
                value={tickInterval}
                onChange={(value) => {
                  if (typeof value === 'number')
                    setSimDraft((draft) => ({ ...draft, tickInterval: value }));
                }}
                data-testid="settings-tick-interval"
              />
            </div>
          </div>
        </SectionCard>

        <SectionCard title={t('settings.data.title')} description={t('settings.data.dataDirHint')}>
          <div className="ps-field">
            <label className="ps-field-label">{t('settings.data.dataDir')}</label>
            <Input value={dataDir} readOnly data-testid="settings-data-dir" />
          </div>
          <div className="ps-field">
            <label className="ps-field-label">{t('settings.data.logsDir')}</label>
            <Input value={appInfo?.logsDir ?? ''} readOnly />
          </div>
          <Space size={8} wrap>
            <Button icon={<FolderOpenOutlined />} onClick={() => void openFolder(dataDir)}>
              {t('settings.data.openDataDir')}
            </Button>
            <Button icon={<FolderOpenOutlined />} onClick={() => void openFolder(appInfo?.logsDir)}>
              {t('settings.data.openLogsDir')}
            </Button>
            <Button onClick={() => openDiagnostics()} data-testid="settings-diagnostics">
              {t('about.diagnostics')}
            </Button>
            <Button onClick={() => navigateTo('/about')}>{t('settings.about.open')}</Button>
          </Space>
        </SectionCard>

        <SectionCard title={t('settings.startup.title')} description={t('settings.startup.hint')}>
          <div className="ps-switch-row">
            <Typography.Text>{t('settings.startup.launchAtLogin')}</Typography.Text>
            <Switch
              checked={prefs?.launchAtLogin ?? false}
              onChange={(value) => void handlePreferenceToggle('launchAtLogin', value)}
              data-testid="settings-launch-at-login"
            />
          </div>
          <div className="ps-switch-row">
            <Typography.Text>{t('settings.startup.minimizeToTray')}</Typography.Text>
            <Switch
              checked={prefs?.minimizeToTray ?? false}
              onChange={(value) => void handlePreferenceToggle('minimizeToTray', value)}
              data-testid="settings-minimize-to-tray"
            />
          </div>
          <div className="ps-switch-row">
            <Typography.Text>{t('settings.startup.closeToTray')}</Typography.Text>
            <Switch
              checked={prefs?.closeToTray ?? false}
              onChange={(value) => void handlePreferenceToggle('closeToTray', value)}
              data-testid="settings-close-to-tray"
            />
          </div>
        </SectionCard>

        <SectionCard
          title={t('settings.updates.title')}
          description={t('settings.updates.enabledHint')}
        >
          <div className="ps-switch-row">
            <Typography.Text>{t('settings.updates.enabled')}</Typography.Text>
            <Switch
              checked={settings?.updateCheckEnabled ?? true}
              onChange={(value) => void handleUpdateCheckToggle(value)}
              data-testid="settings-update-enabled"
            />
          </div>

          <Divider />

          <Space size={8} wrap>
            <Button
              icon={<SyncOutlined />}
              loading={updateChecking}
              onClick={() => void handleCheckUpdates()}
              data-testid="settings-check-updates"
            >
              {updateChecking ? t('settings.updates.checking') : t('settings.updates.checkNow')}
            </Button>
            <Button icon={<ReloadOutlined />} onClick={() => void checkForUpdates(true)}>
              {t('common.refresh')}
            </Button>
            {updateResult?.releaseUrl ? (
              <Button
                onClick={() => {
                  if (updateResult.releaseUrl) {
                    void getPaqestraApi()
                      .app.openExternal(updateResult.releaseUrl)
                      .catch((error: unknown) =>
                        notifyError(error, {
                          title: t('errors.openFailed'),
                          showDiagnostics: false,
                        }),
                      );
                  }
                }}
              >
                {t('settings.updates.viewRelease')}
              </Button>
            ) : null}
          </Space>

          {updateError ? (
            <Alert
              className="ps-settings-alert"
              type="error"
              showIcon
              message={t('settings.updates.failed')}
              description={`${updateError.message} ${updateError.hint}`}
            />
          ) : null}

          {updateResult ? (
            <dl className="ps-status-list">
              <div>
                <dt>{t('settings.updates.currentVersion')}</dt>
                <dd>{updateResult.currentVersion}</dd>
              </div>
              <div>
                <dt>{t('settings.updates.latestVersion')}</dt>
                <dd>{updateResult.latestVersion ?? t('common.notAvailable')}</dd>
              </div>
              <div>
                <dt>{t('settings.updates.checkedAt')}</dt>
                <dd>{formatDateTime(updateResult.checkedAt, 'en')}</dd>
              </div>
              <div>
                <dt>{t('common.status')}</dt>
                <dd>{t(`updateStatus.${updateResult.status}`)}</dd>
              </div>
            </dl>
          ) : null}
        </SectionCard>
      </div>
    </div>
  );
}

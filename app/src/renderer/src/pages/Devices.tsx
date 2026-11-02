import { ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Space, Switch, Typography } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { DeviceInfo } from '@shared/types';

import { DeviceCard } from '@/components/DeviceCard';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { SectionCard } from '@/components/SectionCard';
import { notifyError, notifyInfo, notifySuccess } from '@/lib/notify';
import { useDeviceStore } from '@/stores/deviceStore';
import { useSimStore } from '@/stores/simStore';
import { useUiStore } from '@/stores/uiStore';

const AUTO_REFRESH_MS = 10000;

/** Devices that have not completed the trust handshake have no name yet. */
function deviceDisplayName(device: DeviceInfo): string {
  const name = device.name?.trim();
  if (name) return name;
  const model = device.model?.name?.trim() || device.model?.identifier?.trim();
  if (model) return model;
  return `iPhone (***${device.udid.slice(-4)})`;
}

export function DevicesPage(): JSX.Element {
  const { t } = useTranslation();
  const devices = useDeviceStore((state) => state.devices);
  const service = useDeviceStore((state) => state.service);
  const statuses = useDeviceStore((state) => state.statuses);
  const tunnels = useDeviceStore((state) => state.tunnels);
  const statusErrors = useDeviceStore((state) => state.statusErrors);
  const activeUdid = useDeviceStore((state) => state.activeUdid);
  const busy = useDeviceStore((state) => state.busy);
  const listLoading = useDeviceStore((state) => state.listLoading);
  const lastLoadedAt = useDeviceStore((state) => state.lastLoadedAt);
  const fetchDevices = useDeviceStore((state) => state.fetchDevices);
  const connect = useDeviceStore((state) => state.connect);
  const disconnect = useDeviceStore((state) => state.disconnect);
  const setActive = useDeviceStore((state) => state.setActive);
  const openDiagnostics = useUiStore((state) => state.openDiagnostics);
  const simStatus = useSimStore((state) => state.status);
  const stopSimulation = useSimStore((state) => state.stop);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const loadDevices = useCallback(
    async (silent = false): Promise<void> => {
      if (useDeviceStore.getState().listLoading) return;
      try {
        await fetchDevices();
      } catch (error) {
        if (!silent) {
          notifyError(error, { title: t('devices.loadFailed'), showDiagnostics: true });
        }
      }
    },
    [fetchDevices, t],
  );

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadDevices(true);
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadDevices]);

  const activeDevice = devices.find((device) => device.udid === activeUdid) ?? null;

  const handleConnect = async (device: DeviceInfo): Promise<void> => {
    const name = deviceDisplayName(device);
    // First-time pairing needs the user looking at the phone; tell them before
    // the call blocks on the on-device Trust dialog.
    if (statuses[device.udid]?.trusted !== true) {
      notifyInfo(t('devices.trustPromptHint'));
    }
    try {
      const status = await connect(device.udid);
      if (status.connected) {
        notifySuccess(t('devices.connectSuccess', { name }));
      } else {
        notifyError(
          {
            code: 'E_DEVICE_NOT_FOUND',
            message: t('devices.connectFailed', { name }),
            hint: t('devices.notReadyHint'),
          },
          { showDiagnostics: true },
        );
      }
    } catch (error) {
      notifyError(error, {
        title: t('devices.connectFailed', { name }),
        showDiagnostics: true,
      });
    }
  };

  const handleDisconnect = async (device: DeviceInfo): Promise<void> => {
    const name = deviceDisplayName(device);
    try {
      if (simStatus.deviceUdid === device.udid && simStatus.state !== 'idle') {
        try {
          await stopSimulation();
          notifySuccess(t('sim.stopped'));
        } catch (error) {
          notifyError(error, { title: t('sim.stopFailed'), showDiagnostics: true });
        }
      }
      await disconnect(device.udid);
      notifySuccess(t('devices.disconnectSuccess', { name }));
    } catch (error) {
      notifyError(error, {
        title: t('devices.disconnectFailed', { name }),
        showDiagnostics: true,
      });
    }
  };

  const handleSetActive = (device: DeviceInfo): void => {
    setActive(device.udid);
    notifyInfo(t('devices.activeBanner', { name: deviceDisplayName(device) }));
  };

  const handleDiagnostics = (device: DeviceInfo): void => {
    openDiagnostics(device.udid);
  };

  return (
    <div className="ps-page">
      <PageHeader
        title={t('devices.title')}
        subtitle={t('devices.subtitle')}
        extra={
          <Space size={12} wrap>
            <Space size={6}>
              <Switch
                checked={autoRefresh}
                onChange={setAutoRefresh}
                aria-label={t('common.autoRefresh')}
                data-testid="devices-auto-refresh"
              />
              <Typography.Text type="secondary">{t('common.autoRefresh')}</Typography.Text>
            </Space>
            <Button
              icon={<ReloadOutlined />}
              loading={listLoading}
              onClick={() => void loadDevices()}
              data-testid="devices-refresh"
            >
              {t('devices.refresh')}
            </Button>
          </Space>
        }
      />

      {service && !service.available ? (
        <Alert
          type="warning"
          showIcon
          message={t('devices.serviceUnavailableTitle')}
          description={`${t('devices.serviceUnavailableDescription')} ${service.detail}`}
          action={
            <Button
              size="small"
              onClick={() => openDiagnostics()}
              data-testid="devices-service-diagnostics"
            >
              {t('devices.serviceUnavailableAction')}
            </Button>
          }
        />
      ) : null}

      <Alert
        type={activeDevice ? 'info' : 'warning'}
        showIcon
        message={
          activeDevice
            ? t('devices.activeBanner', { name: deviceDisplayName(activeDevice) })
            : t('devices.activeNone')
        }
        description={t('devices.onlyOneHint')}
      />

      <SectionCard
        title={t('devices.title')}
        description={
          lastLoadedAt
            ? t('common.lastUpdated', { time: new Date(lastLoadedAt).toLocaleTimeString() })
            : t('devices.subtitle')
        }
        extra={
          <Typography.Text type="secondary">
            {t('devices.deviceCount', { count: devices.length })}
          </Typography.Text>
        }
      >
        {devices.length === 0 ? (
          <EmptyState
            title={listLoading ? t('common.loadingData') : t('devices.emptyTitle')}
            description={t('devices.emptyDescription')}
            action={
              <Space size={8} wrap>
                <Button onClick={() => openDiagnostics()} data-testid="devices-empty-diagnostics">
                  {t('devices.emptyAction')}
                </Button>
                <Button
                  icon={<ReloadOutlined />}
                  loading={listLoading}
                  onClick={() => void loadDevices()}
                >
                  {t('common.refresh')}
                </Button>
              </Space>
            }
          />
        ) : (
          <div className="ps-device-grid">
            {devices.map((device) => (
              <DeviceCard
                key={device.udid}
                device={device}
                status={statuses[device.udid]}
                tunnel={tunnels[device.udid]}
                statusError={statusErrors[device.udid]}
                active={device.udid === activeUdid}
                busy={busy[device.udid]}
                onConnect={(target) => void handleConnect(target)}
                onDisconnect={(target) => void handleDisconnect(target)}
                onSetActive={handleSetActive}
                onDiagnostics={handleDiagnostics}
              />
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

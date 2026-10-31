import {
  ApiOutlined,
  CheckCircleOutlined,
  DisconnectOutlined,
  ExperimentOutlined,
  LinkOutlined,
  MobileOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Button, Space, Tag, Tooltip, Typography } from 'antd';
import { useTranslation } from 'react-i18next';

import type { DeviceInfo, DeviceStatus, TunnelStatus } from '@shared/types';
import { redactUdid } from '@shared/errors';

import type { DeviceBusyKind } from '@/stores/deviceStore';

interface DeviceCardProps {
  device: DeviceInfo;
  status?: DeviceStatus;
  tunnel?: TunnelStatus;
  statusError?: string;
  active: boolean;
  busy?: DeviceBusyKind;
  onConnect: (device: DeviceInfo) => void;
  onDisconnect: (device: DeviceInfo) => void;
  onSetActive: (device: DeviceInfo) => void;
  onDiagnostics: (device: DeviceInfo) => void;
}

function BooleanTag({ value }: { value: boolean | null | undefined }): JSX.Element {
  const { t } = useTranslation();
  if (value === null || value === undefined) {
    return <Tag>{t('common.unknown')}</Tag>;
  }
  return value ? (
    <Tag color="success">{t('common.yes')}</Tag>
  ) : (
    <Tag color="warning">{t('common.no')}</Tag>
  );
}

export function DeviceCard({
  device,
  status,
  tunnel,
  statusError,
  active,
  busy,
  onConnect,
  onDisconnect,
  onSetActive,
  onDiagnostics,
}: DeviceCardProps): JSX.Element {
  const { t } = useTranslation();
  const connected = status?.connected === true;
  const ready = connected && status?.locationChannel !== 'unavailable';
  const statusText = status
    ? `${connected ? t('common.connected') : t('common.disconnected')}${ready ? ` · ${t('app.ready')}` : ''}`
    : t('common.notAvailable');

  const displayName =
    device.name?.trim() ||
    device.model.name?.trim() ||
    device.model.identifier?.trim() ||
    'iOS Device';

  return (
    <article
      className={`ps-device-card${active ? ' ps-device-card--active' : ''}`}
      data-testid="device-card"
      aria-label={displayName}
    >
      <header className="ps-device-card__header">
        <div className="ps-device-card__icon" aria-hidden="true">
          <MobileOutlined />
        </div>
        <div className="ps-device-card__identity">
          <h2 className="ps-device-card__name">{displayName}</h2>
          <p className="ps-device-card__model">
            {device.model.name || device.model.identifier}
            {device.iosVersion ? ` · iOS ${device.iosVersion}` : ''}
          </p>
        </div>
        <div className="ps-device-card__badges">
          {active ? (
            <Tag color="processing" icon={<CheckCircleOutlined />}>
              {t('devices.activeBadge')}
            </Tag>
          ) : null}
          <Tag icon={<LinkOutlined />}>{t(`connection.${device.connection}`)}</Tag>
        </div>
      </header>

      <p className="ps-device-card__status" data-testid="device-status">
        {statusError ? `${t('devices.statusFailed')}: ${statusError}` : statusText}
        {status?.message ? <span className="ps-device-card__message">{status.message}</span> : null}
      </p>

      <dl className="ps-device-card__facts">
        <div>
          <dt>{t('devices.model')}</dt>
          <dd>{device.model.identifier || t('common.unknown')}</dd>
        </div>
        <div>
          <dt>{t('devices.udid')}</dt>
          <dd>{redactUdid(device.udid)}</dd>
        </div>
        <div>
          <dt>{t('devices.trusted')}</dt>
          <dd>
            <BooleanTag value={status?.trusted} />
          </dd>
        </div>
        <div>
          <dt>{t('devices.developerMode')}</dt>
          <dd>
            <BooleanTag value={status?.developerMode} />
          </dd>
        </div>
        <div>
          <dt>{t('devices.ddiMounted')}</dt>
          <dd>
            <BooleanTag value={status?.ddiMounted} />
          </dd>
        </div>
        <div>
          <dt>{t('devices.tunnel')}</dt>
          <dd>
            {tunnel ? (
              <Tag
                color={
                  tunnel.status === 'up'
                    ? 'success'
                    : tunnel.status === 'failed'
                      ? 'error'
                      : 'default'
                }
              >
                {t(`devices.tunnelStatus.${tunnel.status}`)}
              </Tag>
            ) : status?.tunnel ? (
              <Tag
                color={
                  status.tunnel === 'up'
                    ? 'success'
                    : status.tunnel === 'failed'
                      ? 'error'
                      : 'default'
                }
              >
                {t(`devices.tunnelStatus.${status.tunnel}`)}
              </Tag>
            ) : (
              <Tag>{t('common.unknown')}</Tag>
            )}
          </dd>
        </div>
        <div>
          <dt>{t('devices.locationChannel')}</dt>
          <dd>
            {status ? (
              <Tag color={status.locationChannel === 'unavailable' ? 'warning' : 'success'}>
                {t(`devices.channel.${status.locationChannel}`)}
              </Tag>
            ) : (
              <Tag>{t('common.unknown')}</Tag>
            )}
          </dd>
        </div>
      </dl>

      {status && !ready ? (
        <Typography.Text type="secondary" className="ps-device-card__hint">
          <WarningOutlined /> {t('devices.notReadyHint')}
        </Typography.Text>
      ) : null}

      <footer className="ps-device-card__actions">
        <Space size={8} wrap>
          {connected ? (
            <Button
              danger
              icon={<DisconnectOutlined />}
              loading={busy === 'disconnect'}
              onClick={() => onDisconnect(device)}
              data-testid="device-disconnect"
            >
              {t('devices.disconnect')}
            </Button>
          ) : (
            <Button
              type="primary"
              icon={<ApiOutlined />}
              loading={busy === 'connect'}
              onClick={() => onConnect(device)}
              data-testid="device-connect"
            >
              {t('devices.connect')}
            </Button>
          )}
          <Tooltip title={active ? t('devices.activeBadge') : t('devices.onlyOneHint')}>
            <Button
              type={active ? 'default' : 'dashed'}
              disabled={active}
              onClick={() => onSetActive(device)}
              data-testid="device-set-active"
            >
              {active ? t('devices.activeBadge') : t('devices.setActive')}
            </Button>
          </Tooltip>
          <Button
            icon={<ExperimentOutlined />}
            onClick={() => onDiagnostics(device)}
            data-testid="device-diagnostics"
          >
            {t('devices.diagnostics')}
          </Button>
        </Space>
      </footer>
    </article>
  );
}

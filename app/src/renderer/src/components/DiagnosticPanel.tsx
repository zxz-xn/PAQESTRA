import { Alert, Button, Descriptions, Drawer, Empty, Space, Spin, Tag, Typography } from 'antd';
import { useTranslation } from 'react-i18next';

import type { DiagnosticItem, DiagnosticStatus } from '@shared/types';

import { getPacesyncApi } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { notifyError, notifySuccess } from '@/lib/notify';
import { useDeviceStore } from '@/stores/deviceStore';
import { useUiStore } from '@/stores/uiStore';

const STATUS_COLORS: Record<DiagnosticStatus, string> = {
  ok: 'success',
  warn: 'warning',
  error: 'error',
  skipped: 'default',
};

function itemTitle(item: DiagnosticItem, translate: (key: string) => string): string {
  const key = `diagnostics.items.${item.id}`;
  const localized = translate(key);
  return localized === key ? item.title : localized;
}

export function DiagnosticPanel(): JSX.Element {
  const { t } = useTranslation();
  const open = useUiStore((state) => state.diagnosticOpen);
  const close = useUiStore((state) => state.closeDiagnostics);
  const report = useUiStore((state) => state.diagnosticReport);
  const loading = useUiStore((state) => state.diagnosticLoading);
  const error = useUiStore((state) => state.diagnosticError);
  const runDiagnostics = useUiStore((state) => state.runDiagnostics);
  const diagnosticUdid = useUiStore((state) => state.diagnosticUdid);
  const devices = useDeviceStore((state) => state.devices);

  const targetDevice = diagnosticUdid
    ? devices.find((device) => device.udid === diagnosticUdid)
    : undefined;

  const copyReport = async (): Promise<void> => {
    if (!report) return;
    try {
      await getPacesyncApi().diagnostics.copy(report.text);
      notifySuccess(t('diagnostics.reportCopied'));
    } catch (copyError) {
      notifyError(copyError, { showDiagnostics: false });
    }
  };

  const saveReport = async (): Promise<void> => {
    if (!report) return;
    try {
      const result = await getPacesyncApi().diagnostics.save(report.text);
      if (!result.canceled && result.path) {
        notifySuccess(t('diagnostics.reportSaved', { path: result.path }));
      }
    } catch (saveError) {
      notifyError(saveError, { showDiagnostics: false });
    }
  };

  return (
    <Drawer
      open={open}
      onClose={close}
      width={560}
      title={t('diagnostics.title')}
      destroyOnHidden
      extra={
        <Space size={4} wrap>
          <Button
            size="small"
            loading={loading}
            onClick={() => void runDiagnostics(diagnosticUdid ?? undefined)}
          >
            {t('diagnostics.refresh')}
          </Button>
          <Button size="small" disabled={!report} onClick={() => void copyReport()}>
            {t('diagnostics.copyReport')}
          </Button>
          <Button size="small" disabled={!report} onClick={() => void saveReport()}>
            {t('diagnostics.saveReport')}
          </Button>
        </Space>
      }
    >
      <div className="ps-diagnostics" data-testid="diagnostics-panel">
        <Typography.Paragraph type="secondary">{t('diagnostics.description')}</Typography.Paragraph>

        {targetDevice ? (
          <Typography.Paragraph>
            {t('diagnostics.device')}: <strong>{targetDevice.name}</strong>
          </Typography.Paragraph>
        ) : null}

        {loading && !report ? (
          <div className="ps-diagnostics__loading">
            <Spin />
            <span>{t('diagnostics.loading')}</span>
          </div>
        ) : null}

        {error ? (
          <Alert
            type="error"
            showIcon
            message={t('diagnostics.loadFailed')}
            description={`${error.message} ${error.hint}`}
            action={
              <Button size="small" onClick={() => void runDiagnostics(diagnosticUdid ?? undefined)}>
                {t('common.retry')}
              </Button>
            }
          />
        ) : null}

        {report ? (
          <>
            <Descriptions size="small" column={2} className="ps-diagnostics__meta">
              <Descriptions.Item label={t('diagnostics.generatedAt')}>
                {formatDateTime(report.generatedAt, 'en')}
              </Descriptions.Item>
              <Descriptions.Item label={t('diagnostics.platform')}>
                {report.platform}
              </Descriptions.Item>
              <Descriptions.Item label={t('diagnostics.appVersion')}>
                {report.appVersion}
              </Descriptions.Item>
              <Descriptions.Item label={t('diagnostics.sidecarVersion')}>
                {report.sidecarVersion}
              </Descriptions.Item>
            </Descriptions>

            <Typography.Paragraph className="ps-diagnostics__summary">
              {t('diagnostics.summary', {
                ok: report.summary.ok,
                warn: report.summary.warn,
                error: report.summary.error,
                skipped: report.summary.skipped,
              })}
            </Typography.Paragraph>

            {report.items.length === 0 ? (
              <Empty description={t('diagnostics.empty')} />
            ) : (
              <ul className="ps-diagnostics__list">
                {report.items.map((item) => (
                  <li key={item.id} className="ps-diagnostic-item" data-testid="diagnostic-item">
                    <div className="ps-diagnostic-item__head">
                      <strong className="ps-diagnostic-item__title">{itemTitle(item, t)}</strong>
                      <Tag color={STATUS_COLORS[item.status]}>
                        {t(`diagnostics.status.${item.status}`)}
                      </Tag>
                    </div>
                    <p className="ps-diagnostic-item__detail">{item.detail}</p>
                    {item.advice ? (
                      <p className="ps-diagnostic-item__advice">
                        <span>{t('diagnostics.advice')}: </span>
                        {item.advice}
                      </p>
                    ) : null}
                    {Object.keys(item.facts).length > 0 ? (
                      <dl className="ps-diagnostic-item__facts">
                        {Object.entries(item.facts).map(([key, value]) => (
                          <div key={key} className="ps-diagnostic-item__fact">
                            <dt>{key}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}
      </div>
    </Drawer>
  );
}

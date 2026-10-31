import { DeleteOutlined, DownloadOutlined, ReloadOutlined } from '@ant-design/icons';
import { Button, Popconfirm, Select, Space, Switch, Typography } from 'antd';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { LogList } from '@/components/LogList';
import { PageHeader } from '@/components/PageHeader';
import { SectionCard } from '@/components/SectionCard';
import { notifyError, notifyInfo, notifySuccess } from '@/lib/notify';
import { LOG_LEVELS } from '@/lib/constants';
import {
  filterLogEntries,
  useLogStore,
  type LogLevelFilter,
  type LogSourceFilter,
} from '@/stores/logStore';

export function LogsPage(): JSX.Element {
  const { t } = useTranslation();
  const entries = useLogStore((state) => state.entries);
  const level = useLogStore((state) => state.level);
  const source = useLogStore((state) => state.source);
  const autoScroll = useLogStore((state) => state.autoScroll);
  const loading = useLogStore((state) => state.loading);
  const exporting = useLogStore((state) => state.exporting);
  const load = useLogStore((state) => state.load);
  const clear = useLogStore((state) => state.clear);
  const exportLogs = useLogStore((state) => state.exportLogs);
  const setLevel = useLogStore((state) => state.setLevel);
  const setSource = useLogStore((state) => state.setSource);
  const setAutoScroll = useLogStore((state) => state.setAutoScroll);

  useEffect(() => {
    if (useLogStore.getState().entries.length === 0) {
      void load().catch((error: unknown) => {
        notifyError(error, { title: t('logs.loadFailed'), showDiagnostics: true });
      });
    }
  }, [load, t]);

  const filtered = useMemo(
    () => filterLogEntries(entries, level, source),
    [entries, level, source],
  );

  const handleRefresh = async (): Promise<void> => {
    try {
      await load();
    } catch (error) {
      notifyError(error, { title: t('logs.loadFailed'), showDiagnostics: true });
    }
  };

  const handleClear = async (): Promise<void> => {
    try {
      await clear();
      notifySuccess(t('logs.clearSuccess'));
    } catch (error) {
      notifyError(error, { title: t('logs.clearFailed'), showDiagnostics: true });
    }
  };

  const handleExport = async (): Promise<void> => {
    try {
      const result = await exportLogs();
      if (result.canceled || !result.path) {
        notifyInfo(t('logs.exportCanceled'));
        return;
      }
      notifySuccess(t('logs.exportSuccess', { path: result.path }));
    } catch (error) {
      notifyError(error, { title: t('logs.exportFailed'), showDiagnostics: true });
    }
  };

  const levelOptions: Array<{ value: LogLevelFilter; label: string }> = [
    { value: 'all', label: t('logs.allLevels') },
    ...LOG_LEVELS.map((entry) => ({
      value: entry as LogLevelFilter,
      label: t(`logLevel.${entry}`),
    })),
  ];
  const sourceOptions: Array<{ value: LogSourceFilter; label: string }> = [
    { value: 'all', label: t('logs.allSources') },
    { value: 'app', label: t('logs.sourceApp') },
    { value: 'sidecar', label: t('logs.sourceSidecar') },
  ];

  return (
    <div className="ps-page ps-page--fill">
      <PageHeader
        title={t('logs.title')}
        subtitle={t('logs.subtitle')}
        extra={
          <Space size={8}>
            <Typography.Text type="secondary">
              {t('logs.count', { count: filtered.length })}
            </Typography.Text>
            <Button
              icon={<ReloadOutlined />}
              loading={loading}
              onClick={() => void handleRefresh()}
            >
              {t('logs.refresh')}
            </Button>
          </Space>
        }
      />

      <SectionCard
        className="ps-logs"
        bodyClassName="ps-logs__body"
        title={t('logs.title')}
        description={t('logs.virtualNote')}
        extra={
          <Space size={8} wrap>
            <Select
              value={level}
              onChange={(value: LogLevelFilter) => setLevel(value)}
              options={levelOptions}
              aria-label={t('logs.level')}
              popupMatchSelectWidth={false}
              data-testid="logs-level"
            />
            <Select
              value={source}
              onChange={(value: LogSourceFilter) => setSource(value)}
              options={sourceOptions}
              aria-label={t('logs.source')}
              popupMatchSelectWidth={false}
              data-testid="logs-source"
            />
            <Space size={4}>
              <Switch
                checked={autoScroll}
                onChange={setAutoScroll}
                aria-label={t('logs.autoScroll')}
              />
              <Typography.Text type="secondary">{t('logs.autoScroll')}</Typography.Text>
            </Space>
            <Popconfirm
              title={t('logs.clearConfirm')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              onConfirm={() => void handleClear()}
            >
              <Button danger icon={<DeleteOutlined />} data-testid="logs-clear">
                {t('logs.clear')}
              </Button>
            </Popconfirm>
            <Button
              icon={<DownloadOutlined />}
              loading={exporting}
              onClick={() => void handleExport()}
              data-testid="logs-export"
            >
              {t('logs.export')}
            </Button>
          </Space>
        }
      >
        <LogList entries={filtered} autoScroll={autoScroll} />
      </SectionCard>
    </div>
  );
}

import { BugOutlined, FileTextOutlined, GithubOutlined, SyncOutlined } from '@ant-design/icons';
import { Alert, Button, Divider, Space, Tag, Typography } from 'antd';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { BrandLogo } from '@/components/BrandLogo';
import { PageHeader } from '@/components/PageHeader';
import { SectionCard } from '@/components/SectionCard';
import {
  PROJECT_URL,
  ISSUES_URL,
  LICENSES_URL,
  LICENSE_URL,
  OSM_COPYRIGHT_URL,
} from '@/lib/constants';
import { getPacesyncApi } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { notifyError, notifySuccess, notifyWarning } from '@/lib/notify';
import { navigateTo } from '@/lib/navigation';
import { useUiStore } from '@/stores/uiStore';

interface ThirdPartyEntry {
  name: string;
  license: string;
  url?: string;
}

const THIRD_PARTY: ThirdPartyEntry[] = [
  {
    name: 'Electron',
    license: 'MIT',
    url: 'https://github.com/electron/electron/blob/main/LICENSE',
  },
  { name: 'React', license: 'MIT', url: 'https://github.com/facebook/react/blob/main/LICENSE' },
  {
    name: 'Ant Design',
    license: 'MIT',
    url: 'https://github.com/ant-design/ant-design/blob/master/LICENSE',
  },
  {
    name: 'Leaflet',
    license: 'BSD-2-Clause',
    url: 'https://github.com/Leaflet/Leaflet/blob/main/LICENSE',
  },
  {
    name: 'i18next / react-i18next',
    license: 'MIT',
    url: 'https://github.com/i18next/i18next/blob/master/LICENSE',
  },
  { name: 'zustand', license: 'MIT', url: 'https://github.com/pmndrs/zustand/blob/main/LICENSE' },
  {
    name: 'React Router',
    license: 'MIT',
    url: 'https://github.com/remix-run/react-router/blob/main/LICENSE.md',
  },
  {
    name: 'fflate',
    license: 'MIT',
    url: 'https://github.com/101arrowz/fflate/blob/master/LICENSE',
  },
  {
    name: 'pymobiledevice3 (Python sidecar)',
    license: 'GPL-3.0-or-later',
    url: 'https://github.com/doronz88/pymobiledevice3',
  },
  { name: 'OpenStreetMap data and tiles', license: 'ODbL-1.0', url: OSM_COPYRIGHT_URL },
];

export function AboutPage(): JSX.Element {
  const { t } = useTranslation();
  const appInfo = useUiStore((state) => state.appInfo);
  const refreshAppInfo = useUiStore((state) => state.refreshAppInfo);
  const updateResult = useUiStore((state) => state.updateResult);
  const updateError = useUiStore((state) => state.updateError);
  const updateChecking = useUiStore((state) => state.updateChecking);
  const checkForUpdates = useUiStore((state) => state.checkForUpdates);
  const openDiagnostics = useUiStore((state) => state.openDiagnostics);

  useEffect(() => {
    if (!useUiStore.getState().appInfo) {
      void refreshAppInfo();
    }
  }, [refreshAppInfo]);

  const openUrl = async (url: string): Promise<void> => {
    try {
      await getPacesyncApi().app.openExternal(url);
    } catch (error) {
      notifyError(error, { title: t('errors.openFailed'), showDiagnostics: false });
    }
  };

  const handleCheckUpdates = async (): Promise<void> => {
    const result = await checkForUpdates(true);
    if (!result) {
      notifyError(
        updateError ?? {
          code: 'E_UPDATE_CHECK_FAILED',
          message: t('about.updateFailed'),
          hint: t('errors.retryHint'),
        },
        { title: t('about.updateFailed'), showDiagnostics: false },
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

  const version = appInfo?.version ?? '—';
  const year = new Date().getFullYear();

  return (
    <div className="ps-page">
      <PageHeader title={t('about.title')} subtitle={t('about.subtitle')} />

      <SectionCard className="ps-about-hero">
        <div className="ps-about-hero__brand">
          <BrandLogo size={78} />
          <div>
            <h2 className="ps-about-hero__name">{t('app.name')}</h2>
            <p className="ps-about-hero__tagline">{t('app.tagline')}</p>
            <p className="ps-about-hero__version" data-testid="about-version">
              {t('about.version')} <strong>{version}</strong>
              {appInfo ? (
                <Tag color={appInfo.isPackaged ? 'success' : 'warning'}>
                  {appInfo.isPackaged ? t('about.packaged') : t('about.development')}
                </Tag>
              ) : null}
            </p>
          </div>
        </div>
        <Typography.Paragraph type="secondary" className="ps-about-hero__lead">
          {t('about.hero')}
        </Typography.Paragraph>
        <Space size={8} wrap>
          <Button
            icon={<GithubOutlined />}
            onClick={() => void openUrl(PROJECT_URL)}
            data-testid="about-github"
          >
            {t('about.github')}
          </Button>
          <Button icon={<BugOutlined />} onClick={() => void openUrl(ISSUES_URL)}>
            {t('about.reportIssue')}
          </Button>
          <Button icon={<FileTextOutlined />} onClick={() => openDiagnostics()}>
            {t('about.diagnostics')}
          </Button>
          <Button onClick={() => navigateTo('/logs')}>{t('about.openLogs')}</Button>
        </Space>
      </SectionCard>

      <div className="ps-about-columns">
        <SectionCard title={t('about.buildInfo')}>
          <dl className="ps-status-list ps-status-list--tight">
            <div>
              <dt>{t('about.version')}</dt>
              <dd>{version}</dd>
            </div>
            <div>
              <dt>{t('about.electron')}</dt>
              <dd>{appInfo?.electron ?? '—'}</dd>
            </div>
            <div>
              <dt>{t('about.chrome')}</dt>
              <dd>{appInfo?.chrome ?? '—'}</dd>
            </div>
            <div>
              <dt>{t('about.node')}</dt>
              <dd>{appInfo?.node ?? '—'}</dd>
            </div>
            <div>
              <dt>{t('about.platform')}</dt>
              <dd>{appInfo ? `${appInfo.platform} (${appInfo.arch})` : '—'}</dd>
            </div>
            <div>
              <dt>{t('diagnostics.sidecarVersion')}</dt>
              <dd>{appInfo?.sidecarVersion ?? '—'}</dd>
            </div>
            <div>
              <dt>{t('about.commit')}</dt>
              <dd>{appInfo?.commit ? appInfo.commit.slice(0, 12) : '—'}</dd>
            </div>
          </dl>
        </SectionCard>

        <SectionCard
          title={t('about.license')}
          testId="about-license"
          description={t('about.copyright', { year })}
        >
          <Typography.Paragraph>{t('about.licenseText')}</Typography.Paragraph>
          <Typography.Paragraph type="secondary">{t('about.gplNotice')}</Typography.Paragraph>
          <Space size={8} wrap>
            <Button onClick={() => void openUrl(LICENSE_URL)}>{t('about.licenseLink')}</Button>
            <Button onClick={() => void openUrl(LICENSES_URL)}>{t('about.viewLicenses')}</Button>
          </Space>
        </SectionCard>
      </div>

      <SectionCard title={t('about.thirdParty')} description={t('about.thirdPartyText')}>
        <ul className="ps-third-party">
          {THIRD_PARTY.map((entry) => (
            <li key={entry.name} className="ps-third-party__row">
              <span className="ps-third-party__name">{entry.name}</span>
              <Tag>{entry.license}</Tag>
              {entry.url ? (
                <Button type="link" size="small" onClick={() => void openUrl(entry.url ?? '')}>
                  {t('common.learnMore')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        <Typography.Text type="secondary">{t('about.thirdPartyNote')}</Typography.Text>
      </SectionCard>

      <SectionCard
        title={t('about.disclaimer')}
        testId="about-disclaimer"
        description={t('about.disclaimerText')}
      >
        <div className="ps-about-disclaimer">
          {['p1', 'p2', 'p3', 'p4', 'p5'].map((key) => (
            <Typography.Paragraph key={key}>{t(`disclaimer.${key}`)}</Typography.Paragraph>
          ))}
        </div>
      </SectionCard>

      <SectionCard title={t('about.updateResult')} description={t('about.updateChecking')}>
        <Space size={8} wrap>
          <Button
            icon={<SyncOutlined />}
            loading={updateChecking}
            onClick={() => void handleCheckUpdates()}
            data-testid="about-check-updates"
          >
            {updateChecking ? t('about.updateChecking') : t('about.checkUpdates')}
          </Button>
          {updateResult?.releaseUrl ? (
            <Button onClick={() => void openUrl(updateResult.releaseUrl ?? '')}>
              {t('about.releasePage')}
            </Button>
          ) : null}
        </Space>

        {updateError ? (
          <Alert
            className="ps-settings-alert"
            type="error"
            showIcon
            message={t('about.updateFailed')}
            description={`${updateError.message} ${updateError.hint}`}
          />
        ) : null}

        {updateResult ? (
          <>
            <Divider />
            <Typography.Paragraph>
              <Tag color={updateResult.status === 'update-available' ? 'processing' : 'default'}>
                {t(`updateStatus.${updateResult.status}`)}
              </Tag>
              {updateResult.message}
            </Typography.Paragraph>
            <dl className="ps-status-list ps-status-list--tight">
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
            </dl>
          </>
        ) : null}
      </SectionCard>
    </div>
  );
}

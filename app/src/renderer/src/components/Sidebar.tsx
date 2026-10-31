import {
  AimOutlined,
  FileTextOutlined,
  GlobalOutlined,
  InfoCircleOutlined,
  MobileOutlined,
  PlayCircleOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';

import { BrandLogo } from '@/components/BrandLogo';
import { selectActiveDevice, useDeviceStore } from '@/stores/deviceStore';
import { useSimStore } from '@/stores/simStore';
import { useUiStore } from '@/stores/uiStore';

interface NavItem {
  key: string;
  path: string;
  labelKey: string;
  icon: ReactNode;
}

const WORKSPACE_ITEMS: NavItem[] = [
  { key: 'devices', path: '/devices', labelKey: 'nav.devices', icon: <MobileOutlined /> },
  { key: 'map', path: '/map', labelKey: 'nav.map', icon: <GlobalOutlined /> },
  { key: 'routes', path: '/routes', labelKey: 'nav.routes', icon: <AimOutlined /> },
  { key: 'simulator', path: '/simulator', labelKey: 'nav.simulator', icon: <PlayCircleOutlined /> },
];

const SYSTEM_ITEMS: NavItem[] = [
  { key: 'logs', path: '/logs', labelKey: 'nav.logs', icon: <FileTextOutlined /> },
  { key: 'settings', path: '/settings', labelKey: 'nav.settings', icon: <SettingOutlined /> },
  { key: 'about', path: '/about', labelKey: 'nav.about', icon: <InfoCircleOutlined /> },
];

function NavSection({ title, items }: { title: string; items: NavItem[] }): JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="ps-nav-section">
      <p className="ps-nav-section__title">{title}</p>
      <nav className="ps-nav" aria-label={title}>
        {items.map((item) => (
          <NavLink
            key={item.key}
            to={item.path}
            className={({ isActive }) => `ps-nav-link${isActive ? ' ps-nav-link--active' : ''}`}
            data-testid={`nav-${item.key}`}
            aria-label={t(item.labelKey)}
          >
            <span className="ps-nav-link__icon" aria-hidden="true">
              {item.icon}
            </span>
            <span className="ps-nav-link__label">{t(item.labelKey)}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export function Sidebar(): JSX.Element {
  const { t } = useTranslation();
  const activeDevice = useDeviceStore(selectActiveDevice);
  const appInfo = useUiStore((state) => state.appInfo);
  const sidecarVersion = useUiStore((state) => state.sidecarVersion);
  const simState = useSimStore((state) => state.status.state);

  return (
    <aside className="ps-sidebar">
      <div className="ps-sidebar__brand">
        <BrandLogo size={38} />
        <div className="ps-sidebar__brand-text">
          <p className="ps-sidebar__brand-name">{t('app.name')}</p>
          <p className="ps-sidebar__brand-tagline">{t('app.tagline')}</p>
        </div>
      </div>

      <div className="ps-sidebar__nav-scroll">
        <NavSection title={t('nav.workspace')} items={WORKSPACE_ITEMS} />
        <NavSection title={t('nav.system')} items={SYSTEM_ITEMS} />
      </div>

      <footer className="ps-sidebar__footer">
        <div className="ps-sidebar__footer-row">
          <span className={`ps-status-dot ps-status-dot--${simState}`} aria-hidden="true" />
          <span className="ps-sidebar__footer-label">
            {simState === 'idle' ? t('simState.idle') : t(`simState.${simState}`)}
          </span>
        </div>
        <p className="ps-sidebar__device">
          {activeDevice ? activeDevice.name : t('devices.activeNone')}
        </p>
        <p className="ps-sidebar__meta">
          {appInfo ? `${t('app.name')} ${appInfo.version}` : t('app.notReady')}
          {sidecarVersion ? ` · ${t('diagnostics.items.sidecar')} ${sidecarVersion}` : ''}
        </p>
      </footer>
    </aside>
  );
}

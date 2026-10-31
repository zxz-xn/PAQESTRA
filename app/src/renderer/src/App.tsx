import { App as AntApp, ConfigProvider } from 'antd';
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { createHashRouter, Navigate, RouterProvider } from 'react-router-dom';

import { AppShell } from '@/components/AppShell';
import { changeLanguage, resolveLanguage } from '@/i18n';
import { notifyError } from '@/lib/notify';
import { usePrefersDark } from '@/hooks/useSystemTheme';
import { AboutPage } from '@/pages/About';
import { DevicesPage } from '@/pages/Devices';
import { LogsPage } from '@/pages/Logs';
import { MapWorkspacePage } from '@/pages/MapWorkspace';
import { RoutesPage } from '@/pages/Routes';
import { SettingsPage } from '@/pages/Settings';
import { SimulatorPage } from '@/pages/Simulator';
import { startAppBridge } from '@/stores/bootstrap';
import { useDeviceStore } from '@/stores/deviceStore';
import { useLogStore } from '@/stores/logStore';
import { useRouteStore } from '@/stores/routeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useSimStore } from '@/stores/simStore';
import { useUiStore } from '@/stores/uiStore';
import { buildThemeConfig, resolveEffectiveTheme } from '@/theme/tokens';

function RouteErrorPage(): JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="ps-route-error">
      <h1>{t('errors.title')}</h1>
      <p>{t('errors.retryHint')}</p>
      <a href="#/devices">{t('common.goToDevices')}</a>
    </div>
  );
}

const router = createHashRouter([
  {
    path: '/',
    element: <AppShell />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <Navigate to="/devices" replace /> },
      { path: 'devices', element: <DevicesPage /> },
      { path: 'map', element: <MapWorkspacePage /> },
      { path: 'routes', element: <RoutesPage /> },
      { path: 'simulator', element: <SimulatorPage /> },
      { path: 'logs', element: <LogsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'about', element: <AboutPage /> },
      { path: '*', element: <Navigate to="/devices" replace /> },
    ],
  },
]);

export function App(): JSX.Element {
  const prefs = useUiStore((state) => state.prefs);
  const prefersDark = usePrefersDark();
  const effectiveTheme = useMemo(
    () => resolveEffectiveTheme(prefs?.theme ?? 'system', prefersDark),
    [prefs?.theme, prefersDark],
  );
  const themeConfig = useMemo(() => buildThemeConfig(effectiveTheme), [effectiveTheme]);
  const bridgeStarted = useRef(false);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = effectiveTheme;
    root.style.colorScheme = effectiveTheme;
  }, [effectiveTheme]);

  useEffect(() => {
    void changeLanguage(resolveLanguage(prefs?.language));
  }, [prefs?.language]);

  useEffect(() => {
    if (bridgeStarted.current) return;
    bridgeStarted.current = true;
    const stopBridge = startAppBridge();

    void (async () => {
      const ui = useUiStore.getState();
      await ui.loadInitial();
      const loadError = useUiStore.getState().loadError;
      if (loadError) {
        notifyError(loadError, { showDiagnostics: false, duration: 12 });
      }
      void useSettingsStore
        .getState()
        .load()
        .catch(() => undefined);
      void useLogStore
        .getState()
        .load()
        .catch(() => undefined);
      void useDeviceStore
        .getState()
        .fetchDevices()
        .catch(() => undefined);
      void useSimStore
        .getState()
        .refresh()
        .catch(() => undefined);
      void useRouteStore
        .getState()
        .loadFavorites()
        .catch(() => undefined);
    })();

    return () => {
      stopBridge();
      bridgeStarted.current = false;
    };
  }, []);

  return (
    <ConfigProvider theme={themeConfig}>
      <AntApp className="ps-antd-app">
        <RouterProvider router={router} />
      </AntApp>
    </ConfigProvider>
  );
}

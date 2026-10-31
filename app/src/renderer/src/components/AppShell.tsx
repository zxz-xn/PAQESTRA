import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useNavigate } from 'react-router-dom';

import { AntdApiBridge } from '@/components/AntdApiBridge';
import { DiagnosticPanel } from '@/components/DiagnosticPanel';
import { DisclaimerModal } from '@/components/DisclaimerModal';
import { Sidebar } from '@/components/Sidebar';
import { TitleBar } from '@/components/TitleBar';
import { bindNavigate } from '@/lib/navigation';

/** Application frame: custom titlebar, 240px navigation, card content area. */
export function AppShell(): JSX.Element {
  const navigate = useNavigate();
  const { t } = useTranslation();

  useEffect(() => {
    bindNavigate(navigate);
    return () => bindNavigate(null);
  }, [navigate]);

  return (
    <div className="ps-app">
      <a className="ps-skip-link" href="#ps-main">
        {t('common.skipToContent')}
      </a>
      <AntdApiBridge />
      <TitleBar />
      <div className="ps-body">
        <Sidebar />
        <main className="ps-content" id="ps-main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      <DisclaimerModal />
      <DiagnosticPanel />
    </div>
  );
}

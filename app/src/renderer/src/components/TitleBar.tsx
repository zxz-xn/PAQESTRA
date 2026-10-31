import { BorderOutlined, CloseOutlined, MinusOutlined, SwitcherOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import { useTranslation } from 'react-i18next';

import type { WindowCommand } from '@shared/types';

import { getPaqestraApi } from '@/lib/api';
import { notifyError } from '@/lib/notify';
import { useDeviceStore, selectActiveDevice } from '@/stores/deviceStore';
import { useSimStore } from '@/stores/simStore';
import { useUiStore } from '@/stores/uiStore';

export function TitleBar(): JSX.Element {
  const { t } = useTranslation();
  const maximized = useUiStore((state) => state.maximized);
  const setMaximized = useUiStore((state) => state.setMaximized);
  const activeDevice = useDeviceStore(selectActiveDevice);
  const simState = useSimStore((state) => state.status.state);

  const runCommand = async (command: WindowCommand): Promise<void> => {
    try {
      await getPaqestraApi().window.command(command);
      if (command === 'maximize-toggle') {
        setMaximized(await getPaqestraApi().window.isMaximized());
      }
    } catch (error) {
      notifyError(error, { showDiagnostics: false });
    }
  };

  const statusLabel =
    simState === 'running'
      ? t('titlebar.running')
      : simState === 'paused'
        ? t('titlebar.paused')
        : t('titlebar.idle');

  return (
    <header className="ps-titlebar">
      <div className="ps-titlebar__leading">
        <span className={`ps-status-dot ps-status-dot--${simState}`} aria-hidden="true" />
        <span className="ps-titlebar__app">{t('app.name')}</span>
        <span className="ps-titlebar__divider" aria-hidden="true" />
        <span className="ps-titlebar__status">
          <span className="ps-titlebar__device">
            {activeDevice ? activeDevice.name : t('titlebar.noDevice')}
          </span>
          <span className="ps-titlebar__state">{statusLabel}</span>
        </span>
      </div>

      <div className="ps-titlebar__drag" aria-hidden="true" />

      <div className="ps-titlebar__controls">
        <Tooltip title={t('titlebar.minimize')} mouseEnterDelay={0.4}>
          <button
            type="button"
            className="ps-window-button"
            aria-label={t('titlebar.minimize')}
            onClick={() => void runCommand('minimize')}
          >
            <MinusOutlined />
          </button>
        </Tooltip>
        <Tooltip
          title={maximized ? t('titlebar.restore') : t('titlebar.maximize')}
          mouseEnterDelay={0.4}
        >
          <button
            type="button"
            className="ps-window-button"
            aria-label={maximized ? t('titlebar.restore') : t('titlebar.maximize')}
            onClick={() => void runCommand('maximize-toggle')}
          >
            {maximized ? <SwitcherOutlined /> : <BorderOutlined />}
          </button>
        </Tooltip>
        <Tooltip title={t('titlebar.close')} mouseEnterDelay={0.4}>
          <button
            type="button"
            className="ps-window-button ps-window-button--close"
            aria-label={t('titlebar.close')}
            onClick={() => void runCommand('close')}
          >
            <CloseOutlined />
          </button>
        </Tooltip>
      </div>
    </header>
  );
}

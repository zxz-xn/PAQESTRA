import { useState } from 'react';
import { Button, Checkbox, Modal, Space, Typography } from 'antd';
import { useTranslation } from 'react-i18next';

import { DISCLAIMER_VERSION } from '@shared/types';

import { getPaqestraApi } from '@/lib/api';
import { notifyError } from '@/lib/notify';
import { needsDisclaimer, useUiStore } from '@/stores/uiStore';

/**
 * First-run disclaimer. The modal cannot be dismissed; the user must tick the
 * agreement checkbox and accept, which is persisted through prefs.update.
 */
export function DisclaimerModal(): JSX.Element {
  const { t } = useTranslation();
  const prefs = useUiStore((state) => state.prefs);
  const initialized = useUiStore((state) => state.initialized);
  const updatePreferences = useUiStore((state) => state.updatePreferences);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);

  const open = initialized && needsDisclaimer(prefs);
  const bridgeAvailable = useUiStore((state) => state.bridgeAvailable);

  const accept = async (): Promise<void> => {
    if (!checked || saving) return;
    setSaving(true);
    try {
      await updatePreferences({
        disclaimerAccepted: true,
        disclaimerVersion: DISCLAIMER_VERSION,
      });
    } catch (error) {
      notifyError(error, { showDiagnostics: false });
    } finally {
      setSaving(false);
    }
  };

  const quit = (): void => {
    try {
      getPaqestraApi().app.quit();
    } catch (error) {
      notifyError(error, { showDiagnostics: false });
    }
  };

  return (
    <Modal
      open={open}
      closable={false}
      maskClosable={false}
      keyboard={false}
      centered
      width={640}
      modalRender={(node) => <div data-testid="disclaimer-modal">{node}</div>}
      footer={
        <div className="ps-disclaimer__footer">
          <Button onClick={quit} data-testid="disclaimer-quit">
            {t('disclaimer.quit')}
          </Button>
          <Button
            type="primary"
            disabled={!checked || !bridgeAvailable}
            loading={saving}
            onClick={() => void accept()}
            data-testid="disclaimer-accept"
          >
            {t('disclaimer.accept')}
          </Button>
        </div>
      }
    >
      <div className="ps-disclaimer">
        <Typography.Title level={3} className="ps-disclaimer__title">
          {t('disclaimer.title')}
        </Typography.Title>
        <Typography.Paragraph className="ps-disclaimer__intro">
          {t('disclaimer.intro')}
        </Typography.Paragraph>
        <div className="ps-disclaimer__text" role="document" aria-label={t('disclaimer.title')}>
          {['p1', 'p2', 'p3', 'p4', 'p5'].map((key) => (
            <Typography.Paragraph key={key}>{t(`disclaimer.${key}`)}</Typography.Paragraph>
          ))}
        </div>
        <Checkbox
          checked={checked}
          onChange={(event) => setChecked(event.target.checked)}
          data-testid="disclaimer-checkbox"
          className="ps-disclaimer__checkbox"
        >
          {t('disclaimer.checkbox')}
        </Checkbox>
        <Space className="ps-disclaimer__meta" size={8}>
          <Typography.Text type="secondary">
            {t('disclaimer.version', { version: DISCLAIMER_VERSION })}
          </Typography.Text>
          {!bridgeAvailable ? (
            <Typography.Text type="danger">{t('app.bridgeUnavailable')}</Typography.Text>
          ) : null}
        </Space>
      </div>
    </Modal>
  );
}

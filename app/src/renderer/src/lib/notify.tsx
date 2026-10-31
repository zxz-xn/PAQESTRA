/** Theme-aware notification helpers shared by pages and stores. */

import { Button, Space, Typography } from 'antd';
import type { MessageInstance } from 'antd/es/message/interface';
import type { NotificationInstance } from 'antd/es/notification/interface';

import { toAppErrorPayload } from '@shared/errors';
import type { AppErrorPayload } from '@shared/errors';

import i18n from '@/i18n';
import { useUiStore } from '@/stores/uiStore';

let messageApi: MessageInstance | null = null;
let notificationApi: NotificationInstance | null = null;

export interface NotifyApis {
  message: MessageInstance;
  notification: NotificationInstance;
}

export function bindNotifyApis(apis: NotifyApis): void {
  messageApi = apis.message;
  notificationApi = apis.notification;
}

export function unbindNotifyApis(): void {
  messageApi = null;
  notificationApi = null;
}

function fallback(type: string, content: string): void {
  // Before the Ant Design App context is mounted (or in tests) the console is
  // the only safe sink; this is a development diagnostic, not a silent failure.
  if (type === 'error') {
    console.error(`[paqestra] ${content}`);
  } else {
    console.warn(`[paqestra] ${content}`);
  }
}

export function notifySuccess(content: string): void {
  if (messageApi) {
    void messageApi.success({ content });
  } else {
    fallback('success', content);
  }
}

export function notifyInfo(content: string): void {
  if (messageApi) {
    void messageApi.info({ content });
  } else {
    fallback('info', content);
  }
}

export function notifyWarning(content: string): void {
  if (messageApi) {
    void messageApi.warning({ content });
  } else {
    fallback('warning', content);
  }
}

export interface NotifyErrorOptions {
  key?: string;
  context?: string;
  title?: string;
  showDiagnostics?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
}

export function notifyError(error: unknown, options: NotifyErrorOptions = {}): AppErrorPayload {
  const payload = toAppErrorPayload(error);
  const showDiagnostics = options.showDiagnostics ?? true;
  const hasAction = Boolean(options.actionLabel && options.onAction);

  const description = (
    <div className="ps-notify">
      <Typography.Paragraph className="ps-notify-hint">{payload.hint}</Typography.Paragraph>
      {payload.detail ? (
        <Typography.Paragraph className="ps-notify-detail" type="secondary">
          {payload.detail}
        </Typography.Paragraph>
      ) : null}
      {options.context ? (
        <Typography.Paragraph className="ps-notify-context" type="secondary">
          {options.context}
        </Typography.Paragraph>
      ) : null}
      {showDiagnostics || hasAction ? (
        <Space size={4} wrap>
          {showDiagnostics ? (
            <Button
              size="small"
              type="link"
              onClick={() => useUiStore.getState().openDiagnostics()}
            >
              {i18n.t('common.viewDiagnostics')}
            </Button>
          ) : null}
          {hasAction ? (
            <Button size="small" type="link" onClick={options.onAction}>
              {options.actionLabel}
            </Button>
          ) : null}
        </Space>
      ) : null}
    </div>
  );

  if (notificationApi) {
    notificationApi.error({
      key: options.key ?? `${payload.code}:${payload.message}`,
      message: options.title ?? payload.message,
      description,
      duration: options.duration ?? 9,
    });
  } else {
    fallback('error', `${payload.message} — ${payload.hint}`);
  }
  return payload;
}

export interface ActionableWarningOptions {
  key?: string;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
  showDiagnostics?: boolean;
}

export function notifyActionableWarning(options: ActionableWarningOptions): void {
  const hasAction = Boolean(options.actionLabel && options.onAction);
  const description = (
    <div className="ps-notify">
      <Typography.Paragraph className="ps-notify-hint">{options.description}</Typography.Paragraph>
      {options.showDiagnostics || hasAction ? (
        <Space size={4} wrap>
          {options.showDiagnostics ? (
            <Button
              size="small"
              type="link"
              onClick={() => useUiStore.getState().openDiagnostics()}
            >
              {i18n.t('common.viewDiagnostics')}
            </Button>
          ) : null}
          {hasAction ? (
            <Button size="small" type="link" onClick={options.onAction}>
              {options.actionLabel}
            </Button>
          ) : null}
        </Space>
      ) : null}
    </div>
  );

  if (notificationApi) {
    notificationApi.warning({
      key: options.key ?? options.title,
      message: options.title,
      description,
      duration: options.duration ?? 12,
    });
  } else {
    fallback('warning', `${options.title} ${options.description}`);
  }
}

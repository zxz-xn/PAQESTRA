/** Bridges Ant Design's App context message/notification APIs into lib/notify. */

import { App } from 'antd';
import { useEffect } from 'react';

import { bindNotifyApis, unbindNotifyApis } from '@/lib/notify';

export function AntdApiBridge(): null {
  const { message, notification } = App.useApp();

  useEffect(() => {
    bindNotifyApis({ message, notification });
    return () => unbindNotifyApis();
  }, [message, notification]);

  return null;
}

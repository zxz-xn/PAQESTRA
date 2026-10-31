import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { LogEntry, LogLevel } from '@shared/types';

import { formatLogTime } from '@/lib/format';

const ROW_HEIGHT = 28;
const OVERSCAN = 10;

const LEVEL_COLORS: Record<LogLevel, string> = {
  trace: 'default',
  debug: 'processing',
  info: 'blue',
  warn: 'warning',
  error: 'error',
};

interface LogListProps {
  entries: LogEntry[];
  autoScroll: boolean;
  className?: string;
}

/**
 * Fixed-row-height virtualized log list. Only the visible window plus a small
 * overscan is mounted, so thousands of entries stay responsive.
 */
export function LogList({ entries, autoScroll, className }: LogListProps): JSX.Element {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(420);

  useEffect(() => {
    const element = containerRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setViewportHeight(element.clientHeight));
    observer.observe(element);
    setViewportHeight(element.clientHeight);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!autoScroll) return;
    const element = containerRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }, [entries.length, autoScroll]);

  const total = entries.length;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(total, startIndex + visibleCount);
  const visible = entries.slice(startIndex, endIndex);

  return (
    <div
      ref={containerRef}
      className={`ps-log-list ${className ?? ''}`}
      data-testid="log-list"
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      role="log"
      aria-label={t('logs.title')}
    >
      {total === 0 ? (
        <div className="ps-log-list__empty">
          <p>{t('logs.empty')}</p>
          <p className="ps-log-list__empty-hint">{t('logs.emptyHint')}</p>
        </div>
      ) : (
        <div className="ps-log-list__spacer" style={{ height: total * ROW_HEIGHT }}>
          {visible.map((entry, offset) => {
            const index = startIndex + offset;
            return (
              <div
                key={`${entry.time}-${index}`}
                className="ps-log-row"
                data-testid="log-row"
                style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
                role="listitem"
              >
                <span className="ps-log-row__time">{formatLogTime(entry.time)}</span>
                <span className={`ps-log-row__level ps-log-row__level--${entry.level}`}>
                  {entry.level.toUpperCase()}
                </span>
                <span className="ps-log-row__source">{entry.source}</span>
                <span className="ps-log-row__scope">{entry.scope}</span>
                <span className="ps-log-row__message" title={entry.message}>
                  {entry.message}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function levelColor(level: LogLevel): string {
  return LEVEL_COLORS[level];
}

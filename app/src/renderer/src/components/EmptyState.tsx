import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
}

/** Shared empty state used by list and workspace pages. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  compact,
}: EmptyStateProps): JSX.Element {
  return (
    <div className={`ps-empty${compact ? ' ps-empty--compact' : ''}`}>
      {icon ? <div className="ps-empty__icon">{icon}</div> : null}
      <p className="ps-empty__title">{title}</p>
      {description ? <p className="ps-empty__description">{description}</p> : null}
      {action ? <div className="ps-empty__action">{action}</div> : null}
    </div>
  );
}

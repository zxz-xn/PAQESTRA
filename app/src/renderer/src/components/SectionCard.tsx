import type { ReactNode } from 'react';

interface SectionCardProps {
  title?: ReactNode;
  description?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
  testId?: string;
}

/** Card-style content container with a consistent header and 12px radius. */
export function SectionCard({
  title,
  description,
  extra,
  children,
  className,
  bodyClassName,
  id,
  testId,
}: SectionCardProps): JSX.Element {
  const classes = ['ps-card', className].filter(Boolean).join(' ');
  const bodyClasses = ['ps-card__body', bodyClassName].filter(Boolean).join(' ');
  return (
    <section className={classes} id={id} data-testid={testId}>
      {title || description || extra ? (
        <header className="ps-card__header">
          <div className="ps-card__heading">
            {title ? <h2 className="ps-card__title">{title}</h2> : null}
            {description ? <p className="ps-card__description">{description}</p> : null}
          </div>
          {extra ? <div className="ps-card__extra">{extra}</div> : null}
        </header>
      ) : null}
      <div className={bodyClasses}>{children}</div>
    </section>
  );
}

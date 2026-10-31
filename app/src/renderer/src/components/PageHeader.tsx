import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  extra?: ReactNode;
}

/** Page title block shown above the cards of every route. */
export function PageHeader({ title, subtitle, extra }: PageHeaderProps): JSX.Element {
  return (
    <header className="ps-page-header">
      <div className="ps-page-header__text">
        <h1 className="ps-page-header__title">{title}</h1>
        {subtitle ? <p className="ps-page-header__subtitle">{subtitle}</p> : null}
      </div>
      {extra ? <div className="ps-page-header__extra">{extra}</div> : null}
    </header>
  );
}

import React, { forwardRef } from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  header?: React.ReactNode;
  footer?: React.ReactNode;
  interactive?: boolean;
}

export const Card = forwardRef<HTMLDivElement, CardProps>(function Card(
  {
    header,
    footer,
    interactive = false,
    children,
    className = '',
    ...rest
  },
  ref,
) {
  const cardClassNames = [
    'krona-card',
    interactive ? 'krona-card--interactive' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={ref}
      tabIndex={interactive ? 0 : undefined}
      className={cardClassNames}
      {...rest}
    >
      {header && <div className="krona-card-header">{header}</div>}
      {children && <div className="krona-card-body">{children}</div>}
      {footer && <div className="krona-card-footer">{footer}</div>}
    </div>
  );
});

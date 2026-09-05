import React, { useId } from 'react';
import { t } from '@krona/config/i18n';
import type { DescriptionListProps } from '../value/types.js';
import { EmptyValue } from './EmptyValue.js';

export function DescriptionList({
  items,
  columns = 1,
  density = 'normal',
  title,
  titleKey,
  className = '',
  ...rest
}: DescriptionListProps): React.JSX.Element {
  const instanceId = useId();
  const resolvedTitle = title || (titleKey ? t(titleKey) : undefined);

  const containerClasses = [
    'krona-description-list',
    `krona-description-list--cols-${columns}`,
    `krona-description-list--${density}`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const titleId = resolvedTitle ? `krona-dl-title-${instanceId}` : undefined;

  return (
    <div className="krona-description-card">
      {resolvedTitle && (
        <h3 id={titleId} className="krona-description-card__title">
          {resolvedTitle}
        </h3>
      )}
      <dl
        className={containerClasses}
        aria-labelledby={titleId}
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gap: density === 'compact' ? 'var(--krona-space-2, 8px) var(--krona-space-4, 16px)' : density === 'comfortable' ? 'var(--krona-space-4, 16px) var(--krona-space-6, 24px)' : 'var(--krona-space-3, 12px) var(--krona-space-5, 20px)',
          margin: 0,
          padding: 0,
        }}
        {...rest}
      >
        {items.map((item, index) => {
          const itemId = item.id || `${instanceId}-${index}`;
          const labelId = `krona-dl-label-${itemId}`;
          const valueId = `krona-dl-val-${itemId}`;
          const helperId = item.helperText ? `krona-dl-help-${itemId}` : undefined;

          const labelContent = item.labelKey ? t(item.labelKey) : item.label;
          const isValueEmpty =
            item.value === null || item.value === undefined || item.value === '';

          const itemStyle: React.CSSProperties = {
            gridColumn: item.span ? `span ${item.span}` : undefined,
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--krona-space-1, 4px)',
            minWidth: 0,
            overflowWrap: 'break-word',
            wordBreak: 'break-word',
          };

          return (
            <div key={itemId} className="krona-description-list__item" style={itemStyle}>
              <dt
                id={labelId}
                className="krona-description-list__label"
                style={{
                  margin: 0,
                  fontSize: 'var(--krona-font-size-sm, 14px)',
                  color: 'var(--krona-color-text-muted)',
                  fontWeight: 'var(--krona-font-weight-medium, 500)',
                }}
              >
                {labelContent}
              </dt>
              <dd
                id={valueId}
                aria-labelledby={labelId}
                aria-describedby={helperId}
                className="krona-description-list__value"
                style={{
                  margin: 0,
                  fontSize: 'var(--krona-font-size-base, 16px)',
                  color: 'var(--krona-color-text-primary)',
                  minWidth: 0,
                  overflowWrap: 'break-word',
                  wordBreak: 'break-word',
                }}
              >
                {isValueEmpty ? <EmptyValue /> : item.value}
              </dd>
              {item.helperText && (
                <span
                  id={helperId}
                  className="krona-description-list__helper"
                  style={{
                    fontSize: 'var(--krona-font-size-xs, 12px)',
                    color: 'var(--krona-color-text-muted)',
                  }}
                >
                  {item.helperText}
                </span>
              )}
            </div>
          );
        })}
      </dl>
    </div>
  );
}

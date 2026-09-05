/**
 * @krona/ui - DonutChart Component (W-45)
 * Ring chart with center value and detailed legend with values and shares.
 * Pure SVG, canonical Krona chart tokens, zero external libraries,
 * and full screen reader accessibility via companion data table.
 */

import React, { useId } from 'react';
import { t } from '@krona/config/i18n';
import type { DonutChartProps } from './types.js';
import { Skeleton } from '../components/Skeleton.js';

const DEFAULT_CHART_COLORS = [
  'var(--krona-chart-1)',
  'var(--krona-chart-2)',
  'var(--krona-chart-3)',
  'var(--krona-chart-4)',
  'var(--krona-chart-5)',
  'var(--krona-chart-6)',
  'var(--krona-chart-7)',
  'var(--krona-chart-8)',
  'var(--krona-chart-9)',
  'var(--krona-chart-10)',
];

export function DonutChart({
  data,
  title,
  centerLabel,
  centerValue,
  loading = false,
  error = null,
  onRetry,
  emptyText,
  size = 200,
  thickness = 26,
  className = '',
  ariaLabel,
}: DonutChartProps): React.JSX.Element {
  const chartId = useId();
  const tableId = `krona-donut-table-${chartId.replace(/:/g, '')}`;

  const resolvedTitle = title || t('dashboard.charts.donutTitle');
  const resolvedAriaLabel = ariaLabel || resolvedTitle;

  const total = data.reduce((sum, item) => sum + Math.max(0, item.value), 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  // Compute SVG arcs
  let accumulatedPercent = 0;
  const segments = data.map((seg, idx) => {
    const safeVal = Math.max(0, seg.value);
    const fraction = total > 0 ? safeVal / total : 0;
    const strokeDasharray = `${fraction * circumference} ${circumference}`;
    const strokeDashoffset = -(accumulatedPercent * circumference);
    accumulatedPercent += fraction;

    const percentFormatted = total > 0 ? `${Math.round(fraction * 100)}%` : '0%';
    const color = seg.color || DEFAULT_CHART_COLORS[idx % DEFAULT_CHART_COLORS.length] || 'var(--krona-chart-1)';

    return {
      segment: seg,
      fraction,
      percentFormatted,
      color,
      strokeDasharray,
      strokeDashoffset,
    };
  });

  return (
    <figure
      className={`krona-donut-card ${className}`.trim()}
      role="region"
      aria-label={resolvedAriaLabel}
    >
      {/* Header */}
      {resolvedTitle && (
        <figcaption className="krona-donut-header">
          <span className="krona-donut-title">{resolvedTitle}</span>
        </figcaption>
      )}

      {/* Main Body */}
      {loading ? (
        <div className="krona-donut-body krona-donut-body--loading" style={{ minHeight: size }}>
          <Skeleton variant="circular" width={`${size}px`} height={`${size}px`} />
        </div>
      ) : error ? (
        <div className="krona-donut-body krona-donut-body--error" style={{ minHeight: size }} role="alert">
          <span className="krona-donut-error-msg">
            {typeof error === 'string' ? error : error.message || t('dashboard.states.error')}
          </span>
          {onRetry && (
            <button
              type="button"
              className="krona-btn krona-btn--secondary krona-btn--sm"
              onClick={onRetry}
            >
              {t('dashboard.states.retry')}
            </button>
          )}
        </div>
      ) : data.length === 0 || total === 0 ? (
        <div className="krona-donut-body krona-donut-body--empty" style={{ minHeight: size }}>
          <span className="krona-donut-empty-text">
            {emptyText || t('dashboard.states.empty')}
          </span>
        </div>
      ) : (
        <div className="krona-donut-content">
          {/* Donut SVG with Center Text */}
          <div className="krona-donut-svg-wrap" style={{ width: size, height: size }}>
            <svg
              viewBox={`0 0 ${size} ${size}`}
              width={size}
              height={size}
              className="krona-donut-svg"
              role="img"
              aria-label={resolvedAriaLabel}
              aria-describedby={tableId}
            >
              {/* Background Ring */}
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke="var(--krona-surface-muted)"
                strokeWidth={thickness}
              />

              {/* Segments (transformed to start at 12 o'clock) */}
              <g transform={`rotate(-90 ${center} ${center})`}>
                {segments.map((s, idx) => (
                  <circle
                    key={`seg-${s.segment.id}-${idx}`}
                    cx={center}
                    cy={center}
                    r={radius}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={thickness}
                    strokeDasharray={s.strokeDasharray}
                    strokeDashoffset={s.strokeDashoffset}
                    className="krona-donut-segment"
                  >
                    <title>{`${s.segment.label}: ${s.percentFormatted} (${s.segment.formattedValue || s.segment.value})`}</title>
                  </circle>
                ))}
              </g>
            </svg>

            {/* Center Label / Value */}
            {(centerValue !== undefined || centerLabel !== undefined) && (
              <div className="krona-donut-center" aria-hidden="true">
                {centerValue !== undefined && (
                  <div className="krona-donut-center-value">{centerValue}</div>
                )}
                {centerLabel !== undefined && (
                  <div className="krona-donut-center-label">{centerLabel}</div>
                )}
              </div>
            )}
          </div>

          {/* Legend */}
          <ul className="krona-donut-legend" aria-hidden="true">
            {segments.map((s, idx) => (
              <li key={`legend-${s.segment.id}-${idx}`} className="krona-donut-legend-item">
                <span
                  className="krona-donut-legend-swatch"
                  style={{ backgroundColor: s.color }}
                />
                <span className="krona-donut-legend-label">{s.segment.label}</span>
                <span className="krona-donut-legend-percent">{s.percentFormatted}</span>
                <span className="krona-donut-legend-value">
                  {s.segment.formattedValue || s.segment.value}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Screen Reader Companion Data Table */}
      <div
        className="krona-sr-only"
        style={{
          position: 'absolute',
          width: '1px',
          height: '1px',
          padding: 0,
          margin: '-1px',
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          border: 0,
        }}
      >
        <table id={tableId} className="krona-donut-data-table">
          <caption>{resolvedTitle}</caption>
          <thead>
            <tr>
              <th scope="col">{t('dashboard.charts.category')}</th>
              <th scope="col">{t('dashboard.charts.share')}</th>
              <th scope="col">{t('dashboard.charts.amount')}</th>
            </tr>
          </thead>
          <tbody>
            {segments.map((s, idx) => (
              <tr key={`sr-row-${s.segment.id}-${idx}`}>
                <td>{s.segment.label}</td>
                <td>{s.percentFormatted}</td>
                <td>{s.segment.formattedValue || String(s.segment.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

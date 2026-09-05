/**
 * @krona/ui - RevenueOrdersChart Component (W-45)
 * Dual-axis combination chart (Line for revenue, Columns for orders) on a single grid.
 * Zero external libraries, pure SVG, canonical Krona chart tokens,
 * and comprehensive accessibility (screen reader data table companion and optional toggle).
 */

import React, { useState, useId } from 'react';
import { t } from '@krona/config/i18n';
import type { RevenueOrdersChartProps, RevenueOrdersDataPoint } from './types.js';
import { Skeleton } from '../components/Skeleton.js';
import { formatMoneyTransport } from '../value/formatters.js';

function formatNumber(num: number): string {
  if (num >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (num >= 1_000) {
    return `${(num / 1_000).toFixed(0)}k`;
  }
  return String(num);
}

export function RevenueOrdersChart({
  data,
  title,
  currencyCode,
  loading = false,
  error = null,
  onRetry,
  emptyText,
  height = 260,
  className = '',
  ariaLabel,
  ariaDescription,
  showTableToggle = true,
}: RevenueOrdersChartProps): React.JSX.Element {
  const [isTableVisible, setIsTableVisible] = useState(false);
  const chartId = useId();
  const tableId = `krona-chart-table-${chartId.replace(/:/g, '')}`;

  const resolvedTitle = title || t('dashboard.charts.revenueOrdersTitle');
  const resolvedAriaLabel = ariaLabel || resolvedTitle;

  const getFormattedRevenue = (d: RevenueOrdersDataPoint): string => {
    if (d.revenueFormatted) return d.revenueFormatted;
    if (currencyCode) {
      return formatMoneyTransport({
        amount_minor: String(d.revenueMinor),
        currency_code: currencyCode,
      });
    }
    return String(d.revenueMinor);
  };

  // Chart layout parameters
  const svgWidth = 640;
  const svgHeight = height;
  const padding = { top: 24, right: 48, bottom: 32, left: 54 };
  const plotWidth = svgWidth - padding.left - padding.right;
  const plotHeight = svgHeight - padding.top - padding.bottom;

  // Calculate scales
  const pointsCount = data.length;
  const revenues = data.map((d) => Number(d.revenueMinor));
  const orders = data.map((d) => d.ordersCount);

  const rawMaxRevenue = Math.max(...revenues, 100);
  const rawMaxOrders = Math.max(...orders, 10);

  // Nice rounded maximums
  const maxRevenue = Math.ceil(rawMaxRevenue / 100) * 100;
  const maxOrders = Math.ceil(rawMaxOrders / 5) * 5;

  // Horizontal ticks (4 grid lines)
  const gridTicks = [0, 0.33, 0.66, 1];

  // Point coordinates
  const stepX = pointsCount > 1 ? plotWidth / (pointsCount - 1) : plotWidth / 2;
  const barWidth = Math.max(8, Math.min(28, (plotWidth / Math.max(pointsCount, 1)) * 0.45));

  const points = data.map((d, i) => {
    const x = pointsCount > 1 ? padding.left + i * stepX : padding.left + plotWidth / 2;
    const revRatio = Math.max(0, Math.min(1, Number(d.revenueMinor) / maxRevenue));
    const ordRatio = Math.max(0, Math.min(1, d.ordersCount / maxOrders));
    const yRevenue = padding.top + plotHeight - revRatio * plotHeight;
    const yOrders = padding.top + plotHeight - ordRatio * plotHeight;
    const barHeight = ordRatio * plotHeight;
    return {
      dataPoint: d,
      x,
      yRevenue,
      yOrders,
      barHeight,
    };
  });

  // SVG Line path
  const linePathD = points.reduce((acc, p, idx) => {
    return `${acc} ${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)},${p.yRevenue.toFixed(1)}`;
  }, '');

  // SVG Area path for revenue gradient
  const areaPathD =
    points.length > 0
      ? `${linePathD} L ${points[points.length - 1]?.x.toFixed(1)},${(padding.top + plotHeight).toFixed(1)} L ${points[0]?.x.toFixed(1)},${(padding.top + plotHeight).toFixed(1)} Z`
      : '';

  return (
    <figure
      className={`krona-chart-card ${className}`.trim()}
      role="region"
      aria-label={resolvedAriaLabel}
    >
      {/* Chart Header & Legend */}
      <div className="krona-chart-header">
        <figcaption className="krona-chart-title">{resolvedTitle}</figcaption>

        <div className="krona-chart-controls">
          {/* Legend */}
          <div className="krona-chart-legend" aria-hidden="true">
            <div className="krona-chart-legend-item">
              <span
                className="krona-chart-legend-indicator krona-chart-legend-indicator--line"
                style={{ backgroundColor: 'var(--krona-chart-1)' }}
              />
              <span className="krona-chart-legend-text">
                {t('dashboard.charts.revenueLegend')}
              </span>
            </div>
            <div className="krona-chart-legend-item">
              <span
                className="krona-chart-legend-indicator krona-chart-legend-indicator--bar"
                style={{ backgroundColor: 'var(--krona-chart-2)' }}
              />
              <span className="krona-chart-legend-text">
                {t('dashboard.charts.ordersLegend')}
              </span>
            </div>
          </div>

          {/* Sighted / Keyboard Accessible Table Toggle */}
          {showTableToggle && data.length > 0 && !loading && !error && (
            <button
              type="button"
              className="krona-chart-toggle-table-btn"
              onClick={() => setIsTableVisible((prev) => !prev)}
              aria-expanded={isTableVisible}
              aria-controls={tableId}
            >
              {isTableVisible
                ? t('dashboard.charts.hideTable')
                : t('dashboard.charts.showTable')}
            </button>
          )}
        </div>
      </div>

      {/* Main Body */}
      {loading ? (
        <div className="krona-chart-body krona-chart-body--loading" style={{ height }}>
          <Skeleton variant="rectangular" width="100%" height={`${height}px`} />
        </div>
      ) : error ? (
        <div className="krona-chart-body krona-chart-body--error" style={{ height }} role="alert">
          <span className="krona-chart-error-msg">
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
      ) : data.length === 0 ? (
        <div className="krona-chart-body krona-chart-body--empty" style={{ height }}>
          <span className="krona-chart-empty-text">
            {emptyText || t('dashboard.states.empty')}
          </span>
        </div>
      ) : (
        <div className="krona-chart-svg-container">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="krona-chart-svg"
            role="img"
            aria-label={resolvedAriaLabel}
            aria-describedby={tableId}
          >
            <defs>
              {/* Revenue subtle area gradient */}
              <linearGradient id={`revGrad-${chartId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--krona-chart-1)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--krona-chart-1)" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {/* Horizontal Grid lines & Tick Labels */}
            {gridTicks.map((ratio) => {
              const y = padding.top + plotHeight - ratio * plotHeight;
              const revVal = formatNumber(ratio * maxRevenue);
              const ordVal = Math.round(ratio * maxOrders);
              return (
                <g key={`grid-${ratio}`} className="krona-chart-grid-group">
                  <line
                    x1={padding.left}
                    y1={y}
                    x2={padding.left + plotWidth}
                    y2={y}
                    className="krona-chart-grid-line"
                  />
                  {/* Left Axis: Revenue */}
                  <text
                    x={padding.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="krona-chart-axis-label krona-chart-axis-label--revenue"
                  >
                    {revVal}
                  </text>
                  {/* Right Axis: Orders */}
                  <text
                    x={padding.left + plotWidth + 8}
                    y={y + 4}
                    textAnchor="start"
                    className="krona-chart-axis-label krona-chart-axis-label--orders"
                  >
                    {ordVal}
                  </text>
                </g>
              );
            })}

            {/* Columns: Orders (var(--krona-chart-2) - Brand Gold) */}
            <g className="krona-chart-bars-group">
              {points.map((p, idx) => (
                <rect
                  key={`bar-${p.dataPoint.date}-${idx}`}
                  x={p.x - barWidth / 2}
                  y={p.yOrders}
                  width={barWidth}
                  height={p.barHeight}
                  rx="2"
                  className="krona-chart-bar"
                  fill="var(--krona-chart-2)"
                >
                  <title>{`${p.dataPoint.date}: ${p.dataPoint.ordersCount} ${t('dashboard.charts.orders')}`}</title>
                </rect>
              ))}
            </g>

            {/* Area Fill: Revenue */}
            {areaPathD && (
              <path
                d={areaPathD}
                fill={`url(#revGrad-${chartId})`}
                className="krona-chart-area"
              />
            )}

            {/* Line: Revenue (var(--krona-chart-1) - Working Green) */}
            {linePathD && (
              <path
                d={linePathD}
                fill="none"
                stroke="var(--krona-chart-1)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="krona-chart-line"
              />
            )}

            {/* Data Point Circles on Revenue Line */}
            <g className="krona-chart-points-group">
              {points.map((p, idx) => (
                <circle
                  key={`pt-${p.dataPoint.date}-${idx}`}
                  cx={p.x}
                  cy={p.yRevenue}
                  r="3.5"
                  className="krona-chart-point"
                  fill="var(--krona-surface)"
                  stroke="var(--krona-chart-1)"
                  strokeWidth="2"
                >
                  <title>{`${p.dataPoint.date}: ${getFormattedRevenue(p.dataPoint)} ${t('dashboard.charts.revenue')}`}</title>
                </circle>
              ))}
            </g>

            {/* X-axis: Dates */}
            <g className="krona-chart-x-axis">
              {points.map((p, idx) => (
                <text
                  key={`lbl-${p.dataPoint.date}-${idx}`}
                  x={p.x}
                  y={svgHeight - 10}
                  textAnchor="middle"
                  className="krona-chart-x-label"
                >
                  {p.dataPoint.date}
                </text>
              ))}
            </g>
          </svg>
        </div>
      )}

      {/* Screen Reader & Accessible Companion Data Table */}
      <div
        className={isTableVisible ? 'krona-chart-table-visible-wrap' : 'krona-sr-only'}
        style={
          isTableVisible
            ? undefined
            : {
                position: 'absolute',
                width: '1px',
                height: '1px',
                padding: 0,
                margin: '-1px',
                overflow: 'hidden',
                clip: 'rect(0, 0, 0, 0)',
                whiteSpace: 'nowrap',
                border: 0,
              }
        }
      >
        <table id={tableId} className="krona-chart-data-table">
          <caption className="krona-chart-table-caption">
            {resolvedTitle}
            {ariaDescription ? ` — ${ariaDescription}` : ''}
          </caption>
          <thead>
            <tr>
              <th scope="col">{t('dashboard.charts.date')}</th>
              <th scope="col">{t('dashboard.charts.revenue')}</th>
              <th scope="col">{t('dashboard.charts.orders')}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((row, idx) => (
              <tr key={`tbl-row-${row.date}-${idx}`}>
                <td>{row.date}</td>
                <td>{getFormattedRevenue(row)}</td>
                <td>{row.ordersCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

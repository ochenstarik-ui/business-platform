import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@krona/ui';
import type { HourlyRevenuePoint } from '../types.js';

export interface RevenueChartSlotProps {
  data: HourlyRevenuePoint[];
  className?: string;
}

export function RevenueChartSlot({ data, className = '' }: RevenueChartSlotProps): React.JSX.Element {
  const { t } = useTranslation('common');

  const maxRevenue = 300000;
  const maxOrders = Math.max(140, ...data.map((d) => d.orders));

  const chartLeft = 70;
  const chartRight = 680;
  const chartTop = 30;
  const chartBottom = 200;
  const chartWidth = chartRight - chartLeft;
  const chartHeight = chartBottom - chartTop;

  const pointsCount = data.length;
  const stepX = pointsCount > 1 ? chartWidth / (pointsCount - 1) : 0;

  const calculatedPoints = data.map((item, index) => {
    const x = pointsCount > 1 ? chartLeft + index * stepX : chartLeft + chartWidth / 2;
    const clampedRevenue = Math.min(item.revenue, maxRevenue);
    const y = chartBottom - (clampedRevenue / maxRevenue) * chartHeight;
    const orderHeight = Math.min((item.orders / maxOrders) * (chartHeight * 0.85), chartHeight);
    const orderY = chartBottom - orderHeight;

    return {
      ...item,
      x,
      y,
      orderY,
      orderHeight,
    };
  });

  const linePath = calculatedPoints.reduce((acc, pt, index) => {
    return `${acc} ${index === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
  }, '');

  return (
    <Card
      className={`krona-revenue-chart-card ${className}`.trim()}
      data-testid="revenue-chart-card"
      header={
        <div
          style={{
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid var(--krona-border, #E5E7EB)',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <h3
            style={{
              margin: 0,
              fontSize: '16px',
              fontWeight: 600,
              color: 'var(--krona-text-primary, #1F2937)',
            }}
            data-testid="revenue-chart-title"
          >
            {t('dashboard.charts.revenueOrdersTitle')}
          </h3>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              fontSize: '12px',
              color: 'var(--krona-text-secondary, #6B7280)',
            }}
            data-testid="revenue-chart-legend"
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{
                  width: '12px',
                  height: '3px',
                  backgroundColor: 'var(--krona-accent, #1B4D3E)',
                  borderRadius: '2px',
                }}
              />
              <span>{t('dashboard.charts.revenueLegend')}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{
                  width: '10px',
                  height: '10px',
                  backgroundColor: 'var(--krona-chart-bar, #C4D3C6)',
                  borderRadius: '2px',
                }}
              />
              <span>{t('dashboard.charts.ordersLegend')}</span>
            </div>
          </div>
        </div>
      }
    >
      <div style={{ padding: '16px 20px', position: 'relative' }}>
        <svg
          viewBox="0 0 700 240"
          style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
          role="img"
          aria-label={t('dashboard.charts.revenueOrdersTitle')}
          data-testid="revenue-chart-svg"
        >
          {/* Horizontal grid lines & Y-axis labels */}
          <g className="grid-y">
            <line
              x1={chartLeft}
              y1="30"
              x2={chartRight}
              y2="30"
              stroke="var(--krona-border, #E5E7EB)"
              strokeDasharray="4 4"
            />
            <text x={chartLeft - 12} y="34" textAnchor="end" fontSize="11" fill="var(--krona-text-secondary, #6B7280)">
              300 000
            </text>

            <line
              x1={chartLeft}
              y1="86.7"
              x2={chartRight}
              y2="86.7"
              stroke="var(--krona-border, #E5E7EB)"
              strokeDasharray="4 4"
            />
            <text x={chartLeft - 12} y="90" textAnchor="end" fontSize="11" fill="var(--krona-text-secondary, #6B7280)">
              200 000
            </text>

            <line
              x1={chartLeft}
              y1="143.3"
              x2={chartRight}
              y2="143.3"
              stroke="var(--krona-border, #E5E7EB)"
              strokeDasharray="4 4"
            />
            <text x={chartLeft - 12} y="147" textAnchor="end" fontSize="11" fill="var(--krona-text-secondary, #6B7280)">
              100 000
            </text>

            <line
              x1={chartLeft}
              y1={chartBottom}
              x2={chartRight}
              y2={chartBottom}
              stroke="var(--krona-border, #E5E7EB)"
            />
            <text x={chartLeft - 12} y="204" textAnchor="end" fontSize="11" fill="var(--krona-text-secondary, #6B7280)">
              0
            </text>
          </g>

          {/* Orders Bars */}
          <g className="chart-bars" data-testid="chart-bars-group">
            {calculatedPoints.map((pt) => (
              <rect
                key={`bar-${pt.time}`}
                x={pt.x - 7}
                y={pt.orderY}
                width="14"
                height={pt.orderHeight}
                rx="3"
                fill="var(--krona-chart-bar, #C4D3C6)"
                opacity="0.85"
              />
            ))}
          </g>

          {/* Revenue Line */}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="var(--krona-accent, #1B4D3E)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              data-testid="revenue-chart-line"
            />
          )}

          {/* Revenue Points */}
          <g className="chart-points" data-testid="chart-points-group">
            {calculatedPoints.map((pt) => (
              <circle
                key={`point-${pt.time}`}
                cx={pt.x}
                cy={pt.y}
                r="3.5"
                fill="#FFFFFF"
                stroke="var(--krona-accent, #1B4D3E)"
                strokeWidth="2"
              />
            ))}
          </g>

          {/* X-axis time labels */}
          <g className="axis-x-labels">
            {calculatedPoints.map((pt) => (
              <text
                key={`label-${pt.time}`}
                x={pt.x}
                y="222"
                textAnchor="middle"
                fontSize="11"
                fill="var(--krona-text-secondary, #6B7280)"
              >
                {pt.time}
              </text>
            ))}
          </g>
        </svg>

        {/* Accessible Data Table for Screen Readers (WAI-ARIA) */}
        <div
          role="region"
          aria-label={t('dashboard.charts.accessibleTableSummary')}
          data-testid="accessible-chart-table-container"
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
          <table data-testid="accessible-chart-table">
            <caption>{t('dashboard.charts.accessibleTableSummary')}</caption>
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">{t('dashboard.charts.revenueLegend')}</th>
                <th scope="col">{t('dashboard.charts.ordersLegend')}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((item) => (
                <tr key={`table-row-${item.time}`}>
                  <td>{item.time}</td>
                  <td>{item.revenue}</td>
                  <td>{item.orders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}

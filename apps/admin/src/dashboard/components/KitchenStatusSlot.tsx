import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@krona/ui';
import type { KitchenStatus } from '../types.js';

export interface KitchenStatusSlotProps {
  kitchenStatus: KitchenStatus;
  className?: string;
}

export function KitchenStatusSlot({
  kitchenStatus,
  className = '',
}: KitchenStatusSlotProps): React.JSX.Element {
  const { t } = useTranslation('common');

  const { inProgress, newCount, preparingCount, readyCount } = kitchenStatus;
  const total = newCount + preparingCount + readyCount || 1;

  const radius = 64;
  const strokeWidth = 24;
  const circumference = 2 * Math.PI * radius;

  const newLength = (newCount / total) * circumference;
  const prepLength = (preparingCount / total) * circumference;
  const readyLength = (readyCount / total) * circumference;

  const newOffset = 0;
  const prepOffset = -newLength;
  const readyOffset = -(newLength + prepLength);

  return (
    <Card
      className={`krona-kitchen-status-card ${className}`.trim()}
      data-testid="kitchen-status-card"
      header={
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--krona-border, #E5E7EB)',
          }}
        >
          <h3
            style={{
              margin: 0,
              fontSize: '16px',
              fontWeight: 600,
              color: 'var(--krona-text-primary, #1F2937)',
            }}
            data-testid="kitchen-status-title"
          >
            {t('dashboard.charts.kitchenStatusTitle')}
          </h3>
        </div>
      }
    >
      <div
        style={{
          padding: '24px 20px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '20px',
        }}
      >
        <div style={{ position: 'relative', width: '180px', height: '180px' }}>
          <svg
            viewBox="0 0 200 200"
            style={{ width: '100%', height: '100%', display: 'block' }}
            role="img"
            aria-label={`${t('dashboard.charts.kitchenStatusTitle')}: ${inProgress}`}
            data-testid="kitchen-donut-svg"
          >
            {/* Background track circle */}
            <circle
              cx="100"
              cy="100"
              r={radius}
              fill="none"
              stroke="var(--krona-bg-neutral, #F3F4F6)"
              strokeWidth={strokeWidth}
            />

            {/* Segment 1: New orders */}
            <circle
              cx="100"
              cy="100"
              r={radius}
              fill="none"
              stroke="var(--krona-color-gold, #E4B56C)"
              strokeWidth={strokeWidth}
              strokeDasharray={`${newLength.toFixed(2)} ${circumference.toFixed(2)}`}
              strokeDashoffset={newOffset}
              transform="rotate(-90 100 100)"
              data-testid="kitchen-segment-new"
            />

            {/* Segment 2: Preparing */}
            <circle
              cx="100"
              cy="100"
              r={radius}
              fill="none"
              stroke="var(--krona-accent, #1B4D3E)"
              strokeWidth={strokeWidth}
              strokeDasharray={`${prepLength.toFixed(2)} ${circumference.toFixed(2)}`}
              strokeDashoffset={prepOffset}
              transform="rotate(-90 100 100)"
              data-testid="kitchen-segment-preparing"
            />

            {/* Segment 3: Ready */}
            <circle
              cx="100"
              cy="100"
              r={radius}
              fill="none"
              stroke="var(--krona-color-success, #22C55E)"
              strokeWidth={strokeWidth}
              strokeDasharray={`${readyLength.toFixed(2)} ${circumference.toFixed(2)}`}
              strokeDashoffset={readyOffset}
              transform="rotate(-90 100 100)"
              data-testid="kitchen-segment-ready"
            />

            {/* Center text */}
            <text
              x="100"
              y="96"
              textAnchor="middle"
              fontSize="28"
              fontWeight="700"
              fill="var(--krona-text-primary, #1F2937)"
              data-testid="kitchen-in-progress-count"
            >
              {inProgress}
            </text>
            <text
              x="100"
              y="118"
              textAnchor="middle"
              fontSize="12"
              fill="var(--krona-text-secondary, #6B7280)"
              data-testid="kitchen-in-progress-label"
            >
              {t('dashboard.charts.kitchenInProgress')}
            </text>
          </svg>
        </div>

        {/* Legend */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            gap: '20px',
            width: '100%',
            flexWrap: 'wrap',
            fontSize: '13px',
          }}
          data-testid="kitchen-status-legend"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                backgroundColor: 'var(--krona-color-gold, #E4B56C)',
              }}
            />
            <span style={{ color: 'var(--krona-text-secondary, #6B7280)' }}>
              {t('dashboard.charts.kitchenNew')}
            </span>
            <span style={{ fontWeight: 600, color: 'var(--krona-text-primary, #1F2937)' }}>
              {newCount}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                backgroundColor: 'var(--krona-accent, #1B4D3E)',
              }}
            />
            <span style={{ color: 'var(--krona-text-secondary, #6B7280)' }}>
              {t('dashboard.charts.kitchenPreparing')}
            </span>
            <span style={{ fontWeight: 600, color: 'var(--krona-text-primary, #1F2937)' }}>
              {preparingCount}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                backgroundColor: 'var(--krona-color-success, #22C55E)',
              }}
            />
            <span style={{ color: 'var(--krona-text-secondary, #6B7280)' }}>
              {t('dashboard.charts.kitchenReady')}
            </span>
            <span style={{ fontWeight: 600, color: 'var(--krona-text-primary, #1F2937)' }}>
              {readyCount}
            </span>
          </div>
        </div>
      </div>
    </Card>
  );
}

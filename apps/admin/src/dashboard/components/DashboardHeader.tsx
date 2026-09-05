import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Select, type SelectOption } from '@krona/ui';
import { useAuthSafe } from '../../auth/index.js';
import type { BranchOption, PeriodOption } from '../types.js';

export interface DashboardHeaderProps {
  period: PeriodOption;
  branch: BranchOption;
  onPeriodChange: (period: PeriodOption) => void;
  onBranchChange: (branch: BranchOption) => void;
  className?: string;
}

export function DashboardHeader({
  period,
  branch,
  onPeriodChange,
  onBranchChange,
  className = '',
}: DashboardHeaderProps): React.JSX.Element {
  const { t, i18n } = useTranslation('common');
  const auth = useAuthSafe();
  const user = auth?.user;

  const currentHour = new Date().getHours();
  const greetingKey = useMemo(() => {
    if (currentHour >= 5 && currentHour < 12) {
      return 'dashboard.greeting.morning';
    }
    if (currentHour >= 12 && currentHour < 18) {
      return 'dashboard.greeting.afternoon';
    }
    return 'dashboard.greeting.evening';
  }, [currentHour]);

  const activeLocale = i18n.language || 'ru';

  const { fullDateStr, shortDateStr } = useMemo(() => {
    const now = new Date();
    try {
      const full = new Intl.DateTimeFormat(activeLocale, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(now);

      const short = new Intl.DateTimeFormat(activeLocale, {
        day: 'numeric',
        month: 'long',
      }).format(now);

      return { fullDateStr: full, shortDateStr: short };
    } catch {
      return { fullDateStr: '2026-09-04', shortDateStr: '09-04' };
    }
  }, [activeLocale]);

  // Derive first name or display name without hardcoded strings
  const displayName = useMemo(() => {
    if (user?.name) {
      return user.name.split(' ')[0] ?? user.name;
    }
    return t('app.user.name').split(' ')[0] ?? t('app.user.name');
  }, [user?.name, t]);

  const greetingTitle = t(greetingKey, { name: displayName });
  const greetingSubtitle = t('dashboard.greeting.subtitle', { date: fullDateStr });

  const periodOptions: SelectOption[] = useMemo(
    () => [
      {
        value: 'today',
        label: t('dashboard.period.today', { date: shortDateStr }),
      },
      {
        value: 'week',
        label: t('dashboard.period.week'),
      },
      {
        value: 'month',
        label: t('dashboard.period.month'),
      },
    ],
    [t, shortDateStr],
  );

  const branchOptions: SelectOption[] = useMemo(
    () => [
      {
        value: 'all',
        label: t('dashboard.branch.all'),
      },
      {
        value: 'gorsky',
        label: t('dashboard.branch.gorsky'),
      },
      {
        value: 'krasny',
        label: t('dashboard.branch.krasny'),
      },
    ],
    [t],
  );

  return (
    <div
      className={`krona-dashboard-header ${className}`.trim()}
      data-testid="dashboard-header"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        marginBottom: '24px',
      }}
    >
      <div>
        <h1
          style={{
            margin: 0,
            fontSize: '24px',
            fontWeight: 700,
            color: 'var(--krona-text-primary, #1F2937)',
            lineHeight: 1.25,
          }}
          data-testid="dashboard-greeting-title"
        >
          {greetingTitle}
        </h1>
        <p
          style={{
            margin: '4px 0 0 0',
            fontSize: '14px',
            color: 'var(--krona-text-secondary, #6B7280)',
          }}
          data-testid="dashboard-greeting-subtitle"
        >
          {greetingSubtitle}
        </p>
      </div>

      {/* Filter selectors toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
        }}
        data-testid="dashboard-filters-toolbar"
      >
        {/* Period selector */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            background: 'var(--krona-bg-surface, #FFFFFF)',
            border: '1px solid var(--krona-border, #E5E7EB)',
            borderRadius: '6px',
            padding: '2px 8px',
          }}
          data-testid="dashboard-period-selector-wrapper"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--krona-text-secondary, #6B7280)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          <Select
            options={periodOptions}
            value={period}
            onChange={(e) => onPeriodChange(e.target.value as PeriodOption)}
            aria-label={t('dashboard.period.today', { date: '' })}
            data-testid="dashboard-period-select"
            style={{
              border: 'none',
              background: 'transparent',
              padding: '4px 24px 4px 4px',
              fontSize: '13px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          />
        </div>

        {/* Branch selector */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            background: 'var(--krona-bg-surface, #FFFFFF)',
            border: '1px solid var(--krona-border, #E5E7EB)',
            borderRadius: '6px',
            padding: '2px 8px',
          }}
          data-testid="dashboard-branch-selector-wrapper"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--krona-text-secondary, #6B7280)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
            <circle cx="12" cy="10" r="3" />
          </svg>
          <Select
            options={branchOptions}
            value={branch}
            onChange={(e) => onBranchChange(e.target.value as BranchOption)}
            aria-label={t('dashboard.branch.all')}
            data-testid="dashboard-branch-select"
            style={{
              border: 'none',
              background: 'transparent',
              padding: '4px 24px 4px 4px',
              fontSize: '13px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          />
        </div>
      </div>
    </div>
  );
}

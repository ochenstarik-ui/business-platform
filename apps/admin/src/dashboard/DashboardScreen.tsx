import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorState, LoadingState } from '@krona/ui';
import type { RouteId } from '../types/navigation.js';
import { defaultDashboardService, type DashboardServiceInterface } from './dashboard-service.js';
import type { BranchOption, DashboardData, PeriodOption } from './types.js';
import { DashboardHeader } from './components/DashboardHeader.js';
import { KpiRow } from './components/KpiRow.js';
import { RevenueChartSlot } from './components/RevenueChartSlot.js';
import { KitchenStatusSlot } from './components/KitchenStatusSlot.js';
import { RecentOrdersCard } from './components/RecentOrdersCard.js';
import { QuickActionsCard } from './components/QuickActionsCard.js';
import { BranchMetricsCard } from './components/BranchMetricsCard.js';
import { NotificationsCard } from './components/NotificationsCard.js';

export interface DashboardScreenProps {
  onNavigate?: ((route: RouteId) => void) | undefined;
  dashboardService?: DashboardServiceInterface | undefined;
  initialData?: DashboardData | undefined;
  className?: string;
}

export function DashboardScreen({
  onNavigate,
  dashboardService = defaultDashboardService,
  initialData,
  className = '',
}: DashboardScreenProps): React.JSX.Element {
  const { t } = useTranslation('common');

  const [period, setPeriod] = useState<PeriodOption>(initialData?.period ?? 'today');
  const [branch, setBranch] = useState<BranchOption>(initialData?.branch ?? 'all');
  const [data, setData] = useState<DashboardData | null>(initialData ?? null);
  const [isLoading, setIsLoading] = useState<boolean>(!initialData);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(
    async (targetPeriod: PeriodOption, targetBranch: BranchOption) => {
      setIsLoading(true);
      setError(null);

      try {
        const result = await dashboardService.getDashboardData({
          period: targetPeriod,
          branch: targetBranch,
        });
        setData(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : t('dashboard.states.error');
        setError(message);
      } finally {
        setIsLoading(false);
      }
    },
    [dashboardService, t],
  );

  useEffect(() => {
    // If initialData matches current filters and already set, avoid redundant fetch on mount
    if (initialData && data === initialData && period === initialData.period && branch === initialData.branch) {
      return;
    }
    void loadData(period, branch);
  }, [loadData, period, branch, initialData]);

  const handlePeriodChange = (newPeriod: PeriodOption) => {
    setPeriod(newPeriod);
  };

  const handleBranchChange = (newBranch: BranchOption) => {
    setBranch(newBranch);
  };

  const handleRetry = () => {
    void loadData(period, branch);
  };

  if (error) {
    return (
      <div
        className={`krona-route-view krona-dashboard-container ${className}`.trim()}
        data-testid="dashboard-screen-container"
        style={{
          padding: '24px',
          maxWidth: '1280px',
          margin: '0 auto',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        <DashboardHeader
          period={period}
          branch={branch}
          onPeriodChange={handlePeriodChange}
          onBranchChange={handleBranchChange}
        />
        <div style={{ marginTop: '32px' }} data-testid="dashboard-error-wrapper">
          <ErrorState
            title={t('dashboard.states.error')}
            message={error}
            onRetry={handleRetry}
            retryLabel={t('dashboard.states.retry')}
          />
        </div>
      </div>
    );
  }

  if (isLoading && !data) {
    return (
      <div
        className={`krona-route-view krona-dashboard-container ${className}`.trim()}
        data-testid="dashboard-screen-container"
        style={{
          padding: '24px',
          maxWidth: '1280px',
          margin: '0 auto',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        <DashboardHeader
          period={period}
          branch={branch}
          onPeriodChange={handlePeriodChange}
          onBranchChange={handleBranchChange}
        />
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: '300px',
          }}
          data-testid="dashboard-loading-wrapper"
        >
          <LoadingState message={t('dashboard.states.loading')} size="lg" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div
        className={`krona-route-view krona-dashboard-container ${className}`.trim()}
        data-testid="dashboard-screen-container"
        style={{
          padding: '24px',
          maxWidth: '1280px',
          margin: '0 auto',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        <DashboardHeader
          period={period}
          branch={branch}
          onPeriodChange={handlePeriodChange}
          onBranchChange={handleBranchChange}
        />
        <div style={{ padding: '32px', textAlign: 'center' }} data-testid="dashboard-empty-wrapper">
          <p style={{ color: 'var(--krona-text-secondary, #6B7280)' }}>
            {t('dashboard.states.empty')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`krona-route-view krona-dashboard-container ${className}`.trim()}
      data-testid="dashboard-screen-container"
      style={{
        padding: '24px',
        maxWidth: '1280px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
      }}
    >
      {/* Header with greeting and period/branch filters */}
      <DashboardHeader
        period={period}
        branch={branch}
        onPeriodChange={handlePeriodChange}
        onBranchChange={handleBranchChange}
      />

      {/* Row 1: KPI Metrics (4 cards) */}
      <KpiRow kpis={data.kpis} />

      {/* Row 2: Revenue and Orders Chart */}
      <RevenueChartSlot data={data.hourlyRevenue} />

      {/* Row 3: Recent Orders and Kitchen Status */}
      <div
        className="krona-dashboard-middle-row"
        data-testid="dashboard-middle-row"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          gap: '24px',
          alignItems: 'start',
        }}
      >
        <RecentOrdersCard orders={data.recentOrders} onNavigate={onNavigate} />
        <KitchenStatusSlot kitchenStatus={data.kitchenStatus} />
      </div>

      {/* Row 4: Quick Actions (4 tiles) */}
      <QuickActionsCard onNavigate={onNavigate} />

      {/* Row 5: Branch Metrics and Notifications */}
      <div
        className="krona-dashboard-bottom-row"
        data-testid="dashboard-bottom-row"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: '24px',
          alignItems: 'start',
        }}
      >
        <BranchMetricsCard metrics={data.branchMetrics} />
        <NotificationsCard notifications={data.notifications} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

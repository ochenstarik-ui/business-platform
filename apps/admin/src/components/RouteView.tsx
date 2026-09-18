import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, EmptyState } from '@krona/ui';
import type { CRMService } from '@krona/contracts';
import type { RouteId } from '../types/navigation.js';
import { ContactsScreen } from '../crm/ContactsScreen.js';
import { ProfileSettingsScreen } from '../settings/index.js';
import type { SettingsClientInterface } from '../settings/index.js';
import { DashboardScreen, type DashboardServiceInterface } from '../dashboard/index.js';

import { CompaniesScreen } from '../crm/CompaniesScreen.js';
import type { CompaniesApiClient } from '../crm/companies-api-client.js';
import type { ContactsApiClient } from '../crm/contacts-api-client.js';
import { OrdersScreen } from '../orders/OrdersScreen.js';
import type { OrdersApiClient, OrdersServiceInterface } from '../orders/index.js';
import { MembersScreen, type MembersApiClient } from '../team/index.js';
import { ModulesScreen, type ModulesApiClient } from '../modules/index.js';
import { ModuleSettingsScreen, type ModuleSettingsApiClient } from '../module-settings/index.js';
import { DirectoriesScreen, type DirectoriesApiClient } from '../directories/index.js';
import { FieldsScreen, type FieldsApiClient } from '../fields/index.js';
import { RecordsScreen, type RecordsApiClient } from '../records/index.js';
import { isDemoMode } from '../demo/index.js';

export interface RouteViewProps {
  activeRoute: RouteId;
  onNavigate?: ((route: RouteId) => void) | undefined;
  crmService?: CRMService | ContactsApiClient | undefined;
  companiesService?: CompaniesApiClient | undefined;
  settingsClient?: SettingsClientInterface | undefined;
  dashboardService?: DashboardServiceInterface | undefined;
  ordersService?: OrdersApiClient | OrdersServiceInterface | undefined;
  membersService?: MembersApiClient | undefined;
  modulesService?: ModulesApiClient | undefined;
  moduleSettingsService?: ModuleSettingsApiClient | undefined;
  directoriesService?: DirectoriesApiClient | undefined;
  fieldsService?: FieldsApiClient | undefined;
  recordsService?: RecordsApiClient | undefined;
  className?: string | undefined;
}

export function RouteView({
  activeRoute,
  onNavigate,
  crmService,
  companiesService,
  settingsClient,
  dashboardService,
  ordersService,
  membersService,
  modulesService,
  moduleSettingsService,
  directoriesService,
  fieldsService,
  recordsService,
  className = '',
}: RouteViewProps): React.JSX.Element {
  const { t } = useTranslation(['navigation', 'common']);

  if (activeRoute === 'dashboard') {
    return (
      <DashboardScreen
        onNavigate={onNavigate}
        dashboardService={dashboardService}
        className={className}
      />
    );
  }

  if (activeRoute === 'crm' || activeRoute === 'contacts') {
    return (
      <ContactsScreen
        crmService={crmService}
        className={className}
      />
    );
  }

  if (activeRoute === 'companies') {
    return (
      <CompaniesScreen
        companiesService={companiesService}
        className={className}
      />
    );
  }

  if (activeRoute === 'orders') {
    if (ordersService || isDemoMode()) {
      return (
        <OrdersScreen
          ordersService={ordersService}
          className={className}
        />
      );
    }
  }

  if (activeRoute === 'team') {
    return (
      <MembersScreen
        membersService={membersService}
        className={className}
      />
    );
  }

  if (activeRoute === 'modules') {
    return (
      <ModulesScreen
        modulesService={modulesService}
        className={className}
      />
    );
  }

  if (activeRoute === 'module-settings') {
    return (
      <ModuleSettingsScreen
        modulesService={modulesService}
        settingsService={moduleSettingsService}
        className={className}
      />
    );
  }

  if (activeRoute === 'directories') {
    return (
      <DirectoriesScreen
        directoriesService={directoriesService}
        className={className}
      />
    );
  }

  if (activeRoute === 'fields') {
    return (
      <FieldsScreen
        fieldsService={fieldsService}
        className={className}
      />
    );
  }

  if (activeRoute === 'records') {
    return (
      <RecordsScreen
        recordsService={recordsService}
        className={className}
      />
    );
  }

  if (activeRoute === 'settings' || activeRoute === 'settings/profile') {
    return (
      <ProfileSettingsScreen
        settingsClient={settingsClient}
        className={className}
      />
    );
  }

  const routeTitle = t(`navigation:${activeRoute}`);
  const emptyTitle = t('common:app.empty.title');
  const emptyDescription = t('common:app.empty.description');
  const emptyActionLabel = t('common:app.empty.action');

  return (
    <div
      className={`krona-route-view ${className}`.trim()}
      data-testid="route-view-container"
      style={{
        padding: '24px',
        maxWidth: '1200px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <Card
        header={
          <div
            style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--krona-border, #D8D5CB)',
            }}
          >
            <h2
              data-testid="route-card-title"
              style={{
                margin: 0,
                fontSize: '16px',
                fontWeight: 600,
                color: 'var(--krona-text-primary, #252824)',
              }}
            >
              {routeTitle}
            </h2>
          </div>
        }
      >
        <div style={{ padding: '32px 20px' }}>
          <EmptyState
            title={emptyTitle}
            description={emptyDescription}
            action={
              onNavigate ? (
                <Button
                  variant="secondary"
                  data-testid="route-empty-action-btn"
                  onClick={() => onNavigate('dashboard')}
                >
                  {emptyActionLabel}
                </Button>
              ) : undefined
            }
          />
        </div>
      </Card>
    </div>
  );
}

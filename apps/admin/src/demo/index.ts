import { i18n } from '@krona/config/i18n';
import type { AuthClientInterface, AuthCredentials, AuthTokens, DomainLookupResult, SessionUser } from '../auth/types.js';

// Register locale strings for demo mode and additional routes in ru/en pairs
if (i18n) {
  if (
    typeof (i18n as unknown as { addResourceBundle?: (...args: unknown[]) => unknown })
      .addResourceBundle === 'function'
  ) {
    i18n.addResourceBundle(
      'ru',
      'common',
      { auth: { demoLogin: 'Демо-вход' }, app: { search: 'Поиск по системе…', notifications: 'Уведомления', locationName: 'Суши & Пицца', promo: 'Вкус в каждой детали', slogan: 'Один продукт. Любой бизнес. Больше возможностей.', brandSlogan: 'Идеи превращаются в развитие.' } },
      true,
      true,
    );
    i18n.addResourceBundle(
      'en',
      'common',
      { auth: { demoLogin: 'Demo Login' }, app: { search: 'Search the system…', notifications: 'Notifications', locationName: 'Sushi & Pizza', promo: 'Taste in every detail', slogan: 'One product. Any business. More possibilities.', brandSlogan: 'Ideas turn into growth.' } },
      true,
      true,
    );
    i18n.addResourceBundle(
      'ru',
      'navigation',
      {
        contacts: 'Контакты',
        companies: 'Компании',
        dashboard: 'Главная',
        orders: 'Продажи',
        team: 'Сотрудники',
        inventory: 'Склад',
        documents: 'Документы',
        finance: 'Финансы',
        tasks: 'Задачи',
        marketing: 'Маркетинг',
        analytics: 'Аналитика',
        site: 'Сайт',
        aiTeam: 'AI-команда',
        settings: 'Настройки',
        'settings/profile': 'Профиль',
        modules: 'Модули',
        moduleSettings: 'Настройки модулей',
        'module-settings': 'Настройки модулей',
        directories: 'Справочники',
        fields: 'Поля',
        records: 'Записи',
      },
      true,
      true,
    );
    i18n.addResourceBundle(
      'en',
      'navigation',
      {
        contacts: 'Contacts',
        companies: 'Companies',
        dashboard: 'Home',
        orders: 'Sales',
        team: 'Team',
        inventory: 'Inventory',
        documents: 'Documents',
        finance: 'Finance',
        tasks: 'Tasks',
        marketing: 'Marketing',
        analytics: 'Analytics',
        site: 'Website',
        aiTeam: 'AI team',
        settings: 'Settings',
        'settings/profile': 'Profile',
        modules: 'Modules',
        moduleSettings: 'Module settings',
        'module-settings': 'Module settings',
        directories: 'Directories',
        fields: 'Fields',
        records: 'Records',
      },
      true,
      true,
    );
  }
  if (typeof i18n.addResource === 'function') {
    i18n.addResource('ru', 'common', 'auth.demoLogin', 'Демо-вход');
    i18n.addResource('en', 'common', 'auth.demoLogin', 'Demo Login');
    i18n.addResource('ru', 'navigation', 'contacts', 'Контакты');
    i18n.addResource('en', 'navigation', 'contacts', 'Contacts');
    i18n.addResource('ru', 'navigation', 'companies', 'Компании');
    i18n.addResource('en', 'navigation', 'companies', 'Companies');
    i18n.addResource('ru', 'navigation', 'settings/profile', 'Профиль');
    i18n.addResource('en', 'navigation', 'settings/profile', 'Profile');
  }
}

export const DEMO_USER: SessionUser = {
  id: '01JDEMO0000000000000000001',
  email: 'demo@krona.local',
  name: 'Demo User',
  role: 'admin',
  tenantId: '01JDEMO0000000000000000000',
  permissions: ['*'],
};

export const DEMO_TOKENS: AuthTokens = {
  accessToken: 'demo-access-token',
  refreshToken: 'demo-refresh-token',
  accessExpiresAt: 1893456000000,
  refreshExpiresAt: 1924992000000,
};

let _demoModeOverride: boolean | null = null;

export function isDemoMode(): boolean {
  if (_demoModeOverride !== null) {
    return _demoModeOverride;
  }

  // Vite / ESM env
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    if (metaEnv) {
      const v = metaEnv['VITE_DEMO'];
      if (v === '1' || v === 'true' || metaEnv['MODE'] === 'demo') {
        return true;
      }
      if (v === '0' || v === 'false') {
        return false;
      }
    }
  } catch {
    // import.meta.env not available
  }

  // Node / Process env
  try {
    const proc = typeof process !== 'undefined' ? process : undefined;
    if (proc?.env) {
      const v = proc.env['VITE_DEMO'];
      if (v === '1' || v === 'true' || proc.env['MODE'] === 'demo') {
        return true;
      }
      if (v === '0' || v === 'false') {
        return false;
      }
    }
  } catch {
    // process.env not available
  }

  // Browser globals, query params, local storage
  if (typeof window !== 'undefined') {
    const win = window as unknown as {
      __KRONA_DEMO__?: boolean;
      location?: Location;
      localStorage?: Storage;
    };
    if (win.__KRONA_DEMO__ !== undefined) {
      return win.__KRONA_DEMO__;
    }
    try {
      if (win.location?.search && new URLSearchParams(win.location.search).get('demo') === '1') {
        return true;
      }
      if (win.location?.hash && (win.location.hash.includes('demo=1') || win.location.hash.includes('?demo=1'))) {
        return true;
      }
    } catch {
      // location access failed
    }
    try {
      if (win.localStorage && win.localStorage.getItem('krona_demo') === '1') {
        return true;
      }
    } catch {
      // localStorage access failed
    }
  }

  return false;
}

export function setDemoMode(enabled?: boolean): void {
  _demoModeOverride = enabled ?? true;
  if (typeof window !== 'undefined') {
    (window as unknown as { __KRONA_DEMO__?: boolean }).__KRONA_DEMO__ = _demoModeOverride;
    try {
      if (_demoModeOverride) {
        window.localStorage?.setItem('krona_demo', '1');
      } else {
        window.localStorage?.removeItem('krona_demo');
      }
    } catch {
      // ignore storage errors
    }
  }
}

export function resetDemoMode(): void {
  _demoModeOverride = null;
  if (typeof window !== 'undefined') {
    delete (window as unknown as { __KRONA_DEMO__?: boolean }).__KRONA_DEMO__;
    try {
      window.localStorage?.removeItem('krona_demo');
    } catch {
      // ignore storage errors
    }
  }
}

export function getDemoUser(): SessionUser {
  return { ...DEMO_USER };
}

export function getDemoTokens(): AuthTokens {
  return { ...DEMO_TOKENS };
}

export class DemoAuthClient implements AuthClientInterface {
  async lookupDomain(domain: string): Promise<DomainLookupResult> {
    const trimmed = (domain ?? '').trim();
    return {
      domain: trimmed || 'demo',
      tenantName: 'Demo Organization',
    };
  }

  async login(): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(_credentials: AuthCredentials): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(_email: string, _password: string): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(
    _domain: string,
    _email: string,
    _password: string,
  ): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(
    _emailOrCredentials?: string | AuthCredentials,
    _maybePassword?: string,
    _password?: string,
  ): Promise<{ user: SessionUser; tokens: AuthTokens }> {
    return {
      user: getDemoUser(),
      tokens: getDemoTokens(),
    };
  }

  async refresh(_refreshToken?: string): Promise<AuthTokens> {
    return getDemoTokens();
  }

  async logout(_accessToken?: string): Promise<void> {
    return Promise.resolve();
  }

  async getContext(_accessToken?: string): Promise<SessionUser> {
    return getDemoUser();
  }
}

export const defaultDemoAuthClient = new DemoAuthClient();

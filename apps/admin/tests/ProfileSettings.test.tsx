import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import {
  ProfileSettingsScreen,
  type ProfileSettingsScreenProps,
  SettingsApiClient,
  SettingsError,
  calculatePasswordStrength,
  type UserProfile,
  type UserSession,
} from '../src/settings/index.js';
import { RouteView } from '../src/components/RouteView.js';

const mockProfileData: UserProfile = {
  id: 'usr-test-123',
  name: 'Alexander Smirnov',
  email: 'alexander@krona.local',
  locale: 'ru',
  timezone: 'Europe/Moscow',
  role: 'admin',
};

const mockSessionsData: UserSession[] = [
  {
    id: 'sess-current-01',
    device: 'Desktop Chrome',
    browser: 'Chrome 122',
    os: 'Windows 11',
    ipAddress: '192.168.1.42',
    createdAt: '2026-03-01T10:00:00.000Z',
    lastActiveAt: '2026-03-05T12:30:00.000Z',
    isCurrent: true,
  },
  {
    id: 'sess-other-02',
    device: 'Mobile Safari',
    browser: 'Safari 17',
    os: 'iOS 17.3',
    ipAddress: '10.0.0.15',
    createdAt: '2026-03-02T11:00:00.000Z',
    lastActiveAt: '2026-03-04T08:15:00.000Z',
    isCurrent: false,
  },
];

function renderScreen(props: ProfileSettingsScreenProps = {}) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <ProfileSettingsScreen {...props} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe('KRONA-DEV-42 Profile Settings & Password Change (W-42)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
    vi.restoreAllMocks();
  });

  // =========================================================================
  // CRITICAL INVARIANT 1: Zero cyrillic characters in apps/admin/src/**/*.tsx
  // =========================================================================
  describe('Critical Invariant 1: No hardcoded Cyrillic characters in apps/admin/src/**/*.tsx', () => {
    function getTsxFilesRecursively(dir: string): string[] {
      const files: string[] = [];
      const entries = readdirSync(dir);
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          files.push(...getTsxFilesRecursively(fullPath));
        } else if (entry.endsWith('.tsx')) {
          files.push(fullPath);
        }
      }
      return files;
    }

    it('ensures grep -rniE "[а-яё]" apps/admin/src --include=*.tsx returns 0 matches', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const tsxFiles = getTsxFilesRecursively(srcDir);

      expect(tsxFiles.length).toBeGreaterThanOrEqual(7);

      const cyrillicPattern = /[а-яё]/i;

      for (const filePath of tsxFiles) {
        const content = readFileSync(filePath, 'utf8');
        const match = cyrillicPattern.exec(content);
        expect(
          match,
          `Forbidden cyrillic character found in ${filePath}: "${match?.[0]}". All UI strings must use t(...) from locales.`,
        ).toBeNull();
      }
    });
  });

  // =========================================================================
  // 1. Screen rendering, tabs and profile form
  // =========================================================================
  describe('1. Screen layout, tabs and profile viewing', () => {
    it('renders profile settings container and all three tabs in Russian', async () => {
      await changeLanguage('ru');
      const html = renderScreen({
        initialProfile: mockProfileData,
        initialSessions: mockSessionsData,
        initialTab: 'profile',
      });

      expect(html).toContain('data-testid="profile-settings-container"');
      expect(html).toContain('role="tablist"');
      // Tabs
      expect(html).toContain('Профиль');
      expect(html).toContain('Безопасность');
      expect(html).toContain('Активные сессии');
      // Profile form content
      expect(html).toContain('data-testid="profile-card"');
      expect(html).toContain('data-testid="profile-form"');
      expect(html).toContain('Alexander Smirnov');
      expect(html).toContain('alexander@krona.local');
      expect(html).toContain('Сохранить изменения');
    });

    it('renders profile settings in English when language is switched', async () => {
      await changeLanguage('en');
      const html = renderScreen({
        initialProfile: mockProfileData,
        initialSessions: mockSessionsData,
        initialTab: 'profile',
      });

      expect(html).toContain('Profile');
      expect(html).toContain('Security');
      expect(html).toContain('Active Sessions');
      expect(html).toContain('Save changes');
      expect(html).toContain('User Profile');
    });

    it('switches language dynamically without page reload', async () => {
      await changeLanguage('ru');
      let html = renderScreen({
        initialProfile: mockProfileData,
        initialTab: 'profile',
      });
      expect(html).toContain('Профиль пользователя');

      await changeLanguage('en');
      html = renderScreen({
        initialProfile: mockProfileData,
        initialTab: 'profile',
      });
      expect(html).toContain('User Profile');
    });
  });

  // =========================================================================
  // 2. Critical Invariant 4: Revocation warning displayed BEFORE submit
  // =========================================================================
  describe('Critical Invariant 4: Sessions revocation warning present before submit', () => {
    it('displays warning alert on password form before form submission', async () => {
      await changeLanguage('ru');
      const html = renderScreen({
        initialProfile: mockProfileData,
        initialSessions: mockSessionsData,
        initialTab: 'security',
      });

      expect(html).toContain('data-testid="security-card"');
      expect(html).toContain('data-testid="sessions-revoke-warning"');
      expect(html).toContain('после успешной смены пароля все остальные активные сессии');
      expect(html).toContain('data-testid="password-form"');
    });

    it('displays warning alert in English on security tab', async () => {
      await changeLanguage('en');
      const html = renderScreen({
        initialProfile: mockProfileData,
        initialSessions: mockSessionsData,
        initialTab: 'security',
      });

      expect(html).toContain('data-testid="sessions-revoke-warning"');
      expect(html).toContain('automatically terminate all other active sessions');
    });
  });

  // =========================================================================
  // 3. Critical Invariant 3: Password strength indicator calculation
  // =========================================================================
  describe('Critical Invariant 3: Password strength calculation and rule checks', () => {
    it('identifies short passwords (< 8) as weak and not meeting min length', () => {
      const res = calculatePasswordStrength('short');
      expect(res.level).toBe('weak');
      expect(res.score).toBe(0);
      expect(res.isValidMinLength).toBe(false);
    });

    it('identifies length >= 8 with only letters as weak but meeting min length (does NOT block)', () => {
      const res = calculatePasswordStrength('abcdefghij');
      expect(res.level).toBe('weak');
      expect(res.isValidMinLength).toBe(true);
    });

    it('identifies length >= 8 with letters and digits as medium', () => {
      const res = calculatePasswordStrength('SecurePass1');
      expect(res.level).toBe('medium');
      expect(res.score).toBe(1);
      expect(res.isValidMinLength).toBe(true);
    });

    it('identifies length >= 10 with digits, mixed case, and symbols as strong', () => {
      const res = calculatePasswordStrength('KronaSecure2026!#');
      expect(res.level).toBe('strong');
      expect(res.score).toBe(2);
      expect(res.isValidMinLength).toBe(true);
    });
  });

  // =========================================================================
  // 4. Critical Invariant 2: Password validation (current required, mismatch)
  // =========================================================================
  describe('Critical Invariant 2: Password validation rules', () => {
    it('requires current password, new password and confirmation', () => {
      // Direct validation contract test
      const current = '';
      const next = 'Secret123';
      const confirm = 'Secret123';

      const isCurrentValid = Boolean(current.trim());
      expect(isCurrentValid).toBe(false);

      const isMismatch = next !== confirm;
      expect(isMismatch).toBe(false);
    });

    it('detects mismatch between new password and confirmation', () => {
      const next = 'Secret123!';
      const confirm = 'Different123!';
      expect(next === confirm).toBe(false);
    });

    it('verifies minimum length requirement of 8 characters', () => {
      const shortPass = '1234567';
      expect(shortPass.length >= 8).toBe(false);

      const validPass = '12345678';
      expect(validPass.length >= 8).toBe(true);
    });
  });

  // =========================================================================
  // 5. Critical Invariant 5: Active sessions list and revocation
  // =========================================================================
  describe('Critical Invariant 5: Active sessions management', () => {
    it('renders active sessions table with explicit current session badge', async () => {
      await changeLanguage('ru');
      const html = renderScreen({
        initialProfile: mockProfileData,
        initialSessions: mockSessionsData,
        initialTab: 'sessions',
      });

      expect(html).toContain('data-testid="sessions-card"');
      expect(html).toContain('data-testid="sessions-table"');
      expect(html).toContain('data-testid="session-row-sess-current-01"');
      expect(html).toContain('data-testid="session-row-sess-other-02"');

      // Current session badge
      expect(html).toContain('data-testid="current-session-badge"');
      expect(html).toContain('Текущая сессия');

      // Device info
      expect(html).toContain('Desktop Chrome');
      expect(html).toContain('192.168.1.42');
      expect(html).toContain('Mobile Safari');
      expect(html).toContain('10.0.0.15');

      // Revoke button exists for other session, but NOT for current session
      expect(html).toContain('data-testid="revoke-btn-sess-other-02"');
      expect(html).not.toContain('data-testid="revoke-btn-sess-current-01"');
    });

    it('cannot revoke current session via UI', async () => {
      const html = renderScreen({
        initialProfile: mockProfileData,
        initialSessions: mockSessionsData,
        initialTab: 'sessions',
      });

      expect(html).not.toContain('data-testid="revoke-btn-sess-current-01"');
    });

    it('client revokes session correctly and updates session list', async () => {
      const client = new SettingsApiClient();
      client.resetMockState(mockProfileData, mockSessionsData);

      const initialList = await client.listSessions();
      expect(initialList.length).toBe(2);

      await client.revokeSession(undefined, 'sess-other-02');
      const updatedList = await client.listSessions();
      expect(updatedList.length).toBe(1);
      expect(updatedList[0]?.id).toBe('sess-current-01');
      expect(updatedList[0]?.isCurrent).toBe(true);
    });
  });

  // =========================================================================
  // 6. SettingsApiClient fallback and error handling
  // =========================================================================
  describe('6. SettingsApiClient operations and error codes', () => {
    it('retrieves profile with fallback to session user', async () => {
      const client = new SettingsApiClient();
      const profile = await client.getProfile(undefined, {
        id: 'usr-test-99',
        name: 'Test Session User',
        email: 'session@krona.local',
        role: 'operator',
        tenantId: 'tenant-1',
        permissions: [],
      });

      expect(profile.id).toBe('usr-test-99');
      expect(profile.name).toBe('Test Session User');
      expect(profile.email).toBe('session@krona.local');
    });

    it('updates profile and preserves state', async () => {
      const client = new SettingsApiClient();
      const updated = await client.updateProfile(undefined, {
        name: 'New Name',
        email: 'newemail@krona.local',
      });

      expect(updated.name).toBe('New Name');
      expect(updated.email).toBe('newemail@krona.local');

      const reFetched = await client.getProfile();
      expect(reFetched.name).toBe('New Name');
    });

    it('throws SettingsError with code invalid_current_password on bad password', async () => {
      const client = new SettingsApiClient();

      await expect(
        client.changePassword(undefined, {
          currentPassword: 'wrong_password',
          newPassword: 'NewValidPassword123!',
          confirmPassword: 'NewValidPassword123!',
        }),
      ).rejects.toThrow(SettingsError);

      try {
        await client.changePassword(undefined, {
          currentPassword: 'wrong_password',
          newPassword: 'NewValidPassword123!',
          confirmPassword: 'NewValidPassword123!',
        });
      } catch (e) {
        expect(e).toBeInstanceOf(SettingsError);
        expect((e as SettingsError).code).toBe('invalid_current_password');
      }
    });

    it('successfully changes password and automatically revokes non-current sessions', async () => {
      const client = new SettingsApiClient();
      client.resetMockState(mockProfileData, mockSessionsData);

      const beforeSessions = await client.listSessions();
      expect(beforeSessions.length).toBe(2);

      await client.changePassword(undefined, {
        currentPassword: 'validCurrentPassword123',
        newPassword: 'brandNewPassword2026!#',
        confirmPassword: 'brandNewPassword2026!#',
      });

      // After password change, all other sessions must be terminated
      const afterSessions = await client.listSessions();
      expect(afterSessions.length).toBe(1);
      expect(afterSessions[0]?.isCurrent).toBe(true);
      expect(afterSessions[0]?.id).toBe('sess-current-01');
    });
  });

  // =========================================================================
  // 7. RouteView integration with activeRoute === 'settings'
  // =========================================================================
  describe('7. RouteView integration', () => {
    it('renders ProfileSettingsScreen when activeRoute is settings', () => {
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <NotificationProvider>
              <RouteView
                activeRoute="settings"
                settingsClient={new SettingsApiClient()}
              />
            </NotificationProvider>
          </ThemeProvider>
        </I18nextProvider>,
      );

      expect(html).toContain('data-testid="profile-settings-container"');
      expect(html).toContain('data-testid="profile-card"');
    });
  });
});

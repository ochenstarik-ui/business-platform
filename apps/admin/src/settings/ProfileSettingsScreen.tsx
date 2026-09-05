import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Input,
  Select,
  Tabs,
  useNotifications,
  type SelectOption,
  type TabItem,
} from '@krona/ui';
import { changeLanguage, getCurrentLocale, type SupportedLocale } from '@krona/config/i18n';
import { useAuthSafe } from '../auth/index.js';
import {
  calculatePasswordStrength,
  defaultSettingsApiClient,
  SettingsError,
} from './settings-api-client.js';
import type {
  PasswordStrengthResult,
  SettingsClientInterface,
  UserProfile,
  UserSession,
} from './types.js';

export interface ProfileSettingsScreenProps {
  settingsClient?: SettingsClientInterface | undefined;
  initialProfile?: UserProfile | undefined;
  initialSessions?: UserSession[] | undefined;
  initialTab?: 'profile' | 'security' | 'sessions' | undefined;
  className?: string | undefined;
}

function useSafeNotifications() {
  try {
    return useNotifications();
  } catch {
    return null;
  }
}

const TIMEZONE_OPTIONS: readonly SelectOption[] = [
  { value: 'Europe/Moscow', label: 'Europe/Moscow (UTC+3)' },
  { value: 'UTC', label: 'UTC (UTC+0)' },
  { value: 'Europe/London', label: 'Europe/London (UTC+0)' },
  { value: 'Europe/Berlin', label: 'Europe/Berlin (UTC+1)' },
  { value: 'Europe/Kaliningrad', label: 'Europe/Kaliningrad (UTC+2)' },
  { value: 'Europe/Samara', label: 'Europe/Samara (UTC+4)' },
  { value: 'Asia/Yekaterinburg', label: 'Asia/Yekaterinburg (UTC+5)' },
  { value: 'Asia/Novosibirsk', label: 'Asia/Novosibirsk (UTC+7)' },
  { value: 'Asia/Krasnoyarsk', label: 'Asia/Krasnoyarsk (UTC+7)' },
  { value: 'Asia/Vladivostok', label: 'Asia/Vladivostok (UTC+10)' },
  { value: 'America/New_York', label: 'America/New York (UTC-5)' },
  { value: 'America/Los_Angeles', label: 'America/Los Angeles (UTC-8)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (UTC+4)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (UTC+9)' },
];

export function ProfileSettingsScreen({
  settingsClient = defaultSettingsApiClient,
  initialProfile,
  initialSessions,
  initialTab = 'profile',
  className = '',
}: ProfileSettingsScreenProps): React.JSX.Element {
  const { t } = useTranslation(['settings', 'common']);
  const auth = useAuthSafe();
  const notifications = useSafeNotifications();

  const [activeTab, setActiveTab] = useState<string>(initialTab);

  // Profile Form State
  const [profile, setProfile] = useState<UserProfile | null>(initialProfile ?? null);
  const [isProfileLoading, setIsProfileLoading] = useState<boolean>(!initialProfile);
  const [isProfileSaving, setIsProfileSaving] = useState<boolean>(false);
  const [profileName, setProfileName] = useState<string>(initialProfile?.name ?? '');
  const [profileEmail, setProfileEmail] = useState<string>(initialProfile?.email ?? '');
  const [profileLocale, setProfileLocale] = useState<string>(
    initialProfile?.locale ?? getCurrentLocale() ?? 'ru',
  );
  const [profileTimezone, setProfileTimezone] = useState<string>(
    initialProfile?.timezone ?? 'Europe/Moscow',
  );

  // Password Form State
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [passwordErrors, setPasswordErrors] = useState<{
    currentPassword?: string | undefined;
    newPassword?: string | undefined;
    confirmPassword?: string | undefined;
  }>({});
  const [isPasswordSubmitting, setIsPasswordSubmitting] = useState<boolean>(false);

  // Sessions State
  const [sessions, setSessions] = useState<UserSession[]>(initialSessions ?? []);
  const [isSessionsLoading, setIsSessionsLoading] = useState<boolean>(!initialSessions);
  const [revokingSession, setRevokingSession] = useState<UserSession | null>(null);
  const [isRevoking, setIsRevoking] = useState<boolean>(false);

  const token = auth?.tokens?.accessToken;
  const sessionUser = auth?.user;

  // Load Profile
  const loadProfile = useCallback(async () => {
    try {
      setIsProfileLoading(true);
      const data = await settingsClient.getProfile(token, sessionUser);
      setProfile(data);
      setProfileName(data.name);
      setProfileEmail(data.email);
      setProfileLocale(data.locale);
      setProfileTimezone(data.timezone);
    } catch {
      // Handled gracefully via fallback
    } finally {
      setIsProfileLoading(false);
    }
  }, [settingsClient, token, sessionUser]);

  // Load Sessions
  const loadSessions = useCallback(async () => {
    try {
      setIsSessionsLoading(true);
      const data = await settingsClient.listSessions(token);
      setSessions(data);
    } catch {
      // Handled gracefully via fallback
    } finally {
      setIsSessionsLoading(false);
    }
  }, [settingsClient, token]);

  useEffect(() => {
    if (!initialProfile) {
      void loadProfile();
    }
  }, [initialProfile, loadProfile]);

  useEffect(() => {
    if (!initialSessions) {
      void loadSessions();
    }
  }, [initialSessions, loadSessions]);

  // Handle Profile Submit
  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProfileSaving(true);
    try {
      const updated = await settingsClient.updateProfile(token, {
        name: profileName,
        email: profileEmail,
        locale: profileLocale,
        timezone: profileTimezone,
      });
      setProfile(updated);
      notifications?.notify.success(t('settings:profile.successNotification'));
    } catch (err) {
      const code = err instanceof SettingsError ? err.code : 'profile_update_failed';
      notifications?.notify.error(code);
    } finally {
      setIsProfileSaving(false);
    }
  };

  // Handle Locale Change with Immediate Application
  const handleLocaleChange = (newLocale: string) => {
    setProfileLocale(newLocale);
    void changeLanguage(newLocale as SupportedLocale);
  };

  // Calculate Password Strength
  const strength: PasswordStrengthResult = useMemo(() => {
    return calculatePasswordStrength(newPassword);
  }, [newPassword]);

  // Handle Password Submit
  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: {
      currentPassword?: string | undefined;
      newPassword?: string | undefined;
      confirmPassword?: string | undefined;
    } = {};

    if (!currentPassword.trim()) {
      nextErrors.currentPassword = t('settings:password.errors.currentRequired');
    }

    if (!newPassword) {
      nextErrors.newPassword = t('settings:password.errors.newRequired');
    } else if (newPassword.length < 8) {
      nextErrors.newPassword = t('settings:password.errors.minLength');
    }

    if (!confirmPassword) {
      nextErrors.confirmPassword = t('settings:password.errors.confirmRequired');
    } else if (newPassword !== confirmPassword) {
      nextErrors.confirmPassword = t('settings:password.errors.mismatch');
    }

    if (Object.keys(nextErrors).length > 0) {
      setPasswordErrors(nextErrors);
      return;
    }

    setPasswordErrors({});
    setIsPasswordSubmitting(true);

    try {
      await settingsClient.changePassword(token, {
        currentPassword,
        newPassword,
        confirmPassword,
      });

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordErrors({});
      notifications?.notify.success(t('settings:password.successNotification'));

      // Reload sessions since other sessions were revoked
      void loadSessions();
    } catch (err) {
      if (err instanceof SettingsError && err.code === 'invalid_current_password') {
        setPasswordErrors({
          currentPassword: t('settings:password.errors.invalidCurrent'),
        });
      } else {
        const code = err instanceof SettingsError ? err.code : 'password_change_failed';
        notifications?.notify.error(code);
      }
    } finally {
      setIsPasswordSubmitting(false);
    }
  };

  // Handle Revoke Session Confirmation
  const handleRevokeConfirm = async () => {
    if (!revokingSession) return;
    setIsRevoking(true);
    try {
      await settingsClient.revokeSession(token, revokingSession.id);
      setSessions((prev) => prev.filter((s) => s.id !== revokingSession.id));
      notifications?.notify.success(t('settings:sessions.revokeSuccessNotification'));
      setRevokingSession(null);
    } catch (err) {
      const code = err instanceof SettingsError ? err.code : 'session_revoke_failed';
      notifications?.notify.error(code);
    } finally {
      setIsRevoking(false);
    }
  };

  // Language Select Options
  const languageOptions: SelectOption[] = [
    { value: 'ru', label: t('settings:language.ru') },
    { value: 'en', label: t('settings:language.en') },
  ];

  const getStrengthVariant = (level: 'weak' | 'medium' | 'strong'): 'danger' | 'warning' | 'success' => {
    if (level === 'strong') return 'success';
    if (level === 'medium') return 'warning';
    return 'danger';
  };

  // Profile Tab Content
  const profileTabContent = (
    <Card
      data-testid="profile-card"
      header={
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--krona-border, #D8D5CB)' }}>
          <h2
            style={{
              margin: 0,
              fontSize: '18px',
              fontWeight: 600,
              color: 'var(--krona-text-primary, #252824)',
            }}
          >
            {t('settings:profile.title')}
          </h2>
          <p
            style={{
              margin: '4px 0 0 0',
              fontSize: '14px',
              color: 'var(--krona-text-secondary, #5C6057)',
            }}
          >
            {t('settings:profile.description')}
          </p>
        </div>
      }
    >
      <div style={{ padding: '24px 20px' }}>
        <form onSubmit={handleProfileSubmit} data-testid="profile-form">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '540px' }}>
            <Input
              id="profile-name-input"
              data-testid="profile-name-input"
              label={t('settings:profile.nameLabel')}
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              disabled={isProfileLoading || isProfileSaving}
              required
            />

            <Input
              id="profile-email-input"
              data-testid="profile-email-input"
              type="email"
              label={t('settings:profile.emailLabel')}
              value={profileEmail}
              onChange={(e) => setProfileEmail(e.target.value)}
              disabled={isProfileLoading || isProfileSaving}
              required
            />

            <Select
              id="profile-language-select"
              data-testid="profile-language-select"
              label={t('settings:profile.languageLabel')}
              value={profileLocale}
              onChange={(e) => handleLocaleChange(e.target.value)}
              options={languageOptions}
              disabled={isProfileLoading || isProfileSaving}
            />

            <Select
              id="profile-timezone-select"
              data-testid="profile-timezone-select"
              label={t('settings:profile.timezoneLabel')}
              value={profileTimezone}
              onChange={(e) => setProfileTimezone(e.target.value)}
              options={TIMEZONE_OPTIONS as unknown as SelectOption[]}
              disabled={isProfileLoading || isProfileSaving}
            />

            {profile?.role && (
              <Input
                id="profile-role-input"
                data-testid="profile-role-input"
                label={t('settings:profile.roleLabel')}
                value={profile.role}
                disabled
              />
            )}

            <div style={{ marginTop: '8px' }}>
              <Button
                type="submit"
                variant="primary"
                data-testid="profile-save-btn"
                loading={isProfileSaving}
                disabled={isProfileLoading || isProfileSaving}
              >
                {isProfileSaving ? t('settings:profile.saving') : t('settings:profile.saveButton')}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </Card>
  );

  // Security Tab Content
  const securityTabContent = (
    <Card
      data-testid="security-card"
      header={
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--krona-border, #D8D5CB)' }}>
          <h2
            style={{
              margin: 0,
              fontSize: '18px',
              fontWeight: 600,
              color: 'var(--krona-text-primary, #252824)',
            }}
          >
            {t('settings:password.title')}
          </h2>
          <p
            style={{
              margin: '4px 0 0 0',
              fontSize: '14px',
              color: 'var(--krona-text-secondary, #5C6057)',
            }}
          >
            {t('settings:password.description')}
          </p>
        </div>
      }
    >
      <div style={{ padding: '24px 20px' }}>
        <div style={{ maxWidth: '540px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Critical Invariant 4: Revocation warning displayed BEFORE submit */}
          <Alert
            severity="warning"
            data-testid="sessions-revoke-warning"
          >
            {t('settings:password.sessionsRevokeWarning')}
          </Alert>

          <form onSubmit={handlePasswordSubmit} data-testid="password-form" noValidate>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <Input
                id="current-password-input"
                data-testid="current-password-input"
                type="password"
                label={t('settings:password.currentLabel')}
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (passwordErrors.currentPassword) {
                    setPasswordErrors((prev) => ({ ...prev, currentPassword: undefined }));
                  }
                }}
                error={passwordErrors.currentPassword}
                disabled={isPasswordSubmitting}
                required
              />

              <div>
                <Input
                  id="new-password-input"
                  data-testid="new-password-input"
                  type="password"
                  label={t('settings:password.newLabel')}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (passwordErrors.newPassword) {
                      setPasswordErrors((prev) => ({ ...prev, newPassword: undefined }));
                    }
                  }}
                  error={passwordErrors.newPassword}
                  disabled={isPasswordSubmitting}
                  required
                />

                {/* Critical Invariant 3: Password strength indicator */}
                {newPassword.length > 0 && (
                  <div
                    data-testid="password-strength-indicator"
                    style={{
                      marginTop: '8px',
                      padding: '10px 12px',
                      borderRadius: '6px',
                      backgroundColor: 'var(--krona-surface-subtle, #F4F3EF)',
                      border: '1px solid var(--krona-border, #D8D5CB)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '6px',
                      }}
                    >
                      <span
                        style={{
                          fontSize: '13px',
                          color: 'var(--krona-text-secondary, #5C6057)',
                          fontWeight: 500,
                        }}
                      >
                        {t('settings:password.strength.label')}:
                      </span>
                      <Badge
                        variant={getStrengthVariant(strength.level)}
                        data-testid="password-strength-badge"
                      >
                        {t(`settings:password.strength.${strength.level}`)}
                      </Badge>
                    </div>

                    <div
                      style={{
                        height: '4px',
                        width: '100%',
                        backgroundColor: 'var(--krona-border, #D8D5CB)',
                        borderRadius: '2px',
                        overflow: 'hidden',
                        marginBottom: '6px',
                      }}
                    >
                      <div
                        data-testid="password-strength-meter"
                        style={{
                          height: '100%',
                          width: strength.level === 'strong' ? '100%' : strength.level === 'medium' ? '66%' : '33%',
                          backgroundColor:
                            strength.level === 'strong'
                              ? 'var(--krona-color-success, #1B7A42)'
                              : strength.level === 'medium'
                                ? 'var(--krona-color-warning, #D97706)'
                                : 'var(--krona-color-danger, #DC2626)',
                          transition: 'width 0.2s ease, background-color 0.2s ease',
                        }}
                      />
                    </div>

                    <p
                      style={{
                        margin: 0,
                        fontSize: '12px',
                        color: 'var(--krona-text-secondary, #5C6057)',
                        lineHeight: 1.4,
                      }}
                    >
                      {t('settings:password.strength.requirements')}
                    </p>
                  </div>
                )}
              </div>

              <Input
                id="confirm-password-input"
                data-testid="confirm-password-input"
                type="password"
                label={t('settings:password.confirmLabel')}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (passwordErrors.confirmPassword) {
                    setPasswordErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                  }
                }}
                error={passwordErrors.confirmPassword}
                disabled={isPasswordSubmitting}
                required
              />

              <div style={{ marginTop: '8px' }}>
                <Button
                  type="submit"
                  variant="primary"
                  data-testid="password-submit-btn"
                  loading={isPasswordSubmitting}
                  disabled={isPasswordSubmitting}
                >
                  {isPasswordSubmitting
                    ? t('settings:password.submitting')
                    : t('settings:password.submitButton')}
                </Button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </Card>
  );

  // Sessions Tab Content
  const sessionsTabContent = (
    <Card
      data-testid="sessions-card"
      header={
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--krona-border, #D8D5CB)' }}>
          <h2
            style={{
              margin: 0,
              fontSize: '18px',
              fontWeight: 600,
              color: 'var(--krona-text-primary, #252824)',
            }}
          >
            {t('settings:sessions.title')}
          </h2>
          <p
            style={{
              margin: '4px 0 0 0',
              fontSize: '14px',
              color: 'var(--krona-text-secondary, #5C6057)',
            }}
          >
            {t('settings:sessions.description')}
          </p>
        </div>
      }
    >
      <div style={{ padding: '24px 20px' }}>
        {sessions.length === 0 && !isSessionsLoading ? (
          <div data-testid="sessions-empty" style={{ textAlign: 'center', padding: '24px 0' }}>
            <p style={{ color: 'var(--krona-text-secondary, #5C6057)' }}>
              {t('settings:sessions.empty')}
            </p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table
              data-testid="sessions-table"
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '14px',
                textAlign: 'left',
              }}
            >
              <thead>
                <tr style={{ borderBottom: '2px solid var(--krona-border, #D8D5CB)' }}>
                  <th style={{ padding: '10px 12px', fontWeight: 600 }}>
                    {t('settings:sessions.deviceHeader')}
                  </th>
                  <th style={{ padding: '10px 12px', fontWeight: 600 }}>
                    {t('settings:sessions.ipHeader')}
                  </th>
                  <th style={{ padding: '10px 12px', fontWeight: 600 }}>
                    {t('settings:sessions.lastActiveHeader')}
                  </th>
                  <th style={{ padding: '10px 12px', fontWeight: 600, textAlign: 'right' }}>
                    {t('settings:sessions.actionsHeader')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((session) => (
                  <tr
                    key={session.id}
                    data-testid={`session-row-${session.id}`}
                    style={{
                      borderBottom: '1px solid var(--krona-border, #D8D5CB)',
                      backgroundColor: session.isCurrent
                        ? 'var(--krona-surface-subtle, #F8F7F4)'
                        : 'transparent',
                    }}
                  >
                    <td style={{ padding: '12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div>
                          <div style={{ fontWeight: 500, color: 'var(--krona-text-primary, #252824)' }}>
                            {session.device}
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--krona-text-secondary, #5C6057)' }}>
                            {session.browser} / {session.os}
                          </div>
                        </div>
                        {session.isCurrent && (
                          <Badge
                            variant="success"
                            data-testid="current-session-badge"
                          >
                            {t('settings:sessions.currentBadge')}
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td style={{ padding: '12px', fontFamily: 'monospace', fontSize: '13px' }}>
                      {session.ipAddress}
                    </td>
                    <td style={{ padding: '12px', color: 'var(--krona-text-secondary, #5C6057)' }}>
                      {new Date(session.lastActiveAt).toLocaleString()}
                    </td>
                    <td style={{ padding: '12px', textAlign: 'right' }}>
                      {/* Critical Invariant 5: Cannot revoke current session; others ask confirm dialog */}
                      {!session.isCurrent && (
                        <Button
                          variant="secondary"
                          size="sm"
                          data-testid={`revoke-btn-${session.id}`}
                          onClick={() => setRevokingSession(session)}
                        >
                          {t('settings:sessions.revokeButton')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Confirmation dialog for session termination */}
        <ConfirmDialog
          open={Boolean(revokingSession)}
          destructive={true}
          title={t('settings:sessions.revokeConfirmTitle')}
          message={t('settings:sessions.revokeConfirmMessage')}
          confirmLabel={t('settings:sessions.revokeConfirmButton')}
          cancelLabel={t('settings:sessions.revokeCancelButton')}
          loading={isRevoking}
          onConfirm={handleRevokeConfirm}
          onCancel={() => setRevokingSession(null)}
        />
      </div>
    </Card>
  );

  const tabs: TabItem[] = [
    {
      id: 'profile',
      label: t('settings:tabs.profile'),
      content: profileTabContent,
    },
    {
      id: 'security',
      label: t('settings:tabs.security'),
      content: securityTabContent,
    },
    {
      id: 'sessions',
      label: t('settings:tabs.sessions'),
      content: sessionsTabContent,
    },
  ];

  return (
    <div
      className={`krona-profile-settings ${className}`.trim()}
      data-testid="profile-settings-container"
      style={{
        padding: '24px',
        maxWidth: '1000px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <Tabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id)}
      />
    </div>
  );
}

/**
 * Preference panels (`/account/preferences`).
 *
 * The theme radio and the managed-Provider card (phase 0-5, D-19): base URLs,
 * models and keys are platform-managed, so a reader sees the statement and an
 * admin -- only when the server's `provider_settings` capability says so --
 * gets the direct path to `/settings`.
 */
import { Link } from 'react-router-dom'
import { useTheme } from '@/hooks/useTheme'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { Glyph } from '@/components/Glyph'
import { Section } from './shared'

export function AppearancePanel() {
  const { t } = useLanguage()
  const { theme, setTheme, followsSystem } = useTheme()
  return (
    <Section id="appearance" icon="sun" title={t('account.theme.title')}>
      <fieldset className="grid gap-2">
        <legend className="sr-only">{t('account.theme.legend')}</legend>
        {(
          [
            ['light', t('account.theme.light'), 'sun'],
            ['dark', t('account.theme.dark'), 'moon'],
          ] as const
        ).map(([value, label, icon]) => (
          <label
            key={value}
            className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border p-[var(--spacing-3)] text-[length:var(--text-label)]"
            style={{
              borderColor: theme === value ? 'var(--color-primary)' : 'var(--color-border)',
              background: theme === value ? 'var(--color-primary-subtle)' : 'transparent',
            }}
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                name="theme"
                checked={theme === value}
                onChange={() => setTheme(value)}
              />
              <Glyph name={icon} size={16} />
              {label}
            </span>
            {theme === value ? (
              <span className="text-[length:var(--text-caption)]">{t('account.theme.selected')}</span>
            ) : null}
          </label>
        ))}
      </fieldset>
      <p className="acc-note">{followsSystem ? t('account.theme.auto') : t('account.theme.manual')}</p>
      <Link to="/settings" className="btn btn-secondary mt-3">
        {t('account.theme.more')}
        <Glyph name="arrow" size={16} className="acc-arrow" />
      </Link>
    </Section>
  )
}

export function SetupPanel({ canManage }: { canManage: boolean }) {
  const { t } = useLanguage()
  return (
    <Section id="setup" icon="settings" title={t('account.setup.title')}>
      <p className="acc-note">{t('account.setup.managed')}</p>
      {canManage ? (
        <div className="mt-3">
          <Link to="/settings" className="btn btn-secondary">
            {t('account.setup.manage')}
            <Glyph name="arrow" size={16} className="acc-arrow" />
          </Link>
        </div>
      ) : null}
    </Section>
  )
}

/**
 * Profile and identity panels (`/account/profile`).
 *
 * One page owns "who you are": the editable profile form, and the email
 * flows that prove a change of address with a code (phase 0-2, D-17). Bodies
 * are unchanged from the single-page version; they moved so the routes could
 * split.
 */
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type PortalAccount } from '@/lib/api'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { Section } from './shared'

export function ProfilePanel({ account }: { account: PortalAccount }) {
  const { t, setLang } = useLanguage()
  const cache = useQueryClient()
  const [displayName, setDisplayName] = useState(account.display_name)
  const [organization, setOrganization] = useState(account.organization)
  const [locale, setLocale] = useState<'fa' | 'en'>(account.locale === 'en' ? 'en' : 'fa')
  const [formError, setFormError] = useState<string | null>(null)

  // The server is the source of truth: after a save the portal refetches, and
  // the form follows the stored row rather than keeping a stale local copy.
  useEffect(() => {
    setDisplayName(account.display_name)
    setOrganization(account.organization)
    setLocale(account.locale === 'en' ? 'en' : 'fa')
  }, [account.display_name, account.organization, account.locale])

  const save = useMutation({
    mutationFn: () =>
      api.updateAccount({
        display_name: displayName.trim(),
        organization: organization.trim(),
        locale,
      }),
    onSuccess: (next) => {
      setFormError(null)
      setLang(next.locale === 'en' ? 'en' : 'fa')
      void cache.invalidateQueries({ queryKey: ['portal'] })
    },
  })

  function submit(event: FormEvent): void {
    event.preventDefault()
    if (save.isPending) return
    if (!displayName.trim()) {
      setFormError(t('account.profile.nameRequired'))
      return
    }
    setFormError(null)
    save.mutate()
  }

  return (
    <Section
      id="profile"
      icon="user"
      title={t('account.profile.title')}
      note={t('account.profile.note')}
    >
      <form className="acc-form-grid" onSubmit={submit}>
        <label className="acc-field">
          <span className="label">{t('account.profile.name')}</span>
          <input
            className="field"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            autoComplete="name"
            maxLength={100}
          />
        </label>
        <div className="acc-field">
          <span className="label">{t('account.profile.email')}</span>
          {/* Read-only: identity changes are proven by a code in the Email &
              identity panel, never typed here (phase 0-2, D-17). */}
          <output className="field" dir="ltr" title={account.email}>
            {account.email}
          </output>
        </div>
        <label className="acc-field">
          <span className="label">{t('account.profile.organization')}</span>
          <input
            className="field"
            value={organization}
            onChange={(event) => setOrganization(event.target.value)}
            autoComplete="organization"
            maxLength={160}
          />
        </label>
        <label className="acc-field">
          <span className="label">{t('account.profile.locale')}</span>
          <select
            className="field"
            value={locale}
            onChange={(event) => setLocale(event.target.value === 'en' ? 'en' : 'fa')}
          >
            <option value="fa">{t('account.profile.localeFa')}</option>
            <option value="en">{t('account.profile.localeEn')}</option>
          </select>
        </label>
        <div className="acc-field-wide acc-form-actions">
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? t('account.profile.saving') : t('account.profile.save')}
          </button>
          {formError ? (
            <p role="alert" className="alert alert-error">
              {formError}
            </p>
          ) : null}
          {save.isError ? (
            <p role="alert" className="alert alert-error">
              {save.error instanceof Error ? save.error.message : t('account.profile.failed')}
            </p>
          ) : null}
          {save.isSuccess ? (
            <p role="status" className="alert alert-success">
              {t('account.profile.saved')}
            </p>
          ) : null}
        </div>
      </form>
    </Section>
  )
}

/**
 * The one place an address changes: through a code the owner receives.
 *
 * Two flows share this panel. Verification sends a code to the address the
 * session already holds and flips the badge. Change asks for the new address
 * (and the password, when the account has one), mails a code, and closes the
 * other sessions on success. Neither flow invents state: until the server
 * answers, the badge is whatever the portal said it was.
 */
export function IdentityPanel({ account }: { account: PortalAccount }) {
  const { t } = useLanguage()
  const cache = useQueryClient()
  const [mode, setMode] = useState<'idle' | 'verify' | 'change'>('idle')
  const [newEmail, setNewEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [sentTo, setSentTo] = useState('')

  function refresh(): void {
    void cache.invalidateQueries({ queryKey: ['portal'] })
    void cache.invalidateQueries({ queryKey: ['auth', 'me'] })
  }

  const request = useMutation({
    mutationFn: () =>
      mode === 'change'
        ? api.emailChange({ new_email: newEmail.trim(), password: password.trim() || undefined })
        : api.verifyEmailRequest(),
    onSuccess: (data) => {
      setSentTo(data.deliver_to)
      setPassword('')
    },
  })

  const confirm = useMutation({
    mutationFn: () =>
      mode === 'change' ? api.emailConfirm(code.trim()) : api.verifyEmailConfirm(code.trim()),
    onSuccess: () => {
      setMode('idle')
      setNewEmail('')
      setPassword('')
      setCode('')
      setSentTo('')
      refresh()
    },
  })

  function start(next: 'verify' | 'change'): void {
    setMode(next)
    setSentTo('')
    setCode('')
    request.reset()
    confirm.reset()
  }

  function cancel(): void {
    setMode('idle')
    setNewEmail('')
    setPassword('')
    setCode('')
    setSentTo('')
    request.reset()
    confirm.reset()
  }

  const busy = request.isPending || confirm.isPending
  const verified = account.email_verified === true

  return (
    <Section
      id="identity"
      icon="mail"
      title={t('account.identity.title')}
      note={t('account.identity.note')}
      action={
        account.email_verified === undefined ? null : (
          <span className={verified ? 'badge badge-success' : 'badge badge-warning'}>
            {verified ? t('account.identity.verified') : t('account.identity.unverified')}
          </span>
        )
      }
    >
      <div className="acc-readouts">
        <div className="acc-readout">
          <span className="data-label">{t('account.identity.email')}</span>
          <strong dir="ltr" className="data-value break-all">
            {account.email}
          </strong>
        </div>
      </div>

      {mode === 'idle' ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {account.email_verified === false ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => start('verify')}
              disabled={busy}
            >
              {t('account.identity.verify')}
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={() => start('change')}>
            {t('account.identity.change')}
          </button>
        </div>
      ) : null}

      {mode !== 'idle' && !sentTo ? (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start"
          onSubmit={(event) => {
            event.preventDefault()
            if (request.isPending) return
            request.mutate()
          }}
        >
          {mode === 'change' ? (
            <>
              <label className="acc-field">
                <span className="label">{t('account.identity.newEmail')}</span>
                <input
                  className="field min-w-0"
                  type="email"
                  dir="ltr"
                  value={newEmail}
                  onChange={(event) => setNewEmail(event.target.value)}
                  autoComplete="email"
                  maxLength={180}
                />
              </label>
              <label className="acc-field">
                <span className="label">{t('account.identity.password')}</span>
                <input
                  className="field min-w-0"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  aria-describedby="identity-password-hint"
                />
                <span id="identity-password-hint" className="acc-row-meta">
                  {t('account.identity.passwordHint')}
                </span>
              </label>
            </>
          ) : null}
          <div className="flex items-center gap-2 sm:pt-6">
            <button type="submit" className="btn btn-primary" disabled={request.isPending}>
              {request.isPending
                ? t('account.identity.verifying')
                : mode === 'change'
                  ? t('account.identity.send')
                  : t('account.identity.verify')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={cancel}>
              {t('account.identity.cancel')}
            </button>
          </div>
        </form>
      ) : null}

      {sentTo ? (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
          onSubmit={(event) => {
            event.preventDefault()
            if (confirm.isPending) return
            confirm.mutate()
          }}
        >
          <label className="acc-field">
            <span className="label">{t('account.identity.codeLabel')}</span>
            <input
              className="field min-w-0"
              dir="ltr"
              inputMode="numeric"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              maxLength={6}
            />
          </label>
          <div className="flex items-center gap-2">
            <button type="submit" className="btn btn-primary" disabled={confirm.isPending}>
              {confirm.isPending ? t('account.identity.confirming') : t('account.identity.confirm')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={cancel}>
              {t('account.identity.cancel')}
            </button>
          </div>
        </form>
      ) : null}

      {sentTo ? (
        <p role="status" className="alert alert-info mt-3">
          {t('account.identity.codeSent', { address: sentTo })}
        </p>
      ) : null}
      {confirm.isSuccess ? (
        <p role="status" className="alert alert-success mt-3">
          {mode === 'change'
            ? t('account.identity.changedDone')
            : t('account.identity.verifiedDone')}
        </p>
      ) : null}
      {request.isError ? (
        <p role="alert" className="alert alert-error mt-3">
          {request.error instanceof Error
            ? request.error.message
            : t('account.identity.requestFailed')}
        </p>
      ) : null}
      {confirm.isError ? (
        <p role="alert" className="alert alert-error mt-3">
          {confirm.error instanceof Error
            ? confirm.error.message
            : t('account.identity.confirmFailed')}
        </p>
      ) : null}
    </Section>
  )
}

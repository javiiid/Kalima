/**
 * Security panels (`/account/security`, `/account/security/keys`).
 *
 * The password change, the signed-in devices and the audit log -- the leaked-
 * cookie recovery path -- plus API keys with their one-time token dialog.
 * Bodies are unchanged from the single-page version; they moved so the keys
 * route could exist on its own (section F of the execution plan).
 */
import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  ApiError,
  type CreatedApiKey,
  type PortalApiKey,
} from '@/lib/api'
import { validPassword, type AuthEvent, type AuthSession } from '@/lib/auth.ts'
import { fa, faAgo, faDate, maskSecretLike } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { Glyph } from '@/components/Glyph'
import { Section } from './shared'
import { eventDetail, eventLabel, scopeLabel, KEY_SCOPES } from '@/lib/accountLabels.ts'

export function SecurityPanel() {
  const { t } = useLanguage()
  const cache = useQueryClient()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: api.authSessions,
    staleTime: 30_000,
    retry: false,
  })
  const events = useQuery({
    queryKey: ['auth-events'],
    queryFn: api.authEvents,
    staleTime: 30_000,
    retry: false,
  })

  function refreshSecurity(): void {
    void cache.invalidateQueries({ queryKey: ['sessions'] })
    void cache.invalidateQueries({ queryKey: ['auth-events'] })
  }

  const change = useMutation({
    mutationFn: (body: { current_password: string; new_password: string }) =>
      api.authChangePassword(body),
    onSuccess: () => {
      setCurrentPassword('')
      setNewPassword('')
      setFormError(null)
      refreshSecurity()
    },
  })

  const revokeOne = useMutation({
    mutationFn: (id: string) => api.authRevokeSession({ session_id: id }),
    onSuccess: () => refreshSecurity(),
  })

  const revokeAll = useMutation({
    mutationFn: () => api.authRevokeAll(),
    onSuccess: () => refreshSecurity(),
  })

  /* The portal itself loads without a login, so a visitor meets this panel
     logged out: offer the login, not an error box. */
  if (sessions.error instanceof ApiError && sessions.error.status === 401) {
    return (
      <Section id="security" icon="shield" title={t('account.security.title')}>
        <p className="empty">
          {t('account.security.loginPrompt')}{' '}
          <Link to="/login">{t('account.security.login')}</Link>.
        </p>
      </Section>
    )
  }

  const items: AuthSession[] = sessions.data?.items ?? []
  const log: AuthEvent[] = events.data?.items ?? []
  const busy = change.isPending || revokeOne.isPending || revokeAll.isPending

  function submitPassword(event: FormEvent): void {
    event.preventDefault()
    if (change.isPending) return
    if (!validPassword(currentPassword) || !validPassword(newPassword)) {
      setFormError(t('account.security.weak'))
      return
    }
    setFormError(null)
    change.mutate({
      current_password: currentPassword,
      new_password: newPassword,
    })
  }

  return (
    <Section
      id="security"
      icon="shield"
      title={t('account.security.title')}
      action={
        <span className="badge">
          {t('account.security.deviceCount', { count: fa(items.length) })}
        </span>
      }
      note={t('account.security.note')}
    >
      <form
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
        onSubmit={submitPassword}
      >
        <label className="acc-field">
          <span className="label">{t('account.security.current')}</span>
          <input
            type="password"
            autoComplete="current-password"
            className="field min-w-0"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </label>
        <label className="acc-field">
          <span className="label">{t('account.security.new')}</span>
          <input
            type="password"
            autoComplete="new-password"
            className="field min-w-0"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
          />
        </label>
        <button type="submit" className="btn btn-secondary" disabled={change.isPending}>
          {change.isPending ? t('account.security.changing') : t('account.security.change')}
        </button>
      </form>

      {formError ? (
        <p role="alert" className="alert alert-error mt-3">
          {formError}
        </p>
      ) : null}
      {change.isError ? (
        <p role="alert" className="alert alert-error mt-3">
          {change.error instanceof Error
            ? change.error.message
            : t('account.security.changeFailed')}
        </p>
      ) : null}
      {change.isSuccess ? (
        <p role="status" className="alert alert-success mt-3">
          {t('account.security.changed')}
        </p>
      ) : null}

      <h3 className="mt-5 text-[length:var(--text-small)] font-extrabold">
        {t('account.security.devices')}
      </h3>
      {sessions.isPending ? (
        <div className="skeleton mt-2" style={{ height: 64 }} />
      ) : sessions.isError ? (
        <p role="alert" className="alert alert-error mt-2">
          {t('account.security.sessionsFailed')}
        </p>
      ) : items.length === 0 ? (
        <p className="empty mt-2">{t('account.security.noSessions')}</p>
      ) : (
        <ul className="acc-list mt-2">
          {items.map((item) => (
            <li key={item.id} className="acc-row">
              <div className="acc-row-body">
                {/* dir="ltr" on the truncating element itself: in an RTL line
                    the ellipsis would otherwise cut the identifying head. */}
                <span dir="ltr" className="chunk-id block truncate text-right">
                  {item.id}…
                </span>
                <span className="acc-row-meta">
                  {t('account.security.sessionLine', {
                    created: faDate(item.created_at),
                    seen: faAgo(item.last_seen_at) || faDate(item.last_seen_at),
                  })}
                </span>
              </div>
              {item.current ? (
                <span className="badge badge-success">{t('account.security.thisDevice')}</span>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => revokeOne.mutate(item.id)}
                  disabled={busy}
                >
                  {t('account.security.revoke')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => revokeAll.mutate()}
          disabled={busy || items.filter((item) => !item.current).length === 0}
        >
          {revokeAll.isPending ? t('account.security.revoking') : t('account.security.revokeAll')}
        </button>
        {revokeAll.isSuccess ? (
          <p role="status" className="alert alert-success">
            {t('account.security.revokedAll', { count: fa(revokeAll.data.closed) })}
          </p>
        ) : null}
        {revokeAll.isError ? (
          <p role="alert" className="alert alert-error">
            {t('account.security.revokeFailed')}
          </p>
        ) : null}
      </div>

      <h3 className="mt-5 text-[length:var(--text-small)] font-extrabold">
        {t('account.security.events')}
      </h3>
      {events.isPending ? (
        <div className="skeleton mt-2" style={{ height: 64 }} />
      ) : events.isError ? (
        <p role="alert" className="alert alert-error mt-2">
          {t('account.security.eventsFailed')}
        </p>
      ) : log.length === 0 ? (
        <p className="empty mt-2">{t('account.security.noEvents')}</p>
      ) : (
        <ul className="acc-list mt-2">
          {log.slice(0, 20).map((entry) => (
            <li key={entry.id} className="acc-row">
              <div className="acc-row-body">
                <strong className="acc-row-title">{eventLabel(t, entry.event)}</strong>
                <span className="acc-row-meta">
                  {eventDetail(t, entry)}
                  {entry.ip ? ` · ${entry.ip}` : ''}
                  {' · '}
                  {faAgo(entry.created_at) || faDate(entry.created_at)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="acc-links">
        <div className="acc-link-row">
          <div className="acc-link-text">
            <strong>{t('account.security.twoFactorTitle')}</strong>
            <span className="acc-row-meta">{t('account.security.twoFactorNote')}</span>
          </div>
          <span className="badge badge-neutral">{t('account.security.twoFactorBadge')}</span>
        </div>
        <Link to="/settings?tab=notifications" className="acc-link-row acc-link-action">
          <div className="acc-link-text">
            <strong>{t('account.security.notificationsTitle')}</strong>
            <span className="acc-row-meta">{t('account.security.notificationsNote')}</span>
          </div>
          <Glyph name="arrow" size={16} className="acc-arrow" />
        </Link>
      </div>
    </Section>
  )
}

/**
 * Mint an API key. A native `<dialog>` for the same reasons `ConfirmDialog`
 * uses one: the browser owns the focus trap, `Esc`, and the inert backdrop.
 *
 * The plaintext token exists only in this response. After creation the dialog
 * swaps to a one-time reveal with a copy button and a warning, so the value is
 * never silently lost and never re-fetchable.
 */
export function CreateKeyDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: () => void
}) {
  const { t } = useLanguage()
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<string[]>(['translate:write', 'jobs:read'])
  const [created, setCreated] = useState<CreatedApiKey | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  // A fresh open always starts a fresh form, never the last token.
  useEffect(() => {
    if (!open) return
    setName('')
    setScopes(['translate:write', 'jobs:read'])
    setCreated(null)
    setCopied(false)
  }, [open])

  const create = useMutation({
    mutationFn: () => api.createApiKey({ name: name.trim(), scopes: scopes.join(' ') }),
    onSuccess: (result) => {
      setCreated(result)
      onCreated()
    },
  })

  function toggle(scope: string): void {
    setScopes((current) =>
      current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope],
    )
  }

  async function copy(): Promise<void> {
    if (!created) return
    try {
      await navigator.clipboard.writeText(created.token)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  function submit(event: FormEvent): void {
    event.preventDefault()
    if (create.isPending || created || !name.trim() || scopes.length === 0) return
    create.mutate()
  }

  return (
    <dialog
      ref={ref}
      className="acc-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClose={() => {
        if (open) onClose()
      }}
    >
      <h2 id={titleId} className="acc-dialog-title">
        {created ? t('account.keys.createdTitle') : t('account.keys.createTitle')}
      </h2>
      {created ? (
        <div className="acc-dialog-body">
          <p>{t('account.keys.createdNote')}</p>
          <div className="acc-token">
            <code className="acc-token-value" dir="ltr">
              {created.token}
            </code>
            <button type="button" className="btn btn-secondary" onClick={() => void copy()}>
              {copied ? t('account.keys.copied') : t('account.keys.copy')}
            </button>
          </div>
          <p className="acc-dialog-warn">{t('account.keys.createdWarn')}</p>
        </div>
      ) : (
        <form className="acc-dialog-body" onSubmit={submit}>
          <label className="acc-field">
            <span className="label">{t('account.keys.name')}</span>
            <input
              className="field"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              placeholder={t('account.keys.namePlaceholder')}
            />
          </label>
          <fieldset className="acc-scopes">
            <legend className="label">{t('account.keys.scopes')}</legend>
            {KEY_SCOPES.map((scope) => (
              <label key={scope.id} className="acc-scope-check">
                <input
                  type="checkbox"
                  checked={scopes.includes(scope.id)}
                  onChange={() => toggle(scope.id)}
                />
                <span>{t(scope.labelKey)}</span>
              </label>
            ))}
          </fieldset>
          {create.isError ? (
            <p role="alert" className="alert alert-error">
              {create.error instanceof Error ? create.error.message : t('account.keys.createFailed')}
            </p>
          ) : null}
        </form>
      )}
      <div className="acc-dialog-actions">
        {created ? (
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t('account.keys.done')}
          </button>
        ) : (
          <>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t('account.keys.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (name.trim() && scopes.length > 0) create.mutate()
              }}
              disabled={create.isPending || !name.trim() || scopes.length === 0}
            >
              {create.isPending ? t('account.keys.creating') : t('account.keys.create')}
            </button>
          </>
        )}
      </div>
    </dialog>
  )
}

export function KeysPanel({ keys }: { keys: PortalApiKey[] }) {
  const { t } = useLanguage()
  const cache = useQueryClient()
  const [creating, setCreating] = useState(false)
  const revoke = useMutation({
    mutationFn: (id: number) => api.revokeApiKey(id),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['portal'] }),
  })

  return (
    <Section
      id="keys"
      icon="key"
      title={t('account.keys.title')}
      action={
        <div className="acc-section-actions">
          <span
            className="text-[length:var(--text-caption)] tabular-nums"
            style={{ color: 'var(--color-text-muted)' }}
          >
            {fa(keys.length)}
          </span>
          <button type="button" className="btn btn-secondary" onClick={() => setCreating(true)}>
            <Glyph name="plus" size={16} />
            {t('account.keys.create')}
          </button>
        </div>
      }
    >
      {keys.length === 0 ? (
        <p className="empty">{t('account.keys.empty')}</p>
      ) : (
        <ul className="acc-list">
          {keys.map((key) => {
            const revoked = Boolean(key.revoked_at)
            return (
              <li key={key.id} className="acc-row">
                <div className="acc-row-body">
                  {/* Masked. The endpoint returns this column verbatim and it is
                      user data, so anything shaped like a credential is not
                      printed. See `maskSecretLike`. */}
                  <strong className="acc-row-title">{maskSecretLike(key.name)}</strong>
                  <span className="chunk-id block">
                    {key.token_prefix}… · {key.created_at.slice(0, 10)}
                  </span>
                  <span className="acc-row-meta">
                    {key.scopes
                      .split(/\s+/)
                      .filter(Boolean)
                      .map((scope) => scopeLabel(t, scope))
                      .join(t('account.listSep'))}
                  </span>
                </div>
                {revoked ? (
                  <span className="badge badge-neutral">{t('account.keys.revoked')}</span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => revoke.mutate(key.id)}
                    disabled={revoke.isPending}
                  >
                    {t('account.keys.revoke')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <CreateKeyDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={() => void cache.invalidateQueries({ queryKey: ['portal'] })}
      />
    </Section>
  )
}

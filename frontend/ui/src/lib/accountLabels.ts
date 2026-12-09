/**
 * The account's label dictionaries (phase 1).
 *
 * The backend names several values in Latin -- pack kinds, key scopes, auth
 * events, ledger kinds and statuses -- and the panels render them through
 * these maps. They are pure data and pure functions of `t`, so they live in
 * `lib/` rather than beside the shared components: a component module may
 * export components only (fast-refresh.test.ts), and a dictionary is not a
 * component.
 */

import type { StringKey } from '../i18n/fa.ts'
import { fa } from './format.ts'
import type { NextActionId, ReadinessId } from './account.ts'

const KIND_KEY: Record<string, StringKey> = {
  glossary: 'account.packs.kind.glossary',
  preset: 'account.packs.kind.preset',
  style: 'account.packs.kind.style',
  template: 'account.packs.kind.template',
  model: 'account.packs.kind.model',
}

export const kindLabel = (t: (key: StringKey) => string, kind: string): string => {
  const key = KIND_KEY[kind]
  return key ? t(key) : kind
}

const SCOPE_KEY: Record<string, StringKey> = {
  'translate:write': 'account.keys.scope.translate_write',
  'jobs:read': 'account.keys.scope.jobs_read',
}

export const scopeLabel = (t: (key: StringKey) => string, scope: string): string => {
  const key = SCOPE_KEY[scope]
  return key ? t(key) : scope
}

const EVENT_KEY: Record<string, StringKey> = {
  login: 'account.security.event.login',
  logout: 'account.security.event.logout',
  login_failed: 'account.security.event.login_failed',
  password_changed: 'account.security.event.password_changed',
  session_revoked: 'account.security.event.session_revoked',
  sessions_revoked: 'account.security.event.sessions_revoked',
}

const METHOD_KEY: Record<string, StringKey> = {
  password: 'account.security.method.password',
  'email-code': 'account.security.method.email-code',
  google: 'account.security.method.google',
  apple: 'account.security.method.apple',
}

export const eventLabel = (t: (key: StringKey) => string, event: string): string => {
  const key = EVENT_KEY[event]
  return key ? t(key) : event
}

export const READINESS_KEY: Record<ReadinessId, { title: StringKey; hint: StringKey }> = {
  'email-verified': { title: 'account.readiness.email', hint: 'account.readiness.emailHint' },
  book: { title: 'account.readiness.book', hint: 'account.readiness.bookHint' },
  translation: { title: 'account.readiness.translation', hint: 'account.readiness.translationHint' },
}

export const NEXT_KEY: Record<NextActionId, { cta: StringKey; hint: StringKey }> = {
  email: { cta: 'account.next.cta.email', hint: 'account.next.emailHint' },
  upload: { cta: 'account.next.cta.upload', hint: 'account.next.uploadHint' },
  monitor: { cta: 'account.next.cta.monitor', hint: 'account.next.monitorHint' },
  read: { cta: 'account.next.cta.read', hint: 'account.next.readHint' },
}

/** Human line for the audit detail: a method, a closed-session count, or raw. */
export function eventDetail(
  t: (key: StringKey, vars?: Record<string, string | number>) => string,
  entry: { event: string; detail: string },
): string {
  if (entry.event === 'login' || entry.event === 'login_failed') {
    const key = METHOD_KEY[entry.detail]
    return key ? t(key) : entry.detail
  }
  if (entry.event === 'sessions_revoked' && /^\d+$/.test(entry.detail)) {
    return t('account.security.sessionsCount', { count: fa(Number(entry.detail)) })
  }
  return entry.detail
}

export const LEDGER_KIND_KEY: Record<string, StringKey> = {
  opening: 'account.ledger.kind.opening',
  translation: 'account.ledger.kind.translation',
  calibration: 'account.ledger.kind.calibration',
  grant: 'account.ledger.kind.grant',
  credits: 'account.ledger.kind.credits',
  marketplace: 'account.ledger.kind.marketplace',
  plan: 'account.ledger.kind.plan',
}

export const LEDGER_STATUS_KEY: Record<string, StringKey> = {
  committed: 'account.ledger.status.committed',
  pending: 'account.ledger.status.pending',
}

export const PACK_KINDS: ReadonlyArray<{ id: string; labelKey: StringKey }> = [
  { id: '', labelKey: 'account.packs.filter.all' },
  { id: 'glossary', labelKey: 'account.packs.kind.glossary' },
  { id: 'preset', labelKey: 'account.packs.kind.preset' },
  { id: 'style', labelKey: 'account.packs.kind.style' },
  { id: 'template', labelKey: 'account.packs.kind.template' },
]

export const KEY_SCOPES: ReadonlyArray<{ id: string; labelKey: StringKey }> = [
  { id: 'translate:write', labelKey: 'account.keys.scope.translate_write' },
  { id: 'jobs:read', labelKey: 'account.keys.scope.jobs_read' },
]

/** Invoice statuses (phase 3, contract §G). The set is closed server-side;
 *  an unknown future status falls through to its raw value, same rule as the
 *  ledger maps above. */
export const CRYPTO_STATUS_KEY: Record<string, StringKey> = {
  awaiting_payment: 'account.checkout.status.awaiting',
  unconfirmed: 'account.checkout.status.unconfirmed',
  confirmed: 'account.checkout.status.confirmed',
  underpaid: 'account.checkout.status.underpaid',
  expired: 'account.checkout.status.expired',
}

export const cryptoStatusLabel = (
  t: (key: StringKey) => string,
  status: string,
): string => {
  const key = CRYPTO_STATUS_KEY[status]
  return key ? t(key) : status
}

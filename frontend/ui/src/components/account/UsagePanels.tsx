/**
 * Usage panels (`/account/usage`).
 *
 * Real per-call usage from `api_calls`, the credit ledger with server-side
 * paging, and the storage quota card (phase 2-2). This is the page the wallet
 * banner and the upload-quota error both point at, so "why did my balance
 * change" and "why was my upload refused" have one answer each.
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type AccountPortal } from '@/lib/api'
import { fa, faAgo, faBytes, faDate, usd } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { Section, Readout } from './shared'
import { LEDGER_KIND_KEY, LEDGER_STATUS_KEY } from '@/lib/accountLabels.ts'

export function UsagePanel({ counts }: { counts: AccountPortal['overview']['counts'] }) {
  const { t } = useLanguage()
  const analytics = useQuery({
    queryKey: ['analytics', 'overview', '30d'],
    queryFn: () => api.analytics({ since: '30d' }),
    staleTime: 60_000,
  })
  // Real per-call usage from `api_calls`. This is the source of truth for
  // tokens and measured cost; the analytics query above only counts chunks and
  // retries. When nothing has been recorded yet the card stays empty instead
  // of showing zeros that would read as "free".
  const usage = useQuery({
    queryKey: ['account', 'usage', 'day'],
    queryFn: () => api.accountUsage({ group: 'day' }),
    staleTime: 60_000,
  })

  // Never a silent `null`: an empty panel while loading or failed reads as
  // "there is no usage section", not as "it is still coming".
  if (analytics.isPending || usage.isPending) {
    return (
      <Section id="usage" icon="chart" title={t('account.usage.title')}>
        <div className="skeleton" style={{ height: 72 }} />
      </Section>
    )
  }

  if (analytics.isError) {
    return (
      <Section id="usage" icon="chart" title={t('account.usage.title')}>
        <p role="alert" className="alert alert-error">
          {analytics.error instanceof Error ? analytics.error.message : t('account.usage.failed')}
        </p>
      </Section>
    )
  }

  const data = analytics.data
  // Unreachable while the query is enabled (pending and error return above),
  // kept so the type stays honest instead of asserting non-null.
  if (!data) return null
  const usageData = usage.data
  const hasUsage = Boolean(usageData?.has_data)

  return (
    <Section id="usage" icon="chart" title={t('account.usage.title')}>
      <div className="acc-readouts">
        <Readout label={t('account.usage.chunks')} value={fa(data.totals.chunks)} />
        <Readout label={t('account.usage.retries')} value={fa(data.totals.retries)} />
        <Readout label={t('account.usage.memory')} value={fa(counts.memory_entries)} />
        <Readout label={t('account.usage.apiKeys')} value={fa(counts.api_keys)} />
        {hasUsage && usageData ? (
          <>
            <Readout label={t('account.usage.calls')} value={fa(usageData.totals.calls)} />
            <Readout label={t('account.usage.inputTokens')} value={fa(usageData.totals.input_tokens)} />
            <Readout label={t('account.usage.outputTokens')} value={fa(usageData.totals.output_tokens)} />
            <Readout
              label={t('account.usage.cost')}
              value={usageData.totals.price_known ? usd(usageData.totals.cost_usd) : '—'}
            />
          </>
        ) : null}
      </div>
      {usage.isError ? (
        <p role="alert" className="alert alert-error mt-3">
          {usage.error instanceof Error ? usage.error.message : t('account.usage.usageFailed')}
        </p>
      ) : (
        <p className="acc-note">
          {hasUsage ? t('account.usage.note.recorded') : t('account.usage.note.empty')}
        </p>
      )}
    </Section>
  )
}

export function StoragePanel() {
  const { t } = useLanguage()
  const storage = useQuery({
    queryKey: ['account', 'storage'],
    queryFn: () => api.accountStorage(),
    staleTime: 60_000,
  })

  // Same rule as UsagePanel: never a silent null. A missing panel reads as
  // "there is no storage section", not as "it is still coming".
  if (storage.isPending) {
    return (
      <Section id="storage" icon="book" title={t('account.storage.title')}>
        <div className="skeleton" style={{ height: 96 }} />
      </Section>
    )
  }

  if (storage.isError || !storage.data) {
    return (
      <Section id="storage" icon="book" title={t('account.storage.title')}>
        <p role="alert" className="alert alert-error">
          {storage.error instanceof Error ? storage.error.message : t('account.storage.failed')}
        </p>
      </Section>
    )
  }

  const { used_bytes, limit_bytes, percent, books } = storage.data
  const pct = Math.min(percent ?? 0, 100)
  const warn = (percent ?? 0) >= 80

  return (
    <Section id="storage" icon="book" title={t('account.storage.title')} note={t('account.storage.note')}>
      <div className="acc-readouts">
        <Readout
          label={t('account.storage.used')}
          value={`${faBytes(used_bytes)} / ${faBytes(limit_bytes)}`}
        />
        <Readout label={t('account.storage.percent')} value={`${fa(pct)}٪`} />
      </div>
      {/* Native progress: the ratio itself is announced, the readouts above
          carry the exact numbers, so the value is never colour-only. */}
      <progress className="acc-storage-progress" max={100} value={pct}>
        {fa(pct)}٪
      </progress>
      {warn ? (
        <p role="status" className="alert alert-warning mt-3">
          {t('account.storage.warn')}
        </p>
      ) : null}
      {books.length > 0 ? (
        <div className="mt-3">
          <p className="data-label">{t('account.storage.books')}</p>
          <ul className="acc-storage-books">
            {books.slice(0, 5).map((book) => (
              <li key={book.id}>
                {/* User text in a flex row: `min-width: 0` keeps one long
                    title from widening the whole page. */}
                <span className="acc-storage-book">{book.title || t('account.storage.untitled')}</span>
                <span className="acc-storage-book-size">{faBytes(book.used_bytes)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Section>
  )
}

export function LedgerPanel({ enabled }: { enabled: boolean }) {
  const { t } = useLanguage()
  const [cursor, setCursor] = useState<number | null>(null)
  const ledger = useQuery({
    queryKey: ['account', 'ledger', cursor],
    queryFn: () => api.accountLedger({ cursor, limit: 25 }),
    enabled,
    staleTime: 30_000,
  })
  if (!enabled) return null
  const rows = ledger.data?.items ?? []
  return (
    <Section id="ledger" icon="clock" title={t('account.ledger.title')} note={t('account.ledger.note')}>
      {ledger.isPending ? (
        <div className="skeleton" style={{ height: 96 }} />
      ) : ledger.isError ? (
        <p role="alert" className="alert alert-error">
          {ledger.error instanceof Error ? ledger.error.message : t('account.ledger.failed')}
        </p>
      ) : rows.length === 0 ? (
        <p className="empty">{t('account.ledger.empty')}</p>
      ) : (
        <div className="acc-ledger-wrap">
          <table className="acc-table">
            <thead>
              <tr>
                <th scope="col">{t('account.ledger.time')}</th>
                <th scope="col">{t('account.ledger.kind')}</th>
                <th scope="col">{t('account.ledger.reference')}</th>
                <th scope="col">{t('account.ledger.credits')}</th>
                <th scope="col">{t('account.ledger.status')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const kindKey = LEDGER_KIND_KEY[row.kind]
                const statusKey = LEDGER_STATUS_KEY[row.status]
                return (
                  <tr key={row.id}>
                    <td>{faAgo(row.created_at) || faDate(row.created_at)}</td>
                    <td>{kindKey ? t(kindKey) : row.kind}</td>
                    <td dir="ltr" className="chunk-id">
                      {row.reference_id || '—'}
                    </td>
                    <td
                      className="tabular-nums"
                      style={{
                        color:
                          row.credits < 0
                            ? 'var(--color-error)'
                            : row.credits > 0
                              ? 'var(--color-success)'
                              : undefined,
                      }}
                    >
                      {row.credits > 0 ? `+${fa(row.credits)}` : fa(row.credits)}
                    </td>
                    <td>{statusKey ? t(statusKey) : row.status}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {ledger.data?.next_cursor ? (
        <button
          type="button"
          className="btn btn-ghost mt-3"
          onClick={() => setCursor(ledger.data?.next_cursor ?? null)}
          disabled={ledger.isFetching}
        >
          {ledger.isFetching ? t('account.ledger.loading') : t('account.ledger.more')}
        </button>
      ) : null}
    </Section>
  )
}

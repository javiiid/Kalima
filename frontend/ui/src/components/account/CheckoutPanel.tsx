/**
 * Crypto checkout panel (phase 3, `/account/usage`).
 *
 * USDT-TRC20 checkout against the sale catalog (D-02). The server fixes the
 * amount, currency and address; this form only names a target. While an
 * invoice is open the panel watches it (10 s poll) and shows the honest
 * state: the address to pay, the confirmations that arrived, and nothing
 * invented — the watcher is the only thing that can move a status.
 *
 * Honesty rules this panel lives by: the section exists only when the
 * deployment has checkout enabled (`capabilities.checkout` + `sale`);
 * an underpaid or expired invoice grants nothing and says so; a confirmed
 * one credits through the ledger, so the balance refetch is the proof.
 */
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type AccountPortal, type CryptoInvoice } from '@/lib/api'
import { fa, faDate, usd } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { cryptoStatusLabel } from '@/lib/accountLabels.ts'
import { Section } from './shared'
import { SegmentedControl } from '@/components/ui/SegmentedControl'

const POLL_MS = 10_000

const live = (invoice: CryptoInvoice | undefined): boolean =>
  invoice?.status === 'awaiting_payment' || invoice?.status === 'unconfirmed'

const badgeFor = (status: string): string => {
  if (status === 'confirmed') return 'badge badge-success'
  if (status === 'expired' || status === 'underpaid') return 'badge badge-error'
  return 'badge badge-info'
}

export function CheckoutPanel({ portal }: { portal: AccountPortal }) {
  const { t } = useLanguage()
  const queryClient = useQueryClient()
  const sale = portal.sale
  const checkoutOn = portal.capabilities?.checkout ?? false

  const [mode, setMode] = useState<'topup' | 'plan'>('topup')
  const [amount, setAmount] = useState('')
  const [planId, setPlanId] = useState('')
  const [invoiceId, setInvoiceId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  // One retry of a POST must return the same invoice, never a 409: the key
  // is minted per purchase attempt and dropped once an invoice comes back.
  const idempotencyKey = useRef('')

  const invoiceQuery = useQuery({
    queryKey: ['crypto', 'invoice', invoiceId],
    queryFn: () => api.cryptoInvoice(invoiceId as number),
    enabled: invoiceId !== null,
    refetchInterval: (query) => (live(query.state.data) ? POLL_MS : false),
  })
  const invoice = invoiceQuery.data

  // A confirmed invoice credits through the ledger, so the portal's balance
  // is the proof — refetch it whenever the invoice stops being live.
  useEffect(() => {
    if (invoice && !live(invoice)) void queryClient.invalidateQueries({ queryKey: ['portal'] })
  }, [invoice, queryClient])

  // An older backend, or a deployment with billing.crypto off: the section
  // does not exist. Hidden, never shown disabled. (Kept after the hooks —
  // hooks always run, the render is what disappears.)
  if (!checkoutOn || !sale) return null

  const effectivePlanId = planId || sale.plans[0]?.id || ''
  const amountValue = Number(amount || '0')
  const topupValid = Number.isFinite(amountValue) && amountValue >= sale.min_topup_usdt

  const openInvoice = async (): Promise<void> => {
    setError('')
    setCopied(false)
    if (!idempotencyKey.current) idempotencyKey.current = crypto.randomUUID()
    try {
      const created = await api.cryptoCheckout(
        mode === 'topup'
          ? { target: 'topup', amount_usdt: amountValue }
          : { target: 'plan', id: effectivePlanId },
        idempotencyKey.current,
      )
      idempotencyKey.current = ''
      setInvoiceId(created.invoice_id)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('account.checkout.failed'))
    }
  }

  const copyAddress = async (): Promise<void> => {
    if (!invoice) return
    try {
      await navigator.clipboard.writeText(invoice.address)
      setCopied(true)
    } catch {
      setError(t('account.checkout.copyFailed'))
    }
  }

  const clearInvoice = (): void => {
    setInvoiceId(null)
    setError('')
    setCopied(false)
  }

  const amountUsdt = invoice ? invoice.amount_minor / 1_000_000 : 0
  const paidUsdt = invoice ? invoice.paid_minor / 1_000_000 : 0
  const plan = sale.plans.find((item) => item.id === effectivePlanId)

  return (
    <Section
      id="checkout"
      icon="spark"
      title={t('account.checkout.title')}
      note={t('account.checkout.note')}
    >
      {invoice ? (
        <div className="acc-checkout-invoice">
          <p className="acc-checkout-status">
            <span className={badgeFor(invoice.status)}>{cryptoStatusLabel(t, invoice.status)}</span>
            {invoice.manual_review ? (
              <span className="badge badge-warning">{t('account.checkout.manualReview')}</span>
            ) : null}
          </p>
          <div className="acc-readouts">
            <div className="acc-readout">
              <span className="data-label">{t('account.checkout.amount')}</span>
              <strong className="data-value">{usd(amountUsdt)} USDT</strong>
            </div>
            {invoice.paid_minor > 0 && invoice.status !== 'confirmed' ? (
              <div className="acc-readout">
                <span className="data-label">{t('account.checkout.paidSoFar')}</span>
                <strong className="data-value">{usd(paidUsdt)} USDT</strong>
              </div>
            ) : null}
            {invoice.status === 'unconfirmed' ? (
              <div className="acc-readout">
                <span className="data-label">{t('account.checkout.confirmations')}</span>
                <strong className="data-value">
                  {fa(invoice.confirmations)} / {fa(invoice.required_confirmations)}
                </strong>
              </div>
            ) : null}
            <div className="acc-readout">
              <span className="data-label">{t('account.checkout.expires')}</span>
              <strong className="data-value">{faDate(invoice.expires_at)}</strong>
            </div>
          </div>
          {live(invoice) ? (
            <div className="acc-checkout-address">
              <code dir="ltr" className="acc-checkout-address-value">
                {invoice.address}
              </code>
              <button type="button" className="btn btn-ghost" onClick={() => void copyAddress()}>
                {copied ? t('account.checkout.copied') : t('account.checkout.copy')}
              </button>
            </div>
          ) : null}
          {invoice.txid ? (
            <p className="acc-note" dir="ltr">
              txid: <code className="break-all">{invoice.txid}</code>
            </p>
          ) : null}
          {invoice.status === 'underpaid' ? (
            <p role="status" className="alert alert-warning">
              {t('account.checkout.underpaid')}
            </p>
          ) : null}
          {invoice.status === 'expired' ? (
            <p role="status" className="alert alert-warning">
              {t('account.checkout.expired')}
            </p>
          ) : null}
          {invoice.status === 'confirmed' ? (
            <p role="status" className="alert alert-success">
              {t('account.checkout.confirmed')}
            </p>
          ) : null}
          {!live(invoice) ? (
            <button type="button" className="btn btn-ghost mt-3" onClick={clearInvoice}>
              {t('account.checkout.newRequest')}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <SegmentedControl<'topup' | 'plan'>
            idBase="acc-checkout-mode"
            value={mode}
            onChange={(next) => {
              setMode(next)
              setError('')
            }}
            options={[
              { value: 'topup', label: t('account.checkout.modeTopup') },
              { value: 'plan', label: t('account.checkout.modePlan') },
            ]}
          />
          {mode === 'topup' ? (
            <div className="acc-checkout-topup">
              <label className="acc-field">
                <span className="data-label">{t('account.checkout.amountLabel')}</span>
                <input
                  dir="ltr"
                  className="field"
                  type="number"
                  inputMode="decimal"
                  min={sale.min_topup_usdt}
                  step="1"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder={String(sale.min_topup_usdt)}
                />
              </label>
              <p className="acc-note">
                {t('account.checkout.chunksPreview', {
                  chunks: topupValid ? fa(Math.floor(amountValue * sale.chunks_per_usdt)) : '—',
                })}
              </p>
            </div>
          ) : (
            <div
              className="acc-checkout-plans"
              role="radiogroup"
              aria-label={t('account.checkout.modePlan')}
            >
              {sale.plans.map((item) => (
                <label
                  key={item.id}
                  className={`acc-checkout-plan${item.id === effectivePlanId ? ' is-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="acc-checkout-plan"
                    value={item.id}
                    checked={item.id === effectivePlanId}
                    onChange={() => setPlanId(item.id)}
                  />
                  <span className="acc-checkout-plan-name">{item.name_fa || item.name_en}</span>
                  <span className="acc-checkout-plan-price">{usd(item.price_usdt)}</span>
                  <span className="acc-checkout-plan-chunks">
                    {t('account.checkout.planChunks', { chunks: fa(item.chunks), days: fa(item.days) })}
                  </span>
                </label>
              ))}
            </div>
          )}
          {error ? (
            <p role="alert" className="alert alert-error mt-3">
              {error}
            </p>
          ) : null}
          <button
            type="button"
            className="btn btn-primary mt-3"
            onClick={() => void openInvoice()}
            disabled={mode === 'topup' && !topupValid}
          >
            {mode === 'topup'
              ? t('account.checkout.openTopup')
              : plan
                ? t('account.checkout.openPlan', { plan: plan.name_fa || plan.name_en })
                : t('account.checkout.openTopup')}
          </button>
        </>
      )}
    </Section>
  )
}

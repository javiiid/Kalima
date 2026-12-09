/**
 * The readiness checklist, overview-only.
 *
 * Phase 1: three items, all of them steps any reader must eventually clear --
 * a proven address, a first book, a first completed translation. Glossaries
 * and memory left the list: they make translations *better*, so they are
 * tiles to explore, not conditions the ring counts.
 */
import { Link } from 'react-router-dom'
import { fa } from '@/lib/format'
import { readinessPercent, type ReadinessItem } from '@/lib/account.ts'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { Glyph } from '@/components/Glyph'
import { ReadinessRing, Section } from './shared'
import { READINESS_KEY } from '@/lib/accountLabels.ts'

export function ReadinessPanel({ items }: { items: ReadinessItem[] }) {
  const { t } = useLanguage()
  const done = items.filter((item) => item.done).length
  return (
    <Section
      id="readiness"
      icon="spark"
      title={t('account.readiness.title')}
      action={
        <span className="badge">
          {t('account.readiness.percent', { done: fa(done), total: fa(items.length) })}
        </span>
      }
      note={t('account.readiness.note')}
    >
      <div className="acc-readiness">
        <ReadinessRing percent={readinessPercent(items)} caption={t('account.readiness.short')} />
        <ul className="acc-check">
          {items.map((item) => {
            const keys = READINESS_KEY[item.id]
            return (
              <li key={item.id} className="acc-check-item" data-done={item.done}>
                <span className="acc-check-mark" aria-hidden="true">
                  {item.done ? <Glyph name="check" size={14} /> : null}
                </span>
                <div className="acc-check-body">
                  <span className="acc-check-title">{t(keys.title)}</span>
                  <span className="acc-check-hint">{t(keys.hint)}</span>
                </div>
                {item.done ? (
                  <span className="badge badge-success">{t('account.readiness.done')}</span>
                ) : (
                  <Link to={item.to} className="btn btn-ghost">
                    {t('account.readiness.do')}
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </Section>
  )
}

/**
 * One help article: /help/articles/:slug.
 *
 * Deep-linkable, refresh-safe and history-friendly: the slug resolves from the
 * URL alone, so Back/Forward and a pasted link all land here. An unknown slug
 * renders the same designed empty state as the rest of the app, never a blank
 * page. The "back" link returns to the exact search the reader came from (kept
 * in location state, not in the URL, so copied links stay clean).
 *
 * The body is a two-column reading layout: prose at a 48rem measure, with the
 * table of contents as a sticky rail. On phones the rail becomes a compact row
 * of jump links above the prose, so the article still starts near the top.
 */
import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { articleReadingMinutes } from '@/lib/help.ts'
import type { HelpBlock } from '@/lib/help.ts'
import { useHelpCorpus, categoryLabel } from '@/help/corpus'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { fa, faDate } from '@/lib/format'
import { PageHeader } from '@/components/ui/PageHeader'
import './help.css'

function Block({ block }: { block: HelpBlock }) {
  switch (block.kind) {
    case 'paragraph':
      return <p>{block.text}</p>
    case 'steps':
      return (
        <ol className="help-steps">
          {block.items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ol>
      )
    case 'note':
      return <p className="alert alert-info">{block.text}</p>
    case 'warning':
      return <p className="alert alert-warning" role="alert">{block.text}</p>
    case 'code':
      return (
        <pre className="help-code" dir="ltr">
          {block.label ? <span className="help-code-label">{block.label}</span> : null}
          {block.code}
        </pre>
      )
  }
}

export function HelpArticlePage() {
  const { t } = useLanguage()
  const { corpus } = useHelpCorpus()
  const { slug } = useParams()
  const location = useLocation()
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle')

  const article = corpus.articles.find((a) => a.slug === slug)
  const from = (location.state as { from?: unknown } | null)?.from
  const backTo = typeof from === 'string' && from.startsWith('/help') ? from : '/help'

  if (!article) {
    return (
      <main className="page help-article-page">
        <PageHeader
          eyebrow={t('help.eyebrow')}
          title={t('help.notFound')}
          subtitle={t('help.notFoundBody')}
          titleId="help-article-title"
          actions={
            <Link to="/help" className="btn btn-primary">
              {t('help.backToHelp')}
            </Link>
          }
        />
      </main>
    )
  }

  const related = article.relatedSlugs.flatMap((relatedSlug) =>
    corpus.articles.filter((a) => a.slug === relatedSlug),
  )

  const copyLink = async () => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard')
      await navigator.clipboard.writeText(window.location.href)
      setCopied('ok')
    } catch {
      setCopied('fail')
    }
  }

  const copyLabel = copied === 'ok' ? t('help.copied') : t('help.copyLink')

  return (
    <main className="page help-article-page">
      <nav className="help-crumb" aria-label={t('help.breadcrumb')}>
        <Link to="/help">{t('help.breadcrumb')}</Link>
        <span>{categoryLabel(t, article.category)}</span>
        <span aria-current="page">{article.title}</span>
      </nav>

      <PageHeader
        eyebrow={categoryLabel(t, article.category)}
        title={article.title}
        subtitle={article.summary}
        titleId="help-article-title"
      />

      <div className="help-article-meta">
        <span>{t('help.readingMinutes', { n: fa(articleReadingMinutes(article)) })}</span>
        <span aria-hidden="true">·</span>
        <span>{t('help.reviewedAt', { date: faDate(article.reviewedAt) })}</span>
        <button type="button" className="btn btn-ghost help-copy" onClick={() => void copyLink()}>
          {copyLabel}
        </button>
        {copied === 'fail' ? (
          <span className="help-copy-error" role="status">
            {t('help.copyFailed')}
          </span>
        ) : null}
      </div>

      <div className="help-article-layout">
        {article.sections.length > 1 ? (
          <aside className="help-article-aside" aria-label={t('help.toc')}>
            <nav className="surface-card help-toc">
              <h2 className="help-toc-title">{t('help.toc')}</h2>
              <ul>
                {article.sections.map((section) => (
                  <li key={section.id}>
                    <a href={`#sec-${section.id}`}>{section.heading}</a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>
        ) : null}

        <article className="help-article-body" aria-labelledby="help-article-title">
          {article.sections.map((section) => (
            <section
              key={section.id}
              id={`sec-${section.id}`}
              className="help-section"
              aria-labelledby={`sec-h-${section.id}`}
            >
              <h2 id={`sec-h-${section.id}`}>{section.heading}</h2>
              <div className="help-prose">
                {section.blocks.map((block, index) => (
                  <Block key={index} block={block} />
                ))}
              </div>
            </section>
          ))}

          {related.length > 0 ? (
            <section aria-label={t('help.related')} className="help-related">
              <h2 className="help-section-title">{t('help.related')}</h2>
              <ul className="help-grid">
                {related.map((item) => (
                  <li key={item.slug}>
                    <Link to={`/help/articles/${item.slug}`} className="surface-card card-link help-card">
                      <h3 className="help-card-title">{item.title}</h3>
                      <p className="help-card-summary">{item.summary}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="control-row help-article-back">
            <Link to={backTo} className="btn btn-secondary">
              {backTo === '/help' ? t('help.backToHelp') : t('help.backToResults')}
            </Link>
          </div>
        </article>
      </div>
    </main>
  )
}

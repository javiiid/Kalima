import { Link } from 'react-router-dom'
import { NavIcon } from '@/components/NavIcon'
import type { NavIconName } from '@/components/nav'
import { Reveal, RevealGroup, RevealItem } from '@/components/motion/Reveal'
import { useLanguage } from '@/i18n/useLanguage.ts'
import type { StringKey } from '@/i18n/fa.ts'
import './not-found.css'

/**
 * A lost route is still a product surface.
 *
 * The page names the situation, keeps one clear way back to the work, and
 * lists the real destinations in the same order as the rail. It is not a
 * second navigation model: every card resolves to a mounted route in
 * App.tsx, and the labels come from the same dictionary keys the rail
 * uses. The decorative map is aria-hidden and carries no text.
 */
interface Destination {
  to: string
  label: StringKey
  note: StringKey
  icon: NavIconName
}

const DESTINATIONS: readonly Destination[] = [
  { to: '/', label: 'nav.dashboard', note: 'notFound.note.dashboard', icon: 'dashboard' },
  { to: '/workspace', label: 'nav.workspace', note: 'notFound.note.workspace', icon: 'add' },
  { to: '/library', label: 'nav.library', note: 'notFound.note.library', icon: 'library' },
  { to: '/jobs', label: 'nav.jobs', note: 'notFound.note.jobs', icon: 'monitor' },
  { to: '/convert', label: 'nav.convert', note: 'notFound.note.convert', icon: 'convert' },
  { to: '/help', label: 'nav.help', note: 'notFound.note.help', icon: 'help' },
  { to: '/account', label: 'nav.account', note: 'notFound.note.account', icon: 'account' },
]

export function NotFoundPage() {
  const { t } = useLanguage()

  return (
    <main className="page notfound-page">
      <Reveal as="header" className="notfound-hero">
        <div className="notfound-hero-text">
          <p className="notfound-eyebrow">{t('notFound.eyebrow')}</p>
          <h1 className="notfound-title">{t('notFound.title')}</h1>
          <p className="notfound-body">{t('notFound.body')}</p>
          <Link to="/" className="btn btn-primary notfound-home">
            {t('notFound.home')}
          </Link>
        </div>
        <svg className="notfound-map" viewBox="0 0 240 160" aria-hidden="true" focusable="false">
          <path
            className="notfound-map-line"
            d="M8 112 H56 L82 70 H132 L158 112 H196"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="5 7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="8" cy="112" r="3.5" fill="currentColor" />
          <circle cx="56" cy="112" r="3.5" fill="currentColor" />
          <circle cx="82" cy="70" r="3.5" fill="currentColor" />
          <path
            className="notfound-map-x"
            d="M190 96 l14 14 M204 96 l-14 14"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </Reveal>

      <RevealGroup className="notfound-grid" amount={0.05}>
        {DESTINATIONS.map((item) => (
          <RevealItem key={item.to} as="div">
            <Link to={item.to} className="notfound-card">
              <span className="notfound-card-icon" aria-hidden="true">
                <NavIcon name={item.icon} size={22} />
              </span>
              <span className="notfound-card-title">{t(item.label)}</span>
              <span className="notfound-card-note">{t(item.note)}</span>
              <span className="notfound-card-go" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14" />
                  <path d="m12 5 7 7-7 7" />
                </svg>
              </span>
            </Link>
          </RevealItem>
        ))}
      </RevealGroup>

      <p className="notfound-hint">{t('notFound.hint')}</p>
    </main>
  )
}

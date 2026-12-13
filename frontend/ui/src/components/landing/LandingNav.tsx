/**
 * The landing navigation.
 *
 * Sticky, transparent at rest, and it grows a hairline and a blurred ink
 * backdrop once the page has scrolled -- so the brand sits on the hero artwork
 * at the top and on a legible surface the moment there is content behind it.
 *
 * AUTH
 * ----
 * The CTA is auth-aware but does not invent an auth system: it reads the same
 * `api.authMe()` the rest of the app reads, and points at the routes that
 * already exist (`/signup`, `/login`, `/dashboard`). While the check is in
 * flight the CTA shows the signed-out label and the signed-out destination,
 * because a visitor arriving cold is overwhelmingly a signed-out visitor and a
 * spinner in a nav bar is worse than a link that turns out to be right anyway.
 *
 * `Link` from react-router, never a bare anchor: an anchor reloads the whole
 * app, which drops the warm settings query and re-runs the auth check.
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import type { StringKey } from '@/i18n/fa.ts'
import { scrollToSection } from '@/lib/landingScroll.ts'
import { KalimaMark, KalimaWordmark } from '../AppShell'
import { ArrowRightIcon, CloseIcon, MenuIcon } from './LandingIcons'
import { LandingLanguageSwitch } from './LandingLanguageSwitch'

type T = (key: StringKey, vars?: Record<string, string | number>) => string

export interface NavSection {
  id: string
  label: StringKey
}

interface Props {
  t: T
  loggedIn: boolean | null
  primaryHref: string
  primaryLabel: string
  sections: readonly NavSection[]
}

export function LandingNav({ t, loggedIn, primaryHref, primaryLabel, sections }: Props) {
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState('')

  /**
   * One handler for the desktop links and the mobile sheet.
   *
   * `preventDefault` only when the section was actually found: if the id names
   * nothing (a section that failed to render), the click falls through to the
   * browser's own anchor behaviour rather than doing nothing at all.
   */
  const onSectionClick = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    if (scrollToSection(id)) event.preventDefault()
  }

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  /*
    Scroll spy, ported from Craft's `layout/Nav.tsx`.

    Craft observes every `section[id]` with a `-40% 0px -55% 0px` rootMargin,
    which shrinks the viewport to a thin band just above centre. A section is
    "active" only while it crosses that band, so the marker changes once per
    section rather than flickering between two during a long scroll.

    The observer is built once and re-armed only when the section list changes.
    Sections that are not on the page are skipped rather than throwing, because
    the landing renders conditionally and a missing id is not an error.
  */
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const ids = sections.map((section) => section.id)
    const nodes = ids
      .map((id) => document.getElementById(id))
      .filter((node): node is HTMLElement => node !== null)
    if (nodes.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActive(entry.target.id)
        })
      },
      { rootMargin: '-40% 0px -55% 0px' },
    )

    nodes.forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [sections])

  // Escape closes the sheet, and the body is locked while it is open so the
  // page behind does not scroll under the menu on a phone.
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open])

  return (
    <>
      <header className="k-nav" data-scrolled={scrolled ? 'true' : 'false'}>
        <div className="k-container k-nav-inner">
          {/*
            The official lockup: the supplied symbol and the supplied wordmark,
            both from `KALIMA-Brand-Assets`, side by side. The wordmark used to
            be the product name set in the UI font, which is a different piece
            of artwork from the brand's lettering — the brief's "not two
            unrelated elements" is exactly that mismatch.

            The wordmark is the Latin artwork, so it is shown as-is rather than
            swapped for a Persian string: it is a logo, not a label, and the
            accessible name on the link still carries the localized product
            name for a screen reader. `variant="dark"` pins both to the white
            artwork because the landing header is a fixed ink surface in both
            app themes.
          */}
          <Link to="/landing" className="k-brand" aria-label={t('landing.nav.brand')}>
            <KalimaMark size={30} variant="dark" />
            <KalimaWordmark width={92} variant="dark" className="k-brand-word" />
            <span className="k-brand-dot" aria-hidden="true" />
          </Link>

          <nav className="k-nav-links" aria-label={t('landing.nav.brand')}>
            {sections.map((section) => {
              const isActive = active === section.id
              return (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  className="k-nav-link"
                  onClick={(event) => onSectionClick(event, section.id)}
                  aria-current={isActive ? 'location' : undefined}
                >
                  {/*
                    The indicator is a single element that moves between links
                    rather than one per link fading in and out. Craft does this
                    with `layoutId` in `Nav.tsx`; the library measures the old
                    and new boxes and springs between them, so the marker reads
                    as one object sliding down the bar instead of four separate
                    highlights. `layoutId` is what makes two mounts the same
                    object -- without it each link animates on its own.
                  */}
                  {isActive ? (
                    <motion.span
                      layoutId="k-nav-indicator"
                      className="k-nav-indicator"
                      aria-hidden="true"
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    />
                  ) : null}
                  <span className="k-nav-link-label">{t(section.label)}</span>
                </a>
              )
            })}
          </nav>

          <div className="k-nav-actions">
            <LandingLanguageSwitch t={t} />
            {loggedIn ? null : (
              <Link to="/login" className="k-nav-signin">
                {/*
                  The label is duplicated as a `data-label` attribute rather than
                  a second DOM node: `::after` paints the emerald copy that wipes
                  in over it, so the accessible name stays one clean string and
                  nothing is announced twice.
                */}
                <span className="k-nav-signin-label" data-label={t('landing.nav.login')}>
                  {t('landing.nav.login')}
                </span>
              </Link>
            )}
            <Link to={primaryHref} className="k-btn k-btn-primary k-nav-cta">
              <span className="k-nav-cta-label">{primaryLabel}</span>
            </Link>
            <button
              type="button"
              className="k-menu-btn"
              aria-expanded={open}
              aria-controls="landing-menu"
              aria-label={open ? t('landing.nav.close') : t('landing.nav.menu')}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? <CloseIcon size={20} /> : <MenuIcon size={20} />}
            </button>
          </div>
        </div>
      </header>

      {open ? (
        <div className="k-nav-sheet" id="landing-menu">
          <nav className="k-mobile-nav" aria-label={t('landing.nav.brand')}>
            {sections.map((section, index) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="k-mobile-link"
                onClick={(event) => {
                  onSectionClick(event, section.id)
                  setOpen(false)
                }}
                /*
                  Craft's mobile menu (`Nav.tsx`) gives each row a 50ms
                  increasing delay, so the sheet reads as a list arriving
                  rather than a block appearing. It is a CSS animation rather
                  than a motion component because the sheet itself already
                  animates in and nesting two entrance systems on one mount is
                  how a menu ends up arriving twice.
                */
                style={{ animationDelay: `${index * 50}ms` }}
              >
                <span className="k-mobile-index" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                {t(section.label)}
                <ArrowRightIcon size={16} />
              </a>
            ))}
          </nav>
          <div className="k-mobile-actions">
            <Link to={primaryHref} className="k-btn k-btn-primary" onClick={() => setOpen(false)}>
              {primaryLabel}
            </Link>
            {loggedIn ? null : (
              <Link to="/login" className="k-btn k-btn-ghost" onClick={() => setOpen(false)}>
                {t('landing.nav.login')}
              </Link>
            )}
          </div>
          {/*
            The switch also lives in the sheet. On a narrow bar it is visible
            already, but a visitor who has opened the menu is looking for
            navigation, and language is navigation on this page.
          */}
          <div className="k-mobile-lang">
            <LandingLanguageSwitch t={t} inline />
          </div>
          <p className="k-mobile-note">{t('landing.cta.note')}</p>
        </div>
      ) : null}
    </>
  )
}

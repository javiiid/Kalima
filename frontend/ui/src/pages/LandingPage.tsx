/**
 * Kalima landing page — INK / PAPER / EMERALD.
 *
 * The public face of the product, rendered outside `AppShell` (see the
 * standalone branch in `App.tsx`) so it carries no rail and no bottom bar.
 *
 * WHY THE REVEAL LIVES HERE
 * -------------------------
 * One observer for the whole page, armed once on mount, rather than a hook per
 * section. A per-section observer means six IntersectionObservers watching the
 * same viewport and firing in an order nobody controls, which is how scroll
 * reveals end up feeling random instead of sequential.
 *
 * The failure mode is handled explicitly: elements are only hidden once the
 * observer is actually attached (`is-armed`), so if `IntersectionObserver` is
 * missing or throws, nothing is ever hidden and the page is simply static. A
 * reveal system that hides content it cannot later show is worse than no
 * animation at all.
 */
import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { LandingNav, type NavSection } from '../components/landing/LandingNav'
import { HeroSection } from '../components/landing/HeroSection'
import { LanguageSection } from '../components/landing/LanguageSection'
import { ArgumentSection } from '../components/landing/ArgumentSection'
import { StatementSection } from '../components/landing/StatementSection'
import { FormatsSection } from '../components/landing/FormatsSection'
import { ShowcaseSection } from '../components/landing/ShowcaseSection'
import { CapabilitiesSection } from '../components/landing/CapabilitiesSection'
import { ReadingSection } from '../components/landing/ReadingSection'
import { WorkflowSection } from '../components/landing/WorkflowSection'
import { FinalCtaSection } from '../components/landing/FinalCtaSection'
import { LandingFooter } from '../components/landing/LandingFooter'
import './landing.css'

const SECTIONS: readonly NavSection[] = [
  { id: 'product', label: 'landing.nav.product' },
  { id: 'capabilities', label: 'landing.nav.capabilities' },
  { id: 'reading', label: 'landing.nav.reading' },
  { id: 'workflow', label: 'landing.nav.workflow' },
]

/**
 * Arms and reveals every `[data-reveal]` on the page.
 *
 * Returns the ref the page root must carry. The observer is created once and
 * disconnected on unmount; each element is unobserved as soon as it has been
 * revealed, so scrolling back up does not re-run anything.
 *
 * TWO KINDS OF TARGET
 * -------------------
 * 1. A bare `[data-reveal]` reveals itself when it enters the viewport.
 * 2. A `[data-reveal-group]` is a container whose `[data-reveal]` children
 *    arrive in sequence. The group is what gets observed, and it is never
 *    hidden itself -- only its children are. That matters: a hidden container
 *    would take its children's layout box with it, and the stagger would be
 *    measured against a collapsed element.
 *
 *    The delay is written to `--k-reveal-delay` per child, so the timing lives
 *    in CSS next to the transition it drives and a child can override its own
 *    index if the visual order differs from the DOM order.
 *
 * WHY ONE OBSERVER
 * ----------------
 * A per-section observer means six IntersectionObservers watching the same
 * viewport and firing in an order nobody controls, which is how scroll reveals
 * end up feeling random instead of sequential.
 *
 * The failure mode is handled explicitly: elements are only hidden once the
 * observer is actually attached (`is-armed`), so if `IntersectionObserver` is
 * missing or throws, nothing is ever hidden and the page is simply static. A
 * reveal system that hides content it cannot later show is worse than no
 * animation at all.
 */
function useReveal() {
  const ref = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const root = ref.current
    if (!root) return

    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'))
    const groups = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal-group]'))
    if (items.length === 0 && groups.length === 0) return

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || typeof IntersectionObserver === 'undefined') {
      items.forEach((el) => el.classList.add('is-visible'))
      return
    }

    // Arm first, then observe. If arming threw, nothing would be hidden.
    items.forEach((el) => el.classList.add('is-armed'))

    // Children of a group are already in `items`; give each its index so the
    // sequence is the DOM order within its own group, not the page order.
    groups.forEach((group) => {
      const children = Array.from(group.querySelectorAll<HTMLElement>('[data-reveal]'))
      children.forEach((child, index) => {
        child.style.setProperty('--k-reveal-delay', `${Math.min(index, 8) * 70}ms`)
      })
    })

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return
          const target = entry.target as HTMLElement
          if (target.hasAttribute('data-reveal-group')) {
            target
              .querySelectorAll<HTMLElement>('[data-reveal]')
              .forEach((child) => child.classList.add('is-visible'))
            /*
              The group itself is marked too, and it is the only element here
              that is marked without being hidden: only its children are armed,
              so this class has no visual effect of its own. It exists as a
              signal for motion *inside* a group -- a card whose artefact should
              animate when the card arrives. Without it the children arrive and
              their contents have nothing to hang off, because the group is the
              only element that knows the whole band has been reached.
            */
            target.classList.add('is-visible')
          } else {
            target.classList.add('is-visible')
          }
          observer.unobserve(target)
        })
        sweep()
      },
      { threshold: 0.1, rootMargin: '0px 0px -6% 0px' },
    )

    /**
     * Reveal anything the viewport has already passed.
     *
     * Without this, a jump leaves content invisible: an anchor link
     * (`#workflow` from the hero CTA), a restored scroll position, or a fast
     * flick can move an element from below the fold to above it in one frame,
     * and its intersection ratio never changes -- so the observer never fires
     * for it and it sits at `opacity: 0` until the reader scrolls back up.
     *
     * The sweep runs on every observer callback, which is exactly when the
     * page has moved, and marks anything now at or above the fold as visible
     * with no transition. Content that was skipped should appear, not perform.
     */
    function sweep() {
      items.forEach((el) => {
        if (el.classList.contains('is-visible')) return
        if (el.getBoundingClientRect().top >= window.innerHeight) return
        el.classList.add('is-visible', 'is-instant')
      })
      // A group whose children were swept past must also be marked, or the
      // motion inside it would wait for a callback that is never coming.
      groups.forEach((group) => {
        if (group.classList.contains('is-visible')) return
        if (group.getBoundingClientRect().top >= window.innerHeight) return
        group.classList.add('is-visible', 'is-instant')
      })
    }

    // A group is observed instead of its children: one entry per band of the
    // page rather than one per card, and the whole band commits together.
    groups.forEach((group) => observer.observe(group))
    items.forEach((el) => {
      if (!el.closest('[data-reveal-group]')) observer.observe(el)
    })

    // Anything already above the fold on load (a deep link, a restored scroll)
    // is shown at once rather than waiting for a callback that will not come.
    sweep()

    return () => observer.disconnect()
  }, [])

  return ref
}

/**
 * Whether anyone is signed in.
 *
 * `null` means "not known yet". The nav and the CTAs treat `null` as signed
 * out, because a cold visitor is overwhelmingly signed out and a nav bar that
 * flickers from "Start" to "Dashboard" is worse than one that settles once.
 */
function useAuthState() {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null)

  useEffect(() => {
    let alive = true
    api
      .authMe()
      .then((res) => {
        if (alive) setLoggedIn(Boolean(res?.user))
      })
      .catch(() => {
        if (alive) setLoggedIn(false)
      })
    return () => {
      alive = false
    }
  }, [])

  return loggedIn
}

export function LandingPage() {
  const { t, lang, dir } = useLanguage()
  const revealRef = useReveal()
  const loggedIn = useAuthState()

  useEffect(() => {
    document.title = 'Kalima \u2014 Every Book. Every Language. Nothing Lost.'
  }, [])

  const primaryHref = loggedIn ? '/dashboard' : '/signup'
  const primaryLabel = loggedIn ? t('landing.nav.ctaLoggedIn') : t('landing.nav.cta')

  return (
    <div ref={revealRef} className="k-landing" lang={lang} dir={dir}>
      <a href="#main" className="k-skip">
        {t('shell.skip')}
      </a>

      <LandingNav
        t={t}
        loggedIn={loggedIn}
        primaryHref={primaryHref}
        primaryLabel={primaryLabel}
        sections={SECTIONS}
      />

      {/*
        `.page` is the shared page contract: it is what tells the responsive
        test that this page does not own a second gutter. `landing.css` zeroes
        its padding and gives the landing its own wider editorial gutter, so the
        class is carried without its usual effect.
      */}
      <main className="page" id="main" tabIndex={-1}>
        <HeroSection t={t} loggedIn={loggedIn} />

        <div className="k-container">
          <div className="k-proof-strip" data-reveal>
            <div className="k-proof-cell">
              <span className="k-proof-cell-value">{t('landing.proof.formats.value')}</span>
              <span className="k-proof-cell-label">{t('landing.proof.formats.label')}</span>
            </div>
            <div className="k-proof-cell">
              <span className="k-proof-cell-value">{t('landing.proof.outputs.value')}</span>
              <span className="k-proof-cell-label">{t('landing.proof.outputs.label')}</span>
            </div>
            <div className="k-proof-cell">
              <span className="k-proof-cell-value">{t('landing.proof.workshop.value')}</span>
              <span className="k-proof-cell-label">{t('landing.proof.workshop.label')}</span>
            </div>
            <div className="k-proof-cell">
              <span className="k-proof-cell-value">{t('landing.proof.reader.value')}</span>
              <span className="k-proof-cell-label">{t('landing.proof.reader.label')}</span>
            </div>
          </div>
        </div>

        <LanguageSection t={t} />

        <div data-reveal>
          <ArgumentSection t={t} />
        </div>

        {/*
          The statement sits directly after the argument, and deliberately so:
          the argument lays the two answers side by side and this band states
          the conclusion at full volume. It is not wrapped in `data-reveal` —
          it owns its own scroll timeline, and a reveal fade on top of a pinned
          band would fight the entrance the timeline already performs.
        */}
        <StatementSection t={t} />

        {/*
          The formats band follows the statement because it answers the
          question the statement raises: the argument is that a book is a
          whole unit of work, and the immediate follow-up is "in what, out
          what". It is full-bleed and scroll-scrubbed, so it is not wrapped in
          `data-reveal` either.
        */}
        <FormatsSection t={t} />

        <div data-reveal>
          <ShowcaseSection t={t} />
        </div>

        <div data-reveal>
          <CapabilitiesSection t={t} />
        </div>

        <div data-reveal>
          <ReadingSection t={t} />
        </div>

        <div data-reveal>
          <WorkflowSection t={t} />
        </div>

        <div data-reveal>
          <FinalCtaSection t={t} loggedIn={loggedIn} />
        </div>
      </main>

      <LandingFooter t={t} loggedIn={loggedIn} />
    </div>
  )
}

import { useLocation, useNavigate } from 'react-router-dom'
import { useCallback, useEffect, useMemo, useRef, type MouseEvent, type ReactNode } from 'react'
import { motion, useMotionValueEvent } from 'motion/react'
import { useQuery } from '@tanstack/react-query'
import { useTheme } from '@/hooks/useTheme'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { useLanguageChange } from '@/i18n/useLanguageChange.ts'
import { languageAtLoad } from '@/lib/languageSync.ts'
import { languageTouchedThisSession } from '@/i18n/state.ts'
import type { StringKey } from '@/i18n/fa.ts'
import { api } from '@/lib/api'
import { NAV_GROUPS, activeNavId } from './nav'
import { NavIcon } from './NavIcon'
import { MobileNav } from './MobileNav'
import { AccountControl } from './sidebar/AccountMenu'
import {
  LiquidGlassExpandableSidebar,
  type GlassNavItem,
} from './sidebar/LiquidGlassSidebar'
import { useRailState, type RailState } from './sidebar/useRailState.ts'

/**
 * The rail's width transition.
 *
 * RIVA animates `width` with `SPRING_SOFT` (`stiffness: 300, damping: 26`).
 * The spring itself now lives in `useRailState`, because the content offset has
 * to read the same value frame by frame — see the note there. `MotionConfig` at
 * the app root collapses `animate` props for reduced motion, and the hook
 * additionally jumps its own spring for the same preference.
 */

/**
 * The KALIMA symbol — the official brand mark.
 *
 * ## What this is now
 *
 * The official asset package (`KALIMA-Brand-Assets/`) ships a monochrome
 * production system: a book-shaped K **symbol**, two distinct **wordmarks**
 * (a standalone geometric one and the lettering extracted from the primary
 * lockup), and a full primary lockup with the tagline. The previous mark was a
 * hand-drawn "document → arrow → panel" illustration in the brand orange; it
 * is retired.
 *
 * The symbol is the right asset for every compact UI slot, and the guidelines
 * say so explicitly: below 256px the primary lockup's tagline stops being
 * readable, so "prefer the symbol or a wordmark where the whole lockup cannot
 * fit" (§7). Every surface in this app renders the mark at 28–34px.
 *
 * ## Why two files and not `currentColor`
 *
 * The package is strictly two-colour: black on light surfaces, white on dark
 * ones (§5). A single file recoloured with `currentColor` would work for the
 * symbol, but the same component also serves the wordmark, and keeping one
 * rule for both is simpler than one rule for each. `useTheme` rather than
 * reading the class off `<html>`, so the mark swaps the instant the toggle is
 * pressed instead of on the next unrelated render.
 *
 * ## Proportions
 *
 * The symbol's master viewBox is 272 × 291 — a ratio of 0.9347, *not* 1:1
 * (§8). Rendering it in a square box would stretch it, which §9 forbids, so
 * the width is derived from the height rather than assumed equal to it.
 */
const SYMBOL_RATIO = 272 / 291

export function KalimaMark({
  size = 34,
  variant = 'auto',
}: {
  /** The rendered height in px. Width follows the master's aspect ratio. */
  size?: number
  /**
   * `auto` keeps the mark in step with the app theme, which is what every
   * existing surface wants. The landing page is a fixed ink surface regardless
   * of the app theme, so it asks for `dark` explicitly rather than showing the
   * light-surface artwork on a near-black page.
   */
  variant?: 'auto' | 'dark' | 'light'
}) {
  const { theme } = useTheme()
  const resolved = variant === 'auto' ? theme : variant
  return (
    <img
      src={
        resolved === 'dark'
          ? '/brand/kalima-symbol-white.svg'
          : '/brand/kalima-symbol-black.svg'
      }
      alt=""
      width={Math.round(size * SYMBOL_RATIO)}
      height={size}
      className="flex-none"
      /* Decorative: the product name is right beside it in text, so announcing
         the image too would read the name twice. */
    />
  )
}

/**
 * The wordmark that belongs with the symbol — the lettering extracted from the
 * primary lockup.
 *
 * ## Why this one and not the standalone wordmark
 *
 * The package ships two distinct wordmarks and the guidelines keep them apart
 * (§2, §9): a standalone geometric one, and the lettering inside the primary
 * lockup. The primary lockup is *symbol + this lettering*, so pairing the
 * symbol with this file reproduces the official composition without the
 * tagline — which is exactly what a rail brand row needs. Using the standalone
 * wordmark beside the symbol would be two assets from two different
 * compositions sitting next to each other.
 *
 * The master viewBox is 518 × 88 (ratio 5.8864), so the height is derived from
 * the width and the artwork is never squeezed (§9).
 */
export function KalimaLockupWordmark({
  width = 96,
  variant = 'auto',
  className,
}: {
  width?: number
  variant?: 'auto' | 'dark' | 'light'
  className?: string
}) {
  const { theme } = useTheme()
  const resolved = variant === 'auto' ? theme : variant
  return (
    <img
      src={
        resolved === 'dark'
          ? '/brand/kalima-lockup-wordmark-white.svg'
          : '/brand/kalima-lockup-wordmark-black.svg'
      }
      alt="KALIMA"
      width={width}
      height={Math.round((width * 88) / 518)}
      className={className ?? 'flex-none'}
    />
  )
}

/**
 * The official KALIMA wordmark — the supplied standalone lettering.
 *
 * Used only where the label is the Latin brand name. The guidelines keep the
 * two wordmark designs distinct (§2, §9): this is the geometric standalone
 * one, and it must not be merged into the primary lockup's lettering. A
 * Persian surface shows the localized name as text instead, because the
 * artwork is Latin-only and a Persian reader is owed the Persian name.
 *
 * The master viewBox is 738 × 104 (ratio 7.0962), so the height is derived
 * from the width and the artwork is never squeezed.
 */
export function KalimaWordmark({
  width = 96,
  variant = 'auto',
  className,
}: {
  width?: number
  variant?: 'auto' | 'dark' | 'light'
  className?: string
}) {
  const { theme } = useTheme()
  const resolved = variant === 'auto' ? theme : variant
  return (
    <img
      src={
        resolved === 'dark'
          ? '/brand/kalima-wordmark-white.svg'
          : '/brand/kalima-wordmark-black.svg'
      }
      alt="KALIMA"
      width={width}
      height={Math.round((width * 104) / 738)}
      className={className ?? 'flex-none'}
    />
  )
}

/**
 * The rail.
 *
 * It lives here, in the chrome that is on every page, rather than being copied
 * into individual pages. It used to appear on both the dashboard and the account
 * page, which meant two places to keep in step and no way to switch theme from
 * anywhere else -- the reader, the library and the workspace had no control at
 * all.
 */
export function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const { t } = useLanguage()
  const dark = theme === 'dark'
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={dark}
      /* The accessible name is fixed and `aria-pressed` carries the state.
         The name used to flip with the theme as well, so a screen reader in
         dark mode heard "turn on light mode, pressed" -- a label and a state
         that contradict each other. The tooltip may still name the action. */
      aria-label={t('shell.darkMode')}
      title={dark ? t('shell.darkModeOn') : t('shell.darkModeOff')}
      className="btn-icon"
    >
      <span key={dark ? 'dark' : 'light'} className="tool-swap">
        <ThemeIcon dark={dark} />
      </span>
    </button>
  )
}

/**
 * The language switch.
 *
 * Beside the theme switch in every chrome that carries one, for the same
 * reason: a preference that is only reachable from one page is not
 * reachable. The button names the *other* language in its own script --
 * "EN" here, "فا" there -- so it is readable whichever side you are on.
 */
export function LanguageToggle() {
  const { lang, t } = useLanguage()
  const changeLang = useLanguageChange()
  const english = lang === 'en'
  return (
    <button
      type="button"
      onClick={() => changeLang(english ? 'fa' : 'en')}
      aria-pressed={english}
      aria-label={t('shell.language')}
      title={t(english ? 'shell.languageToFa' : 'shell.languageToEn')}
      className="btn-icon btn-lang"
    >
      <GlobeIcon />
      <span aria-hidden="true">{english ? 'فا' : 'EN'}</span>
    </button>
  )
}

/**
 * Phase 0-3 (D-18): one silent sync per session.
 *
 * When the stored preference arrives, it wins over this browser's localStorage
 * -- the account travels between devices, the browser does not. A language
 * changed in this session (the toggle marks it) is never reverted by a slow
 * answer: the click the reader just made outranks a value the server held
 * before it existed. Best-effort by design: a failed query changes nothing,
 * because localStorage still rules when the server cannot answer.
 */
function LanguageSync() {
  const { lang, setLang } = useLanguage()
  const query = useQuery({
    queryKey: ['preferences'],
    queryFn: api.preferences,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
  })
  const applied = useRef(false)
  useEffect(() => {
    if (applied.current || !query.data) return
    applied.current = true
    if (languageTouchedThisSession()) return
    const next = languageAtLoad(lang, query.data.value.general.language ?? null)
    if (next !== lang) setLang(next)
  }, [query.data, lang, setLang])
  return null
}

/**
 * A globe on the same 24px / 1.75 stroke as `NavIcon`, so the language pill
 * reads as one of the set rather than as text in a box -- which is what the
 * bare "EN"/"فا" square was.
 */
function GlobeIcon() {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      <path d="M2 12h20" />
    </svg>
  )
}

/**
 * Sun in the light theme, moon in the dark one: the icon shows the theme that
 * is on. That is what `aria-pressed` reports, so the picture and the state agree
 * (the reverse -- showing where the press goes -- put a sun on a button that
 * says "dark mode: on").
 *
 * Drawn on the same 24px / 1.75 stroke as `NavIcon`. The glyphs it replaces
 * (U+2600, U+25D0) are text characters, so each platform drew them from a
 * different font -- an emoji-style sun on phones, a hairline half-circle on
 * Windows -- and neither matched the rail's outline icons.
 */
function ThemeIcon({ dark }: { dark: boolean }) {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {!dark ? (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </>
      ) : (
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      )}
    </svg>
  )
}

/**
 * The theme control, for the places that have a header of their own.
 *
 * The desktop rail carries one in its footer and `MobileNav` carries one in the
 * bar's chrome slot, so on every page at every width there is a way to reach
 * dark mode. `/account` states it as a preference too, so it is findable as one.
 */
export function ThemeToggleOnNarrow() {
  return <ThemeToggle />
}

/**
 * The rail.
 *
 * It was a floating rounded card with a 20px radius, a gradient logo tile and a
 * hover colour on every item. The brief asks for a flat, geometric, technical
 * surface with no decorative gradient, so this is now a full-height column
 * separated by a single border: no shadow, no rounded outer shape, and the
 * active item is marked by an inset edge rather than a filled pill.
 *
 * In RTL the active edge belongs on the right, where the reading direction
 * starts. `insetInlineStart` handles that without a second rule.
 *
 * It is `hidden` below `lg`, where `MobileNav` takes over. Both are in the DOM
 * at every width and the inactive one is `display: none`, which is what a screen
 * reader and a keyboard user need: a hidden landmark is skipped, and a
 * `visibility`-hidden one is still focusable and announces itself.
 */
export function Sidebar({ rail }: { rail: RailState }) {
  const { t } = useLanguage()
  const { pathname } = useLocation()
  const navigate = useNavigate()

  /* The rail's groups, resolved from the dictionary. `NAV_GROUPS` carries keys
     rather than strings so the model stays importable by `node --test`, which
     cannot render `t()`. */
  const groups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        label: t(group.labelKey),
        items: group.items.map((item) => ({
          id: item.to,
          href: item.to,
          label: t(`nav.${item.key}` as StringKey),
          icon: <NavIcon name={item.icon} size={18} />,
        })),
      })),
    [t],
  )

  /* The reference renders `<a href>` and hands the plain click to `onNavigate`
     with `event.preventDefault()` — that is exactly the hook a client router
     needs. A modified click (meta/ctrl/shift, middle button, `target=_blank`)
     is left alone by the component, so "open in a new tab" still works and
     lands on the real URL. */
  const onNavigate = useCallback(
    (item: GlassNavItem, event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault()
      navigate(item.href)
    },
    [navigate],
  )

  return (
    <motion.aside
      /* The rail's width is the interaction, and the spring lives in
         `useRailState` so the content offset can read the exact same value.
         `style` binds the already-animated MotionValue; `animate` would take
         keyframes and fight it.

         The pointer handlers are on this box rather than on the panel inside
         it: the aside is the rail's full footprint, so a pointer anywhere over
         the rail keeps it open, and the panel's own padding cannot create a
         dead strip that collapses it. */
      style={{ width: rail.widthMotion }}
      onPointerEnter={rail.onPointerEnter}
      onPointerLeave={rail.onPointerLeave}
      onFocusCapture={rail.onFocusCapture}
      onBlurCapture={rail.onBlurCapture}
      className="fixed inset-y-0 start-0 z-40 hidden py-2 ps-2 lg:block"
      data-collapsed={rail.visuallyCollapsed ? 'true' : 'false'}
    >
      <LiquidGlassExpandableSidebar
        groups={groups}
        activeId={activeNavId(pathname)}
        brand={t('shell.productName')}
        /* The official assets, exactly as the previous rail used them: the
           book-shaped K symbol at 30px and the lockup wordmark at 96px. They
           are images, not text, so they are passed as artwork and the product
           name stays the accessible label.

           No `brandDetail`. It would carry the tagline under the wordmark, and
           the tagline is not part of this composition: the brand guidelines put
           it in the primary lockup, where it is legible at 256px and up, and
           this rail renders the mark at 30px. The guidelines' own rule for that
           size is "prefer the symbol or a wordmark where the whole lockup
           cannot fit" (§7). */
        brandIcon={<KalimaMark size={30} />}
        /* The landing page's topbar lockup, reused verbatim: the same 30px
           symbol and the same 92px standalone wordmark, at the same 0.6rem
           gap. The rail previously used `KalimaLockupWordmark` — the lettering
           extracted from the primary lockup — which is a *different* piece of
           artwork from the one the landing header shows. Matching the topbar
           is the brief's first requirement, and it also settles a brand
           inconsistency: two surfaces were showing two different wordmarks. */
        brandWordmark={<KalimaWordmark width={92} className="gn-brand-word" />}
        expanded={rail.expanded}
        onNavigate={onNavigate}
        footer={<AccountControl visuallyCollapsed={rail.visuallyCollapsed} />}
      />
    </motion.aside>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useLanguage()
  /*
    The rail's width is owned here rather than inside `Sidebar`, because the
    content column has to clear whatever width the rail is currently showing —
    and that width now changes on hover. Two owners of one number is how the
    content ends up under the rail, so the state lives at the shell and both
    halves read it.

    The offset is published as `--rail-width` on the shell element and consumed
    by `sidebar.css` for `#content`. It is a custom property rather than an
    inline `marginInlineStart` so the value can animate with the rail: an inline
    margin would jump while the rail springs, and the content would visibly
    detach from it mid-transition.
  */
  const rail = useRailState()

  /*
    Publish the rail's live width to CSS.

    `useMotionValueEvent` fires on every frame of the spring, so the custom
    property tracks the rail's actual edge rather than its destination. Writing
    it in an effect on the target instead would move the content in one step
    while the rail travelled in many, which is the overlap the brief forbids.

    The write is a single `setProperty` on one element — no React render, no
    layout thrash beyond the one the browser already owes the rail.
  */
  const shellRef = useRef<HTMLDivElement>(null)
  /* The footprint, not the panel width: the panel is inset 8px from the
     viewport edge, so publishing only its width leaves the panel's outer edge
     under the content. See `RAIL_INSET` in `railState.ts`. */
  useMotionValueEvent(rail.footprintMotion, 'change', (value) => {
    shellRef.current?.style.setProperty('--rail-width', `${value}px`)
  })

  /* The first paint has to be right too: `change` only fires once the spring
     moves, and a rail restored as collapsed must not paint its content at the
     expanded offset for a frame. */
  useEffect(() => {
    shellRef.current?.style.setProperty('--rail-width', `${rail.footprintMotion.get()}px`)
  }, [rail.footprintMotion])

  return (
    /* No `min-h-dvh` on either div. `body` already owns the minimum height in
       tokens.css, and this stack had three of them: the body rule, this div and
       the content div. `dvh` is a *dynamic* unit -- it re-resolves when the
       mobile browser bar slides -- so three elements sized from it grew three
       times over, and the page became taller than its own content while you
       scrolled down it. That is the report: "I reach the end and there is more
       empty page below it."

       Growth is now content-driven, so the page is exactly as tall as what it
       holds. */
    <div
      ref={shellRef}
      /* No `background` here any more. The shell used to paint
         `--color-background` opaquely, which would sit on top of the ambient
         field and hide it completely. The field is the ground now; the shell
         and the content column are transparent over it, and `body` keeps
         `--color-background` as the fallback for the light theme and for any
         browser that drops the field. */
      data-rail-collapsed={rail.visuallyCollapsed ? 'true' : 'false'}
    >
      {/* The light the glass is made of. Decorative, fixed, `pointer-events:
          none`, and behind everything — see the block comment in
          `styles/sidebar.css`. It renders nothing in the light theme. */}
      <div className="ambient-field" aria-hidden="true">
        <span className="ambient-a" />
        <span className="ambient-b" />
        <span className="ambient-c" />
      </div>
      {/* The cursor-following light. It sits inside the shell, so it lights the
          product surfaces (dashboard, library, monitor, reader) and never the
          standalone landing or auth pages, which have their own fixed ink
          world. `position: fixed` and `pointer-events: none`, so it cannot
          scroll the page or intercept a click. */}
      <LanguageSync />
      {/* Focus is moved by hand instead of following the `#content` hash, so
          the URL does not pick up a fragment on every skip. */}
      <a
        href="#content"
        className="btn btn-primary skip-link"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('content')?.focus()
        }}
      >
        {t('shell.skip')}
      </a>
      <Sidebar rail={rail} />
      <MobileNav />
      {/*
        The shell owns two things and no more: the offset for the rail, and the
        space the fixed bottom bar needs. The gutter is the page's own, via
        `.page` -- it used to be `pe-6` here, so the horizontal padding lived in
        this file while the vertical lived in each page, and only on one side.

        `.app-content` clears the rail -- at its collapsed width, then at its
        open width while the rail is hovered or focused, both from tokens.css
        so the two widths animate together. `lg:pb-0` gives the bar's space
        back once the bar is not rendered. Without it every desktop page
        carries dead space at the bottom for a bar that is not there.
      */}
      <div
        className="ms-0 pb-[var(--mobile-nav-reserve)] focus:outline-none lg:pb-0"
        id="content"
        tabIndex={-1}
      >
        {children}
      </div>
    </div>
  )
}

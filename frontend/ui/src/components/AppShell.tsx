import { useLocation, useNavigate } from 'react-router-dom'
import { useCallback, useEffect, useMemo, useRef, type MouseEvent, type ReactNode } from 'react'
import { motion, useMotionValueEvent } from 'motion/react'
import { useTheme } from '@/hooks/useTheme'
import { useLanguage } from '@/i18n/useLanguage.ts'
import type { StringKey } from '@/i18n/fa.ts'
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
 * ## Which edge, and why it is the inline-start one
 *
 * The rail is anchored to the **inline-start** edge, not the inline-end one.
 * That is the whole RTL contract in one decision:
 *
 *     Persian (dir=rtl) → inline-start is the physical RIGHT
 *     English (dir=ltr) → inline-start is the physical LEFT
 *
 * The previous version anchored it to `end-0` and cleared it with `lg:me-60`,
 * which is the inline-*end* edge — the exact inverse. In Persian the rail sat
 * on the left and the content cleared the right, so the two swapped sides and
 * the rail ended up on the wrong side of the reading direction. Nothing about
 * `dir` was broken; the rail was simply pinned to the wrong logical edge.
 *
 * Everything below therefore uses `start-0` / `ms-*` / `border-e`, and there is
 * no physical `left`/`right` anywhere in this component. `dir` is flipped on
 * `<html>` by `LanguageProvider`, so switching language re-resolves the
 * logical properties on the next paint — no reload, no JS positioning.
 *
 * ## Geometry
 *
 * Craft's `DashboardPreview` sidebar is the reference: a flat full-height
 * column, one hairline on its free edge, a padded list of rows with a 3-unit
 * gap and a 2-unit vertical pad, 14px glyphs at a 3-unit gap, 14px labels, and
 * a footer control pinned to the bottom. The numbers here are that layout
 * translated to Kalima's spacing scale — the rail is 15rem (`lg:ms-60` clears
 * it), the rows are `px-3 py-2` with `gap-2.5`, and the active row is a filled
 * wash with a hairline rather than Craft's violet tint.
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

        `lg:ms-60` clears the rail and `lg:pb-0` gives the bar's space back once
        the bar is not rendered. Without it every desktop page carries dead
        space at the bottom for a bar that is not there.

        `ms-60` and not `me-60`: the rail is on the inline-start edge, so the
        content is pushed away from that same edge. `me` here was the pair to
        the old `end-0` rail and is what left the content on the wrong side of
        it once the rail moved. One logical axis, one owner.
      */}
      <div
        className="ms-0 pb-[calc(var(--mobile-nav-height)+env(safe-area-inset-bottom,0px))] focus:outline-none lg:pb-0"
        id="content"
        tabIndex={-1}
      >
        {children}
      </div>
    </div>
  )
}

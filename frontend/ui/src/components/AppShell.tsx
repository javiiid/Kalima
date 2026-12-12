import { NavLink } from 'react-router-dom'
import { useEffect, useRef, type ReactNode } from 'react'
import { motion, useMotionValueEvent } from 'motion/react'
import { useTheme } from '@/hooks/useTheme'
import { useLanguage } from '@/i18n/useLanguage.ts'
import type { StringKey } from '@/i18n/fa.ts'
import { duration, ease } from '@/lib/motion.ts'
import { NAV } from './nav'
import { NavIcon } from './NavIcon'
import { MobileNav } from './MobileNav'
import { AccountControl } from './sidebar/AccountMenu'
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
 * A rail label that appears and disappears with the width.
 *
 * RIVA's pattern: `display: none` at rest in the collapsed state, `inline-block`
 * plus an opacity ramp when expanded, over `DURATION.base` / `EASE_OUT`. The
 * `display` swap is what stops a hidden label from being focusable or
 * selectable while the rail is narrow; the opacity is what makes the change
 * read as a fade rather than a pop.
 *
 * `AnimatePresence` with `mode="wait"` is deliberately NOT used here. RIVA uses
 * it for the logo swap (one image replacing another), but a label that is
 * simply present or absent does not need an exit animation, and waiting for one
 * would make the rail's width and its labels finish at different times.
 */
function RailLabel({
  collapsed,
  className,
  children,
}: {
  collapsed: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <motion.span
      initial={false}
      animate={{
        display: collapsed ? 'none' : 'inline-block',
        opacity: collapsed ? 0 : 1,
      }}
      transition={{ duration: duration.base, ease: ease.out }}
      className={className}
    >
      {children}
    </motion.span>
  )
}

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
  const { visuallyCollapsed } = rail

  return (
    <motion.aside
      /*
        The rail's width is the interaction. It is a `motion.aside` rather than
        a plain one because the width has to animate, and `motion` is already a
        dependency (`lib/motion.ts`) — no new library.

        `onPointerEnter` / `onPointerLeave` sit on the rail itself, not on the
        rows: a pointer travelling from one row to the next fires leave on the
        first before enter on the second, and row-level handlers would collapse
        the rail in that gap. On the rail's own box the pointer never leaves
        while it is inside, so the state is stable across children.

        `overflow: hidden` is what makes the labels disappear cleanly instead of
        spilling out of the narrowing box, and it is why the account menu is
        portalled (it already is — `Menu` renders `position: fixed`).
      */
      /*
        The rail's width is the interaction. The spring lives in `useRailState`
        and is bound here through `style`, not `animate`: `animate` takes
        keyframes, and this value is already the animated one. Binding it
        directly is also what lets `AppShell` subscribe to the exact same
        MotionValue for the content offset, so the two cannot disagree.
      */
      style={{ width: rail.widthMotion, borderColor: 'var(--color-border-neutral)' }}
      onPointerEnter={rail.onPointerEnter}
      onPointerLeave={rail.onPointerLeave}
      className="fixed inset-y-0 start-0 z-40 hidden flex-col overflow-hidden border-e bg-[var(--color-surface)] pe-3 ps-4 lg:flex"
      aria-label={t('shell.mainNav')}
      data-collapsed={visuallyCollapsed ? 'true' : 'false'}
    >
      <div
        className="flex items-center gap-[var(--spacing-3)] py-4 ps-1"
        style={{ borderBottom: '1px solid var(--color-border-neutral)' }}
      >
        {/* The symbol only. The wordmark beside it is text, so it can fade and
            slide out with the rest of the labels rather than being a second
            image that has to be swapped mid-animation. */}
        <span className="flex flex-none items-center justify-center">
          <KalimaMark size={30} />
        </span>
        <RailLabel collapsed={visuallyCollapsed} className="min-w-0">
          <KalimaWordmark width={86} className="block" />
        </RailLabel>
      </div>

      {/*
        The destinations, with Craft's stagger-children entrance.

        `motion-stagger` is the container: it is the parent that owns the
        timing, and each `<li>` is a child that arrives in reading order. The
        mechanism is the CSS one in `motion.css` §4 (an `m-rise` keyframe with
        an `nth-child` delay capped at eight steps), not a JS variant, because
        a CSS animation runs once on mount and does not replay when React
        re-renders the list — which is exactly the "avoid unwanted repeated
        animations" requirement. `key` is the route, so a route change re-orders
        nothing and the animation does not restart.

        The `<ul>`/`<li>` is load-bearing: a stagger needs a container whose
        direct children are the animated elements, and a wrapper between them
        silently does nothing. It also gives the list a real list role.
      */}
      <nav className="py-3" aria-label={t('shell.mainNav')}>
        <ul className="motion-stagger grid list-none gap-0.5 p-0">
          {NAV.map(({ to, key, icon }) => (
            <li key={to}>
              <NavLink
                to={to}
                title={visuallyCollapsed ? t(`nav.${key}` as StringKey) : undefined}
                /*
                  The row's geometry is the SAME in both states. It used to be
                  `justify-center px-0` collapsed and `gap-2.5 px-3` expanded,
                  which moved every icon: dropping the 12px inline padding and
                  re-centring the row shifted each glyph by several pixels, and
                  the icons visibly re-packed as the rail narrowed.

                  Now the row keeps `px-3` and its gap always, and the icon sits
                  in a fixed `rail-icon-slot` whose width and inline-start
                  position do not depend on the label. Only the label's own
                  `display` changes, so the icon's box — and therefore the glyph
                  inside it — is byte-identical in the resting, hovered and
                  mid-transition states. The slot is also what keeps the icon
                  inside the 76px rail: 12px padding + 28px slot + 12px padding
                  is 52px of the 76px, with the rest as slack.
                */
                className="rail-link relative flex items-center gap-2.5 rounded-[var(--radius-control)] border px-3 py-2.5 text-[length:var(--text-label)] font-semibold"
                style={({ isActive }) => ({
                  color: isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                  /*
                    This row used to be a filled orange wash with an orange
                    border and orange text, ported from a reference whose
                    active item was `bg-violet-500/15 text-violet-300 border
                    violet-500/20`. Copying that shape in Kalima's orange is
                    what made the rail read as a coloured panel rather than a
                    navigation: the current page shouted in the accent, so the
                    accent could not mark the primary action, and on a dark
                    surface a 15% orange fill is a brown block.

                    An active row is a surface step plus a hairline. The
                    accent is the 1.8px bar the item already draws for itself
                    (`sb-active-bar`), which is one mark, in one place, doing
                    the one job the accent has here.

                    The border stays a real `border` rather than a
                    `box-shadow` edge for a direction reason: shadow offsets
                    are physical, so an edge drawn that way lands on the wrong
                    side in RTL. The base border is transparent, so the row
                    does not shift by a pixel when it becomes active.
                  */
                  background: isActive ? 'var(--color-surface-elevated)' : 'transparent',
                  borderColor: isActive ? 'var(--color-border-strong)' : 'transparent',
                })}
              >
                <span className="rail-icon-slot" aria-hidden="true">
                  <NavIcon name={icon} size={18} />
                </span>
                <RailLabel collapsed={visuallyCollapsed} className="truncate">
                  {t(`nav.${key}` as StringKey)}
                </RailLabel>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      {/*
        The footer is now one control: Account, opening Craft's account menu.

        It replaces the `ViewControls` pill that used to sit here. Nothing it
        carried is lost — theme, language and settings are rows inside the
        menu, which is where the reference puts them — and the mobile bar keeps
        its own `ViewControls` trigger, because an eight-row menu is not a
        bottom-bar control.

        There is no collapse button. The rail rests collapsed and expands on
        hover, so there is no second state for a button to switch to; the
        footer is the account control and nothing else.
      */}
      <div className="mt-auto pb-3">
        <AccountControl visuallyCollapsed={visuallyCollapsed} />
      </div>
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
  useMotionValueEvent(rail.widthMotion, 'change', (value) => {
    shellRef.current?.style.setProperty('--rail-width', `${value}px`)
  })

  /* The first paint has to be right too: `change` only fires once the spring
     moves, and a rail restored as collapsed must not paint its content at the
     expanded offset for a frame. */
  useEffect(() => {
    shellRef.current?.style.setProperty('--rail-width', `${rail.widthMotion.get()}px`)
  }, [rail.widthMotion])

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
      style={
        {
          background: 'var(--color-background)',
        } as React.CSSProperties
      }
      data-rail-collapsed={rail.visuallyCollapsed ? 'true' : 'false'}
    >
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

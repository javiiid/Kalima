import { NavLink } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useTheme } from '@/hooks/useTheme'
import { useLanguage } from '@/i18n/useLanguage.ts'
import type { StringKey } from '@/i18n/fa.ts'
import { NAV } from './nav'
import { NavIcon } from './NavIcon'
import { MobileNav } from './MobileNav'
import { AccountControl } from './sidebar/AccountMenu'

/**
 * The KALIMA mark.
 *
 * Two SVG files rather than one with `currentColor`, because the variants are
 * not inversions of each other: on the light theme the blue is the ink and the
 * cream is the paper, and on the dark theme the aqua becomes the ink while the
 * document turns into the pale object. A single file cannot express that.
 *
 * `useTheme` rather than reading the class off <html> directly, so the mark
 * swaps the instant the toggle is pressed instead of on the next unrelated
 * render.
 */
export function KalimaMark({
  size = 34,
  variant = 'auto',
}: {
  size?: number
  /**
   * `auto` keeps the mark in step with the app theme, which is what every
   * existing surface wants. The landing page is a fixed ink surface regardless
   * of the app theme, so it asks for `dark` explicitly rather than showing the
   * light-theme artwork on a near-black page.
   */
  variant?: 'auto' | 'dark' | 'light'
}) {
  const { theme } = useTheme()
  const resolved = variant === 'auto' ? theme : variant
  return (
    <img
      src={resolved === 'dark' ? '/brand/kalima-mark-dark.svg' : '/brand/kalima-mark-light.svg'}
      alt=""
      width={size}
      height={size}
      className="flex-none"
      /* Decorative: the product name is right beside it in text, so announcing
         the image too would read the name twice. */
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
export function Sidebar() {
  const { t } = useLanguage()
  return (
    <aside
      className="fixed inset-y-0 start-0 z-40 hidden w-60 flex-col border-e bg-[var(--color-surface)] pe-3 ps-4 lg:flex"
      style={{ borderColor: 'var(--color-border-neutral)' }}
      aria-label={t('shell.mainNav')}
    >
      <div
        className="flex items-center gap-[var(--spacing-3)] py-4 ps-1"
        style={{ borderBottom: '1px solid var(--color-border-neutral)' }}
      >
        <KalimaMark size={34} />
        <span className="min-w-0">
          <strong className="block truncate text-[length:var(--text-small)] tracking-wide" style={{ color: 'var(--color-text-primary)' }}>
            KALIMA
          </strong>
          <small className="block text-[length:var(--text-caption)]" style={{ color: 'var(--color-text-muted)' }}>
            {t('shell.tagline')}
          </small>
        </span>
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
                <span className="flex flex-none items-center justify-center" aria-hidden="true">
                  <NavIcon name={icon} size={18} />
                </span>
                {t(`nav.${key}` as StringKey)}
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
      */}
      <div className="mt-auto pb-3">
        <AccountControl />
      </div>
    </aside>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useLanguage()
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
    <div style={{ background: 'var(--color-background)' }}>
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
      <Sidebar />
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
        className="ms-0 pb-[calc(var(--mobile-nav-height)+env(safe-area-inset-bottom,0px))] focus:outline-none lg:ms-60 lg:pb-0"
        id="content"
        tabIndex={-1}
      >
        {children}
      </div>
    </div>
  )
}

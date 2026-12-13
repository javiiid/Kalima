import { NavLink } from 'react-router-dom'
import { MOBILE_NAV } from './nav'
import type { StringKey } from '@/i18n/fa.ts'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { NavIcon } from './NavIcon'
import { ViewControls } from './sidebar/ViewControls'

/**
 * The bottom bar for narrow screens.
 *
 * ## The shape it follows
 *
 * Five destinations, each an icon in a 56x32 rounded pill over a one-word label.
 * The pill is 56px where the column has room for it and the column width where
 * it does not, so the island never has a pill spilling over its own curve.
 * There are three looks, and none of them is told apart by colour alone:
 *
 *  - idle: no pill, a quiet ink, a medium-weight label;
 *  - selected: the pill (a pale wash by day, a deep orange by night), the strong
 *    ink and a bold label;
 *  - the primary action: a solid pill at rest, so the one thing worth doing is
 *    findable without being on it. When it is also the current page it keeps
 *    that fill and gains a ring. It cannot swap to the selection pill the way
 *    the others do, because a swap is invisible wherever the two fills are
 *    close, and a ring is not.
 *
 * Weight is the second cue on purpose. Idle and selected labels were 1.39:1
 * apart in colour by day, which is no cue at all; 500 against 700 is one.
 *
 * ## Why it floats
 *
 * It used to be welded to three edges: full width, flat, a single top border.
 * That is the shape of a page frame, and on a phone this bar is the *only*
 * navigation -- it read as part of the page rather than as a control. It is now
 * an island: a capsule inset from the inline edges and lifted off the bottom
 * one, on `--color-surface-elevated` with the overlay shadow, capped at
 * `--mobile-nav-max-width` and centred so a tablet gets one floating object
 * instead of a 1,000px strip.
 *
 * The geometry is in `tokens.css` under `.mobile-nav`, not inline here, because
 * `--mobile-nav-reserve` composes the same offsets into the space `AppShell`
 * leaves below the page. A bar that covers the last field of a form is worse
 * than no bar, and two copies of the arithmetic would eventually disagree.
 *
 * (The ring on a selected primary is `box-shadow` with no blur: an outline,
 * used because `outline` is the focus ring's job.)
 *
 * ## Why the labels are short
 *
 * `--text-caption` is 12px, this project's floor for Persian: the script joins,
 * and the shapes are what tell the letters apart, so 11px was reported as
 * unreadable and is not on the scale. Five items beside the theme switch on a
 * 393px screen leaves about 64px each, which holds one Persian word at 12px and
 * not two -- hence `short` being its own field on the model rather than a
 * truncation of `label`.
 *
 * The safe-area inset is honoured because on a notched phone the home indicator
 * sits exactly where the labels are.
 */
export function MobileNav() {
  const { t } = useLanguage()
  return (
    <nav
      aria-label={t('shell.mainNav')}
      /* The geometry lives in `tokens.css` under `.mobile-nav`, not here: the
         island's inset, bottom offset, cap radius, surface and shadow are one
         rule, and `--mobile-nav-reserve` reads the same offsets for the space
         the shell leaves below the page. Inline values here would be a second
         copy of that arithmetic. */
      className="mobile-nav fixed z-40 lg:hidden"
    >
      <div className="flex w-full items-stretch">
        {/* `min-w-0` on the list is load-bearing and was missing. The list is
            `flex: 1 1 0%`, but a flex item's default `min-width: auto` means it
            may not shrink below its widest content — so five 64px columns held
            their 320px and pushed the chrome slot past the screen edge. Measured
            on a 390px viewport: the slot ran to 421px and the language toggle
            was clipped off the right edge with no way to reach it.

            This is the same failure §11.2 records for a grid item holding a
            filename; a flex item is the other half of it. */}
        <ul
          className="flex min-w-0 flex-1 items-stretch"
          style={{ minHeight: 'var(--mobile-nav-height)' }}
        >
          {MOBILE_NAV.map(({ to, key, icon, primary: isPrimary }) => (
            <li key={to} className="flex min-w-0 flex-1">
              <NavLink
                to={to}
                /* The whole column is the target and it is as tall as the bar
                   (64px, over the 44px floor). It is the link, not the li, that
                   carries the height.

                   `-outline-offset-2` draws the focus ring inside the column.
                   The default ring sits 2px outside, which on the first, last
                   and bottom edge of a full-bleed bar is off the screen.

                   `group` so that pressing anywhere in the column presses the
                   pill, not only the pill itself. */
                className="group relative flex w-full touch-manipulation flex-col items-center justify-center gap-1 px-1 pt-2 [-webkit-tap-highlight-color:transparent] focus-visible:-outline-offset-2"
                style={{ minHeight: 'var(--mobile-nav-height)' }}
              >
                {({ isActive }) => {
                  const primary = isPrimary === true
                  /* Selected and the primary action share the strong ink, the
                     heavier stroke and the bold label. */
                  const strong = isActive || primary
                  /* The accent is spent once per bar.
                     Before this, the current page and the Add action were both
                     solid orange pills sitting side by side, so the bar had
                     two primary-looking things in it and neither read as the
                     one to press. The primary action keeps the accent; the
                     current page gets a neutral surface step and the bold
                     label that already marks it. */
                  const accentPill = primary
                  return (
                    <>
                      <span
                        /* `min(3.5rem, 100%)` rather than a flat `w-14`: inside
                           the island the column is narrower than it was on a
                           full-bleed bar, and a 56px pill in a 50px column
                           would overhang the capsule's curve. It is 56px where
                           there is room and the column width where there is
                           not. */
                        className="grid h-8 w-[min(3.5rem,100%)] flex-none place-items-center rounded-full transition-[background-color,color,scale] duration-[var(--duration-fast)] ease-[var(--ease-out)] group-active:scale-95"
                        style={{
                          background: accentPill
                            ? 'var(--color-nav-primary)'
                            : isActive
                              ? 'var(--color-surface-elevated)'
                              : 'transparent',
                          color: accentPill
                            ? 'var(--color-nav-primary-ink)'
                            : isActive
                              ? 'var(--color-text-primary)'
                              : 'var(--color-nav-idle)',
                          /* The primary's "you are here". One pixel of the bar's
                             own surface, then two of the pill's colour. */
                          boxShadow:
                            primary && isActive
                              ? '0 0 0 1px var(--color-surface-elevated), 0 0 0 3px var(--color-nav-primary)'
                              : 'none',
                        }}
                      >
                        <NavIcon name={icon} size={22} strokeWidth={strong ? 2 : 1.75} />
                      </span>
                      <span
                        className={`whitespace-nowrap text-[length:var(--text-caption)] leading-[1.4] transition-colors duration-[var(--duration-fast)] ease-[var(--ease-out)] ${
                          strong ? 'font-bold' : 'font-medium'
                        }`}
                        style={{
                          color: strong ? 'var(--color-text-primary)' : 'var(--color-nav-idle)',
                        }}
                      >
                        {t(`nav.${key}.short` as StringKey)}
                      </span>
                    </>
                  )
                }}
              </NavLink>
            </li>
          ))}
        </ul>
        {/* The theme control, in the bar's chrome slot rather than as a sixth
            destination.

            It was unreachable on a phone before: the only copy lived in the
            rail's footer, and the rail is `hidden` below `lg`. A floating
            corner button was tried and rejected — it overlapped the dashboard's
            status pill and the job page's own header button.

            It is deliberately NOT in `MOBILE_NAV`: that list is five items
            because six puts the label under 12px at 393px, and 12px is this
            project's floor for Persian (`components/nav.ts`,
            `tests/mobile-nav.test.ts`). A theme switch is not a destination, so
            it costs no label — a 44px target at the reading-end, beside the
            labels, not under them. The hairline before it is drawn by
            `.mobile-nav > div > ul + div` in `tokens.css`. */}
        <div className="flex flex-none items-center ps-[var(--spacing-1)] pe-[var(--spacing-2)]">
          {/* The same three controls as the rail footer, in their compact
              form: one trigger, one panel. It replaces the two loose icon
              buttons that used to sit here — the theme toggle could not reach
              the "match system" state, and settings had no entry point at all
              on a phone. */}
          <ViewControls compact />
        </div>
      </div>
    </nav>
  )
}

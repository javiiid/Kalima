/**
 * The rail's Craft-derived behaviours, asserted on source rather than pixels.
 *
 * There is no DOM in this suite, so these cannot measure a spring or a computed
 * colour. What they hold is the set of decisions that are cheap to break and
 * expensive to notice, and that a reviewer would otherwise have to re-derive by
 * reading four files:
 *
 *   1. the footer is the Account menu, and its rows point at real routes;
 *   2. the stagger stays off the shell chrome;
 *   3. the cursor glow is off for touch and reduced motion, and cannot eat a
 *      pointer event or add scroll extent;
 *   4. the menu primitive keeps the keyboard contract a menu announces.
 *
 * The visual result is verified in a browser, not here — see the report.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'

const read = (path: string): string =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

const shell = read('components/AppShell.tsx')
const account = read('components/sidebar/AccountMenu.tsx')
const menu = read('components/ui/Menu.tsx')
const glow = read('components/motion/CursorGlow.tsx')
const settingsTabs = read('components/settings/tabs.ts')

describe('the rail footer is the Account menu', () => {
  it('renders the account control, and no longer the view-controls pill', () => {
    /* The control takes the rail's visual state, so the footer's account row
     * can drop its text block at 76px instead of being clipped mid-row.
     *
     * The `Sidebar` function no longer renders it inline: it passes it to
     * `LiquidGlassSidebar` as the `footer` slot, which pins it below the
     * scrolling list. The wiring is checked across both files. */
    const rail = shell.slice(shell.indexOf('export function Sidebar({ rail }'))
    assert.ok(
      /<AccountControl\s+visuallyCollapsed=\{rail\.visuallyCollapsed\}\s*\/>/.test(rail),
      'the rail footer has no account control',
    )
    const glass = read('components/sidebar/LiquidGlassSidebar.tsx')
    assert.ok(
      /\{footer && <div className="gn-sidebar-footer">\{footer\}<\/div>\}/.test(glass),
      'the sidebar component does not mount its footer slot',
    )
    assert.ok(
      !/<ViewControls compact \/>/.test(rail),
      'the rail footer still renders the old view-controls pill',
    )
  })

  it('opens a menu, not a generic popover', () => {
    // The brief is explicit: Craft's `Dropdown → Account`, not a profile
    // popover. The primitive is the menu, and the trigger announces it.
    assert.ok(/from '@\/components\/ui\/Menu'/.test(account), 'the account control is not a Menu')
    assert.ok(/aria-haspopup="menu"/.test(account), 'the trigger does not announce a menu')
    assert.ok(/aria-expanded=\{open\}/.test(account), 'the trigger does not expose its state')
  })

  it('every destination row points at a route that exists', () => {
    // A menu row that navigates nowhere is the failure mode of copying a demo.
    // Each `go('...')` here is checked against the router's own list.
    const app = read('App.tsx')
    const targets = Array.from(account.matchAll(/go\('([^']+)'\)/g)).map((m) => m[1] ?? '')
    // Profile, Settings, and the signed-out Sign in row: three destinations,
    // which is the whole menu now that Notifications and Help Center are gone.
    assert.ok(targets.length >= 3, `expected the account rows, found ${targets.length}`)
    for (const target of targets) {
      const path = (target.split('?')[0] ?? '').replace(/\/+$/, '') || '/'
      // A prefix may be declared as a splat (`/account/*`) when its subtree
      // lives in a dedicated route tree, as the account's does (phase 1).
      assert.ok(
        app.includes(`path="${path}"`) || app.includes(`path="${path}/*"`),
        `the account menu links to ${target}, which App.tsx does not route`,
      )
    }
  })

  it('does not list Notifications or Help Center as account actions', () => {
    // Both were rows here and both were removed on purpose. The features are
    // untouched — notifications are the `notifications` tab on `/settings` and
    // Help Center is `/help` from the rail — but they are not *account*
    // actions, and the menu is about this account, not a second navigation.
    assert.ok(
      !/go\('\/settings\?tab=notifications'\)/.test(account),
      'the account menu still lists Notifications',
    )
    assert.ok(!/go\('\/help'\)/.test(account), 'the account menu still lists Help Center')
    assert.ok(
      !/shell\.accountNotifications|shell\.accountHelp/.test(account),
      'the account menu still renders the removed rows',
    )
  })

  it('keeps both features reachable outside the menu', () => {
    // Removing a menu row must not remove the feature. The notifications tab
    // still exists in the settings tab list, and Help Center is still a rail
    // destination, so neither is orphaned by the menu change.
    assert.ok(
      /key: 'notifications'/.test(settingsTabs),
      'the notifications tab was removed, so the feature is now unreachable',
    )
    const nav = read('components/nav.ts')
    assert.ok(/to: '\/help'/.test(nav), 'Help Center lost its rail destination')
  })

  it('sign-out calls the real endpoint and clears the session cache', () => {
    assert.ok(/api\.authLogout\(\)/.test(account), 'sign-out does not call the logout endpoint')
    assert.ok(/queryClient\.clear\(\)/.test(account), 'sign-out leaves the old session cached')
  })

  it('carries no invented shortcut hints', () => {
    // Craft's demo prints P/S/Q because it binds them. This product binds none,
    // and a hint beside a row that ignores the key is a lie in the interface.
    assert.ok(
      !/shortcut=\{/.test(account),
      'the account menu shows a keyboard shortcut it does not bind',
    )
  })

  it('keeps the theme and language controls the footer used to own', () => {
    assert.ok(/setThemeChoice/.test(account), 'the menu cannot change the theme')
    assert.ok(/'shell\.themeSystem'/.test(account), 'the menu cannot reach "match system"')
    // `changeLang` is the phase 0-3 wrapper that also persists the preference;
    // the old bare `setLang` wrote only this browser.
    assert.ok(/changeLang\('fa'\)/.test(account) && /changeLang\('en'\)/.test(account), 'the menu cannot change language')
  })
})

describe('the menu primitive keeps the keyboard contract', () => {
  it('is one tab stop with arrow-key movement', () => {
    assert.ok(/role="menu"/.test(menu), 'the surface is not a menu')
    assert.ok(/role="menuitem"/.test(menu), 'the rows are not menu items')
    assert.ok(/tabIndex=\{-1\}/.test(menu), 'the rows are tab stops, so the menu is not one stop')
    for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape', 'Tab']) {
      assert.ok(menu.includes(`'${key}'`), `the menu does not handle ${key}`)
    }
  })

  it('dismisses on an outside pointer-down, not on click', () => {
    // Pointer-down, so a drag that starts inside and ends outside does not
    // leave it open.
    assert.ok(/addEventListener\('pointerdown'/.test(menu))
    assert.ok(!/addEventListener\('click'/.test(menu), 'the menu dismisses on click, which misses drags')
  })

  it('returns focus to the anchor on Escape', () => {
    assert.ok(/anchorRef\.current\?\.focus\(\)/.test(menu), 'Escape does not restore focus')
  })

  it('states the current choice without relying on colour', () => {
    assert.ok(/role="menuitemradio"/.test(menu))
    assert.ok(/aria-checked=\{selected\}/.test(menu), 'the radio rows do not expose their state')
    assert.ok(/CheckMark/.test(menu), 'the selected row has no non-colour cue')
  })

  it('clamps itself to the viewport', () => {
    // The rail sits on the inline-end edge, so a menu wider than its trigger
    // and aligned to the trigger's start edge runs off the screen in LTR --
    // measured at 1280px, a 16rem menu on a 15rem rail ran 32px past the right
    // edge with its rows unclickable. The clamp is what stops that.
    assert.ok(/window\.innerWidth - menuWidth/.test(menu), 'the menu does not clamp to the viewport')
    assert.ok(/Math\.min\(Math\.max\(left, margin\)/.test(menu), 'the clamp does not bound both edges')
  })

  it('anchors upward by its bottom edge, not by a transform', () => {
    // A `translateY(-100%)` would be overwritten by the presence variant's own
    // `y` animation, because motion owns `transform`. Anchoring `bottom` needs
    // neither and does not depend on the surface's height.
    assert.ok(/bottom: window\.innerHeight - rect\.top/.test(menu), 'the upward menu is not bottom-anchored')
    // Checked as a style value, not as the word: the comment above explains
    // why the transform is absent and must not satisfy its own assertion.
    assert.ok(
      !/transform:\s*side === 'top'/.test(menu),
      'the menu positions itself with a transform that the animation overwrites',
    )
  })
})

describe('the rail entrance is a stagger on the list only', () => {
  /* The rail is now the supplied Liquid Glass reference, reproduced faithfully
   * (`components/sidebar/LiquidGlassSidebar.tsx`). The reference does not ship a
   * stagger — it animates the panel's width with GSAP `Flip` and the selection
   * marker with a `gsap.to` tween — so the previous port's `motion-stagger`
   * container is gone with it. The invariant these tests existed to protect is
   * unchanged and still worth pinning: the rail must not animate page content,
   * and whatever entrance it does have must honour the motion switch. */
  it('does not apply a stagger to page content', () => {
    const usages = (source: string): number =>
      (source.match(/className="[^"]*\bmotion-stagger\b/g) ?? []).length

    assert.equal(usages(shell), 0, 'AppShell applies the stagger to page content')
    assert.equal(
      usages(read('components/MobileNav.tsx')),
      0,
      'MobileNav applies the rail stagger',
    )
  })

  it('animates the rail with the reference motion, not a CSS stagger', () => {
    /* The reference's two animations, both kept: `Flip.from` for the panel's
     * width and a `gsap.to` for the selection marker. Asserted on source
     * because there is no DOM here. */
    const glass = read('components/sidebar/LiquidGlassSidebar.tsx')
    assert.ok(/Flip\.from\(snapshot/.test(glass), 'the panel width is not animated with Flip')
    assert.ok(/gsap\.to\(light/.test(glass), 'the selection marker is not tweened')
    assert.ok(
      /prefers-reduced-motion: reduce/.test(glass),
      'the rail ignores the reduced-motion preference',
    )
  })

  it('honours the in-app motion switch', () => {
    // `useNavigationReducedMotion` reads the OS preference; the product's own
    // toggle writes `data-motion='off'` on `<html>`, so the CSS has to cover it.
    const css = read('styles/sidebar.css')
    assert.ok(
      /\[data-motion='off'\] \.gn-kalima/.test(css),
      'the rail ignores the "animations off" preference',
    )
  })
})

describe('the cursor glow', () => {
  /*
    The glow is RETIRED, and this block now asserts the retirement rather than
    the old behaviour.

    It was a 700px orange radial disc, fixed, spring-following the pointer
    across every surface inside `AppShell`. Four tests here used to pin its
    safety properties -- pointer-events, no scroll extent, springs not state --
    and all of them were correct about it. The problem was not how it was
    built, it was that it existed: a 10% orange disc at 700px over a black
    surface is a visible warm cloud behind the content column, and on the
    library page it stacked with the hero and empty-panel washes until the
    whole content area read brown. It also communicated no state, which is the
    one thing the motion rules require.

    So the component still exists (nothing that imports it breaks) and renders
    nothing. These tests keep that honest: if someone re-mounts it, this fails
    and they have to read why it was removed first.
  */
  it('renders nothing', () => {
    assert.ok(
      /export function CursorGlow\(\) \{\s*return null\s*\}/.test(glow),
      'the retired glow renders something again',
    )
  })

  it('is not mounted by the shell', () => {
    assert.ok(!/<CursorGlow \/>/.test(shell), 'the shell mounts the retired glow again')
  })

  it('records why it was removed', () => {
    assert.ok(/RETIRED/.test(glow), 'the retirement rationale is gone')
    assert.ok(/haze/.test(glow), 'the reason it was removed is no longer documented')
  })
})

/**
 * The rail's Craft-derived behaviours, asserted on source rather than pixels.
 *
 * There is no DOM in this suite, so these cannot measure a spring or a computed
 * colour. What they hold is the set of decisions that are cheap to break and
 * expensive to notice, and that a reviewer would otherwise have to re-derive by
 * reading four files:
 *
 *   1. the footer is the Account menu, and its rows point at real routes;
 *   2. the stagger is on the rail's list and nowhere else;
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
const motionCss = read('styles/motion.css')
const settingsTabs = read('components/settings/tabs.ts')

describe('the rail footer is the Account menu', () => {
  it('renders the account control, and no longer the view-controls pill', () => {
    const rail = shell.slice(shell.indexOf('export function Sidebar()'))
    assert.ok(/<AccountControl \/>/.test(rail), 'the rail footer has no account control')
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
      assert.ok(
        app.includes(`path="${path}"`),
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
    assert.ok(/setLang\('fa'\)/.test(account) && /setLang\('en'\)/.test(account), 'the menu cannot change language')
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
  it('the container carries the stagger and the items are its children', () => {
    const rail = shell.slice(shell.indexOf('export function Sidebar()'))
    assert.ok(/motion-stagger/.test(rail), 'the rail list has no stagger container')
    // The stagger only works if the animated elements are direct children of
    // the container; a wrapper between them silently does nothing.
    assert.ok(/<ul className="motion-stagger[^"]*">/.test(rail), 'the stagger is not on the list')
    assert.ok(/<li key=\{to\}>/.test(rail), 'the destinations are not list children')
  })

  it('uses the CSS stagger, so it does not replay on a re-render', () => {
    // A JS variant keyed on mount would re-run whenever React remounted the
    // list. A CSS animation on the element runs once per mount of *that*
    // element, and the `key` is the route, so a route change re-orders nothing.
    assert.ok(/\.motion-stagger > \*/.test(motionCss), 'the stagger rule is missing')
    assert.ok(/animation: m-rise/.test(motionCss), 'the stagger does not use the shared rise')
  })

  it('is not applied to page content', () => {
    // The brief: "Do not apply the stagger animation to unrelated page
    // content." Only the rail list opts in. Counted as a class usage, not as
    // the word, so the explanatory comment above the list does not count.
    const usages = (source: string): number =>
      (source.match(/className="[^"]*\bmotion-stagger\b/g) ?? []).length

    assert.equal(usages(shell), 1, 'AppShell applies the stagger more than once')
    assert.equal(
      usages(read('components/MobileNav.tsx')),
      0,
      'MobileNav applies the rail stagger',
    )
  })

  it('is disabled by the in-app motion switch', () => {
    assert.ok(
      /\[data-motion='off'\] \.motion-stagger > \*/.test(motionCss),
      'the stagger ignores the "animations off" preference',
    )
  })
})

describe('the cursor glow', () => {
  it('is off for touch and for reduced motion', () => {
    assert.ok(/\(pointer: coarse\)/.test(glow), 'the glow runs on touch devices')
    assert.ok(/prefers-reduced-motion: reduce/.test(glow), 'the glow ignores reduced motion')
    assert.ok(/data-motion/.test(glow), 'the glow ignores the in-app motion switch')
    assert.ok(/prefers-reduced-motion: reduce/.test(motionCss), 'the CSS does not disable the glow')
  })

  it('cannot intercept a pointer event', () => {
    // The layer and the disc are both `pointer-events: none`; without it a
    // 700px fixed disc eats every click on the page.
    const layer = motionCss.slice(motionCss.indexOf('.cursor-glow-layer {'))
    assert.ok(/pointer-events: none/.test(layer), 'the glow layer intercepts pointer events')
    assert.ok(/aria-hidden="true"/.test(glow), 'the glow is announced to a screen reader')
  })

  it('cannot add scroll extent', () => {
    // `position: fixed` is out of flow and contributes nothing to the document
    // size; `overflow: hidden` clips the disc to the viewport. Together they are
    // why a 700px disc near a 390px edge produces no horizontal scrollbar.
    const layer = motionCss.slice(motionCss.indexOf('.cursor-glow-layer {'))
    assert.ok(/position: fixed/.test(layer), 'the glow layer is in flow, so it can overflow')
    assert.ok(/overflow: hidden/.test(layer), 'the glow disc is not clipped to the viewport')
    assert.ok(/inset: 0/.test(layer), 'the glow layer is not pinned to the viewport')
  })

  it('follows the pointer through springs, not React state', () => {
    // The reference's technique: two motion values written by one passive
    // listener, each springed. A `useState` here would re-render the shell on
    // every pointer move.
    assert.ok(/useMotionValue/.test(glow), 'the glow does not use motion values')
    assert.ok(/useSpring/.test(glow), 'the glow jumps instead of easing')
    assert.ok(/damping: 25, stiffness: 80/.test(glow), 'the glow no longer matches the reference spring')
    assert.ok(/passive: true/.test(glow), 'the pointer listener is not passive')
    assert.ok(!/useState<number>/.test(glow), 'the glow stores its position in React state')
  })

  it('is mounted on the product surfaces, not the standalone pages', () => {
    // Inside `AppShell`, which the landing and auth routes deliberately do not
    // use — they are a fixed ink world with their own treatment.
    assert.ok(/<CursorGlow \/>/.test(shell), 'the shell does not mount the glow')
    const app = read('App.tsx')
    const standalone = app.slice(app.indexOf("bare === '/landing'"), app.indexOf('return (\n    <ConversionProvider>\n    <AppShell>'))
    assert.ok(!/CursorGlow/.test(standalone), 'the glow leaks onto the standalone pages')
  })
})

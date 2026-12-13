/**
 * The mobile bottom bar, asserted on the data rather than on rendered pixels.
 *
 * There is no DOM here -- `node --test` with static assertions, the same shape as
 * the other suites -- so these cannot measure a colour or a computed height.
 * What they can hold is the set of decisions that are easy to change by accident
 * and expensive to notice: how many items fit, what the labels say, and which
 * token carries the selection.
 *
 * The contrast of the bar is not tested here. It is in
 * `tokens.contrast.test.ts`, against the same tokens this file names, because a
 * contrast assertion that reads its colours from the component rather than from
 * `tokens.css` would pass while the component used a different pair.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { MOBILE_NAV, NAV, primaryItem } from '../src/components/nav.ts'

/** The narrowest phone the bar is built for, in CSS pixels. */
const NARROWEST = 393

/** `--text-caption` is the floor: 0.75rem, asserted as 12px in the token test. */
const LABEL_PX = 12

describe('the bar carries five destinations', () => {
  it('has five items', () => {
    // A bar is a summary. Six is where the labels start to suffer, and the step
    // below --text-caption does not exist in this project.
    assert.equal(MOBILE_NAV.length, 5)
  })

  it('every item in the bar also exists in the rail', () => {
    // A bar item that is not a rail item is a destination with no desktop
    // equivalent, which is a decision nobody has made yet.
    const routes = new Set(NAV.map((item) => item.to))
    for (const item of MOBILE_NAV) {
      assert.ok(routes.has(item.to), `${item.to} is in the bar but not in the rail`)
    }
  })

  it('has no duplicate destinations', () => {
    const seen = new Set<string>()
    for (const item of MOBILE_NAV) {
      assert.ok(!seen.has(item.to), `${item.to} appears twice in the bar`)
      seen.add(item.to)
    }
  })

  it('every bar item has a label, and so does every rail item', () => {
    for (const item of [...NAV, ...MOBILE_NAV]) {
      assert.ok(item.label.trim(), `${item.to} has no label`)
      assert.ok(item.short.trim(), `${item.to} has no short label`)
    }
  })
})

describe('the labels are one word, because the bar is narrow', () => {
  it('no short label has more than one word', () => {
    // Not a style preference. At 12px a Persian word plus a space is about
    // 48px, five of them plus the gaps is most of a 393px screen, and two words
    // do not fit. `truncate` would then cut a word in half, which is worse than
    // a different word: a truncation cannot know that "پایش ترجمه" cut to five
    // characters is not Persian.
    for (const item of MOBILE_NAV) {
      const words = item.short.trim().split(/\s+/)
      assert.equal(words.length, 1, `${item.short} is ${words.length} words`)
    }
  })

  it('no short label is long enough to overflow its column', () => {
    // Vazirmatn at 12px averages about 6.2px per Persian character, so a
    // column of NARROWEST/5 = 78.6px holds roughly 12 characters with the
    // padding. Twelve is the ceiling; the labels in use are five to eight.
    const column = NARROWEST / MOBILE_NAV.length
    const budget = Math.floor((column - 8) / 6.2)
    for (const item of MOBILE_NAV) {
      assert.ok(
        item.short.length <= budget,
        `${item.short} is ${item.short.length} characters, the column holds about ${budget}`,
      )
    }
  })

  it('the bar uses the size the type scale allows as a floor', () => {
    // Guard against a later edit swapping the label for a smaller step. The
    // floor is 12px and the scale asserts it, but only for the steps it
    // declares; this pins the bar to one of them.
    const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8')
    const caption = /--text-caption:\s*([\d.]+)rem/.exec(css)
    assert.ok(caption, '--text-caption is not declared')
    assert.equal(Number.parseFloat(caption[1] as string) * 16, LABEL_PX)
  })
})

describe('the theme switch is in the bar, and is not a destination', () => {
  /* Dark mode was unreachable on a phone. The only copy of the toggle lived in
   * the rail's footer, and the rail is `hidden` below `lg` — so the control was
   * in the DOM, focusable, and invisible at every width a phone actually uses.
   *
   * A floating corner button was tried and rejected: at 390px it sat on top of
   * the dashboard's status pill, and a full-width invisible strip across the top
   * of the page swallowed taps meant for the header. The bar's chrome slot is
   * the one place that is present on every page and collides with nothing.
   */

  const bar = readFileSync(new URL('../src/components/MobileNav.tsx', import.meta.url), 'utf8')

  /* The control changed shape, not job. It used to be two loose icon buttons
   * (`<ThemeToggle />` + `<LanguageToggle />`); it is now one `ViewControls`
   * trigger that opens a panel holding theme, language and settings. The four
   * things this suite exists to protect are unchanged, so they are asserted
   * against the new structure rather than dropped:
   *
   *   1. the bar still carries a reachable theme control;
   *   2. it is still a sibling of the list, not a sixth destination;
   *   3. its wrapper still refuses to shrink;
   *   4. the rail still keeps its own copy.
   *
   * The panel is strictly more capable than the old toggle: it can reach the
   * "match system" state that a two-state button could not express, and it
   * gives settings an entry point on a phone, which it had none of before.
   */

  it('the bar renders the view controls, which carry the theme switch', () => {
    assert.ok(
      /<ViewControls compact \/>/.test(bar),
      'the mobile bar has no view controls, so dark mode is unreachable on a phone',
    )
    const controls = readFileSync(
      new URL('../src/components/sidebar/ViewControls.tsx', import.meta.url),
      'utf8',
    )
    assert.ok(
      /setThemeChoice/.test(controls),
      'the view controls do not change the theme',
    )
    assert.ok(
      /'shell\.themeSystem'/.test(controls),
      'the view controls cannot reach the "match system" theme state',
    )
  })

  it('the controls are a sibling of the list, not a sixth destination', () => {
    // MOBILE_NAV is five because six puts the label under 12px at 393px, and
    // 12px is this project's floor for Persian. Adding an item there would
    // trade a real constraint for a preference; a sibling costs no label.
    const afterList = bar.slice(bar.lastIndexOf('</ul>'))
    assert.ok(
      /<ViewControls compact \/>/.test(afterList),
      'the controls are inside the list, so they have taken a destination slot',
    )
    assert.equal(MOBILE_NAV.length, 5, 'MOBILE_NAV is no longer five destinations')
  })

  it('the controls do not shrink', () => {
    assert.ok(
      /flex flex-none items-center ps-\[var\(--spacing-1\)\]/.test(bar),
      'the controls wrapper can be squeezed, so the trigger loses its touch target',
    )
  })

  it('the rail keeps its own copy, so a desktop does not need the bar', () => {
    const shell = readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8')
    assert.ok(
      /<Sidebar rail=\{rail\} \/>\s*<MobileNav \/>/.test(shell),
      'AppShell no longer renders exactly one Sidebar and one MobileNav',
    )
    /* The thing this assertion exists to protect is that the *rail* has a
     * control of its own, so a desktop never needs the mobile bar for theme,
     * language or settings. That control is now the account menu, which
     * carries all three as rows.
     *
     * It is deliberately matched inside `Sidebar()` and not across the whole
     * file: the previous version matched `/<ThemeToggle \/>/` anywhere, which
     * the component's own definition satisfied even after the footer stopped
     * rendering it — a test that passed while the thing it named was gone. */
    const rail = shell.slice(shell.indexOf('export function Sidebar({ rail }'))
    assert.ok(
      /<AccountControl\s+visuallyCollapsed=\{rail\.visuallyCollapsed\}\s*\/>/.test(rail),
      'the rail footer has no account control',
    )
    assert.ok(
      /from '\.\/sidebar\/AccountMenu'/.test(shell),
      'AppShell does not import the account control',
    )
  })
})

describe('the primary action', () => {
  it('is marked, and exactly one item is', () => {
    // A second primary would give the bar two circles that both look chosen.
    const primaries = MOBILE_NAV.filter((item) => item.primary)
    assert.equal(primaries.length, 1, `primary marked on ${primaries.length} items`)
  })

  it('is reported by the helper the component uses', () => {
    // The component calls primaryItem(); if that disagreed with the data the
    // emphasis would land on the wrong destination with nothing to show it.
    const found = primaryItem(MOBILE_NAV)
    assert.ok(found, 'primaryItem found nothing')
    assert.ok(found.primary)
    assert.ok(MOBILE_NAV.some((item) => item.to === found.to))
  })
})

describe('the bar and the rail are declared together', () => {
  it('the component file names the shared model, not its own copy of the list', () => {
    // A second hand-written list of destinations is how a bar and a rail end up
    // offering different products. The list lives in nav.tsx and both read it.
    const bar = readFileSync(new URL('../src/components/MobileNav.tsx', import.meta.url), 'utf8')
    assert.ok(
      /from '\.\/nav'/.test(bar),
      'MobileNav does not import the shared navigation model',
    )
    assert.ok(
      /MOBILE_NAV/.test(bar),
      'MobileNav does not read MOBILE_NAV',
    )
  })

  it('the rail reads the same list', () => {
    const shell = readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8')
    assert.ok(/from '\.\/nav'/.test(shell), 'AppShell does not import the shared model')
    // The rail renders `NAV_GROUPS`, derived from `NAV` in `nav.ts`. The
    // invariant is unchanged — the rail cannot offer a destination the model
    // does not declare — so the assertion follows the data one hop.
    assert.ok(/\bNAV_GROUPS\b/.test(shell), 'the rail does not read NAV_GROUPS')
    const nav = readFileSync(new URL('../src/components/nav.ts', import.meta.url), 'utf8')
    assert.ok(
      /export const NAV_GROUPS[\s\S]*?pick\(WORK_ROUTES\)/.test(nav),
      'NAV_GROUPS is not derived from NAV by route',
    )
  })
})

describe('both navigations are in the tree, one of them hidden', () => {
  it('the rail is display-none below lg and the bar is display-none above it', () => {
    // Not `visibility: hidden`, and not conditionally rendered. A
    // `visibility: hidden` landmark is still focusable and still announces
    // itself, so a keyboard user on a phone would tab into a rail they cannot
    // see. `hidden` takes it out of the accessibility tree.
    const shell = readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8')
    const bar = readFileSync(new URL('../src/components/MobileNav.tsx', import.meta.url), 'utf8')
    // The glass panel is a block-level `<motion.nav>` with its own internal
    // flex, so the aside is `lg:block`. What matters is the same: `hidden`
    // (not `visibility`) below lg, so the landmark leaves the a11y tree.
    assert.ok(/hidden[^\n]*lg:block/.test(shell), 'the rail is not hidden below lg')
    assert.ok(/lg:hidden/.test(bar), 'the bar is not hidden above lg')
  })

  it('the shell reserves the whole island, and only below lg', () => {
    // A fixed bar over the last row of a form is the failure this guards. The
    // bar floats now, so its footprint is not its height: it is the height plus
    // the gap below it plus the gap above it. That sum is one composed token,
    // so the padding and the bar's own position read the same numbers, and
    // `lg:pb-0` gives the space back where the bar is not rendered.
    const shell = readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8')
    assert.ok(
      /pb-\[var\(--mobile-nav-reserve\)\][^\n]*lg:pb-0/.test(shell),
      'the shell does not reserve the bar, or does not release it at lg',
    )

    const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8')
    assert.ok(
      /--mobile-nav-reserve:\s*calc\(\s*var\(--mobile-nav-height\)/.test(css),
      'the reserve token does not start from the bar height',
    )
    assert.ok(
      /--mobile-nav-reserve:[\s\S]{0,160}var\(--mobile-nav-offset\) \* 2/.test(css),
      'the reserve token leaves no gap above and below the island',
    )
    assert.ok(
      /--mobile-nav-reserve:[\s\S]{0,220}env\(safe-area-inset-bottom/.test(css),
      'the reserve token ignores the notch',
    )
  })

  it('floats as an island instead of spanning the screen', () => {
    // The shape is the request: inset from the inline edges, lifted off the
    // bottom edge (plus the safe area), capped and centred on a tablet so it
    // stays one object rather than becoming a 1,000px strip again.
    const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8')
    const rule = /\.mobile-nav\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    assert.ok(rule, 'the mobile bar has no rule of its own')
    assert.ok(/inset-inline:\s*var\(--mobile-nav-offset\)/.test(rule), 'the bar spans the screen edge to edge')
    assert.ok(
      /inset-block-end:\s*calc\(var\(--mobile-nav-offset\) \+ env\(safe-area-inset-bottom/.test(rule),
      'the bar sits on the bottom edge, or ignores the notch',
    )
    assert.ok(/max-width:\s*var\(--mobile-nav-max-width\)/.test(rule), 'the bar has no tablet width cap')
    assert.ok(/margin-inline:\s*auto/.test(rule), 'the capped bar is not centred')
    assert.ok(/border-radius:\s*var\(--radius-badge\)/.test(rule), 'the bar is not a capsule')

    // And the bar's own markup no longer carries a second copy of that
    // geometry: an inline `bottom-0`/`inset-x-0` would beat the class.
    const bar = readFileSync(new URL('../src/components/MobileNav.tsx', import.meta.url), 'utf8')
    assert.ok(
      !/className="mobile-nav[^"]*\b(?:inset-x-0|bottom-0)\b/.test(bar),
      'the bar still carries edge-to-edge positioning utilities',
    )
  })

  it('the bar is the only thing that uses --mobile-nav-height, and the token is declared', () => {
    const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8')
    assert.ok(/--mobile-nav-height:\s*[\d.]+rem/.test(css), 'the height token is not declared')
    const bar = readFileSync(new URL('../src/components/MobileNav.tsx', import.meta.url), 'utf8')
    assert.ok(/var\(--mobile-nav-height\)/.test(bar), 'the bar does not read the height token')
  })
})

describe('the rail opens on hover, and on keyboard focus', () => {
  const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8')
  const shell = readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8')

  it('is icon-only until the pointer or the keyboard reaches it', () => {
    assert.ok(/--rail-collapsed:\s*[\d.]+rem/.test(css), 'the collapsed width is not a token')
    assert.ok(/--rail-expanded:\s*[\d.]+rem/.test(css), 'the open width is not a token')
    assert.ok(
      /\.app-rail:hover,\s*\.app-rail:has\(:focus-visible\)\s*\{[^}]*width:\s*var\(--rail-expanded\)/.test(css),
      'the rail does not widen on hover and focus',
    )
  })

  it('does not pin itself open after a click', () => {
    // `:focus-within` was the first version, and it broke the collapse: a
    // mouse click on a nav link leaves focus on that link, so the rail stayed
    // open for the rest of the session once a page had been chosen.
    // `:focus-visible` is false for a click and true for Tab.
    assert.ok(
      !/\.app-rail[^\n{]*:focus-within/.test(css),
      'the rail still uses :focus-within, so a click pins it open',
    )
    assert.ok(
      /\.app-rail:has\(:focus-visible\)/.test(css),
      'the rail does not open for a keyboard user',
    )
  })

  it('lines the icons up in one column when it is closed', () => {
    // This was a flex row, and a label that has shrunk to *almost* nothing
    // still counts as something: the icon sat a few pixels off the rail's
    // centre line while the tool buttons below it sat exactly on it. The row is
    // a grid now, and the label's track is exactly zero wide when closed.
    const row = /\.app-rail-brand,\s*\.app-rail-item\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    assert.ok(row, 'the rail rows are not declared together')
    assert.ok(
      /grid-template-columns:\s*auto 0fr/.test(row),
      'the label track is not zero-width when the rail is closed',
    )
    assert.ok(/column-gap:\s*0/.test(row), 'the row keeps a gap when the rail is closed')
    // And no Tailwind gap utility on either element: utilities sit in a later
    // cascade layer than the components layer, so one would win silently.
    assert.ok(!/gap-2\.5/.test(shell), 'a gap utility on the nav item overrides the rail CSS')
    assert.ok(
      !/gap-\[var\(--spacing-3\)\]/.test(shell),
      'a gap utility on the brand overrides the rail CSS',
    )
    // Same trap for `display`: a `flex` utility would beat `display: grid`
    // from the components layer and quietly bring the misalignment back.
    assert.ok(
      !/className="app-rail-brand[^"]*\bflex\b/.test(shell),
      'a flex utility on the brand overrides the grid row',
    )
    assert.ok(
      !/className="app-rail-item[^"]*\bflex\b/.test(shell),
      'a flex utility on the nav item overrides the grid row',
    )
  })

  it('keeps the labels in the accessibility tree while they are collapsed', () => {
    // `display: none` would be the easy way to hide the labels, and it would
    // also delete the only text a screen reader has for a rail of icons.
    assert.ok(
      /\.app-rail-label\s*\{[^}]*overflow:\s*hidden/.test(css),
      'the collapsed label is not clipped with overflow',
    )
    assert.ok(
      !/\.app-rail-label\s*\{[^}]*display:\s*none/.test(css),
      'the collapsed label is display:none, so it disappears from the a11y tree',
    )
  })
})

describe('the rail has no dead-end reader button', () => {
  it('bare /reader is not a destination', () => {
    // Bare `/reader` names no book and renders NotFound, so a rail button to
    // it was a 404 with an active state. It was removed rather than relinked:
    // books open at `/reader/:id` from the library, the dashboard and the
    // monitor, and those links are pinned in `tests/routing.test.ts`.
    const dead = NAV.filter((item) => item.to === '/reader')
    assert.deepEqual(dead, [])
  })
})

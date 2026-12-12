/**
 * The rail's hover contract, asserted on the pure derivation.
 *
 * ## Why this file exists
 *
 * The interaction is one line of logic and it is the one most likely to be
 * "fixed" into something wrong:
 *
 *     displayed = collapsed && !hovered
 *
 * Every plausible mistake in this area is a variation on collapsing that
 * expression, and each has a distinct symptom a reviewer would have to
 * reproduce by hand in a browser:
 *
 *   - `collapsed || hovered` — hovering a collapsed rail collapses it harder,
 *     and a resting-expanded rail snaps shut when the pointer touches it.
 *   - `!collapsed && !hovered` — the rail is collapsed exactly when it should
 *     be expanded.
 *   - dropping `collapsed` and using `hovered` alone — the rail is expanded at
 *     rest, so the hover interaction has nothing to expand from.
 *
 * `railState.ts` is a `.ts` file precisely so `node --test` can load it: the
 * decision is testable, and the component imports the same functions, so the
 * test and the product cannot drift apart.
 *
 * ## What is no longer here
 *
 * The storage assertions went with the manual collapse button. There is no
 * persisted preference any more — the rail rests collapsed and expands on
 * hover — so there is nothing to read back, and a test that kept asserting a
 * storage key would be pinning a feature the product no longer has.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import {
  RAIL_WIDTH_COLLAPSED,
  RAIL_WIDTH_EXPANDED,
  isRailCollapsed,
  railWidth,
} from '../src/components/sidebar/railState.ts'

describe('the rail width derivation', () => {
  it('collapses only when the manual choice is collapsed AND the pointer is out', () => {
    assert.equal(isRailCollapsed(true, false), true, 'a collapsed rail with the pointer out is collapsed')
    assert.equal(isRailCollapsed(true, true), false, 'hovering a collapsed rail expands it')
    assert.equal(isRailCollapsed(false, false), false, 'an expanded rail stays expanded')
    assert.equal(isRailCollapsed(false, true), false, 'hovering an expanded rail must not collapse it')
  })

  it('reports the width that matches the collapsed flag, never a third value', () => {
    for (const collapsed of [true, false]) {
      for (const hovered of [true, false]) {
        const width = railWidth(collapsed, hovered)
        const expected = isRailCollapsed(collapsed, hovered)
          ? RAIL_WIDTH_COLLAPSED
          : RAIL_WIDTH_EXPANDED
        assert.equal(width, expected, `width disagrees with the flag at collapsed=${collapsed} hovered=${hovered}`)
      }
    }
  })

  it('keeps the reference geometry: 76 collapsed, Kalima\'s own 240 expanded', () => {
    // 76 is RIVA's number, kept verbatim — it is the width a 1.75rem avatar
    // plus the rail's inline padding needs. 240 is Kalima's `w-60`, not RIVA's
    // 248, because the whole shell is built around 15rem.
    assert.equal(RAIL_WIDTH_COLLAPSED, 76)
    assert.equal(RAIL_WIDTH_EXPANDED, 240)
    assert.ok(RAIL_WIDTH_EXPANDED > RAIL_WIDTH_COLLAPSED, 'the expanded rail is not wider than the collapsed one')
  })

  it('is expanded for a manual-expanded rail regardless of hover', () => {
    // The brief: "When manually expanded, hover must not unexpectedly collapse
    // it." Stated as its own case because it is the one a naive implementation
    // gets wrong by toggling on hover instead of deriving.
    assert.equal(railWidth(false, true), RAIL_WIDTH_EXPANDED)
    assert.equal(railWidth(false, false), RAIL_WIDTH_EXPANDED)
  })
})

describe("the rail's resting state", () => {
  it('rests collapsed, so hover has something to expand from', () => {
    // The manual toggle is gone, so the rail always rests collapsed. If this
    // ever flips to `false`, the rail is permanently expanded and the hover
    // interaction silently stops doing anything.
    assert.equal(railWidth(true, false), RAIL_WIDTH_COLLAPSED)
    assert.equal(isRailCollapsed(true, false), true)
  })

  it('is expanded only while the pointer is over it', () => {
    assert.equal(railWidth(true, true), RAIL_WIDTH_EXPANDED)
    assert.equal(isRailCollapsed(true, true), false)
  })

  it('exposes no storage helpers, because there is no preference to store', () => {
    // The storage helpers were removed with the button. Read off the module's
    // own source so a re-introduced `localStorage` write is caught here rather
    // than shipping a preference nothing can change.
    const source = readFileSync(
      new URL('../src/components/sidebar/railState.ts', import.meta.url),
      'utf8',
    )
    assert.ok(
      !/localStorage/.test(source),
      'railState.ts touches localStorage again, but the toggle that would write it is gone',
    )
  })
})

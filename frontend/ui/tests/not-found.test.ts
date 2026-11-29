/**
 * The 404 route is a product surface, not a dead end.
 *
 * These assertions read the source because the page is static: there is no
 * state machine to mount, and the failures this catches are structural -- a
 * hardcoded direction, a destination that is not mounted, a string that exists
 * in one language only.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../src/pages/NotFoundPage.tsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/pages/not-found.css', import.meta.url), 'utf8')
const fa = readFileSync(new URL('../src/i18n/fa.ts', import.meta.url), 'utf8')
const en = readFileSync(new URL('../src/i18n/en.ts', import.meta.url), 'utf8')
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')

describe('the not-found page', () => {
  it('follows the document direction instead of pinning RTL', () => {
    // The old page hardcoded dir="rtl", so the English site rendered a
    // right-to-left error page inside a left-to-right shell.
    assert.ok(!/dir="rtl"/.test(page), 'NotFoundPage pins dir="rtl"')
    assert.ok(!/dir="ltr"/.test(page), 'NotFoundPage pins dir="ltr"')
  })

  it('offers only mounted destinations', () => {
    for (const to of ['/', '/workspace', '/library', '/jobs', '/convert', '/help', '/account']) {
      assert.ok(page.includes(`to: '${to}'`), `missing destination ${to}`)
    }
    assert.ok(!page.includes("to: '/reader'"), 'bare /reader names no book')
    assert.match(app, /path="\*"/, 'App.tsx no longer mounts the catch-all route')
  })

  it('uses the rail icon set and the shared reveal primitives', () => {
    assert.match(page, /<NavIcon/, 'the cards do not use the rail icon set')
    assert.match(page, /<RevealGroup/, 'the cards do not stagger in')
    assert.ok(!/onMouseEnter/.test(page), 'hover is driven by inline mouse handlers again')
  })

  it('has every string in both dictionaries', () => {
    const used = [...page.matchAll(/'((?:notFound|nav)\.[^']+)'/g)].map((match) => match[1])
    assert.ok(used.length >= 12, 'the page does not read the dictionary for its copy')
    for (const key of new Set(used)) {
      assert.ok(fa.includes(`'${key}':`), `fa.ts is missing ${key}`)
      assert.ok(en.includes(`'${key}':`), `en.ts is missing ${key}`)
    }
  })

  it('stacks the cards and keeps a visible focus ring, with a reduce branch', () => {
    assert.match(css, /@media \(max-width: 47\.99rem\)/, 'no phone layout')
    assert.match(css, /grid-template-columns: minmax\(0, 1fr\)/, 'the phone grid does not collapse')
    assert.match(css, /\.notfound-card:focus-visible/, 'the cards have no focus ring')
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, 'no reduced-motion branch')
  })
})

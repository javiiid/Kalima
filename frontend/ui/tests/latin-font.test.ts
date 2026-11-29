/**
 * The Latin UI dresses in Geist, not in Vazirmatn's Latin.
 *
 * Asserted from the source, the way `monitor-width.test.ts` asserts the CSS
 * it depends on: the woff2 must be served locally (no CDN -- the app renders
 * offline), the face must cover the weights the UI uses, and the override
 * must be scoped to `html[lang='en']` with Vazirmatn kept second in the
 * stack, so Persian inside English sentences still finds its glyphs.
 *
 * Geist replaced Manrope as the product face. Manrope stays registered in
 * `fonts-latin.css` so a stale cached stylesheet does not fall back to a
 * system font, but it is no longer what the UI asks for.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { existsSync, readFileSync, statSync } from 'node:fs'

const geist = new URL('../public/fonts/Geist-Variable.woff2', import.meta.url)
const manrope = new URL('../public/fonts/Manrope-Variable.woff2', import.meta.url)
const face = readFileSync(new URL('../src/styles/fonts-latin.css', import.meta.url), 'utf8')
const tokens = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8')

describe('latin font', () => {
  it('is served from this origin, not a CDN', () => {
    assert.ok(existsSync(geist), 'Geist-Variable.woff2 is missing from public/fonts')
    assert.ok(statSync(geist).size > 10000, 'the woff2 looks truncated')
    // Kept registered for cached-stylesheet safety, so the file must stay.
    assert.ok(existsSync(manrope), 'Manrope-Variable.woff2 is missing from public/fonts')
  })

  it('covers every weight with one variable face', () => {
    assert.ok(/font-family:\s*'Geist'/.test(face))
    assert.ok(/font-weight:\s*100 900/.test(face), 'weights outside 100-900 would synthesize')
    assert.ok(/\/fonts\/Geist-Variable\.woff2/.test(face))
  })

  it('applies to English only, with Vazirmatn kept for Persian fallback', () => {
    assert.ok(
      /html\[lang='en'\]\s*body\s*\{[^}]*font-family:\s*'Geist',\s*'Vazirmatn'/.test(tokens),
    )
  })

  it('is the default stack too, so the app never falls back to a system font', () => {
    assert.ok(/--font-sans:\s*'Geist',\s*'Vazirmatn'/.test(tokens))
  })
})

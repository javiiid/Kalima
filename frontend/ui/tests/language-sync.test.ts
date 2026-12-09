/**
 * Phase 0-3 (D-18): the two decisions behind one language source.
 *
 * The pieces that can be wrong are decisions, not rendering: which side wins
 * when the stored preference and this browser disagree at load, and which
 * patch a change persists. Both live in `lib/languageSync.ts` so they can be
 * asserted here without a DOM or a network.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { languageAtLoad, languagePatch } from '../src/lib/languageSync.ts'
import { LANGUAGE_KEY } from '../src/i18n/lang.ts'

describe('language at load', () => {
  it('the stored preference wins for a signed-in account', () => {
    // The account travels between devices; this browser's localStorage does
    // not. An account set to English must open English everywhere.
    assert.equal(languageAtLoad('fa', 'en'), 'en')
    assert.equal(languageAtLoad('en', 'fa'), 'fa')
  })

  it('agreement is a no-op', () => {
    assert.equal(languageAtLoad('fa', 'fa'), 'fa')
    assert.equal(languageAtLoad('en', 'en'), 'en')
  })

  it('a visitor with no server answer keeps the browser choice', () => {
    // `null` is "not signed in" or "the answer has not arrived"; neither is a
    // fact about the account, so localStorage stays in charge.
    assert.equal(languageAtLoad('en', null), 'en')
    assert.equal(languageAtLoad('fa', undefined), 'fa')
  })
})

describe('language persistence patch', () => {
  it('writes the official source, nested under general', () => {
    assert.deepEqual(languagePatch('en'), { general: { language: 'en' } })
    assert.deepEqual(languagePatch('fa'), { general: { language: 'fa' } })
  })
})

describe('the shared storage key', () => {
  it('is still jbook-language, shared with the Python pages', () => {
    assert.equal(LANGUAGE_KEY, 'jbook-language')
  })
})

/**
 * The account page's decisions, asserted without a DOM.
 *
 * The page itself is mostly layout; the parts that can be wrong are the
 * readiness arithmetic, the priority order of the next-step recommendation,
 * the monogram, and the reading window. Each of those is a pure function in
 * `lib/account.ts` precisely so it can be checked here.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  anchorRoute,
  fillReadingSeries,
  initials,
  nextAction,
  readinessChecklist,
  readinessPercent,
} from '../src/lib/account.ts'

describe('readiness checklist', () => {
  it('treats an unknown verification answer as not done, not as verified', () => {
    const items = readinessChecklist({
      emailVerified: null,
      books: 0,
      completedJobs: 0,
    })
    assert.equal(items.every((item) => !item.done), true)
    assert.equal(readinessPercent(items), 0)
  })

  it('counts each durable fact once and keeps a stable order', () => {
    const items = readinessChecklist({
      emailVerified: true,
      books: 2,
      completedJobs: 1,
    })
    assert.deepEqual(
      items.map((item) => item.id),
      ['email-verified', 'book', 'translation'],
    )
    assert.equal(items.filter((item) => item.done).length, 3)
    assert.equal(readinessPercent(items), 100)
  })

  it('never divides by zero', () => {
    assert.equal(readinessPercent([]), 0)
  })

  it('sends the email step to the profile page, not an anchor on a gone page', () => {
    const items = readinessChecklist({ emailVerified: false, books: 1, completedJobs: 1 })
    assert.equal(items.find((item) => item.id === 'email-verified')?.to, '/account/profile')
  })
})

describe('next action', () => {
  it('puts an unverified address first, even with work already done', () => {
    assert.deepEqual(
      nextAction({ emailVerified: false, books: 4, activeProjects: 2, completedJobs: 9 }),
      { id: 'email', to: '/account/profile' },
    )
  })

  it('prefers an empty library over old completed work', () => {
    assert.deepEqual(
      nextAction({ emailVerified: true, books: 0, activeProjects: 0, completedJobs: 9 }),
      { id: 'upload', to: '/workspace' },
    )
  })

  it('prefers running work over reading', () => {
    assert.deepEqual(
      nextAction({ emailVerified: true, books: 3, activeProjects: 1, completedJobs: 9 }),
      { id: 'monitor', to: '/jobs' },
    )
  })

  it('falls back to reading when nothing is running', () => {
    assert.deepEqual(
      nextAction({ emailVerified: true, books: 3, activeProjects: 0, completedJobs: 1 }),
      { id: 'read', to: '/library' },
    )
  })

  it('does not treat an unknown verification answer as a blocker', () => {
    assert.equal(
      nextAction({ emailVerified: null, books: 1, activeProjects: 0, completedJobs: 0 }).id,
      'upload',
    )
  })
})

describe('legacy anchor routes', () => {
  it('maps each section anchor to the route that now owns it', () => {
    assert.equal(anchorRoute('#profile'), '/account/profile#profile')
    assert.equal(anchorRoute('#identity'), '/account/profile#identity')
    assert.equal(anchorRoute('#security'), '/account/security#security')
    assert.equal(anchorRoute('#keys'), '/account/security/keys#keys')
    assert.equal(anchorRoute('#ledger'), '/account/usage#ledger')
    assert.equal(anchorRoute('#storage'), '/account/usage#storage')
    assert.equal(anchorRoute('#packs'), '/account/data#packs')
    assert.equal(anchorRoute('#appearance'), '/account/preferences#appearance')
  })

  it('sends overview-only anchors to the plain overview route', () => {
    assert.equal(anchorRoute('#acc-top'), '/account')
    assert.equal(anchorRoute('#readiness'), '/account')
    assert.equal(anchorRoute('#activity'), '/account')
    assert.equal(anchorRoute('#publisher'), '/account')
  })

  it('returns null for unknown or empty hashes so the layout leaves them alone', () => {
    assert.equal(anchorRoute('#never-existed'), null)
    assert.equal(anchorRoute(''), null)
    assert.equal(anchorRoute('#'), null)
  })
})

describe('initials', () => {
  it('uses the first and last words for Latin names', () => {
    assert.equal(initials('Sara Ahmadi'), 'SA')
  })

  it('uses the first and last words for Persian names', () => {
    assert.equal(initials('سارا احمدی'), 'سا')
  })

  it('falls back for an empty name', () => {
    assert.equal(initials('   '), 'K')
  })

  it('does not split an astral character in half', () => {
    assert.equal(initials('😀 Book'), '😀B')
  })
})

describe('reading series', () => {
  it('fills missing days with zeros and ends on today', () => {
    const series = fillReadingSeries([{ day: '2026-11-26', pages: 5 }], 3, '2026-11-27')
    assert.deepEqual(series, [
      { day: '2026-11-25', pages: 0 },
      { day: '2026-11-26', pages: 5 },
      { day: '2026-11-27', pages: 0 },
    ])
  })

  it('returns exactly the requested number of days', () => {
    assert.equal(fillReadingSeries([], 30, '2026-11-27').length, 30)
  })

  it('returns an empty series for an invalid date', () => {
    assert.deepEqual(fillReadingSeries([], 7, 'not-a-date'), [])
  })
})

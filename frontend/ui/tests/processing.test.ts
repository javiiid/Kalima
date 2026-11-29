/**
 * The processing surface's honesty rules, asserted without a DOM.
 *
 * The signature animation is the one place in the product where a plausible
 * lie is easy to ship: a five-stage narrative that walks down on a timer looks
 * better than a progress bar and is entirely fabricated. These tests exist so
 * that "no fake progress" is a checked property rather than a good intention.
 *
 * The backend can report exactly seven statuses. Every one of them is covered
 * here, plus the awkward in-between cases the real payload produces.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

import {
  isLiveStatus,
  processingStage,
  stageLabelKey,
  stageOrdinal,
} from '../src/lib/processing.ts'

describe('processing stage: indeterminate states never carry numbers', () => {
  it('treats a queued job as waiting, with no counts and no percent', () => {
    const stage = processingStage({ status: 'queued', progress: { completed: 0, total: 0, percent: 0 } })
    assert.equal(stage.id, 'waiting')
    assert.equal(stage.determinate, false)
    assert.equal(stage.percent, 0)
    assert.equal(stage.total, 0)
    assert.equal(stage.etaSeconds, null)
    assert.equal(stage.live, true)
  })

  it('treats a running job with no chunk total as preparing, not as 0%', () => {
    // This is the case that matters: `total: 0` means "not counted yet", and
    // rendering it as a 0% bar tells the reader the run has not started.
    const stage = processingStage({ status: 'running', progress: { completed: 0, total: 0, percent: 0 } })
    assert.equal(stage.id, 'preparing')
    assert.equal(stage.determinate, false)
    assert.equal(stage.percent, 0)
    assert.equal(stage.live, true)
  })

  it('treats a missing progress object as indeterminate rather than as zero', () => {
    const stage = processingStage({ status: 'running' })
    assert.equal(stage.id, 'preparing')
    assert.equal(stage.determinate, false)
    assert.equal(stage.total, 0)
  })

  it('does not report an ETA before there is a real total', () => {
    const stage = processingStage({ status: 'running', progress: { completed: 0, total: 0 }, eta_seconds: 300 })
    assert.equal(stage.etaSeconds, null)
  })
})

describe('processing stage: determinate progress comes from real counts', () => {
  it('reports the real fraction and ETA while translating', () => {
    const stage = processingStage({
      status: 'running',
      progress: { completed: 30, total: 120, percent: 25 },
      eta_seconds: 240,
    })
    assert.equal(stage.id, 'translating')
    assert.equal(stage.determinate, true)
    assert.equal(stage.completed, 30)
    assert.equal(stage.total, 120)
    assert.equal(stage.percent, 25)
    assert.equal(stage.etaSeconds, 240)
  })

  it('derives the percent from the counts instead of trusting the field', () => {
    // A resume can leave `percent` outside 0-100; the Python monitor clamped it
    // before assigning a width. Deriving it keeps the bar and the fraction from
    // contradicting each other.
    const stage = processingStage({
      status: 'running',
      progress: { completed: 1, total: 4, percent: 140 },
    })
    assert.equal(stage.percent, 25)
  })

  it('clamps a percent that would round past 100', () => {
    const stage = processingStage({
      status: 'running',
      progress: { completed: 999, total: 100 },
    })
    assert.equal(stage.percent, 100)
  })

  it('ignores a non-positive ETA rather than showing "0 min"', () => {
    const stage = processingStage({
      status: 'running',
      progress: { completed: 1, total: 10 },
      eta_seconds: 0,
    })
    assert.equal(stage.etaSeconds, null)
  })
})

describe('processing stage: in-flight and at-rest are distinct', () => {
  it('reads stopping as finishing, and keeps polling', () => {
    const stage = processingStage({ status: 'stopping', progress: { completed: 5, total: 20 } })
    assert.equal(stage.id, 'finishing')
    assert.equal(stage.live, true)
    assert.equal(stage.terminal, false)
  })

  it('reads paused as at rest, not live, and keeps the real remainder', () => {
    const stage = processingStage({ status: 'paused', progress: { completed: 5, total: 20 } })
    assert.equal(stage.id, 'paused')
    assert.equal(stage.live, false)
    assert.equal(stage.terminal, false)
    assert.equal(stage.completed, 5)
    assert.equal(stage.total, 20)
  })
})

describe('processing stage: completion requires a real output file', () => {
  it('delivers only when the server also gave a download path', () => {
    const stage = processingStage({
      status: 'completed',
      progress: { completed: 20, total: 20 },
      download: '/downloads/abc123',
    })
    assert.equal(stage.id, 'delivered')
    assert.equal(stage.terminal, true)
    assert.equal(stage.live, false)
    assert.equal(stage.percent, 100)
  })

  it('stays in finishing when completed has no output to hand over', () => {
    // Announcing "your book is ready" over a missing file is the worst failure
    // available on this surface.
    const stage = processingStage({ status: 'completed', progress: { completed: 20, total: 20 } })
    assert.equal(stage.id, 'finishing')
    assert.equal(stage.terminal, false)
    assert.equal(stage.live, true)
  })
})

describe('processing stage: terminal failures are honest', () => {
  it('maps failed and cancelled to their own stages, and stops polling', () => {
    for (const status of ['failed', 'cancelled'] as const) {
      const stage = processingStage({ status, progress: { completed: 3, total: 20 } })
      assert.equal(stage.id, status)
      assert.equal(stage.terminal, true)
      assert.equal(stage.live, false)
    }
  })

  it('does not invent a stage for a status the backend has not shipped yet', () => {
    const stage = processingStage({ status: 'reticulating', progress: { completed: 1, total: 2 } })
    assert.equal(stage.id, 'waiting')
    assert.equal(stage.terminal, false)
  })
})

describe('processing stage: the visual beats', () => {
  it('advances the ordinal across the three backed beats only', () => {
    const waiting = processingStage({ status: 'queued' })
    const translating = processingStage({ status: 'running', progress: { completed: 1, total: 10 } })
    const finishing = processingStage({ status: 'stopping', progress: { completed: 1, total: 10 } })
    assert.equal(stageOrdinal(waiting), 1)
    assert.equal(stageOrdinal(translating), 2)
    assert.equal(stageOrdinal(finishing), 3)
  })

  it('gives the terminal states their own composition, not a beat', () => {
    const delivered = processingStage({ status: 'completed', download: '/downloads/x' })
    assert.equal(stageOrdinal(delivered), 0)
  })

  it('names an i18n key for every stage it can return', () => {
    const statuses = ['queued', 'running', 'stopping', 'paused', 'failed', 'cancelled']
    for (const status of statuses) {
      const stage = processingStage({ status, progress: { completed: 1, total: 10 } })
      assert.match(stageLabelKey(stage), /^process\.stage\./)
    }
  })
})

describe('isLiveStatus', () => {
  it('counts stopping as live, because in-flight work is still finishing', () => {
    assert.equal(isLiveStatus('stopping'), true)
    assert.equal(isLiveStatus('paused'), false)
    assert.equal(isLiveStatus('completed'), false)
  })
})

/**
 * The stagger contract, checked against the source rather than the DOM.
 *
 * This exists because the defect it guards was invisible to every other check:
 * `processing.css` staggered the particles with `:nth-child(1..7)` and the
 * target lines with `:nth-of-type(2..5)`, and neither matched anything. The
 * particles are the 19th-25th children of the `<svg>`, and the target rects
 * are rects 11-16, so every element animated at 0ms and the "flow" moved as
 * one block. `tsc`, the linter, the contrast audit and the 18 logic tests all
 * passed while the signature animation was flat.
 *
 * The rule now is: the delay comes from `--i`, which the component sets from
 * the map index. A positional selector cannot express that safely, because it
 * silently breaks the moment a sibling is added.
 */
describe('processing animation: the stagger has a real source', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

  it('drives the particle and target delays from --i, not a positional selector', () => {
    const css = read('../src/styles/processing.css')
    assert.match(
      css,
      /\.proc-particle\s*\{\s*animation-delay:\s*calc\(var\(--i/,
      'the particle stagger no longer reads --i',
    )
    assert.match(
      css,
      /\.proc-line-target\s*\{[^}]*animation-delay:\s*calc\(var\(--i/,
      'the target-line stagger no longer reads --i',
    )
  })

  it('does not stagger by nth-child or nth-of-type, which counted the wrong siblings', () => {
    const css = read('../src/styles/processing.css')
    assert.ok(
      !/\.proc-(?:particle|line-target):nth-(?:child|of-type)/.test(css),
      'a positional stagger selector is back; it will not match the intended elements',
    )
  })

  it('sets --i on every staggered element in the component', () => {
    const tsx = read('../src/components/monitor/ProcessingStage.tsx')
    // One for the target lines, one for the particles.
    const occurrences = tsx.match(/'--i':\s*index/g) ?? []
    assert.equal(occurrences.length, 2, 'expected --i on both the target lines and the particles')
  })
})

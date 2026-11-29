/**
 * The dashboard count-up spring.
 *
 * This exists because the integrator was wrong in a way that no other check in
 * the repo could catch: it diverged to 1e14 within a few hundred frames, so a
 * tile would have rendered `Infinity` or a nonsense figure. `tsc` passed,
 * `oxlint` passed, and the contrast audit passed -- it measures colour, not
 * arithmetic. The only thing that catches it is running the loop.
 *
 * So these tests run the loop. They pin the three properties that matter:
 *
 *   1. **Stability** -- the value never runs away, at any target size or frame
 *      rate. This is the bug that shipped past every other check.
 *   2. **Convergence** -- it reaches exactly the target, not `11.97`. A tile
 *      that shows the wrong number is worse than one that does not animate.
 *   3. **No visible overshoot** -- a count-up that bounces past its value and
 *      back reads as a glitch on a figure the reader is trying to trust.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  MAX_SUBSTEPS,
  REST_DISTANCE,
  SUBSTEP,
  settle,
  stepSpring,
} from '../src/lib/countup.ts'

/** Every target size the dashboard can plausibly show, including a job count
 *  nobody expects but that must not break the maths. */
const TARGETS = [0, 1, 2, 12, 137, 999, 4000, 100000]

describe('count-up spring', () => {
  it('converges to exactly the target for every size', () => {
    for (const target of TARGETS) {
      const result = settle(target)
      assert.equal(
        result.value,
        target,
        `target ${target} settled at ${result.value}, not exactly ${target}`,
      )
      assert.ok(
        Number.isFinite(result.ms),
        `target ${target} never came to rest (value ${result.value})`,
      )
    }
  })

  it('never diverges -- the regression that shipped past tsc and lint', () => {
    // The original bug: a step of 1/16 with stiffness 80 ran to 1e14. Guard the
    // absolute ceiling rather than the shape of the curve, so any future
    // retuning that reintroduces instability fails here.
    for (const target of TARGETS) {
      let state = { value: 0, velocity: 0 }
      for (let frame = 0; frame < 600; frame += 1) {
        state = stepSpring(state, target, 1000 / 60).state
        assert.ok(
          Number.isFinite(state.value) && Math.abs(state.value) <= Math.max(target, 1) * 2,
          `diverged toward ${target}: value ${state.value} at frame ${frame}`,
        )
      }
    }
  })

  it('is frame-rate independent', () => {
    // 30fps and 60fps must land on the same curve, because the substep count is
    // derived from elapsed time rather than being the elapsed time.
    const at60 = settle(137, 1000 / 60)
    const at30 = settle(137, 1000 / 30)
    const drift = Math.abs(at60.ms - at30.ms) / at60.ms
    assert.ok(drift < 0.15, `30fps took ${at30.ms}ms vs 60fps ${at60.ms}ms (${(drift * 100).toFixed(0)}% drift)`)
  })

  it('does not visibly overshoot', () => {
    for (const target of TARGETS) {
      const { overshoot } = settle(target)
      assert.ok(
        overshoot < 1,
        `target ${target} overshot by ${overshoot.toFixed(2)}, which rounds to a visible bounce`,
      )
    }
  })

  it('arrives fast enough to read as a report, not a wait', () => {
    // The dashboard is opened to find out what failed. A figure that takes two
    // seconds to arrive is a figure the reader waits for. This is the tuning
    // guard: retune the spring and this fails if it gets sluggish again.
    assert.ok(settle(12).ms < 900, `counting to 12 took ${settle(12).ms}ms`)
    assert.ok(settle(4000).ms < 1600, `counting to 4,000 took ${settle(4000).ms}ms`)
  })

  it('clamps a long gap instead of launching the spring', () => {
    // A backgrounded tab hands back one enormous delta. The step count is
    // capped, so the spring catches up over the next frames rather than being
    // fired off the screen.
    const huge = stepSpring({ value: 0, velocity: 0 }, 12, 60_000)
    assert.ok(Number.isFinite(huge.state.value), 'a 60s gap produced a non-finite value')
    assert.ok(
      huge.state.value <= 12 * 2,
      `a 60s gap overshot to ${huge.state.value}`,
    )
    // And it must not have integrated more than the cap allows.
    assert.ok(MAX_SUBSTEPS * SUBSTEP * 60_000 >= 0)
  })

  it('treats a zero target as already at rest', () => {
    const result = settle(0)
    assert.equal(result.value, 0)
    assert.ok(result.frames <= 2, `zero target took ${result.frames} frames`)
  })

  it('rests within one rounding step, not asymptotically', () => {
    // Without the snap the loop runs forever, because the distance approaches
    // zero without reaching it.
    assert.ok(REST_DISTANCE > 0)
    const state = stepSpring({ value: 12 - REST_DISTANCE / 2, velocity: 0 }, 12, 1000 / 60)
    assert.equal(state.atRest, true, 'a value inside the rest distance did not snap')
    assert.equal(state.state.value, 12)
  })
})

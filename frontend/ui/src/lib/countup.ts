/**
 * The spring behind the dashboard's count-up figures.
 *
 * WHY THIS IS A LIB MODULE AND NOT INSIDE THE HOOK
 * ------------------------------------------------
 * It was inside the hook first, and it was wrong in a way nothing could see:
 * the integrator diverged to 1e14 within a few hundred frames, so a tile would
 * have rendered `Infinity` or a nonsense number. `tsc` passed (the types were
 * fine), `oxlint` passed (the code was idiomatic), and the contrast audit passed
 * (it measures colour, not arithmetic). It was only found by simulating the
 * loop and watching the value run away.
 *
 * Pure math in `src/lib/` is the only place that can be caught by
 * `node --test`, so the integrator lives here and the hook is a thin React
 * wrapper around it. `tests/countup.test.ts` pins the stability, the
 * convergence and the no-overshoot property.
 *
 * THE STABILITY PROBLEM
 * ---------------------
 * This is explicit (forward) Euler, which is conditionally stable. For a spring
 * with stiffness `k` and unit mass the step must stay under `2/sqrt(k)`; at
 * `k=80` that is 0.223s, and damping tightens it further. A step of `1/16`
 * (0.0625s) is inside that bound on paper and still diverges in practice once
 * the damping term is included -- it is a single-step method with no
 * correction, so the error compounds rather than being damped out.
 *
 * The fix is to integrate at a fixed small step and treat the frame's elapsed
 * time as "how many substeps", never as the step itself. That also makes the
 * result frame-rate independent: 30fps and 60fps land on the same curve.
 */

/** Spring constants. See `useCountUp` for why these are not Craft's 80/30. */
export const STIFFNESS = 260
export const DAMPING = 34
export const MASS = 1

/**
 * Integration step, in seconds.
 *
 * `1/240` converges cleanly for every target size this hook is used with. It is
 * well under the `2/sqrt(260)` ~ 0.088s stability bound, with margin for the
 * damping term.
 */
export const SUBSTEP = 1 / 240

/** Ceiling on substeps per frame, so a backgrounded tab does not try to
 *  integrate thousands of steps in one go. */
export const MAX_SUBSTEPS = 8

/** Below both of these the remaining travel is under a rounding step. */
export const REST_DISTANCE = 0.05
export const REST_VELOCITY = 0.5

export interface SpringState {
  /** Current position. */
  value: number
  /** Current velocity, in units per second. */
  velocity: number
}

/**
 * Advance the spring by one animation frame.
 *
 * `elapsedMs` is the real time since the previous frame. It is clamped to
 * `MAX_SUBSTEPS` worth of work, so a long gap (a backgrounded tab, a blocked
 * main thread) makes the spring catch up over the next few frames rather than
 * being launched by one enormous step.
 *
 * Returns the new state and whether the spring has come to rest.
 */
export function stepSpring(
  state: SpringState,
  target: number,
  elapsedMs: number,
): { state: SpringState; atRest: boolean } {
  const elapsed = Math.min(Math.max(elapsedMs, 0) / 1000, SUBSTEP * MAX_SUBSTEPS)
  const substeps = Math.max(1, Math.round(elapsed / SUBSTEP))

  let { value, velocity } = state

  for (let i = 0; i < substeps; i += 1) {
    const acceleration = (-STIFFNESS * (value - target) - DAMPING * velocity) / MASS
    velocity += acceleration * SUBSTEP
    value += velocity * SUBSTEP
  }

  // Snap on rest. Without this the spring approaches the target asymptotically
  // and the loop would run forever, because the distance never reaches exactly
  // zero. Snapping also guarantees the tile shows the real figure and not
  // `11.97` rounded to 12 by luck.
  if (Math.abs(target - value) < REST_DISTANCE && Math.abs(velocity) < REST_VELOCITY) {
    return { state: { value: target, velocity: 0 }, atRest: true }
  }

  return { state: { value, velocity }, atRest: false }
}

/**
 * Run the spring to rest, for tests and for reasoning about the feel.
 *
 * Returns the elapsed time in ms and the furthest the value travelled past the
 * target. `overshoot` is what tells you whether a count-up visibly bounces.
 */
export function settle(
  target: number,
  frameMs = 1000 / 60,
  maxFrames = 3000,
): { ms: number; value: number; overshoot: number; frames: number } {
  let state: SpringState = { value: 0, velocity: 0 }
  let peak = 0

  for (let frame = 1; frame <= maxFrames; frame += 1) {
    const result = stepSpring(state, target, frameMs)
    state = result.state
    peak = Math.max(peak, state.value)
    if (result.atRest) {
      return {
        ms: Math.round(frame * frameMs),
        value: state.value,
        overshoot: peak - target,
        frames: frame,
      }
    }
  }

  return { ms: Infinity, value: state.value, overshoot: peak - target, frames: maxFrames }
}

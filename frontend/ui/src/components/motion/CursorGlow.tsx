/**
 * The cursor-following light. RETIRED.
 *
 * WHAT THIS WAS
 * -------------
 * A 700px orange radial disc, `position: fixed`, spring-following the pointer
 * across every surface inside `AppShell` -- dashboard, library, monitor,
 * reader. It was ported from a reference landing hero that used the same
 * technique in violet.
 *
 * WHY IT IS NO LONGER RENDERED
 * ----------------------------
 * Three reasons, in order of weight:
 *
 * 1. **It was the haze.** A 10% orange disc at 700px is not a subtle
 *    highlight; over a black surface it is a visible warm cloud that sits
 *    behind the content column and moves. On the library page it stacked with
 *    the hero wash and the empty panel's wash, and the whole content area read
 *    brown -- the exact failure the skill names as "a screen whose background
 *    reads as orange has gone too far".
 * 2. **It is decoration that performs.** It communicates no state. The skill's
 *    motion rule is that motion explains something; a light that chases a
 *    pointer explains nothing about a book translation.
 * 3. **It cost a repaint every frame** on every app surface, for a layer that
 *    was almost entirely hidden behind opaque panels anyway.
 *
 * The component is kept rather than deleted so nothing else that references it
 * breaks, and so the decision is documented where the code was. It renders
 * nothing and exports the same name. If it is ever wanted back, it should be
 * scoped to a landing hero with a far lower stop, not to the whole app.
 */
export function CursorGlow() {
  return null
}

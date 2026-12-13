import {
  Activity,
  ArrowRightLeft,
  BookOpen,
  BookPlus,
  CircleHelp,
  CircleUserRound,
  LayoutDashboard,
  Library,
  type LucideIcon,
} from 'lucide-react'
import type { NavIconName } from './nav'

/**
 * The icon set.
 *
 * The only place a name becomes a shape. 24px on a 1.75 stroke, `currentColor`
 * so it inherits whatever the theme resolved, and no fill -- these are outlines
 * because a filled glyph at 20px turns to mud in the dark theme.
 *
 * The shapes come from `lucide-react`, which is now a real dependency of this
 * package (it was already used by the rail for its chevrons and brand mark).
 * The names below are the same seven Lucide drawings that used to be inlined
 * here by hand, so the rail looks identical -- only the source of the path data
 * changed. `lucide-react`'s own default stroke is 2; this project draws at 1.75,
 * so every glyph is rendered with an explicit stroke width rather than relying
 * on the library's default.
 *
 * `aria-hidden` on every one: the visible label beside each icon already names
 * the destination, so announcing the shape as well would read it twice.
 */
export interface NavIconProps {
  /**
   * Rendered size in pixels.
   *
   * Declared as possibly-undefined explicitly because the project compiles with
   * `exactOptionalPropertyTypes`, where `size?: number` refuses a
   * `number | undefined` from a caller that forwards an optional prop. The
   * default below is what makes the value a `number` by the time it is used.
   */
  size?: number | undefined
}

/** The rail's stroke weight. Lucide's own default is 2, which is too heavy here. */
const STROKE = 1.75

const GLYPHS: Record<NavIconName, LucideIcon> = {
  /** A dashboard: four panes of unequal weight. */
  dashboard: LayoutDashboard,
  /** Add a book: a document with a plus. The app's primary action. */
  add: BookPlus,
  /** Convert: two arrows swapping direction. */
  convert: ArrowRightLeft,
  /** Watch a translation run: a pulse. */
  monitor: Activity,
  /** Library: four leaning spines. */
  library: Library,
  /** Read: an open book. */
  reader: BookOpen,
  /** Account: a person in a circle. */
  account: CircleUserRound,
  /** Help: a question mark in a circle. */
  help: CircleHelp,
}

export function NavIcon({
  name,
  size = 24,
  strokeWidth,
}: {
  name: NavIconName
  size?: number | undefined
  strokeWidth?: number | undefined
}) {
  const Glyph = GLYPHS[name]
  return (
    <Glyph
      size={size}
      strokeWidth={strokeWidth ?? STROKE}
      aria-hidden="true"
      focusable="false"
    />
  )
}

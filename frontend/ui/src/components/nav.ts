/**
 * The navigation model, in one place.
 *
 * ## Why this is a `.ts` and not a `.tsx`
 *
 * It holds no JSX. The icon is a *name*, resolved to a component by
 * `NavIcon.tsx`, so the model is importable by `node --test` -- which cannot load
 * a `.tsx` at all, and therefore could not assert anything about the bar's
 * contents if the icons lived here. `tests/mobile-nav.test.ts` reads this file
 * directly; that is the only reason for the split, and it is a real one: a test
 * that has to reconstruct the data to check the data is checking its own copy.
 *
 * ## Why the icons are named and not drawn
 *
 * The rail used text characters -- `◧ ＋ ⇄ ◷ ▣ ❐ ◈`. A glyph is a font lookup
 * dressed up as an icon: it changes with whatever font is installed, it cannot
 * take a stroke weight, and it is a text character, so a screen reader reads it
 * out. `check-brand.mjs` cannot catch any of that. The replacements are 24px
 * strokes on `currentColor`, so they inherit the theme and scale.
 *
 * ## Why there are two lists
 *
 * The rail carries six destinations. A bottom bar carries five, because six
 * already puts the label under 12px on a 393px screen -- and 12px is this
 * project's floor for Persian, where the letters join and the shapes are what
 * tell them apart.
 *
 * The split is declared here rather than in either component, so the desktop and
 * mobile navigations cannot disagree about what exists. The items left out of
 * the bar are not gone: each is one tap from a page that is in the bar.
 */

/** The icon set, as names. `NavIcon.tsx` is the only thing that maps these. */
export type NavIconName =
  | 'dashboard'
  | 'add'
  | 'convert'
  | 'monitor'
  | 'library'
  | 'reader'
  | 'account'
  | 'help'

export interface NavItem {
  to: string
  /**
   * The dictionary key for the label. Components render `t(key)` and fall
   * back to `label`/`short` below, which stay Persian: they are the default
   * language's own words, and `tests/mobile-nav.test.ts` reads them directly
   * to assert the bar's shape without rendering anything.
   */
  key: 'dashboard' | 'workspace' | 'convert' | 'jobs' | 'library' | 'account' | 'help'
  /** The full label, for the rail, where there is room for it. */
  label: string
  /**
   * The label for the bottom bar. A separate field rather than a truncation of
   * `label`, because `پایش ترجمه` cut to five characters is not a word -- it is a
   * different word, and a truncation has no way to know that.
   */
  short: string
  icon: NavIconName
  /**
   * Marks the primary action. In the bar it keeps a faint indicator at rest, so
   * the one thing worth doing stays visible without being selected.
   */
  primary?: boolean
}

/** Every destination, in rail order. */
export const NAV: readonly NavItem[] = [
  { to: '/', key: 'dashboard', label: 'داشبورد', short: 'داشبورد', icon: 'dashboard' },
  { to: '/workspace', key: 'workspace', label: 'افزودن کتاب', short: 'افزودن', icon: 'add', primary: true },
  { to: '/convert', key: 'convert', label: 'تبدیل فایل', short: 'تبدیل', icon: 'convert' },
  { to: '/jobs', key: 'jobs', label: 'پایش ترجمه', short: 'پایش', icon: 'monitor' },
  { to: '/library', key: 'library', label: 'کتابخانه', short: 'کتابخانه', icon: 'library' },
  /* No `/reader` entry: bare `/reader` names no book and renders NotFound, so
     a rail button to it is a dead end with an active state. Books open at
     `/reader/:id` from the library, the dashboard and the monitor instead. */
  { to: '/account', key: 'account', label: 'پنل کاربری', short: 'حساب', icon: 'account' },
  /* Help rides the rail only. The bottom bar stays five: a sixth label would
     drop under the 12px floor at 393px (`tests/mobile-nav.test.ts` holds it).
     On phones the center is one tap from the dashboard quick-access card. */
  { to: '/help', key: 'help', label: 'مرکز راهنما', short: 'راهنما', icon: 'help' },
]

/**
 * The bar's five, in reading order.
 *
 * `convert` is not here. A bar is a summary, not a second rail:
 * what is missing has to be one tap from a page that is in the bar, and it
 * is -- conversion from the dashboard. Add a sixth only after measuring that
 * a label still fits at 393px, because the step below `--text-caption` does
 * not exist in this project at all.
 */
export const MOBILE_NAV: readonly NavItem[] = [
  NAV[0] as NavItem,
  NAV[4] as NavItem,
  NAV[1] as NavItem,
  NAV[3] as NavItem,
  NAV[5] as NavItem,
]

/** The item a list treats as its primary action, if one is marked. */
export function primaryItem(items: readonly NavItem[]): NavItem | undefined {
  return items.find((item) => item.primary)
}

/**
 * The rail's grouped shape.
 *
 * ## Why this is derived, not a second list
 *
 * The rail could carry its own hand-written group structure, and then it would
 * be a third place that knows what destinations exist — after `NAV` and
 * `MOBILE_NAV`. The moment one of them is edited the others silently disagree,
 * which is exactly the failure `tests/mobile-nav.test.ts` was written to stop.
 * So the groups are built from `NAV` by route, and a route that is not in `NAV`
 * cannot appear in a group.
 *
 * ## Why two groups and not seven peers
 *
 * The reference's sidebar is built around grouped navigation, and Kalima's seven
 * destinations genuinely split: four are places you work in, three are places you
 * go to configure or get help. That is a real distinction a reader can use, not
 * a decoration — and it is the reason the rail now has group headings at all.
 *
 * `account` is deliberately NOT in a group. It is the rail's footer control
 * (`AccountMenu`), pinned below the scrolling list, so listing it twice would
 * give one destination two active states.
 *
 * ## Why the labels are keys
 *
 * Same reason as `NAV`: `node --test` cannot render `t()`, and a group heading
 * hardcoded in Persian would be wrong the moment the UI is in English. The
 * component resolves these through the dictionary.
 */
export interface NavGroup {
  /** The dictionary key for the heading. */
  labelKey: 'shell.navGroupWork' | 'shell.navGroupMore'
  items: readonly NavItem[]
}

/** The routes that make up each group, in rail order. */
const WORK_ROUTES = ['/', '/workspace', '/convert', '/jobs', '/library'] as const
const MORE_ROUTES = ['/help'] as const

function pick(routes: readonly string[]): NavItem[] {
  return routes
    .map((route) => NAV.find((item) => item.to === route))
    .filter((item): item is NavItem => item !== undefined)
}

/** The rail's groups, derived from `NAV`. */
export const NAV_GROUPS: readonly NavGroup[] = [
  { labelKey: 'shell.navGroupWork', items: pick(WORK_ROUTES) },
  { labelKey: 'shell.navGroupMore', items: pick(MORE_ROUTES) },
]

/**
 * The route id for a pathname, for the rail's `activeId`.
 *
 * `/jobs/abc123` is the monitor's detail view, so the monitor stays current.
 * `/library/abc123` is a book, so the library stays current. Exact match wins
 * first, then the longest prefix, so `/` never swallows every route.
 */
export function activeNavId(pathname: string): string | undefined {
  const bare = pathname.replace(/\/+$/, '') || '/'
  const exact = NAV.find((item) => item.to === bare)
  if (exact) return exact.to
  const prefixed = NAV
    .filter((item) => item.to !== '/' && bare.startsWith(`${item.to}/`))
    .sort((a, b) => b.to.length - a.to.length)
  return prefixed[0]?.to
}

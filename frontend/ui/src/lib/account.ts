/**
 * Pure helpers for the account page.
 *
 * The page asks three questions -- "is my setup ready?", "what should I do
 * next?" and "have I actually used this?" -- and each answer is a decision
 * rather than a rendering detail. Keeping those decisions here means they can
 * be asserted by `node --test` without a DOM, which is the same reason
 * `dashboard.ts` and `library.ts` exist.
 *
 * Nothing here invents a number. Every input comes from a real endpoint; a
 * missing provider answer stays `null` (unknown) rather than being read as
 * "not configured", because those are different facts.
 */

export type ReadinessId = 'email-verified' | 'book' | 'translation'

export interface ReadinessItem {
  id: ReadinessId
  done: boolean
  /** Where the reader goes to finish this step. */
  to: string
}

export interface ReadinessInput {
  /** `null` means the portal has not answered yet. */
  emailVerified: boolean | null
  books: number
  completedJobs: number
}

/**
 * The three durable facts that make a first translation possible.
 *
 * Phase 0-4 (D-19): the provider entry is gone. Provider configuration is
 * platform-managed, so "has a key" is not a fact a reader can act on here --
 * and an email nobody has proven is a fact that blocks account recovery, so
 * verification took its seat.
 *
 * Phase 1: the checklist stays at three items. A glossary or a filled
 * translation memory is a way to get *better* translations, not a step a
 * reader must clear, so counting them in the ring punished the everyday user
 * for not having done optional work. They stay visible as tiles instead.
 */
export function readinessChecklist(input: ReadinessInput): ReadinessItem[] {
  return [
    { id: 'email-verified', done: input.emailVerified === true, to: '/account/profile' },
    { id: 'book', done: input.books > 0, to: '/workspace' },
    { id: 'translation', done: input.completedJobs > 0, to: '/jobs' },
  ]
}

export function readinessPercent(items: ReadinessItem[]): number {
  if (items.length === 0) return 0
  const done = items.filter((item) => item.done).length
  return Math.round((done / items.length) * 100)
}

export type NextActionId = 'email' | 'upload' | 'monitor' | 'read'

export interface NextAction {
  id: NextActionId
  to: string
}

/**
 * One recommendation, in priority order.
 *
 * An unproven address blocks recovery and takes the reader to the profile
 * page, where the identity panel lives. Otherwise an empty library is the real
 * next step even if old jobs exist, and running work outranks reading because
 * it is the only state that changes on its own.
 */
export function nextAction(input: {
  emailVerified: boolean | null
  books: number
  activeProjects: number
  completedJobs: number
}): NextAction {
  if (input.emailVerified === false) return { id: 'email', to: '/account/profile' }
  if (input.books === 0) return { id: 'upload', to: '/workspace' }
  if (input.activeProjects > 0) return { id: 'monitor', to: '/jobs' }
  if (input.completedJobs > 0) return { id: 'read', to: '/library' }
  return { id: 'upload', to: '/workspace' }
}

/**
 * A one- or two-letter monogram.
 *
 * `Array.from` rather than `name[0]`: a name that starts with an emoji or an
 * astral character would otherwise be cut in half and render as a replacement
 * box. Persian and Latin both take the first letter of the first and last
 * words, which reads as initials in either script.
 */
export function initials(name: string, fallback = 'K'): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return fallback
  const first = Array.from(words[0] ?? '')[0] ?? ''
  const last = words.length > 1 ? Array.from(words[words.length - 1] ?? '')[0] ?? '' : ''
  const value = (first + last).toUpperCase()
  return value || fallback
}

export interface ReadingDay {
  day: string
  pages: number
}

/**
 * A dense, oldest-first window ending on `todayISO`.
 *
 * `GET /api/reading/stats` returns only days that have events, so plotting it
 * directly would compress the gaps and make a three-day streak look like a
 * month of reading. The window is rebuilt from the calendar instead, and a day
 * with no events is a real zero.
 */
export function fillReadingSeries(
  perDay: ReadingDay[],
  days: number,
  todayISO: string,
): ReadingDay[] {
  const count = Math.max(1, Math.trunc(days))
  const byDay = new Map(perDay.map((entry) => [entry.day, entry.pages]))
  const end = Date.parse(`${todayISO}T00:00:00Z`)
  if (Number.isNaN(end)) return []
  const series: ReadingDay[] = []
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const day = new Date(end - offset * 86_400_000).toISOString().slice(0, 10)
    series.push({ day, pages: byDay.get(day) ?? 0 })
  }
  return series
}

/**
 * Old `#anchors` to the page they now live on (phase 1, section F).
 *
 * The account was one long page; it is seven routes now, and links written
 * before that -- in chats, bookmarks, the wallet banner -- must still land.
 * The returned string is a full target: route plus, where the section exists
 * on that page, the anchor again, so the browser's own scroll does the rest.
 * An unknown hash returns `null` and the layout leaves it alone.
 */
export function anchorRoute(hash: string): string | null {
  const id = hash.replace(/^#/, '')
  if (!id) return null
  const routeFor: Record<string, string> = {
    'acc-top': '/account',
    readiness: '/account',
    activity: '/account',
    publisher: '/account',
    profile: '/account/profile',
    identity: '/account/profile',
    security: '/account/security',
    keys: '/account/security/keys',
    usage: '/account/usage',
    ledger: '/account/usage',
    storage: '/account/usage',
    data: '/account/data',
    packs: '/account/data',
    appearance: '/account/preferences',
    setup: '/account/preferences',
  }
  const route = routeFor[id]
  if (!route) return null
  // Overview anchors (`acc-top`, `readiness`, `activity`, `publisher`) point at
  // sections that live on the overview itself, so the plain route is enough.
  // Every other mapped section exists on its target page: keep the anchor so
  // the browser scrolls straight to it.
  const overviewOnly = ['acc-top', 'readiness', 'activity', 'publisher']
  return overviewOnly.includes(id) ? route : `${route}#${id}`
}

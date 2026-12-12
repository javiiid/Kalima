/**
 * The rail footer's Account control — Craft's `Dropdown → Account`.
 *
 * WHAT THE REFERENCE IS
 * ---------------------
 * Craft's `ComponentLab.tsx` has a `DropdownDemo`: a trigger button reading
 * "Account options" with a `User` icon and a trailing `ChevronDown`, opening a
 * `DropdownMenuContent` of
 *
 *     DropdownMenuLabel      "My Account"
 *     DropdownMenuSeparator
 *     DropdownMenuItem       Profile          (shortcut P)
 *     DropdownMenuItem       Settings         (shortcut S)
 *     DropdownMenuItem       Notifications
 *     DropdownMenuSeparator
 *     DropdownMenuItem       Sign out         (shortcut Q, destructive)
 *
 * That structure — label, separator, destinations, separator, sign-out — is
 * what is reproduced here, and the surface itself is `components/ui/Menu.tsx`,
 * which is the port of Craft's `dropdown-menu.tsx`.
 *
 * WHAT WAS ADAPTED, AND WHY
 * -------------------------
 * 1. **The items are Kalima's real destinations.** Craft's demo points at
 *    nothing; every row here goes somewhere that exists:
 *
 *      Profile        → /account          (the account console)
 *      Settings       → /settings         (the settings tabs)
 *      Sign out       → POST /api/auth/logout
 *
 *    Notifications and Help Center are deliberately **not** rows here. Both
 *    features still exist and are still reachable — notifications are the
 *    `notifications` tab on `/settings`, and Help Center is `/help`, which
 *    keeps its rail destination in `nav.ts` — but they are not account
 *    actions, and a menu that lists every route in the product is a second
 *    navigation rail wearing a menu's clothes. The menu is about *this
 *    account*: who you are, your console, your settings, and leaving.
 *
 * 2. **No keyboard shortcuts are shown.** Craft prints `P`/`S`/`Q` because its
 *    demo binds them. This product binds none of them, and a shortcut hint
 *    next to a row that does not respond to it is a lie in the interface. The
 *    `MenuShortcut` slot exists for a caller that really does bind one.
 *
 * 3. **The identity block carries the real name.** Craft's label is the static
 *    string "My Account". A menu whose trigger is an avatar should say whose
 *    avatar it is, so the block shows the signed-in name and address — both
 *    from `GET /api/auth/me`, the same call `AuthPage` and `LandingPage` make.
 *    Nothing is invented: with no session the menu says so and offers sign-in
 *    instead of showing a blank name.
 *
 * 4. **Theme and language are in the menu.** Craft's demo has no such rows, but
 *    this product's rail footer used to own those two controls, and the brief
 *    says to preserve existing account actions rather than drop them. They are
 *    `menuitemradio` rows with a check mark, so the menu states the current
 *    value instead of hiding it behind a second panel.
 *
 * WHY THE FOOTER IS ONE CONTROL
 * -----------------------------
 * The brief replaces the rail's bottom button with a single "Account" option.
 * The theme, language and settings controls that lived there are not deleted —
 * they are inside this menu, which is where the reference puts them, and
 * `MobileNav` keeps its own `ViewControls` trigger for the phone bar (an
 * eight-row menu is not a bottom-bar control).
 *
 * WHY THE TRIGGER OWNS ITS STATE
 * ------------------------------
 * The menu is controlled and anchored rather than cloning a `trigger` element.
 * The trigger is also wrapped in `Tooltip`, which clones its child too; two
 * clones on one element means whichever runs last silently wins. See the note
 * at the top of `components/ui/Menu.tsx`.
 */
import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { initials } from '@/lib/account.ts'
import { useTheme, type ThemeChoice } from '@/hooks/useTheme'
import { useLanguage } from '@/i18n/useLanguage.ts'
import type { StringKey } from '@/i18n/fa.ts'
import { Menu, MenuItem, MenuLabel, MenuRadioItem, MenuSeparator } from '@/components/ui/Menu'
import { Tooltip } from '@/components/ui/Tooltip'

/* ------------------------------------------------------------------ */
/* Glyphs — the rail's own 24px / 1.75 stroke, so the menu matches it  */
/* ------------------------------------------------------------------ */

function UserIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  )
}

function GearIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z" />
    </svg>
  )
}



function LogOutIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5M21 12H9" />
    </svg>
  )
}

function ChevronUpIcon() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m18 15-6-6-6 6" />
    </svg>
  )
}

function ChevronDownIcon() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  )
}

function SystemIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="2" y="4" width="20" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  )
}

const THEME_OPTIONS: ReadonlyArray<{ value: ThemeChoice; labelKey: StringKey; icon: () => React.ReactElement }> = [
  { value: 'light', labelKey: 'shell.themeLight', icon: SunIcon },
  { value: 'dark', labelKey: 'shell.themeDark', icon: MoonIcon },
  { value: 'system', labelKey: 'shell.themeSystem', icon: SystemIcon },
]

/**
 * Who is signed in.
 *
 * `authMe` is the same endpoint `AuthPage` and `LandingPage` read, so there is
 * one answer to "am I in?" across the product. A rejected call is not an error
 * to surface in the chrome — it means there is no session, and the menu says so.
 */
function useSession() {
  const query = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => api.authMe(),
    retry: false,
    staleTime: 60_000,
  })
  return {
    user: query.data?.user ?? null,
    loading: query.isPending,
  }
}

export function AccountMenu({ collapsed = false }: { collapsed?: boolean }) {
  const { t, lang, setLang } = useLanguage()
  const { choice, setThemeChoice } = useTheme()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user, loading } = useSession()
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const anchorRef = useRef<HTMLButtonElement>(null)

  const name = user?.display_name?.trim() || user?.email || t('shell.accountSignedOut')
  const avatar = user ? initials(user.display_name || user.email) : '?'

  const go = useCallback(
    (to: string) => {
      setOpen(false)
      navigate(to)
    },
    [navigate],
  )

  const signOut = useCallback(async () => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await api.authLogout()
    } catch {
      /* The cookie is cleared server-side on success. A network failure leaves
         it, and the next `authMe` reports the truth either way — the same
         contract `AuthPage.logout` keeps. */
    } finally {
      setSigningOut(false)
      setOpen(false)
      // The session is gone, so every cached answer scoped to it is stale.
      // Dropping the cache is cheaper than naming each key and cannot miss one.
      queryClient.clear()
      navigate('/login')
    }
  }, [signingOut, queryClient, navigate])

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={collapsed ? 'rail-account-trigger rail-account-trigger--collapsed' : 'rail-account-trigger'}
        /* The accessible name is the control's job, not the visible text's:
           the trigger reads "Account", and a screen reader should hear that it
           opens the account menu. */
        aria-label={t('shell.accountMenu')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="rail-account-avatar" aria-hidden="true">
          {avatar}
        </span>
        <span className="rail-account-text">
          <span className="rail-account-name">{t('shell.account')}</span>
          <span className="rail-account-sub">{loading ? '…' : name}</span>
        </span>
        <span className="rail-account-chevron" aria-hidden="true">
          {open ? <ChevronUpIcon /> : <ChevronDownIcon />}
        </span>
      </button>

      <Menu
        open={open}
        onOpenChange={setOpen}
        anchorRef={anchorRef}
        side="top"
        align="start"
        label={t('shell.accountMenu')}
        className="rail-account-menu"
        minWidth={256}
      >
        {/* The identity block. Craft's `DropdownMenuLabel`, carrying the real
            name and address rather than a static string. When there is no
            session there is no second line to show — repeating "not signed in"
            under a name that already says it is noise. */}
        <div className="rail-account-head">
          <span className="rail-account-head-avatar" aria-hidden="true">
            {avatar}
          </span>
          <span className="min-w-0">
            <span className="rail-account-head-name">{name}</span>
            {user?.email ? (
              <span className="rail-account-head-mail">{user.email}</span>
            ) : null}
          </span>
        </div>
        <MenuSeparator />

        {user ? (
          <>
            <MenuItem onSelect={() => go('/account')}>
              <UserIcon />
              {t('shell.accountProfile')}
            </MenuItem>
            <MenuItem onSelect={() => go('/settings')}>
              <GearIcon />
              {t('shell.accountSettings')}
            </MenuItem>
          </>
        ) : (
          <MenuItem onSelect={() => go('/login')}>
            <UserIcon />
            {t('shell.accountSignIn')}
          </MenuItem>
        )}

        <MenuSeparator />

        {/* Theme and language: the two controls the rail footer used to own. */}
        <MenuLabel>{t('shell.accountTheme')}</MenuLabel>
        {THEME_OPTIONS.map(({ value, labelKey, icon: Icon }) => (
          <MenuRadioItem
            key={value}
            selected={choice === value}
            onSelect={() => setThemeChoice(value)}
          >
            <Icon />
            {t(labelKey)}
          </MenuRadioItem>
        ))}

        <MenuLabel>{t('shell.accountLanguage')}</MenuLabel>
        <MenuRadioItem selected={lang === 'fa'} onSelect={() => setLang('fa')}>
          <span lang="fa">{t('shell.languageFa')}</span>
        </MenuRadioItem>
        <MenuRadioItem selected={lang === 'en'} onSelect={() => setLang('en')}>
          <span lang="en">{t('shell.languageEn')}</span>
        </MenuRadioItem>

        {user ? (
          <>
            <MenuSeparator />
            <MenuItem destructive onSelect={() => void signOut()}>
              <LogOutIcon />
              {signingOut ? t('shell.accountSigningOut') : t('shell.accountSignOut')}
            </MenuItem>
          </>
        ) : null}
      </Menu>
    </>
  )
}

/**
 * The rail footer's Account control, with a tooltip.
 *
 * The tooltip is the project's own `Tooltip` — the port of Craft's
 * `@radix-ui/react-tooltip` wrapper, which owns the 400ms delay, the 120ms
 * grace between triggers, `Escape` dismissal and the fixed-coordinate
 * positioning that lets it escape the rail's `overflow: hidden`.
 */
export function AccountControl({ visuallyCollapsed = false }: { visuallyCollapsed?: boolean }) {
  const { t } = useLanguage()
  return (
    <Tooltip label={t('shell.accountMenu')} side="top">
      <AccountMenu collapsed={visuallyCollapsed} />
    </Tooltip>
  )
}

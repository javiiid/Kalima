/**
 * The three view controls: theme, language, settings.
 *
 * WHAT THIS REPLACES
 * ------------------
 * The rail footer held a `.tool-cluster` pill: a gear link, a hairline, a round
 * theme button, another hairline, and a language pill reading "EN"/"فا". Three
 * controls in ~130px, each 40px tall, with the language one wider than the
 * others so the row was never quite aligned. The theme button was a toggle, so
 * the third state this product actually has — "follow the system" — was
 * unreachable from the rail; you had to go to `/account` to get it back.
 *
 * WHAT IT IS NOW
 * --------------
 * One trigger that opens a panel containing all three, laid out as a labelled
 * group each. That buys the room to show the *current* value rather than an
 * icon you have to decode:
 *
 *   * **Theme** — three options (light / dark / match system), which is the
 *     real model in `useTheme`, not the two the toggle could express.
 *   * **Language** — two options, each in its own script, with the active one
 *     marked.
 *   * **Settings** — a real link with a one-line description of what is behind
 *     it, instead of a bare gear.
 *
 * WHY A PANEL AND NOT THREE BETTER BUTTONS
 * ----------------------------------------
 * The brief allows any presentation for these three. Three separate popovers
 * would be three outside-click handlers, three focus traps and three Escape
 * paths in a 240px column. One panel is one of each, and it also gives the
 * controls a shared "view preferences" identity, which is what they are.
 *
 * THE CONTRACT IT KEEPS
 * ---------------------
 *   * `role="dialog"` with `aria-modal="false"` — it is a non-modal popover, so
 *     the page behind stays reachable and scrollable. A modal here would trap a
 *     reader who only wanted to change the theme.
 *   * `Escape` closes it and returns focus to the trigger.
 *   * A click outside closes it. Pointer-down, not click, so a drag that starts
 *     inside and ends outside does not leave it open.
 *   * The theme options are a `radiogroup` with roving focus, so arrow keys
 *     work and the group is one tab stop.
 *   * Nothing is carried by colour alone: the selected theme and language both
 *     show a check mark as well as a fill.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { useTheme, type ThemeChoice } from '@/hooks/useTheme'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { useLanguageChange } from '@/i18n/useLanguageChange.ts'
import type { StringKey } from '@/i18n/fa.ts'
import { layoutSpring, presenceSlideUp } from '@/lib/motion.ts'

/** The trigger's glyph: a slider/equaliser mark, which is the one icon that
 *  says "view preferences" without meaning "settings" (the gear) or "theme"
 *  (a sun). Drawn on the rail's own 24px / 1.75 stroke. */
function SlidersIcon() {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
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

function CheckIcon() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m5 13 4 4L19 7" />
    </svg>
  )
}

function GearIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06-.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z" />
    </svg>
  )
}

const THEME_OPTIONS: { value: ThemeChoice; labelKey: StringKey; icon: () => React.ReactElement }[] = [
  { value: 'light', labelKey: 'shell.themeLight', icon: SunIcon },
  { value: 'dark', labelKey: 'shell.themeDark', icon: MoonIcon },
  { value: 'system', labelKey: 'shell.themeSystem', icon: SystemIcon },
]

export function ViewControls({ compact = false }: { compact?: boolean }) {
  const { t, lang } = useLanguage()
  const changeLang = useLanguageChange()
  const { choice, setThemeChoice } = useTheme()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  const close = useCallback((refocus = false) => {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }, [])

  // Outside click + Escape. Both are attached only while open, so a closed
  // popover costs no listeners.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close(true)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, close])

  // The theme radiogroup: arrow keys move the selection, matching the
  // `SegmentedControl` contract so the two behave the same.
  const onThemeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = THEME_OPTIONS.findIndex((option) => option.value === choice)
    if (index < 0) return
    let next = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % THEME_OPTIONS.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + THEME_OPTIONS.length) % THEME_OPTIONS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = THEME_OPTIONS.length - 1
    else return
    event.preventDefault()
    const option = THEME_OPTIONS[next]
    if (!option) return
    setThemeChoice(option.value)
    const button = event.currentTarget.querySelector<HTMLButtonElement>(`[data-theme="${option.value}"]`)
    button?.focus()
  }

  return (
    <div className={`view-controls${compact ? ' compact' : ''}`} ref={root}>
      <button
        ref={trigger}
        type="button"
        className="view-controls-trigger"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={t('shell.viewPrefs')}
        title={t('shell.viewPrefs')}
        onClick={() => setOpen((prev) => !prev)}
      >
        <SlidersIcon />
        <span className="view-controls-trigger-label">{t('shell.viewPrefs')}</span>
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            id={panelId}
            role="dialog"
            aria-modal="false"
            aria-label={t('shell.viewPrefs')}
            className="view-controls-panel"
            variants={presenceSlideUp}
            initial="hidden"
            animate="visible"
            exit="exit"
          >
            {/* Theme */}
            <div className="view-controls-group">
              <span className="view-controls-legend" id={`${panelId}-theme`}>
                {t('shell.theme')}
              </span>
              <div
                className="view-controls-theme"
                role="radiogroup"
                aria-labelledby={`${panelId}-theme`}
                onKeyDown={onThemeKeyDown}
              >
                {THEME_OPTIONS.map(({ value, labelKey, icon: Icon }) => {
                  const selected = choice === value
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      tabIndex={selected ? 0 : -1}
                      data-theme={value}
                      className="view-controls-theme-option"
                      onClick={() => setThemeChoice(value)}
                    >
                      {selected ? (
                        <motion.span
                          layoutId={`theme-thumb-${panelId}`}
                          className="view-controls-thumb"
                          aria-hidden="true"
                          transition={layoutSpring}
                        />
                      ) : null}
                      <span className="view-controls-option-inner">
                        <Icon />
                        <span className="view-controls-option-label">{t(labelKey)}</span>
                        {/* The check is the non-colour cue. The fill alone would
                            leave a colour-blind reader distinguishing "selected"
                            from "hovered" by saturation, which is not a signal. */}
                        {selected ? (
                          <span className="view-controls-check" aria-hidden="true">
                            <CheckIcon />
                          </span>
                        ) : null}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Language */}
            <div className="view-controls-group">
              <span className="view-controls-legend" id={`${panelId}-lang`}>
                {t('shell.languageLabel')}
              </span>
              <div className="view-controls-lang" role="radiogroup" aria-labelledby={`${panelId}-lang`}>
                {(['fa', 'en'] as const).map((code) => {
                  const selected = lang === code
                  return (
                    <button
                      key={code}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className="view-controls-lang-option"
                      onClick={() => changeLang(code)}
                      /* Each language is named in its own script, so the
                         option is readable whichever language is active. */
                      lang={code}
                    >
                      <span className="view-controls-option-inner">
                        <span>{t(code === 'fa' ? 'shell.languageFa' : 'shell.languageEn')}</span>
                        {selected ? <CheckIcon /> : null}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Settings */}
            <Link to="/settings" className="view-controls-settings" onClick={() => close()}>
              <span className="view-controls-settings-icon" aria-hidden="true">
                <GearIcon />
              </span>
              <span className="view-controls-settings-text">
                <span className="view-controls-settings-title">{t('shell.settings')}</span>
                <span className="view-controls-settings-hint">{t('shell.settingsHint')}</span>
              </span>
            </Link>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

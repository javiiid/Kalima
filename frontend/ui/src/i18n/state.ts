import { LANGUAGE_KEY, type Language } from './lang.ts'

function stored(): Language {
  try {
    return localStorage.getItem(LANGUAGE_KEY) === 'en' ? 'en' : 'fa'
  } catch {
    return 'fa'
  }
}

export function storedLanguage(): Language {
  return stored()
}

/**
 * Phase 0-3: whether a change was made in this session.
 *
 * The shell syncs the active language to the server's stored preference once
 * after it loads. If the reader toggles before that answer arrives, their
 * click must win -- reverting a choice they just made is worse than serving
 * the stored one a moment longer.
 */
let touchedThisSession = false

export function markLanguageTouched(): void {
  touchedThisSession = true
}

export function languageTouchedThisSession(): boolean {
  return touchedThisSession
}

export function storeLanguage(lang: Language): void {
  markLanguageTouched()
  try {
    localStorage.setItem(LANGUAGE_KEY, lang)
  } catch {
    // Private-mode storage failure must not break the toggle in memory.
  }
}

/** Applies the language before first paint to avoid an RTL flash on load. */
export function applyStoredLanguage(): Language {
  const lang = stored()
  document.documentElement.lang = lang
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr'
  return lang
}

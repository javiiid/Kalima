import type { Language } from '../i18n/lang.ts'

/**
 * Phase 0-3 (D-18): one official language source.
 *
 * `preferences.general.language` is the official source once a session exists;
 * `localStorage['jbook-language']` is the fast first paint for everyone else.
 * These helpers hold the two decisions that relationship produces, apart from
 * React so `node --test` can pin them.
 */

/**
 * Which language a page starts on when the server's answer arrives.
 *
 * A signed-in account gets the stored preference -- even when it disagrees
 * with this browser's localStorage, because the account travels between
 * devices and the browser does not. `null` (not signed in, or the answer has
 * not arrived) keeps whatever this browser already picked.
 */
export function languageAtLoad(active: Language, server: Language | null | undefined): Language {
  return server ?? active
}

/** The patch a language change persists; pinned here so the shape is tested. */
export function languagePatch(language: Language): { general: { language: Language } } {
  return { general: { language } }
}

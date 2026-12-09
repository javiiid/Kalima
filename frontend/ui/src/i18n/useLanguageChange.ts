import { useCallback } from 'react'
import { api } from '@/lib/api'
import { languagePatch } from '@/lib/languageSync.ts'
import { useLanguage } from './useLanguage.ts'
import type { Language } from './lang.ts'
import { useToast } from '@/components/motion/Toast'

/**
 * The one way a signed-in surface changes the interface language.
 *
 * Phase 0-3 (D-18): `setLang` alone only wrote this browser, so a toggle in
 * the shell or the menu silently drifted from the account preference and came
 * back on the next device. This hook does both writes: the immediate local
 * switch (fast paint, no round trip in the click path) and the server
 * preference, whose failure is a toast rather than a silent drop. The landing
 * switch passes `persist: false` -- there is no session to persist to, and a
 * 401 toast on a public page would be noise.
 */
export function useLanguageChange(options: { persist?: boolean } = {}) {
  const { lang, setLang, t } = useLanguage()
  const toast = useToast()
  const persist = options.persist ?? true

  return useCallback(
    (next: Language) => {
      if (next === lang) return
      setLang(next)
      if (!persist) return
      api.updatePreferences(languagePatch(next)).catch(() => {
        toast.push(t('shell.languagePersistFailed'), 'error')
      })
    },
    [lang, setLang, persist, toast, t],
  )
}

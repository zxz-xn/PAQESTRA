/** i18next bootstrap. Both languages ship in the bundle; nothing is fetched. */

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import type { Language } from '@shared/types';

import en from './en.json';
import zhCN from './zh-CN.json';

export const resources = {
  en: { translation: en },
  'zh-CN': { translation: zhCN },
} as const;

export const SUPPORTED_LANGUAGES: readonly Language[] = ['en', 'zh-CN'];
export const FALLBACK_LANGUAGE: Language = 'zh-CN';

export function isSupportedLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'zh-CN';
}

/** Resolves the persisted preference into a language that the bundle ships. */
export function resolveLanguage(preferred: string | null | undefined): Language {
  return isSupportedLanguage(preferred) ? preferred : FALLBACK_LANGUAGE;
}

function applyDocumentLanguage(language: Language): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language;
  }
}

let initialized = false;

/** Initializes i18next exactly once and returns the shared instance. */
export function initI18n(language: Language = FALLBACK_LANGUAGE): typeof i18n {
  if (!initialized) {
    void i18n.use(initReactI18next).init({
      resources,
      lng: language,
      fallbackLng: FALLBACK_LANGUAGE,
      supportedLngs: SUPPORTED_LANGUAGES,
      initAsync: false,
      interpolation: { escapeValue: false },
      returnNull: false,
    });
    initialized = true;
  } else if (i18n.resolvedLanguage !== language) {
    void i18n.changeLanguage(language);
  }
  applyDocumentLanguage(language);
  return i18n;
}

export async function changeLanguage(language: Language): Promise<void> {
  if (!initialized) {
    initI18n(language);
    return;
  }
  await i18n.changeLanguage(language);
  applyDocumentLanguage(language);
}

export default i18n;

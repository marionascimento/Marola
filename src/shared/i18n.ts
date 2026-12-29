import { ptBR } from './locales/pt-BR'

// Interface translations. The source text is the key: t('New meeting') returns the English text
// as is, or its entry in the pt-BR catalog (src/shared/locales/pt-BR). To add a language, add a
// catalog with the same keys. tests/i18n.test.ts checks that every key has a translation.
//
// Call t() when the text is needed, never at module level: the locale is only known after the
// settings are read, and it can change while the app is open.

export const LOCALES = ['en', 'pt-BR'] as const
export type Locale = (typeof LOCALES)[number]
// 'system' follows the language of the Mac.
export type LanguageSetting = 'system' | Locale

export type Params = Record<string, string | number>

const CATALOGS: Record<Locale, Record<string, string>> = { en: {}, 'pt-BR': ptBR }

let current: Locale = 'en'

export function setLocale(locale: Locale): void {
  current = locale
}

export function getLocale(): Locale {
  return current
}

// Runs something in another language: what goes to the AI is always in English, like its instructions.
export function inLocale<T>(locale: Locale, run: () => T): T {
  const previous = getLocale()
  setLocale(locale)
  try {
    return run()
  } finally {
    setLocale(previous)
  }
}

export function isLanguageSetting(value: unknown): value is LanguageSetting {
  return value === 'system' || LOCALES.includes(value as Locale)
}

// Any variant of Portuguese gets pt-BR; every other language gets English.
export function resolveLocale(setting: LanguageSetting, systemLocale: string | null | undefined): Locale {
  if (setting !== 'system') return setting
  return /^pt\b/i.test(systemLocale ?? '') ? 'pt-BR' : 'en'
}

// t('Move to {folder}', { folder: 'Work' })
export function t(text: string, params?: Params): string {
  return fill(CATALOGS[current][text] ?? text, params)
}

// The same English text with two meanings: tc('task status', 'Open') uses the key 'task status::Open'.
export function tc(context: string, text: string, params?: Params): string {
  return fill(CATALOGS[current][`${context}::${text}`] ?? text, params)
}

// tn(3, '{count} meeting', '{count} meetings'): each form is a key of its own; {count} is filled in.
export function tn(count: number, one: string, other: string, params?: Params): string {
  return t(count === 1 ? one : other, { count, ...params })
}

function fill(text: string, params?: Params): string {
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match))
}

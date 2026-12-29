import { getLocale } from './i18n'

// "2:05 PM" in English and "14:05" in Portuguese, in the Mac's time zone. Used on screen and in the
// reason for the order of calendar events (calls.ts).
export function formatTime(ms: number): string {
  const locale = getLocale()
  const hour = locale === 'pt-BR' ? '2-digit' : 'numeric'
  return new Date(ms).toLocaleTimeString(locale, { hour, minute: '2-digit' })
}

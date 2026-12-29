import { getLocale, t } from '../../shared/i18n'
import type { AudioChannel } from '../../shared/types'

export { formatTime } from '../../shared/format-time'

export function speakerName(channel: AudioChannel): string {
  return channel === 'mic' ? t('You') : t('Participants')
}

export function formatClock(sec: number): string {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

// "Sunday, October 25" (with the year, when it is not the current one).
export function formatLongDate(ms: number, now = Date.now()): string {
  const date = new Date(ms)
  const text = date.toLocaleDateString(getLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: date.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric'
  })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function formatDuration(startMs: number, endMs: number | null): string {
  if (endMs === null) return t('in progress')
  const minutes = Math.max(1, Math.round((endMs - startMs) / 60_000))
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
}

function startOfDay(ms: number): number {
  const date = new Date(ms)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function dayLabel(ms: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(ms)) / 86_400_000)
  if (days === 0) return t('Today')
  if (days === 1) return t('Yesterday')
  return formatLongDate(ms, now)
}

// Meetings grouped by day, in the order they come (most recent first).
export function groupByDay<T extends { startedAt: number }>(
  items: T[],
  now = Date.now()
): { key: number; label: string; items: T[] }[] {
  const groups = new Map<number, T[]>()
  for (const item of items) {
    const key = startOfDay(item.startedAt)
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return [...groups].map(([key, list]) => ({ key, label: dayLabel(key, now), items: list }))
}

export function greeting(now = new Date()): string {
  const hour = now.getHours()
  if (hour >= 5 && hour < 12) return t('Good morning')
  if (hour >= 12 && hour < 18) return t('Good afternoon')
  return t('Good evening')
}

export function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  // ipcRenderer.invoke wraps the error of the main process; only the message is shown.
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

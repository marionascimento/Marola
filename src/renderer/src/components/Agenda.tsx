import { CalendarDays, Clock, Mic, Users, Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getLocale, t, tn } from '../../../shared/i18n'
import type { CalendarEvent, CalendarState } from '../../../shared/types'
import { errorMessage, formatTime } from '../format'
import { Button, cn } from '../ui'

// Upcoming meetings of today, from the Calendar app. "Record" starts right away with the title and the
// guests of the event; clicking the event only prepares the recording.
export function Agenda({
  onRecord,
  onPrepare,
  recordDisabled
}: {
  onRecord(event: CalendarEvent): void
  onPrepare(event: CalendarEvent): void
  recordDisabled: boolean
}): React.JSX.Element | null {
  const [state, setState] = useState<CalendarState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    window.marola.getCalendar().then(setState, (loadError: unknown) => setError(errorMessage(loadError)))
    const off = window.marola.onCalendarUpdated(setState)
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  async function connect(): Promise<void> {
    try {
      setState(await window.marola.connectCalendar())
    } catch (connectError) {
      setError(errorMessage(connectError))
    }
  }

  if (!state || state.status === 'unavailable') return null
  const endOfDay = new Date(now)
  endOfDay.setHours(24, 0, 0, 0)
  const today = state.events.filter((event) => event.end > now && event.start < endOfDay.getTime()).slice(0, 5)
  const date = new Date(now)

  return (
    <section id="agenda" className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <div className="flex shrink-0 items-center gap-2 text-[13px] font-semibold text-foreground">
          <CalendarDays className="size-4 text-muted-foreground" />
          {t('Upcoming meetings')}
        </div>
        <span className="min-w-0 truncate text-[12px] text-muted-foreground">
          {t('Mac calendar')}
          <span className="hidden sm:inline">{state.status === 'authorized' ? ` · ${t('synced')}` : ''}</span>
        </span>
      </div>
      <div className="flex flex-col sm:flex-row">
        <div className="flex items-center gap-3 border-b border-border px-5 py-4 sm:w-40 sm:shrink-0 sm:flex-col sm:items-start sm:border-b-0 sm:border-r sm:py-5">
          <span className="font-display text-4xl font-medium leading-none text-foreground sm:text-5xl">{date.getDate()}</span>
          <span>
            <span className="flex items-center gap-1.5 text-[13px] font-semibold capitalize text-foreground">
              {date.toLocaleDateString(getLocale(), { month: 'long' })} <span className="size-1.5 rounded-full bg-coral" />
            </span>
            <span className="block text-[12px] capitalize text-muted-foreground">
              {date.toLocaleDateString(getLocale(), { weekday: 'long' })}
            </span>
          </span>
        </div>

        <div className="min-w-0 flex-1">
          {state.status === 'notDetermined' && (
            <div className="flex flex-col items-start gap-3 px-5 py-5">
              <p className="text-[13.5px] leading-relaxed text-muted-foreground">
                {t('Connect the Mac calendar to see your upcoming meetings, record with one click and know when a call starts.')}
              </p>
              <Button id="calendar-connect" variant="outline" size="sm" onClick={() => void connect()}>
                <CalendarDays />
                {t('Connect the calendar')}
              </Button>
            </div>
          )}
          {(state.status === 'denied' || state.status === 'restricted' || state.status === 'writeOnly') && (
            <p className="px-5 py-5 text-[13.5px] leading-relaxed text-muted-foreground">
              {t('No access to the calendar. Allow it in System Settings > Privacy & Security > Calendars.')}
            </p>
          )}
          {state.status === 'authorized' && today.length === 0 && (
            <p className="px-5 py-5 text-[13.5px] text-muted-foreground">{t('Nothing else on the calendar today.')}</p>
          )}
          {error && <p className="px-5 pb-4 text-[13px] text-destructive">{error}</p>}
          {today.length > 0 && (
            <ul className="divide-y divide-border">
              {today.map((event) => (
                <AgendaItem
                  key={event.id}
                  event={event}
                  now={now}
                  onRecord={() => onRecord(event)}
                  onPrepare={() => onPrepare(event)}
                  recordDisabled={recordDisabled}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

function AgendaItem({
  event,
  now,
  onRecord,
  onPrepare,
  recordDisabled
}: {
  event: CalendarEvent
  now: number
  onRecord(): void
  onPrepare(): void
  recordDisabled: boolean
}): React.JSX.Element {
  const happening = event.start <= now
  const people = event.attendees.length
  const provider = callProvider(event.callLink)
  return (
    <li className="flex items-center gap-3 px-4 py-3.5 sm:gap-4 sm:px-5 sm:py-4">
      <span className={cn('w-1 self-stretch rounded-full', happening ? 'bg-coral' : 'bg-coral/35')} aria-hidden />
      <button
        onClick={onPrepare}
        title={t('Prepare the recording of this meeting')}
        className="min-w-0 flex-1 rounded-md text-left"
      >
        <span className="flex items-center gap-2">
          <span className="truncate text-[14.5px] font-semibold text-foreground">{event.title || t('Untitled')}</span>
          {happening && (
            <span className="shrink-0 rounded-full bg-coral-soft px-2 py-0.5 text-[11px] font-semibold text-coral">{t('Now')}</span>
          )}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-muted-foreground [&_svg]:size-3.5">
          <span className="flex items-center gap-1">
            <Clock /> {formatTime(event.start)} – {formatTime(event.end)}
          </span>
          {people > 0 && (
            <span className="flex items-center gap-1">
              <Users /> {tn(people, '{count} person', '{count} people')}
            </span>
          )}
          {provider && (
            <span className="flex items-center gap-1">
              <Video /> {provider}
            </span>
          )}
        </span>
      </button>
      <Button variant="outline" size="sm" onClick={onRecord} disabled={recordDisabled} aria-label={t('Record {title}', { title: event.title })}>
        <Mic />
        <span className="hidden sm:inline">{t('Record')}</span>
      </Button>
    </li>
  )
}

function callProvider(link: string | null): string | null {
  if (!link) return null
  if (link.includes('teams.')) return 'Teams'
  if (link.includes('zoom.us')) return 'Zoom'
  if (link.includes('meet.google')) return 'Meet'
  if (link.includes('webex')) return 'Webex'
  return t('Call')
}

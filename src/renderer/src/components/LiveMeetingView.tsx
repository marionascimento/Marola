import { CalendarDays, Check, Headphones, Info, Mic, MicOff, PhoneOff, Square, TriangleAlert, Users, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { rankCallEvents, type RankedEvent } from '../../../shared/calls'
import { isMac } from '../platform'
import { withoutEchoes } from '../../../shared/echo'
import { t, tn } from '../../../shared/i18n'
import type { AudioChannel, CalendarEvent } from '../../../shared/types'
import { formatClock, formatLongDate, formatTime, speakerName } from '../format'
import { PageBar } from '../shell'
import { Alert, Button, cn, inputClass, Menu, MenuItem, Spinner, Switch, WaveBars } from '../ui'
import { useLiveLevels, type LiveMeeting, type LiveStatus } from '../use-live-meeting'
import { ModelNotice } from './ModelNotice'
import { ChatPanel } from './ChatPanel'
import { AvatarStack, splitPeople } from './People'
import { FolderPicker } from './FolderPicker'
import { RichText } from './RichText'
import { TemplatePicker } from './TemplatePicker'
import { Transcript, TranscriptRow } from './Transcript'

function statusText(status: LiveStatus): string {
  switch (status) {
    case 'idle':
      return t('Stopped')
    case 'starting':
      return t('Starting...')
    case 'live':
      return t('Recording')
    case 'stopping':
      return t('Finishing...')
  }
}

// Notices that are not about the recording (a meeting that was not saved, a listing error) live in
// App, above any screen.
export function LiveMeetingView({
  live,
  onStop,
  callNotice = null
}: {
  live: LiveMeeting
  onStop(): void
  // The recording moved to this meeting because the call changed.
  callNotice?: string | null
}): React.JSX.Element {
  return live.status === 'idle' ? <Setup live={live} /> : <Session live={live} onStop={onStop} callNotice={callNotice} />
}

// Before starting: title, participants, template, call audio and notes (which can be started before
// recording).
function Setup({ live }: { live: LiveMeeting }): React.JSX.Element {
  return (
    <div className="flex min-h-full flex-col">
      <PageBar>
        <span className="truncate text-[14px] font-semibold text-foreground">{t('New meeting')}</span>
      </PageBar>
      <div className="grid w-full flex-1 gap-8 px-4 pb-10 pt-6 sm:px-6 md:px-12 md:pt-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:gap-12">
        <div className="min-w-0">
          <p className="eyebrow">{formatLongDate(Date.now())}</p>
          <input
            id="meeting-title"
            value={live.title}
            onChange={(event) => live.setTitle(event.target.value)}
            placeholder={t('Meeting title')}
            aria-label={t('Meeting title')}
            className="mt-2 w-full bg-transparent font-display text-[28px] font-semibold leading-tight tracking-tight text-foreground outline-none placeholder:text-subtle md:text-[34px]"
          />
          <p className="mt-1 text-[13px] text-muted-foreground">{t('Optional: without a title, the AI gives it one in the notes.')}</p>

          <ModelNotice className="mt-6" />
          <div className="mt-6 space-y-4 rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5">
            <label className="grid gap-1.5">
              <span className="eyebrow">{t('Participants')}</span>
              <span className="relative flex items-center">
                <Users className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
                <input
                  id="meeting-participants"
                  value={live.participants}
                  onChange={(event) => live.setParticipants(event.target.value)}
                  placeholder={t('Names separated by commas')}
                  className={cn(inputClass, 'h-10 pl-9')}
                />
              </span>
              <span className="text-[12px] text-muted-foreground">{t('They help the AI get the names right in the notes.')}</span>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <span className="eyebrow">{t('Note template')}</span>
                <TemplatePicker id="live-template" value={live.template} size="md" onChange={live.setTemplate} />
              </div>
              <div className="grid gap-1.5">
                <span className="eyebrow">{t('Folder')}</span>
                <FolderPicker id="live-folder" value={live.folderId} size="md" onChange={live.setFolderId} />
                <FolderReason live={live} />
              </div>
            </div>
            <div className="border-t border-border pt-4">
              <Switch
                id="system-audio"
                checked={live.includeSystem}
                onChange={live.setIncludeSystem}
                label={t('Call audio')}
                description={t('Also transcribes what the computer plays: the voices of the other participants.')}
              />
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button id="meeting-toggle" variant="record" size="lg" onClick={() => void live.start()}>
              <Mic />
              {t('Start meeting')}
            </Button>
            <p className="flex items-start gap-2 text-[12.5px] leading-snug text-muted-foreground">
              <Headphones className="mt-px size-4 shrink-0" />
              {t('Use headphones: without them, the voices of others leak into the microphone and show up twice.')}
            </p>
          </div>

          {live.error && (
            <div className="mt-6">
              <Alert tone="danger" icon={<TriangleAlert />}>
                {live.error}
              </Alert>
            </div>
          )}
        </div>

        <NotesCard live={live} className="lg:min-h-[420px]" />
      </div>
    </div>
  )
}

// During the meeting: timer, levels, notes and the live transcript side by side.
function Session({
  live,
  onStop,
  callNotice
}: {
  live: LiveMeeting
  onStop(): void
  callNotice: string | null
}): React.JSX.Element {
  const { status } = live
  // On stop, the echoes are also removed from the database (MeetingStore.removeEchoes). In a
  // continued meeting, the earlier transcript comes first. Recomputed only when a segment arrives:
  // the timer redraws the screen every second, and the partial text on every piece of speech.
  const segments = useMemo(
    () => [
      ...(live.previous?.segments ?? []),
      ...withoutEchoes(live.segments.map(({ channel, segment }) => ({ channel, ...segment })))
    ],
    [live.previous, live.segments]
  )
  const people = splitPeople(live.participants)
  const partials = (['mic', 'system'] as const).filter((channel) => live.partials[channel])
  const agenda = useAgendaNow(live)

  return (
    <div className="flex min-h-full flex-col">
      <PageBar
        actions={
          <Button
            id="meeting-toggle"
            size="sm"
            onClick={status === 'live' ? onStop : undefined}
            disabled={status !== 'live'}
          >
            {status === 'live' ? <Square /> : <Spinner />}
            {status === 'live' ? t('Stop') : statusText(status)}
          </Button>
        }
      >
        <span
          id="meeting-status"
          className="inline-flex min-w-0 items-center gap-2 text-[13.5px] font-semibold tabular-nums text-foreground"
          aria-live="polite"
        >
          <span className={cn('size-2 shrink-0 rounded-full bg-coral', status === 'live' && 'pulse-dot')} aria-hidden />
          {statusText(status)}
          {status === 'live' && ` · ${formatClock(live.elapsedSec)}`}
        </span>
      </PageBar>

      <div className="w-full flex-1 px-4 pb-8 pt-6 sm:px-6 md:px-12 md:pt-8">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          {/* Title and participants stay editable: a wrong calendar event is fixed here, and the
              notes use whatever is written when recording stops. */}
          <div className="min-w-64 flex-1">
            <input
              id="meeting-title"
              value={live.title}
              onChange={(event) => live.setTitle(event.target.value)}
              disabled={status === 'stopping'}
              placeholder={t('Untitled meeting')}
              aria-label={t('Meeting title')}
              title={t('Meeting title (without one, the AI gives it one in the notes)')}
              className="w-full min-w-0 rounded-md bg-transparent font-display text-[24px] font-semibold leading-tight tracking-tight text-foreground outline-none placeholder:text-subtle hover:bg-accent/60 focus:bg-card focus:ring-2 focus:ring-ring/25 md:text-[30px]"
            />
            <label className="mt-1.5 flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
              {people.length > 0 ? <AvatarStack people={people} /> : <Users className="size-4 shrink-0" />}
              <input
                id="meeting-participants"
                value={live.participants}
                onChange={(event) => live.setParticipants(event.target.value)}
                disabled={status === 'stopping'}
                placeholder={t('Participants, separated by commas')}
                aria-label={t('Participants')}
                className="h-7 w-full min-w-0 rounded-md bg-transparent px-1 outline-none placeholder:text-subtle hover:bg-accent/60 focus:bg-card focus:text-foreground focus:ring-2 focus:ring-ring/25"
              />
              {status === 'live' && agenda.length > 0 && (
                <Menu id="agenda-pick" label={t('Choose from the calendar')} trigger={<CalendarDays />} panelClassName="right-0 w-96">
                  {(close) => <EventItems live={live} events={agenda} onPick={close} />}
                </Menu>
              )}
            </label>
          </div>
          <div className="grid justify-items-end gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <FolderPicker id="live-folder" value={live.folderId} disabled={status !== 'live'} onChange={live.setFolderId} />
              <TemplatePicker id="live-template" value={live.template} disabled={status !== 'live'} onChange={live.setTemplate} />
            </div>
            <FolderReason live={live} />
          </div>
        </div>

        {status === 'live' && live.autoStopAt !== null && <CallEndBanner live={live} stopAt={live.autoStopAt} onStop={onStop} />}
        {status === 'live' && <EventSuggestion live={live} agenda={agenda} />}

        {status === 'live' && (
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-border bg-card px-4 py-2.5 shadow-soft">
            <Meter live={live} channel="mic" muted={live.micMuted} />
            {live.includeSystem && <Meter live={live} channel="system" />}
          </div>
        )}

        <div className="mt-4 space-y-3 empty:hidden">
          {live.error && (
            <Alert tone="danger" icon={<TriangleAlert />}>
              {live.error}
            </Alert>
          )}
          {live.warning && (
            <Alert tone="warning" icon={<TriangleAlert />}>
              {live.warning}
            </Alert>
          )}
          {callNotice && (
            <Alert id="call-switched" tone="info" icon={<Info />}>
              {callNotice}
            </Alert>
          )}
          {status === 'live' && live.systemSilent && !live.warning && (
            <Alert tone="info" icon={<Info />}>
              {!isMac
                ? t('No system sound for 20 s. If the call is already playing, check that it uses the default output device of Windows.')
                : t(
                'No system sound for 20 s. If the call is already playing, check that the app is allowed in System Settings > Privacy & Security > Screen & System Audio Recording, under "System Audio Recording Only".'
              )}
            </Alert>
          )}
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <NotesCard live={live} className="min-h-[260px] lg:min-h-[calc(100vh-18rem)]" />
          <LiveTranscript live={live} empty={segments.length === 0 && partials.length === 0}>
            <Transcript segments={segments} speakerNames={live.previous?.speakerNames} />
            <ol id="partials" className={cn('space-y-5', segments.length > 0 && partials.length > 0 && 'mt-5')}>
              {partials.map((channel) => {
                const partial = live.partials[channel]!
                return (
                  <TranscriptRow key={channel} channel={channel} startSec={partial.startSec} speaker={speakerName(channel)} live>
                    {partial.text}…
                  </TranscriptRow>
                )
              })}
            </ol>
          </LiveTranscript>
        </div>
      </div>

      {status === 'live' && live.meetingId !== null && (
        <ChatPanel
          key={live.meetingId}
          variant="dock"
          target={live.meetingId}
          title={t('Questions during the meeting')}
          placeholder={t('Ask about what was said so far')}
          suggestions={[t('Summarize what was said so far'), t('What could I ask now?')]}
        />
      )}
    </div>
  )
}

// The call ended (its app released the microphone): when the countdown ends, recording stops by
// itself and the notes are generated, as with "Stop".
function CallEndBanner({ live, stopAt, onStop }: { live: LiveMeeting; stopAt: number; onStop(): void }): React.JSX.Element {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((stopAt - now) / 1000))
  return (
    <div
      id="call-ended"
      role="status"
      className="animate-fade-up mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-coral/35 bg-card px-4 py-2.5 text-[13px] shadow-soft"
    >
      <PhoneOff className="size-4 shrink-0 text-coral" />
      <span className="min-w-48 flex-1 text-muted-foreground">
        <RichText
          text={t('The call ended. Recording stops in {time} and the notes are generated.')}
          values={{ time: <span className="font-semibold tabular-nums text-foreground">{seconds} s</span> }}
        />
      </span>
      <span className="ml-auto flex items-center gap-1">
        <Button id="keep-recording" variant="outline" size="sm" onClick={live.keepRecording}>
          {t('Keep recording')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onStop}>
          {t('Stop now')}
        </Button>
      </span>
    </div>
  )
}

// Calendar events happening now, from most to least likely (by the link, title and participants of
// the call and by the start of the recording), for the "On your calendar now" strip and the calendar
// button.
function useAgendaNow(live: LiveMeeting): RankedEvent[] {
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    window.marola.getCalendar().then((state) => setEvents(state.events), () => undefined)
    const off = window.marola.onCalendarUpdated((state) => setEvents(state.events))
    const timer = setInterval(() => setNow(Date.now()), 10_000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  // Measured from the start of the recording: a meeting that starts in the middle of it is not this
  // one. The screen redraws every second (timer) and matching the people in the call against the
  // guests is expensive (an event can have hundreds), so it is recomputed only when the calendar, the
  // 10 s clock or the call change.
  const startedAt = useRef<number | null>(null)
  if (startedAt.current === null && live.status === 'live') startedAt.current = Date.now() - live.elapsedSec * 1000
  const start = startedAt.current ?? now
  const { callInfo } = live
  return useMemo(() => rankCallEvents(events, { now, startedAt: start, call: callInfo }), [events, now, start, callInfo])
}

// The most likely event, when the meeting is not using it yet: offers its title and guests without
// changing anything by itself (the call may not be that event). With simultaneous meetings, "Another
// meeting" shows the rest; the X moves on to the next likely one.
function EventSuggestion({ live, agenda }: { live: LiveMeeting; agenda: RankedEvent[] }): React.JSX.Element | null {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set())
  const suggestion = agenda.find(({ event, likely }) => likely && !dismissed.has(event.id))
  if (!suggestion) return null
  const { event, reason } = suggestion
  if (live.event?.id === event.id || event.title.trim() === live.title.trim()) return null
  const others = agenda.filter((item) => item.event.id !== event.id)
  return (
    <div
      id="event-suggestion"
      className="animate-fade-up mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-card px-4 py-2.5 text-[13px] shadow-soft"
    >
      <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-48 flex-1 text-muted-foreground">
        <RichText
          text={t('On your calendar now: {title}')}
          values={{ title: <span className="font-semibold text-foreground">{event.title || t('Untitled')}</span> }}
        />
        {reason && <span className="text-subtle"> · {reason}</span>}
      </span>
      <span className="ml-auto flex items-center gap-1">
        <Button id="event-use" variant="outline" size="sm" onClick={() => live.applyEvent(event)}>
          {t('Use title and participants')}
        </Button>
        {others.length > 0 && (
          <Menu id="event-other" label={t('Another meeting')} trigger={t('Another meeting')} variant="ghost" size="sm" panelClassName="right-0 w-96">
            {(close) => <EventItems live={live} events={others} onPick={close} />}
          </Menu>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('Not this meeting')}
          title={t('Not this meeting')}
          onClick={() => setDismissed((ids) => new Set(ids).add(event.id))}
        >
          <X />
        </Button>
      </span>
    </div>
  )
}

// Events to choose from: title, time, guests and why they are in this order. Choosing one uses its
// title and participants (and the folder from its context).
function EventItems({ live, events, onPick }: { live: LiveMeeting; events: RankedEvent[]; onPick(): void }): React.JSX.Element {
  return (
    <>
      {events.map(({ event, reason }) => {
        const guests = event.attendees.filter((person) => !person.me).length
        const details = [
          `${formatTime(event.start)}–${formatTime(event.end)}`,
          guests > 0 && tn(guests, '{count} person', '{count} people'),
          reason
        ].filter(Boolean)
        return (
          <MenuItem
            key={event.id}
            icon={live.event?.id === event.id ? <Check /> : <CalendarDays className="text-muted-foreground" />}
            onSelect={() => {
              live.applyEvent(event)
              onPick()
            }}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{event.title || t('Untitled')}</span>
              <span className="block truncate text-[12px] text-muted-foreground">{details.join(' · ')}</span>
            </span>
          </MenuItem>
        )
      })}
    </>
  )
}

// Why the folder was chosen automatically; goes away when the person chooses another.
function FolderReason({ live }: { live: LiveMeeting }): React.JSX.Element | null {
  if (!live.folderReason) return null
  return (
    <span id="folder-reason" className="max-w-80 truncate text-[12px] text-muted-foreground" title={live.folderReason}>
      {t('Folder: {reason}', { reason: live.folderReason })}
    </span>
  )
}

function NotesCard({ live, className }: { live: LiveMeeting; className?: string }): React.JSX.Element {
  return (
    <label className={cn('flex flex-col rounded-2xl border border-border bg-card shadow-soft focus-within:border-ring', className)}>
      <span className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <span className="text-[13px] font-semibold text-foreground">{t('Your notes')}</span>
        <span className="text-[12px] text-muted-foreground">
          {live.status === 'idle' ? t('you can write before starting') : t('saved as you type')}
        </span>
      </span>
      <textarea
        id="my-notes-input"
        value={live.myNotes}
        disabled={live.status === 'stopping'}
        onChange={(event) => live.setMyNotes(event.target.value)}
        placeholder={t(
          'Write what matters to you, your own way. At the end, the AI completes each point with what was said.'
        )}
        className="min-h-[200px] w-full flex-1 resize-none rounded-b-2xl bg-transparent px-5 py-4 text-[15px] leading-relaxed text-foreground outline-none placeholder:text-subtle"
      />
    </label>
  )
}

// Live transcript in a box that follows the end, unless the person scrolled up to read.
function LiveTranscript({ live, empty, children }: { live: LiveMeeting; empty: boolean; children: React.ReactNode }): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  useEffect(() => {
    if (box.current && pinned.current) box.current.scrollTop = box.current.scrollHeight
  })

  return (
    <section className="flex min-h-[260px] flex-col rounded-2xl border border-border bg-card shadow-soft lg:max-h-[calc(100vh-18rem)]">
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <span className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
          {t('Live transcript')}
          {live.status === 'live' && <span className="pulse-dot size-1.5 rounded-full bg-coral" aria-hidden />}
        </span>
        <span className="text-[12px] text-muted-foreground">{t('on this computer, no audio is sent')}</span>
      </header>
      <div
        ref={box}
        onScroll={(event) => {
          const target = event.currentTarget
          pinned.current = target.scrollHeight - target.scrollTop - target.clientHeight < 48
        }}
        className="max-h-[60vh] min-h-0 flex-1 overflow-y-auto px-5 py-4 lg:max-h-none"
      >
        {empty && (
          <p className="py-6 text-center text-[13.5px] text-muted-foreground">
            {live.status === 'live'
              ? t('Start talking: the text shows up here in less than a second.')
              : t('The transcript shows up here.')}
          </p>
        )}
        {children}
      </div>
    </section>
  )
}

// `muted`: the person is muted in the call, and the microphone is left out in place of the bars. Only
// this component subscribes to the levels, so the recording screen does not redraw on every tick.
function Meter({
  live,
  channel,
  muted = false
}: {
  live: LiveMeeting
  channel: AudioChannel
  muted?: boolean
}): React.JSX.Element {
  const level = useLiveLevels(live)[channel]
  return (
    <span className="flex items-center gap-2.5 text-[12.5px] font-medium text-muted-foreground">
      {speakerName(channel)}
      {muted ? (
        <span
          id="mic-muted"
          className="flex items-center gap-1 text-warning"
          title={t('You are muted in the call: what you say stays out of the meeting until you unmute. The call audio is still recorded.')}
        >
          <MicOff className="size-3.5" aria-hidden />
          {t('muted in the call')}
        </span>
      ) : (
        <WaveBars level={level} className="h-4" />
      )}
    </span>
  )
}

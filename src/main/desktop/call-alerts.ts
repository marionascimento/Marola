import { eventParticipants, startingEvents } from '../../shared/calls'
import type { CalendarEvent, CalendarState, CallAlert, MicApp, RecordRequest } from '../../shared/types'
import { readCalendar, requestCalendarAccess } from './calendar'
import { CallWatcher } from './call-watch'

// A microphone opened for less time than this does not become an alert (quick dictation, sound test).
const CONFIRM_MS = 3_000
const CALENDAR_REFRESH_MS = 5 * 60_000
const EVENT_CHECK_MS = 20_000

export interface CallAlertsDeps {
  isRecording(): boolean
  enabled(): boolean
  // Shows the alert (the floating window, src/main/call-popup.ts); its "Record" goes straight to the
  // recording, without passing through here.
  onAlert(alert: CallAlert): void
  onCalendar(state: CalendarState): void
  // Every change in who is using the microphone (to notice the end of the call).
  onMicApps(apps: MicApp[]): void
}

export function recordRequest(alert: CallAlert): RecordRequest {
  return {
    title: alert.event?.title ?? '',
    participants: alert.event ? eventParticipants(alert.event) : '',
    event: alert.event
  }
}

// Alerts when a call seems to have started: an app opened the microphone (Teams, Zoom, browser) or a calendar
// event with a call link or other guests began. One alert per app while it holds the microphone, and one per
// event.
export class CallAlerts {
  private calendar: CalendarState = { status: 'unavailable', events: [] }
  private watcher: CallWatcher | null = null
  private readonly timers: ReturnType<typeof setInterval>[] = []
  private readonly alertedApps = new Set<string>()
  private readonly pending = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly notifiedEvents = new Set<string>()
  private apps: MicApp[] = []
  private refreshing: Promise<CalendarState> | null = null
  private refreshedAt = 0

  constructor(private readonly deps: CallAlertsDeps) {}

  start(): void {
    this.watcher = CallWatcher.start(
      (apps) => this.onMicApps(apps),
      (message) => console.warn(`[marola] call alert: ${message}`)
    )
    void this.refreshCalendar()
    this.timers.push(setInterval(() => void this.refreshCalendar(), CALENDAR_REFRESH_MS))
    this.timers.push(setInterval(() => this.checkStartingEvents(), EVENT_CHECK_MS))
  }

  stop(): void {
    this.watcher?.stop()
    this.watcher = null
    for (const timer of this.timers) clearInterval(timer)
    for (const timer of this.pending.values()) clearTimeout(timer)
  }

  // Call apps with the microphone open now.
  micApps(): MicApp[] {
    return this.apps
  }

  getCalendar(): CalendarState {
    return this.calendar
  }

  // Reads the calendar again (two marola-calendar processes). A reading in progress is reused, and with
  // `maxAgeMs` a recent one too, so the window gaining focus several times does not start several.
  refreshCalendar(maxAgeMs = 0): Promise<CalendarState> {
    if (maxAgeMs > 0 && Date.now() - this.refreshedAt < maxAgeMs) return Promise.resolve(this.calendar)
    this.refreshing ??= this.load().finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }

  private async load(): Promise<CalendarState> {
    try {
      this.calendar = await readCalendar()
    } catch (error) {
      console.warn('[marola] calendar:', error instanceof Error ? error.message : error)
    }
    this.refreshedAt = Date.now()
    this.deps.onCalendar(this.calendar)
    return this.calendar
  }

  async connectCalendar(): Promise<CalendarState> {
    this.calendar = await requestCalendarAccess()
    this.refreshedAt = Date.now()
    this.deps.onCalendar(this.calendar)
    return this.calendar
  }

  private onMicApps(apps: MicApp[]): void {
    this.apps = apps
    this.deps.onMicApps(apps)
    const using = new Set(apps.map((app) => app.bundleId))
    // Whoever released the microphone can trigger a new alert at the next call.
    for (const id of this.alertedApps) if (!using.has(id)) this.alertedApps.delete(id)
    for (const [id, timer] of this.pending) {
      if (!using.has(id)) {
        clearTimeout(timer)
        this.pending.delete(id)
      }
    }
    for (const app of apps) {
      if (this.alertedApps.has(app.bundleId) || this.pending.has(app.bundleId)) continue
      const timer = setTimeout(() => {
        this.pending.delete(app.bundleId)
        this.alertedApps.add(app.bundleId)
        // No event: an app opening the microphone does not tell which meeting it is. The recording screen
        // suggests the calendar event, and the user chooses.
        this.alert(app, null)
      }, CONFIRM_MS)
      this.pending.set(app.bundleId, timer)
    }
  }

  private checkStartingEvents(): void {
    for (const event of startingEvents(this.calendar.events, Date.now(), this.notifiedEvents)) {
      this.alert(null, event)
    }
  }

  private alert(app: MicApp | null, event: CalendarEvent | null): void {
    if (event) this.notifiedEvents.add(event.id)
    const what = event ? `event "${event.title}"` : (app?.name ?? 'app')
    const skip = this.deps.isRecording() ? 'recording' : !this.deps.enabled() ? 'alerts turned off' : null
    console.log(`[marola] call alert (${what}): ${skip ? `not shown, ${skip}` : 'showing'}`)
    if (skip) return
    this.deps.onAlert({ app: app?.name ?? null, appId: app?.bundleId, event })
  }
}

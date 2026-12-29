import { execFile } from 'node:child_process'
import { attendedEvents } from '../../shared/calls'
import type { CalendarEvent, CalendarState, CalendarStatus } from '../../shared/types'
import { platform } from '../platform'

const TIMEOUT_MS = 15_000
// The access request waits for the user to answer macOS.
const REQUEST_TIMEOUT_MS = 5 * 60_000
const STATUSES: CalendarStatus[] = ['authorized', 'notDetermined', 'denied', 'restricted', 'writeOnly']

function run(helper: string, args: string[], timeout = TIMEOUT_MS): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(helper, args, { timeout }, (error, stdout, stderr) => {
      if (error) {
        const reason = stderr.trim().split('\n').filter((line) => line.startsWith('marola-calendar')).pop()
        reject(new Error(reason ?? error.message))
      } else {
        resolve(stdout)
      }
    })
  })
}

async function status(helper: string, args: string[], timeout?: number): Promise<CalendarStatus> {
  const { status: value } = JSON.parse(await run(helper, args, timeout)) as { status?: string }
  return STATUSES.find((s) => s === value) ?? 'denied'
}

// Calendar app: access status and events from now until the end of tomorrow. Without access the list comes
// empty; the request only happens in requestCalendarAccess.
export async function readCalendar(now = Date.now()): Promise<CalendarState> {
  const helper = platform.helper('marola-calendar')
  if (!helper) return { status: 'unavailable', events: [] }
  const current = await status(helper, ['status'])
  if (current !== 'authorized') return { status: current, events: [] }
  const end = new Date(now)
  end.setDate(end.getDate() + 2)
  end.setHours(0, 0, 0, 0)
  // From 3 h ago, to find the meeting in progress.
  const { events } = JSON.parse(await run(helper, ['events', String(now - 3 * 3_600_000), String(end.getTime())])) as {
    events: CalendarEvent[]
  }
  return { status: current, events: attendedEvents(events) }
}

export async function requestCalendarAccess(): Promise<CalendarState> {
  const helper = platform.helper('marola-calendar')
  if (helper) await status(helper, ['request'], REQUEST_TIMEOUT_MS)
  return readCalendar()
}

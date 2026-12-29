import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { eventParticipants, type CallInfo } from '../../shared/calls'
import { eventOrigin, type FolderChoice, type FolderContext } from '../../shared/folder-match'
import { t } from '../../shared/i18n'
import { DEFAULT_TEMPLATE } from '../../shared/templates'
import type {
  AudioChannel,
  CalendarEvent,
  MeetDetails,
  MeetingDetail,
  PartialSegment,
  RecordRequest,
  SegmentEvent,
  StoredSegment
} from '../../shared/types'
import { startMicrophoneCapture, type Capture } from './audio/capture'
import { splitPeople } from './components/People'
import { errorMessage } from './format'

export type LiveStatus = 'idle' | 'starting' | 'live' | 'stopping'

const NO_PARTIALS: Record<AudioChannel, PartialSegment | null> = { mic: null, system: null }

// Volume (RMS) of each channel; null when not recording or without the channel.
export type LiveLevels = Record<AudioChannel, number | null>

const NO_LEVELS: LiveLevels = { mic: null, system: null }

// The levels change every 200 ms. Outside the React state, only the meters that subscribe (useLiveLevels)
// render again, and not the whole App, where useLiveMeeting lives.
export interface LevelStore {
  subscribe(listener: () => void): () => void
  get(): LiveLevels
}

function createLevelStore(): LevelStore & { set(levels: LiveLevels): void } {
  let current = NO_LEVELS
  const listeners = new Set<() => void>()
  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    get: () => current,
    set(levels) {
      current = levels
      for (const listener of listeners) listener()
    }
  }
}

// The current levels, for the meters; the component renders on every tick only while recording.
export function useLiveLevels(live: Pick<LiveMeeting, 'levels'>): LiveLevels {
  return useSyncExternalStore(live.levels.subscribe, live.levels.get)
}

// Blocks below this volume count as silence for the silent system audio warning.
const SILENCE_RMS = 0.003
const SYSTEM_SILENCE_WARNING_MS = 20_000
// Notes are saved after typing pauses for this long.
const MY_NOTES_SAVE_MS = 800
// If the microphone does not open in this time, the meeting fails with a message instead of staying in
// "Starting...".
const MIC_TIMEOUT_MS = 15_000
// With no microphone block for this long, the microphone has stopped (a headset that turns off does not
// always end the track) and is opened again. With no microphone at all, it retries every MIC_RETRY_MS.
const MIC_STALL_MS = 3000
const MIC_RETRY_MS = 2000

export interface LiveMeeting {
  status: LiveStatus
  // Meeting stored in the database, while it is in progress.
  meetingId: number | null
  includeSystem: boolean
  setIncludeSystem(value: boolean): void
  title: string
  setTitle(value: string): void
  participants: string
  setParticipants(value: string): void
  template: string
  setTemplate(value: string): void
  // Folder of the meeting; it can be chosen before and changed during the recording. Without a choice by
  // the user it comes from the context (the calendar event or who is in the call), with the reason in
  // `folderReason`.
  folderId: number | null
  setFolderId(value: number | null): void
  folderReason: string | null
  // The calendar event attached to the meeting (recorded from it or chosen while recording).
  event: CalendarEvent | null
  // Uses the title and the guests of the event, and the folder its context suggests.
  applyEvent(event: CalendarEvent): void
  // What the call tiles show (address, title and participants), used to find the event.
  callInfo: CallInfo | null
  // Notes the user takes during the meeting; they can start before recording.
  myNotes: string
  setMyNotes(value: string): void
  segments: SegmentEvent[]
  // In a continued meeting, the earlier transcript with the names given to the voices.
  previous: { segments: StoredSegment[]; speakerNames: Record<string, string> } | null
  // Provisional text of whoever is speaking now, by channel.
  partials: Record<AudioChannel, PartialSegment | null>
  error: string | null
  warning: string | null
  systemSilent: boolean
  // Muted in the call: the microphone stays out of the meeting until the user unmutes.
  micMuted: boolean
  // Read through useLiveLevels, in the components that show the bars.
  levels: LevelStore
  elapsedSec: number
  // The call ended: the recording stops by itself at this time (Date.now()), unless the user keeps it
  // going.
  autoStopAt: number | null
  keepRecording(): void
  // With `prefill` (calendar or call alert), title and participants come from it.
  start(prefill?: RecordRequest): Promise<void>
  // "Continue" a finished meeting: records into it again, with its title, notes and folder.
  resume(id: number): Promise<void>
  // Fills in title and participants without starting to record.
  prepare(request: RecordRequest): void
  // The saved meeting, or null if nothing was transcribed; `changed` tells whether there is something new
  // to summarize.
  stop(): Promise<{ id: number; changed: boolean } | null>
  // Clears the view for a new meeting (stop already does it when the meeting was saved).
  reset(): void
}

// State of the meeting in progress. It lives at the top of the interface so the recording goes on while the
// user looks at other meetings.
export function useLiveMeeting(): LiveMeeting {
  const [status, setStatus] = useState<LiveStatus>('idle')
  const [includeSystem, setIncludeSystem] = useState(true)
  const [title, setTitleState] = useState('')
  const [participants, setParticipantsState] = useState('')
  const [template, setTemplateState] = useState(DEFAULT_TEMPLATE)
  const [folderId, setFolderIdState] = useState<number | null>(null)
  const [folderReason, setFolderReason] = useState<string | null>(null)
  // Who chose the current folder: the person (it never changes by itself) or the context.
  const folderSource = useRef<'person' | 'context' | null>(null)
  const [event, setEvent] = useState<CalendarEvent | null>(null)
  const [callInfo, setCallInfo] = useState<CallInfo | null>(null)
  const callNames = useRef('')
  const [myNotes, setMyNotesState] = useState('')
  const [segments, setSegments] = useState<SegmentEvent[]>([])
  const [previous, setPrevious] = useState<LiveMeeting['previous']>(null)
  const [partials, setPartials] = useState<Record<AudioChannel, PartialSegment | null>>(NO_PARTIALS)
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  const [systemSilent, setSystemSilent] = useState(false)
  const [micMuted, setMicMuted] = useState(false)
  const [levels] = useState(createLevelStore)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [autoStopAt, setAutoStopAt] = useState<number | null>(null)
  const mic = useRef<Capture | null>(null)
  const lastMicBlock = useRef(0)
  const reopening = useRef(false)
  const micRetry = useRef<ReturnType<typeof setTimeout> | null>(null)
  const systemLevel = useRef<number | null>(null)
  const lastSystemSound = useRef(0)
  const startedAt = useRef(0)
  const meetingId = useRef<number | null>(null)
  const [liveId, setLiveId] = useState<number | null>(null)
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingNotes = useRef<string | null>(null)
  const detailsTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingDetails = useRef<{ title?: string; participants?: string } | null>(null)
  // Title and participants as they are now, and what the Meet tiles last filled in.
  const titleRef = useRef('')
  const participantsRef = useRef('')
  const meetFill = useRef<{ title: string | null; participants: string | null }>({ title: null, participants: null })

  useEffect(() => {
    titleRef.current = title
    participantsRef.current = participants
  }, [title, participants])

  useEffect(() => {
    const unsubscribe = [
      window.marola.onSegment((event) => setSegments((all) => [...all, event])),
      window.marola.onPartial(({ channel, partial }) => setPartials((all) => ({ ...all, [channel]: partial }))),
      window.marola.onMeetingError((text) => setError(t('Transcription failed: {error}', { error: text }))),
      window.marola.onSystemLevel((level) => {
        systemLevel.current = level
        if (level > SILENCE_RMS) lastSystemSound.current = Date.now()
      }),
      window.marola.onSystemAudioError((text) => setWarning(t('{error} Transcribing only the microphone.', { error: text }))),
      window.marola.onCallEnded((stopAt) => setAutoStopAt(stopAt)),
      window.marola.onMeetDetails((details) => fillFromMeet(details)),
      window.marola.onMicMuted(setMicMuted)
    ]
    return () => unsubscribe.forEach((off) => off())
  }, [])

  // Updates the meters and the clock, and notices a disconnected or stalled microphone (opens it again) and
  // silent system audio (with the permission denied, macOS delivers silence without an error). The clock
  // and the silence warning only change the state (and render the App) when the value changes.
  useEffect(() => {
    if (status !== 'live') return
    const timer = setInterval(() => {
      levels.set({ mic: mic.current?.level() ?? null, system: systemLevel.current })
      setElapsedSec(Math.floor((Date.now() - startedAt.current) / 1000))
      setSystemSilent(includeSystem && Date.now() - lastSystemSound.current > SYSTEM_SILENCE_WARNING_MS)
      const capture = mic.current
      if (capture?.ended()) void reopenMic('the microphone was disconnected')
      else if (capture && Date.now() - lastMicBlock.current > MIC_STALL_MS) void reopenMic('the microphone stopped sending audio')
    }, 200)
    return () => clearInterval(timer)
  }, [status, includeSystem])

  // Another microphone became the Mac default (a headset connected, or one turned off without ending the
  // track): the recording follows the default.
  useEffect(() => {
    if (status !== 'live') return
    const onChange = (): void => {
      void navigator.mediaDevices.enumerateDevices().then((devices) => {
        const current = mic.current?.groupId()
        const preferred = devices.find((device) => device.kind === 'audioinput' && device.deviceId === 'default')
        if (current && preferred?.groupId && preferred.groupId !== current) void reopenMic('the default microphone of the Mac changed')
      })
    }
    navigator.mediaDevices.addEventListener('devicechange', onChange)
    return () => navigator.mediaDevices.removeEventListener('devicechange', onChange)
  }, [status])

  // During the meeting, notes are saved while the user types: if the app crashes, they are kept with the
  // transcript.
  function setMyNotes(value: string): void {
    setMyNotesState(value)
    if (meetingId.current === null) return
    pendingNotes.current = value
    if (notesTimer.current) clearTimeout(notesTimer.current)
    notesTimer.current = setTimeout(() => void flushMyNotes(), MY_NOTES_SAVE_MS)
  }

  async function flushMyNotes(): Promise<void> {
    if (notesTimer.current) clearTimeout(notesTimer.current)
    notesTimer.current = null
    const value = pendingNotes.current
    pendingNotes.current = null
    if (value === null || meetingId.current === null) return
    try {
      await window.marola.updateMeeting(meetingId.current, { myNotes: value })
    } catch (saveError) {
      setWarning(t('Could not save your notes: {error}', { error: errorMessage(saveError) }))
    }
  }

  // Title and participants can also change during the meeting (a wrong calendar event, one more name); they
  // are saved when typing pauses.
  function setTitle(value: string): void {
    setTitleState(value)
    saveDetails({ title: value })
  }

  function setParticipants(value: string): void {
    setParticipantsState(value)
    saveDetails({ participants: value })
  }

  function saveDetails(changes: { title?: string; participants?: string }): void {
    if (meetingId.current === null) return
    pendingDetails.current = { ...pendingDetails.current, ...changes }
    if (detailsTimer.current) clearTimeout(detailsTimer.current)
    detailsTimer.current = setTimeout(() => void flushDetails(), MY_NOTES_SAVE_MS)
  }

  async function flushDetails(): Promise<void> {
    if (detailsTimer.current) clearTimeout(detailsTimer.current)
    detailsTimer.current = null
    const changes = pendingDetails.current
    pendingDetails.current = null
    if (!changes || meetingId.current === null) return
    try {
      await window.marola.updateMeeting(meetingId.current, {
        ...(changes.title !== undefined && { title: changes.title }),
        ...(changes.participants !== undefined && { participants: changes.participants.trim() || null })
      })
    } catch (saveError) {
      setWarning(t('Could not save the title or the participants: {error}', { error: errorMessage(saveError) }))
    }
  }

  // The Meet tiles fill in an empty title and participants and keep updating what they filled in themselves
  // (late arrivals are added to the list); what the user typed stays.
  function fillFromMeet(details: MeetDetails): void {
    if (meetingId.current === null) return
    const names = splitPeople(details.participants)
    // Without an event or a folder, the people joining the call can suggest the folder (from earlier
    // meetings).
    if (folderSource.current === null && names.join() !== callNames.current) {
      void chooseFolder({ account: null, domains: [], title: details.title ?? '', participants: names }, false)
    }
    callNames.current = names.join()
    setCallInfo({ url: details.url, title: details.title ?? details.pageTitle, participants: names })
    const fill = meetFill.current
    const current = participantsRef.current
    if (details.participants && (!current.trim() || current === fill.participants)) {
      const names = [...new Set([...splitPeople(fill.participants), ...splitPeople(details.participants)])].join(', ')
      fill.participants = names
      if (names !== current) setParticipants(names)
    }
    if (details.title && (!titleRef.current.trim() || titleRef.current === fill.title) && details.title !== titleRef.current) {
      fill.title = details.title
      setTitle(details.title)
    }
  }

  function keepRecording(): void {
    setAutoStopAt(null)
    window.marola.keepRecording().catch(() => undefined)
  }

  function setTemplate(value: string): void {
    setTemplateState(value)
    if (meetingId.current !== null) {
      window.marola.updateMeeting(meetingId.current, { template: value }).catch((saveError: unknown) => {
        setWarning(t('Could not change the template: {error}', { error: errorMessage(saveError) }))
      })
    }
  }

  function setFolderId(value: number | null): void {
    folderSource.current = 'person'
    setFolderReason(null)
    saveFolder(value)
  }

  function saveFolder(value: number | null): void {
    setFolderIdState(value)
    if (meetingId.current !== null) {
      window.marola.updateMeeting(meetingId.current, { folderId: value }).catch((saveError: unknown) => {
        setWarning(t('Could not change the folder: {error}', { error: errorMessage(saveError) }))
      })
    }
  }

  // Folder from the context, if the user has not chosen one. With `replace`, a new event replaces the one
  // the context had chosen (and clears it if the new event suggests none).
  async function chooseFolder(context: FolderContext, replace: boolean): Promise<void> {
    if (folderSource.current === 'person' || (!replace && folderSource.current === 'context')) return
    let choice: FolderChoice | null = null
    try {
      choice = await window.marola.folderFor(context)
    } catch {
      return
    }
    // The user may have chosen while the answer was on its way (TypeScript does not know the ref changes).
    if ((folderSource.current as string | null) === 'person') return
    if (choice) {
      folderSource.current = 'context'
      setFolderReason(choice.reason)
      saveFolder(choice.folderId)
    } else if (replace && folderSource.current === 'context') {
      folderSource.current = null
      setFolderReason(null)
      saveFolder(null)
    }
  }

  function eventFolder(chosen: CalendarEvent): void {
    void chooseFolder({ ...eventOrigin(chosen), title: chosen.title, participants: [] }, true)
  }

  function applyEvent(chosen: CalendarEvent): void {
    setTitle(chosen.title)
    setParticipants(eventParticipants(chosen))
    setEvent(chosen)
    if (meetingId.current !== null) {
      window.marola.updateMeeting(meetingId.current, { origin: eventOrigin(chosen) }).catch(() => undefined)
    }
    eventFolder(chosen)
  }

  function prepare(request: RecordRequest): void {
    if (request.title) setTitleState(request.title)
    if (request.participants) setParticipantsState(request.participants)
    if (request.event) {
      setEvent(request.event)
      eventFolder(request.event)
    }
  }

  async function start(prefill?: RecordRequest): Promise<void> {
    // A call alert without a calendar event does not erase what the user has already typed.
    const meetingTitle = prefill?.title || title
    const meetingParticipants = prefill?.participants || participants
    const meetingEvent = prefill?.event ?? event
    if (prefill) {
      setTitleState(prefill.title || title)
      setParticipantsState(prefill.participants || participants)
      setEvent(meetingEvent)
    }
    const started = await begin(async () => {
      const id = await window.marola.startMeeting({
        systemAudio: includeSystem,
        participants: meetingParticipants,
        template,
        title: meetingTitle,
        folderId,
        origin: meetingEvent ? eventOrigin(meetingEvent) : null
      })
      return { id, fromSec: 0 }
    })
    if (!started) return
    // Notes taken before starting go into the meeting.
    if (myNotes.trim()) {
      window.marola.updateMeeting(started, { myNotes }).catch((saveError: unknown) => {
        setWarning(t('Could not save your notes: {error}', { error: errorMessage(saveError) }))
      })
    }
    // The folder from the event is resolved after the recording starts, so it does not delay the start.
    if (prefill?.event) eventFolder(prefill.event)
  }

  async function resume(id: number): Promise<void> {
    setStatus('starting')
    setError(null)
    let detail: MeetingDetail
    try {
      detail = await window.marola.getMeeting(id)
    } catch (loadError) {
      setError(errorMessage(loadError))
      setStatus('idle')
      return
    }
    setTitleState(detail.notes?.title ?? detail.title ?? '')
    setParticipantsState(detail.participants ?? '')
    setTemplateState(detail.template)
    setFolderIdState(detail.folderId)
    // The folder of the meeting stays: people joining the call do not change it.
    folderSource.current = detail.folderId === null ? null : 'person'
    setFolderReason(null)
    setEvent(null)
    setMyNotesState(detail.myNotes)
    setPrevious({ segments: detail.segments, speakerNames: detail.speakerNames })
    const started = await begin(async () => ({
      id,
      fromSec: await window.marola.continueMeeting(id, { systemAudio: includeSystem, participants: detail.participants ?? '' })
    }))
    if (!started) reset()
  }

  // Opens the microphone and starts recording through `open` (a new or continued meeting). Returns the
  // meeting id, or null if it did not start (the error stays on screen).
  async function begin(open: () => Promise<{ id: number; fromSec: number }>): Promise<number | null> {
    setCallInfo(null)
    callNames.current = ''
    setStatus('starting')
    setAutoStopAt(null)
    meetFill.current = { title: null, participants: null }
    setSegments([])
    setPartials(NO_PARTIALS)
    setError(null)
    setWarning(null)
    setSystemSilent(false)
    systemLevel.current = null
    try {
      // The microphone opens before the meeting, which turns on the system audio: creating the audio
      // context of the page while macOS sets up the system capture blocks everything for 20 s. Microphone
      // blocks wait here until the meeting exists.
      let waiting: Float32Array[] | null = []
      mic.current = await openMicrophone((samples) => {
        lastMicBlock.current = Date.now()
        if (waiting) waiting.push(samples)
        else window.marola.sendMicAudio(samples)
      })
      const { id, fromSec } = await open()
      for (const samples of waiting) window.marola.sendMicAudio(samples)
      waiting = null
      meetingId.current = id
      setLiveId(id)
      // The clock counts from the start of the meeting: in a continued one, it goes on from where the
      // transcript stopped.
      startedAt.current = Date.now() - fromSec * 1000
      lastSystemSound.current = Date.now()
      lastMicBlock.current = Date.now()
      setElapsedSec(Math.floor(fromSec))
      setStatus('live')
      return id
    } catch (startError) {
      stopMic()
      meetingId.current = null
      setLiveId(null)
      await window.marola.stopMeeting().catch(() => undefined)
      setError(errorMessage(startError))
      setStatus('idle')
      return null
    }
  }

  function openMicrophone(onBlock: (samples: Float32Array) => void): Promise<Capture> {
    const capture = startMicrophoneCapture(onBlock)
    let timedOut = false
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => {
        timedOut = true
        reject(new Error(t('The microphone did not respond. Check the microphone chosen in the sound settings of the system and try again.')))
      }, MIC_TIMEOUT_MS)
    )
    // If it opens after the timeout, close it: the meeting has already been reported as failed.
    capture.then((opened) => timedOut && opened.stop(), () => undefined)
    return Promise.race([capture, timeout])
  }

  // The headset turned off or the default microphone of the Mac changed: opens the default microphone again
  // without stopping the meeting. Otherwise a headset out of battery would leave the rest of the meeting
  // without a microphone.
  async function reopenMic(reason: string): Promise<void> {
    if (reopening.current || meetingId.current === null) return
    reopening.current = true
    micRetry.current = null
    stopMic()
    try {
      let waiting: Float32Array[] | null = []
      const capture = await openMicrophone((samples) => {
        lastMicBlock.current = Date.now()
        if (waiting) waiting.push(samples)
        else window.marola.sendMicAudio(samples)
      })
      // The meeting may have stopped while the microphone was opening.
      if (meetingId.current === null) {
        capture.stop()
        return
      }
      // The main process fills the time without a microphone with silence before the new blocks.
      window.marola.micReopened(capture.label(), reason)
      for (const samples of waiting) window.marola.sendMicAudio(samples)
      waiting = null
      mic.current = capture
      lastMicBlock.current = Date.now()
      setWarning(t('The microphone changed to {name}. Recording continues.', { name: capture.label() || t('the system default') }))
    } catch {
      setWarning(t('No microphone responded. Trying to open it again...'))
      micRetry.current = setTimeout(() => void reopenMic(reason), MIC_RETRY_MS)
    } finally {
      reopening.current = false
    }
  }

  async function stop(): Promise<{ id: number; changed: boolean } | null> {
    setStatus('stopping')
    setAutoStopAt(null)
    if (micRetry.current) clearTimeout(micRetry.current)
    micRetry.current = null
    stopMic()
    // The meeting notes use the user notes, the title and the participants; the last keystrokes must be in
    // the database.
    await flushMyNotes()
    await flushDetails()
    meetingId.current = null
    setLiveId(null)
    let stopped: { id: number; changed: boolean } | null = null
    try {
      stopped = await window.marola.stopMeeting()
    } catch (stopError) {
      setError(errorMessage(stopError))
    }
    systemLevel.current = null
    levels.set(NO_LEVELS)
    setSystemSilent(false)
    setMicMuted(false)
    setPartials(NO_PARTIALS)
    setStatus('idle')
    if (stopped !== null) reset()
    setCallInfo(null)
    callNames.current = ''
    return stopped
  }

  // The meeting ended (or the continuation did not start): the view goes back to a new meeting.
  function reset(): void {
    setSegments([])
    setPrevious(null)
    setTitleState('')
    setParticipantsState('')
    setMyNotesState('')
    setTemplateState(DEFAULT_TEMPLATE)
    setFolderIdState(null)
    setFolderReason(null)
    folderSource.current = null
    setEvent(null)
  }

  function stopMic(): void {
    mic.current?.stop()
    mic.current = null
  }

  return {
    status,
    meetingId: liveId,
    includeSystem,
    setIncludeSystem,
    title,
    setTitle,
    participants,
    setParticipants,
    template,
    setTemplate,
    folderId,
    setFolderId,
    folderReason,
    event,
    applyEvent,
    callInfo,
    myNotes,
    setMyNotes,
    segments,
    previous,
    partials,
    error,
    warning,
    systemSilent,
    micMuted,
    levels,
    elapsedSec,
    autoStopAt,
    keepRecording,
    start,
    resume,
    prepare,
    stop,
    reset
  }
}

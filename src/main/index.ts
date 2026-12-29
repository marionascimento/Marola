import { app, BrowserWindow, clipboard, ipcMain, Menu, nativeTheme, safeStorage, systemPreferences, type WebContents } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chatKey, chatPrompt, folderContext, meetingContext, meetingsContext } from '../shared/chat-context'
import { folderColor, folderIcon, type FolderInput } from '../shared/folders'
import { isLanguageSetting, resolveLocale, setLocale, t } from '../shared/i18n'
import { meetingMarkdown } from '../shared/markdown'
import { CallEnd } from '../shared/call-end'
import { callIdentity, compareCalls } from '../shared/call-switch'
import { currentEvent, rankCallEvents } from '../shared/calls'
import { DICTATION_STYLES, STYLE_GROUPS, type DictationStyle } from '../shared/dictation-format'
import { DICTATION_KEYS, type DictationKey } from '../shared/dictation-keys'
import { folderFor, type FolderContext } from '../shared/folder-match'
import { meetParticipants, meetTitle, speakerNamesFromMeet, speakersFromMeet, withoutSelf, type MeetSample } from '../shared/meet'
import { assignSpeakers, mergeIdentified } from '../shared/speakers'
import { cleanNewTask, cleanTaskChanges, cleanTaskFilter } from '../shared/tasks'
import {
  cleanSections,
  DEFAULT_TEMPLATE,
  findTemplate,
  templateIcon,
  untitledTemplate,
  type TemplateInput
} from '../shared/templates'
import {
  AI_PROVIDERS,
  type AiChanges,
  type AiProviderId,
  type AudioChannel,
  type ChatTarget,
  type DictationChanges,
  type EventOrigin,
  type MeetingDetail,
  type MeetingNotes,
  type RecordRequest
} from '../shared/types'
import { appMenu } from './app-menu'
import { rms, SystemAudioCapture } from './audio/system-audio'
import { WavWriter } from './audio/wav-writer'
import { createAiProvider } from './ai'
import { findClaudeBinary, listClaudeAccounts } from './ai/claude-code'
import { validServer } from './ai/openai'
import type { AiProvider } from './ai/provider'
import { CHAT_PROMPT } from './chat'
import { CallPopup } from './call-popup'
import { CallAlerts, recordRequest } from './desktop/call-alerts'
import { MeetWatcher } from './desktop/meet-watch'
import { DictationHelper } from './dictation/dictation-helper'
import { DictationPill } from './dictation/dictation-pill'
import { DictationService } from './dictation/dictation-service'
import { diarize } from './diarization'
import { logToFile } from './log'
import { HIDDEN_FLAG, LoginItem } from './login-item'
import { MeetingSession } from './meeting'
import { isPackaged } from './packaged'
import type { EngineName } from './transcription/engine'
import { PARAKEET_DIR, SILERO_VAD_FILE } from './transcription/models'
import type { TranscriberOptions } from './transcription/vad-transcriber'
import { WarmWorker } from './transcription/warm-worker'
import { createTranscriptionWorker, type TranscriptionWorker } from './transcription/worker-client'
import { generateNotes as writeNotes, parseNotes } from './notes/generator'
import { MeetingStore } from './storage/meeting-store'
import { MarolaTray } from './tray'
import appIcon from '../../resources/icon.png?asset'

// In dev, models/ at the project root; packaged, ~/Library/Application Support/Marola/models (npm run
// models:install).
const modelsDir =
  process.env.MAROLA_MODELS_DIR ??
  (isPackaged ? path.join(app.getPath('userData'), 'models') : path.join(app.getAppPath(), 'models'))
// With MAROLA_DATA_DIR (tests), the Chromium profile and the single-instance lock move there too, so a test
// can run while the app is open.
if (process.env.MAROLA_DATA_DIR) app.setPath('userData', process.env.MAROLA_DATA_DIR)
const dataDir = app.getPath('userData')
// Single instance: opening the app again brings the existing window forward. Two instances would compete for
// the database and the microphone, each with its own meeting.
const primaryInstance = app.requestSingleInstanceLock()
if (!primaryInstance) app.quit()
// With Chromium's fake microphone (automated test in scripts/e2e-live.mjs) there is no macOS permission to
// ask for.
const fakeMedia = app.commandLine.hasSwitch('use-fake-device-for-media-stream')
// "Open at login" (Settings): the login item opens this same executable and, for the development app, the
// project folder too. Opened that way, the app stays only in the menu bar. MAROLA_LAUNCH_AGENTS: another
// folder for the tests, instead of ~/Library/LaunchAgents.
const loginItem = new LoginItem(process.env.MAROLA_LAUNCH_AGENTS ?? path.join(os.homedir(), 'Library', 'LaunchAgents'), [
  process.execPath,
  ...(isPackaged ? [] : [app.getAppPath()])
])
const openedHidden = process.argv.includes(HIDDEN_FLAG)

let store: MeetingStore
let mainWindow: BrowserWindow | null = null
let tray: MarolaTray | null = null
// Closing the window only hides it, and so does Cmd+Q while the menu bar icon is on (src/main/app-menu.ts);
// the app really quits from the icon's "Quit Marola", from the Dock or, without the icon, with Cmd+Q.
let quitting = false
let callAlerts: CallAlerts | null = null
let callPopup: CallPopup | null = null
// `startedAt` is the performance.now() of the zero of the meeting timeline. `fromSec` is where this recording
// starts on it: 0 for a new meeting; for a continued one ("Continue", after the call dropped), after
// everything already recorded, with `endedAt` as the previous end. `samples` are the call tiles read during
// this recording, which name the voices after diarization.
let meeting: {
  id: number
  session: MeetingSession
  startedAt: number
  fromSec: number
  endedAt: number | null
  samples: MeetSample[] | null
} | null = null
let meetWatcher: MeetWatcher | null = null
// Full name of the macOS account (id -F), read when the app opens.
let accountName = ''
// End of the call: when the call app releases the microphone, the screen counts down and the recording stops
// by itself (with auto-stop on). The call is followed in every recording, with auto-stop on or off: the
// microphone coming back is what triggers the call switch check. The times change by environment variable
// only in tests.
const callEnd = new CallEnd({
  // 2 s confirm that the call released the microphone (and did not just change device); the screen counts 5
  // s.
  confirmMs: Number(process.env.MAROLA_CALL_END_CONFIRM_MS ?? 2_000),
  countdownMs: Number(process.env.MAROLA_CALL_END_COUNTDOWN_MS ?? 5_000),
  stops: () => store.getSettings().autoStop,
  onCountdown: (stopAt) => {
    console.log('[marola] the call released the microphone: counting down to stop the recording')
    broadcast('marola:call-ended', stopAt)
  },
  onCancel: () => {
    console.log('[marola] end-of-call countdown cancelled')
    broadcast('marola:call-ended', null)
  },
  // The screen stops the recording and generates the notes, as with "Stop".
  onStop: () => {
    console.log('[marola] end of the call: stopping the recording')
    broadcast('marola:stop-request', null)
  },
  // Left one call and joined the next, or is it the same one coming back?
  onReturn: (leftAt) => checkCallSwitch(leftAt)
})
// Call switch (src/shared/call-switch.ts): after the microphone goes away and comes back, the tiles have up
// to 20 s to tell whether it is another call. The time changes by environment variable only in tests.
const CALL_SWITCH_MS = Number(process.env.MAROLA_CALL_SWITCH_MS ?? 20_000)
let switchCheck: ReturnType<typeof setInterval> | null = null
// The screen is about to stop the previous meeting and start the one for the new call: the "Now recording"
// alert shows when it starts, with the title of the previous one.
let pendingSwitch: { previousTitle: string | undefined; at: number } | null = null
// "Record" on the call alert: the recording starts without showing the window, and the alert confirms once it
// has started. If it does not start within QUIET_START_MS (or fails), the window appears with the recording
// screen.
let quietStart: { app: string | null; timer: ReturnType<typeof setTimeout> } | null = null
const QUIET_START_MS = 30_000
let systemAudio: SystemAudioCapture | null = null
// System audio of the current meeting, in a temporary WAV used only for diarization.
let systemRecording: WavWriter | null = null
// Diarizations in progress by meeting; the notes wait for theirs to finish.
const diarizations = new Map<number, Promise<void>>()
// Notes generations: only the last one requested for a meeting is saved. A meeting continued right after
// stopping asks for notes again while the previous ones (without the end of the conversation) are still being
// written.
let notesRun = 0
const latestNotes = new Map<number, number>()
// Questions in progress, one per conversation (chatKey), with their cancel function.
const chats = new Map<string, () => void>()
// How many meetings go to the AI in questions about all of them.
const CHAT_ALL_MEETINGS = 100
// The window gaining focus reads the calendar again, but at most once in this interval.
const FOCUS_CALENDAR_MAX_AGE_MS = 30_000
let starting = false
// Transcription process opened ahead of time, so the meeting starts without waiting for the engine.
const warmWorker = new WarmWorker()
// Dictation in any app (hold fn and speak), with a transcription process of its own.
let dictation: DictationService | null = null
// Audio that arrives while the meeting is starting: the microphone opens together with the transcription
// process, and nothing said at the beginning is lost.
let earlyAudio: Record<AudioChannel, { samples: Float32Array; at: number }[]> | null = null
// The user is muted in the call (the Teams or Meet microphone button, read by the tile watcher): their
// microphone stays out of the meeting, and the room audio continues.
let micMuted = false

// System audio capturer (native/audio-tap). In the packaged app it goes in Resources.
function audioTapPath(): string {
  if (process.env.MAROLA_AUDIO_TAP) return process.env.MAROLA_AUDIO_TAP
  return isPackaged
    ? path.join(process.resourcesPath, 'marola-audio-tap')
    : path.join(app.getAppPath(), 'native', 'audio-tap', '.build', 'release', 'marola-audio-tap')
}

// Parakeet Ultra executable (native/speech). In the packaged app it goes in Resources.
function ultraHelperPath(): string {
  return isPackaged
    ? path.join(process.resourcesPath, 'marola-transcriber')
    : path.join(app.getAppPath(), 'native', 'speech', '.build', 'release', 'marola-transcriber')
}

// The engine chosen in Settings.
function transcriptionEngine(): EngineName {
  return store.getSettings().engine
}

// Options for the transcription process. The saved vocabulary and the participants' names become hotwords
// (sherpa engine only).
function transcriberOptions(participants?: unknown): TranscriberOptions {
  const hotwords = [...splitTerms(store.getSettings().vocabulary), ...splitTerms(participants)]
  return { modelsDir, engine: transcriptionEngine(), ultraHelper: ultraHelperPath(), hotwords }
}

// Leaves a transcription process ready for the next meeting. Without the models it does nothing: the error
// shows up when the user starts the meeting.
function prewarm(): void {
  if (meeting || starting) return
  try {
    ensureModels(transcriptionEngine())
    warmWorker.prepare(transcriberOptions())
  } catch {
    warmWorker.discard()
  }
}

// Returns how many samples of silence went in before the block (see MeetingSession.resume).
function acceptAudio(channel: AudioChannel, samples: Float32Array): number {
  const at = performance.now()
  // A dictation in the middle of the meeting stays out of its transcript, and so does what the user says
  // while muted in the call: silence of the same length goes in instead.
  if (channel === 'mic' && (dictation?.capturing || micMuted)) samples = new Float32Array(samples.length)
  if (meeting) return meeting.session.accept(channel, samples, at)
  earlyAudio?.[channel].push({ samples, at })
  return 0
}

// The VAD always comes from sherpa. Parakeet V3 is only needed by the sherpa engine; the Ultra models are
// downloaded by marola-transcriber itself on the first meeting.
function ensureModels(engine: EngineName): void {
  const required = engine === 'sherpa' ? [path.join(PARAKEET_DIR, 'tokens.txt'), SILERO_VAD_FILE] : [SILERO_VAD_FILE]
  if (required.some((file) => !existsSync(path.join(modelsDir, file)))) {
    const command = `npm run models:${isPackaged ? 'install' : 'download'}${engine === 'sherpa' ? ' -- --sherpa' : ''}`
    throw new Error(t('Transcription models not found in {folder}. Run: {command}', { folder: modelsDir, command }))
  }
  if (engine === 'ultra' && !existsSync(ultraHelperPath())) {
    throw new Error(t('Parakeet Ultra transcriber not found. Run: npm run native:build'))
  }
}

async function ensureMicrophoneAccess(): Promise<void> {
  if (process.platform !== 'darwin' || fakeMedia) return
  const status = systemPreferences.getMediaAccessStatus('microphone')
  const granted =
    status === 'not-determined' ? await systemPreferences.askForMediaAccess('microphone') : status === 'granted'
  if (!granted) {
    throw new Error(t('No permission to use the microphone. Allow it in System Settings > Privacy & Security > Microphone.'))
  }
}

function sendTo(sender: WebContents, channel: string, value: unknown): void {
  if (!sender.isDestroyed()) sender.send(channel, value)
}

function meetingId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(t('Invalid meeting id'))
  return value
}

// Where the continued recording starts on the meeting timeline: the time since the meeting began, so the
// transcript times follow the clock, and always at least 1 s after the last segment.
function continueFrom(previous: MeetingDetail, now: number): number {
  const lastSec = previous.segments.reduce((last, segment) => Math.max(last, segment.endSec), 0)
  return Math.max((now - previous.startedAt) / 1000, lastSec + 1)
}

// Whether a segment belongs to the recording that started at `fromSec`: earlier ones end at least 1 s before
// it (continueFrom), and the first audio block of this one starts at most one block (0.1 s) before.
function thisRecording(segment: { startSec: number }, fromSec: number): boolean {
  return segment.startSec > fromSec - 1
}

// Number of the first participant of the recording that started at `fromSec`. In a continued meeting,
// diarization and Meet number the voices from 1 again, and the previous 1 may be someone else: the ones of
// this recording come after the earlier ones.
function firstSpeaker(id: number, fromSec: number): number {
  const before = store.systemSegments(id).filter((segment) => !thisRecording(segment, fromSec))
  const numbers = [...before.map((segment) => Number(segment.speaker)), ...Object.keys(store.getMeeting(id).speakerNames).map(Number)]
  return numbers.reduce((max, number) => (Number.isInteger(number) && number > max ? number : max), 0) + 1
}

// Starts recording a new meeting or, with `continueId`, an ended one again (the call dropped and the user
// came back): the new segments go into the same meeting, after the earlier ones.
async function startRecording(
  sender: WebContents,
  options: unknown,
  continueId: number | null
): Promise<{ id: number; fromSec: number }> {
  if (meeting || starting) throw new Error(t('A meeting is already in progress.'))
  const previous = continueId === null ? null : store.getMeeting(continueId)
  if (previous && previous.endedAt === null) throw new Error(t('This meeting is still recording.'))
  // Recording started (from the alert or not): the call alert has nothing left to offer.
  callPopup?.hide()
  const { systemAudio, participants, template, title, folderId, origin } = (options ?? {}) as Record<string, unknown>
  const wantsSystemAudio = systemAudio === true
  const fromSec = previous ? continueFrom(previous, Date.now()) : 0
  const startedAt = performance.now() - fromSec * 1000
  starting = true
  earlyAudio = { mic: [], system: [] }
  let id: number | null = null
  let worker: TranscriptionWorker | null = null
  // Failed halfway: closing the transcription process makes the pending transcriptions fail, and the screen
  // does not need a transcription error on top of the start error.
  let abandoned = false
  try {
    ensureModels(transcriptionEngine())
    await ensureMicrophoneAccess()
    if (previous) store.reopenMeeting(previous.id)
    const meetingId =
      previous?.id ??
      store.createMeeting(
        Date.now(),
        cleanText(participants),
        cleanTemplate(template),
        cleanText(title),
        cleanFolder(folderId),
        cleanOrigin(origin)
      )
    id = meetingId
    // System audio starts together; the blocks wait in earlyAudio until the session exists.
    if (wantsSystemAudio) {
      systemRecording = new WavWriter(path.join(tmpDir(), `meeting-${meetingId}-system.wav`))
      startSystemAudio(sender)
    }
    worker = await warmWorker.take(transcriberOptions(participants))
    const session = MeetingSession.create(
      worker,
      {
        onSegment: (segment) => {
          store.addSegment(meetingId, segment.channel, segment.segment)
          sendTo(sender, 'marola:segment', segment)
        },
        // Partial text only goes to the screen; the final segment is what goes to the database.
        onPartial: (partial) => sendTo(sender, 'marola:partial', partial),
        onError: (message) => {
          if (!abandoned) sendTo(sender, 'marola:meeting-error', message)
        }
      },
      startedAt
    )
    const samples = startMeetWatcher(startedAt, sender)
    meeting = { id: meetingId, session, startedAt, fromSec, endedAt: previous?.endedAt ?? null, samples }
    for (const channel of ['mic', 'system'] as const) {
      for (const block of earlyAudio[channel]) session.accept(channel, block.samples, block.at)
    }
    // With or without auto-stop: the call switch check depends on following the call (callEnd.stops).
    callEnd.begin(callAlerts?.micApps() ?? [])
    // The meeting of the new call started after the call changed: the alert says so and offers "Don't record
    // this one". A continued meeting is not the new call: discarding it would delete it.
    if (pendingSwitch && !previous && Date.now() - pendingSwitch.at < 30_000) {
      callPopup?.show({
        app: null,
        event: null,
        kind: 'switched',
        meetingId,
        title: cleanText(title) ?? t('New meeting'),
        previousTitle: pendingSwitch.previousTitle
      })
    } else if (quietStart) {
      callPopup?.show({ app: quietStart.app, event: null, kind: 'recording', meetingId, title: cleanText(title) ?? '' })
    }
    pendingSwitch = null
    endQuietStart()
    console.log(
      `[marola] meeting ${meetingId} ${previous ? `continued at ${Math.round(fromSec)} s` : 'ready'} in ` +
        `${Math.round(performance.now() - startedAt - fromSec * 1000)} ms`
    )
    updateTray()
    return { id: meetingId, fromSec }
  } catch (error) {
    pendingSwitch = null
    // Failed with the meeting already up: the meeting, the tile watcher, the call tracking and the
    // transcription process go away here, without waiting for the stopMeeting the screen calls next (which
    // then finds no meeting).
    abandoned = true
    if (meeting?.id === id) meeting = null
    meetWatcher?.stop()
    meetWatcher = null
    callEnd.end()
    worker?.close()
    stopSystemAudio()
    if (systemRecording) {
      systemRecording.close()
      rmSync(systemRecording.file, { force: true })
      systemRecording = null
    }
    // The new meeting is deleted; the continued one ends again where it used to.
    if (id !== null && previous) store.finishMeeting(id, previous.endedAt!)
    else if (id !== null) store.deleteMeeting(id)
    throw error
  } finally {
    earlyAudio = null
    starting = false
  }
}

function registerMeetingIpc(): void {
  ipcMain.handle('marola:meeting-start', async (event, options: unknown) => (await startRecording(event.sender, options, null)).id)
  // "Continue" on an ended meeting. Returns where the recording starts on the meeting timeline, so the timer
  // on the screen carries on from there.
  ipcMain.handle(
    'marola:meeting-continue',
    async (event, id: unknown, options: unknown) => (await startRecording(event.sender, options, meetingId(id))).fromSec
  )

  ipcMain.on('marola:mic-audio', (_event, samples: unknown) => {
    if (samples instanceof Float32Array) acceptAudio('mic', samples)
  })

  // The screen opened the microphone again (the headset turned off or the Mac's default microphone changed);
  // arrives before the first block of the new microphone.
  ipcMain.on('marola:mic-reopened', (_event, label: unknown, reason: unknown) => {
    meeting?.session.resume('mic')
    console.log(`[marola] microphone reopened (${String(reason)}): ${String(label) || 'unnamed'}`)
  })

  // Returns the saved meeting, or null if nothing was transcribed (it is then discarded). `changed` tells
  // whether there is something new to summarize: a continued meeting with no new speech goes back to what it
  // was, with its earlier notes.
  ipcMain.handle('marola:meeting-stop', async (event) => {
    callEnd.end()
    stopSwitchCheck()
    meetWatcher?.stop()
    meetWatcher = null
    stopSystemAudio()
    const recording = systemRecording
    systemRecording = null
    recording?.close()
    const current = meeting
    meeting = null
    // After `meeting` is cleared, so the log does not record an unmute that did not happen.
    setMicMuted(false, null)
    updateTray()
    if (!current) {
      // The screen stops like this when the recording did not start: when it came from the call alert, the
      // window appears with the error.
      quietStartFailed('the recording did not start')
      return null
    }
    console.log(`[marola] meeting ${current.id} stopped`)
    // The last snapshot of the call tiles holds until the end of the recording.
    const { samples } = current
    const last = samples?.at(-1)
    if (samples && last?.snapshot) samples.push({ atSec: (performance.now() - current.startedAt) / 1000, snapshot: last.snapshot })
    await current.session.stop()
    const echoes = store.removeEchoes(current.id)
    if (echoes > 0) console.log(`[marola] meeting ${current.id}: ${echoes} microphone echoes removed`)
    // With no speech at all, the meeting is only kept if the user wrote something down.
    const saved = store.getMeeting(current.id)
    if (saved.segments.length === 0 && !saved.myNotes.trim()) {
      store.deleteMeeting(current.id)
      if (recording) rmSync(recording.file, { force: true })
      return null
    }
    const continued = current.endedAt !== null
    const spoke = saved.segments.some((segment) => thisRecording(segment, current.fromSec))
    store.finishMeeting(current.id, continued && !spoke ? current.endedAt! : Date.now())
    if (recording) {
      const offset = current.session.offsetFor('system')
      // Continued right after stopping, the previous diarization may not be finished: this one waits.
      const done = (diarizations.get(current.id) ?? Promise.resolve()).then(() =>
        diarizeMeeting(current.id, recording.file, offset, current.fromSec, samples, event.sender)
      )
      diarizations.set(current.id, done)
      void done.then(() => diarizations.get(current.id) === done && diarizations.delete(current.id))
    } else {
      try {
        nameSpeakersFromMeet(current.id, samples, current.fromSec)
      } catch (error) {
        console.warn(`[marola] call names for meeting ${current.id}:`, error instanceof Error ? error.message : error)
      }
    }
    prewarm()
    return { id: current.id, changed: !continued || spoke }
  })

  ipcMain.handle('marola:meetings-list', (_event, query: unknown, folder: unknown) =>
    store.listMeetings(typeof query === 'string' ? query : undefined, folder === undefined ? undefined : folderId(folder))
  )
  ipcMain.handle('marola:meeting-get', (_event, id: unknown) => store.getMeeting(meetingId(id)))
  ipcMain.handle('marola:meeting-delete', (_event, id: unknown) => {
    const target = meetingId(id)
    if (meeting?.id === target) throw new Error(t('Stop the meeting before deleting it.'))
    store.deleteMeeting(target)
    tasksChanged()
  })
  ipcMain.handle('marola:notes-generate', (_event, id: unknown) => generateNotes(meetingId(id)))
  ipcMain.handle('marola:meeting-update', (_event, id: unknown, changes: unknown) => {
    const target = meetingId(id)
    const { title, participants, notes, speakerNames, template, myNotes, folderId: folder, origin } = (changes ??
      {}) as Record<string, unknown>
    if (notes !== undefined) store.saveNotes(target, parseNotes(notes))
    if (template !== undefined) store.setTemplate(target, cleanTemplate(template))
    if (typeof myNotes === 'string') store.setMyNotes(target, myNotes)
    if (speakerNames !== undefined) store.setSpeakerNames(target, cleanNames(speakerNames))
    if (typeof title === 'string') store.setTitle(target, title.trim() || null)
    if (participants !== undefined) store.setParticipants(target, cleanText(participants))
    if (folder !== undefined) store.setFolder(target, cleanFolder(folder))
    const cleanedOrigin = cleanOrigin(origin)
    if (cleanedOrigin) store.setOrigin(target, cleanedOrigin)
    // Tasks show the title and the folder of their meeting.
    if (notes !== undefined || folder !== undefined || typeof title === 'string') tasksChanged()
  })
  ipcMain.handle('marola:meeting-markdown', (_event, id: unknown) => {
    clipboard.writeText(meetingMarkdown(store.getMeeting(meetingId(id))))
  })
}

// Separates the meeting participants from the system audio and deletes the WAV right after: the app does not
// keep meeting audio. If it fails, the transcript shows "Participants" with no distinction, unless the call
// tiles told who spoke. In a continued meeting, the WAV and the tiles (`samples`) cover only the recording
// that started at `fromSec`, and only its segments get a participant.
async function diarizeMeeting(
  id: number,
  wavFile: string,
  offsetSec: number,
  fromSec: number,
  samples: MeetSample[] | null,
  sender: WebContents
): Promise<void> {
  try {
    // The WAV starts at the first block of the system channel; the segments are already on the meeting
    // timeline.
    const turns = (await diarize(wavFile, modelsDir)).map((turn) => ({
      ...turn,
      startSec: turn.startSec + offsetSec,
      endSec: turn.endSec + offsetSec
    }))
    const segments = store.systemSegments(id).filter((segment) => thisRecording(segment, fromSec))
    store.setSpeakers(id, assignSpeakers(segments, turns, firstSpeaker(id, fromSec)))
  } catch (error) {
    console.warn(`[marola] diarization of meeting ${id} failed:`, error instanceof Error ? error.message : error)
  } finally {
    rmSync(wavFile, { force: true })
  }
  try {
    nameSpeakersFromMeet(id, samples, fromSec)
  } catch (error) {
    console.warn(`[marola] call names for meeting ${id}:`, error instanceof Error ? error.message : error)
  }
  sendTo(sender, 'marola:meeting-updated', id)
}

// Meet or Teams tiles during the recording: they fill in the title and the participants on the screen (when
// empty) and keep who was speaking at each moment, to name the voices after stopping. The title of the Teams
// tab only helps to find the calendar event: it does not fill in the meeting title, because outside the call
// it belongs to another screen, like "Chat | Someone". Returns the tile snapshots, which keep arriving while
// recording; null when the tiles are not being read.
function startMeetWatcher(startedAt: number, sender: WebContents): MeetSample[] | null {
  if (!store.getSettings().meetNames || !meetAccess()) return null
  const samples: MeetSample[] = []
  let lastPeople = ''
  let lastTitle = ''
  // From the Date.now() of the reading to the meeting timeline.
  const atSec = (at: number): number => (at - performance.timeOrigin - startedAt) / 1000
  meetWatcher = MeetWatcher.start(
    {
      onSnapshot: (read, at) => {
        const teams = isTeamsPage(read.url)
        const snapshot = teams ? withoutSelf(read, accountName) : read
        samples.push({ atSec: atSec(at), snapshot })
        const people = snapshot.participants.map((p) => p.name).join(', ')
        if (teams && snapshot.title && snapshot.title !== lastTitle) console.log(`[marola] Teams tab: ${snapshot.title}`)
        if (people !== lastPeople) {
          console.log(`[marola] ${teams ? 'Teams' : 'Meet'} tiles: ${people || 'no other participant'}`)
        }
        lastPeople = people
        lastTitle = snapshot.title ?? ''
        sendTo(sender, 'marola:meet-details', {
          title: teams ? null : meetTitle(snapshot.title),
          pageTitle: snapshot.title,
          participants: snapshot.participants.map((p) => p.name).join(', '),
          url: snapshot.url ?? null
        })
      },
      // Without the button on the page, the microphone counts again; a tab that is not in front sends
      // nothing, and the last mute state read stays.
      onMicMuted: (muted, label) => {
        if (muted === null && label) console.warn(`[marola] call microphone button with an unknown label: "${label}"`)
        setMicMuted(muted === true, sender)
      },
      onGone: (at) => {
        console.log('[marola] the call tab was closed or is no longer in front')
        lastPeople = ''
        lastTitle = ''
        samples.push({ atSec: atSec(at), snapshot: null })
      },
      onError: (message) => console.warn(`[marola] call tiles: ${message}`)
    },
    path.join(dataDir, 'meet-diagnostics.jsonl')
  )
  // Without the executable (not compiled) nothing is read: same as with the reading turned off.
  return meetWatcher ? samples : null
}

function setMicMuted(muted: boolean, sender: WebContents | null): void {
  if (muted === micMuted) return
  micMuted = muted
  if (meeting) console.log(muted ? '[marola] muted in the call: the microphone stays out' : '[marola] unmuted in the call: the microphone is back')
  if (sender) sendTo(sender, 'marola:mic-muted', muted)
}

// MAROLA_TEAMS_URL: the page that imitates Teams in the tests (npm run check:teams).
function isTeamsPage(url: string | null | undefined): boolean {
  const mock = process.env.MAROLA_TEAMS_URL
  return /^https:\/\/teams\.(microsoft\.com|cloud\.microsoft|live\.com)\//.test(url ?? '') || (!!mock && !!url?.includes(mock))
}

// With the fake executable of the tests, the permission does not apply.
function meetAccess(): boolean {
  return !!process.env.MAROLA_MEET_SPEAKERS || systemPreferences.isTrustedAccessibilityClient(false)
}

// Gives the voices the name of whoever was speaking in the call and fills in empty participants with the
// people who were there. Names given by the user stay. Without diarization, the tiles themselves separate the
// voices. They belong to the recording that started at `fromSec`: only its segments are considered.
function nameSpeakersFromMeet(id: number, samples: MeetSample[] | null, fromSec: number): void {
  // No tile with a name (Teams outside the call, for instance): nobody to name.
  if (!samples?.some((sample) => sample.snapshot?.participants.length)) return
  const { participants, speakerNames } = store.getMeeting(id)
  const system = store.systemSegments(id).filter((segment) => thisRecording(segment, fromSec))
  let names: Record<string, string>
  if (system.some((segment) => segment.speaker)) {
    names = speakerNamesFromMeet(system, samples)
  } else {
    const fromMeet = speakersFromMeet(system, samples, firstSpeaker(id, fromSec))
    store.setSpeakers(id, fromMeet.speakers)
    names = fromMeet.names
  }
  const merged = { ...speakerNames }
  for (const [speaker, name] of Object.entries(names)) if (!merged[speaker]?.trim()) merged[speaker] = name
  store.setSpeakerNames(id, merged)
  const people = meetParticipants(samples)
  if (!participants?.trim() && people.length > 0) store.setParticipants(id, people.join(', '))
}

function tmpDir(): string {
  const dir = path.join(dataDir, 'tmp')
  mkdirSync(dir, { recursive: true })
  return dir
}

function cleanNames(value: unknown): Record<string, string> {
  const names: Record<string, string> = {}
  for (const [speaker, name] of Object.entries((value ?? {}) as Record<string, unknown>)) {
    if (/^\d+$/.test(speaker) && typeof name === 'string' && name.trim()) names[speaker] = name.trim()
  }
  return names
}

function cleanTemplate(value: unknown): string {
  return store.listTemplates().some((template) => template.id === value) ? (value as string) : DEFAULT_TEMPLATE
}

function folderId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(t('Invalid folder id'))
  return value
}

// Folder of a meeting: null takes it out of the folder; a folder that no longer exists also becomes null.
function cleanFolder(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const id = folderId(value)
  return store.listFolders().some((folder) => folder.id === id) ? id : null
}

function cleanFolderInput(value: unknown): FolderInput {
  const { name, description, icon, color } = (value ?? {}) as Record<string, unknown>
  const cleanName = typeof name === 'string' ? name.trim() : ''
  if (!cleanName) throw new Error(t('Give the folder a name.'))
  if (cleanName.length > 60) throw new Error(t('The folder name can have up to 60 characters.'))
  const cleanDescription = typeof description === 'string' ? description.trim() : ''
  if (cleanDescription.length > 300) throw new Error(t('The folder description can have up to 300 characters.'))
  return { name: cleanName, description: cleanDescription, icon: folderIcon(icon), color: folderColor(color) }
}

// A template coming from the screen. Blank sections are accepted (the user is still writing); the prompt
// ignores the empty ones.
function cleanTemplateInput(value: unknown): TemplateInput {
  const { id, name, icon, context, sections } = (value ?? {}) as Record<string, unknown>
  if (id !== undefined && (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id))) throw new Error(t('Invalid template id'))
  const cleanName = (typeof name === 'string' ? name.trim() : '') || untitledTemplate()
  if (cleanName.length > 60) throw new Error(t('The template name can have up to 60 characters.'))
  const cleanContext = typeof context === 'string' ? context.trim() : ''
  if (cleanContext.length > 2000) throw new Error(t('The meeting context can have up to 2,000 characters.'))
  const cleanList = cleanSections(sections)
  if (cleanList.length > 15) throw new Error(t('A template can have up to 15 sections.'))
  if (cleanList.some((section) => section.title.length > 80 || section.instructions.length > 600)) {
    throw new Error(t('A section title can have up to 80 characters, and its instructions up to 600.'))
  }
  return {
    ...(id !== undefined && { id }),
    name: cleanName,
    icon: templateIcon(icon),
    context: cleanContext,
    sections: cleanList
  }
}

function cleanOrigin(value: unknown): EventOrigin | null {
  if (!value || typeof value !== 'object') return null
  const { account, domains } = value as Record<string, unknown>
  return {
    account: cleanText(account),
    domains: Array.isArray(domains) ? domains.filter((item): item is string => typeof item === 'string' && /^[\w.-]+$/.test(item)) : []
  }
}

function cleanFolderContext(value: unknown): FolderContext {
  const { title, participants } = (value ?? {}) as Record<string, unknown>
  const origin = cleanOrigin(value) ?? { account: null, domains: [] }
  return {
    ...origin,
    title: typeof title === 'string' ? title : '',
    participants: Array.isArray(participants) ? participants.filter((item): item is string => typeof item === 'string') : []
  }
}

function cleanText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function splitTerms(value: unknown): string[] {
  return typeof value === 'string' ? value.split(/[,;\n]/).map((term) => term.trim()).filter(Boolean) : []
}

function registerSettingsIpc(): void {
  ipcMain.handle('marola:claude-accounts', () => {
    const claudePath = findClaudeBinary()
    if (!claudePath) throw new Error(t('Claude Code was not found. Install it or choose another AI in Settings.'))
    return listClaudeAccounts(claudePath)
  })
  ipcMain.handle('marola:settings-get', () => store.getSettings())
  // The name was already read when the app opened (accountName); it is read again only if it has not arrived
  // yet.
  ipcMain.handle('marola:user-name', async () => (accountName || (await userFullName())).split(/\s+/)[0] ?? '')
  ipcMain.handle('marola:settings-claude-dir', (_event, configDir: unknown) => {
    const home = os.homedir()
    const valid =
      configDir === null ||
      (typeof configDir === 'string' && path.dirname(configDir) === home && /^\.claude(-[\w-]+)?$/.test(path.basename(configDir)))
    if (!valid) throw new Error(t('Invalid Claude configuration directory.'))
    store.setClaudeConfigDir(configDir)
  })
  ipcMain.handle('marola:settings-engine', (_event, engine: unknown) => {
    if (engine !== 'ultra' && engine !== 'sherpa') throw new Error(t('Invalid transcription engine.'))
    store.setEngine(engine)
    prewarm()
    dictation?.restartWorker()
  })
  ipcMain.handle('marola:settings-vocabulary', (_event, vocabulary: unknown) => {
    if (typeof vocabulary !== 'string') throw new Error(t('Invalid vocabulary.'))
    store.setVocabulary(vocabulary)
    prewarm()
  })
  ipcMain.handle('marola:settings-tray', (_event, enabled: unknown) => {
    if (typeof enabled !== 'boolean') throw new Error(t('Invalid value for the menu bar icon.'))
    store.setTrayIcon(enabled)
    setTrayVisible(enabled)
  })
  ipcMain.handle('marola:open-at-login-get', () => loginItem.enabled())
  ipcMain.handle('marola:open-at-login', (_event, enabled: unknown) => {
    if (typeof enabled !== 'boolean') throw new Error(t('Invalid value for opening at login.'))
    loginItem.set(enabled)
  })
  ipcMain.handle('marola:settings-call-alerts', (_event, enabled: unknown) => {
    if (typeof enabled !== 'boolean') throw new Error(t('Invalid value for the call alerts.'))
    store.setCallAlerts(enabled)
    if (!enabled) callPopup?.hide()
  })
  ipcMain.handle('marola:settings-auto-stop', (_event, enabled: unknown) => {
    if (typeof enabled !== 'boolean') throw new Error(t('Invalid value for stopping at the end of the call.'))
    store.setAutoStop(enabled)
    // The call is still followed (call switch); turning this off only removes a countdown in progress. Turned
    // on in the middle of a recording, it applies from the next time the call releases the microphone.
    if (!enabled) {
      callEnd.stopCounting()
      broadcast('marola:call-ended', null)
    }
  })
  ipcMain.handle('marola:keep-recording', () => {
    callEnd.keep()
  })
  ipcMain.handle('marola:settings-meet-names', (_event, enabled: unknown) => {
    if (typeof enabled !== 'boolean') throw new Error(t('Invalid value for the Meet names.'))
    store.setMeetNames(enabled)
  })
  ipcMain.handle('marola:settings-dictation', (_event, value: unknown) => {
    const changes = dictationChanges(value)
    store.setDictation(changes)
    if (!dictation) return
    const { enabled } = store.getSettings().dictation
    if (enabled && !dictation.enabled) dictation.start()
    else if (!enabled && dictation.enabled) dictation.stop()
    else if (changes.key) dictation.configure()
  })
  ipcMain.handle('marola:dictation-status', () => dictation?.status())
  ipcMain.handle('marola:dictations-list', () => store.listDictations())
  ipcMain.handle('marola:dictation-delete', (_event, id: unknown) => {
    if (typeof id !== 'number' || !Number.isInteger(id)) throw new Error(t('Invalid dictation.'))
    store.deleteDictation(id)
    broadcast('marola:dictation-updated', null)
    updateTray()
  })
  ipcMain.on('marola:dictation-audio', (_event, samples: unknown) => {
    if (samples instanceof Float32Array) dictation?.accept(samples)
  })
  ipcMain.on('marola:dictation-mic-closed', (_event, error: unknown) => {
    dictation?.micClosed(typeof error === 'string' ? error : null)
  })
  ipcMain.handle('marola:meet-access', () => meetAccess())
  // macOS shows the request (with the shortcut to System Settings) only if the permission was not given yet.
  ipcMain.handle('marola:meet-access-request', () => systemPreferences.isTrustedAccessibilityClient(true))
  ipcMain.handle('marola:calendar-get', () => {
    void callAlerts?.refreshCalendar()
    return callAlerts?.getCalendar() ?? { status: 'unavailable', events: [] }
  })
  ipcMain.handle('marola:calendar-connect', () => callAlerts?.connectCalendar())
  ipcMain.handle('marola:settings-claude-model', (_event, model: unknown) => {
    if (model !== null && model !== 'opus' && model !== 'sonnet') throw new Error(t('Invalid Claude model.'))
    store.setClaudeModel(model)
  })
}

function registerLanguageIpc(): void {
  ipcMain.on('marola:system-locale', (event) => {
    event.returnValue = systemLocale()
  })
  ipcMain.handle('marola:settings-language', (_event, language: unknown) => {
    if (!isLanguageSetting(language)) throw new Error(t('Invalid language.'))
    store.setLanguage(language)
    applyLanguage()
    updateAppMenu()
    updateTray()
    // The call alert and the dictation pill are windows of their own.
    for (const window of BrowserWindow.getAllWindows()) sendTo(window.webContents, 'marola:language-changed', language)
  })
  ipcMain.handle('marola:settings-notes-language', (_event, language: unknown) => {
    if (language !== 'meeting' && language !== 'en' && language !== 'pt-BR') throw new Error(t('Invalid language.'))
    store.setNotesLanguage(language)
  })
}

// First language of the Mac (System Settings > General > Language & Region).
function systemLocale(): string {
  return app.getPreferredSystemLanguages()[0] ?? app.getLocale()
}

function applyLanguage(): void {
  setLocale(resolveLocale(store.getSettings().language, systemLocale()))
}

function registerAiIpc(): void {
  ipcMain.handle('marola:settings-ai', (_event, value: unknown) => store.setAi(aiChanges(value)))
  // The key is only ever saved encrypted, and never goes back to the screen.
  ipcMain.handle('marola:settings-ai-key', (_event, provider: unknown, key: unknown) => {
    if (provider !== 'anthropic' && provider !== 'openai') throw new Error(t('Invalid AI provider.'))
    const clean = cleanText(key)
    if (clean && !safeStorage.isEncryptionAvailable()) throw new Error(t('The macOS keychain is not available to encrypt the key.'))
    store.setEncryptedAiKey(provider, clean && safeStorage.encryptString(clean).toString('base64'))
  })
  ipcMain.handle('marola:ai-test', async () => {
    await aiProvider().ask({ system: 'You are testing a connection. Answer with one word.', prompt: 'Say OK.' }, () => {}).answer
  })
}

// Changes to the AI settings coming from the screen, checked field by field.
function aiChanges(value: unknown): AiChanges {
  const input = (value ?? {}) as Record<string, unknown>
  const known = (id: unknown): id is AiProviderId => AI_PROVIDERS.includes(id as AiProviderId)
  const changes: AiChanges = {}
  if (input.provider !== undefined) {
    if (!known(input.provider)) throw new Error(t('Invalid AI provider.'))
    changes.provider = input.provider
  }
  if (input.model !== undefined) {
    const { provider, model } = (input.model ?? {}) as Record<string, unknown>
    if (!known(provider)) throw new Error(t('Invalid AI provider.'))
    changes.model = { provider, model: cleanText(model) }
  }
  if (input.openaiBaseUrl !== undefined) {
    const url = cleanText(input.openaiBaseUrl)
    if (url && !validServer(url)) throw new Error(t('Invalid server address.'))
    changes.openaiBaseUrl = url
  }
  return changes
}

// Changes to the dictation settings coming from the screen, checked field by field.
function dictationChanges(value: unknown): DictationChanges {
  if (!value || typeof value !== 'object') throw new Error(t('Invalid dictation settings.'))
  const input = value as Record<string, unknown>
  const changes: DictationChanges = {}
  for (const flag of ['enabled', 'screenContext', 'autoLearn', 'sounds', 'muteAudio'] as const) {
    if (input[flag] === undefined) continue
    if (typeof input[flag] !== 'boolean') throw new Error(t('Invalid value for dictation.'))
    changes[flag] = input[flag]
  }
  if (input.key !== undefined) {
    if (!DICTATION_KEYS.includes(input.key as DictationKey)) throw new Error(t('Invalid dictation key.'))
    changes.key = input.key as DictationKey
  }
  if (input.dictionary !== undefined) {
    if (typeof input.dictionary !== 'string' || input.dictionary.length > 20_000) throw new Error(t('Invalid dictionary.'))
    changes.dictionary = input.dictionary
  }
  if (input.styles !== undefined) {
    const styles = input.styles as Record<string, unknown> | null
    const valid =
      styles !== null &&
      typeof styles === 'object' &&
      STYLE_GROUPS.every((group) => DICTATION_STYLES.includes(styles[group] as DictationStyle))
    if (!valid) throw new Error(t('Invalid dictation styles.'))
    changes.styles = Object.fromEntries(STYLE_GROUPS.map((group) => [group, styles[group]])) as DictationChanges['styles']
  }
  return changes
}

// Dictation: the key executable, the pill (which opens the microphone) and its transcription process. Turns
// itself on if it was on when the app closed.
function startDictation(): void {
  const pill = new DictationPill(path.join(__dirname, '../preload/index.js'), loadInterface)
  dictation = new DictationService({
    startHelper: (callbacks) => DictationHelper.start(callbacks),
    createWorker: async () => {
      const options = transcriberOptions()
      ensureModels(options.engine)
      return createTranscriptionWorker(options)
    },
    pill,
    settings: () => store.getSettings().dictation,
    saveDictionary: (text) => store.setDictation({ dictionary: text }),
    accessibility: () => meetAccess(),
    meetingActive: () => meeting !== null || starting,
    save: (entry) => store.addDictation(entry),
    copy: (text) => clipboard.writeText(text),
    changed: () => {
      broadcast('marola:dictation-updated', null)
      // "Copy last dictation" on the menu bar icon becomes available.
      updateTray()
    },
    log: (message) => console.log(`[marola] ${message}`)
  })
  if (store.getSettings().dictation.enabled) dictation.start()
}

function chatTarget(value: unknown): ChatTarget {
  if (value === null) return null
  if (typeof value === 'object') return { folderId: folderId((value as { folderId?: unknown }).folderId) }
  return meetingId(value)
}

// What the AI reads to answer: the whole meeting, the meetings of the folder, or all of them.
function chatMaterial(target: ChatTarget): string {
  if (target === null) return meetingsContext(store.meetingsForChat(CHAT_ALL_MEETINGS))
  if (typeof target === 'number') return meetingContext(store.getMeeting(target), store.listTemplates())
  return folderContext(store.getFolder(target.folderId), store.meetingsForChat(CHAT_ALL_MEETINGS, target.folderId))
}

function registerChatIpc(): void {
  ipcMain.handle('marola:chat-list', (_event, id: unknown) => store.listChat(chatTarget(id)))
  ipcMain.handle('marola:chat-clear', (_event, id: unknown) => store.clearChat(chatTarget(id)))
  ipcMain.handle('marola:chat-cancel', (_event, id: unknown) => chats.get(chatKey(chatTarget(id)))?.())
  // The question and the answer only go into the history when the answer finishes; if it fails, the user sees
  // the error and can ask again.
  ipcMain.handle('marola:chat-ask', async (event, id: unknown, question: unknown) => {
    const target = chatTarget(id)
    if (typeof question !== 'string' || !question.trim()) throw new Error(t('Write a question.'))
    const key = chatKey(target)
    if (chats.has(key)) throw new Error(t('Wait for the previous answer to finish.'))
    const ai = aiProvider()
    // During the meeting, the transcript saved so far.
    const material = chatMaterial(target)
    const { answer, cancel } = ai.ask(
      { system: CHAT_PROMPT, prompt: chatPrompt(material, store.listChat(target), question) },
      (text) => sendTo(event.sender, 'marola:chat-delta', { key, text })
    )
    chats.set(key, cancel)
    try {
      const text = await answer
      store.addChat(target, 'user', question.trim())
      return store.addChat(target, 'assistant', text)
    } finally {
      chats.delete(key)
    }
  })
}

async function generateNotes(id: number): Promise<MeetingNotes> {
  const ai = aiProvider()
  const run = ++notesRun
  latestNotes.set(id, run)
  // With diarization finished, the AI gets "Participant 1", "Participant 2"...
  await diarizations.get(id)
  const { segments, participants, speakerNames, template, myNotes, title, startedAt, folderId } = store.getMeeting(id)
  try {
    const folders = folderId === null ? store.listFolders() : []
    const { notes, people, folder } = await writeNotes(ai, segments, {
      participants,
      speakerNames,
      template: findTemplate(template, store.listTemplates()),
      myNotes,
      title,
      date: startedAt,
      folders: folders.map(({ name, description }) => ({ name, description })),
      language: store.getSettings().notesLanguage
    })
    // Notes were requested again while these were being written (the meeting was continued): the last ones
    // count.
    if (latestNotes.get(id) !== run) return notes
    store.saveNotes(id, notes)
    // Folder suggestion for a meeting without a folder; the user confirms it on the meeting screen.
    const suggested = folders.find((item) => item.name === folder)
    if (suggested) store.setSuggestedFolder(id, suggested.id)
    tasksChanged()
    // People revealed by the conversation get a name in the transcript and join the participants. Read again
    // now, because the user may have edited the meeting while the notes were being generated.
    const current = store.getMeeting(id)
    const identified = mergeIdentified(people, current)
    if (identified.participants !== current.participants) store.setParticipants(id, identified.participants)
    if (JSON.stringify(identified.speakerNames) !== JSON.stringify(current.speakerNames)) {
      store.setSpeakerNames(id, identified.speakerNames)
    }
    return notes
  } catch (error) {
    if (latestNotes.get(id) === run) store.saveNotesError(id, error instanceof Error ? error.message : String(error))
    throw error
  } finally {
    if (latestNotes.get(id) === run) latestNotes.delete(id)
  }
}

// The AI chosen in Settings, ready to answer; throws saying what is missing.
function aiProvider(): AiProvider {
  return createAiProvider(store.getSettings(), (provider) => {
    const encrypted = store.encryptedAiKey(provider)
    return encrypted && safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
  })
}

// System audio level in the log every 10 s, to tell later whether the voices of the call arrived.
const LEVEL_LOG_BLOCKS = 100
// A block with sound: the same threshold as the silent system audio warning on the screen.
const SOUND_RMS = 0.003

function startSystemAudio(sender: WebContents): void {
  let blocks = 0
  let sum = 0
  let peak = 0
  let withSound = 0
  try {
    systemAudio = SystemAudioCapture.start(audioTapPath(), {
      onBlock: (samples) => {
        // The diarization WAV gets the same silence as the transcriber, so both stay aligned.
        const silence = acceptAudio('system', samples)
        if (silence > 0) systemRecording?.writeSilence(silence)
        systemRecording?.write(samples)
        const level = rms(samples)
        sendTo(sender, 'marola:system-level', level)
        blocks++
        sum += level
        peak = Math.max(peak, level)
        if (level > SOUND_RMS) withSound++
        if (blocks === LEVEL_LOG_BLOCKS) {
          console.log(
            `[marola] system audio, 10 s: average level ${(sum / blocks).toFixed(4)}, peak ${peak.toFixed(4)}, ` +
              `${withSound}% with sound`
          )
          blocks = sum = peak = withSound = 0
        }
      },
      onGap: () => meeting?.session.resume('system'),
      onError: (message) => sendTo(sender, 'marola:system-audio-error', message)
    })
  } catch (error) {
    sendTo(sender, 'marola:system-audio-error', error instanceof Error ? error.message : String(error))
  }
}

function stopSystemAudio(): void {
  systemAudio?.stop()
  systemAudio = null
}

// `show` false: the window opens hidden, with the interface loaded (opened by the login item).
function createWindow(show = true): BrowserWindow {
  const window = new BrowserWindow({
    show,
    width: 1180,
    height: 800,
    // The interface adapts down to the width of a phone (the sidebar becomes a drawer).
    minWidth: 360,
    minHeight: 480,
    title: 'Marola',
    // No title bar: the window buttons sit over the top of the sidebar, and the bar of each screen drags the
    // window.
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 18, y: 20 },
    // Same color as the interface background, to avoid a white flash when opening in dark mode.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f0f12' : '#fafaf9',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      // The meeting continues with the window hidden: the microphone is captured in it.
      backgroundThrottling: false
    }
  })
  window.on('close', (event) => {
    if (quitting) return
    // Closing only hides: a meeting in progress keeps recording, and the app stays in the menu bar icon
    // (without the icon, in the Dock).
    event.preventDefault()
    window.hide()
    if (tray) app.dock?.hide()
  })
  // Record and stop requests (call alert, end of the call, menu bar icon) go to this page: if it crashes with
  // the window closed, nothing happens until someone opens the window. Load it again.
  window.webContents.on('render-process-gone', (_event, details) => {
    console.warn(`[marola] the window page crashed (${details.reason}): loading it again`)
    if (!window.isDestroyed()) loadInterface(window)
  })
  loadInterface(window)
  mainWindow = window
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
  })
  return window
}

// Full name of the macOS account: the first name goes in the greeting of the home screen, and the full one
// removes the user from the Teams tiles (accountName).
function userFullName(): Promise<string> {
  return new Promise((resolve) => {
    execFile('id', ['-F'], { timeout: 2_000 }, (error, stdout) => {
      resolve((error ? '' : stdout.trim()) || os.userInfo().username)
    })
  })
}

// The interface (renderer); with `hash`, another screen of the same bundle, like the call alert.
function loadInterface(window: BrowserWindow, hash = ''): void {
  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL + (hash ? `#${hash}` : ''))
  } else {
    void window.loadFile(path.join(__dirname, '../renderer/index.html'), { hash })
  }
}

// Note templates and folders.
function registerLibraryIpc(): void {
  const templatesChanged = (): void => broadcast('marola:templates-updated', store.listTemplates())
  ipcMain.handle('marola:templates-list', () => store.listTemplates())
  ipcMain.handle('marola:template-save', (_event, input: unknown) => {
    const saved = store.saveTemplate(cleanTemplateInput(input))
    templatesChanged()
    return saved
  })
  ipcMain.handle('marola:template-restore', (_event, id: unknown) => {
    store.restoreTemplate(String(id))
    templatesChanged()
  })
  ipcMain.handle('marola:template-delete', (_event, id: unknown) => {
    store.deleteTemplate(String(id))
    templatesChanged()
  })
  ipcMain.handle('marola:folders-list', () => store.listFolders())
  ipcMain.handle('marola:folder-create', (_event, input: unknown) => store.createFolder(cleanFolderInput(input)))
  ipcMain.handle('marola:folder-update', (_event, id: unknown, input: unknown) =>
    store.updateFolder(folderId(id), cleanFolderInput(input))
  )
  ipcMain.handle('marola:folder-delete', (_event, id: unknown) => {
    store.deleteFolder(folderId(id))
    tasksChanged()
  })
  ipcMain.handle('marola:folder-for', (_event, context: unknown) => {
    const cleaned = cleanFolderContext(context)
    const choice = folderFor(cleaned, store.listFolders(), store.folderHistory())
    const folder = choice && store.listFolders().find((item) => item.id === choice.folderId)
    console.log(
      `[marola] folder from context (${cleaned.account ?? 'no account'}, ${cleaned.domains[0] ?? 'no domain'}, ` +
        `${cleaned.participants.length} people): ${folder ? `${folder.name}, ${choice.reason}` : 'none'}`
    )
    return choice
  })
  ipcMain.handle('marola:folder-suggestion', (_event, id: unknown, accept: unknown) => {
    if (accept === true) store.acceptSuggestedFolder(meetingId(id))
    else store.dismissSuggestedFolder(meetingId(id))
    tasksChanged()
  })
  ipcMain.handle('marola:tasks-list', (_event, filter: unknown) => store.listTasks(cleanTaskFilter(filter)))
  ipcMain.handle('marola:tasks-open-count', () => store.openTaskCount('mine'))
  ipcMain.handle('marola:task-update', (_event, id: unknown, changes: unknown) => {
    if (typeof id !== 'number' || !Number.isInteger(id)) throw new Error(t('Invalid task id'))
    const task = store.updateTask(id, cleanTaskChanges(changes))
    tasksChanged()
    return task
  })
  ipcMain.handle('marola:tasks-update', (_event, ids: unknown, changes: unknown) => {
    if (!Array.isArray(ids) || ids.length > 1000 || !ids.every((id) => typeof id === 'number' && Number.isInteger(id))) {
      throw new Error(t('Invalid task ids'))
    }
    const tasks = store.updateTasks(ids, cleanTaskChanges(changes))
    tasksChanged()
    return tasks
  })
  ipcMain.handle('marola:task-create', (_event, input: unknown) => {
    const task = cleanNewTask(input)
    // With its own message, instead of the foreign key error from the database.
    if (typeof task.meetingId === 'number' && !store.hasMeeting(task.meetingId)) {
      throw new Error(t('Meeting {id} not found.', { id: task.meetingId }))
    }
    const created = store.createTask({ ...task, folderId: cleanFolder(task.folderId) })
    tasksChanged()
    return created
  })
}

// Tasks changed from here (changes made through MCP are picked up when the window gains focus).
function tasksChanged(): void {
  broadcast('marola:tasks-updated', null)
}

function broadcast(channel: string, value: unknown): void {
  if (mainWindow) sendTo(mainWindow.webContents, channel, value)
}

// "Record" from the menu bar icon: brings up the window (opens it again if it was closed) and asks the
// interface to start recording, which is where the microphone is captured.
function showWindow(): BrowserWindow {
  void app.dock?.show()
  const window = mainWindow ?? createWindow()
  // The page takes the window focus before the window appears. Otherwise macOS picks the focus when showing
  // the window again, and Chromium puts it on the first button of the screen (the logo), with the ring.
  window.webContents.focus()
  window.show()
  window.focus()
  app.focus({ steal: true })
  return window
}

function requestRecording(request: RecordRequest): void {
  sendRecordRequest(showWindow(), request)
}

// "Record" on the call alert: records without showing the window, so the user stays in the call.
function recordQuietly(request: RecordRequest, app: string | null): void {
  endQuietStart()
  quietStart = { app, timer: setTimeout(() => quietStartFailed(`did not start within ${QUIET_START_MS / 1000} s`), QUIET_START_MS) }
  sendRecordRequest(mainWindow ?? createWindow(false), request)
}

function endQuietStart(): boolean {
  if (!quietStart) return false
  clearTimeout(quietStart.timer)
  quietStart = null
  return true
}

function quietStartFailed(reason: string): void {
  if (!endQuietStart()) return
  console.log(`[marola] recording from the call alert: ${reason}; showing the window`)
  showWindow()
}

function sendRecordRequest(window: BrowserWindow, request: RecordRequest): void {
  const send = (): void => sendTo(window.webContents, 'marola:record-request', request)
  if (window.webContents.isLoading()) window.webContents.once('did-finish-load', send)
  else send()
}

function setTrayVisible(visible: boolean): void {
  if (visible && !tray) {
    tray = new MarolaTray({
      open: () => void showWindow(),
      // With the calendar, records with the title and guests of the current event.
      startMeeting: () =>
        requestRecording(recordRequest({ app: null, event: currentEvent(callAlerts?.getCalendar().events ?? [], Date.now()) })),
      stopMeeting: () => broadcast('marola:stop-request', null),
      copyLastDictation: () => {
        const [last] = store.listDictations(1)
        if (last) clipboard.writeText(last.text)
      },
      quit: () => app.quit()
    })
    updateTray()
  } else if (!visible && tray) {
    tray.destroy()
    tray = null
    // Without the icon, the Dock is the way back to the window.
    void app.dock?.show()
  }
  updateAppMenu()
}

function updateAppMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate(appMenu(tray !== null, { closeWindow: () => mainWindow?.close() })))
}

function updateTray(): void {
  tray?.update({
    recording: meeting !== null,
    eventTitle: currentEvent(callAlerts?.getCalendar().events ?? [], Date.now())?.title || null,
    hasDictation: store.listDictations(1).length > 0
  })
}

function stopSwitchCheck(): void {
  if (switchCheck) clearInterval(switchCheck)
  switchCheck = null
}

// The microphone went away at `leftAt` and came back. Another call: the recording moves to it. The same one:
// nothing. Without the tiles to decide (desktop app, or tile reading turned off), the alert asks.
function checkCallSwitch(leftAt: number): void {
  stopSwitchCheck()
  const current = meeting
  if (!current) return
  const samples = current.samples
  if (!samples) {
    console.log('[marola] the microphone is back, with no call tiles: asking whether it is another call')
    askCallSwitch()
    return
  }
  const leftSec = (leftAt - performance.timeOrigin - current.startedAt) / 1000
  const deadline = Date.now() + CALL_SWITCH_MS
  const check = (): void => {
    if (meeting !== current) return stopSwitchCheck()
    const { verdict, reason } = compareCalls(samples, leftSec)
    if (verdict === 'different') {
      stopSwitchCheck()
      switchCall(reason)
    } else if (Date.now() >= deadline) {
      stopSwitchCheck()
      console.log(`[marola] the microphone is back: ${verdict === 'same' ? 'same call' : 'cannot tell whether it is another call'} (${reason})`)
      if (verdict === 'unknown') askCallSwitch()
    }
  }
  switchCheck = setInterval(check, 1_000)
  check()
}

function meetingTitle(id: number): string | undefined {
  const detail = store.getMeeting(id)
  return detail.notes?.title ?? detail.title ?? undefined
}

// The recording moves to the new call: the screen stops the previous meeting (which generates its notes) and
// starts another, with the calendar event that matches the new call or, without one, the name and people of
// the call. The window does not appear, to leave the focus on the call.
function switchCall(reason: string): void {
  if (!meeting) return
  console.log(`[marola] another call (${reason}): splitting the recording`)
  pendingSwitch = { previousTitle: meetingTitle(meeting.id), at: Date.now() }
  broadcast('marola:switch-request', nextCallRequest(meeting.samples))
}

function askCallSwitch(): void {
  if (!meeting) return
  callPopup?.show({ app: null, event: null, kind: 'ask-switch', meetingId: meeting.id, previousTitle: meetingTitle(meeting.id) })
}

function nextCallRequest(samples: MeetSample[] | null): RecordRequest {
  const snapshot = [...(samples ?? [])].reverse().find((sample) => sample.snapshot)?.snapshot ?? null
  const identity = snapshot ? callIdentity(snapshot) : null
  const call = snapshot && identity ? { url: snapshot.url ?? null, title: identity.name, participants: identity.people } : null
  // Without the rule of having started together with the recording (`startedAt` 0): only the link, the title
  // or the guests tell that an event is the new call, and not the one that started a while ago.
  const [best] = rankCallEvents(callAlerts?.getCalendar().events ?? [], { now: Date.now(), startedAt: 0, call })
  if (best?.likely) return recordRequest({ app: null, event: best.event })
  return { title: identity?.name ?? '', participants: identity?.people.join(', ') ?? '', event: null }
}

function startCallAlerts(): void {
  const popup = new CallPopup(path.join(__dirname, '../preload/index.js'), loadInterface)
  callPopup = popup
  if (store.getSettings().callAlerts) popup.prepare()
  // The alert window asks for the current alert when it opens and answers through here.
  ipcMain.handle('marola:call-alert-current', () => popup.current())
  ipcMain.handle('marola:call-alert-answer', (_event, action: unknown, id: unknown) => {
    const alert = popup.current()
    // The answer to an alert that is already gone (its countdown ended later) does not count for the current
    // one.
    if (!alert || (typeof id === 'number' && id !== alert.id)) return
    console.log(`[marola] call alert answered: ${String(action)}`)
    popup.hide()
    if (action === 'record') recordQuietly(recordRequest(alert), alert.app)
    // "Open" on the recording confirmation.
    else if (action === 'open') showWindow()
    // Call switch: "Don't record this one" deletes the meeting of the new call; "Split into a new meeting"
    // switches now.
    else if (action === 'discard' && alert.meetingId !== undefined) broadcast('marola:discard-request', alert.meetingId)
    else if (action === 'split' && alert.meetingId === meeting?.id) switchCall('by the user')
    else if (alert.kind === 'ask-switch') console.log('[marola] call switch: staying in the same meeting')
  })
  callAlerts = new CallAlerts({
    isRecording: () => meeting !== null || starting,
    enabled: () => store.getSettings().callAlerts,
    onAlert: (alert) => popup.show(alert),
    onMicApps: (apps) => {
      console.log(`[marola] using the microphone: ${apps.map((app) => app.name).join(', ') || 'no call app'}`)
      popup.micApps(apps)
      if (meeting) callEnd.update(apps)
    },
    onCalendar: (state) => {
      broadcast('marola:calendar-updated', state)
      updateTray()
    }
  })
  callAlerts.start()
  // When the user comes back to the app, the calendar may have changed (without reading it on every click).
  app.on('browser-window-focus', () => void callAlerts?.refreshCalendar(FOCUS_CALENDAR_MAX_AGE_MS))
}

app.on('second-instance', () => void showWindow())

app.whenReady().then(() => {
  if (!primaryInstance) return
  // Outside the packaged app (npm run dev, tests), the Dock would show the Electron icon.
  if (!isPackaged) app.dock?.setIcon(appIcon)
  mkdirSync(dataDir, { recursive: true })
  logToFile(path.join(dataDir, 'marola.log'))
  // WAVs left over from an interrupted meeting (the app crashed before diarization).
  rmSync(path.join(dataDir, 'tmp'), { recursive: true, force: true })
  store = new MeetingStore(path.join(dataDir, 'marola.db'))
  applyLanguage()
  const interrupted = store.closeInterrupted()
  if (interrupted > 0) console.log(`[marola] ${interrupted} interrupted meetings were closed`)
  void userFullName().then((name) => (accountName = name))
  registerMeetingIpc()
  registerSettingsIpc()
  registerLanguageIpc()
  registerAiIpc()
  registerChatIpc()
  registerLibraryIpc()
  try {
    loginItem.refresh()
  } catch (error) {
    console.warn('[marola] login item:', error instanceof Error ? error.message : error)
  }
  createWindow(!openedHidden)
  startCallAlerts()
  setTrayVisible(store.getSettings().trayIcon)
  // Opened by the login item, it stays only in the menu bar, as after closing the window. Without the menu
  // bar icon, the Dock is the way to the window.
  if (openedHidden && tray) app.dock?.hide()
  // After the window opens, so as not to compete with it for the app startup.
  setTimeout(() => {
    prewarm()
    startDictation()
  }, 1500)
  // Click on the Dock icon.
  app.on('activate', () => void showWindow())
})

app.on('before-quit', () => {
  quitting = true
  callEnd.end()
  meetWatcher?.stop()
  stopSystemAudio()
  callAlerts?.stop()
  dictation?.stop()
  warmWorker.discard()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

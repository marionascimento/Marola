import type { AppCategory, DictationStyles } from './dictation-format'
import type { DictationKey } from './dictation-keys'
import type { FolderChoice, FolderContext } from './folder-match'
import type { Folder, FolderInput } from './folders'
import type { LanguageSetting, Locale } from './i18n'
import type { TemplateInfo, TemplateInput } from './templates'

export interface TranscriptSegment {
  startSec: number
  endSec: number
  text: string
}

// Audio channel of the meeting: the microphone is "You"; the system audio is the other people on
// the call.
export type AudioChannel = 'mic' | 'system'

export interface SegmentEvent {
  channel: AudioChannel
  segment: TranscriptSegment
}

export interface StoredSegment extends TranscriptSegment {
  channel: AudioChannel
  // Participant in the system channel ("1", "2"...), set by diarization.
  speaker?: string | null
}

// Provisional text of whoever is still speaking; replaced by the final segment when the speech
// ends.
export interface PartialSegment {
  startSec: number
  text: string
}

export interface PartialEvent {
  channel: AudioChannel
  // null when nobody is speaking on that channel.
  partial: PartialSegment | null
}

export interface MeetingOptions {
  // Also capture the system audio (done in the main process by marola-audio-tap).
  systemAudio: boolean
  // Title from the calendar; the notes keep it.
  title?: string
  // Names of the participants, separated by commas; they help the AI fix names the speech
  // recognition got wrong.
  participants?: string
  // Note template (shared/templates.ts).
  template?: string
  // Calendar event the meeting came from.
  origin?: EventOrigin | null
  // Folder of the meeting; without one, it only shows in Home.
  folderId?: number | null
}

export interface ActionItem {
  task: string
  // 'You' when it belongs to the owner of the notes; null when the conversation does not say.
  owner: string | null
  // As said in the meeting ("by Wednesday", "tomorrow"); null when there is none.
  due: string | null
  // The due date as 'YYYY-MM-DD', counted from the day of the meeting; null without one or in old
  // notes.
  dueDate?: string | null
}

// List of the task: mine (the owner is 'You'), to follow up on (someone else's) or to triage (the
// meeting did not say whose it is).
export type TaskKind = 'mine' | 'follow' | 'triage'

export type TaskStatus = 'open' | 'done' | 'dropped'

// A task: from the notes of a meeting or created by hand.
export interface Task {
  id: number
  text: string
  owner: string | null
  kind: TaskKind
  // As said ("by Wednesday"); null when there is none.
  dueText: string | null
  // 'YYYY-MM-DD'; null without a due date.
  dueDate: string | null
  status: TaskStatus
  // Meeting it came from; null for those created outside a meeting.
  meetingId: number | null
  meetingTitle: string | null
  meetingStartedAt: number | null
  // The folder of the meeting or, for tasks created outside one, the folder of the task itself.
  folderId: number | null
  createdAt: number
  doneAt: number | null
}

// Task filter; missing fields do not filter. `folderId` null means tasks without a folder, and
// `status` defaults to the open ones.
export interface TaskFilter {
  folderId?: number | null
  meetingId?: number
  kind?: TaskKind
  status?: TaskStatus | 'all'
}

// Changes to a task; only the fields present change. Changing the owner without giving the list
// recomputes the list from the owner.
export interface TaskChanges {
  text?: string
  owner?: string | null
  kind?: TaskKind
  dueDate?: string | null
  status?: TaskStatus
}

export interface NewTask {
  text: string
  kind: TaskKind
  owner?: string | null
  dueDate?: string | null
  // Linked to a meeting, or on its own in a folder (or in none).
  meetingId?: number | null
  folderId?: number | null
}

// A key point. `mine` marks what came from the notes taken during the meeting; the AI took the rest
// from the transcript.
export interface NotesPoint {
  text: string
  mine: boolean
}

// A topic of the meeting (or a section of the note template) and its points.
export interface NotesSection {
  heading: string
  points: NotesPoint[]
}

export interface MeetingNotes {
  title: string
  // One to three sentences with the essentials.
  summary: string
  sections: NotesSection[]
  decisions: string[]
  actionItems: ActionItem[]
}

export interface MeetingSummary {
  id: number
  title: string | null
  startedAt: number
  endedAt: number | null
  participants: string | null
  folderId: number | null
  // Folder the summary suggested for a meeting without one; null without a suggestion.
  suggestedFolderId: number | null
  hasNotes: boolean
  // Excerpt that matched the search, with the term in square brackets.
  match?: string
}

export interface MeetingDetail {
  id: number
  title: string | null
  participants: string | null
  // Names given to the identified participants: {"1": "Ana"}.
  speakerNames: Record<string, string>
  startedAt: number
  endedAt: number | null
  template: string
  folderId: number | null
  // Folder the summary suggested, while the meeting has none; null without a suggestion.
  suggestedFolderId: number | null
  // What the person wrote down during the meeting, as free text.
  myNotes: string
  notes: MeetingNotes | null
  notesError: string | null
  segments: StoredSegment[]
}

// Manual changes; only the fields present change.
export interface MeetingChanges {
  title?: string
  participants?: string | null
  speakerNames?: Record<string, string>
  template?: string
  myNotes?: string
  notes?: MeetingNotes
  // null removes it from the folder.
  folderId?: number | null
  // The meeting was given a calendar event during the recording.
  origin?: EventOrigin
}

// What the chat is about: one meeting (id), the meetings of a folder, or all of them (null).
export type ChatTarget = number | { folderId: number } | null

// A chat message about a meeting (or about all of them).
export interface ChatMessage {
  id: number
  role: 'user' | 'assistant'
  text: string
  createdAt: number
}

// Answer being written: the text accumulated so far. `key` says which chat it belongs to (chatKey
// in shared/chat-context.ts).
export interface ChatDelta {
  key: string
  text: string
}

// A guest of a calendar event; `me` is the owner of the calendar.
export interface CalendarPerson {
  name: string
  email: string
  me: boolean
}

// Event from the macOS Calendar app (native/desktop, marola-calendar).
export interface CalendarEvent {
  id: string
  title: string
  // Milliseconds since 1970.
  start: number
  end: number
  calendar: string
  // Calendar account ("Acme", "Personal Google"); the calendar itself is often just called
  // "Calendar" in all of them. Helps choose the folder of the meeting (shared/folder-match.ts).
  account?: string
  // Teams, Zoom, Meet or Webex link found in the event.
  callLink: string | null
  attendees: CalendarPerson[]
  // The person declined the invitation (Outlook's "Following:" is also a decline).
  declined?: boolean
}

// notDetermined: not asked yet; unavailable: the executable is missing (outside macOS).
export type CalendarStatus = 'authorized' | 'notDetermined' | 'denied' | 'restricted' | 'writeOnly' | 'unavailable'

export interface CalendarState {
  status: CalendarStatus
  // Events from now until the end of the next day, without the all-day ones.
  events: CalendarEvent[]
}

// App using the microphone right now (native/desktop, marola-call-watch).
export interface MicApp {
  bundleId: string
  name: string
  pid: number
}

// A call seems to have started: an app opened the microphone, or a calendar event began.
export interface CallAlert {
  // Number of the alert (src/main/call-popup.ts): an answer to an alert that is already gone does
  // not apply to the current one.
  id?: number
  app: string | null
  // Bundle id of the app that opened the microphone (microphone alerts): the alert stays on screen
  // until it is answered or that app releases the microphone. Without it (calendar event), it goes
  // away by itself after 20 s.
  appId?: string
  event: CalendarEvent | null
  // Without `kind`, the call alert. 'recording' confirms its "Record" button, which records without
  // showing the window (`meetingId`, `title`, empty without an event). When the call changes during
  // the recording (src/shared/call-switch.ts): 'switched', the recording moved to the new call
  // (`meetingId`, `title`); 'ask-switch', the microphone was released and taken again and there is
  // no way to tell whether it is another call (`meetingId` is the previous one).
  kind?: 'recording' | 'switched' | 'ask-switch'
  meetingId?: number
  title?: string
  previousTitle?: string
}

export type CallAlertAction = 'record' | 'open' | 'dismiss' | 'discard' | 'split'

// Request to start recording with a title and participants (from the call alert or the calendar).
export interface RecordRequest {
  title: string
  participants: string
  // The calendar event, when the recording comes from one.
  event?: CalendarEvent | null
}

// Where the meeting came from, when it is given a calendar event: stored to choose the folder of
// the next ones from what the person did with the previous ones.
export interface EventOrigin {
  account: string | null
  domains: string[]
}

// What the Meet tiles say during the recording; the screen fills in the title and participants when
// they are empty.
export interface MeetDetails {
  // Meeting title to fill in the recording's (Meet only; null for a room code).
  title: string | null
  // Tab title as is ("Calendar | Daily | Microsoft Teams"), to find the event.
  pageTitle: string | null
  participants: string
  // Address of the call page, to find the calendar event with the same link.
  url: string | null
}

// Dictation in any app (hold the shortcut key and speak).
export interface DictationSettings {
  enabled: boolean
  key: DictationKey
  // One line per term ("Coolify") or replacement ("tia go → Tiago");
  // src/shared/dictation-dictionary.ts.
  dictionary: string
  styles: DictationStyles
  // Names and terms in the text of the focused app fix the spelling of the dictation.
  screenContext: boolean
  // A word the person corrects in the pasted text goes into the dictionary.
  autoLearn: boolean
  // Short sound on start and on finish.
  sounds: boolean
  // Mutes the Mac while dictating (not while a meeting is being recorded).
  muteAudio: boolean
}

export type DictationChanges = Partial<DictationSettings>

// For the settings screen: whether dictation is listening to the key, and what may get in the way.
export interface DictationStatus {
  listening: boolean
  // Without the Accessibility permission, the key is not listened to.
  accessibility: boolean
  // What the 🌐 key does in macOS (0 nothing, 1 switch the keyboard input source, 2 emoji, 3 macOS
  // dictation; null: the system default).
  fnUsage: number | null
  // Handy, when open, also listens to fn and would paste the same text.
  handy: boolean
  error: string | null
}

// A dictation in the history: pasted into the app, or left on the clipboard when pasting was not
// possible.
export interface DictationEntry {
  id: number
  createdAt: number
  appName: string | null
  category: AppCategory
  text: string
  status: 'pasted' | 'copied'
}

// What the dictation pill shows. `prepare` opens the microphone with the pill still hidden (a
// dictation only counts after the key is held for 300 ms); `idle` closes the microphone and hides
// it.
export type DictationPillState =
  | { phase: 'prepare' }
  | { phase: 'listening'; handsFree: boolean; text: string }
  | { phase: 'processing' }
  | { phase: 'copied'; text: string }
  | { phase: 'empty' }
  | { phase: 'error'; message: string }
  // Words added to the dictionary from the person's correction.
  | { phase: 'learned'; words: string[] }
  | { phase: 'idle' }

// A Claude Code configuration directory (~/.claude, ~/.claude-work...) and the account logged in to
// it.
export interface ClaudeAccount {
  configDir: string
  label: string
  loggedIn: boolean
  email: string | null
  organization: string | null
  plan: string | null
}

// The transcription model of an engine on this computer. Sizes in bytes; `error` is why the last download failed.
export interface ModelState {
  engine: TranscriptionEngine
  // 'preparing': downloaded, and being compiled for the Neural Engine.
  status: 'missing' | 'downloading' | 'preparing' | 'ready'
  received: number
  total: number
  error: string | null
}

// Transcription engine: FluidAudio's Parakeet Ultra on the Neural Engine (default) or Parakeet V3
// through sherpa-onnx on the CPU (with vocabulary and a Portuguese fallback).
export type TranscriptionEngine = 'ultra' | 'sherpa'

// What writes the notes and answers questions: the CLIs use the login the person already has
// (Claude or ChatGPT subscription); the others use an API key.
export const AI_PROVIDERS = ['claude-code', 'codex', 'anthropic', 'openai'] as const
export type AiProviderId = (typeof AI_PROVIDERS)[number]
export type AiKeyProvider = 'anthropic' | 'openai'

export interface AiSettings {
  provider: AiProviderId
  // Model typed by the person for each provider; without one, the provider's default.
  // Claude Code uses `claudeModel` instead.
  models: Partial<Record<AiProviderId, string>>
  // Any OpenAI-compatible server (Ollama, LM Studio, OpenRouter...); null = api.openai.com.
  openaiBaseUrl: string | null
  // Whether a key is saved. The key itself never reaches the renderer.
  keys: Record<AiKeyProvider, boolean>
}

export interface AiChanges {
  provider?: AiProviderId
  model?: { provider: AiProviderId; model: string | null }
  openaiBaseUrl?: string | null
}

// Language of the notes: the one spoken in the meeting, or always the same one.
export type NotesLanguage = 'meeting' | Locale

export interface Settings {
  // Language of the interface.
  language: LanguageSetting
  notesLanguage: NotesLanguage
  ai: AiSettings
  engine: TranscriptionEngine
  // Claude configuration directory used for the notes; null = automatic.
  claudeConfigDir: string | null
  // Terms and names that keep coming up in meetings ("pull request, Azure Boards"), separated by
  // commas or line breaks. They become transcription hotwords, along with the participants.
  vocabulary: string
  // Claude model for the notes and questions; null = the account's default.
  claudeModel: ClaudeModel | null
  // Alert when a call starts (microphone opened by another app, or a calendar event).
  callAlerts: boolean
  // Icon in the macOS menu bar; with it, closing the window leaves the app only there.
  trayIcon: boolean
  // Stop recording (and generate the notes) when the call app releases the microphone.
  autoStop: boolean
  // Read the Meet tiles in the browser to name whoever is speaking.
  meetNames: boolean
  dictation: DictationSettings
}

// Aliases the claude CLI accepts in --model.
export type ClaudeModel = 'opus' | 'sonnet'

// API the preload exposes to the interface as `window.marola`.
export interface MarolaApi {
  // Language of the Mac, for the 'system' option.
  systemLocale: string
  setLanguage(language: LanguageSetting): Promise<void>
  onLanguageChanged(listener: (language: LanguageSetting) => void): () => void
  setNotesLanguage(language: NotesLanguage): Promise<void>
  setAi(changes: AiChanges): Promise<void>
  // null deletes the saved key.
  setAiKey(provider: AiKeyProvider, key: string | null): Promise<void>
  // One short request to the chosen provider; rejects with the reason when it does not answer.
  testAi(): Promise<void>
  // Returns the id of the meeting saved in the database.
  startMeeting(options: MeetingOptions): Promise<number>
  // "Continue" on a finished meeting (the call dropped and the person came back): records into it
  // again, after what was already transcribed. Returns where the recording starts on the meeting's
  // timeline, in seconds.
  continueMeeting(id: number, options: MeetingOptions): Promise<number>
  // Mono float32 PCM at 16 kHz, in blocks of ~100 ms.
  sendMicAudio(samples: Float32Array): void
  // The microphone was reopened in the middle of the meeting; comes before its first block.
  micReopened(label: string, reason: string): void
  // Null when nothing was transcribed (the meeting is discarded). `changed`: the meeting has
  // something new to summarize; a continued one with no new speech goes back to what it was, with
  // its previous notes.
  // Only from the hidden page that captures the system audio on Windows.
  sendSystemAudio(samples: Float32Array): void
  systemAudioEnded(reason: string): void
  stopMeeting(): Promise<{ id: number; changed: boolean } | null>
  onSegment(listener: (event: SegmentEvent) => void): () => void
  onPartial(listener: (event: PartialEvent) => void): () => void
  onMeetingError(listener: (message: string) => void): () => void
  // RMS volume of each system audio block, for the meter.
  onSystemLevel(listener: (level: number) => void): () => void
  onSystemAudioError(listener: (message: string) => void): () => void
  // The meeting changed in the database (diarization finished, for example).
  onMeetingUpdated(listener: (id: number) => void): () => void

  // With `folderId`, only the meetings in that folder.
  listMeetings(query?: string, folderId?: number): Promise<MeetingSummary[]>
  getMeeting(id: number): Promise<MeetingDetail>
  deleteMeeting(id: number): Promise<void>
  generateNotes(id: number): Promise<MeetingNotes>
  updateMeeting(id: number, changes: MeetingChanges): Promise<void>
  // Copies the notes to the clipboard as Markdown.
  copyMeetingMarkdown(id: number): Promise<void>

  listClaudeAccounts(): Promise<ClaudeAccount[]>
  getSettings(): Promise<Settings>
  // First name of the macOS account, for the greeting.
  getUserName(): Promise<string>
  setClaudeConfigDir(configDir: string | null): Promise<void>
  setVocabulary(vocabulary: string): Promise<void>
  setEngine(engine: TranscriptionEngine): Promise<void>
  // The model of the chosen engine. downloadModel resolves as soon as the download starts.
  getModelState(): Promise<ModelState>
  downloadModel(): Promise<void>
  cancelModelDownload(): Promise<void>
  onModelState(listener: (state: ModelState) => void): () => void
  setClaudeModel(model: ClaudeModel | null): Promise<void>

  // Questions to the AI about a meeting, a folder or everything (ChatTarget).
  listChat(target: ChatTarget): Promise<ChatMessage[]>
  // Returns the final answer; while it is being written, onChatDelta events arrive.
  askChat(target: ChatTarget, question: string): Promise<ChatMessage>
  cancelChat(target: ChatTarget): Promise<void>
  clearChat(target: ChatTarget): Promise<void>
  onChatDelta(listener: (delta: ChatDelta) => void): () => void

  // Note templates: the built-in ones (editable, can be restored) and the person's own.
  listTemplates(): Promise<TemplateInfo[]>
  saveTemplate(template: TemplateInput): Promise<TemplateInfo>
  restoreTemplate(id: string): Promise<void>
  deleteTemplate(id: string): Promise<void>
  onTemplatesUpdated(listener: (templates: TemplateInfo[]) => void): () => void

  // Folders; deleting a folder does not delete its meetings.
  listFolders(): Promise<Folder[]>
  createFolder(folder: FolderInput): Promise<Folder>
  updateFolder(id: number, folder: FolderInput): Promise<void>
  deleteFolder(id: number): Promise<void>
  // Accepts (moves the meeting to the folder) or ignores the folder the summary suggested.
  answerFolderSuggestion(meetingId: number, accept: boolean): Promise<void>
  // Folder from the context of the meeting (calendar, emails, who is on the call and the history).
  folderFor(context: FolderContext): Promise<FolderChoice | null>

  // Tasks: those from the notes and those created by hand, with a status.
  listTasks(filter?: TaskFilter): Promise<Task[]>
  updateTask(id: number, changes: TaskChanges): Promise<Task>
  // The same change to several tasks (complete in bulk and undo), in one transaction.
  updateTasks(ids: number[], changes: TaskChanges): Promise<Task[]>
  createTask(task: NewTask): Promise<Task>
  // Open tasks in the "Mine" list.
  openTaskCount(): Promise<number>
  // The tasks changed (notes generated, one checked, one created).
  onTasksUpdated(listener: () => void): () => void

  getCalendar(): Promise<CalendarState>
  // Asks for calendar access (macOS shows the prompt the first time).
  connectCalendar(): Promise<CalendarState>
  onCalendarUpdated(listener: (state: CalendarState) => void): () => void
  setCallAlerts(enabled: boolean): Promise<void>
  // null: the alert is gone (the window was hidden).
  onCallAlert(listener: (alert: CallAlert | null) => void): () => void
  // Floating alert window: the alert on display and the answer ("Record" or "Not now").
  getCallAlert(): Promise<CallAlert | null>
  answerCallAlert(action: CallAlertAction, id?: number): Promise<void>
  // The call notification was clicked: start recording with this data.
  onRecordRequest(listener: (request: RecordRequest) => void): () => void
  // "Stop the meeting" in the menu bar icon, or the end of the call.
  onStopRequest(listener: () => void): () => void
  // The call changed during the recording: stop this one and record the new one with this request.
  onSwitchRequest(listener: (request: RecordRequest) => void): () => void
  // "Don't record this one" in the switch alert: stop and delete meeting `id`.
  onDiscardRequest(listener: (id: number) => void): () => void
  setTrayIcon(enabled: boolean): Promise<void>
  // Open Marola at login, only in the menu bar (src/main/platform).
  getOpenAtLogin(): Promise<boolean>
  setOpenAtLogin(enabled: boolean): Promise<void>

  setAutoStop(enabled: boolean): Promise<void>
  // The call ended: the recording stops at `stopAt` (Date.now()); null when the countdown was
  // canceled.
  onCallEnded(listener: (stopAt: number | null) => void): () => void
  // "Keep recording" during the countdown.
  keepRecording(): Promise<void>
  setMeetNames(enabled: boolean): Promise<void>
  // Whether macOS granted Marola the Accessibility permission (to read the Meet tiles).
  getMeetAccess(): Promise<boolean>
  // Shows the macOS prompt to grant the Accessibility permission.
  requestMeetAccess(): Promise<boolean>
  onMeetDetails(listener: (details: MeetDetails) => void): () => void
  // The person muted or unmuted on the call: while muted, the microphone is left out of the
  // meeting.
  onMicMuted(listener: (muted: boolean) => void): () => void

  // Dictation: settings, status, history and the pill window.
  setDictation(changes: DictationChanges): Promise<void>
  getDictationStatus(): Promise<DictationStatus>
  listDictations(): Promise<DictationEntry[]>
  deleteDictation(id: number): Promise<void>
  // A dictation finished or the status changed (the settings screen reloads).
  onDictationUpdated(listener: () => void): () => void
  onDictationPill(listener: (state: DictationPillState) => void): () => void
  // In the pill: play the sound for the start or end of the dictation.
  onDictationSound(listener: (sound: 'start' | 'stop') => void): () => void
  // In the pill: mono float32 PCM at 16 kHz from the microphone, in blocks of ~100 ms.
  sendDictationAudio(samples: Float32Array): void
  // The dictation microphone closed (all blocks were already sent), or failed to open.
  dictationMicClosed(error: string | null): void
}

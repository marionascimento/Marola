import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { MarolaApi } from '../shared/types'

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: T): void => listener(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: MarolaApi = {
  // Synchronous: the interface needs the language before its first render.
  systemLocale: ipcRenderer.sendSync('marola:system-locale') as string,
  setLanguage: (language) => ipcRenderer.invoke('marola:settings-language', language),
  onLanguageChanged: (listener) => subscribe('marola:language-changed', listener),
  setNotesLanguage: (language) => ipcRenderer.invoke('marola:settings-notes-language', language),
  setAi: (changes) => ipcRenderer.invoke('marola:settings-ai', changes),
  setAiKey: (provider, key) => ipcRenderer.invoke('marola:settings-ai-key', provider, key),
  testAi: () => ipcRenderer.invoke('marola:ai-test'),

  startMeeting: (options) => ipcRenderer.invoke('marola:meeting-start', options),
  continueMeeting: (id, options) => ipcRenderer.invoke('marola:meeting-continue', id, options),
  sendMicAudio: (samples) => ipcRenderer.send('marola:mic-audio', samples),
  micReopened: (label, reason) => ipcRenderer.send('marola:mic-reopened', label, reason),
  sendSystemAudio: (samples) => ipcRenderer.send('marola:system-audio', samples),
  systemAudioEnded: (reason) => ipcRenderer.send('marola:system-audio-ended', reason),
  stopMeeting: () => ipcRenderer.invoke('marola:meeting-stop'),
  onSegment: (listener) => subscribe('marola:segment', listener),
  onPartial: (listener) => subscribe('marola:partial', listener),
  onMeetingError: (listener) => subscribe('marola:meeting-error', listener),
  onSystemLevel: (listener) => subscribe('marola:system-level', listener),
  onSystemAudioError: (listener) => subscribe('marola:system-audio-error', listener),
  onMeetingUpdated: (listener) => subscribe('marola:meeting-updated', listener),

  listMeetings: (query, folderId) => ipcRenderer.invoke('marola:meetings-list', query, folderId),
  getMeeting: (id) => ipcRenderer.invoke('marola:meeting-get', id),
  deleteMeeting: (id) => ipcRenderer.invoke('marola:meeting-delete', id),
  generateNotes: (id) => ipcRenderer.invoke('marola:notes-generate', id),
  updateMeeting: (id, changes) => ipcRenderer.invoke('marola:meeting-update', id, changes),
  copyMeetingMarkdown: (id) => ipcRenderer.invoke('marola:meeting-markdown', id),

  listClaudeAccounts: () => ipcRenderer.invoke('marola:claude-accounts'),
  getSettings: () => ipcRenderer.invoke('marola:settings-get'),
  getUserName: () => ipcRenderer.invoke('marola:user-name'),
  setClaudeConfigDir: (configDir) => ipcRenderer.invoke('marola:settings-claude-dir', configDir),
  setVocabulary: (vocabulary) => ipcRenderer.invoke('marola:settings-vocabulary', vocabulary),
  setEngine: (engine) => ipcRenderer.invoke('marola:settings-engine', engine),
  setClaudeModel: (model) => ipcRenderer.invoke('marola:settings-claude-model', model),

  listChat: (meetingId) => ipcRenderer.invoke('marola:chat-list', meetingId),
  askChat: (meetingId, question) => ipcRenderer.invoke('marola:chat-ask', meetingId, question),
  cancelChat: (meetingId) => ipcRenderer.invoke('marola:chat-cancel', meetingId),
  clearChat: (meetingId) => ipcRenderer.invoke('marola:chat-clear', meetingId),
  onChatDelta: (listener) => subscribe('marola:chat-delta', listener),
  listTemplates: () => ipcRenderer.invoke('marola:templates-list'),
  saveTemplate: (template) => ipcRenderer.invoke('marola:template-save', template),
  restoreTemplate: (id) => ipcRenderer.invoke('marola:template-restore', id),
  deleteTemplate: (id) => ipcRenderer.invoke('marola:template-delete', id),
  onTemplatesUpdated: (listener) => subscribe('marola:templates-updated', listener),
  listFolders: () => ipcRenderer.invoke('marola:folders-list'),
  createFolder: (folder) => ipcRenderer.invoke('marola:folder-create', folder),
  updateFolder: (id, folder) => ipcRenderer.invoke('marola:folder-update', id, folder),
  deleteFolder: (id) => ipcRenderer.invoke('marola:folder-delete', id),
  answerFolderSuggestion: (meetingId, accept) => ipcRenderer.invoke('marola:folder-suggestion', meetingId, accept),
  folderFor: (context) => ipcRenderer.invoke('marola:folder-for', context),
  listTasks: (filter) => ipcRenderer.invoke('marola:tasks-list', filter),
  updateTask: (id, changes) => ipcRenderer.invoke('marola:task-update', id, changes),
  updateTasks: (ids, changes) => ipcRenderer.invoke('marola:tasks-update', ids, changes),
  createTask: (task) => ipcRenderer.invoke('marola:task-create', task),
  openTaskCount: () => ipcRenderer.invoke('marola:tasks-open-count'),
  onTasksUpdated: (listener) => subscribe('marola:tasks-updated', () => listener()),

  getCalendar: () => ipcRenderer.invoke('marola:calendar-get'),
  connectCalendar: () => ipcRenderer.invoke('marola:calendar-connect'),
  onCalendarUpdated: (listener) => subscribe('marola:calendar-updated', listener),
  setCallAlerts: (enabled) => ipcRenderer.invoke('marola:settings-call-alerts', enabled),
  onCallAlert: (listener) => subscribe('marola:call-alert', listener),
  getCallAlert: () => ipcRenderer.invoke('marola:call-alert-current'),
  answerCallAlert: (action, id) => ipcRenderer.invoke('marola:call-alert-answer', action, id),
  onRecordRequest: (listener) => subscribe('marola:record-request', listener),
  onStopRequest: (listener) => subscribe('marola:stop-request', () => listener()),
  onSwitchRequest: (listener) => subscribe('marola:switch-request', listener),
  onDiscardRequest: (listener) => subscribe('marola:discard-request', listener),
  setTrayIcon: (enabled) => ipcRenderer.invoke('marola:settings-tray', enabled),
  getOpenAtLogin: () => ipcRenderer.invoke('marola:open-at-login-get'),
  setOpenAtLogin: (enabled) => ipcRenderer.invoke('marola:open-at-login', enabled),
  setAutoStop: (enabled) => ipcRenderer.invoke('marola:settings-auto-stop', enabled),
  onCallEnded: (listener) => subscribe('marola:call-ended', listener),
  keepRecording: () => ipcRenderer.invoke('marola:keep-recording'),
  setMeetNames: (enabled) => ipcRenderer.invoke('marola:settings-meet-names', enabled),
  getMeetAccess: () => ipcRenderer.invoke('marola:meet-access'),
  requestMeetAccess: () => ipcRenderer.invoke('marola:meet-access-request'),
  onMeetDetails: (listener) => subscribe('marola:meet-details', listener),
  onMicMuted: (listener) => subscribe('marola:mic-muted', listener),

  setDictation: (changes) => ipcRenderer.invoke('marola:settings-dictation', changes),
  getDictationStatus: () => ipcRenderer.invoke('marola:dictation-status'),
  listDictations: () => ipcRenderer.invoke('marola:dictations-list'),
  deleteDictation: (id) => ipcRenderer.invoke('marola:dictation-delete', id),
  onDictationUpdated: (listener) => subscribe('marola:dictation-updated', () => listener()),
  onDictationPill: (listener) => subscribe('marola:dictation-pill', listener),
  onDictationSound: (listener) => subscribe('marola:dictation-sound', listener),
  sendDictationAudio: (samples) => ipcRenderer.send('marola:dictation-audio', samples),
  dictationMicClosed: (error) => ipcRenderer.send('marola:dictation-mic-closed', error)
}

contextBridge.exposeInMainWorld('marola', api)

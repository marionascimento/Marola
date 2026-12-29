import type { Folder } from './folders'
import { inLocale } from './i18n'
import { meetingMarkdown } from './markdown'
import { builtinTemplates, findTemplate, type NotesTemplate } from './templates'
import { aiTranscriptText } from './transcript-text'
import type { ChatMessage, ChatTarget, MeetingDetail } from './types'

// How many previous messages of the conversation go along with the new question.
const HISTORY_MESSAGES = 12

// Key of a conversation (answer in progress, text events): "all", "meeting:7" or "folder:3".
export function chatKey(target: ChatTarget): string {
  if (target === null) return 'all'
  return typeof target === 'number' ? `meeting:${target}` : `folder:${target.folderId}`
}

// A whole meeting, for the AI to answer about it: notes, the owner's own notes and the transcript.
// `templates` brings the person's templates, so the name of the template is right.
export function meetingContext(meeting: MeetingDetail, templates: readonly NotesTemplate[] = builtinTemplates()): string {
  return [
    '<meeting>',
    inLocale('en', () => meetingMarkdown(meeting)).trim(),
    `Note template: ${findTemplate(meeting.template, templates).name}`,
    meeting.myNotes.trim() && `Owner's notes:\n${meeting.myNotes.trim()}`,
    `Transcript:\n${aiTranscriptText(meeting.segments, meeting.speakerNames) || '(empty)'}`,
    '</meeting>'
  ]
    .filter(Boolean)
    .join('\n\n')
}

// Several meetings, only with notes (no transcript), from the most recent to the oldest: a lot fits,
// and it is enough for questions that span meetings.
export function meetingsContext(meetings: MeetingDetail[]): string {
  const items = meetings.map((meeting) =>
    [
      '<meeting>',
      inLocale('en', () => meetingMarkdown(meeting)).trim(),
      meeting.myNotes.trim() && `Owner's notes:\n${meeting.myNotes.trim()}`,
      '</meeting>'
    ]
      .filter(Boolean)
      .join('\n\n')
  )
  return ['<meetings>', ...(items.length > 0 ? items : ['(no saved meetings)']), '</meetings>'].join('\n\n')
}

// The meetings of a folder, with its name and description (what the folder is for).
export function folderContext(folder: Pick<Folder, 'name' | 'description'>, meetings: MeetingDetail[]): string {
  const about = folder.description.trim()
  return [`<folder name="${folder.name.replace(/"/g, "'")}">${about ? `\n${about}\n` : ''}</folder>`, meetingsContext(meetings)].join(
    '\n\n'
  )
}

// The message to the AI: the material, the conversation so far and the new question.
export function chatPrompt(material: string, history: ChatMessage[], question: string): string {
  const recent = history.slice(-HISTORY_MESSAGES)
  const conversation = recent.map((m) => `${m.role === 'user' ? 'Question' : 'Answer'}: ${m.text}`).join('\n\n')
  return [material, conversation && `<conversation>\n${conversation}\n</conversation>`, `Question: ${question.trim()}`]
    .filter(Boolean)
    .join('\n\n')
}

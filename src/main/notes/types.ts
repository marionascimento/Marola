import type { IdentifiedPerson } from '../../shared/speakers'
import type { NotesTemplate } from '../../shared/templates'
import type { MeetingNotes, NotesLanguage } from '../../shared/types'

export interface GeneratedNotes {
  notes: MeetingNotes
  // Who the conversation revealed, to name the participants of the meeting.
  people: IdentifiedPerson[]
  // Name of the folder (one of `NotesContext.folders`) that fits the meeting; null without a suggestion.
  folder: string | null
}

export interface NotesContext {
  // Names given by the person, to correct names the speech recognition got wrong.
  participants?: string | null
  // Names given to the participants separated by diarization: {"1": "Ana"}.
  speakerNames?: Record<string, string>
  // Note template already resolved (built-in, edited or the person's own); without it, General.
  template?: Pick<NotesTemplate, 'name' | 'context' | 'sections'>
  // What the owner wrote down during the meeting; it becomes the backbone of the notes.
  myNotes?: string
  // Title already set (from the calendar or edited by hand); the notes keep it.
  title?: string | null
  // Start of the meeting (Date.now()), for the AI to turn deadlines into dates ("by Wednesday").
  date?: number
  // The owner's folders, for the AI to suggest one; only sent when the meeting has no folder.
  folders?: { name: string; description: string }[]
  // Language the notes are written in; without it, the one spoken in the meeting.
  language?: NotesLanguage
}

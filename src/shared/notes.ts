import { t } from './i18n'
import type { MeetingNotes, NotesPoint, NotesSection } from './types'

// Enforces the format of the notes: the ones the AI returns, the ones edited by hand and the ones in
// the database. Old notes, from before sections existed, only had `topics`; they get no sections.
export function normalizeNotes(value: unknown): MeetingNotes {
  const notes = value as Partial<Record<keyof MeetingNotes, unknown>> | null
  if (!notes || typeof notes.title !== 'string' || typeof notes.summary !== 'string') {
    throw new Error(t('The notes have no title or summary.'))
  }
  const strings = (list: unknown): string[] =>
    Array.isArray(list)
      ? list.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim())
      : []
  const records = (list: unknown): Record<string, unknown>[] =>
    Array.isArray(list) ? list.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object') : []
  const sections: NotesSection[] = records(notes.sections)
    .filter((section) => typeof section.heading === 'string')
    .map((section) => ({
      heading: (section.heading as string).trim(),
      points: records(section.points)
        .filter((point) => typeof point.text === 'string' && point.text.trim() !== '')
        .map((point) => ({ text: (point.text as string).trim(), mine: point.mine === true }))
    }))
    .filter((section) => section.heading !== '' || section.points.length > 0)
  return {
    title: notes.title.trim(),
    summary: notes.summary.trim(),
    sections,
    decisions: strings(notes.decisions),
    actionItems: records(notes.actionItems)
      .filter((item) => typeof item.task === 'string' && item.task.trim() !== '')
      .map((item) => ({
        task: (item.task as string).trim(),
        owner: typeof item.owner === 'string' && item.owner.trim() ? item.owner.trim() : null,
        due: typeof item.due === 'string' && item.due.trim() ? item.due.trim() : null,
        ...(typeof item.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate) ? { dueDate: item.dueDate } : {})
      }))
  }
}

// Sections as text to edit by hand: "## Heading" and one "- point" per line.
export function sectionsToText(sections: NotesSection[]): string {
  return sections
    .map((section) => [`## ${section.heading}`, ...section.points.map((point) => `- ${point.text}`)].join('\n'))
    .join('\n\n')
}

// The way back. A point still identical to one that came from the person's notes stays marked as
// theirs; text before the first heading gets no heading.
export function textToSections(text: string, previous: NotesSection[] = []): NotesSection[] {
  const mine = new Set(previous.flatMap((section) => section.points.filter((p) => p.mine).map((p) => p.text)))
  const sections: NotesSection[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    if (heading) {
      sections.push({ heading: heading[1].trim(), points: [] })
      continue
    }
    if (sections.length === 0) sections.push({ heading: '', points: [] })
    const pointText = line.replace(/^[-*•]\s*/, '')
    const point: NotesPoint = { text: pointText, mine: mine.has(pointText) }
    sections[sections.length - 1].points.push(point)
  }
  return sections.filter((section) => section.heading !== '' || section.points.length > 0)
}

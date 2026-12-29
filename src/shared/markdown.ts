import { getLocale, t } from './i18n'
import { displayOwner } from './tasks'
import type { MeetingDetail } from './types'

// The notes of a meeting as Markdown, to paste into a chat, an e-mail or a wiki.
export function meetingMarkdown(meeting: MeetingDetail): string {
  const notes = meeting.notes
  const title = notes?.title ?? meeting.title ?? t('Untitled meeting')
  const when = new Date(meeting.startedAt).toLocaleString(getLocale(), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
  const lines = [`# ${title}`, '', when]
  if (meeting.participants) lines.push(t('Participants: {names}', { names: meeting.participants }))
  if (!notes) return [...lines, '', `_${t('No notes.')}_`, ''].join('\n')

  lines.push('', notes.summary)
  for (const section of notes.sections) {
    lines.push('', `## ${section.heading || t('Other points')}`, '', ...section.points.map((point) => `- ${point.text}`))
  }
  if (notes.decisions.length > 0) {
    lines.push('', `## ${t('Decisions')}`, '', ...notes.decisions.map((decision) => `- ${decision}`))
  }
  if (notes.actionItems.length > 0) {
    lines.push(
      '',
      `## ${t('Next steps')}`,
      '',
      ...notes.actionItems.map((item) => {
        const details = [displayOwner(item.owner), item.due].filter(Boolean).join(', ')
        return `- [ ] ${item.task}${details ? ` (${details})` : ''}`
      })
    )
  }
  return [...lines, ''].join('\n')
}

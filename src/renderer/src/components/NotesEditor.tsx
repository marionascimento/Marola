import { Check, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { t } from '../../../shared/i18n'
import { sectionsToText, textToSections } from '../../../shared/notes'
import { displayOwner, isMe } from '../../../shared/tasks'
import type { MeetingChanges, MeetingDetail } from '../../../shared/types'
import { errorMessage } from '../format'
import { PageBar } from '../shell'
import { Alert, Button, cn, inputClass, Spinner } from '../ui'

// Manual editing of the title, participants, own notes and AI notes. Lists become text, one line per
// item; the main points use "## Title" and "- point"; next steps use "task | owner | due date".
export function NotesEditor({
  meeting,
  onSave,
  onCancel
}: {
  meeting: MeetingDetail
  onSave(changes: MeetingChanges): Promise<void>
  onCancel(): void
}): React.JSX.Element {
  const notes = meeting.notes
  const [title, setTitle] = useState(notes?.title ?? meeting.title ?? '')
  const [participants, setParticipants] = useState(meeting.participants ?? '')
  const [myNotes, setMyNotes] = useState(meeting.myNotes)
  const [summary, setSummary] = useState(notes?.summary ?? '')
  const [sections, setSections] = useState(sectionsToText(notes?.sections ?? []))
  const [decisions, setDecisions] = useState(notes?.decisions.join('\n') ?? '')
  const [actionItems, setActionItems] = useState(
    notes?.actionItems.map((item) => [item.task, displayOwner(item.owner) ?? '', item.due ?? ''].join(' | ')).join('\n') ?? ''
  )
  // Participants separated by diarization, in order: "1", "2"...
  const speakers = [...new Set(meeting.segments.map((s) => s.speaker).filter((s): s is string => !!s))].sort(
    (a, b) => Number(a) - Number(b)
  )
  const [speakerNames, setSpeakerNames] = useState<Record<string, string>>(meeting.speakerNames)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(): Promise<void> {
    setSaving(true)
    setError(null)
    // The field shows owners in the interface language; an untouched one is saved as it was stored.
    const stored = new Map(notes?.actionItems.map((item) => [displayOwner(item.owner), item.owner]))
    const changes: MeetingChanges = { title, participants: participants || null, speakerNames, myNotes }
    if (notes) {
      changes.notes = {
        title: title.trim() || notes.title,
        summary: summary.trim(),
        sections: textToSections(sections, notes.sections),
        decisions: lines(decisions),
        actionItems: lines(actionItems).map((line) => {
          const [task = '', owner = '', due = ''] = line.split('|').map((part) => part.trim())
          return { task, owner: stored.get(owner) ?? (isMe(owner) ? 'You' : owner || null), due: due || null }
        })
      }
    }
    try {
      await onSave(changes)
    } catch (saveError) {
      setError(errorMessage(saveError))
      setSaving(false)
    }
  }

  const textarea = cn(inputClass, 'resize-y py-2 leading-relaxed')
  const input = cn(inputClass, 'h-10')

  return (
    <>
      <PageBar
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={onCancel} disabled={saving}>
              <X />
              <span className="hidden sm:inline">{t('Cancel')}</span>
            </Button>
            <Button size="sm" onClick={() => void save()} disabled={saving}>
              {saving ? <Spinner /> : <Check />}
              {saving ? t('Saving...') : t('Save')}
            </Button>
          </>
        }
      >
        <span className="truncate text-[14px] font-semibold text-foreground">{t('Edit meeting')}</span>
      </PageBar>

      <div id="notes-editor" className="w-full max-w-4xl space-y-6 px-4 pb-16 pt-8 sm:px-6 md:px-12">
        {error && <Alert tone="danger">{error}</Alert>}

        <EditorCard title={t('Meeting')}>
          <Field label={t('Title')}>
            <input value={title} onChange={(event) => setTitle(event.target.value)} className={input} />
          </Field>
          <Field label={t('Participants')} hint={t('Names separated by commas')}>
            <input value={participants} onChange={(event) => setParticipants(event.target.value)} className={input} />
          </Field>
          {speakers.length > 0 && (
            <Field group label={t('Who each participant is')} hint={t('Name of each voice that was told apart')}>
              <div className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-x-4">
                {speakers.map((speaker) => (
                  <label key={speaker} className="contents">
                    <span className="text-[13px] font-medium text-muted-foreground">
                      {t('Participant {n}', { n: speaker })}
                    </span>
                    <input
                      value={speakerNames[speaker] ?? ''}
                      onChange={(event) => setSpeakerNames((names) => ({ ...names, [speaker]: event.target.value }))}
                      placeholder={t('Name')}
                      className={cn(input, 'mb-2 sm:mb-0')}
                    />
                  </label>
                ))}
              </div>
            </Field>
          )}
          <Field label={t('Your notes')}>
            <textarea value={myNotes} onChange={(event) => setMyNotes(event.target.value)} rows={4} className={textarea} />
          </Field>
        </EditorCard>

        {notes && (
          <EditorCard title={t('Notes')}>
            <Field label={t('Summary')}>
              <textarea value={summary} onChange={(event) => setSummary(event.target.value)} rows={3} className={textarea} />
            </Field>
            <Field label={t('Main points')} hint={t('## Topic title and - point, one per line')}>
              <textarea
                value={sections}
                onChange={(event) => setSections(event.target.value)}
                rows={12}
                className={cn(textarea, 'font-mono text-[13px]')}
              />
            </Field>
            <Field label={t('Decisions')} hint={t('One per line')}>
              <textarea value={decisions} onChange={(event) => setDecisions(event.target.value)} rows={4} className={textarea} />
            </Field>
            <Field label={t('Next steps')} hint={t('task | owner | due date')}>
              <textarea
                value={actionItems}
                onChange={(event) => setActionItems(event.target.value)}
                rows={5}
                className={textarea}
              />
            </Field>
          </EditorCard>
        )}
      </div>
    </>
  )
}

function EditorCard({ title, children }: { title: string; children: ReactNode }): React.JSX.Element {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
      <h2 className="text-[16px] font-semibold text-foreground">{title}</h2>
      <div className="mt-4 space-y-5">{children}</div>
    </section>
  )
}

// `group`: the field has several controls, each with its own label.
function Field({
  label,
  hint,
  group = false,
  children
}: {
  label: string
  hint?: string
  group?: boolean
  children: ReactNode
}): React.JSX.Element {
  const Tag = group ? 'div' : 'label'
  return (
    <Tag className="grid gap-1.5">
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className="eyebrow">{label}</span>
        {hint && <span className="text-[12px] text-subtle">{hint}</span>}
      </span>
      {children}
    </Tag>
  )
}

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

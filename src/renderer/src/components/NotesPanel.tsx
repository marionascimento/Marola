import { ArrowRight, Check, RefreshCw, Sparkles, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { t, tn } from '../../../shared/i18n'
import { displayOwner, dueLabel } from '../../../shared/tasks'
import type { MeetingNotes, Task } from '../../../shared/types'
import { useShell } from '../shell'
import { Alert, Button, cn, Spinner } from '../ui'
import { BatchDoneButton } from './BatchDone'

export function NotesPanel({
  notes,
  error,
  generating,
  onGenerate,
  tasks = [],
  onToggleTask,
  onCompleteTasks,
  batchNotice
}: {
  notes: MeetingNotes | null
  error: string | null
  generating: boolean
  onGenerate(): void
  // The tasks of the meeting (the action items of the notes, with a status); without them, action
  // items show with nothing to check.
  tasks?: Task[]
  onToggleTask?(task: Task): void
  // Batch complete the open ones (mine, or those of others and unassigned), and the notice with
  // "Undo" that follows.
  onCompleteTasks?(tasks: Task[]): void
  batchNotice?: ReactNode
}): React.JSX.Element {
  const { navigate } = useShell()
  if (generating) {
    return (
      <div id="notes-status" className="rounded-2xl border border-border bg-card p-5 shadow-soft" aria-live="polite">
        <p className="flex items-center gap-2 text-[14px] font-medium text-foreground">
          <Spinner className="size-4 text-coral" />
          {t('Generating the notes with the AI...')}
        </p>
        <p className="mt-1 text-[13px] text-muted-foreground">{t('It takes from a few seconds to a little over a minute.')}</p>
        <div className="mt-5 space-y-2.5" aria-hidden>
          {['w-11/12', 'w-4/5', 'w-2/3', 'w-3/4'].map((width) => (
            <div key={width} className={cn('h-3 animate-pulse rounded-full bg-muted', width)} />
          ))}
        </div>
      </div>
    )
  }
  if (!notes) {
    return (
      <div id="notes-status" className="space-y-4">
        {error ? (
          <Alert tone="danger" icon={<TriangleAlert />}>
            {t('Could not generate the notes: {error}', { error })}
          </Alert>
        ) : (
          <div className="rounded-2xl border border-dashed border-border px-6 py-10 text-center">
            <p className="text-[14px] font-semibold text-foreground">{t('This meeting has no notes yet')}</p>
            <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
              {t(
                'The AI reads the transcript and your notes and organizes the summary, main points, decisions and next steps.'
              )}
            </p>
          </div>
        )}
        <Button variant={error ? 'outline' : 'default'} onClick={onGenerate}>
          {error ? <RefreshCw /> : <Sparkles />}
          {error ? t('Try again') : t('Generate notes')}
        </Button>
      </div>
    )
  }
  // When the person took notes, what the AI added shows in gray.
  const hasMine = notes.sections.some((section) => section.points.some((point) => point.mine))
  const mineOpen = tasks.filter((task) => task.status === 'open' && task.kind === 'mine')
  const othersOpen = tasks.filter((task) => task.status === 'open' && task.kind !== 'mine')
  const noOwner = othersOpen.some((task) => task.kind === 'triage')
  return (
    <div id="notes" className="space-y-10">
      {notes.summary && (
        <div className="rounded-xl border border-coral/20 bg-coral-soft/60 px-5 py-4">
          <p className="eyebrow text-coral">{t('In short')}</p>
          <p className="mt-1.5 text-[15.5px] leading-relaxed text-foreground">{notes.summary}</p>
        </div>
      )}

      {notes.sections.map((section, index) => (
        <section key={index} data-section>
          {section.heading && <h2 className="text-[17px] font-semibold text-foreground">{section.heading}</h2>}
          <ul className={cn('space-y-2.5', section.heading && 'mt-3')}>
            {section.points.map((point, pointIndex) => (
              <li
                key={pointIndex}
                data-mine={point.mine}
                className={cn(
                  'flex gap-3 text-[15px] leading-relaxed',
                  hasMine && !point.mine ? 'text-muted-foreground' : 'text-foreground/90'
                )}
              >
                <span
                  aria-hidden
                  className={cn('mt-[11px] size-1 shrink-0 rounded-full', point.mine ? 'bg-foreground' : 'bg-subtle')}
                />
                {point.text}
              </li>
            ))}
          </ul>
        </section>
      ))}

      {notes.decisions.length > 0 && (
        <section>
          <h2 className="text-[17px] font-semibold text-foreground">{t('Decisions')}</h2>
          <ul className="mt-3 space-y-2">
            {notes.decisions.map((decision, index) => (
              <li
                key={index}
                className="flex items-start gap-3 rounded-lg border border-border bg-card px-4 py-3 text-[14.5px] leading-relaxed text-foreground"
              >
                <Check className="mt-1 size-4 shrink-0 text-success" aria-hidden />
                {decision}
              </li>
            ))}
          </ul>
        </section>
      )}

      {tasks.length > 0 && onToggleTask ? (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h2 className="text-[17px] font-semibold text-foreground">{t('Next steps')}</h2>
            <div className="flex flex-wrap items-center gap-1.5">
              {onCompleteTasks && mineOpen.length > 0 && (
                <BatchDoneButton
                  id="tasks-done-mine"
                  label={t('Mine')}
                  count={mineOpen.length}
                  title={tn(mineOpen.length, 'Mark your open task as done', 'Mark your {count} open tasks as done')}
                  onClick={() => onCompleteTasks(mineOpen)}
                />
              )}
              {onCompleteTasks && othersOpen.length > 0 && (
                <BatchDoneButton
                  id="tasks-done-others"
                  label={t('Others')}
                  count={othersOpen.length}
                  title={
                    noOwner
                      ? tn(
                          othersOpen.length,
                          'Mark the open task of others or unassigned as done',
                          'Mark the {count} open tasks of others and unassigned as done'
                        )
                      : tn(
                          othersOpen.length,
                          'Mark the open task of others as done',
                          'Mark the {count} open tasks of others as done'
                        )
                  }
                  onClick={() => onCompleteTasks(othersOpen)}
                />
              )}
              <button
                type="button"
                className="ml-1.5 text-[12.5px] font-medium text-muted-foreground hover:text-foreground hover:underline"
                onClick={() => navigate('tasks')}
              >
                {t('See in Tasks')}
              </button>
            </div>
          </div>
          {batchNotice && <div className="mt-3">{batchNotice}</div>}
          <ul id="meeting-tasks" className="mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {[...tasks]
              .sort((a, b) => a.id - b.id)
              .map((task) => {
                const closed = task.status !== 'open'
                return (
                  <li
                    key={task.id}
                    data-task={task.id}
                    className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-4 py-3 sm:flex-nowrap"
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={closed}
                      aria-label={closed ? t('Reopen the task') : t('Mark as done')}
                      title={closed ? t('Reopen') : t('Mark as done')}
                      onClick={() => onToggleTask(task)}
                      className={cn(
                        'task-check mt-1 inline-flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                        closed ? 'border-primary bg-primary text-primary-foreground' : 'border-input hover:border-foreground'
                      )}
                    >
                      {closed && <Check className="size-2.5" strokeWidth={3} />}
                    </button>
                    <span
                      className={cn(
                        'min-w-0 flex-1 text-[14.5px] leading-relaxed text-foreground',
                        closed && 'text-subtle line-through'
                      )}
                    >
                      {task.text}
                    </span>
                    {(task.owner || task.dueDate || task.dueText) && (
                      <span className="flex shrink-0 items-center gap-2 pl-7 sm:pl-0">
                        {task.owner && (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-[11.5px] font-medium text-muted-foreground">
                            {displayOwner(task.owner)}
                          </span>
                        )}
                        {(task.dueDate || task.dueText) && (
                          <span className="text-[12px] tabular-nums text-subtle" title={task.dueText ?? undefined}>
                            {task.dueDate ? dueLabel(task.dueDate, Date.now()) : task.dueText}
                          </span>
                        )}
                      </span>
                    )}
                  </li>
                )
              })}
          </ul>
        </section>
      ) : (
        notes.actionItems.length > 0 && (
          <section>
            <h2 className="text-[17px] font-semibold text-foreground">{t('Next steps')}</h2>
            <ul className="mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {notes.actionItems.map((item, index) => (
                <li key={index} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-4 py-3 sm:flex-nowrap">
                  <ArrowRight className="mt-1 size-3.5 shrink-0 text-subtle" aria-hidden />
                  <span className="min-w-0 flex-1 text-[14.5px] leading-relaxed text-foreground">{item.task}</span>
                  {(item.owner || item.due) && (
                    <span className="flex shrink-0 items-center gap-2 pl-6 sm:pl-0">
                      {item.owner && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[11.5px] font-medium text-muted-foreground">
                          {displayOwner(item.owner)}
                        </span>
                      )}
                      {item.due && <span className="text-[12px] tabular-nums text-subtle">{item.due}</span>}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
      )}

      {hasMine && (
        <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          <span className="size-1.5 rounded-full bg-foreground" aria-hidden /> {t('your notes')}
          <span className="ml-2 size-1.5 rounded-full bg-subtle" aria-hidden /> {t('what the AI took from the conversation')}
        </p>
      )}
    </div>
  )
}

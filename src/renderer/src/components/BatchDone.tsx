import { Check, CircleCheck, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t, tn } from '../../../shared/i18n'
import type { Task } from '../../../shared/types'
import { errorMessage } from '../format'
import { Button } from '../ui'

// How long "Undo" stays on screen after a batch complete.
const UNDO_MS = 10_000

// Completes tasks in a batch (in the meeting and in Tasks): marks the open ones as done and shows,
// for a few seconds, how many there were, with an "Undo" that reopens the same ones.
export function useBatchDone(
  apply: (updated: Task[]) => void,
  fail: (message: string) => void
): { complete(tasks: Task[]): void; clear(): void; notice: ReactNode } {
  const [done, setDone] = useState<number[] | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  function show(ids: number[] | null): void {
    if (timer.current) clearTimeout(timer.current)
    setDone(ids)
    if (ids) timer.current = setTimeout(() => setDone(null), UNDO_MS)
  }

  async function update(ids: number[], status: 'done' | 'open'): Promise<boolean> {
    try {
      apply(await window.marola.updateTasks(ids, { status }))
      return true
    } catch (updateError) {
      fail(errorMessage(updateError))
      return false
    }
  }

  function complete(tasks: Task[]): void {
    const ids = tasks.filter((task) => task.status === 'open').map((task) => task.id)
    if (ids.length > 0) void update(ids, 'done').then((ok) => ok && show(ids))
  }

  const notice = done && (
    <div
      id="batch-done"
      role="status"
      className="flex items-center gap-2.5 rounded-lg border border-border bg-card py-1.5 pl-3 pr-1.5 text-[13px] text-muted-foreground shadow-soft"
    >
      <Check className="size-4 shrink-0 text-success" aria-hidden />
      <span className="min-w-0 flex-1">
        {tn(done.length, '{count} task marked as done.', '{count} tasks marked as done.')}
      </span>
      <Button
        id="batch-undo"
        variant="ghost"
        size="sm"
        onClick={() => {
          show(null)
          void update(done, 'open')
        }}
      >
        <Undo2 />
        {t('Undo')}
      </Button>
    </div>
  )

  return { complete, clear: () => show(null), notice }
}

// The batch button: a check with the group name ("Mine", "Others") and how many are open.
export function BatchDoneButton({
  id,
  label,
  count,
  title,
  onClick
}: {
  id?: string
  label: string
  count?: number
  title: string
  onClick(): void
}): React.JSX.Element {
  return (
    <Button id={id} variant="outline" size="sm" className="h-7 gap-1.5 px-2.5 text-[12.5px]" title={title} onClick={onClick}>
      <CircleCheck />
      {label}
      {count !== undefined && <span className="tabular-nums text-subtle">{count}</span>}
    </Button>
  )
}

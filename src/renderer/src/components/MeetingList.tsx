import { FileText, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { t } from '../../../shared/i18n'
import type { MeetingSummary } from '../../../shared/types'
import { formatDuration, formatTime, groupByDay } from '../format'
import { useShell } from '../shell'
import { Button, cn } from '../ui'
import { FolderIcon } from './FolderIcon'
import { AvatarStack, firstNames, splitPeople } from './People'

// Data type of a meeting dragged to a sidebar folder.
export const MEETING_DRAG_TYPE = 'application/x-marola-meeting'

// Meetings grouped by day (home and folder views). Rows can be dragged to a sidebar folder.
export function MeetingList({
  id,
  className,
  meetings,
  showFolder = false,
  empty,
  onOpen,
  onDelete,
  canDelete
}: {
  id: string
  className?: string
  meetings: MeetingSummary[]
  // Shows the folder of each meeting (in the home view; the folder view does not need it).
  showFolder?: boolean
  empty: ReactNode
  onOpen(id: number): void
  onDelete(meeting: MeetingSummary): void
  canDelete(meeting: MeetingSummary): boolean
}): React.JSX.Element {
  const groups = groupByDay(meetings)
  return (
    <div id={id} className={cn('space-y-8', className)}>
      {groups.length === 0 && empty}
      {groups.map((group) => (
        <section key={group.key}>
          <p className="eyebrow mb-2 px-3">{group.label}</p>
          <ul className="space-y-0.5">
            {group.items.map((meeting) => (
              <MeetingRow
                key={meeting.id}
                meeting={meeting}
                showFolder={showFolder}
                onOpen={() => onOpen(meeting.id)}
                onDelete={canDelete(meeting) ? () => onDelete(meeting) : null}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

// On hover (or keyboard focus), the trash button takes the place of the time.
function MeetingRow({
  meeting,
  showFolder,
  onOpen,
  onDelete
}: {
  meeting: MeetingSummary
  showFolder: boolean
  onOpen(): void
  onDelete: (() => void) | null
}): React.JSX.Element {
  const { folders } = useShell()
  const folder = showFolder ? folders.find((item) => item.id === meeting.folderId) : undefined
  const people = splitPeople(meeting.participants)
  const live = meeting.endedAt === null
  const title = meeting.title ?? t('Untitled meeting')
  return (
    <li className="group/row relative">
      <button
        data-meeting={meeting.id}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData(MEETING_DRAG_TYPE, String(meeting.id))
          event.dataTransfer.effectAllowed = 'move'
        }}
        onClick={onOpen}
        className="group flex w-full items-center gap-3.5 rounded-xl px-3 py-3 text-left transition-colors hover:bg-card hover:shadow-soft focus-visible:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors group-hover:text-foreground">
          <FileText className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14.5px] font-semibold text-foreground">
            {title}
          </span>
          {meeting.match ? (
            <Match text={meeting.match} />
          ) : (
            people.length > 0 && (
              <span className="mt-1 flex min-w-0 items-center gap-2 text-[12.5px] text-muted-foreground">
                <AvatarStack people={people} />
                <span className="truncate">{firstNames(people)}</span>
              </span>
            )
          )}
        </span>
        {folder && (
          <span
            title={t('Folder: {name}', { name: folder.name })}
            className="hidden max-w-40 shrink-0 items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-0.5 text-[11.5px] font-medium text-muted-foreground md:inline-flex"
          >
            <FolderIcon icon={folder.icon} color={folder.color} className="size-3" />
            <span className="truncate">{folder.name}</span>
          </span>
        )}
        {(live || !meeting.hasNotes) && (
          <span
            className={cn(
              'hidden shrink-0 rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium sm:inline',
              live ? 'border-coral/30 bg-coral-soft text-coral' : 'border-border bg-background text-muted-foreground'
            )}
          >
            {live ? t('Recording') : t('No notes')}
          </span>
        )}
        <span
          className={cn(
            'w-16 shrink-0 text-right transition-opacity sm:w-20',
            onDelete && 'group-hover/row:opacity-0 group-focus-within/row:opacity-0'
          )}
        >
          <span className="block text-[13px] font-medium tabular-nums text-foreground">{formatTime(meeting.startedAt)}</span>
          <span className="block text-[11.5px] text-muted-foreground">
            {live ? t('now') : formatDuration(meeting.startedAt, meeting.endedAt)}
          </span>
        </span>
      </button>
      {onDelete && (
        <Button
          variant="danger"
          size="icon-sm"
          className="absolute right-4 top-1/2 -translate-y-1/2 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
          style={{ transition: 'opacity 150ms, background-color 150ms' }}
          aria-label={t('Delete {title}', { title })}
          title={t('Delete the meeting')}
          onClick={onDelete}
        >
          <Trash2 />
        </Button>
      )}
    </li>
  )
}

// The database marks the matched term in brackets; here it becomes a highlight.
function Match({ text }: { text: string }): React.JSX.Element {
  const parts = text.split(/\[([^\]]*)\]/)
  return (
    <span className="mt-1 line-clamp-2 block text-[12.5px] leading-snug text-muted-foreground">
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <mark key={index} className="rounded-sm bg-coral-soft px-0.5 text-foreground">
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </span>
  )
}

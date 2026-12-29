import { Folder as FolderGlyph, Mic, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Folder } from '../../../shared/folders'
import { t, tn } from '../../../shared/i18n'
import type { MeetingSummary } from '../../../shared/types'
import { errorMessage } from '../format'
import { PageBar } from '../shell'
import { Alert, Button, EmptyState, fillNodes, Menu, MenuItem } from '../ui'
import { ChatPanel } from './ChatPanel'
import { FolderIcon } from './FolderIcon'
import { MeetingList } from './MeetingList'

// A folder: its meetings and the questions across them only.
export function FolderView({
  folder,
  version,
  onOpen,
  onNewMeeting,
  onEdit,
  onDeleteFolder,
  onDeleteMeeting,
  canDelete,
  recording
}: {
  folder: Folder
  // Changes when the meetings change (recording, moving, deleting), to reload.
  version: number
  onOpen(id: number): void
  onNewMeeting(): void
  onEdit(): void
  onDeleteFolder(): void
  onDeleteMeeting(meeting: MeetingSummary): void
  canDelete(meeting: MeetingSummary): boolean
  recording: boolean
}): React.JSX.Element {
  const [meetings, setMeetings] = useState<MeetingSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    window.marola.listMeetings(undefined, folder.id).then(
      (list) => current && setMeetings(list),
      (loadError: unknown) => current && setError(errorMessage(loadError))
    )
    return () => {
      current = false
    }
  }, [folder.id, version])

  return (
    <div id="folder-view" className="flex min-h-full flex-col">
      <PageBar
        actions={
          <>
            {!recording && (
              <Button variant="record" size="sm" onClick={onNewMeeting}>
                <Mic />
                <span className="hidden sm:inline">{t('Record in this folder')}</span>
              </Button>
            )}
            <Menu label={t('Folder actions')} trigger={<MoreHorizontal />}>
              {(close) => (
                <>
                  <MenuItem
                    icon={<Pencil />}
                    onSelect={() => {
                      close()
                      onEdit()
                    }}
                  >
                    {t('Edit the folder')}
                  </MenuItem>
                  <div className="my-1 h-px bg-border" />
                  <MenuItem
                    icon={<Trash2 />}
                    destructive
                    onSelect={() => {
                      close()
                      onDeleteFolder()
                    }}
                  >
                    {t('Delete the folder')}
                  </MenuItem>
                </>
              )}
            </Menu>
          </>
        }
      >
        <span className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-foreground">
          <FolderIcon icon={folder.icon} color={folder.color} className="size-4" />
          <span className="truncate">{folder.name}</span>
        </span>
      </PageBar>

      <div className="w-full flex-1 px-4 pt-8 sm:px-6 md:px-12 md:pt-10">
        <div className="flex items-start gap-4">
          <FolderIcon icon={folder.icon} color={folder.color} boxed className="size-12 rounded-xl" />
          <div className="min-w-0">
            <h1 className="text-[26px] font-semibold leading-tight text-foreground md:text-[32px]">{folder.name}</h1>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {tn(folder.meetings, '{count} meeting', '{count} meetings')}
            </p>
          </div>
        </div>
        {folder.description && (
          <p className="mt-4 max-w-2xl text-[14.5px] leading-relaxed text-muted-foreground">{folder.description}</p>
        )}
        {error && (
          <div className="mt-6">
            <Alert tone="danger">{error}</Alert>
          </div>
        )}

        <MeetingList
          id="folder-meeting-list"
          className="mt-8 pb-8"
          meetings={meetings ?? []}
          onOpen={onOpen}
          onDelete={onDeleteMeeting}
          canDelete={canDelete}
          empty={
            meetings !== null && (
              <EmptyState title={t('No meetings in this folder')}>
                <span className="inline-flex flex-wrap items-center justify-center gap-1">
                  {fillNodes(
                    t('Drag a meeting from the list to the folder in the sidebar, choose the folder when recording or use the {icon} picker inside the meeting.'),
                    { icon: <FolderGlyph className="inline size-3.5" /> }
                  )}
                </span>
              </EmptyState>
            )
          }
        />
      </div>

      <ChatPanel
        key={folder.id}
        variant="dock"
        target={{ folderId: folder.id }}
        title={t('Questions about {name}', { name: folder.name })}
        placeholder={t('Ask about the meetings in this folder')}
        suggestions={[t('What is still open in this folder?'), t('Summarize the latest meetings')]}
      />
    </div>
  )
}

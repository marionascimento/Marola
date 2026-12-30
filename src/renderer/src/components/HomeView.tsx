import { Mic, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import type { CalendarEvent, MeetingSummary } from '../../../shared/types'
import { formatLongDate, greeting } from '../format'
import { PageBar } from '../shell'
import { Button, EmptyState, fillNodes } from '../ui'
import { Agenda } from './Agenda'
import { Composer, Dock } from './ChatPanel'
import { MeetingList } from './MeetingList'
import { ModelNotice } from './ModelNotice'

export function HomeView({
  meetings,
  query,
  onQuery,
  onOpen,
  onNewMeeting,
  onRecordEvent,
  onPrepareEvent,
  recording,
  onAsk,
  onDelete,
  canDelete
}: {
  // All meetings, or the search results when there is a `query`.
  meetings: MeetingSummary[]
  query: string
  onQuery(query: string): void
  onOpen(id: number): void
  onNewMeeting(): void
  onRecordEvent(event: CalendarEvent): void
  onPrepareEvent(event: CalendarEvent): void
  // A meeting in progress: the record buttons are disabled.
  recording: boolean
  // Question typed in the bottom bar: opens the ask view with it.
  onAsk(question: string): void
  // Delete (asks for confirmation); without `canDelete`, the meeting has no trash button.
  onDelete(meeting: MeetingSummary): void
  canDelete(meeting: MeetingSummary): boolean
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [question, setQuestion] = useState('')
  const searching = query.trim() !== ''

  useEffect(() => {
    window.marola.getUserName().then(setName, () => undefined)
  }, [])

  return (
    <div className="flex min-h-full flex-col">
      <PageBar
        plain
        actions={
          !recording && (
            <Button variant="record" size="sm" className="md:hidden" onClick={onNewMeeting}>
              <Mic />
              {t('New meeting')}
            </Button>
          )
        }
      />
      <div className="w-full flex-1 px-4 pt-2 sm:px-6 md:px-12 md:pt-6">
        <p className="eyebrow">{formatLongDate(Date.now())}</p>
        <h1 className="mt-2 text-[28px] font-semibold text-foreground md:text-[34px]">
          {name ? t('{greeting}, {name}', { greeting: greeting(), name }) : greeting()}
        </h1>

        {!searching && <ModelNotice className="mt-8" />}
        {!searching && (
          <div className="mt-8">
            <Agenda onRecord={onRecordEvent} onPrepare={onPrepareEvent} recordDisabled={recording} />
          </div>
        )}

        <div className="mt-10 flex flex-wrap items-center gap-3 md:mt-12">
          <h2 className="mr-auto text-lg font-semibold text-foreground">{t('Meetings')}</h2>
          {/* In narrow windows the sidebar search is hidden in the drawer; here it stays at hand. */}
          <label className="flex h-9 w-full items-center gap-2 rounded-md border border-border bg-card px-2.5 text-muted-foreground shadow-soft focus-within:border-ring md:hidden">
            <Search className="size-4 shrink-0" />
            <input
              type="search"
              value={query}
              placeholder={t('Search meetings')}
              onChange={(event) => onQuery(event.target.value)}
              className="w-full min-w-0 bg-transparent text-[14px] text-foreground outline-none placeholder:text-subtle [&::-webkit-search-cancel-button]:hidden"
            />
          </label>
        </div>

        {searching && (
          <p className="mt-4 text-[13px] text-muted-foreground">
            {fillNodes(t('Results for {query}'), {
              query: <span className="font-semibold text-foreground">“{query.trim()}”</span>
            })}{' '}
            <button
              onClick={() => onQuery('')}
              className="ml-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 align-middle transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="size-3" /> {t('clear')}
            </button>
          </p>
        )}

        <MeetingList
          id="meeting-list"
          className="mt-4 pb-8"
          meetings={meetings}
          showFolder
          onOpen={onOpen}
          onDelete={onDelete}
          canDelete={canDelete}
          empty={
            searching ? (
              <EmptyState title={t('No meetings found')}>
                {t('The search covers titles, transcripts, notes and your own notes.')}
              </EmptyState>
            ) : (
              <EmptyState title={t('No meetings yet')}>
                {t('Recorded meetings appear here, with transcript, notes and next steps.')}
              </EmptyState>
            )
          }
        />
      </div>

      <Dock>
        <Composer
          inputId="home-ask-input"
          value={question}
          onChange={setQuestion}
          onSubmit={() => {
            onAsk(question.trim())
            setQuestion('')
          }}
          placeholder={t('Ask about your meetings')}
          suggestions={meetings.length > 0 ? [t('Which tasks are mine?'), t('What was decided this week?')] : []}
          onSuggestion={onAsk}
        />
      </Dock>
    </div>
  )
}

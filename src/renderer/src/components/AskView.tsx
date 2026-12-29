import { t } from '../../../shared/i18n'
import { PageBar } from '../shell'
import { ChatPanel } from './ChatPanel'

// Questions across meetings: the model gets the notes and the user notes of the most recent ones (without
// the transcripts).
export function AskView({ initialQuestion }: { initialQuestion: { id: number; text: string } | null }): React.JSX.Element {
  return (
    <div id="ask-view" className="flex min-h-full flex-col">
      <PageBar>
        <span className="truncate text-[14px] font-semibold text-foreground">{t('Ask your meetings')}</span>
      </PageBar>
      <div className="w-full px-4 pt-8 sm:px-6 md:px-12 md:pt-10">
        <h1 className="text-[26px] font-semibold leading-tight text-foreground md:text-[32px]">{t('What do you want to know?')}</h1>
        <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted-foreground">
          {t('The AI answers from the notes and your own notes of the last 100 meetings. For details of a single meeting, ask inside it, where it reads the whole transcript.')}
        </p>
      </div>
      <ChatPanel
        variant="page"
        target={null}
        initialQuestion={initialQuestion}
        placeholder={t('Ask about your meetings')}
        suggestions={[t('Which tasks are mine?'), t('What was decided this week?'), t('Which topics keep coming up in the meetings?')]}
      />
    </div>
  )
}

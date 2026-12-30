import { Check } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { t } from '../../../shared/i18n'
import { readPreference, writePreference } from '../preferences'
import { Button } from '../ui'
import { AiSettings } from './AiSettings'
import { MarolaWordmark } from './Brand'
import { ModelNotice, useModelState } from './ModelNotice'

const DONE_KEY = 'marola:welcome'

// The preparation shows once, on a new installation: no transcription model and no meetings. 'checking' lasts
// until that is known, on the first run only.
export function useWelcome(): ['checking' | 'open' | 'closed', () => void] {
  const [state, setState] = useState<'checking' | 'open' | 'closed'>(() => (readPreference(DONE_KEY) === 'done' ? 'closed' : 'checking'))

  function close(): void {
    writePreference(DONE_KEY, 'done')
    setState('closed')
  }

  useEffect(() => {
    if (state !== 'checking') return
    Promise.all([window.marola.getModelState(), window.marola.listMeetings()]).then(
      ([model, meetings]) => (model.status === 'ready' || meetings.length > 0 ? close() : setState('open')),
      () => setState('closed')
    )
  }, [])

  return [state, close]
}

// First run: downloads the transcription model and chooses the AI, in any order. Both are also in Settings, so
// it can be left at any point, and the download goes on.
export function WelcomeView({ onClose }: { onClose(): void }): React.JSX.Element {
  const model = useModelState()
  return (
    <div id="welcome" className="h-screen overflow-y-auto bg-background">
      <div className="sticky top-0 z-10 h-10 [-webkit-app-region:drag]" />
      <div className="mx-auto w-full max-w-3xl px-6 pb-14 pt-4">
        <MarolaWordmark />
        <h1 className="mt-8 text-[28px] font-semibold leading-tight text-foreground md:text-[34px]">{t('Welcome to Marola')}</h1>
        <p className="mt-2 text-[14.5px] text-muted-foreground">{t('Two steps and it is ready to record your first meeting.')}</p>

        <Step number={1} title={t('Transcription')}>
          <ModelNotice />
          {model?.status === 'ready' && (
            <p
              id="welcome-model-ready"
              className="flex items-center gap-2 rounded-2xl border border-border bg-card p-5 text-[14px] text-foreground shadow-soft"
            >
              <Check className="size-4 text-success" /> {t('The transcription model is ready.')}
            </p>
          )}
        </Step>

        <Step number={2} title={t('AI for the notes')}>
          <div className="divide-y divide-border rounded-2xl border border-border bg-card p-5 shadow-soft">
            <AiSettings onChange={() => undefined} />
          </div>
        </Step>

        <div className="mt-8 flex flex-wrap items-center justify-end gap-x-4 gap-y-3">
          <p className="mr-auto text-[13px] text-muted-foreground">{t('You can change all this later in Settings.')}</p>
          <Button id="welcome-close" variant={!model || model.status === 'missing' ? 'outline' : 'default'} onClick={onClose}>
            {!model || model.status === 'missing' ? t('Do this later') : t('Open Marola')}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }): React.JSX.Element {
  return (
    <section className="mt-9">
      <h2 className="mb-3 flex items-center gap-2.5 text-[16px] font-semibold text-foreground">
        <span className="flex size-6 items-center justify-center rounded-full bg-muted text-[12.5px]">{number}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}

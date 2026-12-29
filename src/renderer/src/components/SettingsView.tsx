import { CalendarDays, Check } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { t, tc } from '../../../shared/i18n'
import type { CalendarState, TranscriptionEngine } from '../../../shared/types'
import { errorMessage } from '../format'
import { isMac } from '../platform'
import { PageBar } from '../shell'
import { Button, FieldError, SettingRow } from '../ui'
import { AiSettings } from './AiSettings'
import { CallAlertsField } from './CallAlertsField'
import { CallEndField } from './CallEndField'
import { DictationField } from './DictationField'
import { EngineField } from './EngineField'
import { LanguageFields } from './LanguageFields'
import { MeetNamesField } from './MeetNamesField'
import { ModelNotice } from './ModelNotice'
import { OpenAtLoginField } from './OpenAtLoginField'
import { TrayIconField } from './TrayIconField'
import { VocabularyField } from './VocabularyField'

export function SettingsView({ onAccountChange }: { onAccountChange(): void }): React.JSX.Element {
  const [engine, setEngine] = useState<TranscriptionEngine | null>(isMac ? null : 'sherpa')
  return (
    <div id="settings" className="flex min-h-full flex-col">
      <PageBar>
        <span className="truncate text-[14px] font-semibold text-foreground">{t('Settings')}</span>
      </PageBar>
      <div className="w-full max-w-4xl space-y-6 px-4 pb-16 pt-8 sm:px-6 md:px-12 md:pt-10">
        <h1 className="text-[26px] font-semibold leading-tight text-foreground md:text-[32px]">{t('Settings')}</h1>

        <SettingsCard title={t('AI')} description={t('Writes the notes and answers questions. It gets the text of the transcript, never the audio.')}>
          <AiSettings onChange={onAccountChange} />
        </SettingsCard>

        <SettingsCard title={t('Transcription')} description={t('Audio never leaves your computer: transcription runs right here.')}>
          <ModelNotice className="mb-5" />
          {isMac && <EngineField onChange={setEngine} />}
          <VocabularyField engine={engine} />
        </SettingsCard>

        {isMac && (
          <>
            <SettingsCard
              title={t('Dictation')}
              description={t('Speak instead of typing, in any app. Audio never leaves the Mac.')}
            >
              <DictationField />
            </SettingsCard>

            <SettingsCard title={t('Calendar and calls')}>
              <CalendarField />
              <CallAlertsField />
              <CallEndField />
              <MeetNamesField />
            </SettingsCard>
          </>
        )}

        <SettingsCard title={t('App')}>
          <LanguageFields />
          <OpenAtLoginField />
          {isMac && <TrayIconField />}
        </SettingsCard>
      </div>
    </div>
  )
}

function SettingsCard({
  title,
  description,
  children
}: {
  title: string
  description?: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
      <h2 className="text-[16px] font-semibold text-foreground">{title}</h2>
      {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      <div className="mt-5 divide-y divide-border">{children}</div>
    </section>
  )
}

// State of the access to the Mac calendar, with a button to ask when it has not been asked yet.
function CalendarField(): React.JSX.Element {
  const [state, setState] = useState<CalendarState | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.marola.getCalendar().then(setState, (loadError: unknown) => setError(errorMessage(loadError)))
    return window.marola.onCalendarUpdated(setState)
  }, [])

  async function connect(): Promise<void> {
    try {
      setState(await window.marola.connectCalendar())
    } catch (connectError) {
      setError(errorMessage(connectError))
    }
  }

  const status = state?.status
  return (
    <SettingRow
      title={tc('settings', 'Mac calendar')}
      description={t('Shows upcoming meetings, gives recordings a title and participants, and alerts you when one starts. For a work Outlook account, add it in System Settings > Internet Accounts.')}
    >
      {status === 'authorized' && (
        <p className="flex h-10 items-center gap-2 text-[13.5px] font-medium text-foreground">
          <Check className="size-4 text-success" /> {t('Connected')}
        </p>
      )}
      {status === 'notDetermined' && (
        <Button variant="outline" className="w-full" onClick={() => void connect()}>
          <CalendarDays />
          {t('Connect the calendar')}
        </Button>
      )}
      {(status === 'denied' || status === 'restricted' || status === 'writeOnly') && (
        <p className="text-[13px] leading-snug text-muted-foreground">
          {t('No access. Allow it in System Settings > Privacy & Security > Calendars.')}
        </p>
      )}
      {status === 'unavailable' && <p className="text-[13px] text-muted-foreground">{t('Not available on this machine.')}</p>}
      {error && <FieldError>{error}</FieldError>}
    </SettingRow>
  )
}

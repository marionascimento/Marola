import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import type { TranscriptionEngine } from '../../../shared/types'
import { errorMessage } from '../format'
import { cn, inputClass, SettingRow } from '../ui'

// Terms that keep coming up in meetings. With the sherpa engine, transcription favors them
// (hotwords), along with the names of the participants of each meeting. Parakeet Ultra has no such
// feature; there, the participants fix the names in the notes.
export function VocabularyField({ engine }: { engine: TranscriptionEngine | null }): React.JSX.Element {
  const [value, setValue] = useState('')
  const [saved, setSaved] = useState('')
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    window.marola.getSettings().then(
      (settings) => {
        setValue(settings.vocabulary)
        setSaved(settings.vocabulary)
      },
      (loadError: unknown) => setStatus(errorMessage(loadError))
    )
  }, [])

  async function save(): Promise<void> {
    if (value === saved) return
    try {
      await window.marola.setVocabulary(value)
      setSaved(value)
      setStatus(t('Saved; applies from the next meeting on.'))
    } catch (saveError) {
      setStatus(errorMessage(saveError))
    }
  }

  return (
    <SettingRow
      title={t('Vocabulary')}
      htmlFor="vocabulary"
      description={
        engine === 'ultra'
          ? t('Only for the sherpa engine. With Parakeet Ultra, the participants list fixes the names in the notes.')
          : t('Terms and names that keep coming up in meetings, separated by commas or lines.')
      }
    >
      <textarea
        id="vocabulary"
        value={value}
        rows={3}
        placeholder="pull request, Azure Boards, deploy"
        onChange={(event) => {
          setValue(event.target.value)
          setStatus(null)
        }}
        onBlur={() => void save()}
        className={cn(inputClass, 'resize-y py-2 leading-relaxed')}
      />
      {status && <p className="mt-1.5 text-[12.5px] text-muted-foreground">{status}</p>}
    </SettingRow>
  )
}

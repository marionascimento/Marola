import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import type { TranscriptionEngine } from '../../../shared/types'
import { errorMessage } from '../format'
import { FieldError, Select, SettingRow } from '../ui'

// Transcription engine. Parakeet Ultra (Neural Engine) is the default; sherpa is the alternative,
// with vocabulary and a Portuguese fallback.
export function EngineField({ onChange }: { onChange(engine: TranscriptionEngine): void }): React.JSX.Element {
  const [engine, setEngine] = useState<TranscriptionEngine | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.marola.getSettings().then(
      (settings) => {
        setEngine(settings.engine)
        onChange(settings.engine)
      },
      (loadError: unknown) => setError(errorMessage(loadError))
    )
  }, [onChange])

  async function choose(value: TranscriptionEngine): Promise<void> {
    try {
      await window.marola.setEngine(value)
      setEngine(value)
      onChange(value)
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  return (
    <SettingRow
      title={t('Transcription engine')}
      htmlFor="engine"
      description={t('Everything runs on the Mac. Parakeet Ultra uses the Neural Engine; V3 on sherpa uses the CPU and accepts a vocabulary.')}
    >
      <Select
        id="engine"
        size="md"
        className="w-full"
        value={engine ?? 'ultra'}
        disabled={engine === null}
        onChange={(event) => void choose(event.target.value as TranscriptionEngine)}
      >
        <option value="ultra">Parakeet Ultra (Neural Engine)</option>
        <option value="sherpa">{t('Parakeet V3 sherpa (CPU, with vocabulary)')}</option>
      </Select>
      {error && <FieldError>{error}</FieldError>}
    </SettingRow>
  )
}

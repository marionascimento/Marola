import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import type { ClaudeModel } from '../../../shared/types'
import { errorMessage } from '../format'
import { FieldError, Select, SettingRow } from '../ui'

// Claude model for the notes and questions. Opus takes about 80 s on the notes and is more accurate;
// Sonnet takes about 10 s but may attribute statements without evidence.
export function ClaudeModelField(): React.JSX.Element {
  const [model, setModel] = useState<ClaudeModel | 'default' | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.marola.getSettings().then(
      (settings) => setModel(settings.claudeModel ?? 'default'),
      (loadError: unknown) => setError(errorMessage(loadError))
    )
  }, [])

  async function choose(value: ClaudeModel | 'default'): Promise<void> {
    try {
      await window.marola.setClaudeModel(value === 'default' ? null : value)
      setModel(value)
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  return (
    <SettingRow
      title={t('Claude model')}
      htmlFor="claude-model"
      description={t('Opus is more careful (about 80 s per meeting); Sonnet is faster and less careful.')}
    >
      <Select
        id="claude-model"
        size="md"
        className="w-full"
        value={model ?? 'default'}
        disabled={model === null}
        onChange={(event) => void choose(event.target.value as ClaudeModel | 'default')}
      >
        <option value="default">{t('Account default')}</option>
        <option value="opus">{t('Opus (better, slower)')}</option>
        <option value="sonnet">{t('Sonnet (faster)')}</option>
      </Select>
      {error && <FieldError>{error}</FieldError>}
    </SettingRow>
  )
}

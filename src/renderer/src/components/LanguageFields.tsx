import { useEffect, useState } from 'react'
import { t, type LanguageSetting } from '../../../shared/i18n'
import type { NotesLanguage, Settings } from '../../../shared/types'
import { errorMessage } from '../format'
import { FieldError, Select, SettingRow } from '../ui'

// Each language is written in itself, so whoever lands in the wrong one can find the way back.
export function LanguageFields(): React.JSX.Element {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.marola.getSettings().then(setSettings, (loadError: unknown) => setError(errorMessage(loadError)))
  }, [])

  async function save(changes: Partial<Settings>, action: Promise<void>): Promise<void> {
    try {
      await action
      setSettings((current) => current && { ...current, ...changes })
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  return (
    <>
      <SettingRow title={t('Language')} htmlFor="language" description={t('Language of the app.')}>
        <Select
          id="language"
          size="md"
          className="w-full"
          value={settings?.language ?? 'system'}
          disabled={!settings}
          onChange={(event) => {
            const language = event.target.value as LanguageSetting
            void save({ language }, window.marola.setLanguage(language))
          }}
        >
          <option value="system">{t('Same as the system')}</option>
          <option value="en">English</option>
          <option value="pt-BR">Português (Brasil)</option>
        </Select>
      </SettingRow>
      <SettingRow title={t('Language of the notes')} htmlFor="notes-language" description={t('Summaries, points and tasks.')}>
        <Select
          id="notes-language"
          size="md"
          className="w-full"
          value={settings?.notesLanguage ?? 'meeting'}
          disabled={!settings}
          onChange={(event) => {
            const notesLanguage = event.target.value as NotesLanguage
            void save({ notesLanguage }, window.marola.setNotesLanguage(notesLanguage))
          }}
        >
          <option value="meeting">{t('Same as the meeting')}</option>
          <option value="en">English</option>
          <option value="pt-BR">Português (Brasil)</option>
        </Select>
        {error && <FieldError>{error}</FieldError>}
      </SettingRow>
    </>
  )
}

import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import { errorMessage } from '../format'
import { FieldError, Switch } from '../ui'

// Opens Marola when the person logs in to the Mac, without the window: only the menu bar icon.
export function OpenAtLoginField(): React.JSX.Element {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.marola.getOpenAtLogin().then(setEnabled, (loadError: unknown) => setError(errorMessage(loadError)))
  }, [])

  async function toggle(value: boolean): Promise<void> {
    try {
      await window.marola.setOpenAtLogin(value)
      setEnabled(value)
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  return (
    <div className="py-4 first:pt-0 last:pb-0">
      <Switch
        id="open-at-login"
        checked={enabled ?? false}
        disabled={enabled === null}
        onChange={(value) => void toggle(value)}
        label={t('Open at login')}
        description={t('When you log in to the Mac, Marola opens by itself, without the window: only the menu bar icon, ready for call alerts and dictation. Without the icon, it stays in the Dock.')}
      />
      {error && <FieldError>{error}</FieldError>}
    </div>
  )
}

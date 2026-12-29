import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import { errorMessage } from '../format'
import { FieldError, Switch } from '../ui'

// Shows or hides the Marola menu bar icon. With it, closing the window (and Cmd+Q) leaves the app
// only there; without it, the app stays in the Dock.
export function TrayIconField(): React.JSX.Element {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.marola.getSettings().then(
      (settings) => setEnabled(settings.trayIcon),
      (loadError: unknown) => setError(errorMessage(loadError))
    )
  }, [])

  async function toggle(value: boolean): Promise<void> {
    try {
      await window.marola.setTrayIcon(value)
      setEnabled(value)
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  return (
    <div className="py-4 first:pt-0 last:pb-0">
      <Switch
        id="tray-icon"
        checked={enabled ?? true}
        disabled={enabled === null}
        onChange={(value) => void toggle(value)}
        label={t('Show in the menu bar')}
        description={t('With the icon, closing the window (or Cmd+Q) leaves Marola only in the menu bar, and a meeting in progress keeps recording. To quit for good: "Quit Marola" in the icon menu. Without it, the app stays in the Dock.')}
      />
      {error && <FieldError>{error}</FieldError>}
    </div>
  )
}

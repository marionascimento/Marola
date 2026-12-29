import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import { errorMessage } from '../format'
import { FieldError, Switch } from '../ui'

// Turns the call alert on and off (microphone opened by another app or a calendar event starting).
// The call switch alerts ("Recording now", "Did the call change?") belong to the recording and do not
// depend on this.
export function CallAlertsField(): React.JSX.Element {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.marola.getSettings().then(
      (settings) => setEnabled(settings.callAlerts),
      (loadError: unknown) => setError(errorMessage(loadError))
    )
  }, [])

  async function toggle(value: boolean): Promise<void> {
    try {
      await window.marola.setCallAlerts(value)
      setEnabled(value)
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  return (
    <div className="py-4 first:pt-0 last:pb-0">
      <Switch
        id="call-alerts"
        checked={enabled ?? true}
        disabled={enabled === null}
        onChange={(value) => void toggle(value)}
        label={t('Alert me when a call starts')}
        description={t('When another app opens the microphone (Teams, Zoom, Meet in the browser) or a calendar event with a call link starts. The alert does not listen to anything. Switching calls during a recording alerts you even with this turned off.')}
      />
      {error && <FieldError>{error}</FieldError>}
    </div>
  )
}

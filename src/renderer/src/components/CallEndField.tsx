import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import { errorMessage } from '../format'
import { FieldError, Switch } from '../ui'

// Turns the automatic stop on and off: when the call app releases the microphone, recording stops by
// itself and the notes are generated.
export function CallEndField(): React.JSX.Element {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.marola.getSettings().then(
      (settings) => setEnabled(settings.autoStop),
      (loadError: unknown) => setError(errorMessage(loadError))
    )
  }, [])

  async function toggle(value: boolean): Promise<void> {
    try {
      await window.marola.setAutoStop(value)
      setEnabled(value)
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  return (
    <div className="py-4 first:pt-0 last:pb-0">
      <Switch
        id="auto-stop"
        checked={enabled ?? true}
        disabled={enabled === null}
        onChange={(value) => void toggle(value)}
        label={t('Stop recording when the call ends')}
        description={t('When the call app (Meet in the browser, Teams, Zoom) releases the microphone, recording stops in 5 s and the notes are generated. You can choose to keep recording. A meeting without a call app does not stop by itself.')}
      />
      {error && <FieldError>{error}</FieldError>}
    </div>
  )
}

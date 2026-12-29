import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import { errorMessage } from '../format'
import { useWindowReturn } from '../shell'
import { Button, FieldError, Switch } from '../ui'

// Turns reading the call tab (Meet and Teams) on and off, and shows (or asks for) the Accessibility
// permission it needs.
export function MeetNamesField(): React.JSX.Element {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [access, setAccess] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.marola.getSettings().then(
      (settings) => setEnabled(settings.meetNames),
      (loadError: unknown) => setError(errorMessage(loadError))
    )
  }, [])

  // The permission is granted in System Settings, outside the app: check again when the person comes
  // back.
  useWindowReturn(() => void window.marola.getMeetAccess().then(setAccess, () => undefined))

  async function toggle(value: boolean): Promise<void> {
    try {
      await window.marola.setMeetNames(value)
      setEnabled(value)
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  return (
    <div className="py-4 first:pt-0 last:pb-0">
      <Switch
        id="meet-names"
        checked={enabled ?? true}
        disabled={enabled === null}
        onChange={(value) => void toggle(value)}
        label={t('Read the Meet and Teams call in Chrome')}
        description={t('While recording, reads the call in the Chrome tab: who is in the call, who is speaking (to name the voices) and whether you are muted (while muted, what you say stays out of the meeting). The call tab has to be the active tab of its window.')}
      />
      {enabled && access === false && (
        <div className="ml-12 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px] text-muted-foreground">
          <span className="min-w-48 flex-1">
            {t(
              'The macOS Accessibility permission is missing. After clicking, turn on Marola in System Settings > Privacy & Security > Accessibility.'
            )}
          </span>
          <Button id="meet-access" variant="outline" size="sm" onClick={() => void window.marola.requestMeetAccess()}>
            {t('Allow')}
          </Button>
        </div>
      )}
      {enabled && access === true && (
        <p className="ml-12 mt-2 text-[12.5px] text-muted-foreground">{t('Accessibility permission granted.')}</p>
      )}
      {error && <FieldError>{error}</FieldError>}
    </div>
  )
}

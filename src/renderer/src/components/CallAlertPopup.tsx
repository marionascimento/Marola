import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import type { CallAlert, CallAlertAction } from '../../../shared/types'
import { cn } from '../ui'
import { MarolaMark } from './Brand'

// View of the floating call alert window (src/main/call-popup.ts). The alert for an app using the
// microphone stays until it is answered (or until the app releases the microphone, which the main process
// tracks); the others go away when the bar at the bottom runs out (20 s, paused on hover). It also confirms
// a recording started from "Record", which does not show the app window (8 s), and reports a call switch
// while recording (src/shared/call-switch.ts): the recording moved to the new call, or the question when
// that is not certain.
export function CallAlertPopup(): React.JSX.Element | null {
  const [alert, setAlert] = useState<CallAlert | null>(null)
  // Each new alert restarts the entrance animation and the countdown.
  const [shown, setShown] = useState(0)

  useEffect(() => {
    const show = (next: CallAlert | null): void => {
      setAlert(next)
      setShown((count) => count + 1)
    }
    window.marola.getCallAlert().then((current) => current && show(current), () => undefined)
    return window.marola.onCallAlert(show)
  }, [])

  if (!alert) return null

  function answer(action: CallAlertAction): void {
    setAlert(null)
    void window.marola.answerCallAlert(action, alert?.id)
  }

  const [title, detail] =
    alert.kind === 'recording'
      ? [t('Recording started'), alert.title || alert.app || t('New meeting')]
      : alert.kind === 'switched'
      ? [
          t('Now recording: {title}', { title: alert.title ?? '' }),
          alert.previousTitle
            ? t('The call changed. The previous one was saved: {title}', { title: alert.previousTitle })
            : t('The call changed. The previous one was saved.')
        ]
      : alert.kind === 'ask-switch'
        ? [
            t('Did the call change?'),
            alert.previousTitle
              ? t('Still recording: {title}', { title: alert.previousTitle })
              : t('Still recording the same meeting')
          ]
        : [alert.event?.title || t('Meeting detected'), alert.app ?? t('The calendar event has started')]
  const button =
    'flex h-10 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-3 text-[13.5px] font-semibold text-foreground shadow-soft transition-colors hover:bg-accent'
  return (
    // The card sits inside the shadow margin; the close button is outside it, in the top left corner, and
    // only shows on hover, like macOS notifications.
    <div key={shown} id="call-banner" role="alert" className="animate-drop-in group absolute inset-0">
      <div className="absolute inset-3 flex items-center gap-3 overflow-hidden rounded-2xl border border-border bg-popover pl-3 pr-2.5 shadow-[0_10px_28px_-10px_rgb(0_0_0/0.35),0_2px_6px_rgb(0_0_0/0.08)]">
        <MarolaMark />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-foreground">{title}</p>
          {/* On a call switch the detail is longer (the previous meeting): up to two lines. */}
          <p
            className={cn(
              'text-[12.5px] text-muted-foreground',
              alert.kind === 'switched' || alert.kind === 'ask-switch' ? 'line-clamp-2 leading-snug' : 'truncate'
            )}
          >
            {detail}
          </p>
        </div>
        {alert.kind === 'recording' ? (
          <button id="call-open" onClick={() => answer('open')} className={button}>
            {t('Open')}
          </button>
        ) : alert.kind === 'switched' ? (
          <button id="call-discard" onClick={() => answer('discard')} className={button}>
            {t('Do not record')}
          </button>
        ) : alert.kind === 'ask-switch' ? (
          <>
            <button id="call-split" onClick={() => answer('split')} className={button} title={t('Split into a new meeting')}>
              <span className="size-2 rounded-full bg-coral" aria-hidden />
              {t('Split')}
            </button>
            <button id="call-same" onClick={() => answer('dismiss')} className={button}>
              {t('Same call')}
            </button>
          </>
        ) : (
          <button id="call-record" onClick={() => answer('record')} className={button}>
            <span className="size-2 rounded-full bg-coral" aria-hidden />
            {t('Record')}
          </button>
        )}
        {!(alert.kind === undefined && alert.appId) && (
          <span
            aria-hidden
            className="animate-countdown absolute bottom-0 left-0 h-[3px] w-full origin-left bg-subtle/60 group-hover:[animation-play-state:paused]"
            style={alert.kind === 'recording' ? { animationDuration: '8s' } : undefined}
            onAnimationEnd={(event) => {
              if (event.animationName === 'marola-countdown') answer('dismiss')
            }}
          />
        )}
      </div>
      <button
        id="call-dismiss"
        onClick={() => answer('dismiss')}
        aria-label={t('Close')}
        title={t('Close')}
        className="absolute left-1 top-1 z-10 flex size-5 items-center justify-center rounded-full border border-border bg-popover text-muted-foreground opacity-0 shadow-md transition-opacity duration-150 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
      >
        <X className="size-3" strokeWidth={2.5} />
      </button>
    </div>
  )
}

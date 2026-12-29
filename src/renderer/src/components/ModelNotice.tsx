import { Download, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getLocale, t } from '../../../shared/i18n'
import type { ModelState } from '../../../shared/types'
import { Button, cn, Spinner } from '../ui'

export function useModelState(): ModelState | null {
  const [state, setState] = useState<ModelState | null>(null)

  useEffect(() => {
    window.marola.getModelState().then(setState, () => undefined)
    return window.marola.onModelState(setState)
  }, [])

  return state
}

// Without the transcription model there is no recording: offers the download and follows it. With the model in
// place, it shows nothing.
export function ModelNotice({ className }: { className?: string }): React.JSX.Element | null {
  const state = useModelState()
  if (!state || state.status === 'ready') return null
  const { status, received, total, error } = state
  const percent = Math.min(100, Math.floor((received / total) * 100))
  return (
    <section
      id="model-notice"
      data-status={status}
      className={cn('rounded-2xl border border-border bg-card p-5 shadow-soft', className)}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-56 flex-1">
          <h2 className="text-[14.5px] font-semibold text-foreground">
            {status === 'missing' && t('Download the transcription model')}
            {status === 'downloading' && t('Downloading the transcription model')}
            {status === 'preparing' && t('Preparing the transcription model')}
          </h2>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
            {status === 'missing' &&
              t('It turns speech into text right here, and no audio is sent. It is {size} and downloads only once.', { size: megabytes(total) })}
            {status === 'downloading' && t('{received} of {total}. You can keep using Marola.', { received: megabytes(received), total: megabytes(total) })}
            {status === 'preparing' && t('Almost there: this can take a few minutes, only the first time.')}
          </p>
        </div>
        {status === 'missing' ? (
          <Button id="model-download" onClick={() => void window.marola.downloadModel()}>
            <Download />
            {error ? t('Try again') : t('Download')}
          </Button>
        ) : (
          <Button
            id="model-cancel"
            variant="outline"
            onClick={() => void window.marola.cancelModelDownload()}
          >
            {t('Cancel')}
          </Button>
        )}
      </div>
      {status === 'downloading' && (
        <div
          role="progressbar"
          aria-label={t('Downloading the transcription model')}
          aria-valuenow={percent}
          className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-coral transition-[width]" style={{ width: `${percent}%` }} />
        </div>
      )}
      {status === 'preparing' && <Spinner className="mt-4 size-4" />}
      {status === 'missing' && error && (
        <p className="mt-3 flex items-start gap-2 text-[13px] text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          {t('The download stopped: {error}. It goes on from where it was.', { error })}
        </p>
      )}
    </section>
  )
}

function megabytes(bytes: number): string {
  return `${Math.round(bytes / 1e6).toLocaleString(getLocale())} MB`
}

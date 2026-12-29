import { RefreshCw } from 'lucide-react'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { t } from '../../../shared/i18n'
import { errorMessage } from '../format'
import { Button, cn, FieldError } from '../ui'

// Wait after the last keystroke before saving.
const SAVE_MS = 800

// For callers that need the text in the database now (the meeting editor opens with it): saves
// whatever is still waiting. Resolves to false if it could not save (the error shows in the field).
export interface MyNotesHandle {
  flush(): Promise<boolean>
}

// "My notes" of a meeting that has ended: the person can keep writing, and the text saves itself
// shortly after typing stops, on blur and on leaving the meeting.
export function MyNotesField({
  ref,
  meetingId,
  value,
  generating,
  onSaved,
  onRegenerate
}: {
  ref?: Ref<MyNotesHandle>
  meetingId: number
  value: string
  // The meeting notes are being generated (from here, the header or the menu).
  generating: boolean
  onSaved(myNotes: string): void
  // Generates the notes again so the summary considers what was written (absent without notes or
  // while generating).
  onRegenerate?(): void
}): React.JSX.Element {
  const [text, setText] = useState(value)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [error, setError] = useState<string | null>(null)
  // The text the notes were last generated with (or the one from when the meeting opened).
  const [generatedWith, setGeneratedWith] = useState(value)
  const area = useRef<HTMLTextAreaElement>(null)
  const latest = useRef(value)
  const saved = useRef(value)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The text when the running generation started: main reads the notes at its start, so that is what
  // the result reflects. Anything written meanwhile waits for the next one.
  const generationText = useRef(value)
  const wasGenerating = useRef(generating)

  useImperativeHandle(ref, () => ({ flush: save }))

  useEffect(() => {
    if (generating === wasGenerating.current) return
    wasGenerating.current = generating
    if (generating) generationText.current = latest.current
    else setGeneratedWith(generationText.current)
  }, [generating])

  // The field grows with the text. In a hidden tab it measures zero, so the measuring waits until it
  // shows up (the ResizeObserver reports it), and it follows the width.
  useLayoutEffect(() => {
    const element = area.current
    if (!element) return
    const fit = (): void => {
      if (element.offsetParent === null) return
      element.style.height = 'auto'
      element.style.height = `${element.scrollHeight + 2}px`
    }
    fit()
    // On the next frame: resizing inside the observer callback counts as a loop for Chromium.
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    observer.observe(element)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [text])

  // Leaving the meeting with an unsaved change. If it fails, there is no screen left to show it.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      if (latest.current !== saved.current) {
        window.marola.updateMeeting(meetingId, { myNotes: latest.current }).catch(() => undefined)
      }
    },
    [meetingId]
  )

  async function save(): Promise<boolean> {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const next = latest.current
    if (next === saved.current) return true
    setStatus('saving')
    try {
      await window.marola.updateMeeting(meetingId, { myNotes: next })
      saved.current = next
      setError(null)
      setStatus(latest.current === next ? 'saved' : 'idle')
      onSaved(next)
      return true
    } catch (saveError) {
      setError(errorMessage(saveError))
      setStatus('idle')
      return false
    }
  }

  function change(next: string): void {
    setText(next)
    latest.current = next
    setStatus('idle')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(), SAVE_MS)
  }

  return (
    <div>
      <textarea
        id="my-notes"
        ref={area}
        value={text}
        onChange={(event) => change(event.target.value)}
        onBlur={() => void save()}
        rows={4}
        placeholder={t('Write what you want to remember from this meeting.')}
        aria-label={t('My notes')}
        className={cn(
          'block w-full resize-none overflow-hidden rounded-xl border border-border bg-card p-5 text-[15px] leading-relaxed text-foreground shadow-soft',
          'placeholder:text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60'
        )}
      />
      <div className="mt-2 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground">
        <span id="my-notes-status" aria-live="polite">
          {status === 'saving' ? t('Saving...') : status === 'saved' ? t('Saved') : ''}
        </span>
        {/* The summary only includes what was written later once the notes are generated again. */}
        {onRegenerate && text !== generatedWith && (
          <Button
            id="my-notes-regenerate"
            variant="ghost"
            size="sm"
            onClick={() =>
              void save().then((ok) => {
                // If saving failed, the notes would use the old text: leave the error in the field.
                if (!ok) return
                setGeneratedWith(latest.current)
                onRegenerate()
              })
            }
            title={t('The AI rewrites the summary with these notes')}
          >
            <RefreshCw />
            {t('Generate the notes again with these notes')}
          </Button>
        )}
      </div>
      {error && <FieldError>{t('Could not save: {error}', { error })}</FieldError>}
    </div>
  )
}

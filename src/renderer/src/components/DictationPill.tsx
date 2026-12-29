import { useEffect, useRef, useState } from 'react'
import { t } from '../../../shared/i18n'
import type { DictationPillState } from '../../../shared/types'
import { startMicrophoneCapture, type Capture } from '../audio/capture'
import { errorMessage } from '../format'
import { fillNodes, Spinner, WaveBars } from '../ui'

// Dictation sounds, synthesized here: two short notes, rising at the start and falling at the end.
let soundContext: AudioContext | null = null
function playSound(sound: 'start' | 'stop'): void {
  soundContext ??= new AudioContext()
  const context = soundContext
  const notes = sound === 'start' ? [660, 990] : [990, 660]
  notes.forEach((frequency, index) => {
    const at = context.currentTime + index * 0.09
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(0.12, at + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.08)
    oscillator.connect(gain).connect(context.destination)
    oscillator.start(at)
    oscillator.stop(at + 0.09)
  })
}

// View of the dictation pill (src/main/dictation/dictation-pill.ts): opens the microphone when the key is
// pressed and sends the audio to the main process; shows the voice level and the latest words while the
// user speaks, and then the outcome (copied, nothing heard, error).
export function DictationPill(): React.JSX.Element | null {
  const [state, setState] = useState<DictationPillState>({ phase: 'idle' })
  const [level, setLevel] = useState<number | null>(null)
  const capture = useRef<Promise<Capture> | null>(null)

  useEffect(() => {
    // The microphone closes when the speech ends (and tells the main process, which waits for the last
    // blocks before transcribing the end).
    const closeMic = (): void => {
      const opening = capture.current
      if (!opening) return
      capture.current = null
      opening.then(
        (open) => {
          open.stop()
          window.marola.dictationMicClosed(null)
        },
        () => undefined
      )
    }
    const openMic = (): void => {
      if (capture.current) return
      // No echo to cancel (nobody on the other side) and no automatic gain: the real level tells whether
      // there was speech (the main process ignores a dictation without voice).
      const opening = startMicrophoneCapture((samples) => window.marola.sendDictationAudio(samples), {
        echoCancellation: false,
        autoGainControl: false
      })
      capture.current = opening
      opening.catch((error) => {
        if (capture.current === opening) capture.current = null
        window.marola.dictationMicClosed(errorMessage(error))
      })
    }
    const offPill = window.marola.onDictationPill((next) => {
      if (next.phase === 'prepare' || next.phase === 'listening') openMic()
      else closeMic()
      setState(next)
    })
    const offSound = window.marola.onDictationSound(playSound)
    return () => {
      offPill()
      offSound()
    }
  }, [])

  // Voice level for the bars, while listening.
  useEffect(() => {
    if (state.phase !== 'listening') {
      setLevel(null)
      return
    }
    const timer = setInterval(() => {
      capture.current?.then((open) => setLevel(open.level()), () => undefined)
    }, 100)
    return () => clearInterval(timer)
  }, [state.phase])

  if (state.phase === 'idle' || state.phase === 'prepare') return null
  return (
    <div id="dictation-pill" role="status" className="absolute inset-x-0 bottom-2 flex justify-center">
      <div className="animate-drop-in flex h-11 max-w-[420px] items-center gap-3 rounded-full border border-border bg-popover px-4 text-[13.5px] text-foreground shadow-[0_10px_28px_-10px_rgb(0_0_0/0.35),0_2px_6px_rgb(0_0_0/0.08)]">
        {state.phase === 'listening' ? (
          <>
            <WaveBars level={level} />
            <span className={state.text ? 'min-w-0 truncate' : 'text-muted-foreground'}>{state.text || t('Listening…')}</span>
            {state.handsFree && <span className="shrink-0 text-[12px] text-subtle">{t('hands-free')}</span>}
          </>
        ) : state.phase === 'processing' ? (
          <>
            <Spinner className="size-3.5" />
            <span className="text-muted-foreground">{t('Transcribing…')}</span>
          </>
        ) : state.phase === 'copied' ? (
          <span className="min-w-0 truncate">
            {fillNodes(t('{copied} paste with ⌘V'), {
              copied: <strong className="font-semibold">{t('Copied:')}</strong>
            })}
          </span>
        ) : state.phase === 'learned' ? (
          <span className="min-w-0 truncate">
            <strong className="font-semibold">{t('Added to dictionary:')}</strong> {state.words.join(', ')}
          </span>
        ) : state.phase === 'empty' ? (
          <span className="text-muted-foreground">{t('I heard nothing')}</span>
        ) : (
          <span className="min-w-0 truncate text-destructive">{state.message}</span>
        )}
      </div>
    </div>
  )
}

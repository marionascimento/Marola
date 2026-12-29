import { useMemo, type ReactNode } from 'react'
import { t } from '../../../shared/i18n'
import { speakerLabel } from '../../../shared/speakers'
import type { AudioChannel, StoredSegment } from '../../../shared/types'
import { formatClock } from '../format'
import { cn } from '../ui'

export function Transcript({
  segments,
  speakerNames = {}
}: {
  segments: StoredSegment[]
  speakerNames?: Record<string, string>
}): React.JSX.Element {
  const ordered = useMemo(() => [...segments].sort((a, b) => a.startSec - b.startSec), [segments])
  return (
    <ol id="transcript" className="space-y-5">
      {ordered.map((segment) => (
        <TranscriptRow
          key={`${segment.channel}-${segment.startSec}`}
          channel={segment.channel}
          startSec={segment.startSec}
          speaker={segment.channel === 'mic' ? t('You') : speakerLabel(segment.speaker, speakerNames)}
        >
          {segment.text}
        </TranscriptRow>
      ))}
    </ol>
  )
}

// One utterance: time, speaker (you in coral) and text. `live` is the provisional text of whoever is still
// speaking.
export function TranscriptRow({
  channel,
  startSec,
  speaker,
  live = false,
  children
}: {
  channel: AudioChannel
  startSec: number
  speaker: string
  live?: boolean
  children: ReactNode
}): React.JSX.Element {
  return (
    <li data-channel={channel} className="grid grid-cols-[44px_minmax(0,1fr)] gap-3 sm:grid-cols-[52px_minmax(0,1fr)]">
      <span className="pt-0.5 text-[12px] font-medium tabular-nums text-subtle">{formatClock(startSec)}</span>
      <div className="min-w-0">
        <p className={cn('text-[12.5px] font-semibold', channel === 'mic' ? 'text-coral' : 'text-foreground')}>{speaker}</p>
        <p
          className={cn(
            'mt-0.5 text-[15px] leading-relaxed',
            live ? 'italic text-muted-foreground' : 'text-foreground/85'
          )}
        >
          {children}
        </p>
      </div>
    </li>
  )
}

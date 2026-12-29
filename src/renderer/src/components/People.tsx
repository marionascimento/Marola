import { cn } from '../ui'

// Avatars with the initials of each participant. The tone comes from the name, so a person always has the
// same color.
const TONES = [
  'bg-primary text-primary-foreground',
  'bg-coral-soft text-coral',
  'bg-accent text-foreground',
  'bg-card text-muted-foreground border border-border'
]

// "Ana, Bruno; Carla" (as typed or as it comes from the calendar) becomes a list.
export function splitPeople(text: string | null | undefined): string[] {
  return (text ?? '')
    .split(/[,;\n]/)
    .map((name) => name.trim())
    .filter(Boolean)
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const first = words[0] ?? '?'
  const last = words.length > 1 ? words[words.length - 1] : ''
  // "Participant 2" becomes "P2".
  if (/^\d+$/.test(last)) return `${first[0]}${last}`.toUpperCase()
  return `${first[0] ?? ''}${last[0] ?? ''}`.toUpperCase()
}

function tone(name: string): string {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return TONES[hash % TONES.length]
}

export function PersonAvatar({ name, size = 'sm' }: { name: string; size?: 'sm' | 'md' }): React.JSX.Element {
  return (
    <span
      title={name}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold ring-2 ring-background',
        size === 'sm' ? 'size-[22px] text-[9px]' : 'size-7 text-[11px]',
        tone(name)
      )}
    >
      {initials(name)}
    </span>
  )
}

export function AvatarStack({ people, max = 3 }: { people: string[]; max?: number }): React.JSX.Element {
  const shown = people.slice(0, max)
  const rest = people.length - shown.length
  return (
    <span className="flex shrink-0 items-center -space-x-1.5">
      {shown.map((name) => (
        <PersonAvatar key={name} name={name} />
      ))}
      {rest > 0 && (
        <span className="inline-flex size-[22px] items-center justify-center rounded-full bg-muted text-[9px] font-semibold text-muted-foreground ring-2 ring-background">
          +{rest}
        </span>
      )}
    </span>
  )
}

export function firstNames(people: string[]): string {
  return people.map((name) => name.split(/\s+/)[0]).join(', ')
}

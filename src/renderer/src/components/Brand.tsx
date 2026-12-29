import { cn } from '../ui'

// The Marola mark: two waves and the coral dot (the same drawing as the menu bar icon). `small`: the 20 px
// version (cards, footers).
export function MarolaMark({ small = false }: { small?: boolean }): React.JSX.Element {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center bg-primary text-primary-foreground',
        small ? 'size-5 rounded-md' : 'size-7 rounded-lg'
      )}
    >
      <svg viewBox="0 0 24 24" className={small ? 'size-3' : 'size-4'} fill="none">
        <path
          d="M3 14c2.2 0 2.2-3 4.5-3s2.3 3 4.5 3 2.2-3 4.5-3 2.3 3 4.5 3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M3 18.5c2.2 0 2.2-2 4.5-2s2.3 2 4.5 2 2.2-2 4.5-2 2.3 2 4.5 2"
          stroke="currentColor"
          strokeOpacity=".45"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="17" cy="6.5" r="2" className="fill-coral" />
      </svg>
    </span>
  )
}

export function MarolaWordmark(): React.JSX.Element {
  return (
    <span className="flex items-center gap-2">
      <MarolaMark />
      <span className="font-display text-[17px] font-semibold text-foreground">Marola</span>
    </span>
  )
}

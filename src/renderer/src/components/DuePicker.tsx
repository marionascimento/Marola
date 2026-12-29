import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { getLocale, t } from '../../../shared/i18n'
import { dueLabel, localDate, plusDays } from '../../../shared/tasks'
import { buttonClass, cn } from '../ui'

// Initials from Sunday to Saturday (January 1st, 2023 was a Sunday).
function weekdayInitials(): string[] {
  return Array.from({ length: 7 }, (_, index) =>
    new Date(2023, 0, 1 + index).toLocaleDateString(getLocale(), { weekday: 'narrow' })
  )
}

// Distance from the panel to the button and to the window edge.
const GAP = 4
const MARGIN = 8

// Due date of a task: the button (the due date chip or the calendar icon) opens a calendar, and a
// click on a day saves. It closes on choosing, clicking outside or Esc. The "..." menu also opens it,
// so the open state comes from outside.
export function DuePicker({
  value,
  now,
  open,
  onOpenChange,
  onPick,
  title,
  className,
  children
}: {
  value: string | null
  now: number
  open: boolean
  onOpenChange(open: boolean): void
  onPick(dueDate: string | null): void
  title: string
  className?: string
  children: ReactNode
}): React.JSX.Element {
  const root = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState({ above: false, right: false })

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent): void => {
      if (!root.current?.contains(event.target as Node)) onOpenChange(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      onOpenChange(false)
      button.current?.focus()
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onOpenChange])

  // Opens below the button and to the right; flips up or to the left when it does not fit.
  useLayoutEffect(() => {
    if (!open || !button.current || !panel.current) return
    const anchor = button.current.getBoundingClientRect()
    const { width, height } = panel.current.getBoundingClientRect()
    setPlace({
      above: anchor.bottom + GAP + height > window.innerHeight - MARGIN && anchor.top - GAP - height >= MARGIN,
      right: anchor.left + width > window.innerWidth - MARGIN
    })
  }, [open])

  return (
    <span ref={root} className="relative inline-flex">
      <button
        ref={button}
        type="button"
        title={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className={className}
      >
        {children}
      </button>
      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label={t('Due date')}
          className={cn(
            'animate-fade-up absolute z-50 w-[280px] rounded-lg border border-border bg-popover p-2 text-foreground shadow-float [-webkit-app-region:no-drag]',
            place.above ? 'bottom-full mb-1' : 'top-full mt-1',
            place.right ? 'right-0' : 'left-0'
          )}
        >
          <Calendar
            value={value}
            now={now}
            onPick={(dueDate) => {
              onOpenChange(false)
              onPick(dueDate)
            }}
          />
        </div>
      )}
    </span>
  )
}

function Calendar({
  value,
  now,
  onPick
}: {
  value: string | null
  now: number
  onPick(dueDate: string | null): void
}): React.JSX.Element {
  const today = localDate(now)
  const [shown, setShown] = useState(() => {
    const [year, month] = (value ?? today).split('-').map(Number)
    return { year, month: month - 1 }
  })
  // The due day (or today) starts focused: Enter confirms and Tab walks through the days. No
  // scrolling: focus comes before the panel flips up and would scroll the list for nothing.
  const focusDay = useRef<HTMLButtonElement>(null)
  useEffect(() => focusDay.current?.focus({ preventScroll: true }), [])

  const shortcuts = [
    { label: t('Today'), date: today },
    { label: t('Tomorrow'), date: plusDays(now, 1) },
    { label: t('Next Monday'), date: plusDays(now, (8 - new Date(now).getDay()) % 7 || 7) }
  ]
  // Always six weeks, so the panel keeps its height between months.
  const offset = new Date(shown.year, shown.month, 1).getDay()
  const days = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(shown.year, shown.month, 1 - offset + index, 12)
    return { date: localDate(date.getTime()), day: date.getDate(), inMonth: date.getMonth() === shown.month, ms: date.getTime() }
  })

  function move(months: number): void {
    setShown(({ year, month }) => {
      const date = new Date(year, month + months, 1)
      return { year: date.getFullYear(), month: date.getMonth() }
    })
  }

  return (
    <>
      <div className="flex gap-1 pb-2">
        {shortcuts.map((shortcut) => (
          <button
            key={shortcut.label}
            type="button"
            title={dueLabel(shortcut.date, now)}
            onClick={() => onPick(shortcut.date)}
            className={cn(
              'h-7 flex-auto whitespace-nowrap rounded-md px-2 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
              shortcut.date === value ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-accent'
            )}
          >
            {shortcut.label}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-border pt-2">
        <p className="pl-1.5 text-[13px] font-semibold first-letter:uppercase">
          {new Date(shown.year, shown.month, 1).toLocaleDateString(getLocale(), { month: 'long', year: 'numeric' })}
        </p>
        <div className="flex">
          <button type="button" aria-label={t('Previous month')} className={buttonClass('ghost', 'icon-sm')} onClick={() => move(-1)}>
            <ChevronLeft />
          </button>
          <button type="button" aria-label={t('Next month')} className={buttonClass('ghost', 'icon-sm')} onClick={() => move(1)}>
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="mt-1 grid grid-cols-7 text-center text-[11px] font-medium text-subtle">
        {weekdayInitials().map((weekday, index) => (
          <span key={index} className="py-1">
            {weekday}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {days.map((day) => {
          const selected = day.date === value
          const isToday = day.date === today
          return (
            <button
              key={day.date}
              ref={selected || (!value && isToday) ? focusDay : undefined}
              type="button"
              data-date={day.date}
              aria-label={new Date(day.ms).toLocaleDateString(getLocale(), { day: 'numeric', month: 'long', year: 'numeric' })}
              aria-pressed={selected}
              onClick={() => onPick(day.date)}
              className={cn(
                'h-8 rounded-md text-[12.5px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                selected
                  ? 'bg-primary font-semibold text-primary-foreground'
                  : cn('hover:bg-accent', day.inMonth ? 'text-foreground' : 'text-subtle', isToday && 'font-semibold ring-1 ring-inset ring-input')
              )}
            >
              {day.day}
            </button>
          )
        })}
      </div>
      {value && (
        <div className="mt-2 border-t border-border pt-2">
          <button type="button" className={buttonClass('danger', 'sm', 'w-full')} onClick={() => onPick(null)}>
            {t('Remove the due date')}
          </button>
        </div>
      )}
    </>
  )
}

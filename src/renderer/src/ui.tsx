import { ChevronDown, LoaderCircle, Trash2, X } from 'lucide-react'
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes
} from 'react'
import { t } from '../../shared/i18n'

// Basic components, without a component library: native select, a switch over a checkbox and a simple menu.

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ')
}

// Fills the {name} placeholders of a translated sentence (already through t, without params) with elements.
export function fillNodes(text: string, nodes: Record<string, ReactNode>): ReactNode[] {
  return text
    .split(/\{(\w+)\}/)
    .map((part, index) => (index % 2 === 1 ? <Fragment key={index}>{nodes[part]}</Fragment> : part))
}

type ButtonVariant = 'default' | 'outline' | 'secondary' | 'ghost' | 'record' | 'pill' | 'danger' | 'destructive'
type ButtonSize = 'default' | 'sm' | 'lg' | 'icon' | 'icon-sm'

const VARIANTS: Record<ButtonVariant, string> = {
  default: 'bg-primary text-primary-foreground shadow-soft hover:bg-primary/88',
  outline: 'border border-input bg-card text-foreground shadow-soft hover:bg-accent',
  secondary: 'bg-muted text-foreground hover:bg-accent',
  ghost: 'text-muted-foreground hover:bg-accent hover:text-foreground',
  record: 'bg-coral text-coral-foreground shadow-soft hover:bg-coral/90 focus-visible:ring-coral/50',
  pill: 'border border-input bg-card text-foreground shadow-soft hover:bg-accent',
  danger: 'text-destructive hover:bg-destructive/8',
  destructive: 'bg-destructive text-white shadow-soft hover:bg-destructive/90 focus-visible:ring-destructive/50'
}

const SIZES: Record<ButtonSize, string> = {
  default: 'h-9 px-4',
  sm: 'h-8 px-3 text-[13px]',
  lg: 'h-11 px-6 text-[15px]',
  icon: 'size-9',
  'icon-sm': 'size-8'
}

export function buttonClass(variant: ButtonVariant = 'default', size: ButtonSize = 'default', className?: string): string {
  return cn(
    'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50',
    '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
    variant === 'pill' ? 'rounded-full' : 'rounded-md',
    VARIANTS[variant],
    SIZES[size],
    className
  )
}

export function Button({
  variant,
  size,
  className,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }): React.JSX.Element {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />
}

export function Spinner({ className }: { className?: string }): React.JSX.Element {
  return <LoaderCircle aria-hidden className={cn('animate-spin', className)} />
}

export const inputClass =
  'w-full min-w-0 rounded-md border border-input bg-card px-3 text-[14px] text-foreground shadow-soft outline-none transition-colors placeholder:text-subtle focus:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:opacity-60'

// Native select (accessible, with the macOS menu), with an optional icon on the left.
export function Select({
  icon,
  size = 'sm',
  className,
  children,
  ...props
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> & {
  icon?: ReactNode
  size?: 'sm' | 'md'
}): React.JSX.Element {
  return (
    <span className={cn('relative inline-flex min-w-0 items-center', className)}>
      {icon && (
        <span className="pointer-events-none absolute left-2.5 text-muted-foreground [&_svg]:size-3.5">{icon}</span>
      )}
      <select
        {...props}
        className={cn(
          'w-full min-w-0 appearance-none truncate rounded-md border border-input bg-card pr-8 font-medium text-foreground shadow-soft outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50',
          size === 'sm' ? 'h-8 text-[13px]' : 'h-10 text-[14px]',
          icon ? 'pl-8' : 'pl-3'
        )}
      >
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 size-3.5 text-muted-foreground" />
    </span>
  )
}

// Switch over a real checkbox (used by the keyboard and by the automated tests).
export function Switch({
  id,
  checked,
  disabled,
  onChange,
  label,
  description
}: {
  id: string
  checked: boolean
  disabled?: boolean
  onChange(checked: boolean): void
  label: ReactNode
  description?: ReactNode
}): React.JSX.Element {
  return (
    <label htmlFor={id} className={cn('flex items-start gap-3', disabled ? 'opacity-60' : 'cursor-pointer')}>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span
        aria-hidden
        className="relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full bg-subtle/45 transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-background after:shadow-soft after:transition-transform peer-checked:bg-primary peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-ring/60"
      />
      <span className="min-w-0">
        <span className="block text-[13.5px] font-medium text-foreground">{label}</span>
        {description && <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{description}</span>}
      </span>
    </label>
  )
}

// Actions menu ("..." button): closes on select, on a click outside or with Esc. The button is only the
// icon, unless `variant`/`size` say otherwise (a button with text).
export function Menu({
  id,
  label,
  trigger,
  variant = 'ghost',
  size = 'icon-sm',
  panelClassName,
  children
}: {
  id?: string
  label: string
  trigger: ReactNode
  variant?: ButtonVariant
  size?: ButtonSize
  panelClassName?: string
  children(close: () => void): ReactNode
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={root} className="relative">
      <Button
        id={id}
        variant={variant}
        size={size}
        aria-label={size === 'icon-sm' || size === 'icon' ? label : undefined}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {trigger}
      </Button>
      {open && (
        <div
          role="menu"
          className={cn(
            'animate-fade-up absolute top-full z-50 mt-1 rounded-lg border border-border bg-popover p-1 shadow-float [-webkit-app-region:no-drag]',
            // `cn` does not resolve class conflicts: width and side come together from here.
            panelClassName ?? 'right-0 w-56'
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

export function MenuItem({
  icon,
  children,
  onSelect,
  destructive = false,
  disabled = false
}: {
  icon: ReactNode
  children: ReactNode
  onSelect(): void
  destructive?: boolean
  disabled?: boolean
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13.5px] transition-colors disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
        destructive ? 'text-destructive hover:bg-destructive/8' : 'text-foreground hover:bg-accent'
      )}
    >
      {icon}
      {children}
    </button>
  )
}

// With `onClose`, it gets a close button.
export function Alert({
  tone,
  icon,
  children,
  id,
  className,
  onClose
}: {
  tone: 'danger' | 'warning' | 'info'
  icon?: ReactNode
  children: ReactNode
  id?: string
  className?: string
  onClose?(): void
}): React.JSX.Element {
  return (
    <div
      id={id}
      role={tone === 'info' ? 'status' : 'alert'}
      className={cn(
        'flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[13.5px] leading-relaxed [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0',
        tone === 'danger' && 'border-destructive/25 bg-destructive-soft text-destructive',
        tone === 'warning' && 'border-warning/30 bg-warning-soft text-foreground [&_svg]:text-warning',
        tone === 'info' && 'border-border bg-card text-muted-foreground',
        className
      )}
    >
      {icon}
      <div className="min-w-0 flex-1">{children}</div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label={t('Dismiss the notice')}
          title={t('Close')}
          className="-my-0.5 -mr-1.5 inline-flex size-6 shrink-0 items-center justify-center rounded opacity-70 transition-opacity hover:opacity-100 [&_svg]:mt-0 [&_svg]:size-3.5"
        >
          <X />
        </button>
      )}
    </div>
  )
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }): React.JSX.Element {
  return (
    <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center">
      <p className="text-[14px] font-semibold text-foreground">{title}</p>
      {children && <div className="mt-1 text-[13px] text-muted-foreground">{children}</div>}
    </div>
  )
}

// Bars that rise with the volume (RMS) of the microphone or the call.
const BAR_WEIGHTS = [0.55, 0.9, 1, 0.75, 0.95, 0.6]

export function WaveBars({
  level,
  className,
  barClassName = 'bg-coral'
}: {
  level: number | null
  className?: string
  barClassName?: string
}): React.JSX.Element {
  // Normal speech has an RMS of about 0.02 to 0.2; the square root keeps the bars readable.
  const loudness = level === null ? 0 : Math.min(1, Math.sqrt(level) * 2.4)
  return (
    <span aria-hidden className={cn('flex h-5 items-center gap-0.5', className)}>
      {BAR_WEIGHTS.map((weight, index) => (
        <span
          key={index}
          className={cn('w-0.5 rounded-full transition-[height] duration-150', barClassName)}
          style={{ height: `${Math.round(Math.max(0.18, loudness * weight) * 100)}%`, opacity: level === null ? 0.35 : 1 }}
        />
      ))}
    </span>
  )
}

// Settings row: title and description on the left, control on the right (stacked in narrow windows).
export function SettingRow({
  title,
  description,
  htmlFor,
  children
}: {
  title: string
  description?: ReactNode
  htmlFor?: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
      <div className="min-w-0 sm:max-w-md">
        {/* Without a control to label (text or a button on the right), the title is plain text. */}
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-[14px] font-semibold text-foreground">
            {title}
          </label>
        ) : (
          <p className="text-[14px] font-semibold text-foreground">{title}</p>
        )}
        {description && <div className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground">{description}</div>}
      </div>
      <div className="w-full min-w-0 sm:w-72 sm:shrink-0">{children}</div>
    </div>
  )
}

export function FieldError({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <p role="alert" className="mt-1.5 text-[12.5px] text-destructive">
      {children}
    </p>
  )
}

// Dialog over the view: dimmed backdrop, closed by Esc or a click outside (unless `locked`). In narrow
// windows it takes the full width at the bottom; `size` "lg" becomes full screen there.
export function Dialog({
  labelledBy,
  describedBy,
  role = 'dialog',
  size = 'sm',
  locked = false,
  onClose,
  children
}: {
  labelledBy: string
  describedBy?: string
  role?: 'dialog' | 'alertdialog'
  size?: 'sm' | 'md' | 'lg' | 'xl'
  locked?: boolean
  onClose(): void
  children: ReactNode
}): React.JSX.Element {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !locked) {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [locked, onClose])

  return (
    // Keeps the window from being dragged under the dialog (it comes after the bars in the page).
    <div
      className={cn(
        'fixed inset-0 z-[60] flex justify-center [-webkit-app-region:no-drag]',
        size === 'lg' || size === 'xl' ? 'items-stretch sm:items-center sm:p-6' : 'items-end p-4 sm:items-center'
      )}
    >
      <div className="animate-fade-in absolute inset-0 bg-black/40" aria-hidden onClick={locked ? undefined : onClose} />
      <div
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className={cn(
          'animate-fade-up relative flex w-full flex-col overflow-hidden border border-border bg-popover shadow-float',
          size === 'sm' && 'max-w-sm rounded-2xl',
          size === 'md' && 'max-h-[calc(100vh-2rem)] max-w-lg rounded-2xl',
          size === 'lg' && 'max-w-2xl sm:max-h-[calc(100vh-3rem)] sm:rounded-2xl',
          size === 'xl' && 'h-full max-w-5xl sm:h-[min(calc(100vh-3rem),860px)] sm:rounded-2xl'
        )}
      >
        {children}
      </div>
    </div>
  )
}

// Confirmation of an action that cannot be undone (delete). Esc or a click outside cancels; the focus
// starts on "Cancel".
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  busy = false,
  error,
  onConfirm,
  onCancel
}: {
  title: string
  description: ReactNode
  confirmLabel: string
  busy?: boolean
  error?: string | null
  onConfirm(): void
  onCancel(): void
}): React.JSX.Element {
  return (
    <Dialog role="alertdialog" labelledBy="confirm-title" describedBy="confirm-description" locked={busy} onClose={onCancel}>
      <div className="p-5">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive-soft text-destructive">
            <Trash2 className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 id="confirm-title" className="text-[16px] font-semibold leading-snug text-foreground">
              {title}
            </h2>
            <div id="confirm-description" className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">
              {description}
            </div>
          </div>
        </div>
        {error && <FieldError>{error}</FieldError>}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" autoFocus onClick={onCancel} disabled={busy}>
            {t('Cancel')}
          </Button>
          <Button id="confirm-action" variant="destructive" onClick={onConfirm} disabled={busy}>
            {busy ? <Spinner /> : <Trash2 />}
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

// Name of an icon-only button, shown on hover (or on keyboard focus). It has a fixed position on the screen
// so the sidebar, which hides its overflow while opening and closing, does not clip it.
export function Tooltip({
  label,
  side = 'top',
  children
}: {
  label: string
  side?: 'top' | 'right'
  children: ReactElement
}): React.JSX.Element {
  const anchor = useRef<HTMLSpanElement>(null)
  const tip = useRef<HTMLSpanElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)

  // Centered on the button, without crossing the window edge (the sidebar icons sit right next to it).
  useLayoutEffect(() => {
    const element = tip.current
    if (!element || !position) return
    const width = element.offsetWidth
    const left =
      side === 'top' ? Math.min(Math.max(8, position.x - width / 2), window.innerWidth - width - 8) : position.x + 8
    element.style.left = `${left}px`
  }, [position, side])

  function show(): void {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const rect = anchor.current?.getBoundingClientRect()
      if (!rect) return
      setPosition(side === 'top' ? { x: rect.left + rect.width / 2, y: rect.top } : { x: rect.right, y: rect.top + rect.height / 2 })
    }, 250)
  }

  function hide(): void {
    if (timer.current) clearTimeout(timer.current)
    setPosition(null)
  }

  useEffect(() => hide, [])

  return (
    <span ref={anchor} className="inline-flex" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onClick={hide}>
      {children}
      {position && (
        <span
          ref={tip}
          role="tooltip"
          style={{ left: position.x, top: position.y }}
          className={cn(
            'animate-fade-in pointer-events-none fixed z-[80] whitespace-nowrap rounded-md bg-primary px-2 py-1 text-[12px] font-medium text-primary-foreground shadow-float',
            side === 'top' ? '-mt-1.5 -translate-y-full' : '-translate-y-1/2'
          )}
        >
          {label}
        </span>
      )}
    </span>
  )
}

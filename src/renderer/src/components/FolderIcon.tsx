import {
  Briefcase,
  Building2,
  CalendarCheck,
  Code,
  FileText,
  Folder as FolderGlyph,
  Handshake,
  Hash,
  SquareKanban,
  Lightbulb,
  Mic,
  Star,
  UserRound,
  Users,
  type LucideIcon
} from 'lucide-react'
import type { FolderColor, FolderIconName } from '../../../shared/folders'
import { t } from '../../../shared/i18n'
import { cn } from '../ui'

// Drawing for each icon key of folders and templates (shared/icons.ts).
export const FOLDER_GLYPHS: Record<FolderIconName, LucideIcon> = {
  folder: FolderGlyph,
  'file-text': FileText,
  hash: Hash,
  briefcase: Briefcase,
  users: Users,
  'calendar-check': CalendarCheck,
  kanban: SquareKanban,
  handshake: Handshake,
  'user-round': UserRound,
  mic: Mic,
  star: Star,
  building: Building2,
  code: Code,
  lightbulb: Lightbulb
}

// Names for the screen reader.
export function folderIconLabel(icon: FolderIconName): string {
  const labels: Record<FolderIconName, string> = {
    folder: t('folder'),
    'file-text': t('document'),
    hash: t('hash sign'),
    briefcase: t('briefcase'),
    users: t('people'),
    'calendar-check': t('calendar'),
    kanban: t('board'),
    handshake: t('handshake'),
    'user-round': t('person'),
    mic: t('microphone'),
    star: t('star'),
    building: t('company'),
    code: t('code'),
    lightbulb: t('idea')
  }
  return labels[icon]
}

export function folderColorLabel(color: FolderColor): string {
  const labels: Record<FolderColor, string> = {
    graphite: t('graphite'),
    coral: t('coral'),
    blue: t('blue'),
    green: t('green'),
    purple: t('purple'),
    amber: t('amber')
  }
  return labels[color]
}

// Color of the drawing and of the soft background for each color key.
export const FOLDER_TONES: Record<FolderColor, { text: string; soft: string; dot: string }> = {
  graphite: { text: 'text-foreground/75', soft: 'bg-muted', dot: 'bg-foreground/70' },
  coral: { text: 'text-coral', soft: 'bg-coral-soft', dot: 'bg-coral' },
  blue: { text: 'text-sky-600 dark:text-sky-400', soft: 'bg-sky-500/12', dot: 'bg-sky-500' },
  green: { text: 'text-emerald-600 dark:text-emerald-400', soft: 'bg-emerald-500/12', dot: 'bg-emerald-500' },
  purple: { text: 'text-violet-600 dark:text-violet-400', soft: 'bg-violet-500/12', dot: 'bg-violet-500' },
  amber: { text: 'text-amber-600 dark:text-amber-400', soft: 'bg-amber-500/14', dot: 'bg-amber-500' }
}

// Folder icon: only the colored drawing, or in a small square with the soft background (`boxed`).
export function FolderIcon({
  icon,
  color,
  boxed = false,
  className
}: {
  icon: FolderIconName
  color: FolderColor
  boxed?: boolean
  className?: string
}): React.JSX.Element {
  const Glyph = FOLDER_GLYPHS[icon]
  const tone = FOLDER_TONES[color]
  if (!boxed) return <Glyph aria-hidden className={cn('shrink-0', tone.text, className)} />
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-lg', tone.soft, tone.text, className)}>
      <Glyph className="size-[55%]" />
    </span>
  )
}

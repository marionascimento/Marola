import { Check } from 'lucide-react'
import { FOLDER_COLORS, type FolderColor } from '../../../shared/folders'
import { t } from '../../../shared/i18n'
import { ICON_NAMES, type IconName } from '../../../shared/icons'
import { cn } from '../ui'
import { FOLDER_GLYPHS, FOLDER_TONES, folderColorLabel, folderIconLabel } from './FolderIcon'

// Grid of icons (and, for folders, of colors) that opens from the icon of a folder or a template.
export function IconPicker({
  icon,
  color = 'graphite',
  onIcon,
  onColor,
  className
}: {
  icon: IconName
  color?: FolderColor
  onIcon(icon: IconName): void
  // Without `onColor`, only the icons (templates have no color).
  onColor?(color: FolderColor): void
  className?: string
}): React.JSX.Element {
  return (
    <div className={cn('animate-fade-up rounded-xl border border-border bg-card p-3 shadow-soft', className)}>
      <div className="grid grid-cols-7 gap-1.5">
        {ICON_NAMES.map((name) => {
          const Glyph = FOLDER_GLYPHS[name]
          return (
            <button
              key={name}
              type="button"
              aria-label={t('Icon: {name}', { name: folderIconLabel(name) })}
              aria-pressed={icon === name}
              onClick={() => onIcon(name)}
              className={cn(
                'inline-flex h-9 items-center justify-center rounded-md transition-colors hover:bg-accent',
                icon === name && 'bg-accent ring-1 ring-ring/40',
                FOLDER_TONES[color].text
              )}
            >
              <Glyph className="size-4" />
            </button>
          )
        })}
      </div>
      {onColor && (
        <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
          {FOLDER_COLORS.map((name) => (
            <button
              key={name}
              type="button"
              aria-label={t('Color: {name}', { name: folderColorLabel(name) })}
              aria-pressed={color === name}
              onClick={() => onColor(name)}
              className={cn(
                'inline-flex size-7 items-center justify-center rounded-full transition-transform hover:scale-110',
                FOLDER_TONES[name].dot
              )}
            >
              {color === name && <Check className="size-3.5 text-white" strokeWidth={3} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

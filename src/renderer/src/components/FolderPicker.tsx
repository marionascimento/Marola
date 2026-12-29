import { Folder as FolderGlyph } from 'lucide-react'
import { t } from '../../../shared/i18n'
import { useShell } from '../shell'
import { Select } from '../ui'

const NEW_FOLDER = 'new'

// Which folder the meeting is in (one per meeting). "New folder…" opens the folder dialog and picks the
// created one.
export function FolderPicker({
  id,
  value,
  disabled = false,
  size = 'sm',
  className,
  onChange
}: {
  id: string
  value: number | null
  disabled?: boolean
  size?: 'sm' | 'md'
  className?: string
  onChange(folderId: number | null): void
}): React.JSX.Element {
  const { folders, createFolder } = useShell()

  async function choose(choice: string): Promise<void> {
    if (choice !== NEW_FOLDER) {
      onChange(choice ? Number(choice) : null)
      return
    }
    const created = await createFolder()
    if (created) onChange(created.id)
  }

  return (
    <Select
      id={id}
      value={value === null ? '' : String(value)}
      disabled={disabled}
      size={size}
      className={className}
      icon={<FolderGlyph />}
      aria-label={t('Folder')}
      title={t('Meeting folder')}
      onChange={(event) => void choose(event.target.value)}
    >
      <option value="">{t('No folder')}</option>
      {folders.map((folder) => (
        <option key={folder.id} value={folder.id}>
          {folder.name}
        </option>
      ))}
      <option value={NEW_FOLDER}>{t('New folder…')}</option>
    </Select>
  )
}

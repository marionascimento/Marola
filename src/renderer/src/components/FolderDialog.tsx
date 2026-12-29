import { Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { folderPresets, type Folder, type FolderInput } from '../../../shared/folders'
import { t } from '../../../shared/i18n'
import { errorMessage } from '../format'
import { Button, cn, Dialog, FieldError, inputClass, Spinner } from '../ui'
import { FolderIcon } from './FolderIcon'
import { IconPicker } from './IconPicker'

// Create or edit a folder: name with icon and color, ready-made presets and the description, which goes
// along with the questions about the folder.
export function FolderDialog({
  folder,
  onSave,
  onClose,
  onDelete
}: {
  // Without `folder`, creates a new one.
  folder?: Folder
  onSave(input: FolderInput): Promise<void>
  onClose(): void
  // When editing: delete the folder (the confirmation is up to the caller).
  onDelete?(): void
}): React.JSX.Element {
  const [input, setInput] = useState<FolderInput>(
    folder
      ? { name: folder.name, description: folder.description, icon: folder.icon, color: folder.color }
      : { name: '', description: '', icon: 'folder', color: 'graphite' }
  )
  const [picking, setPicking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(): Promise<void> {
    if (!input.name.trim()) return
    setSaving(true)
    setError(null)
    try {
      await onSave(input)
    } catch (saveError) {
      setError(errorMessage(saveError))
      setSaving(false)
    }
  }

  return (
    <Dialog labelledBy="folder-dialog-title" size="md" locked={saving} onClose={onClose}>
      <form
        id="folder-dialog"
        className="flex min-h-0 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-5">
          <h2 id="folder-dialog-title" className="text-[17px] font-semibold text-foreground">
            {folder ? t('Edit folder') : t('New folder')}
          </h2>
          <Button variant="ghost" size="icon-sm" className="-mr-1.5" aria-label={t('Close')} onClick={onClose}>
            <X />
          </Button>
        </div>

        <div className="min-h-0 space-y-5 overflow-y-auto px-5 pb-2 pt-2">
          <div className="grid gap-1.5">
            <span className="text-[13px] font-semibold text-foreground">{t('Name and icon')}</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPicking((open) => !open)}
                aria-label={t('Choose icon and color')}
                aria-expanded={picking}
                title={t('Choose icon and color')}
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-md border border-input bg-card shadow-soft transition-colors hover:bg-accent"
              >
                <FolderIcon icon={input.icon} color={input.color} className="size-5" />
              </button>
              <input
                id="folder-name"
                autoFocus
                value={input.name}
                maxLength={60}
                placeholder={t('Folder name')}
                aria-label={t('Folder name')}
                onChange={(event) => setInput({ ...input, name: event.target.value })}
                className={cn(inputClass, 'h-10')}
              />
            </div>
            {picking && (
              <IconPicker
                className="mt-1"
                icon={input.icon}
                color={input.color}
                onIcon={(icon) => setInput({ ...input, icon })}
                onColor={(color) => setInput({ ...input, color })}
              />
            )}
          </div>

          {!folder && (
            <div className="grid gap-1.5">
              <span className="text-[12.5px] text-muted-foreground">{t('Or start from one of these')}</span>
              <div className="flex flex-wrap gap-1.5">
                {folderPresets().map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => setInput(preset)}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-[12.5px] font-medium text-foreground transition-colors hover:bg-accent',
                      input.name === preset.name && 'border-ring bg-accent'
                    )}
                  >
                    <FolderIcon icon={preset.icon} color={preset.color} className="size-3.5" />
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <label className="grid gap-1.5">
            <span className="text-[13px] font-semibold text-foreground">{t('Description')}</span>
            <textarea
              id="folder-description"
              value={input.description}
              maxLength={300}
              rows={3}
              placeholder={t('What this folder is for. The AI uses it in questions about the folder.')}
              onChange={(event) => setInput({ ...input, description: event.target.value })}
              className={cn(inputClass, 'resize-none py-2 leading-relaxed')}
            />
          </label>
          {error && <FieldError>{error}</FieldError>}
        </div>

        <div className="flex flex-col-reverse gap-2 px-5 pb-5 pt-4 sm:flex-row sm:justify-end">
          {onDelete && (
            <Button variant="danger" className="sm:mr-auto" onClick={onDelete} disabled={saving}>
              <Trash2 />
              {t('Delete folder')}
            </Button>
          )}
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {t('Cancel')}
          </Button>
          <Button id="folder-save" type="submit" disabled={saving || !input.name.trim()}>
            {saving && <Spinner />}
            {folder ? t('Save') : t('Create folder')}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

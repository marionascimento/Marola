import { BroomSparkles } from 'lucide-react'
import { t } from '../../../shared/i18n'
import { DEFAULT_TEMPLATE } from '../../../shared/templates'
import { useShell } from '../shell'
import { Select } from '../ui'

const MANAGE = 'manage'

// Chooses the note template, which defines how the AI organizes the main points. The list has the
// built-in ones and the person's own; the last option opens the templates, where one can be applied.
export function TemplatePicker({
  id,
  value,
  disabled = false,
  size = 'sm',
  className,
  onChange
}: {
  id: string
  value: string
  disabled?: boolean
  size?: 'sm' | 'md'
  className?: string
  onChange(template: string): void
}): React.JSX.Element {
  const { templates, openTemplates } = useShell()
  // A deleted template (or one not loaded yet) shows as General, which is the one in effect.
  const current = templates.some((template) => template.id === value) ? value : DEFAULT_TEMPLATE
  return (
    <Select
      id={id}
      value={current}
      disabled={disabled}
      size={size}
      className={className}
      icon={<BroomSparkles />}
      aria-label={t('Note template')}
      title={t('Note template: how the AI organizes the points')}
      onChange={(event) => {
        if (event.target.value === MANAGE) openTemplates({ selected: current, onApply: onChange })
        else onChange(event.target.value)
      }}
    >
      {templates.length === 0 && <option value={DEFAULT_TEMPLATE}>{t('General')}</option>}
      {templates.map((template) => (
        <option key={template.id} value={template.id}>
          {template.name}
        </option>
      ))}
      <option value={MANAGE}>{t('Manage templates…')}</option>
    </Select>
  )
}

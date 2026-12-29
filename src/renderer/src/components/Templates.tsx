import { ArrowLeft, Check, CopyPlus, GripVertical, Lock, MoreHorizontal, Pencil, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { getLocale, t, tn } from '../../../shared/i18n'
import {
  DEFAULT_TEMPLATE,
  mergeTemplates,
  untitledTemplate,
  type NotesTemplate,
  type TemplateInfo,
  type TemplateSection
} from '../../../shared/templates'
import { errorMessage } from '../format'
import { PageBar, useShell } from '../shell'
import { Button, cn, ConfirmDialog, Dialog, FieldError, Menu, MenuItem, Spinner, Tooltip } from '../ui'
import { MarolaMark } from './Brand'
import { FolderIcon } from './FolderIcon'
import { IconPicker } from './IconPicker'
import { RichText } from './RichText'

// Idle time after typing before the template is saved (there is no save button).
const SAVE_DELAY_MS = 600

type Draft = Omit<NotesTemplate, 'id'>

// The note templates screen, opened from the icon at the bottom of the sidebar, like Settings.
export function TemplatesView(): React.JSX.Element {
  return (
    <div id="templates" className="flex min-h-0 flex-1 flex-col">
      <PageBar>
        <span className="truncate text-[14px] font-semibold text-foreground">{t('Note templates')}</span>
      </PageBar>
      <TemplatesBrowser />
    </div>
  )
}

// Opened from a template picker ("Manage templates…"): the same templates in a dialog over the
// meeting, with "Apply template" to use the chosen one.
export function TemplatesDialog({
  initial,
  onApply,
  onClose
}: {
  initial?: string
  onApply(id: string): void
  onClose(): void
}): React.JSX.Element {
  const [locked, setLocked] = useState(false)
  return (
    <Dialog labelledBy="templates-dialog-title" size="xl" locked={locked} onClose={onClose}>
      <div id="templates-dialog" className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <h2 id="templates-dialog-title" className="text-[16px] font-semibold text-foreground">
            {t('Note templates')}
          </h2>
          <Button id="templates-close" variant="ghost" size="icon-sm" className="-mr-1.5" aria-label={t('Close')} onClick={onClose}>
            <X />
          </Button>
        </div>
        <TemplatesBrowser
          initial={initial}
          onApply={(id) => {
            onApply(id)
            onClose()
          }}
          onLock={setLocked}
        />
      </div>
    </Dialog>
  )
}

// Note templates: the list on the left (the person's own and the built-in ones) and the template on
// the right, with the meeting context and the sections. The person's own are edited in place and save
// themselves; the built-in ones are edited through the pencil and can be restored. With `onApply`,
// the footer gets "Apply template".
function TemplatesBrowser({
  initial,
  onApply,
  onLock
}: {
  initial?: string
  onApply?(id: string): void
  // Tells the surrounding dialog that a confirmation is open (Esc must not close the dialog).
  onLock?(locked: boolean): void
}): React.JSX.Element {
  const { templates } = useShell()
  const [selectedId, setSelectedId] = useState(initial ?? templates[0]?.id ?? DEFAULT_TEMPLATE)
  // The template just created or duplicated, until the app's list arrives with it.
  const [fresh, setFresh] = useState<TemplateInfo | null>(null)
  const [query, setQuery] = useState('')
  // On narrow windows, one column at a time: the list or the template.
  const [showDetail, setShowDetail] = useState(initial !== undefined)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const selected = templates.find((template) => template.id === selectedId) ?? (fresh?.id === selectedId ? fresh : undefined)
  const text = query.trim().toLocaleLowerCase(getLocale())
  const matches = (template: TemplateInfo): boolean =>
    !text ||
    [template.name, template.context, ...template.sections.flatMap((section) => [section.title, section.instructions])]
      .join(' ')
      .toLocaleLowerCase(getLocale())
      .includes(text)
  const mine = templates.filter((template) => !template.builtin && matches(template))
  const builtins = templates.filter((template) => template.builtin && matches(template))

  function select(id: string): void {
    setSelectedId(id)
    setShowDetail(true)
    setError(null)
  }

  async function create(): Promise<void> {
    setCreating(true)
    setError(null)
    try {
      const created = await window.marola.saveTemplate({
        name: untitledTemplate(),
        icon: 'hash',
        context: '',
        sections: [{ title: '', instructions: '' }]
      })
      setFresh(created)
      setQuery('')
      select(created.id)
    } catch (createError) {
      setError(errorMessage(createError))
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label={t('Template list')}
          className={cn(
            'min-h-0 w-full shrink-0 flex-col overflow-y-auto border-r border-border bg-sidebar/60 p-3 md:flex md:w-72',
            showDetail ? 'hidden' : 'flex'
          )}
        >
          <button
            id="template-new"
            onClick={() => void create()}
            disabled={creating}
            className="flex items-center gap-3 rounded-xl p-1.5 text-left text-[14px] font-semibold text-foreground transition-colors hover:bg-sidebar-accent disabled:opacity-60"
          >
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              {creating ? <Spinner className="size-4" /> : <Plus className="size-4" />}
            </span>
            {t('New template')}
          </button>
          <label className="mt-2 flex h-9 shrink-0 items-center gap-2 rounded-md border border-border bg-card px-2.5 text-muted-foreground focus-within:border-ring">
            <Search className="size-4 shrink-0" />
            <input
              type="search"
              value={query}
              placeholder={t('Search templates')}
              onChange={(event) => setQuery(event.target.value)}
              className="w-full min-w-0 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-subtle [&::-webkit-search-cancel-button]:hidden"
            />
          </label>
          {error && <FieldError>{error}</FieldError>}
          <TemplateGroup title={t('My templates')} templates={mine} selectedId={selectedId} onSelect={select} />
          <TemplateGroup title={t('Built into Marola')} templates={builtins} selectedId={selectedId} onSelect={select} />
          {mine.length === 0 && builtins.length === 0 && (
            <p className="px-2 py-6 text-center text-[13px] text-muted-foreground">{t('No templates match this text.')}</p>
          )}
        </aside>

        <section className={cn('min-h-0 min-w-0 flex-1 flex-col', showDetail ? 'flex' : 'hidden md:flex')}>
          <button
            onClick={() => setShowDetail(false)}
            className="flex shrink-0 items-center gap-2 border-b border-border px-5 py-2.5 text-[13px] font-medium text-muted-foreground hover:text-foreground md:hidden"
          >
            <ArrowLeft className="size-4" />
            {t('Templates')}
          </button>
          {selected ? (
            <TemplateEditor
              key={selected.id}
              template={selected}
              onSelect={(id, created) => {
                if (created) setFresh(created)
                select(id)
              }}
              onLock={onLock}
            />
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-[13.5px] text-muted-foreground">
              <Spinner className="size-4" />
            </div>
          )}
        </section>
      </div>

      {/* Without "Apply template", the footer only has the hint, which is hidden on narrow windows. */}
      <div
        className={cn(
          'shrink-0 items-center justify-between gap-4 border-t border-border px-5 py-3',
          onApply ? 'flex' : 'hidden sm:flex'
        )}
      >
        <p className="hidden min-w-0 text-[12px] leading-snug text-muted-foreground sm:block">
          {t(
            "Marola's fixed rules apply to every template: the format of the notes, your own notes highlighted and nothing made up."
          )}
        </p>
        {onApply && selected && (
          <Button id="template-apply" className="ml-auto" onClick={() => onApply(selected.id)}>
            <Check />
            {t('Apply template')}
          </Button>
        )}
      </div>
    </div>
  )
}

function TemplateGroup({
  title,
  templates,
  selectedId,
  onSelect
}: {
  title: string
  templates: TemplateInfo[]
  selectedId: string
  onSelect(id: string): void
}): React.JSX.Element | null {
  if (templates.length === 0) return null
  return (
    <div className="mt-5 border-t border-border pt-4 first-of-type:border-t-0">
      <p className="px-2 pb-1.5 text-[12.5px] font-semibold text-muted-foreground">{title}</p>
      <ul className="space-y-0.5">
        {templates.map((template) => (
          <li key={template.id}>
            <button
              data-template={template.id}
              onClick={() => onSelect(template.id)}
              className={cn(
                'flex w-full items-center gap-3 rounded-xl p-1.5 text-left transition-colors hover:bg-sidebar-accent',
                selectedId === template.id && 'bg-sidebar-accent'
              )}
            >
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                <FolderIcon icon={template.icon} color="graphite" className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-medium text-foreground">{template.name}</span>
                <span className="block truncate text-[12.5px] text-muted-foreground">
                  {template.builtin ? (template.modified ? t('Marola · edited') : 'Marola') : t('You')}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// The open template. The person's own are edited in place; the built-in ones, after the pencil. Saves
// itself.
function TemplateEditor({
  template,
  onSelect,
  onLock
}: {
  template: TemplateInfo
  // Go to another template (after duplicating or deleting).
  onSelect(id: string, created?: TemplateInfo): void
  // Locks the dialog (Esc and click outside) while the delete confirmation is open.
  onLock?(locked: boolean): void
}): React.JSX.Element {
  const [draft, setDraft] = useState<Draft>(() => toDraft(template))
  const [unlocked, setUnlocked] = useState(!template.builtin)
  const [picking, setPicking] = useState(false)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<Draft | null>(null)
  const nameInput = useRef<HTMLInputElement>(null)

  async function save(): Promise<void> {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const next = pending.current
    pending.current = null
    if (!next) return
    setStatus('saving')
    try {
      await window.marola.saveTemplate({ ...next, id: template.id })
      setStatus('saved')
      setError(null)
    } catch (saveError) {
      setStatus('idle')
      setError(errorMessage(saveError))
    }
  }

  function update(change: Partial<Draft>): void {
    setDraft((current) => {
      const next = { ...current, ...change }
      pending.current = next
      return next
    })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(), SAVE_DELAY_MS)
  }

  // Switching templates or closing keeps the last typing.
  useEffect(
    () => () => {
      void save()
    },
    // Only on leaving: save uses the refs, which always hold the last typing.
    []
  )

  // A new template opens with its name selected, ready to type over.
  useEffect(() => {
    if (!template.builtin && template.name === untitledTemplate() && template.uses === 0) nameInput.current?.select()
  }, [template])

  useEffect(() => onLock?.(confirming), [confirming, onLock])

  function setSection(index: number, change: Partial<TemplateSection>): void {
    update({ sections: draft.sections.map((section, i) => (i === index ? { ...section, ...change } : section)) })
  }

  function moveSection(from: number, to: number): void {
    if (from === to) return
    const sections = [...draft.sections]
    const [moved] = sections.splice(from, 1)
    sections.splice(to, 0, moved)
    update({ sections })
  }

  async function duplicate(): Promise<void> {
    try {
      const copy = await window.marola.saveTemplate({ ...draft, name: t('{name} (copy)', { name: draft.name || untitledTemplate() }).slice(0, 60) })
      onSelect(copy.id, copy)
    } catch (copyError) {
      setError(errorMessage(copyError))
    }
  }

  async function restore(): Promise<void> {
    try {
      if (timer.current) clearTimeout(timer.current)
      pending.current = null
      await window.marola.restoreTemplate(template.id)
      const original = mergeTemplates([]).find((item) => item.id === template.id)
      if (original) setDraft(toDraft(original))
      setUnlocked(false)
      setStatus('idle')
    } catch (restoreError) {
      setError(errorMessage(restoreError))
    }
  }

  async function remove(): Promise<void> {
    if (timer.current) clearTimeout(timer.current)
    pending.current = null
    await window.marola.deleteTemplate(template.id)
    setConfirming(false)
    onSelect(DEFAULT_TEMPLATE)
  }

  const editable = unlocked
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-10 sm:py-8">
      <div className="flex items-start gap-4">
        <div className="relative shrink-0">
          <button
            type="button"
            disabled={!editable}
            onClick={() => setPicking((open) => !open)}
            aria-label={t('Choose the template icon')}
            aria-expanded={picking}
            className="inline-flex size-14 items-center justify-center rounded-xl bg-muted transition-colors enabled:hover:bg-accent"
          >
            <FolderIcon icon={draft.icon} color="graphite" className="size-6" />
          </button>
          {picking && editable && (
            <IconPicker
              className="absolute left-0 top-full z-10 mt-2 w-72"
              icon={draft.icon}
              onIcon={(icon) => {
                update({ icon })
                setPicking(false)
              }}
            />
          )}
        </div>
        <div className="min-w-0 flex-1 pt-1.5">
          {editable ? (
            <input
              id="template-name"
              ref={nameInput}
              value={draft.name}
              maxLength={60}
              placeholder={untitledTemplate()}
              aria-label={t('Template name')}
              onChange={(event) => update({ name: event.target.value })}
              className="w-full min-w-0 rounded-md bg-transparent font-display text-[26px] font-semibold leading-tight tracking-tight text-foreground outline-none placeholder:text-subtle focus:bg-card focus:ring-2 focus:ring-ring/25 sm:text-[30px]"
            />
          ) : (
            <h3 className="truncate font-display text-[26px] font-semibold leading-tight text-foreground sm:text-[30px]">
              {draft.name}
            </h3>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1 pt-2">
          {status !== 'idle' && (
            <span className="mr-1 hidden items-center gap-1.5 text-[12px] text-muted-foreground sm:flex" aria-live="polite">
              {status === 'saving' ? <Spinner className="size-3" /> : <Check className="size-3" />}
              {status === 'saving' ? t('Saving') : t('Saved')}
            </span>
          )}
          {!editable && (
            <Tooltip label={t('Edit this template')}>
              <Button id="template-edit" variant="ghost" size="icon-sm" aria-label={t('Edit this template')} onClick={() => setUnlocked(true)}>
                <Pencil />
              </Button>
            </Tooltip>
          )}
          <Menu label={t('More template actions')} trigger={<MoreHorizontal />}>
            {(close) => (
              <>
                <MenuItem
                  icon={<CopyPlus />}
                  onSelect={() => {
                    close()
                    void duplicate()
                  }}
                >
                  {t('Duplicate')}
                </MenuItem>
                {template.builtin && (template.modified || status === 'saved') && (
                  <MenuItem
                    icon={<RotateCcw />}
                    onSelect={() => {
                      close()
                      void restore()
                    }}
                  >
                    {t('Restore the original')}
                  </MenuItem>
                )}
                {!template.builtin && (
                  <>
                    <div className="my-1 h-px bg-border" />
                    <MenuItem
                      icon={<Trash2 />}
                      destructive
                      onSelect={() => {
                        close()
                        setConfirming(true)
                      }}
                    >
                      {t('Delete the template')}
                    </MenuItem>
                  </>
                )}
              </>
            )}
          </Menu>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border pb-6 text-[13px] text-muted-foreground sm:pl-[72px]">
        {template.builtin ? (
          <span className="flex items-center gap-2 font-medium text-foreground">
            <MarolaMark small /> Marola
          </span>
        ) : (
          <span className="flex items-center gap-2 font-medium text-foreground">
            <span className="inline-flex size-5 items-center justify-center rounded-md bg-coral-soft text-[10px] font-bold text-coral">
              {t('You').charAt(0)}
            </span>
            {t('You')}
          </span>
        )}
        {template.builtin && !editable && (
          <span className="flex items-center gap-1.5">
            <Lock className="size-3.5" /> {t('Read only, edit with the pencil')}
          </span>
        )}
        {template.builtin && editable && <span>{t('Editing the built-in template (the original can be restored)')}</span>}
        <span>{tn(template.uses, 'Used in {count} meeting', 'Used in {count} meetings')}</span>
      </div>
      {error && <FieldError>{error}</FieldError>}

      <h4 className="mt-7 text-[13px] font-semibold text-muted-foreground">{t('Meeting context')}</h4>
      <div className="mt-2 rounded-2xl border border-border bg-card px-5 py-4 shadow-soft focus-within:border-ring">
        {editable ? (
          <AutoTextarea
            id="template-context"
            value={draft.context}
            maxLength={2000}
            placeholder={t('Give the AI an overview of the meeting and what you want from the notes')}
            onChange={(context) => update({ context })}
            className="text-[15px] leading-relaxed"
          />
        ) : (
          <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-foreground">
            {draft.context || <span className="text-muted-foreground">{t('No context.')}</span>}
          </p>
        )}
      </div>

      <h4 className="mt-7 text-[13px] font-semibold text-muted-foreground">{t('Sections')}</h4>
      <ol className="mt-2 space-y-2.5">
        {draft.sections.map((section, index) => (
          <li
            key={index}
            onDragOver={(event: DragEvent) => {
              if (dragFrom === null) return
              event.preventDefault()
            }}
            onDrop={(event: DragEvent) => {
              event.preventDefault()
              if (dragFrom !== null) moveSection(dragFrom, index)
              setDragFrom(null)
            }}
            className={cn(
              'group/section relative flex gap-2 rounded-2xl border border-border bg-card py-3.5 pr-4 shadow-soft transition-shadow focus-within:border-ring',
              editable ? 'pl-2' : 'pl-5',
              dragFrom !== null && dragFrom !== index && 'hover:ring-2 hover:ring-coral/30'
            )}
          >
            {editable && (
              <span
                draggable
                onDragStart={(event) => {
                  setDragFrom(index)
                  event.dataTransfer.effectAllowed = 'move'
                  const card = event.currentTarget.parentElement
                  if (card) event.dataTransfer.setDragImage(card, 20, 20)
                }}
                onDragEnd={() => setDragFrom(null)}
                title={t('Drag to reorder')}
                className="mt-1 inline-flex h-6 w-5 shrink-0 cursor-grab items-center justify-center text-subtle hover:text-foreground active:cursor-grabbing"
              >
                <GripVertical className="size-4" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              {editable ? (
                <>
                  <input
                    data-section-title={index}
                    value={section.title}
                    maxLength={80}
                    placeholder={t('Section title')}
                    aria-label={t('Title of section {n}', { n: index + 1 })}
                    onChange={(event) => setSection(index, { title: event.target.value })}
                    className="w-full min-w-0 bg-transparent text-[16px] font-semibold text-foreground outline-none placeholder:text-subtle"
                  />
                  <AutoTextarea
                    data-section-instructions={index}
                    value={section.instructions}
                    maxLength={600}
                    placeholder={t('Instructions for the AI…')}
                    aria-label={t('Instructions for section {n}', { n: index + 1 })}
                    onChange={(instructions) => setSection(index, { instructions })}
                    className="mt-1 text-[14px] leading-relaxed text-muted-foreground"
                  />
                </>
              ) : (
                <>
                  <p className="text-[16px] font-semibold text-foreground">{section.title || t('Untitled')}</p>
                  {section.instructions && (
                    <p className="mt-1 whitespace-pre-wrap text-[14px] leading-relaxed text-muted-foreground">{section.instructions}</p>
                  )}
                </>
              )}
            </div>
            {editable && (
              <button
                onClick={() => update({ sections: draft.sections.filter((_, i) => i !== index) })}
                aria-label={t('Remove section {n}', { n: index + 1 })}
                title={t('Remove the section')}
                className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-md text-subtle opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/section:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            )}
          </li>
        ))}
      </ol>
      {draft.sections.length === 0 && !editable && (
        <p className="mt-2 rounded-2xl border border-dashed border-border px-5 py-4 text-[13.5px] text-muted-foreground">
          {t('No fixed sections: the AI organizes the notes using the context above.')}
        </p>
      )}
      {editable && draft.sections.length < 15 && (
        <Button
          id="template-add-section"
          variant="ghost"
          className="mt-3"
          onClick={() => update({ sections: [...draft.sections, { title: '', instructions: '' }] })}
        >
          <Plus />
          {t('Add section')}
        </Button>
      )}

      {confirming && (
        <ConfirmDialog
          title={t('Delete this template?')}
          description={
            <>
              <RichText
                text={t('{name} will be removed from the list.')}
                values={{ name: <span className="font-medium text-foreground">{template.name}</span> }}
              />{' '}
              {template.uses > 0 &&
                tn(
                  template.uses,
                  'The meeting that used it will switch to General.',
                  'The {count} meetings that used it will switch to General.'
                )}
            </>
          }
          confirmLabel={t('Delete')}
          onConfirm={() => void remove().catch((removeError: unknown) => setError(errorMessage(removeError)))}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  )
}

// Text field that grows with its content, with no border (the card around it plays that role).
function AutoTextarea({
  value,
  onChange,
  className,
  ...props
}: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'> & {
  value: string
  onChange(value: string): void
  [data: `data-${string}`]: unknown
}): React.JSX.Element {
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    if (!field.current) return
    field.current.style.height = 'auto'
    field.current.style.height = `${field.current.scrollHeight}px`
  }, [value])
  return (
    <textarea
      {...props}
      ref={field}
      rows={1}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn('block w-full resize-none bg-transparent text-foreground outline-none placeholder:text-subtle', className)}
    />
  )
}

function toDraft(template: NotesTemplate): Draft {
  return { name: template.name, icon: template.icon, context: template.context, sections: template.sections }
}

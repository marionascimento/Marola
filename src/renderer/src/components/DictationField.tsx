import { Check, Copy, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { STYLE_GROUPS, type DictationStyle, type StyleGroup } from '../../../shared/dictation-format'
import type { DictationKey } from '../../../shared/dictation-keys'
import { t } from '../../../shared/i18n'
import type { DictationEntry, DictationSettings, DictationStatus } from '../../../shared/types'
import { dayLabel, errorMessage, formatTime } from '../format'
import { useWindowReturn } from '../shell'
import { Button, cn, FieldError, inputClass, Select, SettingRow, Switch } from '../ui'
import { RichText } from './RichText'

function dictationKeys(): { value: DictationKey; label: string }[] {
  return [
    { value: 'fn', label: 'fn (🌐)' },
    { value: 'rightOption', label: t('Right Option') },
    { value: 'rightCommand', label: t('Right Command') },
    { value: 'rightControl', label: t('Right Control') }
  ]
}

// The apps of each group (src/shared/dictation-format.ts has the full list, by bundle id and site).
function groupText(group: StyleGroup): { label: string; apps: string } {
  switch (group) {
    case 'email':
      return { label: t('Email'), apps: t('Mail, Outlook, Spark, and Gmail and Outlook in the browser') }
    case 'work_chat':
      return { label: t('Work chat'), apps: t('Slack, Teams, Zoom and Google Chat') }
    case 'personal_chat':
      return { label: t('Personal chat'), apps: t('WhatsApp, Messages, Telegram, Signal and Discord') }
    case 'other':
      return { label: t('Other apps'), apps: t('Claude, ChatGPT, Notes, Notion, TextEdit, Word and any app not listed') }
  }
}

function dictationStyles(): { value: DictationStyle; label: string }[] {
  return [
    { value: 'formal', label: t('Formal') },
    { value: 'casual', label: t('Casual') },
    { value: 'very_casual', label: t('Very casual') }
  ]
}

// What the 🌐 key does in macOS, when it is set to something that competes with dictation.
function fnUsageText(usage: number): string | null {
  switch (usage) {
    case 1:
      return t('The 🌐 key is set in macOS to change the input source.')
    case 2:
      return t('The 🌐 key is set in macOS to show emoji.')
    case 3:
      return t('The 🌐 key is set in macOS to start macOS dictation.')
    default:
      return null
  }
}

// Dictation in any app: on and off, key, dictionary, style by type of app and the latest dictations.
// Shows what gets in the way (permission, Handy running, the 🌐 key with another function).
export function DictationField(): React.JSX.Element {
  const [settings, setSettings] = useState<DictationSettings | null>(null)
  const [status, setStatus] = useState<DictationStatus | null>(null)
  const [history, setHistory] = useState<DictationEntry[]>([])
  const [dictionary, setDictionary] = useState('')
  const [error, setError] = useState<string | null>(null)
  // The dictionary as saved: the field is only replaced by the saved one when it is not being edited.
  const savedDictionary = useRef('')

  // The permission and Handy change outside the app: check when the screen opens and when the person
  // comes back to the window (from System Settings, for example). Once the permission is granted,
  // dictation comes back by itself.
  const checkStatus = (): void => void window.marola.getDictationStatus().then(setStatus, () => undefined)
  useWindowReturn(checkStatus)

  useEffect(() => {
    const load = (): void => {
      window.marola.getSettings().then(
        (loaded) => {
          setSettings(loaded.dictation)
          setDictionary((current) => (current === savedDictionary.current ? loaded.dictation.dictionary : current))
          savedDictionary.current = loaded.dictation.dictionary
        },
        (loadError: unknown) => setError(errorMessage(loadError))
      )
    }
    const loadHistory = (): void => void window.marola.listDictations().then(setHistory, () => undefined)
    load()
    loadHistory()
    // A dictation ended, the dictionary learned a correction from the person, or dictation was turned
    // on, failed or came back.
    return window.marola.onDictationUpdated(() => {
      load()
      checkStatus()
      loadHistory()
    })
  }, [])

  async function change(changes: Partial<DictationSettings>): Promise<void> {
    if (!settings) return
    try {
      await window.marola.setDictation(changes)
      setSettings({ ...settings, ...changes })
      if (changes.dictionary !== undefined) savedDictionary.current = changes.dictionary
      setError(null)
      checkStatus()
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  const enabled = settings?.enabled ?? false
  return (
    <>
      <div className="py-4 first:pt-0 last:pb-0">
        <Switch
          id="dictation-enabled"
          checked={enabled}
          disabled={settings === null}
          onChange={(value) => void change({ enabled: value })}
          label={t('Dictate in any app')}
          description={t('Hold the key and speak; when you release it, the text goes into the focused field. Double-tap the key, or press it with Space, for hands-free until you press it again. Esc cancels. Runs on the Mac, with the same model as meetings.')}
        />
        {enabled && status && <DictationNotes status={status} usingFn={settings?.key === 'fn'} />}
        {error && <FieldError>{error}</FieldError>}
      </div>

      {enabled && settings && (
        <>
          <SettingRow title={t('Key')} htmlFor="dictation-key" description={t('Hold to talk; double-tap for hands-free.')}>
            <Select
              id="dictation-key"
              value={settings.key}
              onChange={(event) => void change({ key: event.target.value as DictationKey })}
              className="w-full"
            >
              {dictationKeys().map((key) => (
                <option key={key.value} value={key.value}>
                  {key.label}
                </option>
              ))}
            </Select>
          </SettingRow>

          <SettingRow
            title={t('Dictionary')}
            htmlFor="dictation-dictionary"
            description={
              <RichText
                text={t(
                  'Names and terms spelled right, one per line: whatever sounds similar becomes the term. To replace what the model gets wrong, use {example}.'
                )}
                values={{ example: <code>{t('heard → right')}</code> }}
              />
            }
          >
            <textarea
              id="dictation-dictionary"
              value={dictionary}
              rows={4}
              placeholder={'Globex\nDatabricks\nana sousa → Ana Souza'}
              onChange={(event) => setDictionary(event.target.value)}
              onBlur={() => dictionary !== settings.dictionary && void change({ dictionary })}
              className={cn(inputClass, 'resize-y py-2 leading-relaxed')}
            />
          </SettingRow>

          <ToggleRow
            id="dictation-screen-context"
            checked={settings.screenContext}
            onChange={(value) => void change({ screenContext: value })}
            label={t('Screen context')}
            description={t('Uses the text of the focused app (the conversation, the document, the window title) to spell names and terms right. The text is read only on the Mac, while you dictate, and is not kept.')}
          />
          <ToggleRow
            id="dictation-auto-learn"
            checked={settings.autoLearn}
            onChange={(value) => void change({ autoLearn: value })}
            label={t('Add words automatically')}
            description={t('When you fix a word that dictation got wrong (up to 30 s after pasting), it goes into the dictionary.')}
          />
          <ToggleRow
            id="dictation-sounds"
            checked={settings.sounds}
            onChange={(value) => void change({ sounds: value })}
            label={t('Sounds')}
            description={t('A short sound when dictation starts and when it ends.')}
          />
          <ToggleRow
            id="dictation-mute"
            checked={settings.muteAudio}
            onChange={(value) => void change({ muteAudio: value })}
            label={t('Mute the Mac')}
            description={t('Mutes the Mac while you dictate and restores the sound at the end. While a meeting is recording it does not mute: you keep hearing the call.')}
          />

          <WideRow
            title={t('Style by type of app')}
            description={
              <RichText
                text={t(
                  'Follows the focused app when you press the key (in the browser, the site of the tab) and only changes capitalization and punctuation, never the words. {formal}: as the model writes it, with a final period. {casual}: without the final period. {veryCasual}: without the final period and without the initial capital. Terminals (Terminal, iTerm2, Warp, Ghostty), code (VS Code, Cursor, Xcode) and single-line fields, such as subject and search, never get a final period.'
                )}
                values={{
                  formal: <strong className="font-medium text-foreground">{t('Formal')}</strong>,
                  casual: <strong className="font-medium text-foreground">{t('Casual')}</strong>,
                  veryCasual: <strong className="font-medium text-foreground">{t('Very casual')}</strong>
                }}
              />
            }
          >
            <ul className="divide-y divide-border rounded-xl border border-border">
              {STYLE_GROUPS.map((group) => (
                <li
                  key={group}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
                >
                  <label htmlFor={`dictation-style-${group}`} className="min-w-0">
                    <span className="block text-[13.5px] font-medium text-foreground">{groupText(group).label}</span>
                    <span className="block text-[12.5px] text-muted-foreground">{groupText(group).apps}</span>
                  </label>
                  <Select
                    id={`dictation-style-${group}`}
                    value={settings.styles[group]}
                    onChange={(event) =>
                      void change({ styles: { ...settings.styles, [group]: event.target.value as DictationStyle } })
                    }
                    className="w-full sm:w-44 sm:shrink-0"
                  >
                    {dictationStyles().map((style) => (
                      <option key={style.value} value={style.value}>
                        {style.label}
                      </option>
                    ))}
                  </Select>
                </li>
              ))}
            </ul>
          </WideRow>

          {history.length > 0 && <DictationHistory entries={history} onError={setError} />}
        </>
      )}
    </>
  )
}

function DictationNotes({ status, usingFn }: { status: DictationStatus; usingFn: boolean }): React.JSX.Element {
  const fnUsage = status.fnUsage === null ? null : fnUsageText(status.fnUsage)
  const note = 'ml-12 mt-2 text-[12.5px] text-muted-foreground'
  return (
    <>
      {!status.accessibility ? (
        <div className="ml-12 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px] text-muted-foreground">
          <span className="min-w-48 flex-1">
            {t(
              'The macOS Accessibility permission is missing (to listen for the key and paste the text). After clicking, turn on Marola in System Settings > Privacy & Security > Accessibility.'
            )}
          </span>
          <Button id="dictation-access" variant="outline" size="sm" onClick={() => void window.marola.requestMeetAccess()}>
            {t('Allow')}
          </Button>
        </div>
      ) : status.error ? (
        <p className={cn(note, 'text-destructive')}>{status.error}</p>
      ) : (
        status.listening && <p className={note}>{t('Listening for the key.')}</p>
      )}
      {status.handy && (
        <p id="dictation-handy" className={note}>
          {t(
            'Handy is open and also listens for fn: quit Handy (or change its key) so the text is not inserted twice.'
          )}
        </p>
      )}
      {usingFn && fnUsage && (
        <p className={note}>
          {fnUsage}{' '}
          {t(
            'To keep fn for dictation only, choose "Do Nothing" in System Settings > Keyboard > "Press 🌐 key to".'
          )}
        </p>
      )}
    </>
  )
}

function ToggleRow(props: {
  id: string
  checked: boolean
  onChange(value: boolean): void
  label: string
  description: string
}): React.JSX.Element {
  return (
    <div className="py-4 first:pt-0 last:pb-0">
      <Switch {...props} />
    </div>
  )
}

// Block as wide as the card: title and explanation on top, content below.
function WideRow({ title, description, children }: { title: string; description: ReactNode; children: ReactNode }): React.JSX.Element {
  return (
    <div className="py-4 first:pt-0 last:pb-0">
      <p className="text-[14px] font-semibold text-foreground">{title}</p>
      <div className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground">{description}</div>
      <div className="mt-3">{children}</div>
    </div>
  )
}

function DictationHistory({
  entries,
  onError
}: {
  entries: DictationEntry[]
  onError(message: string): void
}): React.JSX.Element {
  // What was just copied shows a check for a moment.
  const [copied, setCopied] = useState<number | null>(null)

  function copy(entry: DictationEntry): void {
    navigator.clipboard.writeText(entry.text).then(
      () => {
        setCopied(entry.id)
        setTimeout(() => setCopied((current) => (current === entry.id ? null : current)), 1500)
      },
      (copyError: unknown) => onError(errorMessage(copyError))
    )
  }

  // The list reloads through the dictation change event (onDictationUpdated).
  function remove(entry: DictationEntry): void {
    window.marola.deleteDictation(entry.id).catch((deleteError: unknown) => onError(errorMessage(deleteError)))
  }

  return (
    <WideRow
      title={t('Latest dictations')}
      description={t('The last 50 are kept on the Mac, without the audio. The latest one can also be copied from the menu bar icon.')}
    >
      <ul id="dictation-history" className="max-h-[32rem] divide-y divide-border overflow-y-auto rounded-xl border border-border">
        {entries.map((entry) => (
          <li key={entry.id} data-dictation={entry.id} className="flex items-start gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-foreground">{entry.text}</p>
              <p className="mt-1 text-[12px] text-subtle">
                {dayLabel(entry.createdAt)}, {formatTime(entry.createdAt)} · {entry.appName ?? t('unknown app')}
                {entry.status === 'copied' && ` · ${t('could not paste, kept on the clipboard')}`}
              </p>
            </div>
            <div className="flex shrink-0 gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('Copy the dictation')}
                title={t('Copy')}
                className="dictation-copy text-subtle hover:text-foreground"
                onClick={() => copy(entry)}
              >
                {copied === entry.id ? <Check /> : <Copy />}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('Delete the dictation')}
                title={t('Delete')}
                className="dictation-delete text-subtle hover:bg-destructive/8 hover:text-destructive"
                onClick={() => remove(entry)}
              >
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </WideRow>
  )
}

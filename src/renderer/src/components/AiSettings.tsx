import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import type { AiChanges, AiKeyProvider, AiProviderId, AiSettings as Ai } from '../../../shared/types'
import { errorMessage } from '../format'
import { Button, FieldError, inputClass, Select, SettingRow, Spinner } from '../ui'
import { ClaudeAccountPicker } from './ClaudeAccountPicker'
import { ClaudeModelField } from './ClaudeModelField'

function providers(): { id: AiProviderId; label: string }[] {
  return [
    { id: 'claude-code', label: t('Claude Code (Claude subscription)') },
    { id: 'codex', label: t('Codex (ChatGPT subscription)') },
    { id: 'anthropic', label: t('Anthropic API key') },
    { id: 'openai', label: t('OpenAI or compatible (Ollama, LM Studio...)') }
  ]
}

// Which AI writes the notes, and what each one needs: an account, a model, a key or an address.
export function AiSettings({ onChange }: { onChange(): void }): React.JSX.Element {
  const [ai, setAi] = useState<Ai | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load(): Promise<void> {
    setAi((await window.marola.getSettings()).ai)
  }

  useEffect(() => {
    load().catch((loadError: unknown) => setError(errorMessage(loadError)))
  }, [])

  async function save(action: Promise<void>): Promise<void> {
    try {
      await action
      await load()
      setError(null)
      onChange()
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  const change = (changes: AiChanges): void => void save(window.marola.setAi(changes))
  const provider = ai?.provider
  return (
    <>
      <SettingRow
        title={t('AI provider')}
        htmlFor="ai-provider"
        description={t('Claude Code and Codex use the login you already have in them. The others use an API key.')}
      >
        <Select
          id="ai-provider"
          size="md"
          className="w-full"
          value={provider ?? 'claude-code'}
          disabled={!ai}
          onChange={(event) => change({ provider: event.target.value as AiProviderId })}
        >
          {providers().map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </Select>
        {error && <FieldError>{error}</FieldError>}
      </SettingRow>
      {provider === 'claude-code' && (
        <>
          <ClaudeAccountPicker onChange={onChange} />
          <ClaudeModelField />
        </>
      )}
      {ai && provider === 'openai' && (
        <TextField
          id="ai-base-url"
          title={t('Server address')}
          description={t('Empty for OpenAI. For a local model, the address of its server, like http://localhost:11434/v1.')}
          placeholder="https://api.openai.com/v1"
          value={ai.openaiBaseUrl ?? ''}
          onSave={(value) => change({ openaiBaseUrl: value || null })}
        />
      )}
      {ai && (provider === 'anthropic' || provider === 'openai') && (
        <KeyField
          key={provider}
          provider={provider}
          saved={ai.keys[provider]}
          onSave={(key) => save(window.marola.setAiKey(provider, key))}
        />
      )}
      {ai && provider && provider !== 'claude-code' && (
        <TextField
          key={provider}
          id="ai-model"
          title={t('Model')}
          description={
            provider === 'openai' ? t('Name of the model on the server, like llama3.3.') : t('Leave it empty to use the default.')
          }
          placeholder={provider === 'openai' ? '' : t('Default')}
          value={ai.models[provider] ?? ''}
          onSave={(model) => change({ model: { provider, model: model || null } })}
        />
      )}
      <TestField key={JSON.stringify(ai)} />
    </>
  )
}

// Saves on leaving the field or pressing Enter.
function TextField(props: {
  id: string
  title: string
  description: string
  placeholder: string
  value: string
  onSave(value: string): void
}): React.JSX.Element {
  const [value, setValue] = useState(props.value)
  const save = (): void => {
    if (value.trim() !== props.value) props.onSave(value.trim())
  }
  return (
    <SettingRow title={props.title} htmlFor={props.id} description={props.description}>
      <input
        id={props.id}
        value={value}
        placeholder={props.placeholder}
        spellCheck={false}
        onChange={(event) => setValue(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => event.key === 'Enter' && save()}
        className={inputClass}
      />
    </SettingRow>
  )
}

// The key goes straight to the main process, which encrypts it; the interface only knows whether there is one.
function KeyField(props: { provider: AiKeyProvider; saved: boolean; onSave(key: string | null): Promise<void> }): React.JSX.Element {
  const [value, setValue] = useState('')
  return (
    <SettingRow title={t('API key')} htmlFor="ai-key" description={t('Encrypted on this computer with a key kept by the system.')}>
      <div className="flex gap-2">
        <input
          id="ai-key"
          type="password"
          autoComplete="off"
          value={value}
          placeholder={props.saved ? t('Saved key') : t('Paste the key')}
          onChange={(event) => setValue(event.target.value)}
          className={inputClass}
        />
        {value.trim() || !props.saved ? (
          <Button disabled={!value.trim()} onClick={() => void props.onSave(value.trim()).then(() => setValue(''))}>
            {t('Save')}
          </Button>
        ) : (
          <Button variant="outline" onClick={() => void props.onSave(null)}>
            {t('Remove')}
          </Button>
        )}
      </div>
    </SettingRow>
  )
}

function TestField(): React.JSX.Element {
  const [status, setStatus] = useState<'idle' | 'testing' | 'ok'>('idle')
  const [error, setError] = useState<string | null>(null)

  async function run(): Promise<void> {
    setStatus('testing')
    setError(null)
    try {
      await window.marola.testAi()
      setStatus('ok')
    } catch (testError) {
      setStatus('idle')
      setError(errorMessage(testError))
    }
  }

  return (
    <SettingRow title={t('Test the connection')} description={t('Asks the AI for a one-word answer.')}>
      <Button id="ai-test" variant="outline" className="w-full" disabled={status === 'testing'} onClick={() => void run()}>
        {status === 'testing' && <Spinner className="size-3.5" />}
        {status === 'ok' && <Check className="size-4 text-success" />}
        {status === 'ok' ? t('It works') : t('Test')}
      </Button>
      {error && <FieldError>{error}</FieldError>}
    </SettingRow>
  )
}

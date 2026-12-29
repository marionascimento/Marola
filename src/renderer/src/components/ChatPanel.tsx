import { ArrowUp, ChevronDown, MessageCircle, Sparkles, Square, Trash2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { chatKey } from '../../../shared/chat-context'
import { t } from '../../../shared/i18n'
import type { ChatMessage, ChatTarget } from '../../../shared/types'
import { errorMessage } from '../format'
import { Button, Spinner } from '../ui'
import { Markdown } from './Markdown'

// Conversation with the model about one meeting, a folder or all of them (ChatTarget). The answer shows
// while it is written; question and answer are saved when it finishes. "dock": question bar at the bottom
// of the view, with the conversation opening above it. "page": the conversation takes the whole view (ask
// view).
export function ChatPanel({
  target,
  suggestions,
  placeholder,
  variant,
  title = t('Questions'),
  initialQuestion = null
}: {
  target: ChatTarget
  // Ready-made questions, shown while the conversation is empty.
  suggestions: string[]
  placeholder: string
  variant: 'dock' | 'page'
  title?: string
  // Question asked in another view (the home bar); sent on open.
  initialQuestion?: { id: number; text: string } | null
}): React.JSX.Element {
  const key = chatKey(target)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [partial, setPartial] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const asked = useRef<number | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current = true
    window.marola.listChat(target).then(
      (list) => current && setMessages(list),
      (loadError: unknown) => current && setError(errorMessage(loadError))
    )
    return () => {
      current = false
    }
    // The key identifies the target (the folder object changes on every render).
  }, [key])

  useEffect(
    () =>
      window.marola.onChatDelta((delta) => {
        if (delta.key === key) setPartial(delta.text)
      }),
    [key]
  )

  useEffect(() => {
    if (!initialQuestion || asked.current === initialQuestion.id) return
    asked.current = initialQuestion.id
    void ask(initialQuestion.text)
  })

  // The conversation follows the answer while it is written.
  useEffect(() => {
    if (variant === 'dock') {
      if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
    } else {
      end.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [variant, messages.length, pending, partial, expanded])

  async function ask(text: string): Promise<void> {
    if (!text.trim() || pending !== null) return
    setPending(text.trim())
    setPartial('')
    setError(null)
    setQuestion('')
    setExpanded(true)
    try {
      await window.marola.askChat(target, text)
      setMessages(await window.marola.listChat(target))
    } catch (askError) {
      setError(errorMessage(askError))
      // The question goes back to the field, to try again.
      setQuestion(text)
    } finally {
      setPending(null)
      setPartial('')
    }
  }

  async function clear(): Promise<void> {
    await window.marola.clearChat(target)
    setMessages([])
    setExpanded(false)
  }

  const empty = messages.length === 0 && pending === null
  const conversation = (
    <ul className="space-y-5">
      {messages.map((message) => (
        <Message key={message.id} role={message.role} text={message.text} />
      ))}
      {pending !== null && (
        <>
          <Message role="user" text={pending} />
          <li data-role="pending" className="flex gap-3">
            <AssistantMark />
            <div className="min-w-0 flex-1 pt-0.5 text-[14.5px] leading-relaxed text-foreground">
              {partial ? (
                <Markdown text={partial} />
              ) : (
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Spinner className="size-3.5" />
                  {t('Thinking...')}
                </span>
              )}
            </div>
          </li>
        </>
      )}
    </ul>
  )
  const composer = (
    <Composer
      inputId="chat-input"
      value={question}
      onChange={setQuestion}
      onSubmit={() => void ask(question)}
      placeholder={placeholder}
      suggestions={variant === 'dock' && empty ? suggestions.slice(0, 2) : []}
      onSuggestion={(suggestion) => void ask(suggestion)}
      pending={pending !== null}
      onCancel={() => void window.marola.cancelChat(target)}
    />
  )
  const errorLine = error && (
    <p role="alert" className="mb-2 rounded-lg bg-destructive-soft px-3 py-2 text-[13px] text-destructive">
      {error}
    </p>
  )

  if (variant === 'page') {
    return (
      <div id="chat" className="flex flex-1 flex-col">
        <div className="w-full flex-1 px-4 pb-6 pt-6 sm:px-6 md:px-12">
          {empty ? (
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  onClick={() => void ask(suggestion)}
                  className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-left shadow-soft transition-colors hover:bg-accent"
                >
                  <MessageCircle className="mt-0.5 size-4 shrink-0 text-coral" />
                  <span className="text-[14px] font-medium text-foreground">{suggestion}</span>
                </button>
              ))}
            </div>
          ) : (
            <>
              {conversation}
              {pending === null && (
                <Button variant="ghost" size="sm" className="mt-4 -ml-3" onClick={() => void clear()}>
                  <Trash2 />
                  {t('Clear conversation')}
                </Button>
              )}
            </>
          )}
          <div ref={end} />
        </div>
        <Dock>
          {errorLine}
          {composer}
        </Dock>
      </div>
    )
  }

  return (
    <Dock>
      <div id="chat">
        {expanded && !empty && (
          <section className="animate-fade-up mb-2 flex max-h-[min(55vh,520px)] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-float">
            <header className="flex items-center gap-2 border-b border-border py-1.5 pl-4 pr-1.5">
              <Sparkles className="size-4 shrink-0 text-coral" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">{title}</span>
              {pending === null && (
                <Button variant="ghost" size="sm" onClick={() => void clear()}>
                  <Trash2 />
                  <span className="hidden sm:inline">{t('Clear')}</span>
                </Button>
              )}
              <Button variant="ghost" size="icon-sm" aria-label={t('Collapse the conversation')} onClick={() => setExpanded(false)}>
                <ChevronDown />
              </Button>
            </header>
            <div ref={scroller} className="overflow-y-auto px-4 py-4">
              {conversation}
            </div>
          </section>
        )}
        {!expanded && !empty && (
          <button
            onClick={() => setExpanded(true)}
            className="mb-2 inline-flex h-8 items-center gap-2 rounded-full border border-border bg-card px-3 text-[12.5px] font-medium text-muted-foreground shadow-soft transition-colors hover:text-foreground"
          >
            <MessageCircle className="size-3.5 text-coral" />
            {t('Show the conversation ({count})', { count: messages.filter((message) => message.role === 'user').length })}
          </button>
        )}
        {errorLine}
        {composer}
      </div>
    </Dock>
  )
}

// Sticky footer of the view, with a gradient so the content fades under it (also used by the home question
// bar). `mt-auto` pushes it to the bottom when the content is short; where the content already grows
// (`flex-1`), it changes nothing.
export function Dock({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="pointer-events-none sticky bottom-0 z-20 mt-auto bg-gradient-to-t from-background via-background/90 to-transparent px-4 pb-4 pt-10 sm:px-6 md:pb-5">
      <div className="pointer-events-auto mx-auto max-w-2xl">{children}</div>
    </div>
  )
}

// Question bar. Enter sends; Shift+Enter breaks the line.
export function Composer({
  inputId,
  value,
  onChange,
  onSubmit,
  placeholder,
  suggestions = [],
  onSuggestion,
  pending = false,
  onCancel
}: {
  inputId: string
  value: string
  onChange(value: string): void
  onSubmit(): void
  placeholder: string
  suggestions?: string[]
  onSuggestion?(suggestion: string): void
  pending?: boolean
  onCancel?(): void
}): React.JSX.Element {
  const input = useRef<HTMLTextAreaElement>(null)

  // The field grows with the text, up to about six lines. Empty, it keeps one line (the placeholder is
  // truncated with an ellipsis instead of wrapping).
  useLayoutEffect(() => {
    const field = input.current
    if (!field) return
    field.style.height = ''
    if (value) field.style.height = `${Math.min(field.scrollHeight, 160)}px`
  }, [value])

  function submit(event?: { preventDefault(): void }): void {
    event?.preventDefault()
    if (value.trim() && !pending) onSubmit()
  }

  return (
    <>
      {/* Suggestions above the bar, so they do not squeeze the field; in narrow windows, only the field. */}
      {suggestions.length > 0 && !value && (
        <div className="mb-2 hidden flex-wrap justify-center gap-1.5 sm:flex">
          {suggestions.map((suggestion) => (
            <SuggestionChip key={suggestion} text={suggestion} onClick={() => onSuggestion?.(suggestion)} />
          ))}
        </div>
      )}
      <form
        onSubmit={submit}
        className="flex items-end gap-2 rounded-2xl border border-border bg-card p-2 pl-4 shadow-float focus-within:border-ring"
      >
        <Sparkles className="mb-2 size-4 shrink-0 text-coral" aria-hidden />
        <textarea
          id={inputId}
          ref={input}
          rows={1}
          value={value}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event)
          }}
          className="h-8 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[14px] leading-5 text-foreground outline-none placeholder:truncate placeholder:text-subtle"
        />
        {pending ? (
          <Button
            id="chat-cancel"
            variant="outline"
            size="icon-sm"
            className="rounded-xl"
            aria-label={t('Stop the answer')}
            title={t('Stop the answer')}
            onClick={onCancel}
          >
            <Square className="size-3.5!" />
          </Button>
        ) : (
          <Button
            id={inputId === 'chat-input' ? 'chat-send' : `${inputId}-send`}
            type="submit"
            size="icon-sm"
            className="rounded-xl"
            aria-label={t('Ask')}
            title={t('Ask')}
            disabled={!value.trim()}
          >
            <ArrowUp />
          </Button>
        )}
      </form>
    </>
  )
}

function SuggestionChip({ text, onClick }: { text: string; onClick(): void }): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-8 shrink-0 whitespace-nowrap rounded-full border border-border bg-background px-3 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
    >
      {text}
    </button>
  )
}

function AssistantMark(): React.JSX.Element {
  return (
    <span aria-hidden className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-coral-soft text-coral">
      <Sparkles className="size-3.5" />
    </span>
  )
}

function Message({ role, text }: { role: ChatMessage['role']; text: string }): React.JSX.Element {
  if (role === 'user') {
    return (
      <li data-role="user" className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-muted px-4 py-2.5 text-[14px] text-foreground">
          {text}
        </div>
      </li>
    )
  }
  return (
    <li data-role="assistant" className="flex gap-3">
      <AssistantMark />
      <div className="min-w-0 flex-1 pt-0.5 text-[14.5px] leading-relaxed text-foreground">
        <Markdown text={text} />
      </div>
    </li>
  )
}

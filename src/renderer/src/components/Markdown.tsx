import type { ReactNode } from 'react'

// The bit of Markdown used in the answers: paragraphs, lists with "-" or "1." and **bold**. Builds React
// elements, without raw HTML.
export function Markdown({ text }: { text: string }): React.JSX.Element {
  const blocks: ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  let paragraph: string[] = []

  const flushParagraph = (): void => {
    if (paragraph.length === 0) return
    blocks.push(
      <p key={blocks.length} className="mb-2 last:mb-0">
        {inline(paragraph.join('\n'))}
      </p>
    )
    paragraph = []
  }
  const flushList = (): void => {
    if (!list) return
    const items = list.items.map((item, index) => (
      <li key={index} className="pl-1">
        {inline(item)}
      </li>
    ))
    blocks.push(
      list.ordered ? (
        <ol key={blocks.length} className="mb-2 list-decimal space-y-1 pl-5 last:mb-0 marker:text-muted-foreground">
          {items}
        </ol>
      ) : (
        <ul key={blocks.length} className="mb-2 list-disc space-y-1 pl-5 last:mb-0 marker:text-subtle">
          {items}
        </ul>
      )
    )
    list = null
  }

  for (const line of text.split('\n')) {
    const item = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/.exec(line)
    if (item) {
      flushParagraph()
      const ordered = item[2] !== undefined
      if (!list || list.ordered !== ordered) {
        flushList()
        list = { ordered, items: [] }
      }
      list.items.push(item[3])
    } else if (!line.trim()) {
      flushParagraph()
      flushList()
    } else if (list && /^\s+/.test(line)) {
      // Continuation of the previous item.
      list.items[list.items.length - 1] += ` ${line.trim()}`
    } else {
      flushList()
      paragraph.push(line.replace(/^#{1,6}\s+/, ''))
    }
  }
  flushParagraph()
  flushList()
  return <div className="whitespace-pre-wrap">{blocks}</div>
}

function inline(text: string): ReactNode[] {
  return text.split(/\*\*([^*]+)\*\*/).map((part, index) => (index % 2 === 1 ? (
      <strong key={index} className="font-semibold">
        {part}
      </strong>
    ) : (
      part
    )))
}

import { Fragment, type ReactNode } from 'react'

// Translated text with elements in the placeholders: t() is called without params, which leaves
// "{name}" in the text, and each one is replaced by its element.
export function RichText({ text, values }: { text: string; values: Record<string, ReactNode> }): React.JSX.Element {
  return (
    <>
      {text.split(/\{(\w+)\}/).map((part, index) => (
        // The capture group puts the placeholder names at the odd positions.
        <Fragment key={index}>{index % 2 === 1 ? values[part] : part}</Fragment>
      ))}
    </>
  )
}

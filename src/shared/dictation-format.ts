// Finishing of the dictated text for the focused app, without AI: Parakeet Ultra already returns
// punctuation, capitals and numbers, so only the rules of each kind of app apply here. Styles
// change capitals and punctuation, never the words.

// The focused field when the dictation started, read through Accessibility (marola-dictation).
export interface DictationContext {
  bundleId: string | null
  appName: string | null
  // AXRole of the focused field ("AXTextArea", "AXTextField"...).
  role: string | null
  // Tab address, when the app is a browser.
  url: string | null
  // The characters right before the cursor, when the field can be read.
  before: string | null
  // Password field: dictation does not write in it.
  secure: boolean
  // Names and terms in the text visible in the app (screen context), for the spelling of the
  // dictation.
  terms: string[]
}

export const APP_CATEGORIES = [
  'email',
  'work_chat',
  'personal_chat',
  'ai_chat',
  'code',
  'terminal',
  'document',
  'other'
] as const
export type AppCategory = (typeof APP_CATEGORIES)[number]

// Groups whose style the person chooses; AI chats and documents use the one for "other". Terminal,
// code and single-line fields have no style.
export const STYLE_GROUPS = ['email', 'work_chat', 'personal_chat', 'other'] as const
export type StyleGroup = (typeof STYLE_GROUPS)[number]
export const DICTATION_STYLES = ['formal', 'casual', 'very_casual'] as const
export type DictationStyle = (typeof DICTATION_STYLES)[number]
export type DictationStyles = Record<StyleGroup, DictationStyle>

export const DEFAULT_STYLES: DictationStyles = {
  email: 'formal',
  work_chat: 'casual',
  personal_chat: 'casual',
  other: 'formal'
}

// Stored styles (JSON), with missing or invalid ones set to the default.
export function parseStyles(stored: string | null | undefined): DictationStyles {
  let value: unknown = null
  try {
    value = stored ? JSON.parse(stored) : null
  } catch {
    value = null
  }
  const styles = { ...DEFAULT_STYLES }
  if (value && typeof value === 'object') {
    for (const group of STYLE_GROUPS) {
      const style = (value as Record<string, unknown>)[group]
      if (DICTATION_STYLES.includes(style as DictationStyle)) styles[group] = style as DictationStyle
    }
  }
  return styles
}

const APPS: Record<Exclude<AppCategory, 'other'>, { bundles: string[]; hosts: string[] }> = {
  email: {
    bundles: [
      'com.apple.mail',
      'com.microsoft.Outlook',
      'com.superhuman.electron',
      'com.readdle.SparkDesktop',
      'com.readdle.smartemail-Mac',
      'it.bloop.airmail2'
    ],
    hosts: ['mail.google.com', 'outlook.office.com', 'outlook.office365.com', 'outlook.live.com']
  },
  work_chat: {
    bundles: ['com.tinyspeck.slackmacgap', 'com.microsoft.teams2', 'com.microsoft.teams', 'us.zoom.xos'],
    hosts: ['app.slack.com', 'teams.microsoft.com', 'teams.cloud.microsoft', 'teams.live.com', 'chat.google.com']
  },
  personal_chat: {
    bundles: [
      'com.apple.MobileSMS',
      'net.whatsapp.WhatsApp',
      'desktop.WhatsApp',
      'ru.keepcoder.Telegram',
      'org.telegram.desktop',
      'org.whispersystems.signal-desktop',
      'com.hnc.Discord'
    ],
    hosts: ['web.whatsapp.com', 'web.telegram.org', 'discord.com', 'www.messenger.com']
  },
  ai_chat: {
    bundles: ['com.anthropic.claudefordesktop', 'com.openai.chat', 'com.openai.codex', 'ai.perplexity.mac'],
    hosts: [
      'claude.ai',
      'chatgpt.com',
      'chat.openai.com',
      'gemini.google.com',
      'www.perplexity.ai',
      'copilot.microsoft.com',
      'lovable.dev',
      'v0.app'
    ]
  },
  code: {
    bundles: [
      'com.microsoft.VSCode',
      'com.microsoft.VSCodeInsiders',
      // Cursor
      'com.todesktop.230313mzl4w4u92',
      'com.exafunction.windsurf',
      'dev.zed.Zed',
      'com.apple.dt.Xcode',
      'com.jetbrains.'
    ],
    hosts: ['github.dev', 'vscode.dev']
  },
  terminal: {
    bundles: [
      'com.apple.Terminal',
      'com.googlecode.iterm2',
      'dev.warp.Warp-Stable',
      'com.mitchellh.ghostty',
      'net.kovidgoyal.kitty',
      'com.github.wez.wezterm',
      'co.zeit.hyper'
    ],
    hosts: []
  },
  document: {
    bundles: [
      'com.apple.Notes',
      'com.apple.TextEdit',
      'com.apple.iWork.Pages',
      'notion.id',
      'md.obsidian',
      'com.microsoft.Word',
      'net.shinyfrog.bear',
      'com.lukilabs.lukiapp'
    ],
    hosts: ['docs.google.com', 'www.notion.so', 'notion.so', 'coda.io']
  }
}

// Single-line fields (subject, search, address): no final period.
const SINGLE_LINE_ROLES = new Set(['AXTextField', 'AXSearchField', 'AXComboBox'])

function urlHost(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}

// Kind of app by bundle id (one ending in "." is a prefix, like JetBrains') or, in a browser, by
// the tab address.
export function appCategory(context: Pick<DictationContext, 'bundleId' | 'url'>): AppCategory {
  const entries = Object.entries(APPS) as [AppCategory, { bundles: string[]; hosts: string[] }][]
  const host = urlHost(context.url)
  const byHost = host && entries.find(([, apps]) => apps.hosts.some((item) => host === item || host.endsWith(`.${item}`)))
  if (byHost) return byHost[0]
  const bundle = context.bundleId ?? ''
  const byBundle = entries.find(([, apps]) =>
    apps.bundles.some((item) => (item.endsWith('.') ? bundle.startsWith(item) : bundle === item))
  )
  return byBundle?.[0] ?? 'other'
}

function styleGroup(category: AppCategory): StyleGroup | null {
  switch (category) {
    case 'email':
    case 'work_chat':
    case 'personal_chat':
      return category
    case 'code':
    case 'terminal':
      return null
    default:
      return 'other'
  }
}

// Spoken "new line" and "new paragraph" (or "nova linha" and "novo parágrafo") become line breaks
// only when they stand alone between punctuation ("Hi. New line. How are you?"), so that "a new
// line of products" is kept.
const LINE_COMMAND = /(^|[.!?,;:]\s*)(novo parágrafo|nova linha|new paragraph|new line)\s*(?:[.!?,;:]+|$)\s*/giu
// Stray hesitations the model sometimes writes, in both languages. "um" stays: it is a filler in
// English but a word in Portuguese ("a", "one"), and the language of the dictation is unknown here.
const FILLERS = /(^|\s)(?:h[ãa]+|hum+|ahn+|hmm+|uh+|uhm+|umm+)[,.]?(?=\s|$)/giu

function capitalizeAfterBreaks(text: string): string {
  return text.replace(/(\n\s*)(\p{Ll})/gu, (_match, gap: string, letter: string) => gap + letter.toUpperCase())
}

// The text to be pasted: hesitations out, spoken line breaks, no dashes, the style of the app, and
// a leading space when the cursor is right after a word.
export function formatDictation(raw: string, context: DictationContext, styles: DictationStyles = DEFAULT_STYLES): string {
  let text = raw.replace(FILLERS, '$1')
  text = text.replace(LINE_COMMAND, (_match, lead: string, command: string) => {
    const end = lead.replace(/[,;:]\s*$/, '').trimEnd()
    return end + (/^novo|paragraph$/i.test(command) ? '\n\n' : '\n')
  })
  text = text
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim()
  text = capitalizeAfterBreaks(text)
  if (!text) return ''

  const category = appCategory(context)
  const group = styleGroup(category)
  const singleLine = context.role !== null && SINGLE_LINE_ROLES.has(context.role)
  const style = group && !singleLine ? styles[group] : null
  const oneWord = !/\s/.test(text)
  if (style === null || style !== 'formal' || oneWord) text = text.replace(/(?<!\.)\.$/, '')
  if (singleLine) text = text.replace(/\n+/g, ' ')
  // Very casual: no capital at the start (except in an acronym, like "API").
  if (style === 'very_casual') text = text.replace(/^(\p{Lu})(?!\p{Lu})/u, (letter) => letter.toLowerCase())

  const before = context.before ?? ''
  if (before && !/\s$/.test(before)) text = ` ${text}`
  return text
}

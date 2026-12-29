import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  appCategory,
  DEFAULT_STYLES,
  formatDictation,
  parseStyles,
  type DictationContext
} from '../src/shared/dictation-format'

const context = (bundleId: string | null, extra: Partial<DictationContext> = {}): DictationContext => ({
  bundleId,
  appName: null,
  role: 'AXTextArea',
  url: null,
  before: null,
  secure: false,
  terms: [],
  ...extra
})

test('kind of app by bundle id and, in a browser, by the tab address', () => {
  assert.equal(appCategory(context('com.apple.mail')), 'email')
  assert.equal(appCategory(context('com.tinyspeck.slackmacgap')), 'work_chat')
  assert.equal(appCategory(context('net.whatsapp.WhatsApp')), 'personal_chat')
  assert.equal(appCategory(context('com.googlecode.iterm2')), 'terminal')
  assert.equal(appCategory(context('com.jetbrains.intellij')), 'code')
  assert.equal(appCategory(context('com.google.Chrome', { url: 'https://mail.google.com/mail/u/0/#inbox' })), 'email')
  assert.equal(appCategory(context('com.google.Chrome', { url: 'https://claude.ai/new' })), 'ai_chat')
  assert.equal(appCategory(context('com.google.Chrome', { url: 'https://www.google.com/' })), 'other')
  assert.equal(appCategory(context(null)), 'other')
})

test('styles: formal keeps, casual drops the final period and very casual also the capital', () => {
  const text = 'Can you review the pull request today.'
  assert.equal(formatDictation(text, context('com.apple.mail')), 'Can you review the pull request today.')
  assert.equal(formatDictation(text, context('com.tinyspeck.slackmacgap')), 'Can you review the pull request today')
  const styles = { ...DEFAULT_STYLES, personal_chat: 'very_casual' as const }
  assert.equal(formatDictation(text, context('net.whatsapp.WhatsApp'), styles), 'can you review the pull request today')
  // An acronym at the start stays in capitals; ellipses and question marks stay.
  assert.equal(formatDictation('API down again?', context('net.whatsapp.WhatsApp'), styles), 'API down again?')
  assert.equal(formatDictation('Let me see...', context('com.tinyspeck.slackmacgap')), 'Let me see...')
})

test('terminal, code, single-line fields and single words get no final period', () => {
  assert.equal(formatDictation('Run the tests again.', context('com.apple.Terminal')), 'Run the tests again')
  assert.equal(formatDictation('Rename the function.', context('com.microsoft.VSCode')), 'Rename the function')
  assert.equal(
    formatDictation('Architecture proposal.', context('com.apple.mail', { role: 'AXTextField' })),
    'Architecture proposal'
  )
  assert.equal(formatDictation('Thanks.', context('com.apple.mail')), 'Thanks')
})

test('spoken line breaks, hesitations and dashes, in English', () => {
  assert.equal(
    formatDictation('Hi, Ana. New line. All set for tomorrow? New paragraph. Best.', context('com.apple.mail')),
    'Hi, Ana.\nAll set for tomorrow?\n\nBest.'
  )
  // "new line" and "new paragraph" in the middle of a sentence are text.
  assert.equal(
    formatDictation('We launched a new line of products.', context('com.apple.Notes')),
    'We launched a new line of products.'
  )
  assert.equal(
    formatDictation('Please add a new paragraph about costs.', context('com.apple.Notes')),
    'Please add a new paragraph about costs.'
  )
  assert.equal(formatDictation('Uh, I think uhm it works, hmm, mostly.', context('com.apple.Notes')), 'I think it works, mostly.')
  assert.equal(formatDictation('Uh-huh, that works.', context('com.apple.Notes')), 'Uh-huh, that works.')
  assert.equal(formatDictation('The deploy — the Friday one — is late.', context('com.apple.Notes')), 'The deploy, the Friday one, is late.')
})

test('spoken line breaks, hesitations and dashes, in Portuguese', () => {
  assert.equal(
    formatDictation('Oi, Ana. Nova linha. Tudo certo para amanhã? Novo parágrafo. Abraço.', context('com.apple.mail')),
    'Oi, Ana.\nTudo certo para amanhã?\n\nAbraço.'
  )
  assert.equal(
    formatDictation('Lançamos uma nova linha de produtos.', context('com.apple.Notes')),
    'Lançamos uma nova linha de produtos.'
  )
  assert.equal(formatDictation('Hum, acho que hã dá certo.', context('com.apple.Notes')), 'acho que dá certo.')
  // "um" is a word in Portuguese, not a filler.
  assert.equal(formatDictation('Um minuto, falta um teste.', context('com.apple.Notes')), 'Um minuto, falta um teste.')
  assert.equal(formatDictation('O deploy — o de sexta — atrasou.', context('com.apple.Notes')), 'O deploy, o de sexta, atrasou.')
})

test('space before the text when the cursor is right after a word', () => {
  assert.equal(formatDictation('Then test it.', context('com.apple.Notes', { before: 'done.' })), ' Then test it.')
  assert.equal(formatDictation('Then test it.', context('com.apple.Notes', { before: 'done. ' })), 'Then test it.')
  assert.equal(formatDictation('Then test it.', context('com.apple.Notes', { before: '' })), 'Then test it.')
  assert.equal(formatDictation('  ', context('com.apple.Notes')), '')
})

test('stored styles: missing or invalid ones get the default', () => {
  assert.deepEqual(parseStyles(null), DEFAULT_STYLES)
  assert.deepEqual(parseStyles('{"email":"casual","other":"shouting"}'), { ...DEFAULT_STYLES, email: 'casual' })
  assert.deepEqual(parseStyles('not json'), DEFAULT_STYLES)
})

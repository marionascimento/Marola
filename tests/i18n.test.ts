import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, test } from 'node:test'
import { resolveLocale, setLocale, t, tc, tn } from '../src/shared/i18n'
import { ptBR } from '../src/shared/locales/pt-BR'

afterEach(() => setLocale('en'))

// A string literal with single, double or no-substitution template quotes.
const LITERAL = String.raw`('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")`

function sourceKeys(): Map<string, string> {
  const root = path.join(import.meta.dirname, '..', 'src')
  const keys = new Map<string, string>()
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file) || file.includes('locales') || file.endsWith('i18n.ts')) continue
    const code = readFileSync(path.join(root, file), 'utf8')
    const value = (literal: string): string => new Function(`return ${literal}`)() as string
    for (const match of code.matchAll(new RegExp(String.raw`(?<![\w.])t\(\s*${LITERAL}`, 'g'))) keys.set(value(match[1]), file)
    for (const match of code.matchAll(new RegExp(String.raw`(?<![\w.])tc\(\s*${LITERAL},\s*${LITERAL}`, 'g'))) {
      keys.set(`${value(match[1])}::${value(match[2])}`, file)
    }
    for (const match of code.matchAll(new RegExp(String.raw`(?<![\w.])tn\([^'"]*?${LITERAL},\s*${LITERAL}`, 'g'))) {
      keys.set(value(match[1]), file)
      keys.set(value(match[2]), file)
    }
  }
  return keys
}

test('every text of the interface has a Brazilian Portuguese translation, and none is left over', () => {
  const keys = sourceKeys()
  assert.ok(keys.size > 200)
  const missing = [...keys].filter(([key]) => !(key in ptBR)).map(([key, file]) => `${file}: ${key}`)
  assert.deepEqual(missing, [])
  assert.deepEqual(Object.keys(ptBR).filter((key) => !keys.has(key)), [])
})

test('translations keep the parameters of the original', () => {
  const params = (text: string): string[] => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort()
  for (const [key, text] of Object.entries(ptBR)) assert.deepEqual(params(text), params(key), key)
})

test('the locale comes from the setting or, with "system", from the Mac', () => {
  assert.equal(resolveLocale('system', 'pt-PT'), 'pt-BR')
  assert.equal(resolveLocale('system', 'pt'), 'pt-BR')
  assert.equal(resolveLocale('system', 'es-ES'), 'en')
  assert.equal(resolveLocale('system', null), 'en')
  assert.equal(resolveLocale('en', 'pt-BR'), 'en')
})

test('texts, plurals and contexts follow the locale', () => {
  assert.equal(t('Participant {n}', { n: 2 }), 'Participant 2')
  setLocale('pt-BR')
  assert.equal(t('Participant {n}', { n: 2 }), 'Participante 2')
  assert.equal(t('A text with no translation'), 'A text with no translation')
  assert.equal(tc('nowhere', 'Open'), 'Open')
  assert.equal(tn(2, '{count} thing', '{count} things'), '2 things')
})

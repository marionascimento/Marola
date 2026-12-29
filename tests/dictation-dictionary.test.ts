import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addCorrections, applyDictionary, learnedCorrections, parseDictionary } from '../src/shared/dictation-dictionary'

const DICTIONARY = parseDictionary(`
# names and terms
Coolify
Databricks
Isabella
Initech
IA
tia go → Tiago
cola fi -> Collify
`)

test('dictionary lines: terms, replacements and comments', () => {
  assert.deepEqual(DICTIONARY.slice(0, 2), [
    { spoken: [], written: 'Coolify' },
    { spoken: [], written: 'Databricks' }
  ])
  assert.deepEqual(DICTIONARY.at(-2), { spoken: ['tia', 'go'], written: 'Tiago' })
  assert.deepEqual(DICTIONARY.at(-1), { spoken: ['cola', 'fi'], written: 'Collify' })
})

test('case, accents and what sounds similar become the dictionary term', () => {
  assert.equal(applyDictionary('the deploy on coolify failed', DICTIONARY), 'the deploy on Coolify failed')
  assert.equal(applyDictionary('it went up on cool if i yesterday', DICTIONARY), 'it went up on Coolify yesterday')
  assert.equal(applyDictionary('a migração para o data bricks', DICTIONARY), 'a migração para o Databricks')
  assert.equal(applyDictionary('I talked to Isabela.', DICTIONARY), 'I talked to Isabella.')
  assert.equal(applyDictionary('the ini-tech meeting', DICTIONARY), 'the Initech meeting')
  assert.equal(applyDictionary('the ínitech meeting', DICTIONARY), 'the Initech meeting')
})

test('exact replacements, ignoring case and accents', () => {
  assert.equal(applyDictionary('Talk to Tía Go tomorrow.', DICTIONARY), 'Talk to Tiago tomorrow.')
  assert.equal(applyDictionary('Cola fi is live', DICTIONARY), 'Collify is live')
})

test('does not replace short words, cross punctuation or touch what is only similar', () => {
  // "IA" has fewer than 4 letters: the Portuguese verb form "ia" stays.
  assert.equal(applyDictionary('eu ia falar disso', DICTIONARY), 'eu ia falar disso')
  assert.equal(applyDictionary('cool, if i could', DICTIONARY), 'cool, if i could')
  assert.equal(applyDictionary('the cooler broke', DICTIONARY), 'the cooler broke')
  assert.equal(applyDictionary('nothing to replace', []), 'nothing to replace')
})

test('the person\'s corrections in the pasted text: short, similar replacements, not rewrites', () => {
  assert.deepEqual(learnedCorrections('I opened Figna yesterday.', 'I opened Figma yesterday.'), [{ heard: 'Figna', written: 'Figma' }])
  assert.deepEqual(learnedCorrections('it is on cool if i today', 'it is on Coolify today'), [{ heard: 'cool if i', written: 'Coolify' }])
  // A capital in the middle of the text is a name; at the start, it is just the sentence.
  assert.deepEqual(learnedCorrections('the meeting with initech', 'the meeting with Initech'), [{ heard: 'initech', written: 'Initech' }])
  assert.deepEqual(learnedCorrections('project update', 'Project update'), [])
  // A word replaced by a very different one is a rewrite; added text does not count.
  assert.deepEqual(learnedCorrections('let us have lunch', 'let us have dinner'), [])
  assert.deepEqual(learnedCorrections('let us have lunch', 'let us have lunch early tomorrow'), [])
  assert.deepEqual(learnedCorrections('um dois três quatro cinco', 'uma dos tres quatra cinca'), [])
})

test('corrections go into the dictionary as a term or a replacement, without repeating', () => {
  const first = addCorrections('Coolify', [
    { heard: 'Figna', written: 'Figma' },
    { heard: 'Isabela', written: 'Isabella' }
  ])
  // "figna" is far from "Figma" (20%): replacement; "Isabela" is close: term.
  assert.equal(first.text, 'Coolify\nfigna → Figma\nIsabella')
  assert.deepEqual(first.added, ['Figma', 'Isabella'])
  assert.equal(applyDictionary('I showed Figna to Isabela', parseDictionary(first.text)), 'I showed Figma to Isabella')
  const again = addCorrections(first.text, [{ heard: 'figna', written: 'Figma' }])
  assert.equal(again.text, first.text)
  assert.deepEqual(again.added, [])
  assert.equal(addCorrections('', [{ heard: 'cool if i', written: 'Coolify' }]).text, 'Coolify')
})

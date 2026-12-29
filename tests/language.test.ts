import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EnglishSlipDetector, looksEnglish } from '../src/main/transcription/language'

test('catches the slips of Parakeet into English', () => {
  assert.equal(looksEnglish('a questão do uso racional and por consequência também'), true)
  assert.equal(looksEnglish('nesse sentido, so the department is situated in'), true)
  assert.equal(looksEnglish('Is that the same thing?'), true)
})

test('does not take Portuguese for English', () => {
  assert.equal(looksEnglish('As consultas da tela de clientes estão levando mais de oito segundos.'), false)
  assert.equal(looksEnglish('O Diego isolou o problema e a Carla revisou o pull request.'), false)
  assert.equal(looksEnglish('Vamos fazer o deploy na sexta, com o time de dados.'), false)
})

test('English is only a slip when the recent segments are clearly Portuguese', () => {
  const portuguese = 'Isso não foi muito bom para a gente.'
  const english = 'That is what we have.'
  const meeting = new EnglishSlipDetector()
  assert.equal(meeting.check(english), false)
  const brazilian = new EnglishSlipDetector()
  for (let index = 0; index < 3; index++) assert.equal(brazilian.check(portuguese), false)
  // One English segment in a row is not enough to say the meeting switched; after two, it did.
  assert.equal(brazilian.check(english), true)
  assert.equal(brazilian.check(english), true)
  assert.equal(brazilian.check(english), false)
})

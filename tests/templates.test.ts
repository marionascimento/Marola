import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { setLocale } from '../src/shared/i18n'
import { builtinTemplates, findTemplate, isBuiltinTemplate, mergeTemplates, templateInstructions, untitledTemplate } from '../src/shared/templates'

afterEach(() => setLocale('en'))

test('the list joins the built-in templates (with the edit in place) and the person\'s own, with the uses of each', () => {
  const list = mergeTemplates(
    [
      { id: 'daily', name: 'Team daily', icon: 'calendar-check', context: 'One section per person, always.', sections: [] },
      { id: 'c1', name: 'Committee', icon: 'hash', context: 'Committee decisions first.', sections: [] }
    ],
    { daily: 3, c1: 1 }
  )
  assert.deepEqual(
    list.map((template) => template.id),
    [...builtinTemplates().map((template) => template.id), 'c1']
  )
  const daily = list.find((template) => template.id === 'daily')!
  assert.equal(daily.name, 'Team daily')
  assert.equal(daily.builtin, true)
  assert.equal(daily.modified, true)
  assert.equal(daily.uses, 3)
  const general = list.find((template) => template.id === 'general')!
  assert.equal(general.modified, false)
  assert.equal(general.uses, 0)
  const mine = list.find((template) => template.id === 'c1')!
  assert.equal(mine.builtin, false)
  assert.equal(mine.uses, 1)
})

test('a template that no longer exists (deleted) becomes General', () => {
  const list = mergeTemplates([{ id: 'general', name: 'Edited general', icon: 'file-text', context: 'Topics.', sections: [] }])
  assert.equal(findTemplate('c-deleted', list).name, 'Edited general')
  assert.equal(findTemplate('daily').id, 'daily')
  assert.equal(findTemplate(undefined).id, 'general')
})

test('the prompt of the template has the context and the sections in order, without the empty ones', () => {
  const text = templateInstructions({
    context: 'Technical committee meeting.',
    sections: [
      { title: 'Decisions', instructions: 'Each decision with the reason.' },
      { title: '', instructions: '' },
      { title: 'Risks', instructions: '' }
    ]
  })
  assert.equal(
    text,
    'Technical committee meeting.\nUse these sections, in this order, and only the ones with content (the context above may ask for others besides them):\n- Decisions: Each decision with the reason.\n- Risks'
  )
  assert.equal(templateInstructions({ context: 'Only the context.', sections: [] }), 'Only the context.')
})

test('the built-in templates are in the language of the interface, with the same ids and shape', () => {
  const english = builtinTemplates()
  assert.deepEqual(
    english.map((template) => template.id),
    ['general', 'daily', 'one-on-one', 'client', 'project', 'interview']
  )
  setLocale('pt-BR')
  const portuguese = builtinTemplates()
  assert.deepEqual(
    portuguese.map((template) => [template.id, template.icon, template.sections.length]),
    english.map((template) => [template.id, template.icon, template.sections.length])
  )
  assert.equal(findTemplate(undefined).name, 'Geral')
  assert.equal(findTemplate('interview').name, 'Entrevista')
  assert.equal(findTemplate('project').sections[1].title, 'Riscos e bloqueios')
  assert.equal(untitledTemplate(), 'Modelo sem título')
  assert.equal(isBuiltinTemplate('one-on-one'), true)
  assert.equal(isBuiltinTemplate('um-a-um'), false)
})

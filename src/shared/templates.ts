import { t } from './i18n'
import { iconName, type IconName } from './icons'

// Note templates: the context of the meeting (what it is and how to organize it) and the fixed
// sections, each with what the AI should put in it. All of it goes in the system prompt after the
// general rules, which do not change (src/main/notes/generator.ts). The built-in ones are here; the
// person can edit them (the edit goes to the database and the original can be restored) and create
// their own.
export interface TemplateSection {
  title: string
  instructions: string
}

export interface NotesTemplate {
  id: string
  name: string
  icon: IconName
  // What this meeting is and how to organize the notes.
  context: string
  sections: TemplateSection[]
}

// A template as the interface shows it: the built-in one (with the person's edit, if any) or their own.
export interface TemplateInfo extends NotesTemplate {
  builtin: boolean
  // Built-in template edited by the person: the original can be restored.
  modified: boolean
  // How many meetings use the template.
  uses: number
}

// What the templates screen sends to be saved; without an id, it is a new template.
export type TemplateInput = Omit<NotesTemplate, 'id'> & { id?: string }

// The built-in templates in the language of the app.
export function builtinTemplates(): NotesTemplate[] {
  return [
    {
      id: 'general',
      name: t('General'),
      icon: 'file-text',
      context: t(
        'Any meeting. Organize the sections by the topics of the conversation, in the order they came up, with headings that say what was discussed.'
      ),
      sections: []
    },
    {
      id: 'daily',
      name: t('Daily'),
      icon: 'calendar-check',
      context: t(
        'Daily team meeting. Make one section per person, with their name as the heading, and in the points what they did, what they will do and what is blocking them.'
      ),
      sections: [{ title: t('Other topics'), instructions: t('What was discussed outside of each person\'s update.') }]
    },
    {
      id: 'one-on-one',
      name: t('1:1'),
      icon: 'user-round',
      context: t('One-on-one conversation between a manager and someone on the team. Short, actionable notes that make follow-up easy.'),
      sections: [
        { title: t('How they are doing'), instructions: t('Mood, workload and what is weighing on them.') },
        { title: t('Topics discussed'), instructions: t('Priorities, progress and challenges that came up.') },
        { title: t('Feedback'), instructions: t('Feedback given and received, with the examples mentioned.') },
        { title: t('Growth and career'), instructions: t('Goals, next career steps and the support agreed on.') }
      ]
    },
    {
      id: 'client',
      name: t('Client or vendor'),
      icon: 'handshake',
      context: t('Meeting with a client, vendor or partner.'),
      sections: [
        { title: t('Context'), instructions: t('Who the company is, who attended and why the meeting took place.') },
        { title: t('Needs and problems'), instructions: t('What the other side needs and what bothers them today.') },
        { title: t('What was presented'), instructions: t('Product, proposal or solution shown, and the reaction.') },
        { title: t('Questions and objections'), instructions: t('Questions, resistance and how they were answered.') },
        { title: t('Commercial terms'), instructions: t('Price, timeline, contract and next steps of the negotiation.') }
      ]
    },
    {
      id: 'project',
      name: t('Project status'),
      icon: 'kanban',
      context: t('Project follow-up. Mention dates, percentages and people responsible when they are said.'),
      sections: [
        { title: t('Progress'), instructions: t('What moved forward since the last meeting and where each workstream stands.') },
        { title: t('Risks and blockers'), instructions: t('What may delay or stop the work, and what was decided about each risk.') },
        { title: t('Deadlines and milestones'), instructions: t('Agreed dates, deliverables and milestones.') },
        { title: t('Dependencies'), instructions: t('What depends on other people, teams or vendors.') }
      ]
    },
    {
      id: 'interview',
      name: t('Interview'),
      icon: 'briefcase',
      context: t('Interview with a candidate. Give no score or recommendation that was not said.'),
      sections: [
        { title: t('Background'), instructions: t('Companies, roles and time in each one.') },
        { title: t('Technical experience'), instructions: t('Technologies, projects and concrete examples mentioned.') },
        { title: t('Behavior and motivation'), instructions: t('How they work in a team, why they want to change and what they are looking for.') },
        { title: t('Strengths'), instructions: t('What stood out in the conversation.') },
        { title: t('Points of attention'), instructions: t('Gaps or vague answers.') },
        { title: t('Candidate questions'), instructions: t('What the candidate wanted to know.') }
      ]
    }
  ]
}

export const DEFAULT_TEMPLATE = 'general'

export function untitledTemplate(): string {
  return t('Untitled template')
}

// When the template is not in the list (deleted, or an old id), General applies.
export function findTemplate<T extends NotesTemplate>(id: string | null | undefined, list: readonly T[]): T
export function findTemplate(id: string | null | undefined): NotesTemplate
export function findTemplate(id: string | null | undefined, list: readonly NotesTemplate[] = builtinTemplates()): NotesTemplate {
  return (
    list.find((template) => template.id === id) ??
    list.find((template) => template.id === DEFAULT_TEMPLATE) ??
    builtinTemplates()[0]
  )
}

// The list on screen: the built-in ones in their usual order (with the person's edit in place of the
// original), then their own, in the order they were created. `saved` are the rows of the database.
export function mergeTemplates(saved: readonly NotesTemplate[], uses: Record<string, number> = {}): TemplateInfo[] {
  const byId = new Map(saved.map((template) => [template.id, template]))
  const builtins = builtinTemplates().map((original) => {
    const edited = byId.get(original.id)
    return { ...(edited ?? original), builtin: true, modified: edited !== undefined, uses: uses[original.id] ?? 0 }
  })
  const mine = saved
    .filter((template) => !isBuiltinTemplate(template.id))
    .map((template) => ({ ...template, builtin: false, modified: false, uses: uses[template.id] ?? 0 }))
  return [...builtins, ...mine]
}

export function isBuiltinTemplate(id: string): boolean {
  return builtinTemplates().some((template) => template.id === id)
}

// What the template tells the AI, after "Note template: <name>.". Sections with no title or
// instructions (still being written on screen) are left out.
export function templateInstructions(template: Pick<NotesTemplate, 'context' | 'sections'>): string {
  const sections = template.sections.filter((section) => section.title.trim() || section.instructions.trim())
  return [
    template.context.trim(),
    sections.length > 0 &&
      [
        'Use these sections, in this order, and only the ones with content (the context above may ask for others besides them):',
        ...sections.map((section) =>
          section.instructions.trim()
            ? `- ${section.title.trim() || 'Untitled'}: ${section.instructions.trim()}`
            : `- ${section.title.trim()}`
        )
      ].join('\n')
  ]
    .filter(Boolean)
    .join('\n')
}

// Normalizes what comes from the database or the screen.
export function cleanSections(value: unknown): TemplateSection[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      title: typeof item.title === 'string' ? item.title : '',
      instructions: typeof item.instructions === 'string' ? item.instructions : ''
    }))
}

export function templateIcon(value: unknown): IconName {
  return iconName(value, 'file-text')
}

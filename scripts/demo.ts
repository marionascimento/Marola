// Opens Marola with made-up meetings, in a temporary folder: to try the interface, or to take the
// screenshots of the README without anyone's data. Usage:
//   npm run demo                 opens the app in English
//   npm run demo -- pt-BR        in Brazilian Portuguese
//   npm run demo -- en --shots   saves the screenshots in docs/images and quits
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import electron from 'electron'
import { MeetingStore } from '../src/main/storage/meeting-store'
import { setLocale, type Locale } from '../src/shared/i18n'
import type { MeetingNotes } from '../src/shared/types'
// @ts-expect-error a plain script, without types
import { connect, sleep } from './lib/devtools.mjs'

const PORT = 9377
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

interface DemoMeeting {
  title: string
  folder: 0 | 1 | 2
  daysAgo: number
  minutes: number
  participants: string
  template: string
  myNotes: string
  names: Record<string, string>
  // [seconds, speaker ('' is the owner), text]
  lines: [number, string, string][]
  notes: MeetingNotes
}

const day = (offset: number): string => new Date(Date.now() + offset * DAY).toLocaleDateString('en-CA')
const point = (text: string, mine = false): { text: string; mine: boolean } => ({ text, mine })

function content(locale: Locale): { folders: [string, string][]; meetings: DemoMeeting[] } {
  const pt = locale === 'pt-BR'
  const x = (en: string, ptBR: string): string => (pt ? ptBR : en)
  return {
    folders: [
      ['Acme', x('Website project for Acme', 'Projeto do site da Acme')],
      [x('Team', 'Time'), x('Dailies and planning', 'Dailies e planejamento')],
      [x('Hiring', 'Contratação'), x('Interviews', 'Entrevistas')]
    ],
    meetings: [
      {
        title: x('Acme: website launch plan', 'Acme: plano de lançamento do site'),
        folder: 0,
        daysAgo: 0,
        minutes: 32,
        participants: 'Ana Lima, Ben Carter',
        template: 'project',
        myNotes: x('launch on the 14th?\nforms still failing on mobile\nask Ben about the budget', 'lançar dia 14?\nformulários falham no celular\nperguntar o orçamento ao Ben'),
        names: { '1': 'Ana Lima', '2': 'Ben Carter' },
        lines: [
          [4, '1', x('Good morning! Shall we start with the launch date?', 'Bom dia! Começamos pela data de lançamento?')],
          [9, '', x('Yes. I would keep the 14th, if the forms are fixed by Wednesday.', 'Sim. Eu manteria o dia 14, se os formulários estiverem corrigidos até quarta.')],
          [17, '2', x('The 14th works for us. Marketing needs three days to prepare the announcement.', 'O dia 14 serve para nós. O marketing precisa de três dias para preparar o anúncio.')],
          [26, '1', x('Then let us freeze the content on Friday.', 'Então congelamos o conteúdo na sexta.')],
          [31, '', x('And the budget for the extra pages, Ben?', 'E o orçamento das páginas extras, Ben?')],
          [35, '2', x('Approved. I will send the signed version tomorrow.', 'Aprovado. Mando a versão assinada amanhã.')]
        ],
        notes: {
          title: x('Acme: website launch plan', 'Acme: plano de lançamento do site'),
          summary: x(
            'The new site launches on the 14th, as long as the mobile forms are fixed by Wednesday. The budget for the extra pages was approved.',
            'O novo site entra no ar no dia 14, desde que os formulários no celular sejam corrigidos até quarta. O orçamento das páginas extras foi aprovado.'
          ),
          sections: [
            {
              heading: x('Deadlines and milestones', 'Prazos e marcos'),
              points: [
                point(x('Launch on the 14th.', 'Lançamento no dia 14.'), true),
                point(x('Content is frozen on Friday.', 'O conteúdo é congelado na sexta.')),
                point(x('Marketing needs three days to prepare the announcement.', 'O marketing precisa de três dias para preparar o anúncio.'))
              ]
            },
            {
              heading: x('Risks and blockers', 'Riscos e bloqueios'),
              points: [
                point(x('The forms still fail on mobile.', 'Os formulários ainda falham no celular.'), true),
                point(x('If they are not ready by Wednesday, the date is reviewed.', 'Se não ficarem prontos até quarta, a data é revista.'))
              ]
            },
            {
              heading: x('Budget', 'Orçamento'),
              points: [point(x('Ben confirmed the budget for the extra pages.', 'Ben confirmou o orçamento das páginas extras.'), true)]
            }
          ],
          decisions: [
            x('Keep the launch on the 14th.', 'Manter o lançamento no dia 14.'),
            x('Freeze the content on Friday.', 'Congelar o conteúdo na sexta.')
          ],
          actionItems: [
            { task: x('Fix the forms on mobile', 'Corrigir os formulários no celular'), owner: 'You', due: x('by Wednesday', 'até quarta'), dueDate: day(2) },
            { task: x('Send the signed budget', 'Enviar o orçamento assinado'), owner: 'Ben Carter', due: x('tomorrow', 'amanhã'), dueDate: day(1) },
            { task: x('Prepare the final content', 'Preparar o conteúdo final'), owner: 'Ana Lima', due: x('Friday', 'sexta'), dueDate: day(4) }
          ]
        }
      },
      {
        title: x('Team daily', 'Daily do time'),
        folder: 1,
        daysAgo: 0,
        minutes: 14,
        participants: 'Chloe Martin, Davi Rocha',
        template: 'daily',
        myNotes: '',
        names: { '1': 'Chloe Martin', '2': 'Davi Rocha' },
        lines: [[3, '1', x('I finished the search yesterday.', 'Terminei a busca ontem.')]],
        notes: {
          title: x('Team daily', 'Daily do time'),
          summary: x('Search is finished and goes to review today.', 'A busca está pronta e vai para revisão hoje.'),
          sections: [{ heading: 'Chloe Martin', points: [point(x('Finished the search.', 'Terminou a busca.'))] }],
          decisions: [],
          actionItems: [
            { task: x('Review the search', 'Revisar a busca'), owner: 'You', due: x('today', 'hoje'), dueDate: day(0) },
            { task: x('Write the release notes', 'Escrever as notas da versão'), owner: 'Davi Rocha', due: null, dueDate: null },
            { task: x('Book the test devices', 'Reservar os aparelhos de teste'), owner: null, due: null, dueDate: null }
          ]
        }
      },
      {
        title: x('Interview: product designer', 'Entrevista: designer de produto'),
        folder: 2,
        daysAgo: 1,
        minutes: 45,
        participants: 'Emma Novak',
        template: 'interview',
        myNotes: '',
        names: { '1': 'Emma Novak' },
        lines: [[5, '1', x('I have worked with design systems for six years.', 'Trabalho com design systems há seis anos.')]],
        notes: {
          title: x('Interview: product designer', 'Entrevista: designer de produto'),
          summary: x('Emma has six years of experience with design systems and is looking for a smaller team.', 'Emma tem seis anos de experiência com design systems e procura um time menor.'),
          sections: [{ heading: x('Background', 'Trajetória'), points: [point(x('Six years with design systems.', 'Seis anos com design systems.'))] }],
          decisions: [],
          actionItems: [{ task: x('Send feedback to Emma', 'Mandar o retorno para Emma'), owner: 'You', due: null, dueDate: null }]
        }
      }
    ]
  }
}

function seed(file: string, locale: Locale): void {
  setLocale(locale)
  const store = new MeetingStore(file)
  store.setLanguage(locale)
  store.setAi({ provider: 'codex' })
  store.setCallAlerts(false)
  store.setTrayIcon(false)
  const { folders, meetings } = content(locale)
  const colors = ['blue', 'green', 'purple'] as const
  const icons = ['briefcase', 'calendar-check', 'user-round'] as const
  const folderIds = folders.map(([name, description], i) => store.createFolder({ name, description, color: colors[i], icon: icons[i] }).id)
  for (const [i, meeting] of meetings.entries()) {
    const startedAt = new Date().setHours(14 - 2 * i, 0, 0, 0) - meeting.daysAgo * DAY
    const id = store.createMeeting(startedAt, meeting.participants, meeting.template, meeting.title, folderIds[meeting.folder])
    for (const [startSec, speaker, text] of meeting.lines) {
      store.addSegment(id, speaker ? 'system' : 'mic', { startSec, endSec: startSec + 4, text })
    }
    const voices = store.systemSegments(id).map((segment, n) => [segment.id, meeting.lines.filter(([, s]) => s)[n][1]] as const)
    store.setSpeakers(id, new Map(voices))
    store.setSpeakerNames(id, meeting.names)
    store.setMyNotes(id, meeting.myNotes)
    store.finishMeeting(id, startedAt + meeting.minutes * MINUTE)
    store.saveNotes(id, meeting.notes)
  }
  store.close()
}

async function screenshots(locale: Locale): Promise<void> {
  const page = await connect({ port: PORT, shotsDir: path.resolve('docs/images') })
  const suffix = locale === 'en' ? '' : `.${locale}`
  const text = content(locale)
  const click = (label: string): Promise<void> =>
    page.evaluate(`[...document.querySelectorAll('button, a, [role=button]')].find((e) => e.textContent.includes(${JSON.stringify(label)})).click()`)
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1240, height: 800, deviceScaleFactor: 2, mobile: false })
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await page.waitFor(`document.body.innerText.includes(${JSON.stringify(text.meetings[0].title)})`, 20_000)
  await click(text.meetings[0].title)
  await page.waitFor(`document.body.innerText.includes(${JSON.stringify(text.meetings[0].notes.decisions[0])})`, 10_000)
  await sleep(500)
  await page.shot(`meeting${suffix}`)
  await click(locale === 'en' ? 'Tasks' : 'Pendências')
  await page.waitFor(`document.body.innerText.includes(${JSON.stringify(text.meetings[1].notes.actionItems[0].task)})`, 10_000)
  await sleep(500)
  await page.shot(`tasks${suffix}`)
  page.close()
}

async function main(): Promise<void> {
  const locale: Locale = process.argv.includes('pt-BR') ? 'pt-BR' : 'en'
  const shots = process.argv.includes('--shots')
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'marola-demo-'))
  seed(path.join(dataDir, 'marola.db'), locale)
  const app = spawn(electron as unknown as string, [...(shots ? [`--remote-debugging-port=${PORT}`] : []), '.'], {
    env: { ...process.env, MAROLA_DATA_DIR: dataDir, MAROLA_LAUNCH_AGENTS: path.join(dataDir, 'LaunchAgents') },
    stdio: 'ignore'
  })
  const closed = new Promise((resolve) => app.on('close', resolve))
  try {
    if (shots) {
      await screenshots(locale)
      app.kill()
    }
    await closed
  } finally {
    app.kill()
    rmSync(dataDir, { recursive: true, force: true })
  }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})

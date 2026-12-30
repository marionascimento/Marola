import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { MeetingStore } from '../src/main/storage/meeting-store'

// The real MCP server (src/mcp/server.ts), over stdio, on a temporary database.
const ROOT = path.resolve(import.meta.dirname, '..')
const dir = mkdtempSync(path.join(os.tmpdir(), 'marola-mcp-'))
const client = new Client({ name: 'test', version: '1.0.0' })
let meeting = 0

before(async () => {
  const store = new MeetingStore(path.join(dir, 'marola.db'))
  const folder = store.createFolder({ name: 'Acme', description: 'Work', icon: 'folder', color: 'graphite' })
  store.createFolder({ name: 'Personal', description: '', icon: 'folder', color: 'graphite' })
  meeting = store.createMeeting(new Date(2026, 9, 26, 15).getTime(), 'Flávia', 'general', null, folder.id)
  store.addSegment(meeting, 'mic', { startSec: 1, endSec: 3, text: 'I will send the three final tables.' })
  store.addSegment(meeting, 'system', { startSec: 4, endSec: 6, text: 'Great, I will review the job tomorrow.' })
  store.finishMeeting(meeting, new Date(2026, 9, 26, 16).getTime())
  store.saveNotes(meeting, {
    title: 'Job promotion',
    summary: 'Prepare the promotion of the job to production.',
    sections: [],
    decisions: [],
    actionItems: [
      { task: 'Send Flávia the three final tables', owner: 'You', due: null },
      { task: 'Review the job code', owner: 'Flávia', due: 'tomorrow' }
    ]
  })
  store.close()
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(ROOT, 'src', 'mcp', 'server.ts')],
      env: { ...process.env, MAROLA_DATA_DIR: dir } as Record<string, string>,
      stderr: 'ignore'
    })
  )
})

after(async () => {
  await client.close()
  rmSync(dir, { recursive: true, force: true })
})

async function call(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
  const text = result.content.map((item) => item.text).join('\n')
  if (result.isError) throw new Error(text)
  return text
}

test('MCP: tools, and reading folders, meetings and tasks', async () => {
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map((tool) => tool.name).sort(), [
    'create_task',
    'get_meeting',
    'list_folders',
    'list_meetings',
    'list_tasks',
    'move_meeting',
    'search_meetings',
    'update_task'
  ])
  assert.match(await call('list_folders'), /\[1\] Acme: Work\n {2}1 meeting; open tasks: 1 mine, 1 waiting on, 0 to sort/)
  assert.match(await call('list_meetings', { folder: 'acme' }), /\[1\] 2026-10-26 15:00 · Job promotion · folder: Acme/)
  // Whole days in the time zone of the Mac: the day of the meeting is included at both ends.
  assert.match(await call('list_meetings', { since: '2026-10-26', until: '2026-10-26' }), /Job promotion/)
  assert.equal(await call('list_meetings', { until: '2026-10-25' }), 'No meetings.')
  assert.equal(await call('list_meetings', { folder: 'no folder' }), 'No meetings.')
  // The Portuguese form of "no folder" works too.
  assert.equal(await call('list_meetings', { folder: 'Sem pasta' }), 'No meetings.')
  await assert.rejects(call('list_meetings', { since: '2026-13-01' }), /YYYY-MM-DD/)
  assert.match(await call('search_meetings', { query: 'tables' }), /Job promotion/)
  assert.equal(await call('search_meetings', { query: 'tables', folder: 'no folder' }), 'Nothing found for "tables".')

  const full = await call('get_meeting', { id: meeting })
  assert.match(full, /# Job promotion/)
  assert.match(full, /\[#1\] Send Flávia the three final tables/)
  assert.match(full, /\[00:01\] You: I will send the three final tables\./)
  assert.match(full, /\[00:04\] Participants: Great, I will review the job tomorrow\./)
  assert.match(full, /## Transcript/)
  assert.doesNotMatch(await call('get_meeting', { id: meeting, transcript: false }), /## Transcript/)

  const mine = await call('list_tasks', { kind: 'mine' })
  assert.match(mine, /^Today: \w+day, \d{4}-\d{2}-\d{2}\. 1 task in Mine\./)
  assert.match(mine, /## \[1\] Acme\n\n### No due date\n- \[#1\] Send Flávia/)
  assert.match(
    await call('list_tasks', { kind: 'follow' }),
    /\[#2\] Review the job code · owner Flávia · due 2026-10-27 \(said "tomorrow"\)/
  )
})

test('MCP: mark, create, change the due date and move to another folder', async () => {
  assert.match(await call('update_task', { id: 1, status: 'done' }), /\[#1\] .* · mine · done/)
  assert.match(await call('list_tasks', { kind: 'mine' }), / 0 tasks/)
  assert.match(await call('update_task', { id: 2, dueDate: '2026-11-03' }), /due 2026-11-03/)
  await assert.rejects(call('update_task', { id: 2, dueDate: '2026-02-30' }), /YYYY-MM-DD/)

  assert.match(
    await call('create_task', { text: 'Ask for access to the wiki', kind: 'follow', owner: 'Diego', folder: 'Personal' }),
    /\[#3\] Ask for access to the wiki · waiting on · owner Diego · created by hand/
  )
  assert.match(await call('list_tasks', { folder: 'Personal' }), /## \[2\] Personal[\s\S]*Ask for access to the wiki/)
  await assert.rejects(call('create_task', { text: 'X', kind: 'mine', folder: 'Missing' }), /Folder "Missing" does not exist/)

  assert.match(await call('move_meeting', { meetingId: meeting, folder: 'no folder' }), /is no longer in a folder/)
  assert.match(await call('list_tasks', { folder: 'no folder', kind: 'follow' }), /## No folder[\s\S]*Review the job code/)
  assert.match(await call('move_meeting', { meetingId: meeting, folder: 2 }), /is now in the folder Personal/)
})

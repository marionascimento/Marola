import assert from 'node:assert/strict'
import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { toolFeatures } from '../src/main/ai/codex'
import { OpenAiProvider, serverEvents, validServer } from '../src/main/ai/openai'
import { shimTarget } from '../src/main/ai/process'
import { parseJson } from '../src/main/ai/provider'

test('parseJson accepts plain JSON and JSON in a code block, and rejects anything else', () => {
  assert.deepEqual(parseJson(' {"a":1}\n'), { a: 1 })
  assert.deepEqual(parseJson('```json\n{"a":"``` inside"}\n```'), { a: '``` inside' })
  assert.deepEqual(parseJson('```\n[1,2]\n```\n'), [1, 2])
  assert.throws(() => parseJson('Here are the notes'))
  assert.throws(() => parseJson(''))
})

async function events(...chunks: Uint8Array[]): Promise<string[]> {
  const list: string[] = []
  const body = (async function* () {
    yield* chunks
  })()
  for await (const data of serverEvents(body)) list.push(data)
  return list
}

test('serverEvents gives whole lines wherever the chunks are cut, even inside a character', async () => {
  const bytes = new TextEncoder().encode(': comment\ndata: {"text":"café ☕"}\r\n\r\nevent: x\ndata:[DONE]')
  const expected = ['{"text":"café ☕"}', '[DONE]']
  assert.deepEqual(await events(bytes), expected)
  for (let cut = 1; cut < bytes.length; cut++) {
    assert.deepEqual(await events(bytes.slice(0, cut), bytes.slice(cut)), expected, `cut at ${cut}`)
  }
  assert.deepEqual(await events(...Array.from(bytes, (byte) => Uint8Array.of(byte))), expected)
  assert.deepEqual(await events(), [])
})

test('toolFeatures: only the tools this version of Codex lists as on', () => {
  const list = [
    'shell_tool                 stable             true',
    'view_image  stable  false',
    'browser_use                under development  true',
    'fast_mode                  stable             true',
    '',
    'hooks'
  ].join('\n')
  assert.deepEqual(toolFeatures(list), ['shell_tool', 'browser_use'])
  assert.deepEqual(toolFeatures(''), [])
})

interface Received {
  url: string | undefined
  headers: IncomingHttpHeaders
  body: { model: string; stream: boolean; messages: { role: string; content: string }[]; response_format?: unknown }
}

// An OpenAI-compatible server on this machine, for the length of `run`.
async function withServer(
  respond: (response: ServerResponse) => void,
  run: (baseUrl: string, received: Received[]) => Promise<void>
): Promise<void> {
  const received: Received[] = []
  const server = createServer((request, response) => {
    let body = ''
    request.setEncoding('utf8').on('data', (data: string) => (body += data))
    request.on('end', () => {
      received.push({ url: request.url, headers: request.headers, body: JSON.parse(body) })
      respond(response)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/`, received)
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
}

const chunk = (content: string | null, finish: string | null = null): string =>
  `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })}\n\n`
const stream = (...chunks: string[]) => (response: ServerResponse): void => {
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const item of chunks) response.write(item)
  response.end()
}
const REQUEST = { system: 'Be brief.', prompt: 'Hi?' }

test('OpenAI: the text arrives piece by piece, with the key and the model of the person', async () => {
  await withServer(stream(chunk('Good '), chunk('morning. '), chunk(null, 'stop'), 'data: [DONE]\n\n'), async (url, received) => {
    const texts: string[] = []
    const { answer } = new OpenAiProvider('some-model', 'test-key', url).ask(REQUEST, (text) => texts.push(text))
    assert.equal(await answer, 'Good morning.')
    assert.deepEqual(texts, ['Good ', 'Good morning. '])
    const [{ url: path, headers, body }] = received
    assert.equal(path, '/v1/chat/completions')
    assert.equal(headers.authorization, 'Bearer test-key')
    assert.equal(body.model, 'some-model')
    assert.equal(body.stream, true)
    assert.deepEqual(body.messages, [
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'Hi?' }
    ])
    assert.equal(body.response_format, undefined)
    // A local server needs no key.
    await new OpenAiProvider('some-model', null, url).ask(REQUEST, () => {}).answer
    assert.equal(received[1].headers.authorization, undefined)
  })
})

test('OpenAI: JSON in the shape of the schema, asked for in the format and in the prompt', async () => {
  const schema = { type: 'object', properties: { title: { type: 'string' } } }
  await withServer(stream(chunk('```json\n{"title":'), chunk('"Daily"}\n```', 'stop'), 'data: [DONE]\n\n'), async (url, received) => {
    assert.deepEqual(await new OpenAiProvider('some-model', null, url).json({ ...REQUEST, schema }), { title: 'Daily' })
    assert.deepEqual(received[0].body.response_format, {
      type: 'json_schema',
      json_schema: { name: 'answer', strict: true, schema }
    })
    const system = received[0].body.messages[0].content
    assert.ok(system.startsWith('Be brief.') && system.endsWith(JSON.stringify(schema)))
  })
})

test('OpenAI: a refused key, another error, an answer cut short and an empty one say what happened', async () => {
  const ask = (url: string): Promise<string> => new OpenAiProvider('some-model', 'bad-key', url).ask(REQUEST, () => {}).answer
  const failWith = (status: number, body: string) => (response: ServerResponse): void => {
    response.writeHead(status).end(body)
  }
  const cases: [(response: ServerResponse) => void, string][] = [
    [failWith(401, '{"error":{"message":"bad-key is wrong"}}'), 'the API key was not accepted.'],
    [failWith(404, '{"error":{"message":"No such model"}}'), 'No such model'],
    [failWith(500, 'oops'), 'HTTP 500'],
    [stream(chunk('Half an ans'), chunk(null, 'length'), 'data: [DONE]\n\n'), 'the answer was too long.'],
    [stream(chunk(null, 'stop'), 'data: [DONE]\n\n'), 'the answer came back empty.']
  ]
  for (const [respond, reason] of cases) {
    await withServer(respond, (url) => assert.rejects(ask(url), { message: `OpenAI did not answer: ${reason}` }))
  }
})

test('OpenAI: cancelling stops an answer that is still being written', async () => {
  let closed: Promise<void> | null = null
  const hang = (response: ServerResponse): void => {
    closed = new Promise((resolve) => response.on('close', resolve))
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    response.write(chunk('Once upon'))
  }
  await withServer(hang, async (url) => {
    const run = new OpenAiProvider('some-model', null, url).ask(REQUEST, () => run.cancel())
    await assert.rejects(run.answer, { message: 'Question cancelled.' })
    // The request itself is dropped, not only its answer.
    await closed
  })
})

test('without https, the server address can only be this Mac or the local network', () => {
  for (const url of ['https://api.openai.com/v1', 'http://localhost:11434/v1', 'http://127.0.0.1:1234', 'http://[::1]:80', 'http://192.168.1.20/v1', 'http://10.0.0.5', 'http://172.20.0.1', 'http://studio.local:1234/v1']) {
    assert.equal(validServer(url), true, url)
  }
  for (const url of ['http://api.example.com', 'http://localhost.example.com', 'http://10.example.com', 'http://127.0.0.1.example.com', 'http://172.40.0.1', 'http://localhost@example.com', 'file:///etc/hosts', 'nonsense']) {
    assert.equal(validServer(url), false, url)
  }
})

test('the .cmd npm creates for a CLI: what it runs, a program or a script', () => {
  const shim = 'C:\\Users\\Ana Sá\\AppData\\Roaming\\npm\\codex.cmd'
  const codex = '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n'
  assert.equal(shimTarget(shim, codex), 'C:\\Users\\Ana Sá\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js')
  const claude = '@ECHO off\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n'
  assert.equal(shimTarget(shim, claude), 'C:\\Users\\Ana Sá\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe')
  assert.equal(shimTarget(shim, '@node "%~dp0\\cli.mjs" %*'), 'C:\\Users\\Ana Sá\\AppData\\Roaming\\npm\\cli.mjs')
  assert.equal(shimTarget(shim, 'echo hello'), null)
})

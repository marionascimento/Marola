import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { downloadFile, ModelDownload } from '../src/main/transcription/model-download'
import { PARAKEET_MODEL, VAD_MODEL, type ModelFile } from '../src/main/transcription/model-files'
import type { ModelState } from '../src/shared/types'

const CONTENT = randomBytes(300_000)

// A server with one file; `ranges` false, it ignores the range asked for.
async function withFile(
  run: (context: { dir: string; model: ModelFile; asked: (string | undefined)[]; server: { ranges: boolean; status: number } }) => Promise<void>
): Promise<void> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'marola-models-'))
  const asked: (string | undefined)[] = []
  const behavior = { ranges: true, status: 200 }
  const server = createServer((request, response) => {
    asked.push(request.headers.range)
    const from = behavior.ranges ? Number(/^bytes=(\d+)-$/.exec(request.headers.range ?? '')?.[1] ?? 0) : 0
    response.writeHead(behavior.status === 200 && from > 0 ? 206 : behavior.status).end(CONTENT.subarray(from))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const model = {
      path: 'folder/model.bin',
      url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
      size: CONTENT.length,
      sha256: createHash('sha256').update(CONTENT).digest('hex')
    }
    await run({ dir, model, asked, server: behavior })
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  }
}

const never = new AbortController().signal

test('a model file goes on from where it stopped, with or without the help of the server', async () => {
  for (const ranges of [true, false]) {
    await withFile(async ({ dir, model, asked, server }) => {
      server.ranges = ranges
      const file = path.join(dir, 'folder', 'model.bin')
      mkdirSync(path.dirname(file))
      writeFileSync(`${file}.part`, CONTENT.subarray(0, 100_000))
      const seen: number[] = []
      await downloadFile(model, dir, fetch, never, (bytes) => seen.push(bytes))
      assert.deepEqual(asked, ['bytes=100000-'])
      assert.ok(readFileSync(file).equals(CONTENT))
      assert.equal(existsSync(`${file}.part`), false)
      assert.equal(seen[0], 100_000)
      assert.equal(seen.at(-1), CONTENT.length)
    })
  }
})

test('a damaged file is refused and the next attempt starts over; an error of the server keeps what arrived', async () => {
  await withFile(async ({ dir, model, asked, server }) => {
    const file = path.join(dir, 'folder', 'model.bin')
    mkdirSync(path.dirname(file))
    writeFileSync(`${file}.part`, Buffer.alloc(1_000))
    await assert.rejects(downloadFile(model, dir, fetch, never, () => {}), { message: 'the file arrived damaged' })
    assert.equal(existsSync(file) || existsSync(`${file}.part`), false)
    writeFileSync(`${file}.part`, CONTENT.subarray(0, 1_000))
    server.status = 503
    await assert.rejects(downloadFile(model, dir, fetch, never, () => {}), { message: 'HTTP 503' })
    server.status = 200
    await downloadFile(model, dir, fetch, never, () => {})
    assert.deepEqual(asked, ['bytes=1000-', 'bytes=1000-', 'bytes=1000-'])
    assert.ok(readFileSync(file).equals(CONTENT))
  })
})

test('the state of the model: missing, downloading, failed, cancelled and ready', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'marola-models-'))
  const warn = console.warn
  console.warn = () => undefined
  try {
    const states: ModelState[] = []
    let respond: (signal: AbortSignal) => Promise<Response> = async () => new Response(null, { status: 404 })
    const models = new ModelDownload({
      modelsDir: dir,
      ultraHelper: () => null,
      fetch: (_url, { signal }) => respond(signal),
      onChange: (state) => states.push(state)
    })
    assert.equal(models.state('sherpa').status, 'missing')
    await models.start('sherpa')
    assert.deepEqual(states.map((state) => state.status), ['downloading', 'missing'])
    assert.equal(states[1].error, 'HTTP 404')
    // The failure is of that engine only.
    assert.equal(models.state('ultra').error, null)
    // Cancelled by the person: no error.
    respond = (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
    const run = models.start('sherpa')
    assert.equal(models.state('sherpa').status, 'downloading')
    models.cancel()
    await run
    assert.deepEqual([models.state('sherpa').status, models.state('sherpa').error], ['missing', null])
    for (const model of [VAD_MODEL, ...PARAKEET_MODEL]) {
      mkdirSync(path.dirname(path.join(dir, model.path)), { recursive: true })
      writeFileSync(path.join(dir, model.path), '')
    }
    assert.equal(models.state('sherpa').status, 'ready')
    assert.equal(models.state('ultra').status, 'missing')
  } finally {
    console.warn = warn
    rmSync(dir, { recursive: true, force: true })
  }
})

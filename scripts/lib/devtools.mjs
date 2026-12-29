// Minimal DevTools Protocol client for the end-to-end tests (scripts/e2e-*.mjs) and the checks with the
// real app (scripts/check-*.mjs): finds the page on Chromium's debugging port, evaluates expressions in
// it, waits for a condition, takes screenshots and sends mouse events.
// Usage: const page = await connect({ port, match: (target) => !target.url.includes('#call-alert') })
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Fields controlled by React need the native setter and the event React listens to.
export const setField = (selector, value) => `(() => {
  const field = document.querySelector('${selector}')
  const prototype = Object.getPrototypeOf(field)
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, ${JSON.stringify(value)})
  field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
})()`

export async function connect({
  port,
  // 'page' for Chromium pages; 'node' for the main process, on the --inspect port.
  type = 'page',
  // Which of the pages on the port (those of `type`). The floating windows (the call alert and the
  // dictation pill) have a `#` in the address.
  match = (target) => !target.url.includes('#'),
  // How many times to look for the page, every 250 ms (the app may still be opening).
  attempts = 80,
  // Interval between the attempts of waitFor.
  pollMs = 250,
  // Time limit of an evaluation; without it, a frozen page leaves the script waiting.
  evaluateTimeoutMs = null,
  // Folder of the screenshots (shot); without it, shot does nothing.
  shotsDir = null,
  what = 'the app window'
}) {
  let target
  for (let i = 0; i < attempts && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      target = list.find((t) => t.type === type && match(t))
    } catch {
      // still opening
    }
    if (!target) await sleep(250)
  }
  if (!target) throw new Error(`${what} did not show up on port ${port}`)
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  let nextId = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    pending.get(message.id)?.(message)
    pending.delete(message.id)
  })
  // The page closed (the window was closed, the app crashed): nobody is left waiting.
  ws.addEventListener('close', () => {
    for (const settle of pending.values()) settle({ result: { exceptionDetails: { exception: { description: 'the page closed' } } } })
    pending.clear()
  })
  const send = (method, params) =>
    new Promise((resolve) => {
      const id = ++nextId
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = (expression) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      const timer =
        evaluateTimeoutMs === null
          ? null
          : setTimeout(() => {
              pending.delete(id)
              reject(new Error(`the page did not answer: ${expression}`))
            }, evaluateTimeoutMs)
      pending.set(id, (message) => {
        if (timer) clearTimeout(timer)
        const result = message.result
        if (result?.exceptionDetails) reject(new Error(result.exceptionDetails.exception?.description ?? 'error in the page'))
        else resolve(result?.result?.value)
      })
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }))
    })
  const waitFor = async (expression, timeoutMs) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      try {
        if (await evaluate(expression)) return
      } catch {
        // the page is still loading
      }
      await sleep(pollMs)
    }
    throw new Error(`timed out waiting for: ${expression}`)
  }
  // Screenshot in <shotsDir>/<name>.png, to look at later.
  const shot = async (name) => {
    if (!shotsDir) return
    const { mkdirSync, writeFileSync } = await import('node:fs')
    const path = await import('node:path')
    const result = await send('Page.captureScreenshot', { format: 'png' })
    mkdirSync(shotsDir, { recursive: true })
    writeFileSync(path.join(shotsDir, `${name}.png`), Buffer.from(result.result.data, 'base64'))
  }
  // Real mouse events (dragging the edge of the sidebar needs pointer capture).
  const mouse = (type, x, y, clickCount = 1) =>
    send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount })
  return { evaluate, waitFor, shot, mouse, send, close: () => ws.close() }
}

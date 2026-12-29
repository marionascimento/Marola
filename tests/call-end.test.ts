import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { CallEnd } from '../src/shared/call-end'

function setup(stops?: () => boolean): { end: CallEnd; events: string[] } {
  const events: string[] = []
  const end = new CallEnd({
    confirmMs: 5_000,
    countdownMs: 15_000,
    stops,
    onCountdown: (stopAt) => events.push(`countdown to ${stopAt}`),
    onCancel: () => events.push('canceled'),
    onStop: () => events.push('stopped'),
    onReturn: (leftAt) => events.push(`returned, left at ${leftAt}`)
  })
  return { end, events }
}

const chrome = [{ bundleId: 'com.google.Chrome' }]

test('the call releases the microphone: confirms, counts down and stops', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  try {
    const { end, events } = setup()
    end.begin(chrome)
    end.update([])
    mock.timers.tick(4_999)
    assert.deepEqual(events, [])
    mock.timers.tick(1)
    assert.deepEqual(events, ['countdown to 20000'])
    mock.timers.tick(15_000)
    assert.deepEqual(events, ['countdown to 20000', 'stopped'])
    // Once stopped, the microphone coming back no longer belongs to this recording.
    end.update(chrome)
    assert.deepEqual(events, ['countdown to 20000', 'stopped'])
  } finally {
    mock.timers.reset()
  }
})

test('the call takes the microphone back: cancels the countdown; "keep recording" disarms it', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  try {
    const { end, events } = setup()
    // The recording started before the call; Chrome opens the microphone later.
    end.begin([])
    end.update(chrome)
    end.update([])
    mock.timers.tick(5_000)
    mock.timers.tick(1_000)
    end.update(chrome)
    // Left at 0 s and came back at 6 s, already in the countdown.
    assert.deepEqual(events, ['countdown to 20000', 'canceled', 'returned, left at 0'])
    events.length = 0
    // Came back while still confirming: no countdown to cancel, but the return is reported.
    end.update([])
    mock.timers.tick(1_000)
    end.update(chrome)
    assert.deepEqual(events, ['returned, left at 6000'])
    events.length = 0
    end.update([])
    mock.timers.tick(5_000)
    end.keep()
    mock.timers.tick(60_000)
    // "Keep recording" disarms it: the microphone coming back later is not a return of the call.
    end.update(chrome)
    assert.deepEqual(events, ['countdown to 27000', 'canceled'])
  } finally {
    mock.timers.reset()
  }
})

test('without a call app in the recording (in-person meeting), it never stops by itself', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  try {
    const { end, events } = setup()
    end.begin([])
    end.update([])
    mock.timers.tick(60_000)
    assert.deepEqual(events, [])
  } finally {
    mock.timers.reset()
  }
})

test('without the automatic stop: no countdown and no stop, but the return of the call is still reported (call switch)', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  try {
    let stops = false
    const { end, events } = setup(() => stops)
    end.begin(chrome)
    end.update([])
    mock.timers.tick(60_000)
    // Another reading without the call does not change the time it left.
    end.update([])
    end.update(chrome)
    assert.deepEqual(events, ['returned, left at 0'])
    events.length = 0
    // Turned on in the middle of the recording: applies the next time the call leaves.
    stops = true
    end.update([])
    mock.timers.tick(5_000)
    assert.deepEqual(events, ['countdown to 80000'])
    // Turned off during the countdown: it goes away without "canceled" (main updates the screen), and the return is reported.
    stops = false
    end.stopCounting()
    mock.timers.tick(60_000)
    end.update(chrome)
    assert.deepEqual(events, ['countdown to 80000', 'returned, left at 60000'])
  } finally {
    mock.timers.reset()
  }
})

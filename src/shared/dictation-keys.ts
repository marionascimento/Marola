// Gestures of the dictation shortcut: hold the key to speak and release it to finish; two taps, or
// the key with Space, for hands-free mode, which ends the next time the key is pressed; Esc
// cancels. The microphone opens on press ("prepare"), so the start of the speech is not lost, and
// the dictation only counts ("start") after a 300 ms hold or on the second tap. A single short tap
// cancels silently.

// Keys that can be the shortcut: fn (the 🌐 of newer keyboards) and the right-hand modifiers.
export const DICTATION_KEYS = ['fn', 'rightOption', 'rightCommand', 'rightControl'] as const
export type DictationKey = (typeof DICTATION_KEYS)[number]

export interface KeyEvent {
  // The shortcut key, Space or Esc, or any other key pressed along with the shortcut (the
  // executable does not send the rest of the keyboard).
  kind: 'shortcut' | 'space' | 'escape' | 'other'
  down: boolean
  at: number
}

// prepare: open the microphone; start: the dictation counts (show the pill); lock: moved to
// hands-free mode; finish: transcribe and paste; cancel: throw away.
export type GestureAction = 'prepare' | 'start' | 'lock' | 'finish' | 'cancel'

export const HOLD_MS = 300
export const DOUBLE_TAP_MS = 400
export const MAX_DICTATION_MS = 10 * 60_000

type State =
  | { name: 'idle' }
  // Key pressed, not yet 300 ms.
  | { name: 'pending'; since: number }
  // Released before 300 ms: waiting for the second tap.
  | { name: 'tapped'; since: number; upAt: number }
  | { name: 'held'; since: number }
  | { name: 'handsFree'; since: number }

export class DictationGestures {
  private state: State = { name: 'idle' }

  get active(): boolean {
    return this.state.name !== 'idle'
  }

  // When to call `tick` again (null: nothing to wait for).
  deadline(): number | null {
    switch (this.state.name) {
      case 'pending':
        return this.state.since + HOLD_MS
      case 'tapped':
        return this.state.upAt + DOUBLE_TAP_MS
      case 'held':
      case 'handsFree':
        return this.state.since + MAX_DICTATION_MS
      default:
        return null
    }
  }

  tick(now: number): GestureAction[] {
    const state = this.state
    if (state.name === 'pending' && now >= state.since + HOLD_MS) {
      this.state = { name: 'held', since: state.since }
      return ['start']
    }
    if (state.name === 'tapped' && now >= state.upAt + DOUBLE_TAP_MS) return this.reset('cancel')
    if ((state.name === 'held' || state.name === 'handsFree') && now >= state.since + MAX_DICTATION_MS) {
      return this.reset('finish')
    }
    return []
  }

  handle(event: KeyEvent): GestureAction[] {
    // A deadline that passed without a `tick` (late timer) applies before the key.
    const late = this.tick(event.at)
    return [...late, ...this.press(event)]
  }

  // Back to idle without an action (the dictation ended for another reason, such as a microphone
  // error).
  clear(): void {
    this.state = { name: 'idle' }
  }

  private press({ kind, down, at }: KeyEvent): GestureAction[] {
    const state = this.state
    if (kind === 'escape') return down && state.name !== 'idle' ? this.reset('cancel') : []
    switch (state.name) {
      case 'idle':
        if (kind === 'shortcut' && down) {
          this.state = { name: 'pending', since: at }
          return ['prepare']
        }
        return []
      case 'pending':
        if (kind === 'shortcut' && !down) {
          this.state = { name: 'tapped', since: state.since, upAt: at }
          return []
        }
        if (kind === 'space' && down) return this.lock(state.since, ['start', 'lock'])
        // fn + another key (fn+arrow, for example) is a shortcut for something else.
        if (kind === 'other' && down) return this.reset('cancel')
        return []
      case 'tapped':
        if (kind === 'shortcut' && down) return this.lock(state.since, ['start', 'lock'])
        if (down) return this.reset('cancel')
        return []
      case 'held':
        if (kind === 'shortcut' && !down) return this.reset('finish')
        if (kind === 'space' && down) return this.lock(state.since, ['lock'])
        // Another key while the shortcut is held is ignored.
        return []
      case 'handsFree':
        if (kind === 'shortcut' && down) return this.reset('finish')
        return []
    }
  }

  private lock(since: number, actions: GestureAction[]): GestureAction[] {
    this.state = { name: 'handsFree', since }
    return actions
  }

  private reset(action: GestureAction): GestureAction[] {
    this.state = { name: 'idle' }
    return [action]
  }
}

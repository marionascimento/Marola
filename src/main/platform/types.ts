import type { BrowserWindowConstructorOptions } from 'electron'

// Native programs that ship with the app. A platform may not have all of them: the feature of a missing one
// stays off.
export type HelperName =
  | 'marola-calendar'
  | 'marola-call-watch'
  | 'marola-diarizer'
  | 'marola-dictation'
  | 'marola-meet-speakers'
  | 'marola-transcriber'

export interface SystemAudioCallbacks {
  // Mono float32 PCM at 16 kHz, in blocks of 0.1 s.
  onBlock(samples: Float32Array): void
  // From here until the next block some audio may be missing: the output changed or the capture was opened
  // again.
  onGap(): void
  // Error for the screen: no permission (the capture stops) or a capture that never opened.
  onError(message: string): void
}

export interface SystemAudio {
  stop(): void
}

// "Open at login" (Settings).
export interface LoginItem {
  enabled(): boolean
  set(enabled: boolean): void
  // On startup: fixes an enabled item that points to where the app used to be.
  refresh(): void
}

// Everything the main process asks of the operating system beyond what Electron offers on all of them.
export interface Platform {
  id: 'mac' | 'windows'
  // Path of a native program, or null when it is not there (not compiled, or this platform has none).
  helper(name: HelperName): string | null
  // Captures what the computer plays: the voices of the other participants. Throws if it cannot start.
  startSystemAudio(callbacks: SystemAudioCallbacks): SystemAudio
  // Asks for the microphone permission when it was not given yet; throws, with a message for the screen, if
  // it was denied.
  ensureMicrophoneAccess(): Promise<void>
  // Whether the app may read and control other apps (call tiles and dictation). With `ask`, shows the
  // system's request.
  accessibility(ask: boolean): boolean
  // Full name of the user's account.
  userFullName(): Promise<string>
  // `command` opens this app: the executable plus whatever else it needs.
  loginItem(command: readonly string[]): LoginItem
  // Title bar of the main window.
  windowChrome: BrowserWindowConstructorOptions
}

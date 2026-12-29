import { mac } from './mac'
import type { Platform } from './types'

export type { HelperName, LoginItem, Platform, SystemAudio, SystemAudioCallbacks } from './types'

// Opened by the login item: the app starts only in the menu bar icon, without the window.
export { HIDDEN_FLAG } from './hidden-flag'

// The code for the operating system the app runs on. Only macOS for now.
export const platform: Platform = mac

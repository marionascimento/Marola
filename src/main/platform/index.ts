import { mac } from './mac'
import type { Platform } from './types'
import { windows } from './windows'

export type { HelperName, LoginItem, Platform, SystemAudio, SystemAudioCallbacks } from './types'

// Opened by the login item: the app starts only in the menu bar icon, without the window.
export { HIDDEN_FLAG } from './hidden-flag'

// The code for the operating system the app runs on.
export const platform: Platform = process.platform === 'win32' ? windows : mac

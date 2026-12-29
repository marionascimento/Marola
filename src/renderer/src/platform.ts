// The features that need the helpers of the Mac (calendar, call alerts, dictation, Parakeet Ultra) are hidden
// elsewhere.
export const isMac = navigator.userAgent.includes('Macintosh')
export const SEARCH_SHORTCUT = isMac ? '⌘K' : 'Ctrl+K'

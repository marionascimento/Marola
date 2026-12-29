import { useState } from 'react'

// Preferences of this window only (sidebar hidden, meeting panel collapsed); without access to the storage,
// the default applies.
export function readPreference(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writePreference(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Without storage, the preference lasts until the window closes.
  }
}

// Open or closed, remembered between meetings and when the app reopens. Also returns how to open or close
// explicitly (the sidebar opens when going to the search).
export function useOpenPreference(key: string, initial = true): [boolean, () => void, (open: boolean) => void] {
  const [open, setOpen] = useState(() => storedOpen(readPreference(key)) ?? initial)
  // From the current state, not the one of the render: consecutive calls (dragging over the title fires
  // several) toggle only once.
  function toggle(): void {
    setOpen((current) => {
      writePreference(key, current ? 'closed' : 'open')
      return !current
    })
  }
  function set(next: boolean): void {
    writePreference(key, next ? 'open' : 'closed')
    setOpen(next)
  }
  return [open, toggle, set]
}

// Earlier versions stored the sidebar as 'expanded' and 'collapsed': they count as open and closed. Any
// other value gives the default.
function storedOpen(value: string | null): boolean | null {
  if (value === 'open' || value === 'expanded') return true
  if (value === 'closed' || value === 'collapsed') return false
  return null
}

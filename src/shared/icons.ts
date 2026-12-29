// Icons the person picks for folders and note templates. These are fixed keys; the interface maps
// them to drawings (src/renderer/src/components/FolderIcon.tsx).
export const ICON_NAMES = [
  'folder',
  'file-text',
  'hash',
  'briefcase',
  'users',
  'user-round',
  'calendar-check',
  'kanban',
  'handshake',
  'mic',
  'star',
  'building',
  'code',
  'lightbulb'
] as const

export type IconName = (typeof ICON_NAMES)[number]

export function iconName(value: unknown, fallback: IconName = 'folder'): IconName {
  return ICON_NAMES.includes(value as IconName) ? (value as IconName) : fallback
}

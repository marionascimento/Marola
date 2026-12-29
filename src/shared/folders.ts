import { t } from './i18n'
import { iconName, type IconName } from './icons'

// Folders to organize meetings (one folder per meeting). Icon and color are fixed keys; the interface
// maps them to the drawing (src/renderer/src/components/FolderIcon.tsx).
export const FOLDER_COLORS = ['graphite', 'coral', 'blue', 'green', 'purple', 'amber'] as const

export type FolderIconName = IconName
export type FolderColor = (typeof FOLDER_COLORS)[number]

export interface Folder {
  id: number
  name: string
  // What the folder is for; sent along with questions about it.
  description: string
  icon: FolderIconName
  color: FolderColor
  // How many meetings are in it.
  meetings: number
}

export type FolderInput = Pick<Folder, 'name' | 'description' | 'icon' | 'color'>

// Ready-made starting points when creating a folder.
export function folderPresets(): FolderInput[] {
  return [
    { name: t('Dailies'), description: t('Daily team meetings.'), icon: 'calendar-check', color: 'green' },
    { name: t('Projects'), description: t('Project follow-ups: progress, risks and deadlines.'), icon: 'kanban', color: 'purple' },
    { name: t('Clients'), description: t('Meetings with clients, vendors and partners.'), icon: 'handshake', color: 'blue' },
    { name: t('1:1'), description: t('One-on-one conversations with the team.'), icon: 'user-round', color: 'coral' },
    { name: t('Interviews'), description: t('Interviews with candidates.'), icon: 'users', color: 'amber' }
  ]
}

export function folderIcon(value: unknown): FolderIconName {
  return iconName(value, 'folder')
}

export function folderColor(value: unknown): FolderColor {
  return FOLDER_COLORS.includes(value as FolderColor) ? (value as FolderColor) : 'graphite'
}

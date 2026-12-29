import { ai } from './ai'
import { app } from './app'
import { context } from './context'
import { main } from './main'
import { shared } from './shared'
import { views } from './views'

// Brazilian Portuguese. The key is the English text in the code (see src/shared/i18n.ts). The files
// only split the catalog by area: src/shared, src/main, and the two halves of the renderer.
export const ptBR: Record<string, string> = { ...ai, ...shared, ...context, ...main, ...app, ...views }

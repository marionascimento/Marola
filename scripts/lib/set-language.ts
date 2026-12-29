// Creates the database of a test in <folder>/marola.db, with the language of the interface already set,
// through the app's own store: the schema is always the current one.
// Usage: tsx scripts/lib/set-language.ts <folder> en|pt-BR
import path from 'node:path'
import { MeetingStore } from '../../src/main/storage/meeting-store'
import { isLanguageSetting } from '../../src/shared/i18n'

const [folder, language] = process.argv.slice(2)
if (!folder || !isLanguageSetting(language)) throw new Error('Usage: set-language.ts <folder> en|pt-BR')
const store = new MeetingStore(path.join(folder, 'marola.db'))
store.setLanguage(language)
store.close()

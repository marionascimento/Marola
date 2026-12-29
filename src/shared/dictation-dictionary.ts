// Dictation dictionary: names and terms the person uses, spelled right. Parakeet Ultra does not
// take a vocabulary, so the correction runs on the transcribed text. One line per term:
//   Coolify               right spelling: fixes case and accents, and what sounds similar (up to
//                         18% distance: "cool if i" becomes "Coolify")
//   tia go → Tiago        exact replacement of what was heard with what is written (also -> and =>)

export interface DictionaryEntry {
  // Normalized words of what is heard (exact replacement); empty for a term (fuzzy match).
  spoken: string[]
  written: string
}

// Levenshtein distance divided by the length of the longer one: up to this, it is the same term.
const FUZZY_THRESHOLD = 0.18
// Short terms ("IA", also a form of the Portuguese verb "ir") get neither the fuzzy nor the case
// correction.
const MIN_TERM_LENGTH = 4
// How many extra heard words can form a term ("data bricks" → "Databricks").
const MAX_WINDOW_EXTRA = 2

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
}

function words(text: string): string[] {
  return normalize(text).match(/[\p{L}\p{N}]+/gu) ?? []
}

export function parseDictionary(text: string | null | undefined): DictionaryEntry[] {
  const entries: DictionaryEntry[] = []
  for (const line of (text ?? '').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const pair = trimmed.split(/\s*(?:→|->|=>)\s*/)
    if (pair.length >= 2 && pair[0] && pair[1]) {
      const spoken = words(pair[0])
      if (spoken.length > 0) entries.push({ spoken, written: pair.slice(1).join(' ').trim() })
    } else {
      entries.push({ spoken: [], written: trimmed })
    }
  }
  return entries
}

function levenshtein(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]
}

interface Token {
  start: number
  end: number
  word: string
}

// Whatever matches becomes the written term. Only joins words separated by a space or hyphen (never
// across punctuation), and the longest stretch wins.
export function applyDictionary(text: string, entries: readonly DictionaryEntry[]): string {
  if (entries.length === 0) return text
  const tokens: Token[] = [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    word: normalize(match[0])
  }))
  const pairs = entries.filter((entry) => entry.spoken.length > 0)
  const terms = entries
    .filter((entry) => entry.spoken.length === 0)
    .map((entry) => ({ written: entry.written, key: words(entry.written).join(''), size: words(entry.written).length }))
    .filter((term) => term.key.length >= MIN_TERM_LENGTH)

  const joined = (from: number, count: number): boolean => {
    for (let index = from; index < from + count - 1; index++) {
      if (!/^[\s-]*$/.test(text.slice(tokens[index].end, tokens[index + 1].start))) return false
    }
    return true
  }

  let result = ''
  let cursor = 0
  let index = 0
  while (index < tokens.length) {
    let best: { count: number; written: string; distance: number } | null = null
    for (const pair of pairs) {
      const count = pair.spoken.length
      if (index + count > tokens.length || !joined(index, count)) continue
      if (pair.spoken.every((word, offset) => tokens[index + offset].word === word)) {
        if (!best || count > best.count) best = { count, written: pair.written, distance: 0 }
      }
    }
    if (!best) {
      for (const term of terms) {
        for (let count = Math.min(term.size + MAX_WINDOW_EXTRA, tokens.length - index); count >= 1; count--) {
          if (!joined(index, count)) continue
          const heard = tokens
            .slice(index, index + count)
            .map((token) => token.word)
            .join('')
          // Must start with the same letter: otherwise "o data bricks" would swallow the "o".
          if (heard[0] !== term.key[0]) continue
          const distance = levenshtein(heard, term.key) / Math.max(heard.length, term.key.length)
          if (distance > FUZZY_THRESHOLD) continue
          if (!best || distance < best.distance || (distance === best.distance && count > best.count)) {
            best = { count, written: term.written, distance }
          }
        }
      }
    }
    if (!best) {
      index++
      continue
    }
    const first = tokens[index]
    const last = tokens[index + best.count - 1]
    result += text.slice(cursor, first.start) + best.written
    cursor = last.end
    index += best.count
  }
  return result + text.slice(cursor)
}

// MARK: the person's corrections

export interface Correction {
  heard: string
  written: string
}

// The dictionary stops learning by itself at this many lines.
const LEARN_LIMIT = 300
// Up to this much difference it is a spelling correction; beyond it, the person rewrote the text.
const CORRECTION_THRESHOLD = 0.5
const MAX_CORRECTIONS = 4

interface Word {
  text: string
  index: number
}

function wordList(text: string): Word[] {
  return [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)].map((match, index) => ({ text: match[0], index }))
}

// Word replacements between the pasted text and the text after the person edited it, by aligning
// the equal words (longest common subsequence). Added or deleted words do not count.
function replacements(before: Word[], after: Word[]): { old: Word[]; new: Word[] }[] {
  const rows = before.length + 1
  const columns = after.length + 1
  const lcs = Array.from({ length: rows }, () => new Array<number>(columns).fill(0))
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      lcs[i][j] = before[i].text === after[j].text ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }
  const runs: { old: Word[]; new: Word[] }[] = []
  let current = { old: [] as Word[], new: [] as Word[] }
  const close = (): void => {
    if (current.old.length > 0 && current.new.length > 0) runs.push(current)
    current = { old: [], new: [] }
  }
  let i = 0
  let j = 0
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i].text === after[j].text) {
      close()
      i++
      j++
    } else if (j < after.length && (i === before.length || lcs[i][j + 1] >= lcs[i + 1][j])) {
      current.new.push(after[j++])
    } else {
      current.old.push(before[i++])
    }
  }
  close()
  return runs
}

// What the person corrected in the pasted text and is worth keeping: short replacements (up to 3
// words by 2) that resemble what was heard ("Figna" → "Figma", "cool if i" → "Coolify"). A change
// of case alone only counts in the middle of the text (at the start it is the sentence, not a
// name). More than 4 replacements: a rewrite.
export function learnedCorrections(pasted: string, edited: string): Correction[] {
  const runs = replacements(wordList(pasted), wordList(edited))
  if (runs.length > MAX_CORRECTIONS) return []
  const corrections: Correction[] = []
  for (const run of runs) {
    if (run.old.length > 3 || run.new.length > 2) continue
    const heard = run.old.map((word) => word.text).join(' ')
    const written = run.new.map((word) => word.text).join(' ')
    const oldKey = normalize(heard).replace(/\s+/g, '')
    const newKey = normalize(written).replace(/\s+/g, '')
    if (newKey.replace(/\p{N}/gu, '').length < 3) continue
    if (oldKey === newKey) {
      if (run.old[0].index === 0 || !/\p{Lu}/u.test(written)) continue
    } else if (levenshtein(oldKey, newKey) / Math.max(oldKey.length, newKey.length) > CORRECTION_THRESHOLD) {
      continue
    }
    corrections.push({ heard, written })
  }
  return corrections
}

// Adds the corrections to the dictionary: as a term, when the right spelling already catches what
// was heard (fuzzy match), or as a "heard → right" replacement. Returns the new text and what was
// added.
export function addCorrections(dictionary: string, corrections: readonly Correction[]): { text: string; added: string[] } {
  const lines = dictionary.split('\n').filter((line) => line.trim())
  if (lines.length >= LEARN_LIMIT) return { text: dictionary, added: [] }
  const entries = parseDictionary(dictionary)
  const added: string[] = []
  const newLines: string[] = []
  for (const { heard, written } of corrections) {
    const writtenKey = words(written).join('')
    const heardWords = words(heard)
    if (entries.some((entry) => words(entry.written).join('') === writtenKey && entry.written === written)) {
      // The term is already there; the replacement is only added if the fuzzy match misses what was
      // heard.
      if (applyDictionary(heard, entries) === written) continue
    }
    const heardKey = heardWords.join('')
    const close =
      writtenKey.length >= MIN_TERM_LENGTH &&
      heardKey[0] === writtenKey[0] &&
      levenshtein(heardKey, writtenKey) / Math.max(heardKey.length, writtenKey.length) <= FUZZY_THRESHOLD
    const line = close ? written : `${heardWords.join(' ')} → ${written}`
    if (lines.includes(line) || newLines.includes(line)) continue
    newLines.push(line)
    entries.push(...parseDictionary(line))
    added.push(written)
  }
  if (newLines.length === 0) return { text: dictionary, added }
  const base = dictionary.replace(/\s+$/, '')
  return { text: base ? `${base}\n${newLines.join('\n')}` : newLines.join('\n'), added }
}

// Parakeet V3 detects the language by itself and sometimes slips into English in the middle of a
// Portuguese segment. These English function words do not exist in Portuguese, so a single one is
// enough to suspect the segment. Short words that exist in both languages ("a", "as", "do", "no")
// are left out.
const ENGLISH_ONLY = new Set([
  'the',
  'and',
  'is',
  'that',
  'this',
  'with',
  'are',
  'was',
  'were',
  'you',
  'would',
  'have',
  'has',
  'which',
  'what',
  'there',
  'from',
  'will'
])

// Portuguese function words that do not exist in English, also as written without accents.
const PORTUGUESE_ONLY = new Set([
  'não',
  'nao',
  'que',
  'uma',
  'você',
  'voce',
  'vocês',
  'para',
  'isso',
  'então',
  'entao',
  'também',
  'tambem',
  'com',
  'mas',
  'está',
  'são',
  'foi',
  'muito',
  'porque',
  'quando',
  'gente',
  'pela',
  'pelo'
])

// Segments remembered, and how many Portuguese ones make the meeting evidently Portuguese: at least
// MIN_PORTUGUESE, and DOMINANCE times the English ones.
const RECENT_SEGMENTS = 12
const MIN_PORTUGUESE = 3
const DOMINANCE = 3

export function looksEnglish(text: string): boolean {
  return countWords(text, ENGLISH_ONLY) > 0
}

// Tells a slip into English in a Portuguese meeting from English that was really spoken. Keeps the
// language of the recent segments, so a meeting held in English, or one that switches to it, keeps
// its text.
export class EnglishSlipDetector {
  private readonly recent: ('en' | 'pt')[] = []

  // Whether this segment is a slip, judged by the ones before it; then it joins the count.
  check(text: string): boolean {
    const slip = looksEnglish(text) && this.portugueseDominates()
    const english = countWords(text, ENGLISH_ONLY)
    const portuguese = countWords(text, PORTUGUESE_ONLY)
    // A tie, or no function word at all, says nothing about the language.
    if (english !== portuguese) this.recent.push(portuguese > english ? 'pt' : 'en')
    if (this.recent.length > RECENT_SEGMENTS) this.recent.shift()
    return slip
  }

  private portugueseDominates(): boolean {
    const portuguese = this.recent.filter((language) => language === 'pt').length
    const english = this.recent.length - portuguese
    return portuguese >= MIN_PORTUGUESE && portuguese >= DOMINANCE * english
  }
}

function countWords(text: string, words: ReadonlySet<string>): number {
  return text
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((word) => words.has(word)).length
}

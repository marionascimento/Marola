// Names and terms in the on-screen text, so that dictation spells them correctly: names of people,
// companies and places (NLTagger), capitalized words in the middle of a sentence that the macOS spell
// checker does not know in Portuguese or English ("Globex", "Initech"), and identifiers with inner
// capitals ("GitHub", "PowerBI"). Common words are left out: they would cause wrong corrections
// ("projects" becoming "Project").
import AppKit
import NaturalLanguage

let maxScreenTerms = 40
let minTermLength = 4

// Words that are common in Portuguese or English. The spell checker is only used on the main thread.
func knownWords(_ words: Set<String>) -> Set<String> {
  let check = {
    let checker = NSSpellChecker.shared
    return words.filter { word in
      ["pt_BR", "en"].contains { language in
        checker.checkSpelling(of: word, startingAt: 0, language: language, wrap: false, inSpellDocumentWithTag: 0, wordCount: nil)
          .location == NSNotFound
      }
    }
  }
  return Thread.isMainThread ? check() : DispatchQueue.main.sync(execute: check)
}

func matches(_ pattern: String, in text: String) -> [String] {
  guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
  let range = NSRange(text.startIndex..., in: text)
  return regex.matches(in: text, range: range).compactMap { match in
    let group = match.numberOfRanges > 1 ? match.range(at: 1) : match.range
    return Range(group, in: text).map { String(text[$0]) }
  }
}

func screenTerms(_ text: String) -> [String] {
  guard !text.isEmpty else { return [] }
  var counts: [String: Int] = [:]
  var order: [String] = []
  var names = Set<String>()
  func add(_ term: String, name: Bool) {
    let cleaned = term.trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
    let words = cleaned.split(separator: " ")
    guard cleaned.count >= minTermLength, cleaned.count <= 40, (1...3).contains(words.count) else { return }
    if counts[cleaned] == nil { order.append(cleaned) }
    counts[cleaned, default: 0] += 1
    if name { names.insert(cleaned) }
  }

  let tagger = NLTagger(tagSchemes: [.nameType])
  tagger.string = text
  tagger.enumerateTags(
    in: text.startIndex..<text.endIndex, unit: .word, scheme: .nameType,
    options: [.omitWhitespace, .omitPunctuation, .joinNames]
  ) { tag, range in
    if let tag, [.personalName, .organizationName, .placeName].contains(tag) { add(String(text[range]), name: true) }
    return true
  }
  // Capital after a lowercase letter, digit or comma: not the start of a sentence.
  for term in matches(#"(?<=[\p{Ll}\p{N},;:] )(\p{Lu}[\p{L}\p{N}]+(?: \p{Lu}[\p{L}\p{N}]+){0,2})"#, in: text) {
    add(term, name: false)
  }
  // Capitals inside the word (GitHub, PowerBI, iFood).
  for term in matches(#"\b(\p{L}*\p{Ll}\p{Lu}[\p{L}\p{N}]*)\b"#, in: text) { add(term, name: false) }

  // Strips common words from the ends of names ("Hi Isabella" becomes "Isabella") and drops candidates
  // made only of common words.
  let lowered = Set(order.flatMap { $0.split(separator: " ").map { $0.lowercased() } })
  let common = knownWords(lowered)
  var result: [(term: String, count: Int)] = []
  var seen = Set<String>()
  for term in order {
    var words = term.split(separator: " ").map(String.init)
    while let first = words.first, common.contains(first.lowercased()) { words.removeFirst() }
    while let last = words.last, common.contains(last.lowercased()) { words.removeLast() }
    let trimmed = words.joined(separator: " ")
    guard trimmed.count >= minTermLength else { continue }
    let isName = names.contains(term)
    let hasHump = trimmed.range(of: #"\p{Ll}\p{Lu}"#, options: .regularExpression) != nil
    // Other than names and identifiers, a term needs a word the spell checker does not know.
    if !isName, !hasHump, words.allSatisfy({ common.contains($0.lowercased()) }) { continue }
    guard seen.insert(trimmed).inserted else { continue }
    result.append((trimmed, counts[term] ?? 1))
  }
  return result.sorted { $0.count > $1.count }.prefix(maxScreenTerms).map(\.term)
}

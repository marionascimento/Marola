// Reads the participant tiles of a Google Meet or Teams call open in Chrome (or another Chromium
// browser) through macOS Accessibility: each participant's name and who is speaking now. Marola uses
// this to put names to the voices in the system audio. It records nothing and does not touch the call:
// it only reads the accessibility tree of the call's tab.
//
// Needs the Accessibility permission, which macOS checks on the app that launched this process
// (Marola). Chrome only builds the page tree when a screen reader asks for it: this process asks with
// AXManualAccessibility and, if that is not enough, with AXEnhancedUserInterface (what VoiceOver
// uses), which it reverts on exit.
//
// Output (stdout), one JSON line on every change and every 5 s:
//   {"event":"meet","at":1793014453570,"title":"Meet - abc-defg-hij","url":"https://meet.google.com/abc-defg-hij",
//    "participants":[{"name":"Ana Souza","speaking":true}]}
//   {"event":"mic","muted":true,"label":"Unmute mic","at":...}
//                                    the call's microphone button changed (true muted, false open,
//                                    null with no button on the page or with an unknown label)
//   {"event":"meet-gone","at":...}   the call's tab went to the background or closed
//   {"event":"permission-denied"}    no Accessibility permission (exits with code 2)
//   {"event":"dump","file":"..."}    the Meet page had no tiles; the tree was written to the file
// `participants` are the others: the user's own tile (in Meet; in Teams the self video is not a tile)
// is left out, since Marola does not need it. The Meet HTML classes that mark the tile, the self video
// and the speaker change now and then: they come from --selectors so they can be replaced without
// recompiling. The Teams ones are in readTeamsTile.
//
// Usage: marola-meet-speakers [--interval MS] [--url TEXT] [--teams-url TEXT] [--selectors JSON]
//                             [--dump FILE] [--check-permission]
//   --url: Meet pages are those whose address contains the text (default: meet.google.com/).
//   --teams-url: same for Teams (default: the Teams web addresses). With only one of the two, the other
//          kind of page is not looked for (for tests with a mock page).
//   --selectors: {"tile":"dkjMxf","self":"aGWPv","speaking":"kssMZb"} (these are the defaults).
//   --dump: writes the page tree when it has no tiles, to find the new classes.
//   --dump-always: writes the tree as soon as the page is found, with or without tiles (for debugging).
//   --check-permission: only reports whether it has the permission ({"event":"permission","trusted":true}).
// Exits when stdin closes (the app quit) or on SIGTERM.
import AppKit
import ApplicationServices
import Foundation

let arguments = CommandLine.arguments

func option(_ name: String) -> String? {
  guard let index = arguments.firstIndex(of: name), index + 1 < arguments.count else { return nil }
  return arguments[index + 1]
}

func emit(_ event: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: event) else { return }
  FileHandle.standardOutput.write(data + Data("\n".utf8))
}

if arguments.contains("--check-permission") {
  emit(["event": "permission", "trusted": AXIsProcessTrusted()])
  exit(0)
}
guard AXIsProcessTrusted() else {
  emit(["event": "permission-denied"])
  exit(2)
}

let interval = (option("--interval").flatMap(Double.init) ?? 500) / 1000
let meetFilters = option("--url").map { [$0] } ?? (option("--teams-url") == nil ? ["meet.google.com/"] : [])
let teamsFilters =
  option("--teams-url").map { [$0] }
  ?? (option("--url") == nil ? ["teams.microsoft.com", "teams.cloud.microsoft", "teams.live.com"] : [])

// The kind of page decides how to find the tiles.
enum CallPage { case meet, teams }
let dumpFile = option("--dump")
let dumpAlways = arguments.contains("--dump-always")
let selectors: [String: String] = {
  var value = ["tile": "dkjMxf", "self": "aGWPv", "speaking": "kssMZb"]
  if let json = option("--selectors")?.data(using: .utf8),
    let given = (try? JSONSerialization.jsonObject(with: json)) as? [String: String]
  {
    for (key, selector) in given where !selector.isEmpty { value[key] = selector }
  }
  return value
}()

// Chromium browsers where Meet runs (the Meet app installed from Chrome lives in Chrome's process).
let browserPrefixes = [
  "com.google.Chrome", "org.chromium.Chromium", "com.microsoft.edgemac", "com.brave.Browser",
  "company.thebrowser.Browser", "com.vivaldi.Vivaldi", "com.operasoftware.Opera",
]

// Tile texts that are not the person's name, in Portuguese and English.
let notNames: Set<String> = [
  "você", "you", "fixar", "pin", "mais opções", "more options", "apresentando", "presenting",
  "apresentação", "presentation", "silenciado", "muted",
]

// MARK: - Accessibility

struct Node {
  let element: AXUIElement
  let role: String
  let classes: [String]
  let children: [AXUIElement]
  let text: String?
}

let attributeNames = [kAXRoleAttribute, "AXDOMClassList", kAXChildrenAttribute, kAXValueAttribute] as CFArray

// One request to Chrome per element: role, HTML classes, children and text together.
func read(_ element: AXUIElement) -> Node? {
  var values: CFArray?
  guard AXUIElementCopyMultipleAttributeValues(element, attributeNames, AXCopyMultipleAttributeOptions(rawValue: 0), &values)
    == .success,
    let list = values as? [AnyObject], list.count == 4
  else { return nil }
  // Missing values come as an error AXValue.
  func value(_ index: Int) -> AnyObject? {
    let item = list[index]
    if CFGetTypeID(item) == AXValueGetTypeID(), AXValueGetType(item as! AXValue) == .axError { return nil }
    return item
  }
  return Node(
    element: element,
    role: value(0) as? String ?? "",
    classes: value(1) as? [String] ?? [],
    children: value(2) as? [AXUIElement] ?? [],
    text: value(3) as? String)
}

func attribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var value: CFTypeRef?
  return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

// Turns on the page tree in the browser. AXManualAccessibility has no side effects;
// AXEnhancedUserInterface (VoiceOver's) slows down window animations in some apps, so it is only used
// when the first is not enough, and is reverted on exit.
var manualSet = Set<pid_t>()
var enhancedSet = Set<pid_t>()

func enableAccessibility(_ pid: pid_t, enhanced: Bool) {
  let app = AXUIElementCreateApplication(pid)
  if !manualSet.contains(pid) {
    AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
    manualSet.insert(pid)
  }
  if enhanced, !enhancedSet.contains(pid) {
    if AXUIElementSetAttributeValue(app, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue) == .success {
      enhancedSet.insert(pid)
    }
  }
}

func restoreAccessibility() {
  for pid in enhancedSet {
    AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXEnhancedUserInterface" as CFString, kCFBooleanFalse)
  }
  enhancedSet.removeAll()
}

// The call page: the web area of a browser window with a Meet or Teams address. Only the front tab of
// each window has a tree. Meet wins over Teams (Teams may be open on the chat or calendar while the
// call is in Meet).
func findCallArea() -> (area: AXUIElement, pid: pid_t, url: String, empty: Bool, page: CallPage)? {
  var teams: (area: AXUIElement, pid: pid_t, url: String, empty: Bool, page: CallPage)?
  let browsers = NSWorkspace.shared.runningApplications.filter { app in
    browserPrefixes.contains { app.bundleIdentifier?.hasPrefix($0) == true }
  }
  for browser in browsers {
    let pid = browser.processIdentifier
    enableAccessibility(pid, enhanced: false)
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 1)
    guard let windows = attribute(app, kAXWindowsAttribute) as? [AXUIElement] else { continue }
    for window in windows {
      var queue = [(window, 0)]
      var visited = 0
      while !queue.isEmpty, visited < 3000 {
        let (element, depth) = queue.removeFirst()
        visited += 1
        guard let node = read(element) else { continue }
        if node.role == "AXWebArea" {
          let url = (attribute(element, "AXURL") as? URL)?.absoluteString ?? ""
          if meetFilters.contains(where: { url.contains($0) }) { return (element, pid, url, node.children.isEmpty, .meet) }
          if teams == nil, teamsFilters.contains(where: { url.contains($0) }) {
            teams = (element, pid, url, node.children.isEmpty, .teams)
          }
          continue
        }
        if depth < 40 { queue.append(contentsOf: node.children.map { ($0, depth + 1) }) }
      }
    }
  }
  return teams
}

func pageTitle(_ area: AXUIElement) -> String? {
  for name in [kAXTitleAttribute, kAXDescriptionAttribute] {
    if let title = attribute(area, name) as? String, !title.isEmpty { return title }
  }
  return nil
}

// MARK: - Mute

// The call's microphone button says what it does, so its label gives the state. In Teams, it has the id
// microphone-button and the label "Mute mic" while the microphone is open. In Meet, the id changes with
// every version: the button is the one labeled "Turn off microphone" (open) or "Turn on microphone"
// (muted). The button that mutes someone else in Meet ("Desativar o microfone de Ana" in Portuguese)
// does not match. Labels are matched by prefix, lowercase and without accents, in Portuguese and English.
let micLabels: [CallPage: (muted: [String], open: [String])] = [
  .teams: (["desativar mudo", "unmute"], ["ativar mudo", "mute"]),
  .meet: (["ativar microfone", "turn on microphone"], ["desativar microfone", "turn off microphone"]),
]

func micLabel(_ element: AXUIElement) -> String? {
  attribute(element, kAXDescriptionAttribute) as? String ?? attribute(element, kAXTitleAttribute) as? String
}

// true when muted, false when open, nil when the label is not from a known microphone button.
func micMuted(_ label: String, on page: CallPage) -> Bool? {
  let text = label.lowercased().folding(options: .diacriticInsensitive, locale: Locale(identifier: "pt_BR"))
  guard let labels = micLabels[page] else { return nil }
  if labels.muted.contains(where: { text.hasPrefix($0) }) { return true }
  if labels.open.contains(where: { text.hasPrefix($0) }) { return false }
  return nil
}

func isMicButton(_ node: Node, on page: CallPage) -> Bool {
  guard node.role == "AXButton" || node.role == "AXCheckBox" else { return false }
  switch page {
  case .teams: return attribute(node.element, "AXDOMIdentifier") as? String == "microphone-button"
  case .meet: return micLabel(node.element).flatMap { micMuted($0, on: .meet) } != nil
  }
}

// MARK: - Tiles

struct Tile {
  let name: String?
  let speaking: Bool
  let isSelf: Bool
}

// Name: the first text in the tile that looks like a name (not the avatar initial or labels such as
// "You"), without markers such as "(You)".
func tileName(_ texts: [String]) -> String? {
  for raw in texts {
    var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    for suffix in ["(Você)", "(You)", "(Apresentação)", "(Presentation)"] where text.hasSuffix(suffix) {
      text = String(text.dropLast(suffix.count)).trimmingCharacters(in: .whitespaces)
    }
    if text.count >= 2, !notNames.contains(text.lowercased()) { return text }
  }
  return nil
}

func readTile(_ tile: Node) -> Tile {
  var texts: [String] = []
  var speaking = false
  var isSelf = false
  var stack = [tile]
  var visited = 0
  while let node = stack.popLast(), visited < 600 {
    visited += 1
    if node.classes.contains(selectors["speaking"]!) { speaking = true }
    if node.classes.contains(selectors["self"]!) { isSelf = true }
    if node.role == "AXStaticText", let text = node.text, !text.isEmpty { texts.append(text) }
    // Document order: the first child comes off the stack first.
    stack.append(contentsOf: node.children.reversed().compactMap(read))
  }
  return Tile(name: tileName(texts), speaking: speaking, isSelf: isSelf)
}

// Teams tile in the browser, with the camera on or off: a menu item (AXMenuItem) with the name in a
// label of class vdi-occlusion, and an outline that gets the class vdi-frame-occlusion while the person
// speaks (voice-level-stream-outline in the HTML; it does not exist while the microphone is off). The
// other Teams classes are generated with every version and are of no use. The self video is an image,
// not a menu item, and is left out. A menu item without a name label is not a tile (nil).
func readTeamsTile(_ tile: Node) -> Tile? {
  var texts: [String] = []
  var speaking = false
  var stack = [(tile, false)]
  var visited = 0
  while let (node, inLabel) = stack.popLast(), visited < 200 {
    visited += 1
    if node.classes.contains("vdi-frame-occlusion") { speaking = true }
    let label = inLabel || node.classes.contains("vdi-occlusion")
    if label, node.role == "AXStaticText", let text = node.text, !text.isEmpty { texts.append(text) }
    stack.append(contentsOf: node.children.reversed().compactMap(read).map { ($0, label) })
  }
  guard let name = tileName(texts) else { return nil }
  return Tile(name: name, speaking: speaking, isSelf: false)
}

func tile(_ node: Node, on page: CallPage) -> Tile? {
  switch page {
  case .meet: return node.classes.contains(selectors["tile"]!) ? readTile(node) : nil
  case .teams: return node.role == "AXMenuItem" ? readTeamsTile(node) : nil
  }
}

// Scans the page for tiles and also returns their containers, so that the next reads go straight to
// them, and the call's microphone button.
func scanPage(_ area: AXUIElement, _ page: CallPage) -> (tiles: [Tile], parents: [AXUIElement], mic: AXUIElement?) {
  var tiles: [Tile] = []
  var parents: [AXUIElement] = []
  var mic: AXUIElement?
  var stack: [(AXUIElement, AXUIElement?)] = [(area, nil)]
  var visited = 0
  while let (element, parent) = stack.popLast(), visited < 8000 {
    visited += 1
    guard let node = read(element) else { continue }
    if let found = tile(node, on: page) {
      tiles.append(found)
      if let parent, !parents.contains(where: { CFEqual($0, parent) }) { parents.append(parent) }
      continue
    }
    if mic == nil, isMicButton(node, on: page) { mic = element }
    stack.append(contentsOf: node.children.reversed().map { ($0, element) })
  }
  return (tiles, parents, mic)
}

// Quick read: only the children of the containers found in the last scan. nil when they are gone (the
// call changed layout) and a new scan is needed.
func scanParents(_ parents: [AXUIElement], _ page: CallPage) -> [Tile]? {
  var tiles: [Tile] = []
  for parent in parents {
    guard let node = read(parent) else { return nil }
    for child in node.children {
      guard let child = read(child), let found = tile(child, on: page) else { continue }
      tiles.append(found)
    }
  }
  return tiles.isEmpty ? nil : tiles
}

func dump(_ area: AXUIElement, to file: String) -> Int {
  var lines: [String] = []
  var stack: [(AXUIElement, Int)] = [(area, 0)]
  while let (element, depth) = stack.popLast(), lines.count < 6000 {
    guard let node = read(element) else { continue }
    let entry: [String: Any] = ["depth": depth, "role": node.role, "classes": node.classes, "text": node.text ?? ""]
    if let data = try? JSONSerialization.data(withJSONObject: entry), let line = String(data: data, encoding: .utf8) {
      lines.append(line)
    }
    stack.append(contentsOf: node.children.reversed().map { ($0, depth + 1) })
  }
  try? lines.joined(separator: "\n").write(toFile: file, atomically: true, encoding: .utf8)
  return lines.count
}

// MARK: - Loop

var meetArea: AXUIElement?
var meetURL = ""
var callPage = CallPage.meet
var tileParents: [AXUIElement] = []
var lastFullScan = Date.distantPast
var emptySince: Date?
var dumped = false
var selfName: String?
var lastKey = ""
var lastEmit = Date.distantPast
var present = false
// The microphone button found in the last scan and the last state sent ("" before the first).
var micButton: AXUIElement?
var lastMic = ""
// Since when the page has been without the button. Teams rebuilds the button on every switch, and a scan
// in the middle of that does not find it. Only after this long without it does the microphone count
// again; until then, every read scans the page for it.
var micMissingSince: Date?
let micMissingSec = 3.0

func huntingMic() -> Bool {
  micMissingSince.map { Date().timeIntervalSince($0) < micMissingSec } ?? false
}

func sendMic(_ muted: Bool?, label: String?) {
  let key = muted.map { $0 ? "muted" : "open" } ?? "unknown"
  guard key != lastMic else { return }
  lastMic = key
  emit(["event": "mic", "muted": muted.map { $0 as Any } ?? NSNull(), "label": label ?? NSNull(), "at": Date().timeIntervalSince1970 * 1000])
}

// Reads only the button's label, every 0.2 s: someone who unmutes and speaks right away loses at most
// that much. If the button is gone (the page rebuilt it), `rescan` scans the page for it immediately.
func pollMic(rescan: Bool) {
  guard let button = micButton else { return }
  guard let label = micLabel(button) else {
    micButton = nil
    micMissingSince = Date()
    if rescan { poll() }
    return
  }
  sendMic(micMuted(label, on: callPage), label: label)
}

func poll() {
  var tiles: [Tile]?
  let sinceFullScan = Date().timeIntervalSince(lastFullScan)
  let hunting = huntingMic()
  if sinceFullScan < 5, !tileParents.isEmpty, !hunting {
    tiles = scanParents(tileParents, callPage)
  }
  if tiles == nil {
    // With no tiles in sight (no call open, call still loading, or Teams outside a call), all browser
    // windows are searched only every 2 s.
    if tileParents.isEmpty, sinceFullScan < 2, !hunting { return }
    lastFullScan = Date()
    guard let found = findCallArea() else {
      meetArea = nil
      meetURL = ""
      tileParents = []
      // Without the tab, the mute state stays as last read: people only unmute with the call in front.
      micButton = nil
      micMissingSince = nil
      if present {
        present = false
        lastKey = ""
        emit(["event": "meet-gone", "at": Date().timeIntervalSince1970 * 1000])
      }
      return
    }
    // The area exists but has no children: the browser has not built the tree yet; VoiceOver's mode
    // forces it.
    if found.empty { enableAccessibility(found.pid, enhanced: true) }
    meetArea = found.area
    meetURL = found.url
    callPage = found.page
    let scan = scanPage(found.area, found.page)
    tiles = scan.tiles
    tileParents = scan.parents
    // The page has been without the button for a while (outside the call, or the call ended): the
    // microphone counts again.
    micButton = scan.mic
    if scan.mic != nil {
      micMissingSince = nil
    } else if !found.empty {
      let since = micMissingSince ?? Date()
      micMissingSince = since
      if Date().timeIntervalSince(since) >= micMissingSec { sendMic(nil, label: nil) }
    }
    pollMic(rescan: false)
  }
  guard let area = meetArea, let tiles else { return }
  // The tree is only written for the Meet page (the Teams one may contain chat text).
  if dumpAlways, callPage == .meet, let dumpFile, !dumped {
    dumped = true
    emit(["event": "dump", "file": dumpFile, "nodes": dump(area, to: dumpFile)])
  }
  if tiles.isEmpty {
    emptySince = emptySince ?? Date()
    if callPage == .meet, let dumpFile, !dumped, Date().timeIntervalSince(emptySince!) > 10 {
      dumped = true
      emit(["event": "dump", "file": dumpFile, "nodes": dump(area, to: dumpFile)])
    }
  } else {
    emptySince = nil
  }
  // The user's own tile is marked by the self video class; its name is kept to recognize the same tile
  // when it shows up in the grid without the mark. It is left out.
  for tile in tiles where tile.isSelf { selfName = tile.name ?? selfName }
  var others: [[String: Any]] = []
  var seen = Set<String>()
  for tile in tiles where !(tile.isSelf || (tile.name != nil && tile.name == selfName)) {
    guard let name = tile.name, seen.insert(name).inserted else { continue }
    others.append(["name": name, "speaking": tile.speaking])
  }
  var event: [String: Any] = ["event": "meet", "title": pageTitle(area) ?? "", "url": meetURL, "participants": others]
  let key = (try? JSONSerialization.data(withJSONObject: event, options: .sortedKeys)).map { String(decoding: $0, as: UTF8.self) } ?? ""
  if key != lastKey || Date().timeIntervalSince(lastEmit) >= 5 {
    lastKey = key
    lastEmit = Date()
    present = true
    event["at"] = Date().timeIntervalSince1970 * 1000
    emit(event)
  }
}

func shutdown() -> Never {
  restoreAccessibility()
  exit(0)
}

// When the app that launched this process quits, stdin closes and this one exits with it.
FileHandle.standardInput.readabilityHandler = { handle in
  if handle.availableData.isEmpty { DispatchQueue.main.async { shutdown() } }
}
var signalSources: [DispatchSourceSignal] = []
for sig in [SIGTERM, SIGINT] {
  signal(sig, SIG_IGN)
  let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
  source.setEventHandler { shutdown() }
  source.resume()
  signalSources.append(source)
}

let timer = DispatchSource.makeTimerSource(queue: .main)
timer.schedule(deadline: .now(), repeating: interval)
timer.setEventHandler { poll() }
timer.resume()
let micTimer = DispatchSource.makeTimerSource(queue: .main)
micTimer.schedule(deadline: .now(), repeating: 0.2)
micTimer.setEventHandler { pollMic(rescan: true) }
micTimer.resume()
dispatchMain()

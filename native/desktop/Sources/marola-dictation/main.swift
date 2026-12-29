// Dictation in any app: listens for the shortcut key (fn by default) across macOS, reports which field
// is focused and pastes the dictated text into it. Marola itself decides the gestures (hold, double tap,
// hands-free), transcribes and formats.
//
// Needs the Accessibility permission, which macOS checks on the app that launched this process
// (Marola): to listen to the keyboard (CGEventTap), read the focused field and send ⌘V.
//
// The only keyboard data that leaves this process: the shortcut key going up and down; keys pressed
// while the shortcut is held (without saying which: just "other", or "space" for hands-free); and Esc
// during a dictation. Space with the shortcut held and Esc during a dictation do not reach the focused
// app. Return, Tab, Esc, ⌘Z and ⌘V are also seen (not reported) to stop observing corrections.
//
// Output (stdout), one JSON line per event:
//   {"event":"ready","fnUsage":2,"handy":false}   fnUsage: what 🌐 does (0 nothing, 1 input source, 2 emoji,
//                                                3 macOS dictation; null: the default), handy: whether
//                                                Handy (another dictation app) is running
//   {"event":"key","kind":"shortcut","down":true,"at":1793014453570}
//   {"event":"context","id":1,"bundleId":"com.apple.mail","appName":"Mail","role":"AXTextArea",
//    "url":null,"before":"a ","secure":false,"terms":["Ana Souza","Globex"]}
//   {"event":"paste","id":2,"ok":true}  or  {"event":"paste","id":2,"ok":false,"reason":"no_focus"}
//   {"event":"edited","pasted":"I wrote to Globix","edited":"I wrote to Globex"}
//                                                the user changed the pasted text (Paste.swift)
//   {"event":"status","id":3,"fnUsage":2,"handy":true}
//   {"event":"permission-denied"}                no Accessibility permission (exits with code 2)
// Commands (stdin), one JSON line each:
//   {"cmd":"config","key":"fn","space":true}     shortcut key (fn, rightOption, rightCommand,
//                                                rightControl) and whether Space with it belongs to dictation
//   {"cmd":"session","active":true}              dictation in progress (it takes over Esc)
//   {"cmd":"context","id":1,"screen":true}       the focused app and field; with screen, the names and
//                                                terms in the visible text (ScreenTerms.swift)
//   {"cmd":"paste","id":2,"text":"...","learn":true}
//                                                pastes into the focused field and then restores the
//                                                clipboard; with learn, watches for the user's corrections
//   {"cmd":"mute","on":true}                     mutes the audio output (false restores it)
//   {"cmd":"status","id":3}
//
// Usage: marola-dictation [--check-permission] [--post-key KEY down|up] [--screen-terms]
//   --post-key: sends the key's event (for tests on the real app, without pressing fn).
//   --screen-terms: reads text from stdin and prints the terms found in it (for checking).
// Exits when stdin closes (the app quit) or on SIGTERM, restoring the sound if it is muted.
import AppKit
import ApplicationServices
import Carbon.HIToolbox
import Foundation

let arguments = CommandLine.arguments

// Events come from the main thread, the context queue and the observation queue.
let outputLock = NSLock()
func emit(_ event: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: event) else { return }
  outputLock.lock()
  FileHandle.standardOutput.write(data + Data("\n".utf8))
  outputLock.unlock()
}

func now() -> Double { Date().timeIntervalSince1970 * 1000 }

// Shortcut keys: the key code in flags-changed and the mask that tells whether it is pressed (the
// right-hand keys have their own mask, separate from the left ones).
let shortcutKeys: [String: (code: Int64, mask: UInt64)] = [
  "fn": (Int64(kVK_Function), CGEventFlags.maskSecondaryFn.rawValue),
  "rightOption": (Int64(kVK_RightOption), 0x40),
  "rightCommand": (Int64(kVK_RightCommand), 0x10),
  "rightControl": (Int64(kVK_RightControl), 0x2000),
]

if arguments.contains("--check-permission") {
  emit(["event": "permission", "trusted": AXIsProcessTrusted()])
  exit(0)
}

if arguments.contains("--screen-terms") {
  let text = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
  emit(["event": "terms", "terms": screenTerms(text)])
  exit(0)
}

// For tests: the same event the key sends when pressed or released.
if let index = arguments.firstIndex(of: "--post-key"), index + 2 < arguments.count,
  let key = shortcutKeys[arguments[index + 1]]
{
  let down = arguments[index + 2] == "down"
  guard let event = CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(key.code), keyDown: down) else { exit(1) }
  event.type = .flagsChanged
  event.flags = down ? CGEventFlags(rawValue: key.mask) : []
  event.post(tap: .cghidEventTap)
  exit(0)
}

guard AXIsProcessTrusted() else {
  emit(["event": "permission-denied"])
  exit(2)
}

// Events sent by this process (⌘V) carry this marker, so that the tap ignores them.
let syntheticMarker: Int64 = 0x4D41_524F

var shortcut = shortcutKeys["fn"]!
var shortcutDown = false
var spaceIsDictation = true
var sessionActive = false
var tap: CFMachPort?

func keyEvent(_ kind: String, _ down: Bool) {
  emit(["event": "key", "kind": kind, "down": down, "at": now()])
}

func handle(_ type: CGEventType, _ event: CGEvent) -> Bool {
  if event.getIntegerValueField(.eventSourceUserData) == syntheticMarker { return false }
  let code = event.getIntegerValueField(.keyboardEventKeycode)
  if type == .flagsChanged {
    if code == shortcut.code {
      let down = event.flags.rawValue & shortcut.mask != 0
      if down != shortcutDown {
        shortcutDown = down
        keyEvent("shortcut", down)
      }
    }
    return false
  }
  let down = type == .keyDown
  let repeated = event.getIntegerValueField(.keyboardEventAutorepeat) != 0
  if down { stopObserving(after: code, command: event.flags.contains(.maskCommand)) }
  if code == Int64(kVK_Escape), sessionActive {
    if down, !repeated { keyEvent("escape", true) }
    return true
  }
  guard shortcutDown else { return false }
  if code == Int64(kVK_Space), spaceIsDictation {
    if !repeated { keyEvent("space", down) }
    return true
  }
  if down, !repeated { keyEvent("other", true) }
  return false
}

let mask =
  (1 << CGEventType.flagsChanged.rawValue) | (1 << CGEventType.keyDown.rawValue) | (1 << CGEventType.keyUp.rawValue)
tap = CGEvent.tapCreate(
  tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap, eventsOfInterest: CGEventMask(mask),
  callback: { _, type, event, _ in
    // macOS disables a tap that is slow or while the user types a password: enable it again.
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
      if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
      return Unmanaged.passUnretained(event)
    }
    return handle(type, event) ? nil : Unmanaged.passUnretained(event)
  }, userInfo: nil)
guard let tap else {
  emit(["event": "permission-denied"])
  exit(2)
}
CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
CGEvent.tapEnable(tap: tap, enable: true)

// MARK: - Commands

// The context (with the screen text, up to about 300 ms) runs on its own queue, off the main thread
// (the keyboard tap's) and off the observation queue.
let contextQueue = DispatchQueue(label: "marola.dictation.context")

func status() -> [String: Any] {
  let fnUsage = UserDefaults(suiteName: "com.apple.HIToolbox")?.object(forKey: "AppleFnUsageType") as? Int
  let handy = NSWorkspace.shared.runningApplications.contains { $0.bundleIdentifier == "com.pais.handy" }
  return ["fnUsage": fnUsage ?? NSNull(), "handy": handy]
}

func command(_ line: String) {
  guard let data = line.data(using: .utf8),
    let message = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
    let name = message["cmd"] as? String
  else { return }
  let id = message["id"] ?? NSNull()
  switch name {
  case "config":
    if let key = message["key"] as? String, let chosen = shortcutKeys[key] {
      shortcut = chosen
      shortcutDown = false
    }
    if let space = message["space"] as? Bool { spaceIsDictation = space }
  case "session":
    sessionActive = message["active"] as? Bool ?? false
    // A new dictation ends the previous observation.
    if sessionActive { axQueue.async { finishObservation() } }
  case "context":
    let screen = message["screen"] as? Bool ?? false
    contextQueue.async { emit(context(id, screen: screen)) }
  case "paste":
    paste(id, message["text"] as? String ?? "", learn: message["learn"] as? Bool ?? false)
  case "mute":
    setMuted(message["on"] as? Bool ?? false)
  case "status":
    emit(["event": "status", "id": id].merging(status()) { first, _ in first })
  default:
    break
  }
}

// On exit, the sound comes back if dictation had muted it.
func shutdown() -> Never {
  setMuted(false)
  exit(0)
}

var pending = Data()
// When the app that launched this process quits, stdin closes and this one exits with it.
FileHandle.standardInput.readabilityHandler = { handle in
  let chunk = handle.availableData
  DispatchQueue.main.async {
    if chunk.isEmpty { shutdown() }
    pending.append(chunk)
    while let newline = pending.firstIndex(of: 0x0A) {
      let line = String(decoding: pending[pending.startIndex..<newline], as: UTF8.self)
      pending.removeSubrange(pending.startIndex...newline)
      command(line)
    }
  }
}
var signalSources: [DispatchSourceSignal] = []
for sig in [SIGTERM, SIGINT] {
  signal(sig, SIG_IGN)
  let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
  source.setEventHandler { shutdown() }
  source.resume()
  signalSources.append(source)
}

emit(["event": "ready"].merging(status()) { first, _ in first })
CFRunLoopRun()

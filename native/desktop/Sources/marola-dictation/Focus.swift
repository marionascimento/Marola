// The focused app and field: what Marola uses to format the text (kind of app, single-line field, what
// comes before the caret) and, with screen context on, the surrounding text, which provides the names
// and terms used to fix the spelling of the dictation (ScreenTerms.swift).
import AppKit
import ApplicationServices
import Carbon.HIToolbox

func attribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var value: AnyObject?
  return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

let browserPrefixes = [
  "com.google.Chrome", "org.chromium.Chromium", "com.microsoft.edgemac", "com.brave.Browser",
  "company.thebrowser.Browser", "com.vivaldi.Vivaldi", "com.operasoftware.Opera", "com.apple.Safari",
  "org.mozilla.firefox",
]

// Chromium and Electron apps only build the accessibility tree when something asks for it.
var askedForAccessibility = Set<pid_t>()
let askedLock = NSLock()
func askForAccessibility(_ pid: pid_t) {
  askedLock.lock()
  let first = askedForAccessibility.insert(pid).inserted
  askedLock.unlock()
  if first {
    AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXManualAccessibility" as CFString, kCFBooleanTrue)
  }
}

func focusedElement(_ pid: pid_t) -> AXUIElement? {
  let app = AXUIElementCreateApplication(pid)
  // A hung app must not hold this process (the macOS default is 6 s).
  AXUIElementSetMessagingTimeout(app, 0.25)
  guard let value = attribute(app, kAXFocusedUIElementAttribute) else { return nil }
  return (value as! AXUIElement)
}

func selectedRange(_ element: AXUIElement) -> CFRange? {
  guard let value = attribute(element, kAXSelectedTextRangeAttribute) else { return nil }
  var range = CFRange()
  return AXValueGetValue(value as! AXValue, .cfRange, &range) ? range : nil
}

// Part of the field's text, without reading all of it (Terminal's is the whole scrollback).
func string(_ element: AXUIElement, location: Int, length: Int) -> String? {
  guard length > 0 else { return "" }
  var range = CFRange(location: location, length: length)
  guard let wanted = AXValueCreate(.cfRange, &range) else { return nil }
  var text: AnyObject?
  if AXUIElementCopyParameterizedAttributeValue(element, kAXStringForRangeParameterizedAttribute as CFString, wanted, &text)
    == .success
  {
    return text as? String
  }
  guard let value = attribute(element, kAXValueAttribute) as? String, value.utf16.count <= 20_000 else { return nil }
  let utf16 = value as NSString
  guard location >= 0, location + length <= utf16.length else { return nil }
  return utf16.substring(with: NSRange(location: location, length: length))
}

// Tab address: the AXURL of the web area that contains the field.
func pageURL(_ element: AXUIElement) -> String? {
  var current: AXUIElement? = element
  for _ in 0..<40 {
    guard let node = current else { return nil }
    if attribute(node, kAXRoleAttribute) as? String == "AXWebArea" {
      return (attribute(node, "AXURL") as? URL)?.absoluteString
    }
    current = attribute(node, kAXParentAttribute).map { $0 as! AXUIElement }
  }
  return nil
}

// MARK: - Screen text

// How much text to look for around the field, and for how long.
let screenTextLimit = 8000
let screenNodeLimit = 1200
let screenTimeLimit: TimeInterval = 0.3
let textRoles: Set<String> = ["AXStaticText", "AXHeading", "AXLink", "AXTextArea", "AXTextField", "AXCell"]
let screenAttributes = [kAXRoleAttribute, kAXValueAttribute, kAXTitleAttribute, kAXChildrenAttribute] as CFArray

// The window title, the field's text near the caret and the visible text around the field (a few
// levels up from it, where the conversation or document usually is).
func screenText(pid: pid_t, focused: AXUIElement?) -> String {
  var parts: [String] = []
  var total = 0
  func add(_ text: String?) {
    guard let text, !text.isEmpty, total < screenTextLimit else { return }
    let piece = String(text.prefix(1000))
    parts.append(piece)
    total += piece.count
  }
  let app = AXUIElementCreateApplication(pid)
  AXUIElementSetMessagingTimeout(app, 0.25)
  if let window = attribute(app, kAXFocusedWindowAttribute) { add(attribute(window as! AXUIElement, kAXTitleAttribute) as? String) }
  guard let focused else { return parts.joined(separator: "\n") }
  if let caret = selectedRange(focused) {
    let from = max(0, caret.location - 1500)
    add(string(focused, location: from, length: caret.location - from))
  }
  var root = focused
  for _ in 0..<5 {
    guard let parent = attribute(root, kAXParentAttribute), attribute(root, kAXRoleAttribute) as? String != "AXWindow"
    else { break }
    root = parent as! AXUIElement
  }
  let deadline = Date().addingTimeInterval(screenTimeLimit)
  var queue = [root]
  var visited = 0
  while !queue.isEmpty, visited < screenNodeLimit, total < screenTextLimit, Date() < deadline {
    let node = queue.removeFirst()
    visited += 1
    var values: CFArray?
    guard AXUIElementCopyMultipleAttributeValues(node, screenAttributes, AXCopyMultipleAttributeOptions(rawValue: 0), &values)
      == .success, let list = values as? [AnyObject], list.count == 4
    else { continue }
    func value(_ index: Int) -> AnyObject? {
      let item = list[index]
      if CFGetTypeID(item) == AXValueGetTypeID(), AXValueGetType(item as! AXValue) == .axError { return nil }
      return item
    }
    // The focused field is already in (only the part near the caret).
    if let role = value(0) as? String, textRoles.contains(role), !CFEqual(node, focused) {
      add(value(1) as? String ?? value(2) as? String)
    }
    queue.append(contentsOf: (value(3) as? [AXUIElement] ?? []).prefix(100))
  }
  return parts.joined(separator: "\n")
}

// MARK: - Context

func context(_ id: Any, screen: Bool) -> [String: Any] {
  var result: [String: Any] = [
    "event": "context", "id": id, "bundleId": NSNull(), "appName": NSNull(), "role": NSNull(), "url": NSNull(),
    "before": NSNull(), "secure": IsSecureEventInputEnabled(), "terms": [String](),
  ]
  guard let app = NSWorkspace.shared.frontmostApplication else { return result }
  let bundle = app.bundleIdentifier ?? ""
  result["bundleId"] = bundle
  result["appName"] = app.localizedName ?? NSNull()
  askForAccessibility(app.processIdentifier)
  let element = focusedElement(app.processIdentifier)
  if let element {
    let role = attribute(element, kAXRoleAttribute) as? String
    let subrole = attribute(element, kAXSubroleAttribute) as? String
    result["role"] = role ?? NSNull()
    if role == "AXSecureTextField" || subrole == "AXSecureTextField" { result["secure"] = true }
    if let caret = selectedRange(element) {
      let from = max(0, caret.location - 2)
      result["before"] = string(element, location: from, length: caret.location - from) ?? NSNull()
    }
    if browserPrefixes.contains(where: { bundle.hasPrefix($0) }) { result["url"] = pageURL(element) ?? NSNull() }
  }
  // Password field: nothing on the screen is read.
  if screen, result["secure"] as? Bool != true {
    result["terms"] = screenTerms(screenText(pid: app.processIdentifier, focused: element))
  }
  return result
}

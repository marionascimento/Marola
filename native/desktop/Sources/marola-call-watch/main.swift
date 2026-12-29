// Reports which apps are using the microphone right now, so that Marola can notice that a call
// started (Teams, Zoom, Meet in the browser). Reads Core Audio's list of audio processes once a
// second. Needs no permission: it records nothing, it only sees who has the microphone open.
//
// Output: a JSON line on every change (and one at the start) with the apps using the microphone:
//   {"apps":[{"bundleId":"com.google.Chrome","name":"Google Chrome","pid":123}]}
// Helper processes (the "Google Chrome Helper" that actually opens the microphone) are reported
// with the main app's name and bundle id. Exits when stdin closes (the app quit).
//
// Usage: marola-call-watch [--ignore BUNDLE_ID_PREFIX ...] [--output]
//   --ignore: leaves out Marola's own processes.
//   --output: watches who is playing sound instead of who is using the microphone (testing only).
import AppKit
import CoreAudio
import Foundation

let arguments = CommandLine.arguments
let ignored = arguments.indices.dropLast().filter { arguments[$0] == "--ignore" }.map { arguments[$0 + 1] }
let watchOutput = arguments.contains("--output")

func address(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(
    mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
}

func processObjects() -> [AudioObjectID] {
  var where_ = address(kAudioHardwarePropertyProcessObjectList)
  let system = AudioObjectID(kAudioObjectSystemObject)
  var size: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(system, &where_, 0, nil, &size) == noErr, size > 0 else { return [] }
  var objects = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(system, &where_, 0, nil, &size, &objects) == noErr else { return [] }
  return objects
}

func number<T: BitwiseCopyable>(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector, _ initial: T) -> T? {
  var where_ = address(selector)
  var value = initial
  var size = UInt32(MemoryLayout<T>.size)
  guard AudioObjectGetPropertyData(object, &where_, 0, nil, &size, &value) == noErr else { return nil }
  return value
}

func bundleId(_ object: AudioObjectID) -> String? {
  var where_ = address(kAudioProcessPropertyBundleID)
  var value: Unmanaged<CFString>?
  var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  guard AudioObjectGetPropertyData(object, &where_, 0, nil, &size, &value) == noErr, let value else { return nil }
  let text = value.takeRetainedValue() as String
  return text.isEmpty ? nil : text
}

struct MicUser: Hashable {
  let bundleId: String
  let name: String
  let pid: Int32
}

// "com.google.Chrome.helper" and "Google Chrome Helper (Renderer)" become the main app.
func mainApp(bundleId: String, pid: pid_t) -> (bundleId: String, name: String) {
  var id = bundleId
  if let range = id.range(of: ".helper", options: [.caseInsensitive]) { id = String(id[..<range.lowerBound]) }
  let running = NSRunningApplication.runningApplications(withBundleIdentifier: id).first
  var name = running?.localizedName ?? NSRunningApplication(processIdentifier: pid)?.localizedName ?? id
  if let range = name.range(of: " Helper") { name = String(name[..<range.lowerBound]) }
  return (id, name)
}

func micUsers() -> [MicUser] {
  let selector = watchOutput ? kAudioProcessPropertyIsRunningOutput : kAudioProcessPropertyIsRunningInput
  var users = Set<MicUser>()
  for object in processObjects() {
    guard number(object, selector, UInt32(0)) == 1, let id = bundleId(object),
      let pid = number(object, kAudioProcessPropertyPID, pid_t(0))
    else { continue }
    if ignored.contains(where: { id.hasPrefix($0) }) { continue }
    let app = mainApp(bundleId: id, pid: pid)
    if ignored.contains(where: { app.bundleId.hasPrefix($0) }) { continue }
    users.insert(MicUser(bundleId: app.bundleId, name: app.name, pid: pid))
  }
  // Each app only once, even when several of its processes open the microphone.
  var seen = Set<String>()
  return users.sorted { $0.bundleId < $1.bundleId }.filter { seen.insert($0.bundleId).inserted }
}

func emit(_ users: [MicUser]) {
  let apps = users.map { ["bundleId": $0.bundleId, "name": $0.name, "pid": Int($0.pid)] as [String: Any] }
  guard let data = try? JSONSerialization.data(withJSONObject: ["apps": apps]) else { return }
  FileHandle.standardOutput.write(data + Data("\n".utf8))
}

// When the app that launched this process quits, stdin closes and the watcher exits with it.
FileHandle.standardInput.readabilityHandler = { handle in
  if handle.availableData.isEmpty { exit(0) }
}

var last: [String]? = nil
let timer = Timer(timeInterval: 1, repeats: true) { _ in
  let users = micUsers()
  let key = users.map(\.bundleId)
  if key != last {
    last = key
    emit(users)
  }
}
RunLoop.main.add(timer, forMode: .common)
timer.fire()
RunLoop.main.run()

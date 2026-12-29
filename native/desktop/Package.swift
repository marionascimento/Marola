// swift-tools-version: 5.10
import PackageDescription

// macOS integration beyond the meeting audio: who is using the microphone (to notice that a call
// started or ended), the Calendar app, the participant tiles in Meet and Teams (who is on the call and
// who is speaking), and dictation (shortcut key, focused field and pasting).
let package = Package(
  name: "MarolaDesktop",
  // The Core Audio process list (kAudioHardwarePropertyProcessObjectList) and full calendar access
  // (requestFullAccessToEvents) arrived in macOS 14.
  platforms: [.macOS("14.2")],
  targets: [
    .executableTarget(name: "marola-call-watch", path: "Sources/marola-call-watch"),
    .executableTarget(name: "marola-calendar", path: "Sources/marola-calendar"),
    .executableTarget(name: "marola-meet-speakers", path: "Sources/marola-meet-speakers"),
    .executableTarget(name: "marola-dictation", path: "Sources/marola-dictation"),
  ]
)

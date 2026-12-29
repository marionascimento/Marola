// swift-tools-version: 5.10
import PackageDescription

let package = Package(
  name: "MarolaAudioTap",
  // Core Audio Taps (AudioHardwareCreateProcessTap) arrived in macOS 14.2.
  platforms: [.macOS("14.2")],
  targets: [
    .executableTarget(name: "marola-audio-tap", path: "Sources")
  ]
)

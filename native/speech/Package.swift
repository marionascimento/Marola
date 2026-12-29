// swift-tools-version: 6.1
import PackageDescription

// Marola's executables that use FluidAudio (CoreML models on the Neural Engine, Apache 2.0).
// They share a package so that FluidAudio is compiled only once.
let package = Package(
  name: "MarolaFluidAudio",
  platforms: [.macOS(.v14)],
  dependencies: [
    // `traits: []` turns off text normalization (NemoTextProcessing), which would download an
    // xcframework and is not used here.
    .package(url: "https://github.com/FluidInference/FluidAudio.git", exact: "0.17.7", traits: [])
  ],
  targets: [
    // Tells the speakers in an audio file apart (offline diarization).
    .executableTarget(
      name: "marola-diarizer",
      dependencies: [.product(name: "FluidAudio", package: "FluidAudio")],
      path: "Sources/marola-diarizer",
      swiftSettings: [.swiftLanguageMode(.v5)]
    ),
    // Transcribes chunks of audio with Parakeet Ultra.
    .executableTarget(
      name: "marola-transcriber",
      dependencies: [.product(name: "FluidAudio", package: "FluidAudio")],
      path: "Sources/marola-transcriber",
      swiftSettings: [.swiftLanguageMode(.v5)]
    ),
  ]
)

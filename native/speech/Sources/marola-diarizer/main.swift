// Tells the speakers in an audio file apart with FluidAudio's offline diarization (pyannote
// community-1 pipeline, on the Neural Engine) and writes the segments as JSON to stdout:
// {"speakers": 2, "segments": [{"speaker": "S1", "start": 0.5, "end": 3.2}]}.
// The models are downloaded from Hugging Face on the first run and kept in --models-dir.
// The audio never leaves the machine.
//
// Usage: marola-diarizer <audio> [--models-dir DIR] [--max-speakers N]
import FluidAudio
import Foundation

struct Segment: Encodable {
  let speaker: String
  let start: Double
  let end: Double
}

struct Output: Encodable {
  let speakers: Int
  let segments: [Segment]
}

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data("marola-diarizer: \(message)\n".utf8))
  exit(1)
}

func option(_ name: String) -> String? {
  guard let index = CommandLine.arguments.firstIndex(of: name), index + 1 < CommandLine.arguments.count else {
    return nil
  }
  return CommandLine.arguments[index + 1]
}

let optionValues = Set(["--models-dir", "--max-speakers"].compactMap(option))
guard
  let input = CommandLine.arguments.dropFirst().first(where: { !$0.hasPrefix("--") && !optionValues.contains($0) })
else {
  fail("usage: marola-diarizer <audio> [--models-dir DIR] [--max-speakers N]")
}

var config = OfflineDiarizerConfig.default
if let maxSpeakers = option("--max-speakers").flatMap(Int.init) {
  config.clustering.maxSpeakers = maxSpeakers
}
let manager = OfflineDiarizerManager(config: config)

do {
  try await manager.prepareModels(directory: option("--models-dir").map { URL(fileURLWithPath: $0) })
  let result = try await manager.process(URL(fileURLWithPath: input))
  let segments = result.segments
    .map { Segment(speaker: $0.speakerId, start: Double($0.startTimeSeconds), end: Double($0.endTimeSeconds)) }
    .sorted { $0.start < $1.start }
  let output = Output(speakers: Set(segments.map(\.speaker)).count, segments: segments)
  FileHandle.standardOutput.write(try JSONEncoder().encode(output))
} catch OfflineDiarizationError.noSpeechDetected {
  FileHandle.standardOutput.write(Data(#"{"speakers":0,"segments":[]}"#.utf8))
} catch {
  fail("diarization failed: \(error.localizedDescription)")
}

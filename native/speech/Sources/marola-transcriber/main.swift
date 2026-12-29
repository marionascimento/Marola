// Transcribes chunks of audio with FluidAudio's Parakeet Ultra (CoreML, Neural Engine).
// Stays open during the meeting. Each request arrives on stdin as a JSON line
// {"id": 1, "samples": N} followed by N little-endian float32 samples (16 kHz, mono); the
// response goes to stdout as a JSON line {"id": 1, "text": "..."}. The first line, sent once
// the models are ready, is {"event": "ready"}. Exits when stdin closes.
//
// The models (~600 MB) are downloaded from Hugging Face on the first run, into
// <models-dir>/parakeet-ultra, and compiled for the Neural Engine. Meanwhile, stdout gets lines like
// {"event": "progress", "fraction": 0.4} and then {"event": "compiling"}. The audio never leaves the machine.
//
// Usage: marola-transcriber --models-dir DIR [--language pt]
import FluidAudio
import Foundation

func emit(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object) else { return }
  FileHandle.standardOutput.write(data + Data("\n".utf8))
}

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data("marola-transcriber: \(message)\n".utf8))
  exit(1)
}

func option(_ name: String) -> String? {
  guard let index = CommandLine.arguments.firstIndex(of: name), index + 1 < CommandLine.arguments.count else {
    return nil
  }
  return CommandLine.arguments[index + 1]
}

// Stdin reader with its own buffer: each request mixes a line of text with raw bytes, which rules
// out the standard library's readLine(), since it keeps a separate buffer.
final class StdinReader {
  private var buffer: [UInt8] = []

  private func fill() -> Bool {
    var chunk = [UInt8](repeating: 0, count: 1 << 16)
    let count = read(STDIN_FILENO, &chunk, chunk.count)
    guard count > 0 else { return false }
    buffer.append(contentsOf: chunk[0..<count])
    return true
  }

  func line() -> String? {
    while true {
      if let newline = buffer.firstIndex(of: UInt8(ascii: "\n")) {
        let text = String(decoding: buffer[..<newline], as: UTF8.self)
        buffer.removeFirst(newline + 1)
        return text
      }
      if !fill() { return nil }
    }
  }

  func bytes(_ count: Int) -> [UInt8]? {
    while buffer.count < count {
      if !fill() { return nil }
    }
    let data = Array(buffer[..<count])
    buffer.removeFirst(count)
    return data
  }
}

func floats(_ bytes: [UInt8], count: Int) -> [Float] {
  // FluidAudio rejects chunks shorter than 0.3 s; pad them with silence.
  let minimum = ASRConstants.minimumRequiredSamples(forSampleRate: 16_000)
  var samples = [Float](repeating: 0, count: max(count, minimum))
  bytes.withUnsafeBytes { raw in
    samples.withUnsafeMutableBytes { target in
      target.copyMemory(from: UnsafeRawBufferPointer(rebasing: raw[0..<count * 4]))
    }
  }
  return samples
}

guard let modelsDir = option("--models-dir") else { fail("usage: marola-transcriber --models-dir DIR [--language pt]") }
guard let language = Language(rawValue: option("--language") ?? "pt") else { fail("unknown language") }
let version = AsrModelVersion.ultra

let manager: AsrManager
do {
  // FluidAudio downloads the model repository into the parent folder of the given path.
  let models = try await AsrModels.load(
    from: URL(fileURLWithPath: modelsDir).appendingPathComponent("parakeet-ultra"), version: version,
    progressHandler: { progress in
      switch progress.phase {
      case .listing: break
      // The download is the first half of FluidAudio's fraction.
      case .downloading: emit(["event": "progress", "fraction": min(1, progress.fractionCompleted * 2)])
      case .compiling: emit(["event": "compiling"])
      }
    })
  // Same configuration as the FluidAudio CLI.
  manager = AsrManager(
    config: ASRConfig(
      tdtConfig: TdtConfig(blankId: version.blankId),
      encoderHiddenSize: version.encoderHiddenSize,
      melChunkContext: nil,
      dualDecodeArbitration: false,
      seamGapRepair: true
    ))
  try await manager.loadModels(models)
} catch {
  fail("could not load Parakeet Ultra: \(error.localizedDescription)")
}
emit(["event": "ready", "model": "parakeet-ultra"])

let reader = StdinReader()
while let header = reader.line() {
  guard let request = try? JSONSerialization.jsonObject(with: Data(header.utf8)) as? [String: Any],
    let id = request["id"] as? Int, let count = request["samples"] as? Int, count >= 0
  else { fail("invalid request: \(header.prefix(80))") }
  guard let payload = reader.bytes(count * 4) else { break }
  do {
    // Chunks are independent: every request gets a fresh decoder state.
    var state = TdtDecoderState.make(decoderLayers: await manager.decoderLayerCount)
    let result = try await manager.transcribe(floats(payload, count: count), decoderState: &state, language: language)
    emit(["id": id, "text": result.text.trimmingCharacters(in: .whitespacesAndNewlines)])
  } catch {
    emit(["id": id, "error": error.localizedDescription])
  }
}

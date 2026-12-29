// Captures system audio (everything that is playing, such as the other people on a call) with a
// Core Audio Tap and writes mono float32 PCM at 16 kHz to stdout.
// Events go to stderr as JSON, one per line.
//
// Uses the "System Audio Recording Only" permission (kTCCServiceAudioCapture), not screen
// recording. macOS attributes the request to the app that launched this process, which must
// declare NSAudioCaptureUsageDescription in its Info.plist.
// Exits when stdin closes (the app quit) or on SIGTERM.
//
// Usage: marola-audio-tap [--check-permission]
import AVFoundation
import CoreAudio
import Foundation

let targetFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16000, channels: 1, interleaved: false)!

func emit(_ event: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: event) else { return }
  FileHandle.standardError.write(data + Data("\n".utf8))
}

// Failure to set up the capture. At startup it ends the process (the app warns and launches another
// one); on an output change it becomes a retry (see restartAggregate).
struct TapError: Error {
  let message: String
  var status: OSStatus? = nil

  var event: [String: Any] {
    var event: [String: Any] = ["message": message]
    if let status { event["status"] = Int(status) }
    return event
  }
}

func fail(_ error: TapError) -> Never {
  emit(error.event.merging(["event": "error"]) { $1 })
  exit(1)
}

func fail(_ message: String, status: OSStatus? = nil) -> Never {
  fail(TapError(message: message, status: status))
}

func attempt(_ status: OSStatus, _ what: String) throws(TapError) {
  if status != noErr { throw TapError(message: "\(what) failed", status: status) }
}

func check(_ status: OSStatus, _ what: String) {
  do { try attempt(status, what) } catch { fail(error) }
}

func readProperty<T: BitwiseCopyable>(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector, _ initial: T)
  throws(TapError) -> T
{
  var address = AudioObjectPropertyAddress(
    mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
  var value = initial
  var size = UInt32(MemoryLayout<T>.size)
  try attempt(AudioObjectGetPropertyData(object, &address, 0, nil, &size, &value), "read property \(selector)")
  return value
}

func deviceUID(_ device: AudioDeviceID) throws(TapError) -> String {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioDevicePropertyDeviceUID, mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain)
  var uid: Unmanaged<CFString>?
  var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  try attempt(AudioObjectGetPropertyData(device, &address, 0, nil, &size, &uid), "read the output device UID")
  guard let uid else { throw TapError(message: "output device has no UID") }
  return uid.takeRetainedValue() as String
}

// There is no public API to query this permission. The private TCC.framework has
// TCCAccessPreflight, which only reads the state. If a future macOS drops the function, we go on
// without the check: starting the capture triggers the request anyway.
func audioCapturePermission() -> String {
  guard let tcc = dlopen("/System/Library/PrivateFrameworks/TCC.framework/Versions/A/TCC", RTLD_NOW),
    let symbol = dlsym(tcc, "TCCAccessPreflight")
  else { return "unknown" }
  typealias Preflight = @convention(c) (CFString, CFDictionary?) -> Int
  switch unsafeBitCast(symbol, to: Preflight.self)("kTCCServiceAudioCapture" as CFString, nil) {
  case 0: return "granted"
  case 1: return "denied"
  default: return "not-determined"
  }
}

let permission = audioCapturePermission()
// --check-permission: only reports the state, without starting the capture (or triggering the request).
if CommandLine.arguments.contains("--check-permission") {
  emit(["event": "permission", "status": permission])
  exit(0)
}
if permission == "denied" {
  emit(["event": "permission-denied"])
  exit(2)
}

// Mono tap of everything the system plays; macOS mixes the channels down.
// The tap lasts for the whole capture; the aggregate device is recreated when the output changes.
let tapDescription = CATapDescription(monoGlobalTapButExcludeProcesses: [])
tapDescription.uuid = UUID()
tapDescription.name = "Marola"
tapDescription.isPrivate = true
tapDescription.muteBehavior = .unmuted
var tapID = AudioObjectID(kAudioObjectUnknown)
check(AudioHardwareCreateProcessTap(tapDescription, &tapID), "AudioHardwareCreateProcessTap")

// Every state change and the audio block run on this serial queue, not on Core Audio's real-time
// thread: converting, writing to stdout and recreating the aggregate device here causes neither
// audio glitches nor races.
let queue = DispatchQueue(label: "marola.audio-tap")
let stdout = FileHandle.standardOutput
var aggregateID = AudioObjectID(kAudioObjectUnknown)
var outputDevice = AudioDeviceID(kAudioObjectUnknown)
var outputRate: Float64 = 0
var ioProcID: AudioDeviceIOProcID?
var inputFormat: AVAudioFormat!
var converter: AVAudioConverter!

let ioBlock: AudioDeviceIOBlock = { _, inputData, _, _, _ in
  guard let input = AVAudioPCMBuffer(pcmFormat: inputFormat, bufferListNoCopy: inputData, deallocator: nil),
    input.frameLength > 0
  else { return }
  let capacity = AVAudioFrameCount(Double(input.frameLength) * targetFormat.sampleRate / inputFormat.sampleRate) + 64
  guard let output = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: capacity) else { return }
  var delivered = false
  var error: NSError?
  // .noDataNow (rather than .endOfStream) keeps the resampler state between blocks.
  converter.convert(to: output, error: &error) { _, status in
    if delivered {
      status.pointee = .noDataNow
      return nil
    }
    delivered = true
    status.pointee = .haveData
    return input
  }
  if let error {
    emit(["event": "error", "message": "conversion to 16 kHz: \(error.localizedDescription)"])
    return
  }
  guard output.frameLength > 0, let samples = output.floatChannelData?[0] else { return }
  stdout.write(Data(bytes: samples, count: Int(output.frameLength) * MemoryLayout<Float>.size))
}

// Bluetooth headphones change sample rate when an app opens or closes their microphone: during a call
// they drop from 44.1 or 48 kHz to 16 kHz. The aggregate is rebuilt at the new rate, as on an output
// change. This does not use readProperty: headphones that disconnect must not bring the capture down
// (the output change handles them).
var rateAddress = AudioObjectPropertyAddress(
  mSelector: kAudioDevicePropertyNominalSampleRate, mScope: kAudioObjectPropertyScopeGlobal,
  mElement: kAudioObjectPropertyElementMain)
let rateListener: AudioObjectPropertyListenerBlock = { _, _ in
  var rate = outputRate
  var size = UInt32(MemoryLayout<Float64>.size)
  guard AudioObjectGetPropertyData(outputDevice, &rateAddress, 0, nil, &size, &rate) == noErr, rate != outputRate
  else { return }
  emit(["event": "output-changed", "reason": "sample-rate"])
  restartAggregate(after: 0.5)
}

// Headphones that run out of battery change rate and vanish right after, and the default output only
// moves to the speakers a moment later, so rebuilding the aggregate immediately fails. The restart
// waits for macOS to settle and, if the output is still not ready, retries every second without
// exiting. A new change during the wait replaces the previous one.
var restartGeneration = 0
var failedRestarts = 0

func restartAggregate(after delay: Double) {
  restartGeneration += 1
  let generation = restartGeneration
  queue.asyncAfter(deadline: .now() + delay) {
    guard generation == restartGeneration else { return }
    stopAggregate()
    do throws(TapError) {
      try startAggregate()
      failedRestarts = 0
    } catch {
      failedRestarts += 1
      // The first failure and then one in every 30, to keep the log short.
      if failedRestarts == 1 || failedRestarts % 30 == 0 {
        emit(error.event.merging(["event": "retrying", "attempt": failedRestarts]) { $1 })
      }
      restartAggregate(after: 1)
    }
  }
}

// The tap only delivers audio through an aggregate device, which uses the default output as its clock.
func startAggregate() throws(TapError) {
  outputDevice = try readProperty(
    AudioObjectID(kAudioObjectSystemObject), kAudioHardwarePropertyDefaultOutputDevice,
    AudioDeviceID(kAudioObjectUnknown))
  outputRate = try readProperty(outputDevice, kAudioDevicePropertyNominalSampleRate, Float64(0))
  let outputUID = try deviceUID(outputDevice)
  let description: [String: Any] = [
    kAudioAggregateDeviceNameKey: "Marola",
    kAudioAggregateDeviceUIDKey: UUID().uuidString,
    kAudioAggregateDeviceMainSubDeviceKey: outputUID,
    kAudioAggregateDeviceIsPrivateKey: true,
    kAudioAggregateDeviceIsStackedKey: false,
    kAudioAggregateDeviceTapAutoStartKey: true,
    kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: outputUID]],
    kAudioAggregateDeviceTapListKey: [
      [kAudioSubTapDriftCompensationKey: true, kAudioSubTapUIDKey: tapDescription.uuid.uuidString]
    ],
  ]
  try attempt(
    AudioHardwareCreateAggregateDevice(description as CFDictionary, &aggregateID),
    "AudioHardwareCreateAggregateDevice")

  // Blocks arrive at the aggregate's rate, which is the output's (48 kHz, 44.1 kHz, or 16 kHz on Bluetooth
  // headphones in a call), so the converter is rebuilt with each aggregate. The tap format (and the
  // aggregate's input format) keeps reporting 48 kHz while the headphones are in a call; trusting it
  // would make the audio three times too fast and nothing would be recognized.
  var tapFormat = try readProperty(tapID, kAudioTapPropertyFormat, AudioStreamBasicDescription())
  let tapRate = tapFormat.mSampleRate
  tapFormat.mSampleRate = try readProperty(aggregateID, kAudioDevicePropertyNominalSampleRate, Float64(0))
  guard let format = AVAudioFormat(streamDescription: &tapFormat) else {
    throw TapError(message: "unsupported tap format")
  }
  guard let formatConverter = AVAudioConverter(from: format, to: targetFormat) else {
    throw TapError(message: "could not convert \(format) to 16 kHz")
  }
  inputFormat = format
  converter = formatConverter

  try attempt(
    AudioDeviceCreateIOProcIDWithBlock(&ioProcID, aggregateID, queue, ioBlock), "AudioDeviceCreateIOProcIDWithBlock")
  try attempt(AudioDeviceStart(aggregateID, ioProcID), "AudioDeviceStart")
  try attempt(
    AudioObjectAddPropertyListenerBlock(outputDevice, &rateAddress, queue, rateListener), "observe the output sample rate")
  emit([
    "event": "started", "permission": permission, "outputDevice": outputUID, "outputSampleRate": outputRate,
    "tapSampleRate": tapRate, "inputSampleRate": format.sampleRate, "inputChannels": Int(format.channelCount),
  ])
}

func stopAggregate() {
  guard aggregateID != AudioObjectID(kAudioObjectUnknown) else { return }
  AudioObjectRemovePropertyListenerBlock(outputDevice, &rateAddress, queue, rateListener)
  AudioDeviceStop(aggregateID, ioProcID)
  if let ioProcID { AudioDeviceDestroyIOProcID(aggregateID, ioProcID) }
  ioProcID = nil
  AudioHardwareDestroyAggregateDevice(aggregateID)
  aggregateID = AudioObjectID(kAudioObjectUnknown)
}

queue.sync {
  do throws(TapError) { try startAggregate() } catch { fail(error) }
}

// Changing the output (connecting Bluetooth headphones, for example) would leave the aggregate
// device tied to the old output, which may disappear. Recreate it with the new one.
var outputAddress = AudioObjectPropertyAddress(
  mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal,
  mElement: kAudioObjectPropertyElementMain)
check(
  AudioObjectAddPropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &outputAddress, queue) { _, _ in
    emit(["event": "output-changed"])
    restartAggregate(after: 0.5)
  }, "observe the default audio output")

func shutdown() -> Never {
  // AudioDeviceStop can hang waiting for the IOProc, which waits for this same queue. If it does, exit
  // anyway: the tap and the aggregate go away with the process.
  DispatchQueue.global().asyncAfter(deadline: .now() + 1) { _exit(0) }
  queue.sync { stopAggregate() }
  AudioHardwareDestroyProcessTap(tapID)
  emit(["event": "stopped"])
  exit(0)
}

var sources: [DispatchSourceProtocol] = []
for sig in [SIGTERM, SIGINT] {
  signal(sig, SIG_IGN)
  let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
  source.setEventHandler { shutdown() }
  source.resume()
  sources.append(source)
}
// A closed stdin means the app is gone; exit with it.
let stdinSource = DispatchSource.makeReadSource(fileDescriptor: STDIN_FILENO, queue: .main)
stdinSource.setEventHandler {
  var buffer = [UInt8](repeating: 0, count: 256)
  if read(STDIN_FILENO, &buffer, buffer.count) <= 0 { shutdown() }
}
stdinSource.resume()
sources.append(stdinSource)

dispatchMain()

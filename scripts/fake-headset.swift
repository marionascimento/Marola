// Test "headset" for npm run check:headset: an aggregate device with the Mac's speakers and microphone that
// becomes the default output and input, like a Bluetooth headset connecting. After N seconds it changes its
// sample rate and vanishes right after, like a headset running out of battery (the capturer sees the rate
// change and rebuilds the capture on a device that no longer exists), and macOS goes back to the Mac's
// speakers and microphone.
// Usage: swift scripts/fake-headset.swift [seconds]
import CoreAudio
import Foundation

func say(_ text: String) {
  print(text)
  fflush(stdout)
}

func defaultDevice(_ selector: AudioObjectPropertySelector) -> AudioDeviceID {
  var address = AudioObjectPropertyAddress(
    mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
  var device = AudioDeviceID(0)
  var size = UInt32(MemoryLayout<AudioDeviceID>.size)
  AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &device)
  return device
}

func setDefault(_ selector: AudioObjectPropertySelector, _ device: AudioDeviceID) {
  var address = AudioObjectPropertyAddress(
    mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
  var value = device
  AudioObjectSetPropertyData(
    AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, UInt32(MemoryLayout<AudioDeviceID>.size), &value)
}

var rateAddress = AudioObjectPropertyAddress(
  mSelector: kAudioDevicePropertyNominalSampleRate, mScope: kAudioObjectPropertyScopeGlobal,
  mElement: kAudioObjectPropertyElementMain)

func sampleRate(_ device: AudioDeviceID) -> Float64 {
  var rate = Float64(0)
  var size = UInt32(MemoryLayout<Float64>.size)
  AudioObjectGetPropertyData(device, &rateAddress, 0, nil, &size, &rate)
  return rate
}

func setSampleRate(_ device: AudioDeviceID, _ rate: Float64) {
  var value = rate
  AudioObjectSetPropertyData(device, &rateAddress, 0, nil, UInt32(MemoryLayout<Float64>.size), &value)
}

func deviceUID(_ device: AudioDeviceID) -> String {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioDevicePropertyDeviceUID, mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain)
  var uid: Unmanaged<CFString>?
  var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  AudioObjectGetPropertyData(device, &address, 0, nil, &size, &uid)
  return uid!.takeRetainedValue() as String
}

let seconds = Double(CommandLine.arguments.dropFirst().first ?? "5") ?? 5
let speakers = defaultDevice(kAudioHardwarePropertyDefaultOutputDevice)
let microphone = defaultDevice(kAudioHardwarePropertyDefaultInputDevice)
// The aggregate takes the speakers and the microphone to its own rate; at the end they get theirs back.
let speakersRate = sampleRate(speakers)
let microphoneRate = sampleRate(microphone)
let description: [String: Any] = [
  kAudioAggregateDeviceNameKey: "Marola test headset",
  kAudioAggregateDeviceUIDKey: "marola-test-headset-\(UUID().uuidString)",
  kAudioAggregateDeviceMainSubDeviceKey: deviceUID(speakers),
  kAudioAggregateDeviceIsPrivateKey: false,
  kAudioAggregateDeviceIsStackedKey: false,
  kAudioAggregateDeviceSubDeviceListKey: [
    [kAudioSubDeviceUIDKey: deviceUID(speakers)], [kAudioSubDeviceUIDKey: deviceUID(microphone)],
  ],
]
var headset = AudioObjectID(0)
guard AudioHardwareCreateAggregateDevice(description as CFDictionary, &headset) == noErr else {
  say("error: could not create the test headset")
  exit(1)
}
// Even if the test is interrupted, the headset vanishes with the process (and the default comes back).
for sig in [SIGINT, SIGTERM] {
  signal(sig) { _ in
    AudioHardwareDestroyAggregateDevice(headset)
    exit(1)
  }
}
Thread.sleep(forTimeInterval: 0.5)
setDefault(kAudioHardwarePropertyDefaultOutputDevice, headset)
setDefault(kAudioHardwarePropertyDefaultInputDevice, headset)
say("connected")
Thread.sleep(forTimeInterval: seconds)
setSampleRate(headset, sampleRate(headset) == 48000 ? 44100 : 48000)
Thread.sleep(forTimeInterval: 0.02)
AudioHardwareDestroyAggregateDevice(headset)
// macOS normally goes back by itself; make sure, so the Mac is not left without sound.
Thread.sleep(forTimeInterval: 0.5)
if defaultDevice(kAudioHardwarePropertyDefaultOutputDevice) != speakers {
  setDefault(kAudioHardwarePropertyDefaultOutputDevice, speakers)
}
if defaultDevice(kAudioHardwarePropertyDefaultInputDevice) != microphone {
  setDefault(kAudioHardwarePropertyDefaultInputDevice, microphone)
}
setSampleRate(speakers, speakersRate)
setSampleRate(microphone, microphoneRate)
say("disconnected")

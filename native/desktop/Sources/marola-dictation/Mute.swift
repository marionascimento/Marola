// Mutes the Mac's audio output during dictation and restores it afterwards. If the output was already
// muted, it is left alone.
import CoreAudio

var mutedDevice: AudioDeviceID?

func defaultOutputDevice() -> AudioDeviceID? {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain)
  var device = AudioDeviceID(0)
  var size = UInt32(MemoryLayout<AudioDeviceID>.size)
  guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &device) == noErr,
    device != 0
  else { return nil }
  return device
}

func setMuted(_ on: Bool) {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioDevicePropertyMute, mScope: kAudioDevicePropertyScopeOutput, mElement: kAudioObjectPropertyElementMain)
  let size = UInt32(MemoryLayout<UInt32>.size)
  if on {
    guard mutedDevice == nil, let device = defaultOutputDevice(), AudioObjectHasProperty(device, &address) else { return }
    var settable: DarwinBoolean = false
    guard AudioObjectIsPropertySettable(device, &address, &settable) == noErr, settable.boolValue else { return }
    var current: UInt32 = 0
    var currentSize = size
    guard AudioObjectGetPropertyData(device, &address, 0, nil, &currentSize, &current) == noErr, current == 0 else { return }
    var muted: UInt32 = 1
    if AudioObjectSetPropertyData(device, &address, 0, nil, size, &muted) == noErr { mutedDevice = device }
  } else {
    guard let device = mutedDevice else { return }
    mutedDevice = nil
    var unmuted: UInt32 = 0
    AudioObjectSetPropertyData(device, &address, 0, nil, size, &unmuted)
  }
}

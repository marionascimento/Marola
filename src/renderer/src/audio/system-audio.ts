import { tapStream, type Capture } from './capture'

// Page of the hidden window that captures what the computer plays on Windows
// (src/main/platform/windows/system-audio.ts). The main process calls openSystemAudio, at the start and
// whenever the capture has to be opened again.
declare global {
  interface Window {
    openSystemAudio(): Promise<string | null>
  }
}

let capture: Capture | null = null
let output: string | undefined

// Returns the error, or null when it opened.
async function openSystemAudio(): Promise<string | null> {
  capture?.stop()
  capture = null
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 1 }, audio: true })
    capture = await tapStream(stream, (samples) => window.marola.sendSystemAudio(samples))
    stream.getAudioTracks()[0].addEventListener('ended', () => window.marola.systemAudioEnded('the capture ended'))
    output = await defaultOutput()
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

async function defaultOutput(): Promise<string | undefined> {
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices.find((device) => device.kind === 'audiooutput' && device.deviceId === 'default')?.groupId
}

export function serveSystemAudio(): void {
  window.openSystemAudio = openSystemAudio
  // The capture stays on the output that was the default when it opened: a headset connected in the middle of
  // the call would leave it silent.
  navigator.mediaDevices.addEventListener('devicechange', () => {
    void defaultOutput().then((current) => {
      if (capture && current !== output) window.marola.systemAudioEnded('the default output changed')
    })
  })
}

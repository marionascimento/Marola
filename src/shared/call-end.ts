// End of the call during the recording: some call app had the microphone (Meet in Chrome, Teams,
// Zoom) and now none does. Waits a little to confirm (the app may only be switching microphones),
// announces the countdown and then stops. If the call takes the microphone again, the countdown is
// canceled and `onReturn` tells the main process, which checks whether it is the same call or
// another one (leaving one and joining the next also releases and takes the microphone). A
// recording without a call app (in-person meeting) never stops by itself. When `stops` returns
// false (automatic stop turned off) there is no countdown and no stop, but the call leaving and
// returning still triggers `onReturn`: call switches are detected whenever a meeting is being
// recorded.
export interface CallEndOptions {
  confirmMs: number
  countdownMs: number
  // Whether the call leaving counts down and stops the recording; read each time it leaves. Always,
  // when omitted.
  stops?(): boolean
  // The countdown started; the recording stops at `stopAt` (Date.now()).
  onCountdown(stopAt: number): void
  onCancel(): void
  onStop(): void
  // A call app took the microphone again after releasing it at `leftAt` (Date.now()), before the
  // recording stopped.
  onReturn?(leftAt: number): void
}

type Timer = ReturnType<typeof setTimeout>

export class CallEnd {
  private sawCall = false
  private confirmTimer: Timer | null = null
  private stopTimer: Timer | null = null
  // When the call released the microphone, while nobody has taken it back.
  private leftAt: number | null = null

  constructor(private readonly options: CallEndOptions) {}

  // Start of the recording, with the call apps that already have the microphone.
  begin(apps: readonly unknown[]): void {
    this.end()
    this.sawCall = apps.length > 0
  }

  update(apps: readonly unknown[]): void {
    if (apps.length > 0) {
      const leftAt = this.leftAt
      this.sawCall = true
      this.leftAt = null
      this.cancel()
      if (leftAt !== null) this.options.onReturn?.(leftAt)
      return
    }
    // Already left (and is confirming, counting down or, without the automatic stop, waiting for
    // the return).
    if (!this.sawCall || this.leftAt !== null) return
    this.leftAt = Date.now()
    if (this.options.stops?.() === false) return
    this.confirmTimer = setTimeout(() => {
      this.confirmTimer = null
      this.stopTimer = setTimeout(() => {
        this.stopTimer = null
        this.sawCall = false
        this.leftAt = null
        this.options.onStop()
      }, this.options.countdownMs)
      this.options.onCountdown(Date.now() + this.options.countdownMs)
    }, this.options.confirmMs)
  }

  // "Keep recording": do not stop for this call. If another call opens the microphone later, its
  // end counts again.
  keep(): void {
    this.sawCall = false
    this.leftAt = null
    this.cancel()
  }

  // Automatic stop turned off in the middle of the recording: the countdown in progress goes away
  // without `onCancel` (whoever turned it off updates the screen), and the return of the call still
  // triggers `onReturn`.
  stopCounting(): void {
    if (this.confirmTimer) clearTimeout(this.confirmTimer)
    if (this.stopTimer) clearTimeout(this.stopTimer)
    this.confirmTimer = null
    this.stopTimer = null
  }

  // The recording stopped.
  end(): void {
    this.stopCounting()
    this.sawCall = false
    this.leftAt = null
  }

  private cancel(): void {
    if (this.confirmTimer) clearTimeout(this.confirmTimer)
    this.confirmTimer = null
    if (!this.stopTimer) return
    clearTimeout(this.stopTimer)
    this.stopTimer = null
    this.options.onCancel()
  }
}

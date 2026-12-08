let ctx: AudioContext | null = null

/**
 * Browsers keep sound muted until the user taps something. Call this from a tap
 * (e.g. the Camera button) so beeps from the camera scanner, which come without a tap, are heard.
 */
export function unlockAudio() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  } catch {
    /* audio not available */
  }
}

// the first tap anywhere in the app unlocks sound
if (typeof window !== 'undefined') {
  const once = () => {
    unlockAudio()
    window.removeEventListener('pointerdown', once)
    window.removeEventListener('keydown', once)
  }
  window.addEventListener('pointerdown', once)
  window.addEventListener('keydown', once)
}

/** Short audio feedback after a scan: high tone = added, low tone = not found. */
export function beep(ok: boolean) {
  try {
    ctx ??= new AudioContext()
    const play = () => {
      const c = ctx!
      const osc = c.createOscillator()
      const gain = c.createGain()
      // ~2.7 kHz is where small tablet/phone speakers are loudest (like a shop scanner beep)
      osc.frequency.value = ok ? 2700 : 400
      osc.type = 'square'
      gain.gain.value = 0.7 // loud (was 0.15)
      osc.connect(gain)
      gain.connect(c.destination)
      osc.start()
      osc.stop(c.currentTime + (ok ? 0.15 : 0.4))
    }
    if (ctx.state === 'suspended') ctx.resume().then(play, () => {})
    else play()
  } catch {
    /* audio not available – ignore */
  }
}

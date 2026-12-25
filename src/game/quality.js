// How much detail to draw. The game watches its own speed and steps this down on slower
// devices (fewer pixels first, then no shadows), so play stays smooth everywhere.
const STEPS = [[2, true], [1.5, true], [1, true], [1, false], [0.75, false]]
const read = () => { try { return Number(localStorage.getItem('myverse-quality')) || 0 } catch { return 0 } }
export const quality = { level: 0, ratio: 2, shadows: true }

export function setQuality(level) {
  quality.level = Math.min(STEPS.length - 1, Math.max(0, Math.round(level)))
  ;[quality.ratio, quality.shadows] = STEPS[quality.level]
  try { localStorage.setItem('myverse-quality', quality.level) } catch { /* private browsing: just not remembered */ }
}
// Adding ?quality=0 (best) to ?quality=4 (fastest) to the address holds one level, for testing.
const pinned = /[?&]quality=([0-4])/.exec(location.search)
setQuality(pinned ? Number(pinned[1]) : read())

// Call once per frame with the real time since the last one. Returns true when the level changed.
let frames = 0, span = 0, settle = 2, good = 0, raised = false
export const settleQuality = (seconds = 1.5) => { settle = seconds; frames = span = 0 }
export function watchSpeed(dt, stats) {
  if (pinned || dt > 0.5) return false // held for a test, or the tab was in the background
  if (settle > 0) { settle -= dt; return false }
  frames++
  span += dt
  if (frames < 45) return false
  const ms = stats.ms = span / frames * 1000, before = quality.level
  frames = span = 0
  if (ms > 30) { setQuality(before + 1); good = 0 } else if (ms > 19) good = 0
  // Tries the next level up once, after a long smooth spell. If that is too much it comes back down and stays.
  else if (before > 0 && !raised && ++good >= 12) { raised = true; good = 0; setQuality(before - 1) }
  return quality.level !== before
}

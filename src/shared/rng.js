// Deterministic randomness: the same id always produces the same star, planet or name,
// so the "unknown" universe is identical for everyone without storing any of it.
export function hash(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  return h >>> 0
}

export function rng(seed) {
  let a = typeof seed === 'string' ? hash(seed) : seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const pick = (r, list) => list[Math.floor(r() * list.length)]
export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))

import { clamp } from '../shared/rng.js'

export const starTemp = (ci) => 4600 * (1 / (0.92 * ci + 1.7) + 1 / (0.92 * ci + 0.62))

// Black-body colour (Tanner Helland's fit), 0-1 rgb, slightly saturated so children can see it.
export function tempColour(t) {
  const k = clamp(t, 1500, 30000) / 100
  const r = k <= 66 ? 255 : 329.7 * (k - 60) ** -0.1332
  const g = k <= 66 ? 99.47 * Math.log(k) - 161.12 : 288.12 * (k - 60) ** -0.0755
  const b = k >= 66 ? 255 : k <= 19 ? 0 : 138.52 * Math.log(k - 10) - 305.04
  const c = [r, g, b].map((v) => clamp(v / 255))
  const mean = (c[0] + c[1] + c[2]) / 3
  return c.map((v) => clamp(mean + (v - mean) * 1.35))
}

export function starKind(temp) {
  if (temp > 10000) return 'Blue star'
  if (temp > 7300) return 'White star'
  if (temp > 5300) return 'Yellow star'
  if (temp > 3900) return 'Orange star'
  return 'Red star'
}

import { inApp, tellApp } from './app.js'
// Nova's face, drawn to match the robot scientist: two round LED eyes in a dark visor on an
// orange head, with lab goggles pushed up on the forehead.
const EYES = {
  happy: ['M-15 5Q0 -15 15 5', 'M-15 5Q0 -15 15 5'],
  love: ['M0 13C-24 -3 -11 -17 0 -6C11 -17 24 -3 0 13Z', 'M0 13C-24 -3 -11 -17 0 -6C11 -17 24 -3 0 13Z'],
  sleepy: ['M-14 2Q0 9 14 2', 'M-14 2Q0 9 14 2'],
  curious: ['c14', 'c10'], wow: ['c16', 'c16'], think: ['c9', 'c9'],
}
const COLOUR = { happy: '#ffc933', curious: '#53e0cc', wow: '#fff1a8', love: '#ff8f9c', think: '#9db8ff', sleepy: '#c79a63' }
const shape = (d, x, y, c, filled) => (d[0] === 'c'
  ? `<circle cx="${x}" cy="${y}" r="${d.slice(1)}" fill="${c}"/><circle cx="${x + 4}" cy="${y - 4}" r="3" fill="#fff"/>`
  : `<path transform="translate(${x} ${y})" d="${d}" fill="${filled ? c : 'none'}" stroke="${c}" stroke-width="${filled ? 0 : 7}" stroke-linecap="round"/>`)

export function drawFace(el, mood = 'happy') {
  if (!EYES[mood]) mood = 'happy'
  const [l, r] = EYES[mood], c = COLOUR[mood], y = mood === 'think' ? 58 : 66
  el.innerHTML = `<svg viewBox="0 0 160 140" aria-hidden="true">
    <path d="M80 26V10" stroke="#241a2e" stroke-width="6"/><circle cx="80" cy="10" r="9" fill="${c}"/>
    <rect x="2" y="54" width="20" height="36" rx="9" fill="#d13a1f"/><rect x="138" y="54" width="20" height="36" rx="9" fill="#d13a1f"/>
    <rect x="12" y="24" width="136" height="108" rx="50" fill="#ff5a36"/>
    <path d="M30 52Q42 32 66 31" fill="none" stroke="#ff9a7d" stroke-width="7" stroke-linecap="round"/>
    <rect x="26" y="40" width="108" height="66" rx="33" fill="#241a2e"/>
    <path d="M20 46Q80 6 140 46" fill="none" stroke="#3b3047" stroke-width="6" stroke-linecap="round"/>
    <circle cx="60" cy="27" r="14" fill="#bfeef2" stroke="#3b3047" stroke-width="5"/><circle cx="100" cy="27" r="14" fill="#bfeef2" stroke="#3b3047" stroke-width="5"/>
    <path d="M52 24Q56 18 63 19M92 24Q96 18 103 19" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
    <g class="eyes">${shape(l, 57, y + 6, c, mood === 'love')}${shape(r, 103, y + 6, c, mood === 'love')}</g>
    <path d="M66 117Q80 ${mood === 'sleepy' ? 118 : 126} 94 117" fill="none" stroke="#8f2410" stroke-width="5" stroke-linecap="round"/></svg>`
}

export function speak(text) {
  // The app speaks with the device's own voice: a page inside an app is often not allowed one.
  if (inApp()) return tellApp({ t: 'say', text: text || '' })
  const s = globalThis.speechSynthesis
  if (!s) return
  s.cancel()
  if (!text) return
  const u = new SpeechSynthesisUtterance(text)
  u.pitch = 1.4
  u.rate = 0.95
  u.lang = 'en'
  s.speak(u)
}

import { createKeeper } from './lock.js'

// The grown-up PIN for a browser without a base station. It keeps children out of the settings. It is not
// strong security: whoever can use this browser's own tools can change or clear what it stores.
export const PIN_KEY = 'myverse-v1-pin'
const ROUNDS = 600000
const text = (bytes) => btoa(String.fromCharCode(...bytes))
const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

async function scramble(pin, salt, rounds) {
  const { subtle } = globalThis.crypto // browsers offer it on https and localhost only
  const key = await subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256))
}
// Looks at every byte, so the time it takes tells nothing.
const same = (a, b) => a.length === b.length && a.reduce((d, x, i) => d | (x ^ b[i]), 0) === 0

export function browserKeeper(now = Date.now) {
  return createKeeper({
    now,
    // Browsers offer locks on https and localhost only, as with scrambling.
    hold: (f) => (globalThis.navigator?.locks ? navigator.locks.request(PIN_KEY, f) : f()),
    load() {
      try {
        const saved = localStorage.getItem(PIN_KEY)
        if (saved === null) return null
        const r = JSON.parse(saved)
        return typeof r?.hash === 'string' && typeof r.salt === 'string' && Number.isInteger(r.rounds) ? r : undefined
      } catch { return undefined }
    },
    async store(record) {
      if (record) localStorage.setItem(PIN_KEY, JSON.stringify(record))
      else localStorage.removeItem(PIN_KEY)
    },
    async make(pin) {
      const salt = globalThis.crypto.getRandomValues(new Uint8Array(16))
      return { salt: text(salt), rounds: ROUNDS, hash: text(await scramble(pin, salt, ROUNDS)), tries: 0 }
    },
    check: async (pin, r) => same(await scramble(pin, bytes(r.salt), r.rounds), bytes(r.hash)),
  })
}

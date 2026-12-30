// Lets a phone or tablet keep the game like an app. Browsers only allow this on a safe address
// (https, or this same machine), and never inside another page, so anywhere else it does nothing.
export const canKeep = (w) => !!w.navigator && 'serviceWorker' in w.navigator && w.isSecureContext === true && w.top === w
// What a first visit must keep even if it has not been asked for yet: both pages, the star map,
// and the planet pictures. The pages' own script and style files are found by the keeper.
const START = ['./', 'index.html', 'companion.html', 'manifest.webmanifest', 'data/meta.json', 'data/named.json', 'data/stars.bin',
  ...['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'ring'].map((n) => `planets/${n}.webp`)]
// The page, both of its doors, and every file it has loaded from its own address so far.
export function loaded(w) {
  const base = w.document.baseURI, own = new URL(base).origin
  const files = (w.performance?.getEntriesByType?.('resource') ?? []).map((r) => r.name).filter((u) => { try { return new URL(u).origin === own } catch { return false } })
  return [...new Set([base, ...START.map((f) => new URL(f, base).href), ...files])]
}
export function keepAsApp(w = globalThis) {
  if (!canKeep(w)) return false
  w.addEventListener('load', async () => {
    try {
      await w.navigator.serviceWorker.register(new URL('./sw.js', w.document.baseURI))
      // This page and its files were fetched before the keeper was there. Tell it what they were.
      const ready = await w.navigator.serviceWorker.ready
      ready.active?.postMessage({ keep: loaded(w) })
    } catch { /* no keeping here: the game plays on as a normal page */ }
  })
  return true
}

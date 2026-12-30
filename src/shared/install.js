// Lets a phone or tablet keep the game like an app. Browsers only allow this on a safe address
// (https, or this same machine), and never inside another page, so anywhere else it does nothing.
export const canKeep = (w) => !!w.navigator && 'serviceWorker' in w.navigator && w.isSecureContext === true && w.top === w
export function keepAsApp(w = globalThis) {
  if (!canKeep(w)) return false
  w.addEventListener('load', () => { w.navigator.serviceWorker.register(new URL('./sw.js', w.document.baseURI)).catch(() => {}) })
  return true
}

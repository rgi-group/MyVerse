// What the page needs when it runs inside the phone and tablet app with no base station.
// The app keeps the adventure in its own storage, which the device does not clear the way it can
// clear a web page's, and it passes news between the game and the grown-up screen, which are two
// separate pages there.
const OURS = /^myverse-/
const MISSED = 'myverse-app-missed'
export function bridge(w = globalThis) {
  const app = w.ReactNativeWebView, store = w.localStorage
  if (!app || !store || w.myverseApp) return false
  const post = (m) => { try { app.postMessage(JSON.stringify(m)) } catch { /* the app is closing */ } }
  const proto = Object.getPrototypeOf(store), set = proto.setItem, del = proto.removeItem

  // Saves the app could not keep are noted here, in the page's own storage, until the app has them.
  // For those the page's copy is the newer one, so the app's older copy must not replace it.
  const relayed = (k) => OURS.test(k) && k !== MISSED
  const missed = new Set()
  try { for (const k of JSON.parse(store.getItem(MISSED)) ?? []) missed.add(String(k)) } catch { /* none noted */ }
  const noteMissed = () => { try { missed.size ? set.call(store, MISSED, JSON.stringify([...missed])) : del.call(store, MISSED) } catch { /* then the app's copy counts next time */ } }

  // The adventure the app has kept. It comes with the page; the older way is tried too.
  let given
  try { const j = app.injectedObjectJson?.(); given = (typeof j === 'string' ? JSON.parse(j) : j)?.saved } catch { /* the older way then */ }
  given ??= w.MYVERSE_SAVED
  // blind: the kept adventure did not arrive, or did not fit in the page. What this page then
  // holds may be old, so nothing it saves is sent to the app, and the app is asked to start it again.
  let blind = !given || typeof given !== 'object'
  if (!blind) {
    for (const [k, v] of Object.entries(given)) {
      if (missed.has(k)) continue
      try { set.call(store, k, v) } catch { blind = true }
    }
  }
  if (!blind) {
    // What only the page has, and what the app missed, is sent on.
    try {
      const keys = []
      for (let i = 0; i < store.length; i++) keys.push(store.key(i))
      for (const k of keys) if (relayed(k) && (!(k in given) || missed.has(k))) post({ t: 'save', k, v: store.getItem(k) })
      for (const k of missed) if (store.getItem(k) === null) post({ t: 'save', k, v: null })
    } catch { /* nothing to send on */ }
  }

  proto.setItem = function (k, v) {
    set.call(this, k, v)
    if (this === store && relayed(String(k)) && !blind) post({ t: 'save', k: String(k), v: String(v) })
  }
  proto.removeItem = function (k) {
    del.call(this, k)
    if (this === store && relayed(String(k)) && !blind) post({ t: 'save', k: String(k), v: null })
  }

  // The two pages cannot hear each other directly, so the app carries what one says to the other.
  const open = new Set()
  w.BroadcastChannel = class {
    constructor(name) { this.name = String(name); this.onmessage = null; open.add(this) }
    postMessage(data) { if (open.has(this)) post({ t: 'cast', name: this.name, data }) }
    close() { open.delete(this) }
  }
  // Each page then works as two browser tabs without locks do, which link.js already allows for.
  try { Object.defineProperty(w.navigator, 'locks', { value: undefined, configurable: true }) } catch { /* it stays */ }

  w.myverseApp = {
    // The other page saved this.
    put(k, v) {
      try { v === null ? del.call(store, k) : set.call(store, k, v) } catch { return }
      try { w.dispatchEvent(new w.StorageEvent('storage', { key: k, newValue: v })) } catch { /* it is read at the next change */ }
    },
    // The other page said this.
    hear(name, data) { for (const c of [...open]) if (c.name === name) c.onmessage?.({ data }) },
    // The app could not keep this save yet, or now has.
    missed(k) { missed.add(k); noteMissed() },
    kept(k) { if (missed.delete(k)) noteMissed() },
  }
  // From here on the page hears what the other page saves. The app sends what was saved meanwhile.
  post(blind ? { t: 'norestore' } : { t: 'ready' })
  return true
}

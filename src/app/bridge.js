// What the page needs when it runs inside the phone and tablet app with no base station.
// The app keeps the adventure in its own storage, which the device does not clear the way it can
// clear a web page's, and it passes news between the game and the grown-up screen, which are two
// separate pages there.
const OURS = /^myverse-/
export function bridge(w = globalThis) {
  const app = w.ReactNativeWebView, store = w.localStorage
  if (!app || !store || w.myverseApp) return false
  const post = (m) => { try { app.postMessage(JSON.stringify(m)) } catch { /* the app is closing */ } }
  const proto = Object.getPrototypeOf(store), set = proto.setItem, del = proto.removeItem

  // The app's copy is the one that counts. What only the page has (a save the app missed) is sent on.
  const saved = w.MYVERSE_SAVED ?? {}
  for (const [k, v] of Object.entries(saved)) try { set.call(store, k, v) } catch { /* full: the page says so itself */ }
  try {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i)
      if (OURS.test(k) && !(k in saved)) post({ t: 'save', k, v: store.getItem(k) })
    }
  } catch { /* nothing to send on */ }

  proto.setItem = function (k, v) {
    set.call(this, k, v)
    if (this === store && OURS.test(k)) post({ t: 'save', k: String(k), v: String(v) })
  }
  proto.removeItem = function (k) {
    del.call(this, k)
    if (this === store && OURS.test(k)) post({ t: 'save', k: String(k), v: null })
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
  }
  return true
}

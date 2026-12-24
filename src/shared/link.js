import { Universe } from './universe.js'

const KEY = 'myverse-v1'

// One connection for the game and the companion app. If a base station (the Pi) answers,
// it owns the universe. If not, this browser keeps its own copy and everything still works.
export function connect(onMessage) {
  let ws = null, local = null, everOnline = false, stopped = false, tabs = null, unsaved = false

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null } }

  function goLocal() {
    if (local || everOnline) return
    local = new Universe(load())
    // Other tabs (say, the companion) hear every change made here, and the reverse.
    try { tabs = new BroadcastChannel(KEY); tabs.onmessage = (e) => onMessage(e.data) } catch { /* one tab only */ }
    onMessage({ t: 'link', online: false, local: true })
    onMessage(local.snapshot())
  }
  function dial() {
    if (stopped) return
    try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`) } catch { return goLocal() }
    const mine = ws
    ws.onopen = () => {
      if (local) return mine.close()
      everOnline = true
      onMessage({ t: 'link', online: true, local: false })
    }
    ws.onmessage = (e) => { if (!local) onMessage(JSON.parse(e.data)) }
    ws.onclose = () => {
      if (!everOnline) return goLocal()
      onMessage({ t: 'link', online: false, local: false })
      setTimeout(dial, 2000)
    }
  }
  if (location.host) {
    dial()
    setTimeout(() => { if (!everOnline) goLocal() }, 2500)
  } else goLocal()

  function change(msg) {
    // Start from the saved copy: another tab may have changed it since our last message.
    // Not while a save is failing, though: then this tab's copy is the newer one.
    const saved = unsaved ? null : load()
    if (saved) local = new Universe(saved)
    // Copies, so the game never holds live references into the universe.
    const out = structuredClone(local.handle(msg))
    if (!out.length && msg.t !== 'active') return
    const failing = unsaved
    try { localStorage.setItem(KEY, JSON.stringify(local.state)); unsaved = false } catch { unsaved = true }
    if (failing !== unsaved) out.push({ t: 'saved', ok: !unsaved })
    for (const m of out) { tabs?.postMessage(m); onMessage(m) }
  }

  return {
    send(msg) {
      if (local) {
        // Browsers offer locks on https and localhost only. Elsewhere two tabs could, rarely, clash.
        if (globalThis.navigator?.locks) navigator.locks.request(KEY, () => { if (!stopped) change(msg) })
        else change(msg)
      } else if (ws?.readyState === 1) ws.send(JSON.stringify(msg))
    },
    stop() { stopped = true; ws?.close(); tabs?.close() },
  }
}

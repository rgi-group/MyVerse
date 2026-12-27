import { Universe } from './universe.js'

const KEY = 'myverse-v1'

// One connection for the game and the companion app. If a base station (the Pi) answers,
// it owns the universe. If not, this browser keeps its own copy and everything still works.
export function connect(onMessage) {
  let ws = null, local = null, everOnline = false, stopped = false, tabs = null
  let seen = null // the saved text our copy is based on
  let unsaved = [] // what happened here since saving began to fail: [message, time]

  const read = () => { try { return localStorage.getItem(KEY) } catch { return null } }
  const parse = (text) => { try { return JSON.parse(text) } catch { return null } }

  function goLocal() {
    if (local || everOnline) return
    seen = read()
    local = new Universe(parse(seen))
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

  // Another tab has saved since: start from its copy, and redo what we could not save, but
  // never at the cost of its newer work. What is not redone is forgotten, not tried again later.
  function adopt(text) {
    const was = new Universe(parse(seen)).state.settings
    seen = text
    local = new Universe(parse(text))
    const is = { ...local.state.settings }
    unsaved = unsaved.flatMap(([m, at]) => {
      // Erasing was meant for what was there then, not for what is there now.
      if (m.t === 'reset' || m.t === 'unbuild') return []
      // A setting the other tab changed stays as it set it.
      if (m.t === 'settings') m = Object.fromEntries(Object.entries(m).filter(([k]) => was[k] === is[k]))
      // No answer means it no longer fits, except for these two, which can count without one.
      return local.handle(m, at).length || m.t === 'event' || m.t === 'active' ? [[m, at]] : []
    })
  }

  function change(msg) {
    const now = Date.now(), text = read(), news = [], failing = unsaved.length > 0
    if (text && text !== seen) {
      adopt(text)
      if (failing) news.push(local.snapshot())
    }
    // Copies, so the game never holds live references into the universe.
    const out = structuredClone([...news, ...local.handle(msg, now)])
    if (!out.length && msg.t !== 'active') return
    try {
      const next = JSON.stringify(local.state)
      localStorage.setItem(KEY, next)
      seen = next
      unsaved = []
    } catch { unsaved.push([msg, now]) }
    if (failing !== unsaved.length > 0) out.push({ t: 'saved', ok: failing })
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

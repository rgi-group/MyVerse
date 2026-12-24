import { Universe } from './universe.js'

const KEY = 'myverse-v1'

// One connection for the game and the companion app. If a base station (the Pi) answers,
// it owns the universe. If not, this browser keeps its own copy and everything still works.
export function connect(onMessage) {
  let ws = null, local = null, everOnline = false, stopped = false

  function goLocal() {
    if (local || everOnline) return
    let saved = null
    try { saved = JSON.parse(localStorage.getItem(KEY)) } catch { /* private mode or damaged */ }
    local = new Universe(saved)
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

  return {
    send(msg) {
      if (local) {
        const out = local.handle(msg)
        if (out.length) try { localStorage.setItem(KEY, JSON.stringify(local.state)) } catch { /* play on without saving */ }
        // Copies, so the game never holds live references into the universe.
        for (const m of out) onMessage(structuredClone(m))
      } else if (ws?.readyState === 1) ws.send(JSON.stringify(msg))
    },
    stop() { stopped = true; ws?.close() },
  }
}

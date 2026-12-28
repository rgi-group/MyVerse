import { Universe } from './universe.js'

const KEY = 'myverse-v1'
const SWITCHES = ['voice', 'motion', 'roam']
// What the grown-up had switched off cannot be known when the save cannot be read, so nothing starts switched on.
const UNKNOWN = { version: 1, settings: { voice: false, motion: false } }

// One connection for the game and the companion app. If a base station (the Pi) answers,
// it owns the universe. If not, this browser keeps its own copy and everything still works.
export function connect(onMessage) {
  let ws = null, local = null, everOnline = false, stopped = false, tabs = null
  let seen = null // the saved text our copy is based on
  let unsaved = [] // what happened here since saving began to fail: [message, time]
  const withheld = new Set() // switched on here, but not saved yet, so not told to anyone

  // null when nothing was saved yet, undefined when the browser will not say.
  const read = () => { try { return localStorage.getItem(KEY) } catch { return undefined } }
  const parse = (text) => { try { return text === null ? null : JSON.parse(text) } catch { return UNKNOWN } }

  // shown: the adventure on this screen. It can be another tab's start over that is not saved yet.
  let shown
  const tell = (m) => { if (m.t === 'state') shown = m.run; onMessage(m) }
  const ahead = () => shown !== undefined && shown !== local.run

  // Whether another tab could save says nothing about what still waits here, so then our own warning stays.
  // Nor does a save of another adventure than the one on this screen save a start over shown here.
  const hear = (m) => {
    if (m.t !== 'saved') return tell(m)
    if (unsaved.length) return
    tell(m.run !== undefined && shown !== undefined && m.run !== shown ? { ...m, erasing: true } : m)
  }

  function goLocal() {
    if (local || everOnline) return
    seen = read()
    local = new Universe(parse(seen))
    // Other tabs (say, the companion) hear every change made here, and the reverse.
    try { tabs = new BroadcastChannel(KEY); tabs.onmessage = (e) => hear(e.data) } catch { /* one tab only */ }
    tell({ t: 'link', online: false, local: true })
    tell(local.snapshot())
  }
  function dial() {
    if (stopped) return
    try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`) } catch { return goLocal() }
    const mine = ws
    ws.onopen = () => {
      if (local) return mine.close()
      everOnline = true
      tell({ t: 'link', online: true, local: false })
    }
    ws.onmessage = (e) => { if (!local) tell(JSON.parse(e.data)) }
    ws.onclose = () => {
      if (!everOnline) return goLocal()
      tell({ t: 'link', online: false, local: false })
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
    const was = new Universe(parse(seen)).state.changed
    seen = text
    local = new Universe(parse(text))
    withheld.clear()
    const is = { ...local.state.changed }
    const pending = unsaved.map(([m]) => m)
    const last = Object.assign({}, ...pending.filter((m) => m.t === 'settings'))
    // Erasing was meant for what was there then, not for what is there now. What was done around it
    // goes too: a start over takes all the play with it, a removal takes all that happened in its place.
    // A start over saved by another tab counts the same: play from before it is not put back.
    const restarted = pending.some((m) => m.t === 'reset') || (is.reset ?? 0) !== (was.reset ?? 0)
    const place = (m) => JSON.stringify([m.world, m.x, m.y, m.z])
    const emptied = new Set(pending.filter((m) => m.t === 'unbuild').map(place))
    unsaved = unsaved.flatMap(([m, at]) => {
      if (m.t === 'settings') {
        // A setting another tab has set since stays as it set it, and nothing is switched on late.
        m = Object.fromEntries(Object.entries(m).filter(([k]) => k === 't' || (was[k] === is[k] && last[k] !== true)))
      } else if (m.t === 'answer') return [] // the quiz it was for may no longer be the one on screen
      else if (restarted || ((m.t === 'build' || m.t === 'unbuild') && emptied.has(place(m)))) return []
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
    const before = { ...local.state.settings }
    // Copies, so the game never holds live references into the universe.
    const out = structuredClone([...news, ...local.handle(msg, now)])
    if (!out.length && msg.t !== 'active') {
      // It was meant for another adventure than ours, so this screen is shown the one we have.
      if (msg.run !== undefined && msg.run !== local.run) {
        const m = structuredClone(local.snapshot())
        for (const k of withheld) m.settings[k] = false
        tell(m)
        tell({ t: 'saved', ok: !unsaved.length, erasing: unsaved.some(([u]) => u.t === 'reset') }) // and it is what is saved
      }
      return
    }
    const { settings } = local.state
    for (const k of SWITCHES) {
      if (!settings[k]) withheld.delete(k)
      else if (!before[k]) withheld.add(k)
    }
    try {
      const next = JSON.stringify(local.state)
      localStorage.setItem(KEY, next)
      seen = next
      unsaved = []
      // What an earlier failed save held back is told now.
      if (withheld.size && !out.some((m) => m.settings)) out.push(structuredClone({ t: 'settings', settings }))
      withheld.clear()
    } catch {
      unsaved.push([msg, now])
      // Off is told at once, on only when it is saved.
      for (const m of out) if (m.settings) for (const k of withheld) m.settings[k] = false
    }
    const ok = !unsaved.length, erasing = unsaved.some(([m]) => m.t === 'reset')
    if (failing === ok) out.push({ t: 'saved', ok, erasing, run: local.run })
    else if (!ok && msg.t === 'reset') out.unshift({ t: 'saved', ok, erasing, run: local.run })
    // A save of the old adventure does not save the start over that this screen shows, so its warning stays.
    for (const m of out) { tabs?.postMessage(m); tell(m.t === 'saved' && ahead() ? { ...m, erasing: true } : m) }
    // all: everything told here is saved. Another tab may hold something this save does not, so it is not told.
    // run: the adventure that was saved. Another tab's start over may be on screen here without being saved.
    if (ok) tell({ t: 'saved', ok, erasing: erasing || ahead(), all: true, run: local.run })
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

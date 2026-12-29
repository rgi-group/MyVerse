import { Universe } from './universe.js'
import { createDoor } from './lock.js'
import { browserKeeper, PIN_KEY } from './browserpin.js'

const KEY = 'myverse-v1'
const OFF = `${KEY}-off`
const RECENT_MS = 10000 // how long to watch whether another tab overwrote a save
const SWITCHES = ['voice', 'motion', 'roam']
// What the grown-up had switched off cannot be known when the save cannot be read, so nothing starts switched on.
const UNKNOWN = { version: 1, settings: { voice: false, motion: false } }

// One connection for the game and the companion app. If a base station (the Pi) answers,
// it owns the universe. If not, this browser keeps its own copy and everything still works.
// keeper: who knows the grown-up PIN when this browser is on its own.
export function connect(onMessage, { keeper = browserKeeper() } = {}) {
  let ws = null, local = null, everOnline = false, stopped = false, tabs = null
  let seen = null // the saved text our copy is based on
  let base = {} // how often each setting had been set in that text
  let recent = [] // without locks: what was saved here a moment ago, in case another tab overwrites it
  const me = `t${Math.random().toString(36).slice(2)}` // this tab's name in the saved text
  let count = 0 // how many times this tab has saved
  let unsaved = [] // what happened here since saving began to fail: [message, time]
  const withheld = new Set() // switched on here, but not saved yet, so not told to anyone

  // null when nothing was saved yet, undefined when the browser will not say.
  const read = () => { try { return localStorage.getItem(KEY) } catch { return undefined } }
  const parse = (text) => { try { return text === null ? null : JSON.parse(text) } catch { return UNKNOWN } }

  // A switch-off is noted on its own when the whole universe does not fit any more. It counts until
  // a save is as new as the note: each time a switch is set adds one to its count.
  const notes = () => { try { return JSON.parse(localStorage.getItem(OFF)) ?? {} } catch { return {} } }
  function obey() {
    const { settings, changed } = local.state, list = notes()
    const late = SWITCHES.filter((k) => list[k] > (changed[k] ?? 0))
    for (const k of late) { settings[k] = false; changed[k] = list[k] }
    return late.length > 0
  }
  function note() {
    const list = notes(), { settings, changed } = local.state
    const off = SWITCHES.filter((k) => !settings[k] && unsaved.some(([m]) => m.t === 'settings' && m[k] === false) && !(list[k] >= changed[k]))
    if (!off.length) return
    for (const k of off) list[k] = changed[k]
    try { localStorage.setItem(OFF, JSON.stringify(list)) } catch { /* then it is only told as not saved */ }
  }
  // pending: what each switch was last set to, where that is not stored yet.
  function waiting() {
    const last = Object.assign({}, ...unsaved.filter(([m]) => m.t === 'settings').map(([m]) => m)), list = notes()
    const open = SWITCHES.filter((k) => typeof last[k] === 'boolean' && (last[k] || !(list[k] >= local.state.changed[k])))
    return open.length ? { pending: Object.fromEntries(open.map((k) => [k, last[k]])) } : {}
  }
  function load(text) {
    seen = text
    local = new Universe(parse(text))
    base = { ...local.state.changed }
    obey()
  }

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

  // On its own the browser checks the grown-up PIN itself, for each tab.
  const door = createDoor(keeper, { act, tell: (m) => { if (!stopped) onMessage(m) }, changed() {} })
  const pinNews = (e) => { if (e.key === PIN_KEY || e.key === null) door.news() } // another tab changed it
  let looking
  function act(msg) {
    // Browsers offer locks on https and localhost only. Elsewhere two tabs can, rarely, clash: see slipped().
    if (globalThis.navigator?.locks) navigator.locks.request(KEY, () => { if (!stopped) change(msg) })
    else change(msg)
  }

  function goLocal() {
    if (local || everOnline) return
    load(read())
    // Other tabs (say, the companion) hear every change made here, and the reverse.
    try { tabs = new BroadcastChannel(KEY); tabs.onmessage = (e) => hear(e.data) } catch { /* one tab only */ }
    globalThis.addEventListener?.('storage', overwritten)
    tell({ t: 'link', online: false, local: true })
    tell(local.snapshot())
    globalThis.addEventListener?.('storage', pinNews)
    looking = setInterval(door.look, 1000)
    looking.unref?.() // only so that tests can end
    door.news()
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
  // lost: what we did save, but the other tab wrote over.
  function adopt(text, lost) {
    const was = lost[0]?.was ?? base
    unsaved = [...lost.map((r) => [r.msg, r.at]), ...unsaved]
    recent = recent.filter((r) => !lost.includes(r))
    load(text)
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
      } else if (m.t === 'look' && (was.look ?? 0) !== (is.look ?? 0)) return [] // another tab has chosen since: its choice stays
      else if (m.t === 'answer') return [] // the quiz it was for may no longer be the one on screen
      else if (restarted || ((m.t === 'build' || m.t === 'unbuild') && emptied.has(place(m)))) return []
      // No answer means it no longer fits, except for these two, which can count without one.
      return local.handle(m, at).length || m.t === 'event' || m.t === 'active' ? [[m, at]] : []
    })
  }

  // Without locks another tab can read before our save and write after it. Each save tells for each tab
  // up to which of its saves it holds, so what we saved after that a moment ago was overwritten.
  function slipped(text) {
    recent = recent.filter((r) => Date.now() - r.saved < RECENT_MS)
    if (!recent.length) return []
    const holds = parse(text)?.receipts?.[me] ?? 0
    return recent.filter((r) => r.n > holds)
  }
  // The browser tells the other tabs of every write, so the tab that lost out puts its changes back.
  function overwritten(e) {
    if (stopped || (e.key !== KEY && e.key !== null) || globalThis.navigator?.locks) return
    const text = read()
    if (text && text !== seen && slipped(text).length) change()
  }

  // Without a message: only puts back what another tab wrote over.
  function change(msg) {
    const now = Date.now(), text = read(), news = [], failing = unsaved.length > 0
    if (text && text !== seen) {
      const lost = slipped(text)
      adopt(text, lost)
      if (failing || lost.length) news.push(local.snapshot())
    }
    if (obey()) news.push({ t: 'settings', settings: local.state.settings })
    const { [me]: _, ...receipts } = local.state.receipts ?? {} // a start over empties the state, but these still count
    const before = { ...local.state.settings }
    // Copies, so the game never holds live references into the universe.
    const out = structuredClone([...news, ...(msg ? local.handle(msg, now) : [])])
    if (!out.length && msg?.t !== 'active') {
      // It was meant for another adventure than ours, so this screen is shown the one we have.
      if (msg && msg.run !== undefined && msg.run !== local.run) {
        const m = structuredClone(local.snapshot())
        for (const k of withheld) m.settings[k] = false
        tell(m)
        tell({ t: 'saved', ok: !unsaved.length, erasing: unsaved.some(([u]) => u.t === 'reset'), ...waiting() }) // and it is what is saved
      }
      return
    }
    const { settings } = local.state
    for (const k of SWITCHES) {
      if (!settings[k]) withheld.delete(k)
      else if (!before[k]) withheld.add(k)
    }
    const done = msg ? [...unsaved, [msg, now]] : unsaved
    try {
      const mine = globalThis.navigator?.locks ? [] : done.map(([m, at]) => ({ msg: m, at, was: base, saved: now, n: count + 1 }))
      // The tab that saved last comes last, so only tabs that are long gone are left out.
      if (mine.length) local.state.receipts = Object.fromEntries([...Object.entries(receipts), [me, ++count]].slice(-64))
      const next = JSON.stringify(local.state)
      localStorage.setItem(KEY, next)
      seen = next
      base = { ...local.state.changed }
      recent.push(...mine)
      unsaved = []
      try { if (localStorage.getItem(OFF) !== null) localStorage.removeItem(OFF) } catch { /* it is out of date now, so it does nothing */ }
      // What an earlier failed save held back is told now.
      if (withheld.size && !out.some((m) => m.settings)) out.push(structuredClone({ t: 'settings', settings }))
      withheld.clear()
    } catch {
      unsaved = done
      note()
      // Off is told at once, on only when it is saved.
      for (const m of out) if (m.settings) for (const k of withheld) m.settings[k] = false
    }
    const ok = !unsaved.length, erasing = unsaved.some(([m]) => m.t === 'reset')
    if (failing === ok || (!ok && !msg)) out.push({ t: 'saved', ok, erasing, run: local.run })
    else if (!ok && msg.t === 'reset') out.unshift({ t: 'saved', ok, erasing, run: local.run })
    for (const m of out) if (m.settings || m.t === 'saved') Object.assign(m, waiting())
    // A save of the old adventure does not save the start over that this screen shows, so its warning stays.
    for (const m of out) { tabs?.postMessage(m); tell(m.t === 'saved' && ahead() ? { ...m, erasing: true } : m) }
    // all: everything told here is saved. Another tab may hold something this save does not, so it is not told.
    // run: the adventure that was saved. Another tab's start over may be on screen here without being saved.
    if (ok) tell({ t: 'saved', ok, erasing: erasing || ahead(), all: true, run: local.run })
  }

  return {
    send(msg) {
      if (local) door.take(msg)
      else if (ws?.readyState === 1) ws.send(JSON.stringify(msg))
    },
    stop() { stopped = true; ws?.close(); tabs?.close(); clearInterval(looking); for (const f of [overwritten, pinNews]) globalThis.removeEventListener?.('storage', f) },
  }
}

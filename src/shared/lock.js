// The grown-up lock: what needs the PIN, how long it stays open, and how wrong tries slow down.
// The base station and a browser on its own both use these rules. Each brings its own way to
// scramble and store the PIN (server/pin.mjs and browserpin.js).
export const IDLE_MS = 5 * 60e3 // open this long after the last thing done with it
export const FREE_TRIES = 4 // the fifth wrong try in a row starts the waiting
const FIRST_WAIT = 30e3, LONGEST_WAIT = 15 * 60e3
export const waitAfter = (tries) => (tries > FREE_TRIES ? Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** (tries - FREE_TRIES - 1)) : 0)
export const isPin = (v) => typeof v === 'string' && /^[0-9]{4}$/.test(v)

// Switching the robot off must work from any device, always. Everything else in the settings needs the PIN.
const SAFE_OFF = ['motion', 'roam']
export const isStop = (m) => m?.t === 'stop' || (m?.t === 'follow' && m.on !== true) || (m?.t === 'settings' && SAFE_OFF.some((k) => m[k] === false))
export function split({ t, run, ...rest }) {
  const off = {}
  for (const k of SAFE_OFF) if (rest[k] === false) { off[k] = false; delete rest[k] }
  return { off: Object.keys(off).length ? { t, ...off } : null, what: Object.keys(rest), rest: run === undefined ? { t, ...rest } : { t, ...rest, run } }
}

// Knows the PIN, for a whole house or a whole browser.
// load: the stored record, null when there is no PIN, undefined when it cannot be read.
// store: keeps a record, or null to remove it, and throws when that fails. If load then gives the new one all the same,
// it is in use but may not last. make: a record for a PIN. check: whether a PIN fits a record.
// now: a clock in milliseconds. hold: runs a function while no other keeper of the same record can run one.
export function createKeeper({ load, store, make, check, now, hold = (f) => f() }) {
  let line = Promise.resolve(), seen = 0, until = 0, missed = 0
  // One at a time, so many tries sent together are still counted one by one.
  const turn = (f) => { const mine = line.then(() => hold(f)); line = mine.catch(() => {}); return mine }
  // The count is stored, so a restart does not give new free tries. It then waits the whole time again.
  function wait() {
    const tries = Math.max(load()?.tries ?? 0, missed), ms = waitAfter(tries)
    if (tries !== seen || until - now() > ms) { seen = tries; until = now() + ms } // the second: the clock was set back
    return Math.max(0, until - now())
  }
  wait() // tries from before a restart begin their waiting now
  const grantFor = (record) => ({ id: record.hash, at: now() })
  // A new PIN, or none, closes what the old one opened.
  function isOpen(grant) {
    const age = grant ? now() - grant.at : -1
    return age >= 0 && age < IDLE_MS && load()?.hash === grant.id
  }
  // Whether another tab has set or removed the PIN since this record was read.
  const moved = (record) => { const is = load(); return is === undefined || is?.hash !== record?.hash }
  async function attempt(pin) {
    const record = load()
    if (!record) return { why: record === null ? 'none' : 'broken' }
    if (!isPin(pin)) return { why: 'format' }
    const left = wait()
    if (left > 0) return { why: 'wait', wait: Math.ceil(left / 1000) }
    let right
    try { right = await check(pin, record) } catch { return { why: 'cannot' } }
    if (moved(record)) return attempt(pin) // never write the old PIN back: only the new one counts
    const is = load(), tries = right ? 0 : Math.max(is.tries ?? 0, missed) + 1
    missed = tries
    if (tries !== (is.tries ?? 0)) try { await store({ ...is, tries }); missed = 0 } catch { /* then it is only counted until a restart */ }
    if (right) return { grant: grantFor(record) }
    const next = wait()
    return { why: 'wrong', ...(next ? { wait: Math.ceil(next / 1000) } : {}) }
  }
  return {
    isOpen,
    touch(grant) { grant.at = now() },
    status() { const record = load(); return { set: record !== null, ...(record === undefined ? { broken: true } : {}) } },
    unlock: (pin) => turn(() => attempt(pin)),
    // Sets, changes or (null) removes the PIN. Without a PIN anyone may set the first one.
    change: (pin, grant) => turn(async () => {
      const record = load()
      if (record === undefined) return { why: 'broken' }
      if (record && !isOpen(grant)) return { why: 'locked' }
      if (pin !== null && !isPin(pin)) return { why: 'format' }
      let next = null
      if (pin !== null) try { next = await make(pin) } catch { return { why: 'cannot' } }
      if (moved(record)) return { why: 'locked' }
      let shaky = false
      try { await store(next) } catch { if (moved(next)) return { why: 'unsaved' }; shaky = true }
      missed = 0
      return { done: next ? 'set' : 'removed', grant: next && grantFor(next), ...(shaky ? { why: 'shaky' } : {}) }
    }),
    settled: () => line,
  }
}

// One connection's way in. act: does what a message asks. tell: answers this connection only.
// changed: the PIN was set, changed or removed, so every connection should be told.
export function createDoor(keeper, { act, tell, changed }) {
  let grant = null, locks = 0 // locks: how often this page was locked, so a PIN still being checked then does not open it again
  const isOpen = () => keeper.isOpen(grant)
  function news(more) {
    if (!isOpen()) grant = null
    tell({ t: 'lock', ...keeper.status(), open: !!grant, ...more })
  }
  // need: 'pin' when a grown-up has to choose one first, 'unlock' when it has to be typed.
  function guarded(msg, what) {
    if (!isOpen()) return tell({ t: 'refused', need: keeper.status().set ? 'unlock' : 'pin', what })
    keeper.touch(grant)
    act(msg)
  }
  return {
    news,
    // Call this now and then, so a page hears that its time is up.
    look() { if (grant && !isOpen()) news({ why: 'idle' }) },
    take(msg) {
      const before = locks
      if (msg?.t === 'unlock') return keeper.unlock(msg.pin).then((r) => { if (r.grant && before === locks) grant = r.grant; news({ why: r.why, wait: r.wait }) })
      if (msg?.t === 'lock') { grant = null; locks++; return news() }
      if (msg?.t === 'pin') return keeper.change(msg.pin, grant).then((r) => {
        if (!r.done) return news({ why: r.why })
        if (before === locks) grant = r.grant
        news({ why: r.why ?? r.done })
        changed()
      })
      if (msg?.t === 'reset') return guarded(msg, ['reset'])
      if (msg?.t !== 'settings') return act(msg)
      const { off, rest, what } = split(msg)
      if (isOpen() && msg.run === undefined) return guarded(msg, what)
      // Off goes first and names no adventure, so nothing can make it miss.
      if (off) act(off)
      if (what.length || !off) guarded(rest, what)
    },
  }
}

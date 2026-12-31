import test from 'node:test'
import assert from 'node:assert/strict'
import fs, { mkdtemp, writeFile, readFile, readdir, rm, mkdir, stat } from 'node:fs/promises'
import { EventEmitter } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { scryptSync } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { startServer } from '../server/index.mjs'
import { PIN_FILE } from '../server/pin.mjs'
import { IDLE_MS, split, isStop, waitAfter, createKeeper } from '../src/shared/lock.js'
import { browserKeeper, PIN_KEY } from '../src/shared/browserpin.js'
import { connect as link } from '../src/shared/link.js'
import { Universe } from '../src/shared/universe.js'

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms))
async function boot(t, { saved, dir, ...options } = {}) {
  dir ??= await mkdtemp(path.join(os.tmpdir(), 'myverse-'))
  const file = path.join(dir, 'universe.json')
  if (saved) await writeFile(file, JSON.stringify(saved))
  const it = { ms: 0, lines: [], sent: [], port: null, dir, file }
  it.Serial = class extends EventEmitter {
    constructor() { super(); it.port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write(line) { it.sent.push(String(line).trim()) }
    close() { this.isOpen = false }
  }
  it.app = await startServer({ port: 0, dist: dir, file, log: (l) => it.lines.push(l), clock: () => it.ms, serial: 'x', Serial: it.Serial, ...options })
  it.port.emit('data', Buffer.from('R\n'))
  t.after(() => it.app.close().catch(() => {}))
  it.settings = () => it.app.universe.state.settings
  it.page = async () => {
    const ws = new WebSocket(`ws://localhost:${it.app.port}/ws`, { headers: { origin: `http://localhost:${it.app.port}` } })
    const all = [], waiting = []
    ws.on('message', (d) => { all.push(JSON.parse(d)); for (const w of [...waiting]) w() })
    let read = 0
    const page = {
      all, ws,
      say: (m) => ws.send(JSON.stringify(m)),
      // The next message of this kind that was not looked at yet.
      next: (f) => new Promise((ok) => {
        const look = () => { while (read < all.length) { const m = all[read++]; if (f(m)) { waiting.splice(waiting.indexOf(look), 1); return ok(m) } } }
        waiting.push(look); look()
      }),
      ask: (m, kind = 'lock') => { page.say(m); return page.next((x) => x.t === kind) },
    }
    await page.next((m) => m.t === 'lock')
    return page
  }
  return it
}
const PROTECTED = [
  [{ t: 'settings', voice: false }, ['voice']], [{ t: 'settings', voice: true }, ['voice']], [{ t: 'settings', sound: false }, ['sound']],
  [{ t: 'settings', motion: true }, ['motion']], [{ t: 'settings', roam: true }, ['roam']], [{ t: 'settings', playMinutes: 60 }, ['playMinutes']],
  [{ t: 'settings', nickname: 'Rude' }, ['nickname']], [{ t: 'settings' }, []], [{ t: 'reset' }, ['reset']],
]

test('a PIN is set once, opens the settings for that page only, and never leaves the base station', async (t) => {
  const it = await boot(t)
  const phone = await it.page(), tablet = await it.page()
  assert.deepEqual(phone.all.at(-1), { t: 'lock', set: false, open: false })
  assert.equal((await phone.ask({ t: 'pin', pin: '12a4' })).why, 'format')
  assert.equal((await phone.ask({ t: 'unlock', pin: '4826' })).why, 'none')
  assert.deepEqual(await phone.ask({ t: 'pin', pin: '4826' }), { t: 'lock', set: true, open: true, why: 'set' })
  assert.deepEqual(await tablet.next((m) => m.t === 'lock'), { t: 'lock', set: true, open: false }) // told, but not let in
  phone.say({ t: 'settings', nickname: 'Ada', voice: false })
  await phone.next((m) => m.t === 'settings' && m.settings.nickname === 'Ada')
  assert.deepEqual(await tablet.ask({ t: 'pin', pin: '1111' }), { t: 'lock', set: true, open: false, why: 'locked' })
  assert.deepEqual(await tablet.ask({ t: 'pin', pin: null }), { t: 'lock', set: true, open: false, why: 'locked' })
  assert.equal((await tablet.ask({ t: 'unlock', pin: '4827' })).why, 'wrong')
  assert.equal((await tablet.ask({ t: 'unlock', pin: 4826 })).why, 'format')
  assert.equal((await tablet.ask({ t: 'unlock', pin: '4826' })).open, true)

  const text = await readFile(path.join(it.dir, PIN_FILE), 'utf8'), { salt, hash } = JSON.parse(text)
  assert.equal(hash, scryptSync('4826', Buffer.from(salt, 'base64'), 32, { N: 2 ** 15, maxmem: 2 ** 26 }).toString('base64'))
  if (process.platform !== 'win32') assert.equal((await stat(path.join(it.dir, PIN_FILE))).mode & 0o777, 0o600)
  const late = await it.page()
  await it.app.close()
  const told = JSON.stringify([phone.all, tablet.all, late.all]), logged = it.lines.join('\n'), universe = await readFile(it.file, 'utf8')
  for (const [name, where] of Object.entries({ told, logged, universe })) for (const secret of [salt, hash, '4826', '4827']) assert.ok(!where.includes(secret), `${name}: ${secret}`)
  assert.ok(!text.includes('4826'))
})

test('without the PIN every grown-up action is refused by the base station itself, also when there is no PIN yet', async (t) => {
  const it = await boot(t, { saved: { version: 1, settings: { voice: true, motion: false, nickname: 'Bee' }, names: { 'u:1': 'Old' } } })
  const phone = await it.page(), game = await it.page()
  const before = structuredClone(it.settings())
  const all = async (need) => {
    for (const [msg, what] of PROTECTED) for (const m of [msg, { ...msg, run: it.app.universe.run }]) {
      assert.deepEqual(await game.ask(m, 'refused'), { t: 'refused', need, what }, JSON.stringify(m))
    }
    assert.deepEqual(it.settings(), before)
    assert.deepEqual(it.app.universe.state.names, { 'u:1': 'Old' })
  }
  await all('pin')
  await phone.ask({ t: 'pin', pin: '4826' })
  await pause(1100) // a page may only send so much in a second
  await all('unlock') // another page being open does not help
  await pause(1100)
  assert.ok(!it.sent.includes('E 1'))
  game.say({ t: 'touch' }) // play goes on
  await game.next((m) => m.t === 'nova')
  // And each of them works once it is typed.
  await game.ask({ t: 'unlock', pin: '4826' })
  game.say({ t: 'settings', voice: false, sound: false, motion: true, roam: true, playMinutes: 60, nickname: 'Pip' })
  await game.next((m) => m.t === 'settings')
  assert.deepEqual(it.settings(), { voice: false, sound: false, motion: true, roam: true, playMinutes: 60, nickname: 'Pip' })
  await game.ask({ t: 'reset' }, 'state')
  assert.deepEqual(it.app.universe.state.names, {})
  assert.deepEqual(await game.ask({ t: 'lock' }), { t: 'lock', set: true, open: false })
  assert.equal((await game.ask({ t: 'reset' }, 'refused')).need, 'unlock')
})

test('moving off, driving off and stop work from any page without the PIN', async (t) => {
  for (const pin of [false, true]) await t.test(pin ? 'with a PIN set' : 'with no PIN yet', async (t) => {
    const it = await boot(t, { saved: { version: 1, settings: { motion: true, roam: true, nickname: 'Bee' } } })
    if (pin) await (await it.page()).ask({ t: 'pin', pin: '4826' })
    const child = await it.page()
    await pause(50)
    assert.equal(it.sent.findLast((l) => l[0] === 'E'), 'E 1') // what was saved as on stays on
    child.say({ t: 'drive', x: 0, y: 1 })
    await pause(50)
    assert.equal(it.sent.findLast((l) => l[0] === 'W'), 'W 60 60')
    child.say({ t: 'stop' })
    await pause(50)
    assert.equal(it.sent.findLast((l) => l[0] === 'W'), 'W 0 0')
    child.say({ t: 'settings', roam: false, run: 'some other adventure' }) // nothing makes it miss
    await child.next((m) => m.t === 'settings' && !m.settings.roam)
    // What comes along with it is still refused.
    child.say({ t: 'settings', motion: false, voice: false, nickname: 'Rude' })
    assert.deepEqual((await child.next((m) => m.t === 'refused')).what, ['voice', 'nickname'])
    await child.next((m) => m.t === 'settings' && !m.settings.motion)
    await pause(50)
    assert.equal(it.sent.findLast((l) => l[0] === 'E'), 'E 0')
    assert.deepEqual([it.settings().voice, it.settings().nickname], [true, 'Bee'])
    assert.deepEqual((await child.ask({ t: 'settings', motion: true, roam: true }, 'refused')).what, ['motion', 'roam'])
  })
})

test('a page that has sent far too much can still stop the robot', async (t) => {
  const it = await boot(t, { saved: { version: 1, settings: { motion: true, roam: true } } })
  const child = await it.page()
  for (let i = 0; i < 200; i++) child.say({ t: 'drive', x: 0, y: 1 })
  child.say({ t: 'stop' })
  await pause(100)
  assert.equal(it.sent.findLast((l) => l[0] === 'W'), 'W 0 0')
  child.say({ t: 'settings', motion: false })
  await child.next((m) => m.t === 'settings')
  assert.equal(it.settings().motion, false)
})

test('the settings lock again after a while without use, when the page goes, and when the PIN changes', async (t) => {
  const it = await boot(t)
  const phone = await it.page(), tablet = await it.page()
  await phone.ask({ t: 'pin', pin: '4826' })
  await tablet.next((m) => m.t === 'lock' && m.set)
  it.ms += IDLE_MS - 1
  phone.say({ t: 'settings', sound: false }) // using it keeps it open
  await phone.next((m) => m.t === 'settings')
  it.ms += IDLE_MS - 1
  phone.say({ t: 'touch' }) // playing does not
  await phone.next((m) => m.t === 'nova')
  it.ms += 1
  assert.equal((await phone.ask({ t: 'settings', sound: true }, 'refused')).need, 'unlock')
  assert.deepEqual(await phone.next((m) => m.t === 'lock'), { t: 'lock', set: true, open: false, why: 'idle' }) // and it is told

  await phone.ask({ t: 'unlock', pin: '4826' })
  phone.ws.close()
  const again = await it.page()
  assert.equal(again.all.at(-1).open, false)

  await again.ask({ t: 'unlock', pin: '4826' })
  await tablet.ask({ t: 'unlock', pin: '4826' })
  await again.ask({ t: 'pin', pin: '9035' })
  await tablet.next((m) => m.t === 'lock' && !m.open)
  assert.equal((await tablet.ask({ t: 'reset' }, 'refused')).need, 'unlock')
  assert.equal((await tablet.ask({ t: 'unlock', pin: '4826' })).why, 'wrong')
  assert.deepEqual(await again.ask({ t: 'pin', pin: null }), { t: 'lock', set: false, open: false, why: 'removed' })
  assert.ok(!(await readdir(it.dir)).some((f) => f.startsWith(PIN_FILE)))
  assert.equal((await again.ask({ t: 'settings', motion: true }, 'refused')).need, 'pin')
})

test('wrong tries are counted for the whole house, wait longer each time, and a restart does not help', async (t) => {
  const it = await boot(t)
  await (await it.page()).ask({ t: 'pin', pin: '4826' })
  const pages = [await it.page(), await it.page(), await it.page()]
  const wrong = (i) => pages[i % 3].ask({ t: 'unlock', pin: '0000' })
  for (let i = 0; i < 4; i++) assert.equal((await wrong(i)).wait, undefined)
  assert.equal((await wrong(4)).wait, 30)
  // Not even the right one is looked at now, from any page.
  assert.deepEqual(await (await it.page()).ask({ t: 'unlock', pin: '4826' }), { t: 'lock', set: true, open: false, why: 'wait', wait: 30 })
  it.ms += 29e3
  assert.equal((await wrong(0)).why, 'wait')
  it.ms += 1e3
  assert.deepEqual([(await wrong(0)).wait, waitAfter(7), waitAfter(100)], [60, 120e3, 900e3])
  await it.app.close()

  const next = await boot(t, { dir: it.dir }), phone = await next.page()
  assert.equal((await phone.ask({ t: 'unlock', pin: '4826' })).why, 'wait')
  next.ms += 60e3
  assert.equal((await phone.ask({ t: 'unlock', pin: '4826' })).open, true)
  assert.equal((await phone.ask({ t: 'unlock', pin: '0000' })).wait, undefined) // the right one starts the count again
})

test('many wrong tries sent together are counted one by one', async (t) => {
  const it = await boot(t), phone = await it.page()
  await phone.ask({ t: 'pin', pin: '4826' })
  await phone.ask({ t: 'lock' })
  for (let i = 0; i < 12; i++) phone.say({ t: 'unlock', pin: '0000' })
  phone.say({ t: 'unlock', pin: '4826' })
  const why = []
  for (let i = 0; i < 13; i++) why.push((await phone.next((m) => m.t === 'lock')).why)
  assert.deepEqual(why, [...Array(5).fill('wrong'), ...Array(8).fill('wait')])
})

test('the PIN outlives a restart, a start over and a damaged universe, and goes only when its file is deleted', async (t) => {
  const it = await boot(t), phone = await it.page()
  await phone.ask({ t: 'pin', pin: '4826' })
  await phone.ask({ t: 'reset' }, 'state')
  await it.app.close()
  await writeFile(it.file, '{"version":1,')
  const second = await boot(t, { dir: it.dir }), tablet = await second.page()
  assert.equal((await tablet.ask({ t: 'settings', motion: true }, 'refused')).need, 'unlock')
  assert.equal((await tablet.ask({ t: 'unlock', pin: '4826' })).open, true)
  await second.app.close()
  await rm(path.join(it.dir, PIN_FILE))
  const third = await boot(t, { dir: it.dir }), late = await third.page()
  assert.deepEqual(late.all.at(-1), { t: 'lock', set: false, open: false })
})

test('a PIN file that cannot be read keeps the settings locked, and off still works', async (t) => {
  for (const text of ['{"version":1,', 'null', '{"version":1,"salt":"","hash":"","cost":1024}']) await t.test(text, async (t) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'myverse-'))
    await writeFile(path.join(dir, PIN_FILE), text)
    const it = await boot(t, { dir, saved: { version: 1, settings: { motion: true } } }), phone = await it.page()
    assert.deepEqual(phone.all.at(-1), { t: 'lock', set: true, broken: true, open: false })
    assert.equal((await phone.ask({ t: 'unlock', pin: '0000' })).why, 'broken')
    assert.equal((await phone.ask({ t: 'pin', pin: '4826' })).why, 'broken')
    assert.equal(await readFile(path.join(dir, PIN_FILE), 'utf8'), text)
    phone.say({ t: 'settings', motion: false })
    await phone.next((m) => m.t === 'settings' && !m.settings.motion)
  })
})

test('a PIN that cannot be saved is not set', async (t) => {
  const it = await boot(t), phone = await it.page()
  await mkdir(path.join(it.dir, `${PIN_FILE}.tmp`)) // a folder cannot be written as a file
  assert.deepEqual(await phone.ask({ t: 'pin', pin: '4826' }), { t: 'lock', set: false, open: false, why: 'unsaved' })
  assert.equal((await phone.ask({ t: 'reset' }, 'refused')).need, 'pin')
})

test('a PIN that has reached its file counts, also when the disk cannot confirm it', { skip: process.platform === 'win32' }, async (t) => {
  const it = await boot(t), phone = await it.page(), tablet = await it.page(), file = path.join(it.dir, PIN_FILE)
  const real = fs.open, swap = (f) => { fs.open = f; syncBuiltinESMExports() }
  t.after(() => swap(real))
  const bad = async (to, ...rest) => { if (String(to) === it.dir) throw Object.assign(new Error('EIO'), { code: 'EIO' }); return real(to, ...rest) }
  swap(bad)
  assert.deepEqual(await phone.ask({ t: 'pin', pin: '4826' }), { t: 'lock', set: true, open: true, why: 'shaky' })
  assert.ok(it.lines.some((l) => l.startsWith('Could not save the grown-up PIN')))
  assert.equal(typeof JSON.parse(await readFile(file, 'utf8')).hash, 'string')
  assert.deepEqual(await tablet.next((m) => m.t === 'lock'), { t: 'lock', set: true, open: false })
  assert.equal((await tablet.ask({ t: 'pin', pin: '1111' })).why, 'locked') // nobody else can choose one now
  assert.equal((await tablet.ask({ t: 'unlock', pin: '4826' })).open, true)
  assert.deepEqual(await phone.ask({ t: 'pin', pin: null }), { t: 'lock', set: false, open: false, why: 'shaky' })
  await assert.rejects(stat(file), { code: 'ENOENT' })
  swap(real)
  assert.equal((await phone.ask({ t: 'pin', pin: '9035' })).why, 'set')
})

test('locking is not undone by a PIN that was still being checked or saved', async (t) => {
  const it = await boot(t), phone = await it.page()
  phone.say({ t: 'pin', pin: '4826' })
  assert.equal((await phone.ask({ t: 'lock' })).open, false)
  assert.deepEqual(await phone.next((m) => m.t === 'lock'), { t: 'lock', set: true, open: false, why: 'set' }) // saved, but locked
  phone.say({ t: 'unlock', pin: '4826' })
  assert.equal((await phone.ask({ t: 'lock' })).open, false)
  assert.equal((await phone.next((m) => m.t === 'lock')).open, false)
  assert.equal((await phone.ask({ t: 'reset' }, 'refused')).need, 'unlock')
  phone.say({ t: 'unlock', pin: '4826' })
  phone.say({ t: 'lock' })
  phone.say({ t: 'unlock', pin: '4826' }) // typed after locking, so this one does open it
  assert.deepEqual([(await phone.next((m) => m.t === 'lock')).open, (await phone.next((m) => m.t === 'lock')).open, (await phone.next((m) => m.t === 'lock')).open], [false, false, true])
})

// Two tabs that share one stored PIN, without locks. A check or a new PIN waits when it is told to.
function twoTabs() {
  const shared = { record: null }, gate = { wait: null }
  const keeper = () => createKeeper({
    now: () => 1e6, load: () => shared.record, store: async (r) => { shared.record = r },
    make: async (pin) => { await gate.wait; return { hash: `scrambled ${pin}`, tries: 0 } },
    check: async (pin, r) => { await gate.wait; return r.hash === `scrambled ${pin}` },
  })
  const held = () => { let go; gate.wait = new Promise((ok) => { go = ok }); return () => { gate.wait = null; go() } }
  return { shared, held, one: keeper(), two: keeper() }
}
const later = () => new Promise((ok) => setImmediate(ok))

test('a slow check does not bring back a PIN that another tab has changed meanwhile', async () => {
  for (const typed of ['1111', '4826', '9035']) {
    const { shared, held, one, two } = twoTabs()
    const { grant } = await two.change('4826', null)
    await one.unlock('0000') // so that the right PIN has a count to write back
    const go = held(), slow = one.unlock(typed)
    await later()
    shared.record = { hash: 'scrambled 9035', tries: 0 } // the other tab, done first
    go()
    const r = await slow
    assert.equal(shared.record.hash, 'scrambled 9035', typed)
    assert.equal(!!r.grant, typed === '9035', typed)
    assert.equal(shared.record.tries, typed === '9035' ? 0 : 1)
    assert.equal(two.isOpen(grant), false)
  }
})

test('a wrong try is added to those another tab has counted meanwhile', async () => {
  const { shared, held, one, two } = twoTabs()
  await two.change('4826', null)
  const go = held(), slow = one.unlock('0000')
  await later()
  shared.record = { ...shared.record, tries: 3 }
  go()
  await slow
  assert.equal(shared.record.tries, 4)
})

test('a new PIN that is slow to scramble does not replace one another tab has set meanwhile', async () => {
  const { shared, held, one } = twoTabs()
  const go = held(), slow = one.change('1111', null)
  await later()
  shared.record = { hash: 'scrambled 9035', tries: 0 }
  go()
  assert.equal((await slow).why, 'locked')
  assert.equal(shared.record.hash, 'scrambled 9035')
})

test('a message is split into what is always allowed and what needs the PIN', () => {
  assert.deepEqual(split({ t: 'settings', motion: false, roam: true, run: 3 }), { off: { t: 'settings', motion: false }, what: ['roam'], rest: { t: 'settings', roam: true, run: 3 } })
  assert.deepEqual(split({ t: 'settings', motion: 0 }).what, ['motion']) // only a real "false" is off
  assert.deepEqual([{ t: 'stop' }, { t: 'follow' }, { t: 'follow', on: true }, { t: 'settings', roam: false }, { t: 'drive' }, null].map(isStop), [true, true, false, true, false, false])
})

test('a nickname is short, plain text, whatever is sent or stored', () => {
  const u = new Universe(), named = (nickname) => u.handle({ t: 'settings', nickname })[0].settings.nickname
  assert.equal(named('<img src=x onerror=alert(1)>'), 'img srcx onerror')
  assert.equal(named('A\u0000d\u001b[2J\u202ea\n'), 'Ad2Ja')
  assert.equal(named('\u3164\u200b '), 'Explorer')
  assert.equal(named({ toString: 'x' }), 'Explorer')
  assert.equal(named('Zoe\u0308'), 'Zo\u00eb')
  assert.equal(named('𐐀'.repeat(20)), '𐐀'.repeat(16)) // no half characters
  assert.equal(named('x'.repeat(4000)), 'x'.repeat(16))
  assert.equal(new Universe({ version: 1, settings: { nickname: '<b>Ada</b>' } }).state.settings.nickname, 'bAdab')
})

// ---- A browser without a base station ----
function browser() {
  const store = new Map()
  globalThis.location = { host: '' }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } })
  return store
}
function tab(t, options) {
  const all = [], waiting = []
  let read = 0
  const it = link((m) => { all.push(JSON.parse(JSON.stringify(m))); for (const w of [...waiting]) w() }, options)
  t.after(() => it.stop())
  const next = (kind) => new Promise((ok) => {
    const look = () => { while (read < all.length) { const m = all[read++]; if (m.t === kind) { waiting.splice(waiting.indexOf(look), 1); return ok(m) } } }
    waiting.push(look); look()
  })
  read = all.length
  return { all, send: it.send, ask: (m, kind = 'lock') => { it.send(m); return next(kind) } }
}

test('without a base station the browser asks for the PIN itself and stores only a scrambled one', async (t) => {
  const store = browser(), a = tab(t), b = tab(t)
  const settings = () => JSON.parse(store.get('myverse-v1')).settings
  assert.deepEqual(a.all.at(-1), { t: 'lock', set: false, open: false })
  for (const [msg, what] of PROTECTED) assert.deepEqual(await a.ask(msg, 'refused'), { t: 'refused', need: 'pin', what })
  assert.equal(store.has('myverse-v1'), false)
  a.send({ t: 'settings', motion: false }) // off always works
  assert.equal(settings().motion, false)
  assert.equal((await a.ask({ t: 'pin', pin: '4826' })).open, true)
  const kept = store.get(PIN_KEY)
  assert.ok(!kept.includes('4826') && JSON.parse(kept).rounds >= 600000)
  a.send({ t: 'settings', nickname: 'Ada' })
  assert.equal(settings().nickname, 'Ada')
  assert.equal((await b.ask({ t: 'reset' }, 'refused')).need, 'unlock') // each tab for itself
  assert.equal((await b.ask({ t: 'unlock', pin: '0000' })).why, 'wrong')
  assert.equal((await b.ask({ t: 'unlock', pin: '4826' })).open, true)
  await b.ask({ t: 'reset' }, 'state')
  assert.equal(settings().nickname, 'Explorer')
  assert.ok(store.has(PIN_KEY)) // a start over keeps it
  assert.equal(tab(t).all.at(-1).open, false) // a reload locks
  assert.ok(!JSON.stringify([a.all, b.all]).includes(JSON.parse(kept).hash))
  store.clear() // clearing the site data is the way back
  assert.equal((await a.ask({ t: 'reset' }, 'refused')).need, 'pin')
})

test('without a base station the lock also closes after a while, and wrong tries wait, also after a reload', async (t) => {
  const store = browser()
  let ms = 1e12
  const open = () => tab(t, { keeper: browserKeeper(() => ms) })
  const a = open()
  await a.ask({ t: 'pin', pin: '4826' })
  ms += IDLE_MS
  assert.equal((await a.ask({ t: 'settings', voice: false }, 'refused')).need, 'unlock')
  for (let i = 0; i < 5; i++) await a.ask({ t: 'unlock', pin: '0000' })
  const b = open()
  assert.deepEqual([(await b.ask({ t: 'unlock', pin: '4826' })).why, b.all.at(-1).wait], ['wait', 30])
  ms -= 3600e3 // a clock set back does not make the wait longer than it should be
  assert.equal((await b.ask({ t: 'unlock', pin: '4826' })).wait, 30)
  ms += 30e3
  assert.equal((await b.ask({ t: 'unlock', pin: '4826' })).open, true)
  assert.equal(JSON.parse(store.get(PIN_KEY)).tries, 0)
})

test('where the browser has locks, only one tab at a time works on the PIN', async (t) => {
  browser()
  const locks = Object.getOwnPropertyDescriptor(navigator, 'locks'), names = []
  t.after(() => { delete navigator.locks; if (locks) Object.defineProperty(navigator, 'locks', locks) })
  let line = Promise.resolve(), inside = 0, most = 0
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (name, f) => {
    names.push(name)
    const mine = line.then(async () => { most = Math.max(most, ++inside); try { return await f() } finally { inside-- } })
    line = mine.catch(() => {})
    return mine
  } } })
  const one = browserKeeper(), two = browserKeeper()
  const [first, second] = await Promise.all([one.change('4826', null), two.change('1111', null)])
  assert.deepEqual([first.done, second.why, most], ['set', 'locked', 1])
  assert.ok((await two.unlock('4826')).grant)
  assert.deepEqual([...new Set(names)], [PIN_KEY])
})

test('a browser that cannot scramble or keep a PIN says so and stays locked', async (t) => {
  const store = browser(), real = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
  t.after(() => Object.defineProperty(globalThis, 'crypto', real))
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues: (a) => a } }) // as on plain http
  assert.deepEqual(await tab(t).ask({ t: 'pin', pin: '4826' }), { t: 'lock', set: false, open: false, why: 'cannot' })
  Object.defineProperty(globalThis, 'crypto', real)
  localStorage.setItem = () => { throw new Error('QuotaExceededError') }
  assert.equal((await tab(t).ask({ t: 'pin', pin: '4826' })).why, 'unsaved')
  assert.equal(store.size, 0)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import fs, { mkdtemp, writeFile, readFile, mkdir, readdir, rm, rmdir } from 'node:fs/promises'
import { EventEmitter } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import http from 'node:http'
import { scryptSync } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { startServer } from '../server/index.mjs'
import { createBody } from '../server/body.mjs'
import { rangeLine } from '../server/tag.mjs'
import { STOPS, NEEDS_BUTTON } from '../src/shared/stops.js'
import { randomGenome } from '../src/shared/genome.js'

// The grown-up lock has its own tests in lock.test.mjs. Here every page is a grown-up's that has typed the PIN, 2580.
const PIN = { version: 1, salt: 'AAAAAAAAAAAAAAAAAAAAAA==', cost: 1024, hash: scryptSync('2580', Buffer.alloc(16), 32, { N: 1024 }).toString('base64'), tries: 0 }

async function boot(t, saved, options) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'myverse-'))
  await mkdir(path.join(dir, 'dist'))
  await writeFile(path.join(dir, 'dist', 'index.html'), 'hello')
  const file = path.join(dir, 'universe.json')
  if (saved) await writeFile(file, saved)
  await writeFile(path.join(dir, 'grown-up-pin.json'), JSON.stringify(PIN))
  const app = await startServer({ port: 0, dist: path.join(dir, 'dist'), file, log() {}, ...options })
  // Also after a failed check, or the server would keep the tests from ending. Some tests break saving on purpose.
  t.after(() => app.close().catch(() => {}))
  return { dir, file, app }
}
function connect(port, origin = `http://localhost:${port}`, host = `localhost:${port}`) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`, { headers: { origin, host } })
  const seen = [], waiting = []
  let unlocked
  const open = new Promise((ok) => { unlocked = ok })
  ws.on('open', () => ws.send(JSON.stringify({ t: 'unlock', pin: '2580' })))
  ws.on('message', (d) => {
    const m = JSON.parse(d)
    if (m.t === 'lock') return m.open && unlocked()
    seen.push(m)
    for (const w of waiting) w()
  })
  ws.seen = seen
  ws.until = (f) => open.then(() => new Promise((ok) => { const w = () => { const m = seen.find(f); if (m) ok(m) }; waiting.push(w); w() }))
  return ws
}

test('game and companion share one universe, and it is saved', async (t) => {
  const { app, file } = await boot(t)
  const game = connect(app.port), phone = connect(app.port)
  await Promise.all([game.until((m) => m.t === 'state'), phone.until((m) => m.t === 'state')])
  game.send('not json')
  game.send(JSON.stringify({ t: 'build', world: 'sol:Mars', kind: 'red', x: 0, y: 0, z: 0 }))
  assert.equal((await phone.until((m) => m.t === 'world')).world.blocks.length, 1)
  assert.equal((await phone.until((m) => m.t === 'nova')).nova.counts.build, 1)
  await app.close()
  assert.equal(JSON.parse(await readFile(file, 'utf8')).worlds['sol:Mars'].blocks.length, 1)
})

test('other websites cannot connect', async (t) => {
  const { app } = await boot(t)
  const refused = (ws) => new Promise((ok, bad) => { ws.on('error', ok); ws.on('open', () => bad(new Error('connected'))) })
  await refused(connect(app.port, 'http://evil.example'))
  // DNS rebinding: a hostile name pointed at this machine, so Origin and Host agree.
  await refused(connect(app.port, 'http://evil.example', 'evil.example'))
  await refused(connect(app.port, `http://${os.hostname()}.evil.example`, `${os.hostname()}.evil.example`))
  const own = os.hostname().toLowerCase().split('.')[0]
  for (const h of ['192.168.1.20:8080', '[::1]:8080', `${own}.local:8080`]) {
    const ws = connect(app.port, `http://${h}`, h)
    await ws.until((m) => m.t === 'state')
  }
  await app.close()
})

test('only files inside dist are served', async (t) => {
  const { app } = await boot(t)
  const get = (p) => new Promise((ok) => http.get({ port: app.port, path: p }, (r) => { r.resume(); ok(r.statusCode) }))
  assert.equal(await get('/'), 200)
  for (const p of ['/../universe.json', '/%2e%2e/universe.json', '/..%2funiverse.json', '/%00', '/%zz']) assert.notEqual(await get(p), 200, p)
  await app.close()
})

test('big files are sent squashed, and not sent again when the browser already has them', async (t) => {
  const { app, dir } = await boot(t)
  await writeFile(path.join(dir, 'dist', 'big.js'), 'let stars = 1\n'.repeat(500))
  const get = (headers) => new Promise((ok) => http.get({ port: app.port, path: '/big.js', headers }, (r) => { let n = 0; r.on('data', (d) => { n += d.length }); r.on('end', () => ok({ code: r.statusCode, head: r.headers, bytes: n })) }))
  const plain = await get({})
  assert.equal(plain.bytes, 7000)
  assert.equal(plain.head['content-encoding'], undefined)
  const packed = await get({ 'accept-encoding': 'gzip, br' })
  assert.equal(packed.head['content-encoding'], 'gzip')
  assert.ok(packed.bytes < 500, String(packed.bytes))
  const again = await get({ 'if-none-match': packed.head.etag })
  assert.deepEqual([again.code, again.bytes], [304, 0])
  await writeFile(path.join(dir, 'dist', 'big.js'), 'let stars = 2\n'.repeat(400))
  assert.equal((await get({ 'if-none-match': packed.head.etag })).bytes, 5600)
  await app.close()
})

test('settings are on disk before anyone is told', async (t) => {
  const { app, file } = await boot(t)
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'state')
  phone.send(JSON.stringify({ t: 'settings', motion: false }))
  await phone.until((m) => m.t === 'settings')
  assert.equal(JSON.parse(await readFile(file, 'utf8')).settings.motion, false)
  await app.close()
})

test('a save that fails is reported, not hidden', async (t) => {
  const { app, dir } = await boot(t)
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'state')
  await rm(dir, { recursive: true })
  phone.send(JSON.stringify({ t: 'settings', motion: false, sound: false }))
  // Everyone is told the save is healthy when they connect, then told when it stops being so.
  await phone.until((m) => m.t === 'saved' && !m.ok)
  // The setting was not saved, so nobody is told that it changed.
  const late = connect(app.port)
  assert.equal((await late.until((m) => m.t === 'saved')).ok, false)
  assert.equal(phone.seen.some((m) => m.t === 'settings'), false)
  // Sound is the one thing the game is told at once, so switching it off is never ignored.
  assert.equal(phone.seen.find((m) => m.t === 'sound').sound, false)
  await assert.rejects(app.close(), /could not be saved/i)
})

test('voice off reaches every browser at once, even while saving fails, and old news cannot undo it', async (t) => {
  const { app, dir } = await boot(t)
  const phone = connect(app.port), game = connect(app.port)
  await Promise.all([phone.until((m) => m.t === 'state'), game.until((m) => m.t === 'state')])
  // The first save is still under way when the voice goes off.
  phone.send(JSON.stringify({ t: 'settings', nickname: 'Ada' }))
  phone.send(JSON.stringify({ t: 'settings', voice: false }))
  phone.send(JSON.stringify({ t: 'touch' }))
  await game.until((m) => m.t === 'nova')
  const off = game.seen.findIndex((m) => m.t === 'voice' && m.voice === false)
  assert.ok(off >= 0 && off < game.seen.findIndex((m) => m.t === 'nova')) // quiet before Nova's next words
  await game.until((m) => m.t === 'settings' && m.settings.nickname === 'Ada')
  await game.until((m) => m === game.seen.filter((x) => x.t === 'settings')[1])
  assert.ok(game.seen.slice(off).every((m) => m.t !== 'settings' || m.settings.voice === false))
  // Switching it on again is only told once it is saved.
  await rm(dir, { recursive: true })
  game.seen.length = 0
  phone.send(JSON.stringify({ t: 'settings', voice: true }))
  await game.until((m) => m.t === 'saved' && !m.ok)
  assert.ok(!game.seen.some((m) => m.t === 'voice' || m.t === 'settings'))
  phone.send(JSON.stringify({ t: 'settings', voice: false }))
  await game.until((m) => m.t === 'voice' && m.voice === false)
  await assert.rejects(app.close(), /could not be saved/i)
})

// Holds every save until the test says how it ends. Call it before boot, so cleaning up frees the saves first.
function holdSaves(t) {
  const real = fs.writeFile, waiting = []
  let held = true
  const swap = (f) => { fs.writeFile = f; syncBuiltinESMExports() }
  swap(async (to, ...rest) => {
    if (held && String(to).endsWith('.tmp')) await new Promise((ok, bad) => waiting.push({ ok, bad }))
    return real(to, ...rest)
  })
  const next = async () => { while (!waiting.length) await new Promise((ok) => setTimeout(ok, 5)); return waiting.shift() }
  t.after(() => { held = false; for (const w of waiting) w.ok(); swap(real) })
  return { pass: async () => (await next()).ok(), fail: async () => (await next()).bad(new Error('disk full')) }
}

test('a new page and a start over do not show the voice as on before that is saved', async (t) => {
  const saves = holdSaves(t)
  const { app } = await boot(t, JSON.stringify({ version: 1, settings: { voice: false, motion: false } }))
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'state')
  phone.send(JSON.stringify({ t: 'settings', voice: true, motion: true }))
  await phone.until((m) => m.t === 'sound')
  const late = connect(app.port)
  const { voice, motion } = (await late.until((m) => m.t === 'state')).settings
  assert.deepEqual({ voice, motion }, { voice: false, motion: false })
  phone.seen.length = 0
  phone.send(JSON.stringify({ t: 'reset' }))
  assert.equal((await phone.until((m) => m.t === 'state')).settings.voice, false)
  assert.ok(!phone.seen.some((m) => m.t === 'settings'))
  await saves.pass()
  await saves.pass()
  assert.equal((await phone.until((m) => m.t === 'settings')).settings.voice, true) // told once it is saved
  const later = connect(app.port)
  assert.equal((await later.until((m) => m.t === 'state')).settings.voice, true)
})

test('a switch-on saved just before a failed start over is still told', async (t) => {
  const saves = holdSaves(t)
  const { app } = await boot(t, JSON.stringify({ version: 1, settings: { voice: false, motion: false } }))
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'state')
  phone.send(JSON.stringify({ t: 'settings', voice: true, motion: true }))
  await phone.until((m) => m.t === 'sound')
  phone.seen.length = 0
  phone.send(JSON.stringify({ t: 'reset' }))
  await phone.until((m) => m.t === 'state')
  await saves.pass()
  await saves.fail()
  const { voice, motion } = (await phone.until((m) => m.t === 'settings')).settings
  assert.deepEqual({ voice, motion }, { voice: true, motion: true })
})

test('a failed voice-off is not told after a newer voice-on', async (t) => {
  const saves = holdSaves(t)
  const { app } = await boot(t)
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'state')
  phone.send(JSON.stringify({ t: 'settings', voice: false }))
  phone.send(JSON.stringify({ t: 'settings', voice: true }))
  await phone.until((m) => m === phone.seen.filter((x) => x.t === 'sound')[1])
  await saves.fail()
  await saves.pass()
  await phone.until((m) => m.t === 'settings' && m.settings.voice)
  assert.deepEqual(phone.seen.filter((m) => m.t === 'settings').map((m) => m.settings.voice), [true])
})

test('a damaged save is kept aside', async (t) => {
  const { app, dir } = await boot(t, '{"version":1,')
  const phone = connect(app.port)
  const { voice, motion, roam } = (await phone.until((m) => m.t === 'state')).settings
  assert.deepEqual({ voice, motion, roam }, { voice: false, motion: false, roam: false }) // nothing starts switched on
  await app.close()
  assert.ok((await readdir(dir)).some((f) => f.includes('damaged')))
})

test('what replaces a damaged save is on disk before anything else happens', async (t) => {
  const { file } = await boot(t, '{"version":1,')
  const { voice, motion } = JSON.parse(await readFile(file, 'utf8')).settings // as after a power cut right now
  assert.deepEqual({ voice, motion }, { voice: false, motion: false })
})

test('when a damaged save cannot be replaced, the next start still has nothing switched on', async (t) => {
  const real = fs.writeFile
  const swap = (f) => { fs.writeFile = f; syncBuiltinESMExports() }
  t.after(() => swap(real))
  swap(async (to, ...rest) => { if (String(to).endsWith('.tmp')) throw new Error('disk full'); return real(to, ...rest) })
  const { app, dir, file } = await boot(t, '{"version":1,')
  await assert.rejects(app.close(), /could not be saved/i)
  assert.equal(await readFile(file, 'utf8'), '{"version":1,') // still there, so it is found damaged again
  swap(real)
  const again = await startServer({ port: 0, dist: dir, file, log() {} })
  t.after(() => again.close().catch(() => {}))
  const { voice, motion } = again.universe.state.settings
  assert.deepEqual({ voice, motion }, { voice: false, motion: false })
  const aside = (await readdir(dir)).filter((f) => f.includes('damaged'))
  assert.equal(aside.length, 1)
  assert.equal(await readFile(path.join(dir, aside[0]), 'utf8'), '{"version":1,')
})

// Tells in which order saves are synced and renamed. fail(name) may give the error code for syncing that file or folder.
function watchDisk(t, fail = () => null) {
  const { open, rename } = fs, log = []
  const swap = (o, r) => { fs.open = o; fs.rename = r; syncBuiltinESMExports() }
  swap(async (to, ...rest) => {
    const f = await open(to, ...rest), name = path.basename(String(to)), real = f.sync.bind(f)
    f.sync = async () => {
      log.push(`sync ${name}`)
      const code = fail(name)
      if (code) throw Object.assign(new Error(code), { code })
      return real()
    }
    return f
  }, async (from, to) => { log.push('rename'); return rename(from, to) })
  t.after(() => swap(open, rename))
  return log
}

test('a save counts only once the file and then its new name are synced to the disk', async (t) => {
  const log = watchDisk(t)
  const { app, dir } = await boot(t)
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'state')
  phone.send(JSON.stringify({ t: 'settings', nickname: 'Ada' }))
  await phone.until((m) => m.t === 'settings')
  assert.deepEqual(log, ['sync universe.json.tmp', 'rename', `sync ${path.basename(dir)}`])
})

test('a save whose file cannot be synced has failed, and the old one stays', async (t) => {
  let bad = true
  watchDisk(t, (name) => (bad && name.endsWith('.tmp') ? 'EIO' : null))
  const { app, file } = await boot(t, '{"version":1,"names":{"old":"x"}}')
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'state')
  phone.send(JSON.stringify({ t: 'reset' }))
  assert.equal((await phone.until((m) => m.t === 'saved' && !m.ok)).erasing, true)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).names, { old: 'x' })
  phone.seen.length = 0
  bad = false // tried again by itself
  await phone.until((m) => m.t === 'saved' && m.ok && m.all && !m.erasing)
})

test('a folder that has no sync does not fail a save, a folder with a broken disk does', async (t) => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform')
  t.after(() => Object.defineProperty(process, 'platform', real))
  // Windows cannot sync a folder and says so with EPERM. Elsewhere that is a real refusal.
  for (const [code, ok, platform] of [['EINVAL', true, 'linux'], ['EPERM', true, 'win32'], ['EPERM', false, 'linux'], ['EIO', false, 'linux']]) await t.test(`${code} on ${platform}`, async (t) => {
    Object.defineProperty(process, 'platform', { ...real, value: platform })
    const log = watchDisk(t, (name) => (name.startsWith('myverse-') ? code : null))
    const { app } = await boot(t)
    const phone = connect(app.port)
    await phone.until((m) => m.t === 'state')
    await phone.until((m) => m.t === 'saved')
    phone.seen.length = 0
    phone.send(JSON.stringify({ t: 'settings', nickname: 'Ada' }))
    assert.equal((await phone.until((m) => m.t === 'saved')).ok, ok)
    assert.ok(log.some((l) => l.startsWith('sync myverse-')))
  })
})

test('a folder that may not be opened fails the save, which is told and tried again', { skip: process.platform === 'win32' }, async (t) => {
  const real = fs.open
  const swap = (f) => { fs.open = f; syncBuiltinESMExports() }
  t.after(() => swap(real))
  const { app, dir } = await boot(t)
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'saved')
  phone.seen.length = 0
  swap(async (to, ...rest) => {
    if (String(to) === dir) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' })
    return real(to, ...rest)
  })
  phone.send(JSON.stringify({ t: 'settings', nickname: 'Ada' }))
  assert.equal((await phone.until((m) => m.t === 'saved')).ok, false)
  phone.seen.length = 0
  swap(real)
  await phone.until((m) => m.t === 'saved' && m.ok && m.all)
})

test('a damaged save is replaced only by one that is synced', async (t) => {
  let bad = true
  const log = watchDisk(t, (name) => (bad && name.endsWith('.tmp') ? 'EIO' : null))
  const { app, dir, file } = await boot(t, '{"version":1,')
  assert.equal(await readFile(file, 'utf8'), '{"version":1,')
  bad = false
  log.length = 0
  app.universe.handle({ t: 'touch' })
  await app.close()
  const folder = `sync ${path.basename(dir)}`
  assert.deepEqual(log, ['sync universe.json.tmp', folder, 'rename', folder]) // the damaged one's other name, then the new save
  assert.equal((await readdir(dir)).filter((f) => f.includes('damaged')).length, 1)
})

test('a save that cannot be opened stops the start and is left alone', async (t) => {
  const real = fs.readFile
  const swap = (f) => { fs.readFile = f; syncBuiltinESMExports() }
  t.after(() => swap(real))
  swap(async (from, ...rest) => {
    if (String(from).endsWith('universe.json')) throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' })
    return real(from, ...rest)
  })
  const dir = await mkdtemp(path.join(os.tmpdir(), 'myverse-')), file = path.join(dir, 'universe.json')
  await writeFile(file, '{"version":1}')
  const start = startServer({ port: 0, dist: dir, file, log() {} })
  t.after(() => start.then((app) => app.close(), () => {}))
  await assert.rejects(start, /could not be opened.*left as it is.*EIO/)
  assert.deepEqual(await readdir(dir), ['universe.json'])
  assert.equal(await real(file, 'utf8'), '{"version":1}')
})

// In small steps, because each line leaves from a timer that the line before it started.
const pass = (t, ms) => { for (let i = 0; i < ms; i += 5) t.mock.timers.tick(5) }

test('the body protocol: waits for ready, sends moods and speech, reports touches', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  let port
  const sent = [], touches = [], status = []
  class Serial extends EventEmitter {
    constructor(o) { super(); port = this; assert.equal(o.baudRate, 9600) }
    open(cb) { this.isOpen = true; cb(null) }
    write(s) { sent.push(s.trim()) }
    close() { this.isOpen = false; this.emit('close') }
  }
  const body = await createBody({ path: 'x', Serial, log() {}, onTouch: (w) => touches.push(w), onStatus: (s) => status.push(s) })
  const settings = { voice: false, motion: false }
  body.settings(settings)
  body.react({ mood: 'wow', say: 'hi' }, settings)
  assert.deepEqual(sent, []) // the Arduino has not said it is ready
  port.emit('data', Buffer.from('R\r\nT he'))
  port.emit('data', Buffer.from('ad\r\n'))
  body.react({ mood: 'wow', say: 'hi' }, settings)
  pass(t, 50)
  assert.deepEqual(sent, ['E 0', 'M wow', 'S 1']) // one at a time, only the newest of each kind
  assert.deepEqual(touches, ['head'])
  body.close()
  assert.deepEqual(status, [true, false])
})

test('the body is told again and again whether it may move, and a late open is closed', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const sent = []
  let port, opened
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { opened = () => { this.isOpen = true; cb(null) } }
    write(s) { sent.push(s.trim()) }
    close() { this.isOpen = false; this.emit('close') }
  }
  const make = () => createBody({ path: 'x', Serial, log() {}, onTouch() { sent.push('touch') }, onStatus() {} })
  let body = await make()
  opened()
  port.emit('data', Buffer.from('R\n'))
  body.settings({ voice: true, motion: false })
  pass(t, 50)
  sent.length = 0
  pass(t, 4000)
  assert.deepEqual(sent, ['E 0', 'E 0']) // one lost byte cannot leave the motors on
  body.close()

  body = await make()
  body.close()
  sent.length = 0
  opened()
  assert.equal(port.isOpen, false)
  port.emit('data', Buffer.from('R\nT head\n'))
  assert.deepEqual(sent, [])
})

test('the wheels turn only when allowed, stop by themselves, and follow only a tag', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const sent = []
  let port
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write(s) { if (s.startsWith('W')) sent.push(s.trim()) }
    close() { this.isOpen = false }
  }
  const last = () => { pass(t, 50); return sent.at(-1) } // lines leave one at a time
  const make = (tag) => createBody({ path: 'x', Serial, tag, log() {}, onTouch() {}, onStatus() {} })
  let body = await make()
  port.emit('data', Buffer.from('R\n'))
  body.drive(0, 1)
  last()
  assert.deepEqual(sent, ['W 0 0']) // driving is off until a grown-up allows it
  body.settings({ voice: true, motion: true, roam: true })
  last()
  sent.length = 0
  body.drive(0, 1)
  assert.deepEqual(sent, ['W 60 60'])
  t.mock.timers.tick(600)
  assert.deepEqual(sent, ['W 60 60', 'W 0 0']) // nobody holding the button
  body.drive(1, 0)
  assert.equal(last(), 'W 25 -25') // turning on the spot is gentler than driving
  body.drive(-1, 0)
  assert.equal(last(), 'W -25 25')
  body.drive(1, 5)
  assert.equal(last(), 'W 60 24') // never faster than the top speed
  assert.equal(body.follow(true), false) // no tag reader, so no following
  body.settings({ voice: true, motion: false, roam: true })
  assert.equal(last(), 'W 0 0')
  body.close()

  body = await make(true)
  port.emit('data', Buffer.from('R\n'))
  body.settings({ voice: true, motion: true, roam: true })
  assert.equal(body.follow(true), true)
  last()
  sent.length = 0
  body.seen(0, 3)
  assert.deepEqual(sent, ['W 48 48'])
  body.seen(-170, 0.5)
  assert.equal(last(), 'W -25 25') // a sharp turn is held to the same limit
  body.seen(30, 0.5)
  assert.equal(last(), 'W 15 -15') // close enough: turn to face, do not come nearer
  // The tag is worn high above the radios, so Nova stops while the tag is still 1.3 m away:
  // about 1 m along the floor, and never at the child's heels.
  body.seen(0, 1.25)
  assert.equal(last(), 'W 0 0')
  body.seen(0, 1.0)
  assert.equal(last(), 'W 0 0')
  body.seen(0, 1.6)
  assert.equal(last(), 'W 24 24') // slow on the way in
  body.seen(0, 2.5)
  assert.equal(last(), 'W 48 48')
  t.mock.timers.tick(1100)
  assert.equal(last(), 'W 0 0') // the tag went quiet
  body.drive(0, -1)
  assert.equal(body.following(), false)
  body.close()
})

test('the body passes on why it stopped, and following ends at an edge, a tilt, a stuck wheel or a fault', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const sent = [], events = []
  let port
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write(s) { if (s.startsWith('W')) sent.push(s.trim()) }
    close() { this.isOpen = false }
  }
  const last = () => { pass(t, 50); return sent.at(-1) }
  const hear = (s) => port.emit('data', Buffer.from(s))
  const body = await createBody({ path: 'x', Serial, tag: true, log() {}, onTouch() {}, onStatus() {}, onEvent: (w) => events.push(w) })
  hear('R\n')
  body.settings({ voice: true, motion: true, roam: true })
  for (const why of ['stair', 'tilt', 'stall', 'fault']) {
    assert.equal(body.follow(true), true)
    body.seen(0, 3)
    hear(`X ${why}\r\n`)
    assert.equal(last(), 'W 0 0', why)
    assert.equal(body.following(), false, why)
    body.seen(0, 3)
    assert.equal(last(), 'W 0 0', why) // the tag cannot start it again by itself
  }
  assert.deepEqual(events, ['stair', 'tilt', 'stall', 'fault'])
  events.length = 0
  hear('X fault\nX nonsense\nX toString\nX\n') // a repeat and noise are not news
  assert.deepEqual(events, [])
  body.follow(true)
  hear('X fault\n') // but a repeat still ends following that was started since
  assert.equal(body.following(), false)
  assert.deepEqual(events, ['fault'])
  hear('X ok\n')
  assert.equal(body.reason(), null)
  body.follow(true)
  hear('X near\n')
  assert.equal(body.following(), true) // it only waits for the way to clear
  assert.equal(body.reason(), 'near')
  hear('R\n') // switched off and on
  assert.equal(body.reason(), null)
  assert.deepEqual(events, ['fault', null, 'near', null])
  body.close()
})

function pretend(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const it = { sent: [], events: [], ms: 0 }
  class Serial extends EventEmitter {
    constructor() { super(); it.port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write(s) { it.sent.push({ line: s.trim(), at: it.ms }) }
    close() { this.isOpen = false }
  }
  it.pass = (ms) => { for (let i = 0; i < ms; i += 5) { it.ms += 5; t.mock.timers.tick(5) } }
  it.hear = (s) => it.port.emit('data', Buffer.from(s))
  it.make = (tag) => createBody({ path: 'x', Serial, tag, log() {}, onTouch() {}, onStatus() {}, onEvent: (w) => it.events.push(w) })
  it.last = (kind) => it.sent.findLast((l) => l.line[0] === kind)?.line
  return it
}

test('the heartbeat reaches the Arduino well within half a second while moving is on, also when busy', async (t) => {
  const it = pretend(t), body = await it.make()
  it.hear('R\n')
  it.pass(3000)
  assert.ok(!it.sent.some((l) => l.line === 'E 1')) // moving starts switched off
  body.settings({ voice: true, motion: true, roam: true })
  it.pass(50)
  it.sent.length = 0
  for (let i = 0; i < 100; i++) { // two phones driving, and Nova talking
    body.drive(0, 1); body.drive(1, 0)
    if (i % 5 === 0) body.react({ mood: 'wow', say: 'hi' }, { voice: false })
    it.pass(50)
  }
  const beats = it.sent.filter((l) => l.line === 'E 1').map((l) => l.at)
  const gaps = beats.slice(1).map((at, i) => at - beats[i])
  assert.ok(gaps.length > 20 && Math.max(...gaps) <= 250, `longest gap ${Math.max(...gaps)} ms`) // even with one lost it is in time
  it.sent.length = 0
  body.settings({ voice: true, motion: false, roam: true })
  it.pass(3000)
  assert.equal(it.sent[0].line, 'E 0')
  assert.ok(!it.sent.some((l) => l.line === 'E 1'))
  body.close()
})

test('following stops within half a second of the last tag reading, and never acts on an old one', async (t) => {
  const it = pretend(t), body = await it.make(true)
  it.hear('R\n')
  body.settings({ voice: true, motion: true, roam: true })
  body.follow(true)
  body.seen(0, 3)
  it.pass(450)
  assert.equal(it.last('W'), 'W 48 48')
  it.pass(70)
  assert.equal(it.last('W'), 'W 0 0')
  assert.equal(body.following(), true) // it waits for the tag
  for (const age of [500, 2000, -1, NaN]) body.seen(0, 3, age)
  it.pass(50)
  assert.equal(it.last('W'), 'W 0 0')
  assert.deepEqual(it.events, ['tag'])
  body.seen(0, 3, 300) // measured a while ago already, so it counts for less time
  it.pass(150)
  assert.equal(it.last('W'), 'W 48 48')
  assert.equal(body.reason(), null)
  it.pass(100)
  assert.equal(it.last('W'), 'W 0 0')
  body.drive(0, 1) // steering by hand ends following, and the tag has no more say
  it.pass(20)
  assert.equal(body.reason(), null)
  for (let i = 0; i < 5; i++) { body.drive(0, 1); it.pass(200) }
  assert.equal(it.last('W'), 'W 60 60')
  assert.deepEqual(it.events, ['tag', null, 'tag', null])
  body.close()
})

test('every stop the Arduino can report has words, ends following, and says when the go button is needed', async (t) => {
  const sketch = await readFile(new URL('../firmware/nova/nova.ino', import.meta.url), 'utf8')
  const words = [...sketch.match(/STOPS\[STOP_KINDS\] = \{(.*)\}/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1])
  const kinds = sketch.match(/enum Stop \{ (.*), STOP_KINDS \}/)[1].split(', ')
  assert.equal(words.length, kinds.length)
  const it = pretend(t), body = await it.make(true)
  it.hear('R\n')
  body.settings({ voice: true, motion: true, roam: true })
  for (const why of words.filter((w) => w !== 'ok')) {
    assert.ok(STOPS[why], why)
    body.follow(true)
    it.hear(`X ${why}\n`)
    assert.equal(body.reason(), why)
    assert.equal(body.following(), why === 'near', why)
  }
  // Those that last until the go button is pressed say so, in both places.
  // Only the Pi can tell a restart of its own doing from one that nobody asked for.
  assert.deepEqual([...words.slice(kinds.indexOf('START')), 'restart'].sort(), [...NEEDS_BUTTON].sort())
  for (const [why, say] of Object.entries(STOPS)) assert.equal(/press the small go button on my back/i.test(say), NEEDS_BUTTON.has(why), why)
  body.close()
})

test('after every start the Arduino waits for the go button, and the Pi says why', async (t) => {
  const it = pretend(t), body = await it.make(true)
  it.hear('R\nX start\nX start\n') // opening the port restarts it
  assert.equal(body.reason(), 'start')
  assert.match(STOPS.start, /awake/)
  body.settings({ voice: true, motion: true, roam: true })
  body.follow(true)
  it.hear('X start\n') // following does not begin by itself once the button is pressed
  assert.equal(body.following(), false)
  it.hear('X ok\n')
  assert.equal(body.reason(), null)
  body.follow(true)
  it.hear('R\n') // nobody opened the port, so it restarted by itself
  it.hear('X start\n')
  assert.equal(body.reason(), 'restart')
  assert.equal(body.following(), false)
  it.hear('X ok\nX stall\nR\nX start\n') // the hair may still be in the wheel
  assert.equal(body.reason(), 'stall')
  it.hear('X ok\n')
  assert.equal(body.reason(), null)
  it.port.emit('close') // the lead was pulled and put back
  it.pass(3100)
  it.hear('R\nX start\n')
  assert.equal(body.reason(), 'start')
  body.close()
})

test('with driving off, Nova only says why it stopped when the go button is needed', async (t) => {
  let port
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write() {}
    close() { this.isOpen = false }
  }
  const { app } = await boot(t, JSON.stringify({ version: 1, settings: { motion: true, roam: false } }), { serial: 'x', Serial })
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'roam')
  port.emit('data', Buffer.from('R\nX stair\nX ok\nX tilt\n'))
  await phone.until((m) => m.t === 'nova')
  assert.deepEqual(phone.seen.filter((m) => m.t === 'nova').map((m) => m.say), [STOPS.tilt])
  await app.close()
})

test('many phones driving at once cannot hold up a stop', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const sent = []
  let port
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write(s) { sent.push(s) }
    close() { this.isOpen = false }
  }
  const body = await createBody({ path: 'x', Serial, log() {}, onTouch() {}, onStatus() {} })
  const on = { voice: true, motion: true, roam: true }
  port.emit('data', Buffer.from('R\n'))
  body.settings(on)
  pass(t, 100)
  sent.length = 0
  for (let ms = 0; ms < 1000; ms += 5) { body.drive(ms % 2, -1); t.mock.timers.tick(5) } // 200 a second
  assert.ok(sent.join('').length < 800, 'more than the 9600 baud link carries') // about 960 bytes a second
  body.react({ mood: 'curious', say: 'hi' }, { voice: false })
  pass(t, 100)
  body.drive(0, 1); body.drive(0, -1)
  sent.length = 0
  body.stop()
  pass(t, 100)
  assert.equal(sent[0], 'W 0 0\n')
  assert.equal(sent.filter((l) => l[0] === 'W').length, 1) // the waiting drive is gone
  body.drive(0, 1); body.react({ mood: 'wow', say: 'hi' }, { voice: false }); body.drive(0, -1)
  sent.length = 0
  body.settings({ ...on, motion: false })
  pass(t, 100)
  assert.deepEqual(sent.slice(0, 2), ['E 0\n', 'W 0 0\n']) // ahead of the mood and speech
  assert.ok(!sent.some((l) => /^W -?[1-9]/.test(l)))
  body.settings(on)
  pass(t, 100)
  sent.length = 0
  for (let i = 0; i < 5; i++) { body.drive(0, 1); t.mock.timers.tick(200) }
  assert.equal(sent.filter((l) => l === 'W 60 60\n').length, 5) // one phone's normal driving is all sent
  body.close()
})

test('the companion is told why the robot stopped, and Nova says so once', async (t) => {
  let port
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write() {}
    close() { this.isOpen = false }
  }
  const { app } = await boot(t, null, { serial: 'x', Serial })
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'roam' && m.stop === null)
  port.emit('data', Buffer.from('R\nX tilt\nX ok\n')) // carried about with driving switched off: nothing to say
  await phone.until((m) => m.t === 'roam' && m.stop === 'tilt')
  phone.send(JSON.stringify({ t: 'settings', motion: true, roam: true }))
  await phone.until((m) => m.t === 'settings')
  assert.ok(!phone.seen.some((m) => m.t === 'nova'))
  port.emit('data', Buffer.from('X stair\nX ok\nX stair\n'))
  await phone.until((m) => m.t === 'nova')
  const late = connect(app.port)
  await late.until((m) => m.t === 'roam' && m.stop === 'stair') // a phone opened afterwards sees it too
  assert.deepEqual(phone.seen.filter((m) => m.t === 'nova').map((m) => m.say), ['I stopped at an edge.'])
  assert.equal(phone.seen.filter((m) => m.t === 'roam').at(-1).stop, 'stair')
  await app.close()
})

test('the wheels are not allowed to turn until switching driving on is saved', async (t) => {
  let port
  const sent = []
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write(line) { sent.push(String(line)) }
    close() { this.isOpen = false }
  }
  const saves = holdSaves(t)
  const { app } = await boot(t, JSON.stringify({ version: 1, settings: { motion: true, roam: false } }), { serial: 'x', Serial })
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'roam')
  port.emit('data', Buffer.from('R\n'))
  phone.send(JSON.stringify({ t: 'settings', roam: true }))
  await phone.until((m) => m.t === 'sound')
  phone.send(JSON.stringify({ t: 'drive', x: 0, y: 1 }))
  await new Promise((ok) => setTimeout(ok, 300))
  assert.ok(!sent.some((l) => /^W -?[1-9]/.test(l)))
  await saves.pass()
  await phone.until((m) => m.t === 'settings' && m.settings.roam)
  phone.send(JSON.stringify({ t: 'drive', x: 0, y: 1 }))
  await new Promise((ok) => setTimeout(ok, 300))
  assert.ok(sent.some((l) => /^W [1-9]/.test(l)))
})

test('a switch-off made after a start over is not told as saved by an older save', async (t) => {
  const saves = holdSaves(t)
  const { app } = await boot(t, JSON.stringify({ version: 1, settings: { motion: true } }))
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'state')
  phone.send(JSON.stringify({ t: 'settings', nickname: 'Pip' }))
  await phone.until((m) => m.t === 'sound')
  phone.send(JSON.stringify({ t: 'reset' }))
  await phone.until((m) => m.t === 'state' && phone.seen.indexOf(m) > 0)
  phone.send(JSON.stringify({ t: 'settings', motion: false }))
  await phone.until((m) => m === phone.seen.filter((x) => x.t === 'sound')[1])
  phone.seen.length = 0
  await saves.pass()
  assert.equal((await phone.until((m) => m.t === 'settings')).settings.motion, true)
})

test('after a switch-off that is not saved yet, switching on again waits for its own save', async (t) => {
  let port
  const sent = []
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write(line) { sent.push(String(line)) }
    close() { this.isOpen = false }
  }
  const saves = holdSaves(t)
  const { app } = await boot(t, JSON.stringify({ version: 1, settings: { motion: true, roam: true } }), { serial: 'x', Serial })
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'roam')
  port.emit('data', Buffer.from('R\n'))
  phone.send(JSON.stringify({ t: 'reset' }))
  phone.send(JSON.stringify({ t: 'settings', roam: false }))
  phone.send(JSON.stringify({ t: 'settings', roam: true }))
  await phone.until((m) => m === phone.seen.filter((x) => x.t === 'sound')[1])
  sent.length = 0
  phone.send(JSON.stringify({ t: 'drive', x: 0, y: 1 }))
  await new Promise((ok) => setTimeout(ok, 300))
  assert.ok(!sent.some((l) => /^W -?[1-9]/.test(l)))
  const late = connect(app.port)
  assert.equal((await late.until((m) => m.t === 'state')).settings.roam, false) // the screen says the same as the robot
  await saves.pass()
  await saves.pass()
  await saves.pass()
  await phone.until(() => phone.seen.filter((m) => m.t === 'settings').length === 3 && phone.seen.at(-1))
  phone.send(JSON.stringify({ t: 'drive', x: 0, y: 1 }))
  await new Promise((ok) => setTimeout(ok, 300))
  assert.ok(sent.some((l) => /^W [1-9]/.test(l)))
})

test('switched off and on again, it is not shown as on by an older save, also after a start over', async (t) => {
  for (const reset of [false, true]) await t.test(reset ? 'with a start over' : 'without', async (t) => {
    const saves = holdSaves(t)
    const { app } = await boot(t, JSON.stringify({ version: 1, settings: { voice: true, motion: true, roam: true } }))
    const phone = connect(app.port)
    await phone.until((m) => m.t === 'saved')
    phone.send(JSON.stringify({ t: 'settings', nickname: 'Pip' }))
    await phone.until((m) => m.t === 'sound')
    if (reset) phone.send(JSON.stringify({ t: 'reset' }))
    for (const on of [false, true]) phone.send(JSON.stringify({ t: 'settings', voice: on, motion: on, roam: on }))
    await phone.until((m) => m === phone.seen.filter((x) => x.t === 'sound')[2])
    await saves.pass()
    const { voice, motion, roam } = (await phone.until((m) => m.t === 'settings')).settings
    assert.deepEqual({ voice, motion, roam }, { voice: false, motion: false, roam: false })
    for (let i = reset ? 3 : 2; i > 0; i--) await saves.pass()
    await phone.until((m) => m.t === 'settings' && m.settings.voice && m.settings.motion && m.settings.roam) // told once it is saved
  })
})

test('a page is told that everything it was sent is saved only when it is', async (t) => {
  const saves = holdSaves(t)
  const { app } = await boot(t)
  const game = connect(app.port)
  assert.equal((await game.until((m) => m.t === 'saved')).all, true)
  game.seen.length = 0
  game.send(JSON.stringify({ t: 'life', world: 'sol:Mars', genome: 'A'.repeat(24) }))
  await game.until((m) => m.t === 'world')
  // A page that connects now is sent the creature, but it is not on disk yet.
  const late = connect(app.port)
  const news = await late.until((m) => m.t === 'saved')
  assert.equal(late.seen[0].worlds['sol:Mars'].creatures.length, 1)
  assert.deepEqual([news.ok, news.all], [true, false])
  assert.ok(!game.seen.some((m) => m.t === 'saved'))
  await saves.pass()
  await Promise.all([game, late].map((p) => p.until((m) => m.t === 'saved' && m.all)))
})

test('a start over is told as not saved yet until it is, and is tried again', async (t) => {
  const saves = holdSaves(t)
  const { app, file } = await boot(t, JSON.stringify({ version: 1, names: { 'u:1': 'Old' }, settings: { nickname: 'Ada' } }))
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'saved')
  phone.seen.length = 0
  phone.send(JSON.stringify({ t: 'reset' }))
  await phone.until((m) => m.t === 'state')
  assert.equal(phone.seen[0].erasing, true) // told before the empty adventure is shown
  await saves.fail()
  assert.equal((await phone.until((m) => m.t === 'saved' && !m.ok)).erasing, true)
  const late = connect(app.port)
  assert.equal((await late.until((m) => m.t === 'saved')).erasing, true)
  assert.equal(JSON.parse(await readFile(file, 'utf8')).settings.nickname, 'Ada')
  await saves.pass() // nobody did anything: the server tries again by itself
  await phone.until((m) => m.t === 'saved' && m.ok && !m.erasing)
  const { names, settings } = JSON.parse(await readFile(file, 'utf8'))
  assert.deepEqual([names, settings.nickname], [{}, 'Explorer'])
})

test('once a start over is saved, the damaged saves set aside are removed, and nothing else', async (t) => {
  const lines = [], saves = holdSaves(t)
  const booting = boot(t, '{"version":1,', { log: (l) => lines.push(l) })
  await saves.pass()
  const { app, dir, file } = await booting
  const others = ['universe.json.damaged-notes', 'other.json.damaged-1', 'universe.json.bak']
  for (const f of [...others, 'universe.json.damaged-1']) await fs.writeFile(path.join(dir, f), 'x')
  const copies = async () => (await readdir(dir)).filter((f) => /^universe\.json\.damaged-\d+$/.test(f)).length
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'saved')
  phone.seen.length = 0
  phone.send(JSON.stringify({ t: 'reset' }))
  await saves.fail()
  await phone.until((m) => m.t === 'saved' && !m.ok)
  assert.equal(await copies(), 2) // not saved yet, so they stay
  await saves.pass()
  await phone.until((m) => m.t === 'saved' && m.ok && !m.erasing)
  assert.equal(await copies(), 0)
  for (const f of others) assert.ok((await readdir(dir)).includes(f))
  assert.equal(lines.filter((l) => l.includes('are removed')).length, 1)
  assert.equal(JSON.parse(await readFile(file, 'utf8')).version, 1)
})

test('a damaged save that cannot be removed does not fail the start over', async (t) => {
  const lines = []
  const { app, dir } = await boot(t, null, { log: (l) => lines.push(l) })
  await mkdir(path.join(dir, 'universe.json.damaged-1')) // a folder cannot be removed as a file
  await writeFile(path.join(dir, 'universe.json.damaged-2'), 'x')
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'saved')
  phone.seen.length = 0
  phone.send(JSON.stringify({ t: 'reset' }))
  assert.equal((await phone.until((m) => m.t === 'saved' && !m.erasing)).ok, true)
  assert.ok(!(await readdir(dir)).includes('universe.json.damaged-2'))
  assert.equal(lines.filter((l) => l.startsWith('Could not remove')).length, 1)
})

test('a damaged save that could not be removed is tried again, also when the server closes', async (t) => {
  const lines = []
  const { app, dir } = await boot(t, null, { log: (l) => lines.push(l) })
  const stuck = path.join(dir, 'universe.json.damaged-1')
  await mkdir(stuck) // a folder cannot be removed as a file
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'saved')
  phone.seen.length = 0
  phone.send(JSON.stringify({ t: 'reset' }))
  await phone.until((m) => m.t === 'saved' && !m.erasing)
  await rmdir(stuck)
  await writeFile(stuck, 'x') // now it can go
  await app.close() // nothing new to save, yet the removal is owed
  assert.ok(!(await readdir(dir)).includes('universe.json.damaged-1'))
  assert.equal(lines.filter((l) => l.includes('are removed')).length, 1)
})

test('a creature set free just after someone else started over does not land in the new adventure', async (t) => {
  const { app } = await boot(t)
  const game = connect(app.port), phone = connect(app.port)
  const { run } = await game.until((m) => m.t === 'state')
  await phone.until((m) => m.t === 'state')
  phone.seen.length = 0
  phone.send(JSON.stringify({ t: 'reset' }))
  const next = (await phone.until((m) => m.t === 'state')).run
  const free = (run) => game.send(JSON.stringify({ t: 'life', world: 'sol:Mars', genome: randomGenome(), run }))
  free(run)
  free(next)
  await phone.until((m) => m.t === 'world')
  assert.equal(app.universe.world('sol:Mars').creatures.length, 1)
})

// A body that writes down every line it is sent.
function robot() {
  const it = { sent: [], port: null }
  it.Serial = class extends EventEmitter {
    constructor() { super(); it.port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write(line) { it.sent.push(String(line).trim()) }
    close() { this.isOpen = false }
  }
  return it
}
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms))
const moving = JSON.stringify({ version: 1, settings: { motion: true } })

test('moving off stops the robot at once, and is told as done only when it is on disk', async (t) => {
  const saves = holdSaves(t), it = robot()
  const { app, file, dir } = await boot(t, moving, { serial: 'x', Serial: it.Serial })
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'saved')
  it.port.emit('data', Buffer.from('R\n'))
  await pause(50)
  assert.equal(it.sent.findLast((l) => l[0] === 'E'), 'E 1')
  phone.seen.length = 0
  phone.send(JSON.stringify({ t: 'settings', motion: false }))
  assert.deepEqual((await phone.until((m) => m.t === 'saved')).pending, { motion: false })
  await pause(50)
  assert.equal(it.sent.findLast((l) => l[0] === 'E'), 'E 0') // stopped, though nothing is saved
  assert.equal(JSON.parse(await readFile(file, 'utf8')).settings.motion, true)
  assert.ok(!phone.seen.some((m) => m.t === 'settings'))
  const late = connect(app.port)
  assert.deepEqual((await late.until((m) => m.t === 'state')).pending, { motion: false }) // a new page is not told it is done either
  await saves.fail()
  const failed = await phone.until((m) => m.t === 'saved' && !m.ok)
  assert.deepEqual(failed.pending, { motion: false })
  assert.ok(!phone.seen.some((m) => m.t === 'settings'))
  await saves.pass() // tried again by itself
  const done = await phone.until((m) => m.t === 'settings')
  assert.deepEqual([done.settings.motion, done.pending], [false, undefined])
  assert.equal(phone.seen.findLast((m) => m.t === 'saved').pending, undefined)
  assert.equal(JSON.parse(await readFile(file, 'utf8')).settings.motion, false)
  const again = await startServer({ port: 0, dist: dir, file, log() {} }) // as after a power cut right now
  t.after(() => again.close().catch(() => {}))
  assert.equal(again.universe.state.settings.motion, false)
})

test('moving on reaches the robot only once it is on disk', async (t) => {
  const saves = holdSaves(t), it = robot()
  const { app } = await boot(t, JSON.stringify({ version: 1, settings: { motion: false } }), { serial: 'x', Serial: it.Serial })
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'saved')
  it.port.emit('data', Buffer.from('R\n'))
  phone.seen.length = 0
  phone.send(JSON.stringify({ t: 'settings', motion: true }))
  assert.deepEqual((await phone.until((m) => m.t === 'saved')).pending, { motion: true })
  await saves.fail()
  await phone.until((m) => m.t === 'saved' && !m.ok)
  await pause(50)
  assert.ok(!it.sent.includes('E 1'))
  await saves.pass()
  await phone.until((m) => m.t === 'settings' && m.settings.motion)
  await pause(50)
  assert.equal(it.sent.findLast((l) => l[0] === 'E'), 'E 1')
})

test('the robot may not move at the start unless a save clearly says so', async (t) => {
  for (const [saved, motion, copies] of [
    [null, false, 0], ['', false, 1], ['{"version":1,', false, 1], ['null', false, 1], ['{}', false, 1], ['{"version":2,"settings":{"motion":true}}', false, 1],
    ['{"version":1}', false, 0], ['{"version":1,"settings":{"motion":"yes"}}', false, 0], [moving, true, 0],
  ]) await t.test(String(saved), async (t) => {
    const it = robot(), dir = await mkdtemp(path.join(os.tmpdir(), 'myverse-')), file = path.join(dir, 'universe.json')
    if (saved !== null) await writeFile(file, saved)
    const app = await startServer({ port: 0, dist: dir, file, log() {}, serial: 'x', Serial: it.Serial })
    t.after(() => app.close().catch(() => {}))
    it.port.emit('data', Buffer.from('R\n'))
    await pause(30)
    assert.deepEqual(it.sent, [motion ? 'E 1' : 'E 0'])
    assert.equal(app.universe.state.settings.motion, motion)
    const aside = (await readdir(dir)).filter((f) => f.includes('damaged'))
    assert.equal(aside.length, copies) // what is replaced is kept
    if (copies) assert.equal(await readFile(path.join(dir, aside[0]), 'utf8'), saved)
  })
})

test('a damaged save that a start over could not remove goes at the next start, a later one stays', async (t) => {
  const { app, dir, file } = await boot(t)
  const stuck = path.join(dir, 'universe.json.damaged-1'), later = `universe.json.damaged-${Date.now() + 1e6}`
  await mkdir(stuck)
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'saved')
  phone.seen.length = 0
  phone.send(JSON.stringify({ t: 'reset' }))
  await phone.until((m) => m.t === 'saved' && !m.erasing)
  await app.close()
  const good = await readFile(file, 'utf8')
  await rmdir(stuck)
  await writeFile(stuck, 'x')
  await writeFile(path.join(dir, later), 'x')
  const again = await startServer({ port: 0, dist: dir, file, log() {} })
  t.after(() => again.close().catch(() => {}))
  assert.deepEqual((await readdir(dir)).filter((f) => f.includes('damaged')), [later])
  assert.equal(await readFile(file, 'utf8'), good)
})

test('a removal that fails at the start is tried again while running and at the close, and later damaged saves stay', async (t) => {
  for (const how of ['while running', 'at the close']) await t.test(how, async (t) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'myverse-')), file = path.join(dir, 'universe.json')
    const erasedAt = Date.now() - 1e6, stuck = `${file}.damaged-1`, later = `universe.json.damaged-${erasedAt + 1}`
    await writeFile(file, JSON.stringify({ version: 1, erasedAt }))
    await mkdir(stuck) // a folder cannot be removed as a file
    await writeFile(path.join(dir, later), 'x')
    const lines = [], app = await startServer({ port: 0, dist: dir, file, log: (l) => lines.push(l) })
    t.after(() => app.close().catch(() => {}))
    const left = async () => (await readdir(dir)).filter((f) => f.includes('damaged')).sort()
    assert.deepEqual(await left(), ['universe.json.damaged-1', later].sort())
    if (how === 'while running') {
      await new Promise((ok) => setTimeout(ok, 3300)) // one more try that fails, and says nothing new
      assert.equal(lines.filter((l) => l.startsWith('Could not remove every')).length, 1)
    }
    await rmdir(stuck)
    await writeFile(stuck, 'x') // now it can go
    if (how === 'at the close') await app.close()
    else for (let i = 0; i < 50 && (await left()).length > 1; i++) await new Promise((ok) => setTimeout(ok, 100))
    assert.deepEqual(await left(), [later])
  })
})

test('only the newest few damaged saves are kept, and one that cannot go does not stop the start', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'myverse-')), file = path.join(dir, 'universe.json')
  for (let i = 1; i <= 7; i++) await writeFile(`${file}.damaged-${i}`, 'x')
  await writeFile(file, '{"version":1,')
  const app = await startServer({ port: 0, dist: dir, file, log() {} })
  t.after(() => app.close().catch(() => {}))
  const kept = (await readdir(dir)).filter((f) => f.includes('damaged'))
  assert.equal(kept.length, 5)
  assert.deepEqual(kept.filter((f) => /-\d$/.test(f)).sort(), [4, 5, 6, 7].map((i) => `universe.json.damaged-${i}`))
  assert.equal(JSON.parse(await readFile(file, 'utf8')).version, 1)
  await app.close()
  await mkdir(`${file}.damaged-0`) // the oldest now, and it cannot be removed as a file
  const lines = [], again = await startServer({ port: 0, dist: dir, file, log: (l) => lines.push(l) })
  t.after(() => again.close().catch(() => {}))
  assert.ok(lines.some((l) => l.startsWith('Could not remove an old damaged save')))
})

test('a new folder for the save is synced into the folder above it', async (t) => {
  const log = watchDisk(t), dir = await mkdtemp(path.join(os.tmpdir(), 'myverse-'))
  const app = await startServer({ port: 0, dist: dir, file: path.join(dir, 'a', 'b', 'universe.json'), log() {} })
  t.after(() => app.close().catch(() => {}))
  assert.deepEqual(log, ['sync a', `sync ${path.basename(dir)}`])
})

test('a tag that goes quiet while something is in the way is reported once the way is clear', async (t) => {
  const it = pretend(t), body = await it.make(true)
  it.hear('R\n')
  body.settings({ voice: true, motion: true, roam: true })
  body.follow(true)
  body.seen(0, 3)
  it.hear('X near\n')
  it.pass(550)
  assert.equal(it.last('W'), 'W 0 0')
  assert.equal(body.reason(), 'near')
  it.hear('X ok\n')
  assert.equal(body.reason(), 'tag')
  assert.equal(body.following(), true)
  body.seen(0, 3)
  assert.equal(body.reason(), null)
  it.hear('X near\n')
  it.hear('X ok\n') // the tag was heard in time, so nothing is missing
  assert.equal(body.reason(), null)
  body.close()
})

test('the Follow button shows only while the tag reader delivers, and following ends when the tag stays away', async (t) => {
  let port, radio
  const sent = []
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write(line) { if (String(line).startsWith('W')) sent.push(String(line).trim()) }
    close() { this.isOpen = false }
  }
  class Radio extends EventEmitter {
    constructor({ path }) { super(); assert.equal(path, 'radios'); radio = this }
    open(cb) { this.isOpen = true; cb(null) }
    close() { this.isOpen = false; this.emit('close') }
  }
  const { app } = await boot(t, JSON.stringify({ version: 1, settings: { motion: true, roam: true } }), { serial: 'x', Serial, tag: 'radios', tagSerial: Radio, tagWait: 400 })
  const phone = connect(app.port)
  // The radios are plugged in but have said nothing yet: no button, and asking anyway starts nothing.
  assert.equal((await phone.until((m) => m.t === 'roam')).canFollow, false)
  port.emit('data', Buffer.from('R\n'))
  phone.send(JSON.stringify({ t: 'follow', on: true }))
  await new Promise((ok) => setTimeout(ok, 100))
  assert.equal(phone.seen.filter((m) => m.t === 'roam').at(-1).following, false)
  // The tag is 3 m straight ahead. Twenty readings a second from each radio, as the sketch prints them.
  let n = 0
  const talk = setInterval(() => {
    const ms = Math.round(performance.now())
    radio.emit('data', Buffer.from(`${rangeLine('L', n, ms, 3000)}\n${rangeLine('R', n++, ms, 3000)}\n`))
  }, 50)
  t.after(() => clearInterval(talk))
  await phone.until((m) => m.t === 'roam' && m.canFollow)
  assert.ok(sent.every((l) => l === 'W 0 0')) // hearing the tag moves nothing by itself
  phone.send(JSON.stringify({ t: 'follow', on: true }))
  await phone.until((m) => m.t === 'roam' && m.following)
  await new Promise((ok) => setTimeout(ok, 400))
  assert.equal(sent.at(-1), 'W 48 48')
  // The tag goes quiet. Nova stops and says so, and the button stays, to switch following off.
  clearInterval(talk)
  const quiet = await phone.until((m) => m.t === 'roam' && m.stop === 'tag')
  assert.equal(sent.at(-1), 'W 0 0')
  assert.deepEqual([quiet.following, quiet.canFollow], [true, true])
  // It stays away: following ends by itself, and the button goes.
  const over = await phone.until((m) => m.t === 'roam' && !m.following && phone.seen.indexOf(m) > phone.seen.indexOf(quiet))
  assert.equal(over.canFollow, false)
  assert.ok(!sent.slice(sent.lastIndexOf('W 48 48') + 1).some((l) => l !== 'W 0 0'))
  await app.close()
})

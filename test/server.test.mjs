import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, mkdir, readdir, rm } from 'node:fs/promises'
import { EventEmitter } from 'node:events'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { startServer } from '../server/index.mjs'
import { createBody } from '../server/body.mjs'

async function boot(saved, options) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'myverse-'))
  await mkdir(path.join(dir, 'dist'))
  await writeFile(path.join(dir, 'dist', 'index.html'), 'hello')
  const file = path.join(dir, 'universe.json')
  if (saved) await writeFile(file, saved)
  return { dir, file, app: await startServer({ port: 0, dist: path.join(dir, 'dist'), file, log() {}, ...options }) }
}
function connect(port, origin = `http://localhost:${port}`, host = `localhost:${port}`) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`, { headers: { origin, host } })
  const seen = [], waiting = []
  ws.on('message', (d) => { seen.push(JSON.parse(d)); for (const w of waiting) w() })
  ws.seen = seen
  ws.until = (f) => new Promise((ok) => { const w = () => { const m = seen.find(f); if (m) ok(m) }; waiting.push(w); w() })
  return ws
}

test('game and companion share one universe, and it is saved', async () => {
  const { app, file } = await boot()
  const game = connect(app.port), phone = connect(app.port)
  await Promise.all([game.until((m) => m.t === 'state'), phone.until((m) => m.t === 'state')])
  game.send('not json')
  game.send(JSON.stringify({ t: 'build', world: 'sol:Mars', kind: 'red', x: 0, y: 0, z: 0 }))
  assert.equal((await phone.until((m) => m.t === 'world')).world.blocks.length, 1)
  assert.equal((await phone.until((m) => m.t === 'nova')).nova.counts.build, 1)
  await app.close()
  assert.equal(JSON.parse(await readFile(file, 'utf8')).worlds['sol:Mars'].blocks.length, 1)
})

test('other websites cannot connect', async () => {
  const { app } = await boot()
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

test('only files inside dist are served', async () => {
  const { app } = await boot()
  const get = (p) => new Promise((ok) => http.get({ port: app.port, path: p }, (r) => { r.resume(); ok(r.statusCode) }))
  assert.equal(await get('/'), 200)
  for (const p of ['/../universe.json', '/%2e%2e/universe.json', '/..%2funiverse.json', '/%00', '/%zz']) assert.notEqual(await get(p), 200, p)
  await app.close()
})

test('big files are sent squashed, and not sent again when the browser already has them', async () => {
  const { app, dir } = await boot()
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

test('settings are on disk before anyone is told', async () => {
  const { app, file } = await boot()
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'state')
  phone.send(JSON.stringify({ t: 'settings', motion: false }))
  await phone.until((m) => m.t === 'settings')
  assert.equal(JSON.parse(await readFile(file, 'utf8')).settings.motion, false)
  await app.close()
})

test('a save that fails is reported, not hidden', async () => {
  const { app, dir } = await boot()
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

test('voice off reaches every browser at once, even while saving fails, and old news cannot undo it', async () => {
  const { app, dir } = await boot()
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

test('a damaged save is kept aside', async () => {
  const { app, dir } = await boot('{"version":1,')
  await app.close()
  assert.ok((await readdir(dir)).some((f) => f.includes('damaged')))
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

test('the wheels turn only when allowed, stop by themselves, and follow only a wrist tag', async (t) => {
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

test('the companion is told why the robot stopped, and Nova says so once', async () => {
  let port
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write() {}
    close() { this.isOpen = false }
  }
  const { app } = await boot(null, { serial: 'x', Serial })
  const phone = connect(app.port)
  await phone.until((m) => m.t === 'roam' && m.stop === null)
  port.emit('data', Buffer.from('R\nX tilt\nX ok\n')) // carried about with driving switched off: nothing to say
  await phone.until((m) => m.t === 'roam' && m.stop === 'tilt')
  phone.send(JSON.stringify({ t: 'settings', roam: true }))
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

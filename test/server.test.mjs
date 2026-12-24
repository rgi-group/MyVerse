import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, mkdir, readdir } from 'node:fs/promises'
import { EventEmitter } from 'node:events'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { startServer } from '../server/index.mjs'
import { createBody } from '../server/body.mjs'

async function boot(saved) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'myverse-'))
  await mkdir(path.join(dir, 'dist'))
  await writeFile(path.join(dir, 'dist', 'index.html'), 'hello')
  const file = path.join(dir, 'universe.json')
  if (saved) await writeFile(file, saved)
  return { dir, file, app: await startServer({ port: 0, dist: path.join(dir, 'dist'), file, log() {} }) }
}
function connect(port, origin = `http://localhost:${port}`) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`, { headers: { origin } })
  const seen = [], waiting = []
  ws.on('message', (d) => { seen.push(JSON.parse(d)); for (const w of waiting) w() })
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
  const ws = connect(app.port, 'http://evil.example')
  await new Promise((ok, bad) => { ws.on('error', ok); ws.on('open', () => bad(new Error('connected'))) })
  await app.close()
})

test('only files inside dist are served', async () => {
  const { app } = await boot()
  const get = (p) => new Promise((ok) => http.get({ port: app.port, path: p }, (r) => { r.resume(); ok(r.statusCode) }))
  assert.equal(await get('/'), 200)
  for (const p of ['/../universe.json', '/%2e%2e/universe.json', '/..%2funiverse.json', '/%00', '/%zz']) assert.notEqual(await get(p), 200, p)
  await app.close()
})

test('a damaged save is kept aside', async () => {
  const { app, dir } = await boot('{"version":1,')
  await app.close()
  assert.ok((await readdir(dir)).some((f) => f.includes('damaged')))
})

test('the body protocol: waits for ready, sends moods and speech, reports touches', async () => {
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
  assert.deepEqual(sent, ['E 0', 'M wow', 'S 0', 'S 1'])
  assert.deepEqual(touches, ['head'])
  body.close()
  assert.deepEqual(status, [true, false])
})

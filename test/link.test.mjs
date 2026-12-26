import test from 'node:test'
import assert from 'node:assert/strict'
import { connect } from '../src/shared/link.js'
import { Universe } from '../src/shared/universe.js'

function browser() {
  const store = new Map(), disk = { full: false }
  globalThis.location = { host: '' }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { if (disk.full) throw new Error('QuotaExceededError'); store.set(k, v) },
  } })
  return { store, disk, saved: () => JSON.parse(store.get('myverse-v1')) }
}
const block = (x) => ({ t: 'build', world: 'sol:Mars', kind: 'red', x, y: 0, z: 0 })
const soon = () => new Promise((ok) => setTimeout(ok, 50))

test('two tabs without a base station share progress instead of overwriting it', async (t) => {
  const { store } = browser()
  const heard = []
  const game = connect(() => {}), companion = connect((m) => heard.push(m))
  t.after(() => { game.stop(); companion.stop() })
  game.send({ t: 'build', world: 'sol:Mars', kind: 'red', x: 0, y: 0, z: 0 })
  companion.send({ t: 'settings', voice: false })
  const saved = JSON.parse(store.get('myverse-v1'))
  assert.equal(saved.worlds['sol:Mars'].blocks.length, 1)
  assert.equal(saved.settings.voice, false)
  await soon()
  assert.ok(heard.some((m) => m.t === 'world')) // the other tab sees it live
})

test('when the browser cannot save, play continues, other tabs still hear, and it is said', async (t) => {
  const { disk, saved } = browser()
  const mine = [], heard = []
  const game = connect((m) => mine.push(m)), companion = connect((m) => heard.push(m))
  t.after(() => { game.stop(); companion.stop() })
  game.send(block(0))
  disk.full = true
  game.send(block(1))
  game.send(block(2))
  assert.equal(mine.findLast((m) => m.t === 'world').world.blocks.length, 3)
  assert.equal(mine.findLast((m) => m.t === 'saved').ok, false)
  await soon()
  assert.equal(heard.findLast((m) => m.t === 'world').world.blocks.length, 3)
  disk.full = false
  game.send(block(3))
  assert.equal(saved().worlds['sol:Mars'].blocks.length, 4)
  assert.equal(mine.findLast((m) => m.t === 'saved').ok, true)
})

test('where the browser has locks, each change is made inside one', async (t) => {
  const { saved } = browser()
  const queue = []
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async (name, f) => { queue.push(f) } } })
  const game = connect(() => {})
  t.after(() => { game.stop(); delete navigator.locks })
  game.send(block(0))
  game.send(block(1))
  assert.equal(queue.length, 2)
  queue.forEach((f) => f())
  assert.equal(saved().worlds['sol:Mars'].blocks.length, 2)
})

test('an unanswered quiz stays on screen while other things happen', () => {
  const u = new Universe()
  u.state.brain.facts.mars = { box: 0, due: 0 }
  u.state.brain.quiz = { id: 'mars', q: 'Why is Mars red?', options: ['Rusty dust', 'It is on fire', 'Red plants'] }
  const nova = (m) => u.handle(m).find((x) => x.t === 'nova')
  assert.equal(nova({ t: 'touch' }).quiz.id, 'mars')
  assert.equal(nova({ t: 'answer', choice: 'Rusty dust' }).quiz, null)
})

test('recovering from a failed save keeps what another tab saved meanwhile', (t) => {
  const { disk, saved } = browser()
  const mine = []
  const game = connect((m) => mine.push(m)), companion = connect(() => {})
  t.after(() => { game.stop(); companion.stop() })
  game.send(block(0))
  disk.full = true
  game.send(block(1))
  disk.full = false
  companion.send({ t: 'settings', motion: false })
  companion.send(block(2))
  game.send(block(3))
  assert.deepEqual(saved().worlds['sol:Mars'].blocks.map((b) => b.x).sort(), [0, 1, 2, 3])
  assert.equal(saved().settings.motion, false)
  assert.equal(mine.findLast((m) => m.t === 'state').settings.motion, false) // and this tab shows it
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { connect } from '../src/shared/link.js'
import { Universe } from '../src/shared/universe.js'

test('two tabs without a base station share progress instead of overwriting it', async () => {
  const store = new Map()
  globalThis.location = { host: '' }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } })
  const heard = []
  const game = connect(() => {}), companion = connect((m) => heard.push(m))
  game.send({ t: 'build', world: 'sol:Mars', kind: 'red', x: 0, y: 0, z: 0 })
  companion.send({ t: 'settings', voice: false })
  const saved = JSON.parse(store.get('myverse-v1'))
  assert.equal(saved.worlds['sol:Mars'].blocks.length, 1)
  assert.equal(saved.settings.voice, false)
  await new Promise((ok) => setTimeout(ok, 50))
  assert.ok(heard.some((m) => m.t === 'world')) // the other tab sees it live
  game.stop(); companion.stop()
})

test('an unanswered quiz stays on screen while other things happen', () => {
  const u = new Universe()
  u.state.brain.facts.mars = { box: 0, due: 0 }
  u.state.brain.quiz = { id: 'mars', q: 'Why is Mars red?', options: ['Rusty dust', 'It is on fire', 'Red plants'] }
  const nova = (m) => u.handle(m).find((x) => x.t === 'nova')
  assert.equal(nova({ t: 'touch' }).quiz.id, 'mars')
  assert.equal(nova({ t: 'answer', choice: 'Rusty dust' }).quiz, null)
})

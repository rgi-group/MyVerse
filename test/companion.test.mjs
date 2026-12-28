import test from 'node:test'
import assert from 'node:assert/strict'
import { Universe } from '../src/shared/universe.js'

// Just enough of a page for the companion to run on.
function element() {
  let text = '', kids = []
  return {
    style: {}, dataset: {}, setAttribute() {}, addEventListener() {}, querySelectorAll: () => [], focus() {}, contains: () => false,
    get textContent() { return text + kids.map((k) => k.textContent).join(' ') },
    set textContent(v) { text = v; kids = [] },
    replaceChildren(...k) { text = ''; kids = k },
  }
}

test('when a lost start over brings a quiz back, the notice and the question are both there', async () => {
  const nodes = {}
  let ws
  Object.assign(globalThis, {
    location: { host: 'nova.local', protocol: 'http:' }, addEventListener() {},
    document: { getElementById: (id) => (nodes[id] ??= element()), createElement: element, addEventListener() {} },
    WebSocket: class { constructor() { ws = this } },
  })
  await import('../src/companion/main.js')
  ws.onopen()
  const hear = (m) => ws.onmessage({ data: JSON.stringify(m) })
  const old = new Universe(), quiz = { id: 'mars', q: 'Why is Mars red?', options: ['Rusty dust', 'It is on fire'] }
  old.state.brain.quiz = quiz
  hear({ ...old.snapshot(), resets: 1 })
  hear(old.nova({ say: quiz.q, mood: 'curious' })) // the question is in what Nova says
  hear({ ...old.snapshot(), resets: 0 })
  assert.match(nodes.say.textContent, /old adventure is back/)
  assert.match(nodes.quiz.textContent, /Why is Mars red\?.*Rusty dust/)
})

async function companion() {
  const nodes = {}, sent = []
  let ws
  Object.assign(globalThis, {
    location: { host: 'nova.local', protocol: 'http:' }, addEventListener() {},
    document: { getElementById: (id) => (nodes[id] ??= element()), createElement: element, addEventListener() {} },
    WebSocket: class { constructor() { ws = this; this.readyState = 1 } send(m) { sent.push(JSON.parse(m)) } },
  })
  await import(`../src/companion/main.js?page=${Math.random()}`)
  ws.onopen()
  const hear = (m) => ws.onmessage({ data: JSON.stringify(m) })
  const u = new Universe(), state = (more) => ({ ...u.snapshot(), settings: { ...u.state.settings, motion: true }, ...more })
  hear(state())
  hear({ t: 'saved', ok: true, all: true })
  return { nodes, sent, hear, u, state, ws: () => ws, tap: (id, on) => { nodes[id].checked = on; nodes[id].onchange({ target: nodes[id] }) }, shows: (id) => (nodes[id].indeterminate ? 'waiting' : nodes[id].checked ? 'on' : 'off') }
}

test('the companion shows moving as off only once the base station has saved it', async () => {
  const { nodes, sent, hear, state, tap, shows } = await companion()
  const note = () => nodes['motion-note'].textContent
  assert.equal(shows('motion'), 'on')
  tap('motion', false)
  assert.deepEqual(sent.at(-1), { t: 'settings', motion: false })
  assert.equal(shows('motion'), 'waiting')
  assert.match(note(), /Saving/)
  hear({ t: 'settings', settings: state().settings }) // news of an older save does not answer it
  assert.equal(shows('motion'), 'waiting')
  hear({ t: 'saved', ok: true, all: false, pending: { motion: false } })
  assert.equal(shows('motion'), 'waiting')
  hear({ t: 'saved', ok: false, all: false, pending: { motion: false } })
  assert.equal(shows('motion'), 'waiting')
  assert.match(note(), /could not be saved/)
  hear({ t: 'saved', ok: true, all: true })
  assert.equal(shows('motion'), 'off')
  assert.equal(note(), 'Saved.')
})

test('the companion says so when switching moving off did not reach the base station', async () => {
  const { nodes, hear, state, tap, shows, ws } = await companion()
  const realTimeout = globalThis.setTimeout
  globalThis.setTimeout = () => 0 // it dials again when the test says so
  try { ws().onclose() } finally { globalThis.setTimeout = realTimeout }
  tap('motion', false)
  assert.equal(shows('motion'), 'waiting')
  assert.match(nodes['motion-note'].textContent, /No connection.*switch off its power/)
  ws().onopen()
  hear(state())
  assert.equal(shows('motion'), 'on')
  assert.match(nodes['motion-note'].textContent, /did not reach Nova/)
})

test('a page opened while moving off is not saved yet shows it as waiting', async () => {
  const { hear, u, state, shows } = await companion()
  hear(state({ settings: { ...u.state.settings, motion: false }, pending: { motion: false } }))
  assert.equal(shows('motion'), 'waiting')
  hear({ t: 'settings', settings: { ...u.state.settings, motion: false } })
  assert.equal(shows('motion'), 'off')
})

test('a quiz answer says which adventure it is for', async () => {
  const { nodes, sent, hear, u } = await companion()
  let made
  document.createElement = () => (made = element())
  hear({ ...u.nova({ say: 'Hm', mood: 'curious' }), quiz: { id: 'mars', q: 'Why?', options: ['Rust'] } })
  made.onclick()
  assert.deepEqual(sent.at(-1), { t: 'answer', choice: 'Rust', quiz: 'mars', run: u.run })
  assert.ok(nodes.quiz.textContent.includes('Rust'))
})

const press = { preventDefault() {} }
const type = (id, value) => { document.getElementById(id).value = value }

test('the first time, a grown-up answers a sum and types a new PIN twice', async () => {
  const { nodes, sent, hear } = await companion()
  hear({ t: 'lock', set: false, open: false })
  assert.deepEqual([nodes.unlock.hidden, nodes.ask.hidden, nodes.choose.hidden, nodes.settings.hidden], [false, true, true, true])
  const [a, b] = nodes.sum.textContent.match(/\d+/g).map(Number)
  type('gate-answer', String(a * b))
  nodes.unlock.onsubmit(press)
  assert.deepEqual([nodes.unlock.hidden, nodes.choose.hidden], [true, false])
  const before = sent.length
  type('pin-new', '4826')
  type('pin-again', '4862')
  nodes.choose.onsubmit(press)
  assert.equal(sent.length, before)
  assert.match(nodes['gate-note'].textContent, /not the same/)
  nodes['pin-new'].value = nodes['pin-again'].value = '4826'
  nodes.choose.onsubmit(press)
  assert.deepEqual(sent.at(-1), { t: 'pin', pin: '4826' })
  assert.deepEqual([nodes['pin-new'].value, nodes['pin-again'].value], ['', '']) // it does not stay on the page
  hear({ t: 'lock', set: true, open: true, why: 'set' })
  assert.deepEqual([nodes.choose.hidden, nodes.settings.hidden], [true, false])
})

test('with a PIN, the settings open only when the base station says so, and close when it does', async () => {
  const { nodes, sent, hear } = await companion()
  hear({ t: 'lock', set: true, open: false })
  assert.match(nodes['gate-words'].textContent, /Ask a grown-up/)
  type('pin', '0000')
  nodes.ask.onsubmit(press)
  assert.deepEqual([sent.at(-1), nodes.pin.value, nodes.settings.hidden], [{ t: 'unlock', pin: '0000' }, '', true])
  hear({ t: 'lock', set: true, open: false, why: 'wrong', wait: 30 })
  assert.match(nodes['gate-note'].textContent, /not the PIN.*30 seconds/)
  hear({ t: 'lock', set: true, open: true })
  assert.deepEqual([nodes.settings.hidden, nodes.gate.hidden], [false, true])
  hear({ t: 'lock', set: true, open: false, why: 'idle' })
  assert.deepEqual([nodes.settings.hidden, nodes.gate.hidden, nodes.ask.hidden], [true, false, false])
})

test('a refused switch goes back to what it was, and says to ask a grown-up', async () => {
  const { nodes, hear, tap, shows } = await companion()
  hear({ t: 'lock', set: true, open: true })
  tap('roam-on', true)
  assert.equal(shows('roam-on'), 'waiting')
  hear({ t: 'refused', need: 'unlock', what: ['roam'] })
  assert.equal(shows('roam-on'), 'off')
  assert.match(nodes['roam-on-note'].textContent, /Ask a grown-up/)
})

test('anyone can switch the robot off without the settings, and sees when that is saved', async () => {
  const { nodes, sent, hear } = await companion()
  hear({ t: 'lock', set: true, open: false })
  assert.deepEqual([nodes.calm.hidden, nodes['calm-off'].hidden, nodes.settings.hidden], [false, false, true])
  nodes['calm-off'].onclick()
  assert.deepEqual(sent.slice(-2), [{ t: 'stop' }, { t: 'settings', motion: false }])
  hear({ t: 'saved', ok: true, all: false, pending: { motion: false } })
  assert.match(nodes['calm-note'].textContent, /off now. Saving/)
  hear({ t: 'saved', ok: true, all: true })
  assert.match(nodes['calm-note'].textContent, /stays still now/)
  assert.deepEqual([nodes.calm.hidden, nodes['calm-off'].hidden], [false, true])
})

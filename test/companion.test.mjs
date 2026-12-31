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

async function companion(nodes = {}) {
  const sent = []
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

test('the companion says to press the go button, with driving on and with only the head, ears and tail on', async () => {
  const { nodes, hear, state } = await companion()
  const shown = () => [nodes['roam-stop'].textContent, nodes['calm-stop'].textContent].map((s) => /press the small go button on my back/.test(s))
  hear({ t: 'body', connected: true })
  hear({ t: 'roam', following: false, canFollow: false, stop: 'tilt' })
  assert.equal(nodes.roam.hidden, true)
  assert.equal(shown()[1], true)
  hear(state({ settings: { ...state().settings, roam: true } }))
  assert.equal(nodes.roam.hidden, false)
  assert.deepEqual(shown(), [true, false]) // once is enough
  hear({ t: 'roam', following: false, canFollow: false, stop: null })
  assert.deepEqual(shown(), [false, false])
})

test('an arrow held when Nova needs the go button is let go, so the press does not drive Nova off', async (t) => {
  const arrow = { ...element(), dataset: { x: '0', y: '1' } }
  const { sent, hear, state } = await companion({ pad: { ...element(), querySelectorAll: () => [arrow] } })
  t.mock.timers.enable({ apis: ['setInterval'] })
  hear({ t: 'body', connected: true })
  hear(state({ settings: { ...state().settings, roam: true } }))
  const drives = () => sent.filter((m) => m.t === 'drive').length
  arrow.onpointerdown({ preventDefault() {} })
  t.mock.timers.tick(400)
  assert.equal(drives(), 3)
  hear({ t: 'roam', following: false, canFollow: false, stop: 'near' })
  t.mock.timers.tick(200)
  assert.equal(drives(), 4) // this one needs no button
  hear({ t: 'roam', following: false, canFollow: false, stop: 'tilt' })
  assert.deepEqual(sent.at(-1), { t: 'stop' })
  hear({ t: 'roam', following: false, canFollow: false, stop: null })
  t.mock.timers.tick(1000)
  assert.equal(drives(), 4)
})

test('the companion opens in a browser without a base station, which answers at once', async (t) => {
  for (const [name, host] of [['no address', ''], ['no connection allowed', 'nova.local']]) await t.test(name, async (t) => {
    const nodes = {}, store = new Map(), was = ['BroadcastChannel', 'WebSocket', 'localStorage'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)])
    t.after(() => { for (const [k, d] of was) { delete globalThis[k]; if (d) Object.defineProperty(globalThis, k, d) } })
    const set = (k, value) => Object.defineProperty(globalThis, k, { configurable: true, writable: true, value })
    set('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) })
    for (const k of ['BroadcastChannel', 'WebSocket']) set(k, class { constructor() { throw new Error('not here') } })
    Object.assign(globalThis, {
      location: { host, protocol: 'http:' }, addEventListener() {},
      document: { getElementById: (id) => (nodes[id] ??= element()), createElement: element, addEventListener() {} },
    })
    await import(`../src/companion/main.js?page=${Math.random()}`)
    assert.match(nodes.where.textContent, /this browser only/)
    assert.equal(nodes.stage.textContent.startsWith('Nova the'), true)
    assert.deepEqual([nodes.settings.hidden, nodes.unlock.hidden, nodes.calm.hidden], [true, false, true])
    nodes.face.onclick() // and it can be used
    assert.ok(store.has('myverse-v1'))
  })
})

test('a switch-off that a restarted base station has lost is told as not saved', async () => {
  const { nodes, hear, state, tap, shows, ws } = await companion()
  tap('motion', false)
  hear({ t: 'saved', ok: false, all: false, pending: { motion: false } })
  ws().onopen()
  hear(state()) // switched on again, as it was on disk
  assert.equal(shows('motion'), 'on')
  assert.match(nodes['motion-note'].textContent, /not saved.*set it again/)
  tap('motion', false)
  hear({ t: 'saved', ok: true, all: false, pending: { motion: false } })
  hear(state({ settings: { ...state().settings, motion: false } })) // this time it was in time
  assert.equal(nodes['motion-note'].textContent, 'Saved.')
})

test('the settings close at once with "Lock now" and when the connection is lost', async () => {
  const { nodes, sent, hear, ws } = await companion()
  const shown = () => [nodes.settings.hidden, nodes.ask.hidden, nodes.gate.hidden]
  hear({ t: 'lock', set: true, open: true })
  assert.deepEqual(shown(), [false, true, true])
  nodes['pin-lock'].onclick()
  assert.deepEqual(shown(), [true, false, false])
  assert.deepEqual(sent.at(-1), { t: 'lock' })
  hear({ t: 'lock', set: true, open: true })
  nodes['pin-change'].onclick() // also in the middle of choosing a new PIN
  const realTimeout = globalThis.setTimeout
  globalThis.setTimeout = () => 0
  try { ws().onclose() } finally { globalThis.setTimeout = realTimeout }
  assert.deepEqual(shown(), [true, false, false])
  assert.equal(nodes.choose.hidden, true)
  assert.equal(nodes['calm-off'].hidden, false) // the robot can still be asked to stop
})

test('the grown-up area lists the printed pieces for the creature the child chose', async () => {
  const { nodes, hear, state, sent } = await companion()
  assert.match(nodes['look-words'].textContent, /No creature is chosen yet/)
  assert.equal(nodes['look-steps'].textContent, '')
  const smooth = 'CAACAACAAAAACAATTTAAACAA', fluffy = 'CAACAACAATTTCAAAAATTTCAA' // little fur, big fins, small eyes; and the reverse
  hear({ t: 'look', look: { genome: smooth } })
  assert.match(nodes['look-words'].textContent, /Switch Nova off/)
  assert.equal(nodes['look-steps'].textContent, 'Click on the long ears. Click on the long tail. Click on the cone snout.')
  // It also comes with the whole state, say after the page is opened again.
  hear(state({ look: { genome: fluffy } }))
  assert.equal(nodes['look-steps'].textContent, 'Click on the round ears. Click on the short tail. Leave the snout off.')
  hear({ t: 'look', look: null })
  assert.equal(nodes['look-steps'].textContent, '')
  hear(state({ look: { genome: 'not a genome' } }))
  assert.equal(nodes['look-steps'].textContent, '')
  assert.deepEqual(sent, []) // showing the list asks nothing of the robot
})

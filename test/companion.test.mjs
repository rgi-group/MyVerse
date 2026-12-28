import test from 'node:test'
import assert from 'node:assert/strict'
import { Universe } from '../src/shared/universe.js'

// Just enough of a page for the companion to run on.
function element() {
  let text = '', kids = []
  return {
    style: {}, dataset: {}, setAttribute() {}, addEventListener() {}, querySelectorAll: () => [],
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

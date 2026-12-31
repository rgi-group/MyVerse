import test from 'node:test'
import assert from 'node:assert/strict'
import { connect as open } from '../src/shared/link.js'
import { Universe } from '../src/shared/universe.js'
import { randomGenome } from '../src/shared/genome.js'

// The grown-up lock has its own tests in lock.test.mjs. Here every tab is open to a grown-up.
const connect = (hear) => open(hear, { keeper: { isOpen: () => true, touch() {}, status: () => ({ set: true }) } })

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

// Two tabs, where the first one's save of msg fails and saving then works again.
function failed(t, before, msg) {
  const { disk, saved } = browser()
  const mine = []
  const game = connect((m) => mine.push(m)), companion = connect(() => {})
  t.after(() => { game.stop(); companion.stop() })
  for (const m of before) game.send(m)
  disk.full = true
  game.send(msg)
  disk.full = false
  return { game, companion, disk, saved, mine }
}
const xs = (state) => state.worlds['sol:Mars'].blocks.map((b) => b.x).sort()

test('a start over that could not be saved does not erase what another tab saved later', (t) => {
  const { game, companion, saved, mine } = failed(t, [block(0)], { t: 'reset' })
  companion.send(block(1))
  game.send(block(2))
  assert.deepEqual(xs(saved()), [0, 1, 2])
  assert.deepEqual(xs(mine.findLast((m) => m.t === 'state')), [0, 1, 2]) // and this tab shows it is all still there
  assert.equal(mine.findLast((m) => m.t === 'saved').ok, true)
})

test('a start over that could not be saved is saved later when no other tab has saved', (t) => {
  const { game, saved } = failed(t, [block(0)], { t: 'reset' })
  game.send(block(2))
  assert.deepEqual(xs(saved()), [2])
})

test('a removal that could not be saved does not take a newer block in the same place', (t) => {
  const gone = { t: 'unbuild', world: 'sol:Mars', x: 0, y: 0, z: 0 }
  const { game, companion, saved } = failed(t, [block(0)], gone)
  companion.send(gone)
  companion.send({ ...block(0), kind: 'teal' })
  game.send(block(1))
  assert.deepEqual(saved().worlds['sol:Mars'].blocks.map((b) => b.kind), ['teal', 'red'])
})

test('a setting that could not be saved does not undo a newer one, but others are kept', (t) => {
  const { game, companion, saved } = failed(t, [], { t: 'settings', voice: true, sound: false, nickname: 'Ada' })
  companion.send({ t: 'settings', voice: false })
  game.send(block(0))
  const { voice, sound, nickname } = saved().settings
  assert.deepEqual({ voice, sound, nickname }, { voice: false, sound: false, nickname: 'Ada' })
})

test('what no longer fits is forgotten, and what does fit waits until it is really saved', (t) => {
  const { game, companion, disk, saved } = failed(t, [block(0)], block(1))
  disk.full = true
  game.send(block(2))
  disk.full = false
  companion.send({ ...block(1), kind: 'teal' })
  disk.full = true
  game.send(block(3)) // block 1 is taken now, and saving still fails
  disk.full = false
  companion.send({ t: 'unbuild', world: 'sol:Mars', x: 1, y: 0, z: 0 })
  game.send(block(4))
  assert.deepEqual(xs(saved()), [0, 2, 3, 4])
})

test('a block placed and removed again while saving failed does not come back', (t) => {
  const { game, companion, disk, saved } = failed(t, [], block(0))
  disk.full = true
  game.send(block(1))
  game.send({ t: 'unbuild', world: 'sol:Mars', x: 0, y: 0, z: 0 })
  disk.full = false
  companion.send(block(2))
  game.send(block(3))
  assert.deepEqual(xs(saved()), [1, 2, 3])
})

test('play around a start over that could not be saved goes with it, but a switch-off is kept', (t) => {
  const { game, companion, disk, saved } = failed(t, [block(0)], { t: 'reset' })
  disk.full = true
  game.send(block(1))
  game.send({ t: 'settings', voice: false })
  disk.full = false
  companion.send(block(2))
  game.send(block(3))
  assert.deepEqual(xs(saved()), [0, 2, 3])
  assert.equal(saved().settings.voice, false)
})

test('a switch-on that could not be saved is not redone after another tab has set it, or saved at all', (t) => {
  for (const others of [[{ t: 'settings', voice: true }, { t: 'settings', voice: false }], [block(1)]]) {
    const { game, companion, saved } = failed(t, [{ t: 'settings', voice: false }], { t: 'settings', voice: true })
    for (const m of others) companion.send(m)
    game.send(block(0))
    assert.equal(saved().settings.voice, false)
  }
})

test('a switch-off that could not be saved is not redone once another tab has set it since', (t) => {
  const { game, companion, saved } = failed(t, [], { t: 'settings', sound: false })
  companion.send({ t: 'settings', sound: false })
  companion.send({ t: 'settings', sound: true })
  game.send(block(0))
  assert.equal(saved().settings.sound, true)
})

test('play that could not be saved is not put back after another tab starts over', (t) => {
  const { disk, saved } = browser()
  const a = connect(() => {}), b = connect(() => {})
  t.after(() => { a.stop(); b.stop() })
  disk.full = true
  a.send(block(0))
  disk.full = false
  b.send({ t: 'reset' })
  a.send({ t: 'settings', sound: false })
  assert.equal(saved().worlds['sol:Mars'], undefined)
  assert.equal(saved().settings.sound, false)
})

test('a quiz answer that could not be saved is not given to a later quiz', (t) => {
  const { disk, store, saved } = browser()
  const u = new Universe()
  u.state.brain.facts.mars = { box: 0, due: 0 }
  u.state.brain.quiz = { id: 'mars', q: 'Why is Mars red?', options: ['Rusty dust', 'It is on fire', 'Red plants'] }
  store.set('myverse-v1', JSON.stringify(u.state))
  const a = connect(() => {}), b = connect(() => {})
  t.after(() => { a.stop(); b.stop() })
  disk.full = true
  a.send({ t: 'answer', choice: 'Rusty dust' })
  disk.full = false
  b.send(block(0))
  a.send(block(1))
  assert.equal(saved().brain.quiz?.id, 'mars') // still waiting for the child's own answer
  assert.equal(saved().worlds['sol:Mars'].blocks.length, 2)
})

test('when the saved universe cannot be read, nothing starts switched on', (t) => {
  const { store } = browser()
  const first = () => {
    const heard = [], tab = connect((m) => heard.push(m))
    t.after(() => tab.stop())
    const { voice, motion, roam } = heard.find((m) => m.t === 'state').settings
    return { voice, motion, roam }
  }
  assert.deepEqual(first(), { voice: true, motion: true, roam: false }) // a first visit is not a failure
  store.set('myverse-v1', '{"version":1,')
  assert.deepEqual(first(), { voice: false, motion: false, roam: false })
  localStorage.getItem = () => { throw new Error('SecurityError') }
  assert.deepEqual(first(), { voice: false, motion: false, roam: false })
})

test('a switch-on is told only once it is saved, a switch-off at once', async (t) => {
  const { disk, saved } = browser()
  const mine = [], heard = []
  const game = connect((m) => mine.push(m)), companion = connect((m) => heard.push(m))
  t.after(() => { game.stop(); companion.stop() })
  const told = (list) => { const { voice, motion, roam } = list.findLast((m) => m.settings).settings; return { voice, motion, roam } }
  const off = { voice: false, motion: false, roam: false }, on = { voice: true, motion: true, roam: true }
  disk.full = true
  game.send({ t: 'settings', ...off })
  assert.deepEqual(told(mine), off)
  game.send({ t: 'settings', ...on, nickname: 'Ada' }) // what is on disk still says on, but from before the switch-off
  assert.deepEqual(told(mine), off)
  assert.equal(mine.findLast((m) => m.settings).settings.nickname, 'Ada')
  game.send({ t: 'reset' })
  assert.equal(mine.at(-1).t, 'state')
  assert.deepEqual(told(mine), off)
  await soon()
  assert.deepEqual(told(heard), off)
  disk.full = false
  game.send(block(0))
  assert.equal(saved().settings.voice, true)
  assert.deepEqual(told(mine), on)
  await soon()
  assert.deepEqual(told(heard), on)
})

test('without a base station, only the tab that saved is told that all it has is saved', async (t) => {
  const { disk } = browser()
  const mine = [], heard = []
  const game = connect((m) => mine.push(m)), companion = connect((m) => heard.push(m))
  t.after(() => { game.stop(); companion.stop() })
  const news = () => mine.findLast((m) => m.t === 'saved')
  game.send(block(0))
  assert.equal(news()?.all, true)
  disk.full = true
  game.send(block(1))
  assert.ok(!news().all)
  disk.full = false
  game.send(block(2))
  assert.equal(news().all, true)
  await soon()
  assert.ok(heard.some((m) => m.t === 'saved' && m.ok))
  assert.ok(!heard.some((m) => m.all))
})

test('without a base station, a start over that could not be saved is told as such until it is', (t) => {
  for (const already of [false, true]) {
    const { disk } = browser()
    const mine = []
    const game = connect((m) => mine.push(m))
    t.after(() => game.stop())
    const news = () => mine.findLast((m) => m.t === 'saved')
    disk.full = true
    if (already) game.send(block(0))
    game.send({ t: 'reset' })
    assert.equal(news().erasing, true)
    disk.full = false
    game.send(block(1))
    assert.equal(news().erasing, false)
  }
})

test('without a base station, a save says which adventure it holds, also when another tab could not save its start over', async (t) => {
  const { disk } = browser()
  const mine = [], heard = []
  const game = connect((m) => mine.push(m)), companion = connect((m) => heard.push(m))
  t.after(() => { game.stop(); companion.stop() })
  const old = mine.find((m) => m.t === 'state').run
  disk.full = true
  companion.send({ t: 'reset' })
  await soon()
  const shown = mine.findLast((m) => m.t === 'state').run
  assert.notEqual(shown, old)
  disk.full = false
  game.send(block(0)) // the game's own copy is still the old adventure
  assert.equal(mine.findLast((m) => m.all).run, old)
  assert.equal(mine.findLast((m) => m.t === 'saved').erasing, true) // the start over on screen is still not saved
  game.send({ ...block(2), run: shown }) // meant for the adventure on screen, which is not the saved one
  assert.equal(mine.findLast((m) => m.t === 'state').run, old) // so the screen goes back to what is saved
  assert.equal(mine.findLast((m) => m.t === 'saved').erasing, false)
  companion.send({ t: 'reset' })
  await soon()
  game.send(block(1))
  assert.equal(mine.findLast((m) => m.all).run, mine.findLast((m) => m.t === 'state').run)
})

test('a tab keeps its own warning while its own changes wait, whatever another tab tells', async (t) => {
  const { disk } = browser()
  const a = [], b = []
  const one = connect((m) => a.push(m)), two = connect((m) => b.push(m))
  t.after(() => { one.stop(); two.stop() })
  const news = (list) => list.findLast((m) => m.t === 'saved')
  disk.full = true
  one.send({ t: 'reset' })
  two.send(block(0))
  await soon()
  assert.deepEqual([news(a).ok, news(a).erasing], [false, true])
  assert.deepEqual([news(b).ok, news(b).erasing], [false, false])
  disk.full = false
  two.send(block(1))
  await soon()
  assert.equal(news(b).ok, true)
  assert.deepEqual([news(a).ok, news(a).erasing], [false, true]) // its start over still waits
  one.send(block(2))
  assert.equal(news(a).ok, true)
})

test('a tab that shows another tab\'s unsaved start over keeps the warning when a third tab saves the old adventure', async (t) => {
  const { disk } = browser()
  const a = [], b = [], c = []
  const one = connect((m) => a.push(m)), two = connect((m) => b.push(m)), three = connect((m) => c.push(m))
  t.after(() => { one.stop(); two.stop(); three.stop() })
  const news = (list) => list.findLast((m) => m.t === 'saved')
  disk.full = true
  one.send({ t: 'reset' })
  three.send(block(0))
  await soon()
  assert.equal(news(b).erasing, true)
  disk.full = false
  three.send(block(1)) // saves the old adventure, and says so
  await soon()
  assert.equal(news(b).erasing, true) // the start over on this screen is still not saved
  one.send(block(2)) // now it is
  await soon()
  assert.deepEqual([news(b).ok, news(b).erasing], [true, false])
})

test('without a base station, a creature for an adventure this tab does not have is not taken in, and the screen catches up', (t) => {
  const { disk, saved } = browser()
  const mine = []
  const game = connect((m) => mine.push(m)), companion = connect(() => {})
  t.after(() => { game.stop(); companion.stop() })
  const old = mine.find((m) => m.t === 'state').run
  const free = (run) => game.send({ t: 'life', world: 'sol:Mars', genome: randomGenome(), run })
  companion.send({ t: 'reset' })
  free(old) // before the news of the start over is here
  assert.equal(saved().worlds['sol:Mars'], undefined)
  const now = mine.findLast((m) => m.t === 'state').run
  assert.equal(now, saved().run)
  disk.full = true
  game.send({ t: 'settings', voice: false })
  game.send({ t: 'settings', voice: true })
  free(old)
  assert.equal(mine.findLast((m) => m.settings).settings.voice, false) // still not saved as on
  disk.full = false
  free(now)
  assert.equal(saved().worlds['sol:Mars'].creatures.length, 1)
})

// Two tabs without locks, where a tab can be made to read what was there before the other one's last save.
function clash(t) {
  // Newer versions of Node have locks of their own.
  const locks = Object.getOwnPropertyDescriptor(navigator, 'locks')
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined })
  t.after(() => { delete navigator.locks; if (locks) Object.defineProperty(navigator, 'locks', locks) })
  const { store, saved, disk } = browser()
  localStorage.removeItem = (k) => store.delete(k)
  const listeners = new Set(), get = localStorage.getItem
  const was = [globalThis.addEventListener, globalThis.removeEventListener]
  globalThis.addEventListener = (kind, f) => { if (kind === 'storage') listeners.add(f) }
  globalThis.removeEventListener = (kind, f) => listeners.delete(f)
  const heard = [], a = connect((m) => heard.push(m)), b = connect(() => {})
  t.after(() => { a.stop(); b.stop(); [globalThis.addEventListener, globalThis.removeEventListener] = was })
  return {
    a, b, saved, disk, heard, listeners,
    // b saves on top of the text from before a's change
    over(first, second) {
      const old = store.get('myverse-v1') ?? null
      a.send(first)
      localStorage.getItem = (k) => (k === 'myverse-v1' ? old : get(k))
      b.send(second)
      localStorage.getItem = get
    },
    news: () => { for (const f of listeners) f({ key: 'myverse-v1' }) },
  }
}

test('without locks, a change another tab wrote over is put back, next to the newer one', (t) => {
  const { a, over, news, saved, heard } = clash(t)
  a.send(block(0))
  over(block(1), block(2))
  assert.deepEqual(xs(saved()), [0, 2]) // overwritten
  news()
  assert.deepEqual(xs(saved()), [0, 1, 2])
  assert.equal(heard.findLast((m) => m.t === 'state').worlds['sol:Mars'].blocks.length, 3)
  const text = JSON.stringify(saved())
  news()
  assert.equal(JSON.stringify(saved()), text) // once is enough
})

test('without locks, a change that was written over is also noticed at the next change', (t) => {
  const { a, over, saved } = clash(t)
  a.send(block(0))
  over({ t: 'life', world: 'sol:Moon', genome: randomGenome() }, block(2))
  a.send(block(3))
  assert.deepEqual(xs(saved()), [0, 2, 3])
  assert.equal(saved().worlds['sol:Moon'].creatures.length, 1)
})

test('without locks, a change is not made twice, however many others follow it, and a lost one is still put back', (t) => {
  const { a, b, over, saved } = clash(t)
  const life = () => saved().worlds['sol:Mars'].creatures.length
  a.send({ t: 'life', world: 'sol:Mars', genome: randomGenome() })
  for (let i = 0; i < 100; i++) a.send({ t: 'touch' })
  b.send(block(0)) // a normal save, on top of all that
  a.send({ t: 'active' })
  assert.equal(life(), 1)
  over({ t: 'life', world: 'sol:Mars', genome: randomGenome() }, block(1))
  assert.equal(life(), 1) // overwritten
  a.send({ t: 'active' })
  assert.equal(life(), 2)
  assert.deepEqual(xs(saved()), [0, 1])
})

test('without locks, a switch-off that was written over is put back, a start over is not', (t) => {
  const { a, b, over, news, saved } = clash(t)
  a.send(block(0))
  over({ t: 'settings', voice: false }, block(1))
  assert.equal(saved().settings.voice, true)
  news()
  assert.equal(saved().settings.voice, false)
  over({ t: 'reset' }, block(2))
  news()
  assert.deepEqual(xs(saved()), [0, 1, 2]) // it was not meant for the newer work
  b.send({ t: 'reset' }) // seen by both: what came before it stays gone
  news()
  a.send(block(5))
  assert.deepEqual(xs(saved()), [5])
})

test('a change put back while the browser cannot save is told as not saved, and saved later', (t) => {
  const { a, over, news, saved, disk, heard } = clash(t)
  a.send(block(0))
  over(block(1), block(2))
  disk.full = true
  news()
  assert.equal(heard.findLast((m) => m.t === 'saved').ok, false)
  disk.full = false
  a.send(block(3))
  assert.deepEqual(xs(saved()), [0, 1, 2, 3])
  assert.equal(heard.findLast((m) => m.t === 'saved').ok, true)
})

test('without a base station, voice off survives a reload though the universe no longer fits', (t) => {
  const { store, saved } = browser()
  let full = false
  const set = localStorage.setItem
  localStorage.setItem = (k, v) => { if (full && v.length > 100) throw new Error('QuotaExceededError'); set(k, v) }
  localStorage.removeItem = (k) => store.delete(k)
  const open = () => { const heard = [], tab = connect((m) => heard.push(m)); t.after(() => tab.stop()); return { tab, heard, voice: () => heard.findLast((m) => m.settings).settings.voice } }
  const first = open()
  first.tab.send(block(0))
  full = true
  first.tab.send({ t: 'settings', voice: false })
  assert.equal(first.heard.findLast((m) => m.t === 'settings').pending, undefined) // it is kept
  assert.equal(saved().settings.voice, true) // though not in the universe
  const second = open()
  assert.equal(second.voice(), false)
  full = false
  second.tab.send(block(1))
  assert.equal(saved().settings.voice, false)
  second.tab.send({ t: 'settings', voice: true })
  assert.equal(open().voice(), true) // the note does not outlive a newer choice
})

test('without a base station, a switch-off that cannot be kept at all is told as waiting', (t) => {
  const { disk } = browser(), heard = [], tab = connect((m) => heard.push(m))
  t.after(() => tab.stop())
  disk.full = true
  tab.send({ t: 'settings', voice: false })
  assert.deepEqual(heard.findLast((m) => m.t === 'settings').pending, { voice: false })
  disk.full = false
  tab.send(block(0))
  assert.equal(heard.findLast((m) => m.t === 'saved').pending, undefined)
})

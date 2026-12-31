import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { solarPlanets, imaginedPlanets, exoPlanets, environment } from '../src/shared/worlds.js'
import { fitness, evolve, breed, randomGenome, cycleBase, traits, isGenome, GENES, buildCard, SWAP_PIECES } from '../src/shared/genome.js'
import { rng } from '../src/shared/rng.js'
import { newBrain, observe, answer, novaView, MISSIONS, favourite } from '../src/shared/brain.js'
import { FACTS } from '../src/shared/facts.js'
import { Universe, LIMITS, GEMS } from '../src/shared/universe.js'
import { logbook } from '../src/shared/log.js'
import { nameChoices } from '../src/shared/names.js'
import { experimentsFor, EXPERIMENTS } from '../src/shared/experiments.js'

const deg = (r) => ((r * 180 / Math.PI) % 360 + 360) % 360
const A = 'A'.repeat(24)

test('Earth is at heliocentric longitude 180 at the March 2026 equinox', () => {
  const earth = solarPlanets(new Date('2026-03-20T14:46:00Z')).find((p) => p.name === 'Earth')
  // Elements are for the J2000 equinox; precession since then is about 0.37 degrees.
  assert.ok(Math.abs(deg(earth.angle) - 179.63) < 0.1, `got ${deg(earth.angle)}`)
})

test('Jupiter and Saturn line up at the great conjunction of December 2020 as seen from the Sun', () => {
  const p = solarPlanets(new Date('2020-11-02T00:00:00Z')) // heliocentric conjunction, 2-3 Nov 2020
  const at = (n) => deg(p.find((x) => x.name === n).angle)
  assert.ok(Math.abs(at('Jupiter') - at('Saturn')) < 0.5)
})

test('the catalog puts real stars at their real distances', async () => {
  const buf = await readFile(new URL('../public/data/stars.bin', import.meta.url))
  const s = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4)
  const named = JSON.parse(await readFile(new URL('../public/data/named.json', import.meta.url), 'utf8'))
  const meta = JSON.parse(await readFile(new URL('../public/data/meta.json', import.meta.url), 'utf8'))
  assert.equal(s.length / 6, meta.stars)
  assert.ok(s.every(Number.isFinite))
  const dist = (n) => { const i = named.findIndex((x) => x.name === n) * 6; assert.ok(i >= 0, n); return Math.hypot(s[i], s[i + 1], s[i + 2]) }
  assert.equal(dist('Sol'), 0)
  assert.ok(Math.abs(dist('Proxima Centauri') - 1.3) < 0.02)
  assert.ok(Math.abs(dist('Sirius') - 2.64) < 0.03)
  assert.ok(Math.abs(dist('TRAPPIST-1') - 12.4) < 0.5)
  assert.equal(named.find((x) => x.name === 'TRAPPIST-1').planets.length, 7)
  assert.ok(named.find((x) => x.name === 'Helvetios').planets) // 51 Pegasi b joined to its star
  const planetsOf = (n) => named.find((x) => x.name === n)?.planets?.map((p) => p[0]).sort()
  // Older catalog names for the same star are joined; the two stars of a real pair are not.
  assert.deepEqual(planetsOf('K2-18'), ['K2-18 b', 'K2-18 c'])
  assert.deepEqual(planetsOf('Kepler-138'), ['Kepler-138 b', 'Kepler-138 c', 'Kepler-138 d'])
  assert.ok(planetsOf('XO-2N') && planetsOf('XO-2S'))
  const planets = named.flatMap((x) => x.planets ?? []).map((p) => p[0])
  assert.equal(new Set(planets).size, planets.length)
  // The game uses the name as the star's identity, so no two may share one.
  const names = Array.from({ length: meta.stars }, (_, i) => { const id = s[i * 6 + 5]; return named[i]?.name ?? (id > 0 ? `HIP ${id}` : `HYG ${-id}`) })
  assert.equal(new Set(names).size, names.length)
})

test('imagined systems are the same every time and every planet is usable', () => {
  const star = { id: 'u:1,2,3,0', name: 'Zora', absmag: 5 }
  assert.deepEqual(imaginedPlanets(star), imaginedPlanets(star))
  const all = [...solarPlanets(), ...imaginedPlanets(star), ...exoPlanets([['X b', null, null, null, null, null, null]], star)]
  for (const p of all) {
    for (const k of ['radius', 'mass', 'temp', 'a', 'period', 'gravity', 'angle']) assert.ok(Number.isFinite(p[k]) && (k === 'angle' || p[k] > 0), `${p.name} ${k}`)
    for (const v of Object.values(environment(p))) assert.ok(typeof v === 'boolean' || Number.isFinite(v))
  }
  assert.ok(all.at(-1).guessed.includes('period'))
  assert.ok(!exoPlanets([['Y b', 1, 1, 10, null, null, null]], star)[0].guessed.includes('period')) // measured
  assert.equal(environment(all[2]).dome, false)
  assert.equal(environment(all[4]).dome, true)
})

test('selection improves creatures and never goes backwards', () => {
  const r = rng(7), env = environment(solarPlanets()[3])
  let g = randomGenome(r), score = fitness(g, env).score
  const first = score
  for (let i = 0; i < 40; i++) {
    const [best] = evolve(g, env, r)
    assert.ok(best.score >= score)
    g = best.genome; score = best.score
  }
  assert.ok(score > 0.9 && score > first, `${first} -> ${score}`)
})

test('children inherit whole genes from their parents', () => {
  const child = breed(A, 'T'.repeat(24), () => 0.3) // 0.3: first parent every time, no mutation
  assert.equal(child, A)
  assert.ok(isGenome(breed(randomGenome(), randomGenome())))
  assert.equal(cycleBase(A, 1), 'AC' + 'A'.repeat(22))
  assert.equal(Object.keys(traits(A)).length, GENES.length)
})

test('every fact is reachable, unique and has three distinct answers', () => {
  assert.equal(new Set(FACTS.map((f) => f.id)).size, FACTS.length)
  for (const f of FACTS) assert.equal(new Set(f.a).size, 3, f.id)
})

test('Nova teaches, then asks later, then spaces out what is remembered', () => {
  const b = newBrain()
  let t = 1e12
  assert.match(observe(b, { kind: 'visitPlanet', name: 'Mars', tags: ['Mars', 'planet'] }, t).say, /rust/)
  observe(b, { kind: 'visitPlanet', name: 'Mars', tags: ['Mars', 'planet'] }, t) // teaches gravity
  const soon = observe(b, { kind: 'visitPlanet', name: 'Mars', tags: ['Mars'] }, t + 1000)
  assert.equal(soon.quiz, null)
  t += 200e3
  const { quiz } = observe(b, { kind: 'visitPlanet', name: 'Mars', tags: ['Mars'] }, t)
  assert.equal(quiz.id, 'mars')
  const due = b.facts.mars.due
  assert.equal(answer(b, 'Rusty dust', t).right, true)
  assert.ok(b.facts.mars.due > due)
  assert.equal(answer(b, 'Rusty dust', t), null) // one answer per question
  b.quiz = { id: 'mars', options: ['Rusty dust', 'It is on fire', 'Red plants'] }
  assert.equal(answer(b, undefined, t), null) // not one of the choices: the question stays open
  assert.equal(answer(b, 'made up', t), null)
  assert.equal(b.quiz.id, 'mars')
  assert.equal(answer(b, 'It is on fire', t).right, false)
  assert.equal(b.facts.mars.box, 0)
})

test('missions follow interests and all can be finished', () => {
  const b = newBrain()
  for (let i = 0; i < 4; i++) observe(b, { kind: 'gene' })
  assert.equal(favourite(b), 'life')
  assert.equal(MISSIONS.find((m) => m.id === novaView(b).mission.id).topic, 'life')
  for (let guard = 0; novaView(b).mission && guard < 900; guard++) {
    observe(b, { kind: 'build', tags: [MISSIONS.find((m) => m.id === novaView(b).mission.id).tag] })
  }
  assert.equal(novaView(b).mission, null)
})

test('the universe refuses bad input', () => {
  const u = new Universe()
  const bad = [null, 5, {}, { t: 'life', world: 'w', genome: 'XYZ' }, { t: 'life', world: '__proto__', genome: A }, { t: 'build', world: 'w', kind: 'red', x: 99, y: 0, z: 0 },
    { t: 'build', world: 'w', kind: 'bomb', x: 0, y: 0, z: 0 }, { t: 'build', world: 'w', kind: 'red', x: 0.5, y: 0, z: 0 }, { t: 'name', id: 'u:1', name: 'rude word' },
    { t: 'name', id: 's:Sirius', name: 'x' }, { t: 'event', kind: 'seed' }, { t: 'answer', choice: 'x' }, { t: 'unbuild', world: 'nope', x: 0, y: 0, z: 0 }]
  for (const m of bad) assert.deepEqual(u.handle(m), [], JSON.stringify(m))
  assert.equal(u.state.brain.xp, 0)
  assert.deepEqual(u.state.worlds, {}) // rejected messages leave no empty worlds behind
})

test('naming, life and building are shared, limited and survive a restart', () => {
  let u = new Universe()
  const name = nameChoices('u:1,2,3,0')[2]
  assert.equal(u.handle({ t: 'name', id: 'u:1,2,3,0', name })[0].name, name)
  assert.deepEqual(u.handle({ t: 'name', id: 'u:1,2,3,0', name: nameChoices('u:1,2,3,0')[0] }), []) // first name stands
  for (let i = 0; i < LIMITS.creatures + 3; i++) u.handle({ t: 'life', world: 'w', genome: A })
  assert.equal(u.world('w').creatures.length, LIMITS.creatures)
  u.handle({ t: 'build', world: 'w', kind: 'dome', x: 1, y: 0, z: 1 })
  assert.deepEqual(u.handle({ t: 'build', world: 'w', kind: 'red', x: 1, y: 0, z: 1 }), [])
  u = new Universe(JSON.parse(JSON.stringify(u.state)))
  assert.equal(u.snapshot().names['u:1,2,3,0'], name)
  u.handle({ t: 'unbuild', world: 'w', x: 1, y: 0, z: 1 })
  assert.equal(u.world('w').blocks.length, 0)
})

test('Nova gets sleepy once when the play limit is reached', () => {
  const u = new Universe()
  u.handle({ t: 'settings', playMinutes: 2 })
  let t = new Date(2026, 0, 5, 12).getTime(), sleepy = 0
  for (let i = 0; i < 8; i++, t += 40e3) sleepy += u.handle({ t: 'touch' }, t).filter((m) => m.mood === 'sleepy').length
  assert.equal(sleepy, 1)
  assert.match(u.handle({ t: 'settings', nickname: '<b>Al\u0000' })[0].settings.nickname, /^bAl$/)
})

test('camera-only play counts towards the limit, without earning anything', () => {
  const u = new Universe()
  u.handle({ t: 'settings', playMinutes: 2 })
  let t = new Date(2026, 0, 5, 12).getTime(), sleepy = 0
  for (let i = 0; i < 6; i++, t += 30e3) sleepy += u.handle({ t: 'active' }, t).filter((m) => m.mood === 'sleepy').length
  assert.equal(sleepy, 1)
  assert.equal(u.state.brain.xp, 0)
})

test('time away from the game does not count as play', () => {
  const u = new Universe(), t = new Date(2026, 0, 5, 12).getTime()
  u.handle({ t: 'active' }, t)
  u.handle({ t: 'active' }, t + 30e3)
  u.handle({ t: 'active' }, t + 630e3) // back after ten minutes
  assert.equal(u.state.play.ms, 30e3)
  u.handle({ t: 'active' }, t + 660e3)
  assert.equal(u.state.play.ms, 60e3)
})

test('scanning remembers what was found on each world, and unknown events are ignored', () => {
  const u = new Universe()
  const first = u.handle({ t: 'scan', world: 'exo:X b', kinds: ['rock', 'tree', 'rock', 'gold'] })
  assert.deepEqual(first.find((m) => m.t === 'world').world.found, ['rock', 'tree'])
  assert.equal(u.state.brain.counts.discover, 2) // one for each new kind
  u.handle({ t: 'scan', world: 'exo:X b', kinds: ['rock'] })
  assert.equal(u.state.brain.counts.discover, 2)
  assert.equal(u.state.brain.counts.scan, 2)
  // Nothing nearby: Nova still notices, but no world is created for it.
  assert.equal(u.handle({ t: 'scan', world: 'exo:Y b', kinds: [] }).length, 1)
  assert.equal(u.state.worlds['exo:Y b'], undefined)
  assert.deepEqual(u.handle({ t: 'event', kind: 'cheat' }), [])
})

test('each glow gem is collected once, and all of them finishes the world', () => {
  const u = new Universe()
  for (const bad of [-1, GEMS, 1.5, '2', undefined]) assert.deepEqual(u.handle({ t: 'collect', world: 'sol:Mars', i: bad }), [])
  for (let i = 0; i < GEMS; i++) assert.equal(u.handle({ t: 'collect', world: 'sol:Mars', i }).some((m) => m.t === 'world'), true)
  assert.deepEqual(u.handle({ t: 'collect', world: 'sol:Mars', i: 0 }), [])
  assert.equal(u.state.brain.counts.gem, GEMS)
  assert.equal(u.state.brain.counts.gemsAll, 1)
})

test('the logbook counts what was done and awards badges', () => {
  const u = new Universe()
  let log = logbook(novaView(u.state.brain), u.state.worlds, u.state.names)
  assert.equal(log.badges.some((b) => b.earned), false)
  for (let i = 0; i < GEMS; i++) u.handle({ t: 'collect', world: 'sol:Mars', i })
  u.handle({ t: 'event', kind: 'land', tags: ['Earth'] })
  log = logbook(novaView(u.state.brain), u.state.worlds, u.state.names)
  const earned = log.badges.filter((b) => b.earned).map((b) => b.name)
  assert.deepEqual(earned, ['First steps', 'Home planet', 'Clean sweep'])
  assert.deepEqual(log.badges.find((b) => b.name === 'Gem hunter'), { name: 'Gem hunter', text: 'Find 10 glow gems', have: 6, need: 10, earned: false })
  assert.equal(new Map(log.stats).get('Glow gems'), '6')
})

test('every fact has a quiz with three different answers, and every mission has a way to finish', () => {
  assert.equal(new Set(FACTS.map((f) => f.id)).size, FACTS.length)
  for (const f of FACTS) assert.equal(f.q && f.more && new Set(f.a).size, 3, f.id)
  assert.equal(new Set(MISSIONS.map((m) => m.id)).size, MISSIONS.length)
})

test('the Mars mission needs a landing', () => {
  const b = newBrain()
  observe(b, { kind: 'visitPlanet', name: 'Mars', tags: ['planet', 'Mars'] })
  assert.ok(!b.done.includes('mars'))
  observe(b, { kind: 'land', name: 'Venus', tags: ['Venus'] })
  assert.ok(!b.done.includes('mars'))
  observe(b, { kind: 'land', name: 'Mars', tags: ['Mars'] })
  assert.ok(b.done.includes('mars'))
})

test('starting over keeps what the grown-up switched off', () => {
  const u = new Universe()
  u.handle({ t: 'settings', voice: false, sound: false, motion: false, playMinutes: 30, nickname: 'Bee' })
  u.handle({ t: 'build', world: 'w', kind: 'red', x: 0, y: 0, z: 0 })
  const [state] = u.handle({ t: 'reset' })
  assert.deepEqual(state.settings, { nickname: 'Explorer', voice: false, sound: false, motion: false, roam: false, playMinutes: 30 })
  assert.deepEqual(state.worlds, {})
})

test('our own moons can be landed on and keep a dome', async () => {
  const { solarPlanets, environment } = await import('../src/shared/worlds.js')
  const planets = solarPlanets(new Date('2026-01-01'))
  const moons = planets.flatMap((p) => p.moons)
  assert.deepEqual(moons.map((m) => m.id), ['sol:Moon', 'sol:Io', 'sol:Europa', 'sol:Titan'])
  const moon = moons[0]
  assert.ok(Math.abs(moon.gravity - 0.165) < 0.01) // about a sixth of Earth's
  for (const m of moons) assert.equal(environment(m).dome, true)
  const u = new Universe()
  u.handle({ t: 'event', kind: 'land', name: 'The Moon', tags: ['Moon', 'rock'] })
  const { logbook } = await import('../src/shared/log.js')
  assert.ok(logbook(novaView(u.state.brain), u.state.worlds, u.state.names).badges.find((b) => b.name === 'Moon walker').earned)
})

test('a world id that every object has cannot reach the built-in of that name', () => {
  const u = new Universe()
  assert.deepEqual(u.handle({ t: 'unbuild', world: 'constructor', x: 0, y: 0, z: 0 }), [])
  const [m] = u.handle({ t: 'collect', world: 'constructor', i: 0 })
  assert.deepEqual(m.world, { creatures: [], blocks: [], gems: [0] })
  assert.ok(Object.hasOwn(u.state.worlds, 'constructor'))
  assert.equal(typeof Object.prototype.constructor.gems, 'undefined')
})

test('one scan that finds three new kinds counts three times', () => {
  const u = new Universe()
  u.handle({ t: 'scan', world: 'w', kinds: ['rock', 'crystal', 'tree'] })
  assert.equal(u.state.brain.counts.discover, 3)
  assert.equal(u.state.brain.counts.scan, 1)
  u.handle({ t: 'scan', world: 'w', kinds: ['rock'] })
  assert.equal(u.state.brain.counts.discover, 3)
})

test('redoing an older action does not count play time twice', () => {
  const u = new Universe(), t0 = Date.UTC(2026, 0, 5, 12)
  u.handle({ t: 'active' }, t0)
  u.handle({ t: 'active' }, t0 + 60e3)
  u.handle({ t: 'build', world: 'w', kind: 'red', x: 0, y: 0, z: 0 }, t0 + 30e3) // redone late
  u.handle({ t: 'active' }, t0 + 90e3)
  assert.equal(u.state.play.ms, 90e3)
})

test('experiments are answered from the world itself', () => {
  const by = (p) => Object.fromEntries(experimentsFor(p).map((e) => [e.id, e]))
  const mars = by(solarPlanets().find((p) => p.name === 'Mars'))
  assert.equal(mars.jump.options[mars.jump.answer], 'Higher than on Earth')
  assert.equal(mars.heat.options[mars.heat.answer], 'Colder than ice')
  assert.equal(mars.size.options[mars.size.answer], 'Smaller than Earth')
  assert.equal(mars.year.options[mars.year.answer], 'Longer')
  const earth = by(solarPlanets().find((p) => p.name === 'Earth'))
  for (const e of Object.values(earth)) assert.equal(e.answer, 1, e.id)
  const moon = by(solarPlanets().find((p) => p.name === 'Earth').moons[0])
  assert.equal(moon.year, undefined) // a moon goes around a planet, not a star
  for (const p of solarPlanets()) for (const e of experimentsFor(p)) {
    assert.ok(EXPERIMENTS.includes(e.id) && e.options.length === 3 && e.options[e.answer] && e.result, `${p.name} ${e.id}`)
  }
})

test('Nova cheers an experiment whether the guess was right or wrong', () => {
  const u = new Universe()
  assert.deepEqual(u.handle({ t: 'experiment', id: 'nonsense', right: true }), [])
  const wrong = u.handle({ t: 'experiment', id: 'jump', right: false }).find((m) => m.t === 'nova')
  assert.match(wrong.say, /Surprise/)
  const right = u.handle({ t: 'experiment', id: 'heat', right: true }).find((m) => m.t === 'nova')
  assert.match(right.say, /right/)
  const { counts } = novaView(u.state.brain)
  assert.equal(counts.experiment, 2)
  assert.equal(counts.goodGuess, 1)
  assert.ok(u.state.brain.done.includes('test'))
  assert.ok(logbook(novaView(u.state.brain)).badges.find((b) => b.name === 'Junior scientist').earned)
})

test('an experiment tells the real pull where the game holds gravity back', () => {
  const heavy = experimentsFor({ gravity: 6, mass: 2000, radius: 12.5, temp: 400, period: 9000 }).find((e) => e.id === 'jump')
  assert.match(heavy.result, /13 times/)
  assert.match(heavy.result, /only pulls 6 times/)
  // Only just over the limit, like TOI-1853 b.
  const just = experimentsFor({ gravity: 6, mass: 73.2, radius: 3.46, temp: 1500, period: 1.24 }).find((e) => e.id === 'jump')
  assert.match(just.result, /pulls 6\.1 times.*only pulls 6 times/)
  for (const p of solarPlanets()) assert.doesNotMatch(experimentsFor(p)[0].result, /only pulls/, p.name)
  const mars = experimentsFor(solarPlanets().find((p) => p.name === 'Mars')).find((e) => e.id === 'jump')
  assert.doesNotMatch(mars.result, /only pulls/)
})

test('driving is off until a grown-up allows it, and starting over keeps their choice', () => {
  const u = new Universe()
  assert.equal(u.state.settings.roam, false)
  u.handle({ t: 'settings', roam: true })
  u.handle({ t: 'reset' })
  assert.equal(u.state.settings.roam, true)
  u.handle({ t: 'settings', roam: 'yes' })
  assert.equal(u.state.settings.roam, true)
})

test('an answer to an earlier quiz does not close a later one with the same choice', () => {
  const u = new Universe()
  u.state.brain.facts.mars = { box: 0, due: 0 }
  const quiz = { id: 'mars', q: 'Why is Mars red?', options: ['Rusty dust', 'It is on fire', 'Red plants'] }
  u.state.brain.quiz = quiz
  assert.deepEqual(u.handle({ t: 'answer', choice: 'It is on fire', quiz: 'venus' }), [])
  assert.equal(u.state.brain.quiz.id, 'mars')
  assert.equal(u.handle({ t: 'answer', choice: 'Rusty dust', quiz: 'mars' })[0].right, true)
  u.state.brain.quiz = quiz
  assert.equal(u.handle({ t: 'answer', choice: 'Rusty dust' })[0].right, true) // an older page does not say which quiz
})

test('a creature set free but lost before it was saved is offered again, once', async (t) => {
  const store = new Map(), was = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } })
  t.after(() => { delete globalThis.sessionStorage; if (was) Object.defineProperty(globalThis, 'sessionStorage', was) })
  let pages = 0
  const page = () => import(`../src/game/kept.js?page=${pages++}`) // each one is a page just loaded
  const draft = { genome: 'ACGT', mixed: true }, twin = { id: 1, genome: 'ACGT' }
  const without = { Mars: { creatures: [twin] } }, has = { Mars: { creatures: [twin, { id: 2, genome: 'ACGT' }] } }
  let lab = await page()
  lab.keep('Mars', draft, new Set([1]))
  assert.equal(lab.lost(has), null) // it is there
  lab.settled(without) // saved, but without it
  lab = await page()
  assert.deepEqual(lab.lost(without), draft)
  assert.equal(lab.lost(without), null)
  lab.keep('Mars', draft, new Set([1]))
  lab.settled(has)
  assert.equal((await page()).lost({}), null) // it was saved, so a later start over does not bring it back
})

// Pages of one tab, each one just loaded, that share what the tab holds.
function labs(t) {
  const store = new Map(), was = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } })
  t.after(() => { delete globalThis.sessionStorage; if (was) Object.defineProperty(globalThis, 'sessionStorage', was) })
  return () => import(`../src/game/kept.js?lab=${Math.random()}`)
}

test('a start over forgets the creatures from before it, also one found out later, and nothing else does', async (t) => {
  const page = labs(t), u = new Universe(), draft = { genome: 'ACGT', mixed: false }
  const count = () => u.snapshot().resets
  let lab = await page()
  lab.keep('Mars', draft, [], count())
  u.handle({ t: 'settings', nickname: 'Ada' })
  lab.restarted(count())
  lab.restarted(undefined) // an older base station does not say
  lab = await page()
  assert.deepEqual(lab.lost({}), draft)
  lab.keep('Mars', draft, [], count())
  u.handle({ t: 'reset' })
  lab = await page() // the page was away when it happened
  lab.restarted(count())
  assert.equal(lab.lost({}), null)
  // After a start over that was lost again, the next one still counts.
  lab.keep('Mars', draft, [], 1)
  lab.restarted(0)
  lab.restarted(1)
  assert.equal(lab.lost({}), null)
})

test('each start over is its own adventure, also when the one before it was lost before it was saved', async (t) => {
  const page = labs(t), u = new Universe(), draft = { genome: 'ACGT', mixed: false }
  const disk = JSON.stringify(u.state) // from before adventures had names
  const back = () => new Universe(JSON.parse(disk)) // a base station or a page that starts again
  u.handle({ t: 'reset' })
  const lab = await page()
  lab.restarted(u.snapshot().run)
  lab.keep('Mars', draft, [], u.snapshot().run)
  assert.equal(new Universe(JSON.parse(JSON.stringify(u.state))).snapshot().run, u.snapshot().run) // a saved one stays the same
  const again = back()
  again.handle({ t: 'reset' })
  assert.equal(again.snapshot().resets, u.snapshot().resets)
  lab.restarted(again.snapshot().run)
  assert.equal(lab.lost({}), null)
})

test('creatures from before a start over wait until it is saved, and come back with their adventure', async (t) => {
  const page = labs(t), u = new Universe(), draft = { genome: 'ACGT', mixed: false }
  const old = u.snapshot().run
  u.handle({ t: 'reset' })
  const next = u.snapshot().run
  let lab = await page()
  lab.restarted(old)
  lab.keep('Mars', draft, [], old)
  lab.restarted(next)
  assert.equal(lab.lost({}), null)
  lab.settled({}, old) // another tab could not save its start over, and this one saved the old adventure
  lab = await page()
  lab.restarted(old)
  assert.deepEqual(lab.lost({}), draft)
  lab.keep('Mars', draft, [], old)
  lab.restarted(next)
  lab.settled({}) // the start over is saved
  lab.restarted(old)
  assert.equal(lab.lost({}), null)
})

test('several creatures lost before they were saved are offered one at a time, without the saved ones', async (t) => {
  const page = labs(t), draft = (genome) => ({ genome, mixed: false })
  let lab = await page()
  for (const g of ['A', 'C', 'G']) lab.keep('Mars', draft(g), [], 0)
  lab.settled({ Mars: { creatures: [{ id: 1, genome: 'C' }] } })
  lab = await page()
  assert.deepEqual([lab.lost({}), lab.lost({}), lab.lost({})], [draft('A'), draft('G'), null])
  for (let i = 0; i < 20; i++) lab.keep('Mars', draft(String(i)), [], 0)
  assert.deepEqual(lab.lost({}), draft('12')) // only the last eight are kept
})

test('a creature the lab offers is kept until it is set free or dropped, so a reload offers it again', async (t) => {
  const page = labs(t), draft = { genome: 'ACGT', mixed: false }, other = { genome: 'TTTT', mixed: true }
  let lab = await page()
  lab.restarted('a')
  lab.keep('Mars', draft, [], 'a')
  assert.deepEqual(lab.lost({}), draft)
  assert.equal(lab.lost({}), null) // not twice at once
  lab = await page()
  lab.restarted('a')
  assert.deepEqual(lab.lost({}), draft)
  lab.keep('Mars', other, [], 'a') // changed in the lab and set free: only what was set free is kept now
  lab = await page()
  assert.deepEqual([lab.lost({}), lab.lost({})], [other, null])
  lab.dropped()
  assert.equal((await page()).lost({}), null)
})

test('a creature the lab offers goes back to waiting when the adventure changes', async (t) => {
  const page = labs(t), draft = { genome: 'ACGT', mixed: false }, lab = await page()
  assert.equal(lab.restarted('a'), false)
  lab.keep('Mars', draft, [], 'a')
  assert.deepEqual(lab.lost({}), draft)
  assert.equal(lab.restarted('a'), false) // only a dropped connection
  assert.equal(lab.restarted('b'), true) // the lab must let go of it
  assert.equal(lab.lost({}), null)
  lab.dropped() // what the lab shows now is something else
  assert.equal(lab.restarted('a'), false)
  assert.deepEqual(lab.lost({}), draft)
})

test('a removal does not take a block the player has not seen yet', () => {
  const u = new Universe(), at = { world: 'w', x: 1, y: 0, z: 1 }
  const kinds = () => u.world('w').blocks.map((b) => b.kind)
  u.handle({ t: 'build', ...at, kind: 'red' })
  u.handle({ t: 'unbuild', ...at, kind: 'red' })
  u.handle({ t: 'build', ...at, kind: 'teal' }) // by another tab
  assert.deepEqual(u.handle({ t: 'unbuild', ...at, kind: 'red' }), [])
  assert.deepEqual(kinds(), ['teal'])
  u.handle({ t: 'unbuild', ...at, kind: 'teal' })
  assert.deepEqual(kinds(), [])
  u.handle({ t: 'build', ...at, kind: 'teal' })
  u.handle({ t: 'unbuild', ...at }) // an older page does not say
  assert.deepEqual(kinds(), [])
})

test('what was meant for the adventure before a start over does not reach the new one', () => {
  const at = { world: 'w', x: 1, y: 0, z: 1, kind: 'red' }, genome = randomGenome()
  for (const saved of [undefined, { version: 1 }]) {
    const u = new Universe(saved), { run } = u.snapshot()
    assert.ok(u.handle({ t: 'build', ...at, run }).length) // also in a save without a name for its adventure
    u.handle({ t: 'reset' })
    assert.deepEqual(u.handle({ t: 'life', world: 'w', genome, run }), [])
    assert.deepEqual(u.handle({ t: 'build', ...at, run }), [])
    assert.ok(u.handle({ t: 'build', ...at }).length) // an older page does not say
    assert.deepEqual(u.handle({ t: 'unbuild', ...at, run }), [])
    assert.ok(u.handle({ t: 'life', world: 'w', genome, run: u.run }).length)
    assert.ok(u.handle({ t: 'life', world: 'w', genome }).length)
    assert.deepEqual([u.world('w').creatures.length, u.world('w').blocks.length], [2, 1])
  }
})

test('a start over meant for an earlier adventure does not erase the one after it', () => {
  const u = new Universe(null)
  const first = u.snapshot().run
  u.handle({ t: 'reset', run: first })
  const second = u.snapshot().run
  assert.notEqual(second, first)
  u.handle({ t: 'settings', nickname: 'Pip' })
  assert.deepEqual(u.handle({ t: 'reset', run: first }), [])
  assert.equal(u.snapshot().run, second)
  assert.equal(u.state.settings.nickname, 'Pip')
})

test('a gem or a scan meant for an earlier adventure is not counted in the one after it', () => {
  const u = new Universe(null)
  const first = u.snapshot().run
  u.handle({ t: 'reset' })
  assert.deepEqual(u.handle({ t: 'collect', world: 'sol:Mars', i: 0, run: first }), [])
  assert.deepEqual(u.handle({ t: 'scan', world: 'sol:Mars', kinds: ['rock'], run: first }), [])
  assert.deepEqual(u.snapshot().worlds, {})
  assert.ok(u.handle({ t: 'collect', world: 'sol:Mars', i: 0, run: u.snapshot().run }).length)
})

test('leaving the lab keeps a creature that was set free but never answered, and no other', async (t) => {
  const page = labs(t), draft = { genome: 'ACGT', mixed: true }
  let lab = await page()
  lab.restarted('a')
  lab.leave('Mars', draft, null) // only thrown away
  assert.equal(lab.lost({}), null)
  lab.leave('Mars', draft, { genome: 'TTTT', before: new Set(), run: 'a' }) // changed since
  assert.equal(lab.lost({}), null)
  lab.leave('Mars', draft, { genome: 'ACGT', before: new Set([1]), run: 'a' })
  lab = await page()
  lab.restarted('a')
  assert.equal(lab.lost({ Mars: { creatures: [{ id: 2, genome: 'ACGT' }] } }), null) // it did arrive after all
  assert.deepEqual(lab.lost({}), draft)
})

test('a creature set free just before a start over is not offered in the adventure after it', async (t) => {
  const page = labs(t), draft = { genome: 'ACGT', mixed: true }, release = { genome: 'ACGT', before: new Set(), run: 'a' }
  const lab = await page()
  lab.restarted('a')
  lab.restarted('b') // someone started over while the lab was open
  lab.leave('Mars', draft, release)
  assert.equal(lab.lost({}), null)
  lab.restarted('a') // that start over was lost before it was saved
  assert.deepEqual(lab.lost({}), draft)
})

// ---- The submarine ------------------------------------------------------------------------
test('only worlds with a sea can be dived in, and each sea says what is real', async () => {
  const { ocean, SUNK } = await import('../src/shared/worlds.js')
  const { FINDS } = await import('../src/shared/universe.js')
  const sol = solarPlanets().flatMap((p) => [p, ...p.moons]), named = (n) => sol.find((p) => p.name === n)
  assert.deepEqual(sol.filter((p) => ocean(p)).map((p) => p.name), ['Earth', 'Europa', 'Titan'])
  const earth = ocean(named('Earth')), europa = ocean(named('Europa')), titan = ocean(named('Titan'))
  assert.ok(earth.real && europa.real && titan.real)
  assert.equal(earth.kind, 'water')
  assert.equal(europa.kind, 'ice')
  assert.equal(europa.floor, false) // the real sea floor is far below the dive
  assert.equal(titan.kind, 'methane')
  for (const sea of [earth, europa]) assert.ok(sea.zones.length >= 3) // three real facts on the way down
  assert.ok(earth.finds.every((f) => f.real))
  assert.ok(europa.finds.every((f) => !f.real) && titan.finds.every((f) => !f.real)) // nobody has seen those yet
  assert.equal(ocean({ gravity: 1, temp: 288, radius: 1 }), null) // not a whole world
  assert.equal(ocean(null), null)

  const star = { id: 'u:9,9,9', name: 'Test', absmag: 4.8 }
  const others = [...Array.from({ length: 40 }, (_, i) => imaginedPlanets({ ...star, id: `u:${i},0,0` })).flat(),
    ...exoPlanets([['Wet b', 1, 1, 365, 1, 280, 2020], ['Cold b', 1, 1, 900, 3, 150, 2020], ['Big b', 11, 300, 900, 3, 150, 2020]], star)]
  const seas = others.map((p) => [p, ocean(p)]).filter(([, sea]) => sea)
  assert.ok(seas.some(([, sea]) => sea.kind === 'water') && seas.some(([, sea]) => sea.kind === 'ice'))
  for (const [p, sea] of seas) {
    assert.equal(sea.real, false, p.id)
    assert.match(sea.note, /imagined/, p.id)
    assert.ok(sea.finds.every((f) => !f.real), p.id)
    assert.deepEqual(ocean(p), sea) // the same sea for everyone
  }
  assert.equal(ocean(others.find((p) => p.type === 'gas')), null)
  assert.equal(ocean(others.find((p) => p.id === 'exo:Big b')), null)
  assert.match(ocean(others.find((p) => p.id === 'exo:Wet b')).note, /planet is real. Its sea is imagined/)

  for (const [p, sea] of [...seas, ...[earth, europa, titan].map((s) => [{ id: 'sol' }, s])]) {
    assert.equal(sea.zones[0].from, 0, p.id)
    assert.ok(sea.zones.every((z, i) => z.from < sea.deep && (!i || z.from > sea.zones[i - 1].from)), p.id)
    assert.ok(sea.deep >= 100 && sea.dim > 0 && sea.top > 0 && sea.per > 0, p.id)
    assert.ok(sea.finds.length >= 1 && sea.finds.every((f) => FINDS.includes(f.shape) && f.at >= 0 && f.at <= 1), p.id)
    assert.equal(new Set(sea.finds.map((f) => f.shape)).size, sea.finds.length, p.id)
    // Short and plain: no sentence a six-year-old has to hold their breath for.
    for (const text of [sea.note, ...sea.zones.map((z) => z.fact), ...sea.finds.map((f) => f.fact)]) {
      for (const s of text.split(/(?<=[.!?]) /)) assert.ok(s.split(' ').length <= 20, s)
    }
  }
  assert.ok(SUNK.length === 2 && SUNK.every((i) => Number.isInteger(i) && i >= 0 && i < GEMS))
})

test('light fades and the squeeze grows on the way down', async () => {
  const { ocean, seaLight, seaPress, seaZone } = await import('../src/shared/worlds.js')
  const sol = solarPlanets().flatMap((p) => [p, ...p.moons])
  const earth = ocean(sol.find((p) => p.name === 'Earth')), europa = ocean(sol.find((p) => p.name === 'Europa'))
  assert.equal(seaLight(earth, 0), 1)
  assert.equal(seaLight(earth, -5), 1)
  let last = 2
  for (let m = 0; m <= earth.deep; m += 50) { const k = seaLight(earth, m); assert.ok(k < last && k > 0); last = k }
  assert.ok(seaLight(earth, earth.deep) < 0.01) // the midnight zone
  assert.ok(seaLight(europa, 300) < 0.01) // dark soon under the ice
  assert.equal(seaPress(earth, 0), 1)
  assert.ok(Math.abs(seaPress(earth, 10) - 2) < 1e-9) // 10 metres of sea press as hard as all the air
  assert.ok(Math.abs(seaPress(earth, 1000) - 101) < 1e-9)
  // The same water presses far more gently where gravity is weak.
  assert.ok(seaPress(europa, 100) - seaPress(europa, 0) < (seaPress(earth, 100) - seaPress(earth, 0)) / 5)
  assert.equal(seaZone(earth, 0).name, 'Sunlight zone')
  assert.equal(seaZone(earth, 199).name, 'Sunlight zone')
  assert.equal(seaZone(earth, 200).name, 'Twilight zone')
  assert.equal(seaZone(earth, earth.deep).name, 'Midnight zone')
  assert.equal(seaZone(earth, -3).name, 'Sunlight zone')
})

test('the dive experiment is only asked where there is a sea, and counts like the others', async () => {
  const { ocean } = await import('../src/shared/worlds.js')
  const sol = solarPlanets().flatMap((p) => [p, ...p.moons])
  for (const p of sol) assert.equal(experimentsFor(p).some((e) => e.id === 'dive'), !!ocean(p), p.name)
  const dive = (n) => experimentsFor(sol.find((p) => p.name === n)).find((e) => e.id === 'dive')
  assert.equal(dive('Earth').options[dive('Earth').answer], 'About the same')
  // Europa used to be marked "More gently" from its weak gravity alone, while the gauge beside it read 253 against 101.
  assert.equal(dive('Europa').options[dive('Europa').answer], 'Harder')
  assert.match(dive('Europa').result, /presses about 253 times as hard as the air at home\. The sea on Earth presses 101 times as hard at that depth/)
  assert.match(dive('Europa').result, /each metre adds less squeeze\. But the thick ice on top presses hard as well/)
  assert.equal(dive('Titan').options[dive('Titan').answer], 'More gently')
  const exo = exoPlanets([['Wet b', 1.5, 6, 365, 1, 280, 2020]], { id: 's:1', name: 'S', absmag: 4.8 })[0]
  const heavy = experimentsFor(exo).find((e) => e.id === 'dive')
  assert.equal(heavy.options[heavy.answer], 'Harder')
  assert.match(heavy.result, /The sea here is imagined/)
  for (const e of [dive('Earth'), dive('Europa'), dive('Titan'), heavy]) assert.ok(e.options.length === 3 && e.q && e.test && e.result)
  // The answer is always the one the depth gauge shows at the bottom, next to Earth's sea at the same depth.
  const { seaPress } = await import('../src/shared/worlds.js')
  const home = ocean(sol.find((p) => p.name === 'Earth')), star = { id: 's:2', name: 'T', absmag: 4.8 }
  const many = [...sol, ...Array.from({ length: 60 }, (_, i) => imaginedPlanets({ ...star, id: `u:${i},1,2` })).flat(),
    ...exoPlanets(Array.from({ length: 40 }, (_, i) => [`D${i} b`, 0.5 + (i % 8) * 0.2, 0.1 + (i % 9) * 0.7, 365, 1, i % 2 ? 150 : 285, 2020]), star)]
  const kinds = new Set()
  let lids = 0
  for (const p of many) {
    const sea = ocean(p), e = experimentsFor(p).find((x) => x.id === 'dive')
    if (!sea) continue
    const here = seaPress(sea, sea.deep), there = seaPress(home, sea.deep)
    assert.equal(e.answer, here < there * 0.8 ? 0 : here <= there * 1.25 ? 1 : 2, p.id)
    kinds.add(`${sea.kind}${e.answer}`)
    if (sea.kind === 'ice' && e.answer !== (sea.per < 0.08 ? 0 : sea.per <= 0.125 ? 1 : 2)) lids++
    if (p.id !== 'sol:Earth') assert.ok(e.result.includes(` ${here >= 100 ? Math.round(here).toLocaleString('en') : Number(here.toPrecision(2))} times as hard as the air at home`), p.id)
    assert.doesNotMatch(e.result, /undefined|NaN/, p.id)
  }
  assert.ok(lids > 0) // seas where the ice on top changes the answer were looked at
  for (const k of ['water0', 'water2', 'ice0', 'ice2']) assert.ok(kinds.has(k), k)

  const u = new Universe()
  assert.ok(EXPERIMENTS.includes('dive'))
  const out = u.handle({ t: 'experiment', id: 'dive', right: true })
  assert.match(out.find((m) => m.t === 'nova').say, /Your guess was right/)
  assert.equal(u.state.brain.counts.experiment, 1)
  assert.equal(u.state.brain.counts.goodGuess, 1)
})

test('what the submarine finds is saved the same way as on land', async () => {
  const { ocean, SUNK } = await import('../src/shared/worlds.js')
  const u = new Universe()
  for (const p of solarPlanets().flatMap((q) => [q, ...q.moons]).filter((q) => ocean(q))) {
    const sea = ocean(p)
    for (const i of SUNK) assert.ok(u.handle({ t: 'collect', world: p.id, i }).some((m) => m.t === 'world'), p.name)
    assert.deepEqual(u.handle({ t: 'collect', world: p.id, i: SUNK[0] }), []) // not twice
    u.handle({ t: 'scan', world: p.id, kinds: [...sea.finds.map((f) => f.shape), 'gem'] })
    assert.deepEqual(u.world(p.id).found, sea.finds.map((f) => f.shape), p.name)
  }
  // It survives a reload: the saved state is all there is.
  const again = new Universe(JSON.parse(JSON.stringify(u.state)))
  assert.deepEqual(again.world('sol:Europa').gems, SUNK)
  assert.deepEqual(again.world('sol:Earth').found, ['tree', 'cap', 'rock'])
  const log = logbook(again.snapshot().nova, again.snapshot().worlds, {})
  assert.equal(new Map(log.stats).get('Glow gems'), '6')
  assert.equal(new Map(log.stats).get('Things scanned'), '5')
  assert.equal(again.snapshot().nova.counts.gem, 6)
})

test('Nova can teach the sea facts, each from a landing the game really reports', () => {
  const sea = ['sea-dark', 'sea-press', 'enceladus', 'europa-dark']
  for (const id of sea) assert.ok(FACTS.some((f) => f.id === id), id)
  const landings = { 'sea-dark': ['Earth', 'temperate'], 'sea-press': ['Earth', 'temperate'], enceladus: ['Europa', 'ice'], 'europa-dark': ['Europa', 'ice'] }
  for (const id of sea) {
    const u = new Universe()
    for (let i = 0; i < 12 && !u.state.brain.facts[id]; i++) u.handle({ t: 'event', kind: 'land', name: 'There', tags: landings[id] }, 1e6 + i)
    assert.ok(u.state.brain.facts[id], id)
  }
})

// A genome with every gene in the middle, except the ones given: 0 is the lowest value, 1 the highest.
const withGenes = (set) => GENES.map((g) => (g.key in set ? (set[g.key] ? 'TTT' : 'AAA') : 'CAA')).join('')

test('a creature decides which printed pieces Nova wears, from the pieces that exist', () => {
  // The body has two kinds of ears, two kinds of tail and one snout, and nothing else.
  assert.deepEqual(SWAP_PIECES, { ears: { long: 'long ears', round: 'round ears' }, tail: { long: 'long tail', short: 'short tail' }, snout: { cone: 'cone snout', none: 'no snout' } })
  const smooth = buildCard(withGenes({ fur: 0, fins: 1, eyes: 0 }))
  assert.deepEqual([smooth.ears, smooth.tail, smooth.snout], ['long', 'long', 'cone'])
  assert.deepEqual(smooth.steps, ['Click on the long ears.', 'Click on the long tail.', 'Click on the cone snout.'])
  const fluffy = buildCard(withGenes({ fur: 1, fins: 0, eyes: 1 }))
  assert.deepEqual([fluffy.ears, fluffy.tail, fluffy.snout], ['round', 'short', 'none'])
  assert.deepEqual(fluffy.steps, ['Click on the round ears.', 'Click on the short tail.', 'Leave the snout off.'])
  // Only fur, fins and eyes count: the other genes change nothing.
  assert.deepEqual(buildCard(withGenes({ fur: 1, fins: 0, eyes: 1, size: 1, legs: 0, hue: 1, leaf: 1, reach: 0 })), fluffy)
  // The same creature always gives the same card, every creature gives a whole one, and all eight cards can be made.
  const r = rng('cards'), seen = new Set()
  for (let i = 0; i < 400; i++) {
    const g = randomGenome(r), c = buildCard(g)
    assert.deepEqual(buildCard(g), c)
    assert.ok(c.ears in SWAP_PIECES.ears && c.tail in SWAP_PIECES.tail && c.snout in SWAP_PIECES.snout)
    assert.equal(c.steps.length, 3)
    assert.equal(c.why.length, 3)
    for (const line of [...c.steps, ...c.why]) assert.ok(line.length <= 60 && line.endsWith('.'), line)
    seen.add(c.ears + c.tail + c.snout)
  }
  assert.equal(seen.size, 8)
  for (const bad of [null, undefined, '', 'ACGT', 5, {}, 'X'.repeat(24)]) assert.equal(buildCard(bad), null)
})

test('the creature chosen as Nova\'s look is saved, told to every screen, and never moves the robot', () => {
  let u = new Universe()
  assert.equal(u.snapshot().look, null)
  const g = withGenes({ fur: 0 }), other = withGenes({ fur: 1 })
  for (const bad of [{ t: 'look' }, { t: 'look', genome: 'XYZ' }, { t: 'look', genome: 5 }, { t: 'look', genome: { genome: g } }]) assert.deepEqual(u.handle(bad), [])
  // The only news is the look itself: no words and no mood from Nova, which are what the body reacts to.
  assert.deepEqual(u.handle({ t: 'look', genome: g }), [{ t: 'look', look: { genome: g } }])
  assert.deepEqual(u.handle({ t: 'look', genome: g }), []) // the same again changes nothing
  assert.equal(u.state.brain.xp, 0)
  assert.equal(u.state.brain.mood, 'happy')
  assert.deepEqual(u.snapshot().look, { genome: g })
  // Only one creature at a time, and it survives a restart.
  u.handle({ t: 'look', genome: other })
  u = new Universe(JSON.parse(JSON.stringify(u.state)))
  assert.deepEqual(u.snapshot().look, { genome: other })
  // Meant for an earlier adventure: not taken.
  assert.deepEqual(u.handle({ t: 'look', genome: g, run: 'another' }), [])
  assert.deepEqual(u.handle({ t: 'look', genome: null }), [{ t: 'look', look: null }])
  assert.deepEqual(u.handle({ t: 'look', genome: null }), [])
  // A start over forgets it, and a save edited by hand cannot bring in anything but a genome.
  u.handle({ t: 'look', genome: g })
  u.handle({ t: 'reset' })
  assert.equal(u.snapshot().look, null)
  assert.equal(new Universe({ version: 1, look: { genome: '<b>', name: 'x' } }).snapshot().look, null)
  assert.deepEqual(new Universe({ version: 1, look: { genome: g, extra: '<b>' } }).snapshot().look, { genome: g })
  assert.equal(new Universe({ version: 1 }).snapshot().look, null) // a save from before there was a look
})

test('the scanner tells each thing a fact of its own', async () => {
  const { scanFacts } = await import('../src/game/finds.js')
  // On Earth the rock used to be given the fact about trees.
  assert.match(scanFacts('sol:Earth').tree, /trees/)
  assert.doesNotMatch(scanFacts('sol:Earth').rock, /tree/)
  assert.match(scanFacts('sol:Earth').rock, /rocks/)
  // An imagined plant on a real world used to be given a real fact about the planet.
  for (const p of solarPlanets().flatMap((q) => [q, ...(q.moons ?? [])])) {
    const f = scanFacts(p.id)
    assert.notEqual(f.rock, f.tree, p.id)
    if (p.id !== 'sol:Earth') assert.equal(f.tree, 'Plants use light to make their food.', p.id)
  }
  assert.match(scanFacts('sol:Mars').rock, /Mars/)
  assert.deepEqual(scanFacts('anywhere else'), { rock: 'Rocks are made of minerals, on every rocky world.', tree: 'Plants use light to make their food.' })
})

test('the first mission does not send a new player to where they already are', () => {
  // A new game starts at the Sun, so "fly home to the Sun" made no sense there.
  const first = novaView(newBrain()).mission
  assert.equal(first.id ?? MISSIONS.find((m) => m.text === first.text).id, 'mars')
  assert.doesNotMatch(first.text, /fly home/i)
  assert.match(first.text, /Mars/)
  for (const m of MISSIONS) assert.ok(m.text.length <= 48, m.text) // short enough for one or two lines by Nova's face
})

// ---- The sea as it is drawn -------------------------------------------------------------
// The real sea of the game, run without a screen. Only the page around it is stood in for.
async function seaStage() {
  const heard = {}
  const page = { addEventListener() {}, removeEventListener() {}, style: {}, getRootNode: () => page, clientWidth: 1200, clientHeight: 800, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800 }), setPointerCapture() {}, releasePointerCapture() {} }
  page.ownerDocument = page
  const stand = { matchMedia: () => ({ matches: true }), location: { search: '' }, addEventListener: (kind, fn) => { heard[kind] = fn }, removeEventListener() {}, document: { activeElement: null, querySelector: () => null, addEventListener() {}, removeEventListener() {} } }
  const before = Object.keys(stand).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)])
  for (const [k, v] of Object.entries(stand)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true })
  const [{ createSea, LEVELS }, { worldLook }, { planetPalette }, worlds] = await Promise.all([import('../src/game/sea.js'), import('../src/game/look.js'), import('../src/game/system.js'), import('../src/shared/worlds.js')])
  return {
    LEVELS, heard, ...worlds,
    // open(planet, onGem) gives the sea, with a few handles for a test.
    open(planet, onGem) {
      const sea = createSea(page, planet, worlds.ocean(planet), worldLook(planet, planetPalette(planet)), { onGem })
      sea.sync({ gems: [] })
      sea.camera.aspect = 1200 / 800
      sea.camera.updateProjectionMatrix()
      let time = 0
      sea.run = (seconds) => { for (let i = 0; i < seconds * 60; i++) { time += 1 / 60; sea.update(1 / 60, time) } }
      sea.at = () => sea.controls.target.clone() // where the submarine is
      sea.gems = () => sea.scene.children.filter((c) => c.isGroup && c.children[0]?.geometry?.type === 'OctahedronGeometry')
      sea.hill = () => sea.scene.children.find((c) => c.geometry?.type === 'CylinderGeometry' && c.geometry.parameters.radiusBottom === 13)
      sea.tap = (v) => { sea.camera.updateMatrixWorld(); const s = v.clone().project(sea.camera); return sea.goTo((s.x + 1) / 2 * 1200, (1 - s.y) / 2 * 800, 1200, 800) }
      return sea
    },
    close() { for (const [k, d] of before) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k] },
  }
}
const flatGap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

test('every sunken gem lies where the submarine can reach it', async () => {
  const stage = await seaStage()
  try {
    const star = { id: 's:1', name: 'S', absmag: 4.8 }
    const planets = stage.exoPlanets(Array.from({ length: 40 }, (_, i) => [`W${i} b`, 0.8 + (i % 7) * 0.15, 0.6 + (i % 5) * 0.5, 365, 1, 285, 2020]), star)
    let hills = 0, moved = 0
    for (const p of planets) {
      if (stage.ocean(p)?.kind !== 'water') continue
      const got = new Set(), sea = stage.open(p, (i) => got.add(i)), hill = sea.hill(), gems = sea.gems()
      assert.equal(gems.length, stage.SUNK.length, p.id)
      assert.ok(hill, p.id) // sea plants stand on a hill, and the submarine steers around it
      hills++
      const tall = hill.geometry.parameters.height, top = hill.position.y + tall / 2
      for (const [k, g] of gems.entries()) {
        // The submarine is kept 2.4 away from the side of the hill, and takes a gem from 2.6 away.
        const wide = 3 + 10 * Math.min(1, Math.max(0, (top - g.position.y) / tall)), gap = flatGap(g.position, hill.position)
        assert.ok(gap >= wide + 2.4, `${p.id} gem ${k} is ${gap.toFixed(1)} from the middle of a hill ${wide.toFixed(1)} wide there`)
        assert.ok(Math.hypot(g.position.x, g.position.z) <= 56, p.id) // and inside the sea
        if (gap > wide + 3.4 + 1e-6) continue
        // This one stood in or against the hill and was moved out. The submarine really gets it.
        moved++
        const level = stage.LEVELS.findIndex((l) => Math.abs(-l * 40 - g.position.y) < 1e-6)
        while (sea.level() < level) sea.deeper()
        sea.run(8)
        sea.steer(g.position)
        sea.run(20)
        for (let a = 0; a < 6 && !got.has(stage.SUNK[k]); a++) { sea.steer({ x: g.position.x + Math.cos(a) * 20, z: g.position.z + Math.sin(a) * 20 }); sea.run(8); sea.steer(g.position); sea.run(12) }
        assert.ok(got.has(stage.SUNK[k]), `${p.id} gem ${k} at ${g.position.toArray().map((v) => v.toFixed(1))} cannot be collected`)
        while (sea.higher()) { /* back to the top for the next gem */ }
        sea.run(8)
      }
      sea.dispose()
    }
    assert.ok(hills >= 20 && moved >= 3, `${hills} hills, ${moved} gems moved`)
  } finally { stage.close() }
})

test('a tap on the water steers the submarine to the tapped spot, not to the edge of the sea', async () => {
  const stage = await seaStage()
  try {
    const earth = stage.solarPlanets().find((p) => p.id === 'sol:Earth')
    const start = (level, lookFrom) => {
      const sea = stage.open(earth)
      for (let i = 0; i < level; i++) sea.deeper()
      sea.run(8)
      if (lookFrom) { sea.camera.position.copy(sea.at()).add(lookFrom); sea.run(0.5) }
      sea.camera.updateMatrixWorld()
      return sea
    }
    const px = (sea, seen, v) => { const s = v.clone().project(seen); return [(s.x + 1) / 2 * 1200, (1 - s.y) / 2 * 800] }
    for (const level of [0, 2]) {
      // The view the dive starts with: from the side, level with the submarine.
      for (const [dx, dy] of [[150, 0], [-150, 0], [150, 80], [300, -60], [0, 150], [0, -150], [0, 0]]) {
        const sea = start(level), from = sea.at(), seen = sea.camera.clone(), [cx, cy] = px(sea, seen, from)
        assert.ok(Math.abs(cx - 600) < 2 && Math.abs(cy - 400) < 2) // the submarine is in the middle of the picture
        assert.equal(sea.goTo(cx + dx, cy + dy, 1200, 800), true)
        sea.run(20)
        const to = sea.at(), [ex] = px(sea, seen, to)
        // It used to travel 37 to 56 units, to the edge of the sea. Now it stops under the finger.
        assert.ok(flatGap(from, to) < 12, `level ${level}, tap ${dx},${dy}: travelled ${flatGap(from, to).toFixed(1)}`)
        assert.ok(Math.abs(ex - (cx + dx)) < 25, `level ${level}, tap ${dx},${dy}: stopped ${Math.round(ex - cx)} px to the side`)
        assert.ok(Math.abs(to.y - from.y) < 1e-6) // and it keeps its depth
        if (!dx) assert.ok(flatGap(from, to) < 1.5, `level ${level}, tap ${dx},${dy}`) // straight above, below or on the submarine: it stays
        sea.dispose()
      }
      // Looking down on the submarine, a tap on a spot of water at its depth sends it to that very spot.
      for (const [x, z] of [[6, -8], [-9, -3], [4, 7]]) {
        const sea = start(level === 0 ? 1 : level, { x: 6, y: 8, z: 10 }), from = sea.at(), spot = from.clone().add({ x, y: 0, z })
        assert.equal(sea.tap(spot), true)
        sea.run(20)
        assert.ok(flatGap(sea.at(), spot) < 0.6, `level ${level}, spot ${x},${z}: ended ${flatGap(sea.at(), spot).toFixed(1)} away`)
        sea.dispose()
      }
    }
    // A tap on the beam of a gem steers to that gem, whatever the depth of the tapped bit of beam.
    {
      const sea = start(0), gem = sea.gems()[0].position, from = sea.at(), to = gem.clone().setY(from.y), away = from.clone().sub(to).setY(0).normalize()
      sea.camera.position.copy(from).addScaledVector(away, 14).add({ x: 0, y: -0.7, z: 0 })
      sea.run(0.5)
      assert.equal(sea.tap(gem.clone().setY(from.y - 3)), true)
      sea.run(30)
      assert.ok(flatGap(sea.at(), gem) < 0.6, `ended ${flatGap(sea.at(), gem).toFixed(1)} from the gem`)
      sea.dispose()
    }
  } finally { stage.close() }
})

test('under the sea, F and R change depth, and leave the shortcuts of the browser alone', async () => {
  const stage = await seaStage()
  try {
    const sea = stage.open(stage.solarPlanets().find((p) => p.id === 'sol:Earth'))
    const press = (code, extra = {}) => { const e = { type: 'keydown', code, repeat: false, prevented: false, preventDefault() { e.prevented = true }, ...extra }; stage.heard.keydown(e); return e.prevented }
    assert.equal(press('KeyF'), true)
    assert.equal(sea.level(), 1)
    // Ctrl+R and Cmd+R reload the page, Ctrl+F and Cmd+F search it. They used to move the submarine instead.
    for (const extra of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) for (const code of ['KeyF', 'KeyR', 'PageDown', 'PageUp']) {
      assert.equal(press(code, extra), false, `${code} ${Object.keys(extra)}`)
      assert.equal(sea.level(), 1, `${code} ${Object.keys(extra)}`)
    }
    assert.equal(press('KeyR'), true)
    assert.equal(sea.level(), 0)
    assert.equal(press('PageDown'), true)
    assert.equal(sea.level(), 1)
    sea.dispose()
  } finally { stage.close() }
})

test('a panel drawn anew keeps the keyboard focus on a button that can be pressed', async () => {
  const { refocus } = await import('../src/game/panel.js')
  const b = (textContent, disabled = false) => ({ textContent, disabled })
  const top = [b('Go deeper'), b('Go up', true), b('Scan')], bottom = [b('Go deeper', true), b('Go up'), b('Scan')]
  assert.equal(refocus(top, 'Go deeper'), top[0])
  assert.equal(refocus(top, 'Scan'), top[2])
  // The press that reached the bottom switched "Go deeper" off. The focus used to fall to the page.
  assert.equal(refocus(bottom, 'Go deeper'), bottom[1])
  assert.equal(refocus(top, 'Go up'), top[0])
  // A guess was chosen, and the guess buttons are gone.
  assert.equal(refocus(top, 'Harder'), top[0])
  assert.equal(refocus(bottom, 'Harder'), bottom[1])
  assert.equal(refocus(top, null), null) // the player was not in the panel: nothing takes the focus
  assert.equal(refocus([b('Go deeper', true)], 'Go deeper'), null)
})

test('a look for Nova that no creature here wears can still be taken away', async () => {
  const { strayLook } = await import('../src/game/panel.js')
  const g = randomGenome(), other = cycleBase(g, 0)
  // The look was chosen on the stand, and that creature was never set free.
  assert.equal(strayLook({ genome: g }, []), true)
  assert.equal(strayLook({ genome: g }, [{ id: 'c1', genome: other }]), true)
  // A creature living here has its own button for it.
  assert.equal(strayLook({ genome: g }, [{ id: 'c1', genome: other }, { id: 'c2', genome: g }]), false)
  assert.equal(strayLook(null, [{ id: 'c1', genome: g }]), false)
  // The page offers the button for it, and the universe takes the look away for every screen.
  const page = await readFile(new URL('../src/game/main.js', import.meta.url), 'utf8')
  assert.match(page, /strayLook\(state\.look, w\.creatures\) \? button\('Take this look away', '[a-z]*', \(\) => link\.send\(\{ t: 'look', genome: null \}\)\)/)
  const u = new Universe()
  u.handle({ t: 'look', genome: g })
  assert.deepEqual(u.handle({ t: 'look', genome: null }), [{ t: 'look', look: null }])
})

test('Nova never talks over an open question without showing it again', async () => {
  // Any line written straight into Nova's speech bubble hides a question shown there, so its buttons
  // would stand alone. Each such place must show the question again, next to its answers.
  const page = await readFile(new URL('../src/game/main.js', import.meta.url), 'utf8'), lines = page.split('\n')
  const writes = lines.map((l, i) => [l, i]).filter(([l]) => /\$\('say'\)\.textContent = /.test(l))
  assert.ok(writes.length >= 2)
  for (const [line, i] of writes) {
    if (/^function showNova/.test(lines.slice(0, i).findLast((l) => /^function /.test(l)) ?? '')) continue // always followed by showQuiz
    assert.match(lines[i + 1], /showQuiz\(quiz\)/, `line ${i + 1}: ${line.trim()}`)
  }
  for (const [i, l] of lines.entries()) if (/showNova\(/.test(l) && !/^function/.test(l)) assert.match(lines.slice(i + 1, i + 3).join('\n'), /showQuiz\(/, `line ${i + 1}`)
})

test('the pages describe themselves in plain page words only', async () => {
  for (const name of ['index.html', 'companion.html']) {
    const page = await readFile(new URL(`../${name}`, import.meta.url), 'utf8'), names = [...page.matchAll(/<meta name="([^"]*)"/g)].map((m) => m[1])
    assert.deepEqual(names, ['description', 'viewport', 'theme-color'], name) // no tag made for one maker's tools
    assert.match(page, /<meta name="description" content="[^"]{40,}">/, name)
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createTagReader, createEstimator, parseLine, rangeLine, check, startLine, parseStart, bearingError, judge, BASELINE_MM, WINDOW_MS, FRESH_MS, LIVE_MS, SURE_MM } from '../server/tag.mjs'
import { createBody } from '../server/body.mjs'

// Nothing here is a real radio. The distances are worked out from where a pretend tag is, with
// noise from a seeded generator, so every run is the same.
function noise(seed) {
  let a = seed >>> 0
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296 }
  return () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()) // bell-shaped, spread 1
}
const DEG = Math.PI / 180
const at = (bearing, metres) => () => ({ x: metres * 1000 * Math.sin(bearing * DEG), y: metres * 1000 * Math.cos(bearing * DEG) })
const bearingOf = ({ x, y }) => Math.atan2(x, y) / DEG

// A pretend pair of radios and their ports, on a pretend clock. The left radio is at x -35 mm, the right at +35.
function setup(t, { paths = ['left', 'right'], ...options } = {}) {
  try { t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }) } catch { /* a second set of radios in the same test */ }
  const names = (Array.isArray(paths) ? paths : paths.split(',')).map((p) => p.trim())
  const it = { ms: 0, ports: [], made: 0, seen: [], live: [], logs: [], fail: () => null, ticks: 0, seq: { L: 0, R: 0 }, start: { L: 5000, R: 123456 }, dead: {} }
  class Port extends EventEmitter {
    constructor({ path, baudRate }) {
      super()
      it.made++
      if (it.fail(path) === 'throw') throw new Error('no such port')
      Object.assign(this, { path, baudRate, isOpen: false })
      it.ports = it.ports.filter((p) => p.path !== path).concat(this)
    }
    open(cb) { const bad = it.fail(this.path); if (bad) return cb(new Error(bad)); this.isOpen = true; cb(null) }
    close() { if (!this.isOpen) return; this.isOpen = false; this.emit('close') }
    flush(cb) { cb?.() }
  }
  it.port = (path) => it.ports.find((p) => p.path === path)
  it.hear = (path, text) => { const p = it.port(path); if (p?.isOpen) p.emit('data', Buffer.from(text, 'latin1')) }
  it.make = async () => {
    it.reader = await createTagReader({
      paths, Serial: Port, now: () => it.ms, every: 0, log: (m) => it.logs.push(m), ...options,
      onSeen: (bearing, metres, age) => { it.seen.push({ ms: it.ms, bearing, metres, age }); options.onSeen?.(bearing, metres, age) },
      onLive: (yes) => it.live.push(yes),
    })
    t.after(() => it.reader?.close())
    return it.reader
  }
  // One line from one radio, as its sketch prints it, for a tag at this place.
  it.line = (id, place, spread = 0, bell = () => 0) => {
    const mm = Math.round(Math.hypot(place.x - (id === 'L' ? -35 : 35), place.y) + spread * bell())
    return rangeLine(id, it.seq[id]++ & 0xffff, (it.ms + it.start[id]) % 2 ** 32, Math.max(0, mm))
  }
  // Runs the clock. where(ms) is the tag's place in mm: x to Nova's right, y ahead. Each radio measures
  // "hz" times a second, the right one 3 ms after the left, and the reader looks every 100 ms.
  it.run = (ms, where, { sigma = 0, seed = 1, hz = 8, each } = {}) => {
    const bell = noise(seed), gap = Math.round(1000 / hz), end = it.ms + ms
    while (it.ms < end) {
      it.ms++
      t.mock.timers.tick(1)
      if (where && it.ms % gap === 0 && !it.dead.L) it.hear(names[0], `${it.line('L', where(it.ms), sigma, bell)}\n`)
      if (where && it.ms % gap === 3 && !it.dead.R) it.hear(names.at(-1), `${it.line('R', where(it.ms - 3), sigma, bell)}\n`)
      each?.(it.ms)
      if (it.ms % 100 === 0) { it.ticks++; it.reader.tick() }
    }
  }
  return it
}

test('a line from a radio is taken only if it is whole and its check fits', async () => {
  const good = rangeLine('L', 513, 120344, 1532)
  assert.equal(good, `U L 513 120344 1532 ${check('U L 513 120344 1532')}`)
  assert.deepEqual(parseLine(good), { id: 'L', seq: 513, ms: 120344, mm: 1532 })
  assert.deepEqual(parseLine(rangeLine('R', 0, 0, 0)), { id: 'R', seq: 0, ms: 0, mm: 0 })
  const bad = [
    '', 'U', 'hello', good.slice(0, -1), good.replace('1532', '1533'), good.replace('L', 'R'), good.toLowerCase(), ` ${good}`, `${good} `,
    rangeLine('X', 1, 2, 3), rangeLine('L', -1, 2, 3), rangeLine('L', 1.5, 2, 3), rangeLine('L', 70000, 2, 3), rangeLine('L', 1, 2, 123456), rangeLine('L', 1, 99999999999, 3),
    'from: 1786\t Range: 1.53 m\t RX power: -80.2 dBm', // what the radio maker's own example prints
  ]
  for (const line of bad) assert.equal(parseLine(line), null, JSON.stringify(line))
  // The guide shows a line that is really taken.
  const guide = await readFile(new URL('../docs/robot.md', import.meta.url), 'utf8')
  assert.ok(guide.includes('\nU L 513 120344 1532 2B\n'))
  // Every part of the guide has a name, and the safety rules are found under theirs.
  const heads = guide.split('\n').filter((l) => /^#{1,6}(\s|$)/.test(l))
  assert.ok(heads.every((l) => /^#{1,6} \S/.test(l)), JSON.stringify(heads.filter((l) => !/^#{1,6} \S/.test(l))))
  assert.ok(heads.includes('## Safety'))
  assert.ok(guide.indexOf('\n## Safety\n') < guide.indexOf('must never go round a child'))
  assert.deepEqual(parseLine('U L 513 120344 1532 2B'), { id: 'L', seq: 513, ms: 120344, mm: 1532 })
  // The sketch has to print exactly this shape.
  const sketch = await readFile(new URL('../firmware/tag/src/main.cpp', import.meta.url), 'utf8')
  assert.match(sketch, /"U %c %u %lu %u"/)
  assert.match(sketch, /"%s %02X\\n"/)
  assert.match(sketch, /Serial\.begin\(115200\)/)
})

test('with quiet radios the tag is found on the right side, with its distance and the true age of the readings', async (t) => {
  for (const [bearing, low, high] of [[30, 20, 31], [-30, -31, -20], [0, -1, 1], [70, 50, 71]]) {
    const it = setup(t)
    await it.make()
    assert.equal(it.ports.every((p) => p.baudRate === 115200), true)
    it.run(5000, at(bearing, 2))
    assert.ok(it.seen.length > 20, `${bearing}: ${it.seen.length}`)
    for (const s of it.seen) {
      // Pulled a little toward straight ahead, never past the truth.
      assert.ok(s.bearing >= low && s.bearing <= high, `${bearing}: said ${s.bearing}`)
      assert.ok(Math.abs(s.metres - 2) < 0.02)
      // Readings from the last half second, so their middle is about a quarter second old. Never called fresh.
      assert.ok(s.age >= 100 && s.age < 500, `age ${s.age}`)
    }
    assert.deepEqual(it.live, [true])
    assert.equal(it.reader.delivering(), true)
    it.reader.close()
    t.mock.timers.reset()
  }
})

test('the reader waits until it has watched the radios for a while, and both must be heard', async (t) => {
  const it = setup(t)
  await it.make()
  it.run(1500, at(20, 2))
  assert.equal(it.seen.length, 0) // too soon to know how noisy they are
  assert.equal(it.reader.delivering(), false)
  it.run(2500, at(20, 2))
  assert.ok(it.seen.length > 0)
  const one = setup(t)
  await one.make()
  one.dead.R = true
  one.run(6000, at(20, 2))
  assert.equal(one.seen.length, 0) // one radio alone gives a distance and no direction
  assert.deepEqual(one.live, [])
  assert.ok(one.reader.status().left)
  assert.equal(one.reader.status().right, null)
})

test('a child walking round Nova is followed from side to side with noisy radios', async (t) => {
  const it = setup(t)
  await it.make()
  // From 60 degrees left to 60 degrees right and back, 2 m away, at about walking pace, with 10 mm of noise on each reading.
  const where = (ms) => at(60 * Math.sin((ms / 20000) * 2 * Math.PI - Math.PI / 2), 2)()
  it.run(40000, where, { sigma: 10, seed: 7 })
  assert.ok(it.seen.length > 300, `${it.seen.length} readings`)
  let sum = 0, wrong = 0, clear = 0
  for (const s of it.seen) {
    const truth = bearingOf(where(s.ms - s.age)) // where the tag was when it was measured
    sum += (s.bearing - truth) ** 2
    if (Math.abs(truth) > 25) { clear++; if (Math.sign(s.bearing) !== Math.sign(truth)) wrong++ }
    assert.ok(s.age >= 100 && s.age < 500)
    assert.ok(Math.abs(s.metres - 2) < 0.05)
  }
  const rms = Math.sqrt(sum / it.seen.length)
  t.diagnostic(`walk with 10 mm noise: ${it.seen.length} of ${it.ticks} looks gave a direction, off by ${rms.toFixed(1)} degrees (rms), wrong side ${wrong} of ${clear}`)
  assert.ok(rms < 15, `off by ${rms}`)
  assert.equal(wrong, 0)
})

test('what the filter really reaches at 1 m and 3 m, and that it declines to steer when the radios are too noisy', async (t) => {
  // The sums first. One reading wrong by s mm makes a pair's difference wrong by 1.41 s, and four pairs
  // averaged halve that. It has to stay under 18 mm, which is 15 degrees: only radios good to about 25 mm can.
  assert.equal(BASELINE_MM, 70)
  assert.ok(Math.abs(bearingError(10).degrees - 5.8) < 0.1 && bearingError(10).sure)
  assert.ok(Math.abs(bearingError(20).degrees - 11.7) < 0.1 && bearingError(20).sure)
  assert.ok(Math.abs(bearingError(30).degrees - 17.6) < 0.1 && !bearingError(30).sure)
  assert.ok(!bearingError(50).sure)
  assert.equal(bearingError(100).degrees, 90) // the error is larger than the whole distance between the radios
  assert.ok(Math.abs(Math.asin(SURE_MM / BASELINE_MM) / DEG - 15) < 0.1)

  const rows = []
  for (const metres of [1, 3]) for (const sigma of [10, 20, 30, 50, 100]) {
    let looks = 0, told = 0, wrong = 0, sum = 0
    for (const bearing of [30, -30]) {
      const it = setup(t)
      await it.make()
      it.run(4000, at(bearing, metres), { sigma, seed: sigma * 31 + metres }) // let it settle first
      it.seen.length = 0; it.ticks = 0
      it.run(60000, at(bearing, metres), { sigma, seed: sigma * 37 + metres + (bearing > 0) })
      looks += it.ticks; told += it.seen.length
      for (const s of it.seen) { sum += (s.bearing - bearing) ** 2; if (Math.sign(s.bearing) === -Math.sign(bearing)) wrong++ }
      it.reader.close()
      t.mock.timers.reset()
    }
    const row = { metres, sigma, told: told / looks, wrong: wrong / looks, rms: told ? Math.sqrt(sum / told) : null }
    rows.push(row)
    t.diagnostic(`${metres} m, ${sigma} mm noise, tag 30 degrees to one side: a direction in ${(100 * row.told).toFixed(1)}% of looks, wrong side in ${(100 * row.wrong).toFixed(2)}%, off by ${row.rms === null ? '-' : row.rms.toFixed(1)} degrees (rms)`)
  }
  for (const r of rows) {
    // The distance to the tag makes no difference to the sums: only the radios' noise does.
    if (r.sigma === 10) { assert.ok(r.told > 0.95, `${r.told}`); assert.ok(r.rms < 13, `${r.rms}`); assert.equal(r.wrong, 0) }
    if (r.sigma === 20) assert.ok(r.wrong < 0.01, `${r.wrong}`) // it comes and goes, but does not point the wrong way
    if (r.sigma === 30) assert.ok(r.told < 0.1 && r.wrong < 0.005, `${r.told} ${r.wrong}`)
    // 100 mm is what the radio library's author gives for one reading. With that, and with half of it, it says nothing.
    if (r.sigma >= 50) assert.ok(r.told < 0.005, `${r.sigma} mm: told in ${r.told} of looks`)
  }
})

test('radios too noisy to tell left from right never turn the wheels', async (t) => {
  const sent = []
  let port
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write(s) { if (s.startsWith('W')) sent.push(s.trim()) }
    close() { this.isOpen = false }
  }
  const events = []
  let body
  const it = setup(t, { onSeen: (...a) => body.seen(...a) })
  body = await createBody({ path: 'x', Serial, tag: true, log() {}, onTouch() {}, onStatus() {}, onEvent: (w) => events.push(w) })
  await it.make()
  port.emit('data', Buffer.from('R\n'))
  body.settings({ voice: true, motion: true, roam: true })
  assert.equal(body.follow(true), true)
  it.run(20000, at(40, 3), { sigma: 100, seed: 3 })
  assert.equal(it.seen.length, 0)
  assert.ok(sent.every((l) => l === 'W 0 0'), sent.join())
  assert.deepEqual(events, ['tag']) // Nova says it cannot find the tag, and waits
  // The same tag with quiet radios: now it turns toward it and comes closer.
  it.run(9000, null) // the noisy time has to be over first
  sent.length = 0
  it.run(5000, at(40, 3), { sigma: 5, seed: 4 })
  const moves = sent.filter((l) => l !== 'W 0 0').map((l) => l.split(' ').slice(1).map(Number))
  assert.ok(moves.length > 10)
  assert.ok(moves.every(([l, r]) => l > r && r > 0), sent.join()) // to the right, and forward
  assert.equal(body.reason(), null)
  // Both radios go quiet: the wheels stop by the half-second rule, with no help from the reader.
  const last = it.ms
  it.run(1000, null)
  assert.equal(sent.at(-1), 'W 0 0')
  assert.equal(body.reason(), 'tag')
  assert.ok(it.seen.at(-1).ms - last <= FRESH_MS)
  assert.equal(body.following(), true)
  body.close()
})

test('when one radio dies, the reader says nothing more, and says so again when it is back', async (t) => {
  const it = setup(t)
  await it.make()
  it.run(4000, at(-25, 1.5))
  assert.equal(it.reader.delivering(), true)
  const died = it.ms
  it.dead.L = true
  it.run(4000, at(-25, 1.5))
  assert.ok(it.seen.at(-1).ms - died <= FRESH_MS + 100, `last said ${it.seen.at(-1).ms - died} ms after`)
  assert.deepEqual(it.live, [true, false])
  const quiet = it.seen.length
  assert.equal(it.reader.status().left, null)
  assert.equal(it.reader.status().estimate, null)
  it.dead.L = false
  it.run(4000, at(-25, 1.5))
  assert.ok(it.seen.length > quiet)
  assert.ok(it.seen.at(-1).bearing < -15)
  assert.deepEqual(it.live, [true, false, true])
})

test('garbage on the line is counted and thrown away, and good lines still get through', async (t) => {
  const it = setup(t)
  await it.make()
  const bell = noise(11)
  const junk = [
    '\u0000\u00ff\u00fe\n', 'U L\n', 'U L 1 2 3\n', 'U L 1 2 3 ZZ\n', 'X stair\n', 'R\n', '\r\n', '\n\n\n', 'U L NaN NaN NaN 00\n', 'U L -1 -1 -1 00\n',
    `${'9'.repeat(5000)}\n`, 'U R 1 2 1500 FF\n', `${rangeLine('L', 1, 2, 1500).replace('1500', '2500')}\n`, 'ets Jun  8 2016 00:22:57\n', 'rst:0x1 (POWERON_RESET),boot:0x13\n',
  ]
  // Rubbish alone, with a long run that never ends its line.
  for (const j of junk) it.hear('left', j)
  it.hear('right', 'x'.repeat(100000))
  it.hear('right', '\n')
  it.run(3000, null)
  assert.equal(it.seen.length, 0)
  assert.ok(it.reader.status().bad >= 12)
  assert.equal(it.reader.status().lines, 0)
  // Rubbish between good lines, and good lines cut into pieces.
  it.run(6000, at(35, 2), { each: (ms) => {
    if (ms % 50 === 0) it.hear(ms % 100 ? 'left' : 'right', junk[Math.floor(Math.abs(bell()) * 5) % junk.length])
    if (ms % 250 === 100) { const line = `${rangeLine('L', 9, 1, 300)}\n`; it.hear('left', line.slice(0, 7)); it.hear('left', 'oops\n') } // a line cut off
  } })
  assert.ok(it.seen.length > 20)
  assert.ok(it.seen.every((s) => s.bearing > 20 && s.bearing < 36 && Math.abs(s.metres - 2) < 0.02))
  assert.deepEqual(it.logs, [])
})

test('a reading that is old is never passed on as new', async (t) => {
  // The first lines after a port opens were kept somewhere and are old. With nothing after them, nothing is said.
  let it = setup(t)
  await it.make()
  it.ms = 10000
  let burst = ''
  for (let ago = 2500; ago >= 0; ago -= 125) for (const id of ['L', 'R']) burst += `${rangeLine(id, it.seq[id]++, it.ms - ago + it.start[id], 2000)}\n`
  it.hear('left', burst)
  it.run(3000, null)
  assert.equal(it.seen.length, 0)
  it.reader.close()
  t.mock.timers.reset()

  // The line stalls for a second and then gives everything at once. Each line carries the radio's own time,
  // so the reader knows how old each one is.
  it = setup(t)
  await it.make()
  it.run(4000, at(10, 2), { hz: 20 })
  const held = []
  const before = it.seen.length, stall = it.ms
  for (let i = 0; i < 600; i++) {
    it.ms++
    if (it.ms % 50 === 0) held.push(it.line('L', at(10, 2)()))
    if (it.ms % 50 === 3) held.push(it.line('R', at(10, 2)()))
    if (it.ms % 100 === 0) it.reader.tick()
  }
  assert.ok(it.seen.length - before <= 3) // only what was measured before the stall, for a moment
  assert.ok(it.seen.at(-1).ms - stall <= 250)
  it.ms += 300 // and it arrives late on top
  const late = it.seen.length, give = (lines) => { for (const line of lines) it.hear(line.includes('U L') ? 'left' : 'right', `${line}\n`) }
  assert.equal(held.length, 24)
  give(held.slice(0, 12)) // the oldest six pairs: measured 0.6 to 0.9 s ago
  it.reader.tick()
  assert.equal(it.seen.length, late)
  give(held.slice(12)) // the rest: the newest was measured 0.3 s ago
  it.reader.tick()
  assert.equal(it.seen.length, late) // the newest pair is older than a quarter second, so still nothing
  assert.equal(it.reader.status().lines, 184) // every one of them was read
  it.run(1000, at(10, 2))
  assert.ok(it.seen.length > late) // prompt lines again
  assert.ok(it.seen.slice(late).every((s) => s.age >= 100 && s.age < 500))
  it.reader.close()
  t.mock.timers.reset()

  // A radio that repeats its last line for ever has nothing new to say.
  it = setup(t)
  await it.make()
  it.run(4000, at(10, 2))
  const same = [it.line('L', at(10, 2)()), it.line('R', at(10, 2)())], from = it.ms
  for (let i = 0; i < 10; i++) { it.hear('left', `${same[0]}\n`); it.hear('right', `${same[1]}\n`) }
  it.reader.tick()
  assert.ok(it.reader.status().estimate.pairs <= 5) // ten copies of one reading are one reading
  it.run(3000, null, { each: (ms) => { if (ms % 50 === 0) { it.hear('left', `${same[0]}\n`); it.hear('right', `${same[1]}\n`) } } })
  assert.ok(it.seen.at(-1).ms - from <= WINDOW_MS)
  assert.equal(it.reader.delivering(), false)

  // A radio that restarts counts its time from nothing again. Nothing is believed until its lines have settled.
  const again = it.seen.length
  it.start.L = -it.ms
  it.run(200, at(10, 2))
  assert.equal(it.seen.length, again)
  it.run(4000, at(10, 2))
  assert.ok(it.seen.length > again)
  assert.ok(it.seen.slice(again).every((s) => s.age >= 100 && s.age < 500))
})

test('the estimate itself never uses a reading older than half a second, or a distance that cannot be', () => {
  const e = createEstimator()
  for (let ms = 0; ms <= 3000; ms += 100) { e.add('L', 2010, ms); e.add('R', 1990, ms + 2) }
  assert.ok(e.estimate(3050).sure)
  assert.ok(e.estimate(3050).bearing > 3)
  assert.ok(e.estimate(3250))
  assert.equal(e.estimate(3251), null) // nothing new for a quarter second, though three pairs are younger than half a second
  assert.equal(e.estimate(9000), null)
  assert.equal(e.estimate(2000), null) // a clock that went backwards
  for (const mm of [0, 50, 20000, NaN, -5, Infinity]) assert.equal(e.add('L', mm, 9000), false)
  assert.equal(e.add('Q', 1000, 9000), false)
  assert.equal(e.add('L', 1000, NaN), false)
  // Left and right readings that are not from the same moment are no pair.
  const apart = createEstimator()
  for (let ms = 0; ms <= 3000; ms += 100) { apart.add('L', 2010, ms); apart.add('R', 1990, ms + 50) }
  assert.equal(apart.estimate(3060), null)
  // A difference far larger than the 70 mm between the radios: one of them is being fooled, so it is not sure.
  const fooled = createEstimator()
  for (let ms = 0; ms <= 3000; ms += 100) { fooled.add('L', 2300, ms); fooled.add('R', 2000, ms + 2) }
  assert.equal(fooled.estimate(3050).sure, false)
  // One wild reading among good ones does not move the answer.
  const wild = createEstimator()
  for (let ms = 0; ms <= 3000; ms += 100) { wild.add('L', ms === 2900 ? 2900 : 2010, ms); wild.add('R', 1990, ms + 2) }
  const w = wild.estimate(3050)
  assert.ok(w.sure && Math.abs(w.diff - 20) < 1 && w.pairs === 4, JSON.stringify(w))
  // The radios' own offset can be taken off.
  const trimmed = createEstimator({ trim: 20 })
  for (let ms = 0; ms <= 3000; ms += 100) { trimmed.add('L', 2010, ms); trimmed.add('R', 1990, ms + 2) }
  assert.equal(trimmed.estimate(3050).bearing, 0)
})

test('radios that turn noisy after a quiet time are caught within a second, not after many', (t) => {
  // The tag is straight ahead, 2 m away. Nine quiet seconds, 8 mm of noise on each reading, then the radios
  // turn noisy, as when the child's body comes between. Counted: looks in the next 5 seconds that are still "sure".
  const after = (loud, runs = 60) => {
    const c = { looks: 0, sure: 0, late: 0, wide: 0 }
    for (let run = 0; run < runs; run++) {
      const e = createEstimator(), bell = noise(run * 977 + loud)
      for (let ms = 1; ms <= 14000; ms++) {
        const spread = ms <= 9000 ? 8 : loud
        if (ms % 125 === 0) e.add('L', Math.round(2000 + spread * bell()), ms)
        if (ms % 125 === 3) e.add('R', Math.round(2000 + spread * bell()), ms)
        if (ms > 9000 && ms % 100 === 0) {
          const x = e.estimate(ms)
          c.looks++
          if (x?.sure) { c.sure++; if (ms > 10000) c.late++; if (Math.abs(x.bearing) > 30) c.wide++ }
        }
      }
    }
    return { sure: c.sure / runs, late: c.late / runs, wide: c.wide / runs, share: c.sure / c.looks }
  }
  const quiet = after(8), fifty = after(50), hundred = after(100)
  for (const [mm, r] of [[8, quiet], [50, fifty], [100, hundred]]) t.diagnostic(`quiet, then ${mm} mm noise: sure in ${r.sure.toFixed(1)} of 50 looks, ${r.late.toFixed(2)} of them after the first second, ${r.wide.toFixed(2)} more than 30 degrees off`)
  assert.ok(quiet.share > 0.99, `${quiet.share}`) // radios that stay quiet are still believed
  // The first half second still holds quiet readings, so a few sure looks there are right. After that it has to be over.
  // With the long look alone these were 17 and 8 looks, 13 and 2 of them after the first second, and 2.4 wide ones.
  assert.ok(fifty.sure < 6 && fifty.late < 1.5 && fifty.wide < 0.5, JSON.stringify(fifty))
  assert.ok(hundred.sure < 3 && hundred.late < 0.3 && hundred.wide < 0.5, JSON.stringify(hundred))
})

test('one exchange in which both radios read far too long does not make the tag look further away', async (t) => {
  // The tag is steady at 0.70 m, inside the distance at which Nova stops. Then one pair of 4.1 m on both radios.
  const e = createEstimator()
  for (let ms = 0; ms <= 3000; ms += 100) { e.add('L', 700, ms); e.add('R', 700, ms + 2) }
  assert.equal(e.estimate(3050).metres, 0.7)
  e.add('L', 4100, 3100); e.add('R', 4100, 3102)
  for (let now = 3110; now <= 3350; now += 10) {
    const x = e.estimate(now)
    assert.ok(x.sure && x.bearing === 0 && x.metres === 0.7, `${now}: ${JSON.stringify(x)}`)
  }
  // And through the body: the wheels never roll toward a child who is that close.
  const sent = []
  let port
  class Serial extends EventEmitter {
    constructor() { super(); port = this }
    open(cb) { this.isOpen = true; cb(null) }
    write(s) { if (s.startsWith('W')) sent.push(s.trim()) }
    close() { this.isOpen = false }
  }
  let body
  const it = setup(t, { onSeen: (...a) => body.seen(...a) })
  body = await createBody({ path: 'x', Serial, tag: true, log() {}, onTouch() {}, onStatus() {}, onEvent() {} })
  await it.make()
  port.emit('data', Buffer.from('R\n'))
  body.settings({ voice: true, motion: true, roam: true })
  assert.equal(body.follow(true), true)
  const near = at(0, 0.7)
  it.run(4000, near)
  assert.ok(it.seen.length > 10)
  it.hear('left', `${rangeLine('L', it.seq.L++, it.ms + it.start.L, 4100)}\n`)
  it.hear('right', `${rangeLine('R', it.seq.R++, it.ms + it.start.R, 4100)}\n`)
  it.run(1000, near)
  assert.ok(it.seen.every((s) => Math.abs(s.metres - 0.7) < 0.01), JSON.stringify(it.seen.filter((s) => Math.abs(s.metres - 0.7) >= 0.01)))
  assert.ok(sent.length > 10 && sent.every((l) => l === 'W 0 0'), sent.join())
  body.close()
})

test('a lost port is tried again, less and less often, and its old readings are gone', async (t) => {
  const it = setup(t)
  await it.make()
  it.run(4000, at(30, 2))
  assert.ok(it.seen.length > 0)
  assert.equal(it.made, 2)
  // The lead of the left radio is pulled out.
  const pulled = it.ms
  it.fail = (path) => (path === 'left' ? 'cannot open' : null)
  it.port('left').close()
  it.run(2900, at(30, 2))
  assert.equal(it.made, 2)
  assert.ok(it.seen.at(-1).ms - pulled <= FRESH_MS + 100)
  const quiet = it.seen.length
  it.run(200, at(30, 2))
  assert.equal(it.made, 3) // after 3 seconds
  it.run(5800, at(30, 2))
  assert.equal(it.made, 3)
  it.run(300, at(30, 2))
  assert.equal(it.made, 4) // then after 6 more
  it.fail = (path) => (path === 'left' ? 'throw' : null) // some systems fail at once
  it.run(12100, at(30, 2))
  assert.equal(it.made, 5) // then after 12 more
  assert.equal(it.seen.length, quiet)
  assert.deepEqual(it.live, [true, false])
  assert.equal(it.reader.status().open, 1)
  assert.equal(it.logs.length, 2, it.logs.join(' | ')) // said once for each kind of failure, not at every try
  // Plugged in again.
  it.fail = () => null
  it.run(24100, at(30, 2))
  assert.equal(it.made, 6)
  assert.equal(it.reader.status().open, 2)
  assert.match(it.logs.at(-1), /is back/)
  it.run(4000, at(30, 2))
  assert.ok(it.seen.length > quiet)
  assert.deepEqual(it.live, [true, false, true])
  // The next loss is tried again after 3 seconds, as at first.
  it.port('right').close()
  it.run(3100, at(30, 2))
  assert.equal(it.made, 7)
  // Closing ends the tries, and nothing more is said.
  const done = it.seen.length
  it.port('right').close()
  it.reader.close()
  it.run(60000, at(30, 2))
  assert.equal(it.made, 7)
  assert.equal(it.seen.length, done)
  assert.ok(it.ports.every((p) => !p.isOpen))
})

test('both radios may share one port, and two radios with the same name are not believed', async (t) => {
  const it = setup(t, { paths: 'hub' }) // as NOVA_TAG gives it
  await it.make()
  it.run(4000, at(-30, 1))
  assert.ok(it.seen.length > 0 && it.seen.every((s) => s.bearing < -20))
  assert.equal(it.reader.status().ports, 1)
  const two = setup(t, { paths: ' left , right ' })
  await two.make()
  two.run(4000, at(30, 2))
  assert.ok(two.seen.length > 0)
  const said = two.seen.length
  // Someone loaded the left sketch into both.
  two.run(3000, null, { each: (ms) => { if (ms % 125 === 0) { two.hear('left', `${two.line('L', at(30, 2)())}\n`); two.hear('right', `${two.line('L', at(30, 2)())}\n`) } } })
  assert.equal(two.seen.length - said <= 3, true)
  assert.equal(two.reader.status().twins, true)
  assert.equal(two.reader.delivering(), false)
})

test('with no radios named, or no way to open them, there is no reader', async () => {
  const logs = []
  for (const paths of [undefined, null, '', ' , ', []]) assert.equal(await createTagReader({ paths, Serial: class {} }), null)
  const odd = await createTagReader({ paths: 'x', trim: 'lots', every: 0, log: (m) => logs.push(m), Serial: class extends EventEmitter { open(cb) { cb(new Error('gone')) } close() {} } })
  assert.equal(odd.delivering(), false)
  assert.equal(logs.length, 2) // the trim is not a number, and the port is not there
  odd.tick()
  assert.equal(odd.status().estimate, null)
  odd.close()
})

test('the bench verdict needs the right side most of the time and the wrong side almost never', () => {
  const sure = (bearing) => ({ sure: true, bearing }), unsure = (bearing) => ({ sure: false, bearing })
  const many = (n, e) => Array.from({ length: n }, () => e)
  assert.equal(judge({ left: many(50, sure(-20)), right: many(50, sure(25)) }).can, true)
  assert.equal(judge({ left: [...many(45, sure(-20)), ...many(5, null)], right: [...many(42, sure(25)), ...many(8, unsure(-3))] }).can, true)
  assert.equal(judge({ left: many(50, unsure(-20)), right: many(50, unsure(25)) }).can, false) // never sure
  assert.equal(judge({ left: many(50, null), right: many(50, null) }).can, false) // nothing heard
  assert.equal(judge({ left: [...many(45, sure(-20)), ...many(5, sure(20))], right: many(50, sure(25)) }).can, false) // wrong too often
  assert.equal(judge({ left: many(50, sure(0)), right: many(50, sure(25)) }).can, false) // one side is never told
  assert.equal(judge({ left: many(5, sure(-20)), right: many(5, sure(25)) }).can, false) // too short a test
  assert.equal(judge({ left: [], right: [] }).can, false)
  const swapped = judge({ left: many(50, sure(20)), right: many(50, sure(-25)) })
  assert.equal(swapped.can, false)
  assert.equal(swapped.swapped, true) // the two radios are in each other's place
  assert.equal(LIVE_MS > WINDOW_MS, true)
})

test('lines held back through a silence do not pass for new ones when they come', async (t) => {
  const it = setup(t)
  await it.make()
  const place = at(20, 2)
  it.run(3000, place)
  assert.ok(it.seen.length > 0, 'the tag is seen while the lines come in time')
  // The lines now wait 1200 ms somewhere on the way: first nothing comes, then each comes that much late.
  const held = [], mark = it.ms, end = it.ms + 4000
  while (it.ms < end) {
    it.ms++
    t.mock.timers.tick(1)
    if (it.ms % 125 === 0) held.push({ due: it.ms + 1200, path: 'left', text: `${it.line('L', place())}\n` })
    if (it.ms % 125 === 3) held.push({ due: it.ms + 1200, path: 'right', text: `${it.line('R', place())}\n` })
    while (held.length && held[0].due <= it.ms) { const h = held.shift(); it.hear(h.path, h.text) }
    if (it.ms % 100 === 0) it.reader.tick()
  }
  assert.deepEqual(it.seen.filter((s) => s.ms > mark + 600), [], 'readings more than a second old are not passed on')
})

test('a radio that restarts during a silence is heard again soon after, even with its clock ahead', async (t) => {
  const it = setup(t)
  await it.make()
  const place = at(20, 2)
  it.run(3000, place)
  assert.ok(it.seen.length > 0)
  it.run(10000, null) // the tag is away, and meanwhile the left radio restarts
  it.seq.L = 0
  it.start.L = -3000 // its new clock is already past the last time it was heard: 5000 + 3000 < 13000 - 3000
  it.hear('left', `\u00ffrst:0x1 boot\n\n${startLine('L', it.ms + it.start.L)}\n`) // what the chip prints, then the radio's own start line
  it.run(4000, place)
  assert.ok(it.seen.some((s) => s.ms > 13000), 'the tag is seen again within a few seconds')
  assert.equal(parseStart('S L 12 00'), null, 'a start line with a wrong check is not believed')
})

test('many lost readings are not taken for a restart, so late lines stay old', async (t) => {
  const it = setup(t)
  await it.make()
  const place = at(20, 2)
  it.run(3000, place)
  const mark = it.ms
  // Nothing comes for a while, the counts jump far ahead, and then every line comes 20 seconds late.
  it.run(25000, null)
  it.seq.L += 40000
  it.seq.R += 40000
  it.start.L -= 20000
  it.start.R -= 20000
  it.run(6000, place)
  assert.deepEqual(it.seen.filter((s) => s.ms > mark + 600), [], 'old readings are not passed on')
})

test('after a restart, distances that come late do not pass for new ones', async (t) => {
  const it = setup(t)
  await it.make()
  const place = at(20, 2)
  it.run(3000, place)
  const mark = it.ms
  // The left radio starts again and says so at once. Every distance after that comes 1200 ms late.
  it.seq.L = 0
  it.seq.R = 0
  it.start.L = 500 - it.ms
  it.start.R = 500 - it.ms
  it.hear('left', `${startLine('L', 500)}\n`)
  it.hear('right', `${startLine('R', 500)}\n`)
  const held = [], end = it.ms + 5000
  while (it.ms < end) {
    it.ms++
    t.mock.timers.tick(1)
    if (it.ms % 125 === 0) held.push({ due: it.ms + 1200, path: 'left', text: `${it.line('L', place())}\n` })
    if (it.ms % 125 === 3) held.push({ due: it.ms + 1200, path: 'right', text: `${it.line('R', place())}\n` })
    while (held.length && held[0].due <= it.ms) { const h = held.shift(); it.hear(h.path, h.text) }
    if (it.ms % 100 === 0) it.reader.tick()
  }
  assert.deepEqual(it.seen.filter((s) => s.ms > mark + 600), [], 'readings more than a second old are not passed on')
})

test('a start line alone is not shown as a distance', async (t) => {
  const it = setup(t)
  await it.make()
  it.hear('left', `${startLine('L', 12)}\n`)
  assert.equal(it.reader.status().left, null)
  it.run(1000, at(0, 2))
  assert.ok(it.reader.status().left.mm > 1900)
  it.hear('left', `${startLine('L', 12)}\n`)
  assert.equal(it.reader.status().left, null, 'the distance from before the restart is not shown as a new one')
})

test('a radio clock that turns over after 50 days is the same clock, so late lines stay old', async (t) => {
  const it = setup(t)
  it.start.L = 2 ** 32 - 3000
  it.start.R = 2 ** 32 - 3000
  await it.make()
  const place = at(20, 2)
  it.run(2900, place)
  assert.ok(it.seen.length, 'the tag is followed before the clocks turn over')
  const mark = it.ms
  // From just before the turn on, every line comes 1200 ms late.
  const held = [], end = it.ms + 5000
  while (it.ms < end) {
    it.ms++
    t.mock.timers.tick(1)
    if (it.ms % 125 === 0) held.push({ due: it.ms + 1200, path: 'left', text: `${it.line('L', place())}\n` })
    if (it.ms % 125 === 3) held.push({ due: it.ms + 1200, path: 'right', text: `${it.line('R', place())}\n` })
    while (held.length && held[0].due <= it.ms) { const h = held.shift(); it.hear(h.path, h.text) }
    if (it.ms % 100 === 0) it.reader.tick()
  }
  assert.deepEqual(it.seen.filter((s) => s.ms > mark + 600), [], 'readings more than a second old are not passed on')
  // And with the delay gone, the same clocks are followed again without waiting to settle.
  const before = it.seen.length
  it.run(1500, place)
  assert.ok(it.seen.length > before, 'the tag is followed again')
})

test('a clock that turns over during a long silence is still the same clock', async (t) => {
  const it = setup(t)
  it.start.L = 2 ** 32 - 30000
  it.start.R = 2 ** 32 - 30000
  await it.make()
  const place = at(20, 2)
  it.run(3000, place)
  assert.ok(it.seen.length, 'the tag is followed before the silence')
  it.run(100000) // nothing is heard while the clocks turn over
  const mark = it.ms
  const held = [], end = it.ms + 5000
  while (it.ms < end) {
    it.ms++
    t.mock.timers.tick(1)
    if (it.ms % 125 === 0) held.push({ due: it.ms + 1200, path: 'left', text: `${it.line('L', place())}\n` })
    if (it.ms % 125 === 3) held.push({ due: it.ms + 1200, path: 'right', text: `${it.line('R', place())}\n` })
    while (held.length && held[0].due <= it.ms) { const h = held.shift(); it.hear(h.path, h.text) }
    if (it.ms % 100 === 0) it.reader.tick()
  }
  assert.deepEqual(it.seen.filter((s) => s.ms > mark), [], 'readings more than a second old are not passed on')
})

test('a restart late in a long run, with its start line lost, is not taken for the clock turning over', async (t) => {
  const ranged = []
  const it = setup(t, { onRange: (id, mm, measured) => ranged.push(it.ms) })
  it.start.L = 3 * 2 ** 30
  it.start.R = 3 * 2 ** 30
  await it.make()
  const place = at(20, 2)
  it.run(3000, place)
  const before = it.seen.length
  assert.ok(before)
  const mark = it.ms
  it.start.L = -it.ms
  it.start.R = -it.ms
  it.run(6000, place)
  assert.ok(it.seen.length > before, 'the tag is followed again')
  assert.ok(ranged.some((ms) => ms > mark), 'the new clocks are read')
  assert.ok(ranged.every((ms) => ms <= mark || ms > mark + 300), 'but not before they have settled')
  assert.ok(it.seen.slice(before).every((s) => s.age >= 0 && s.age < 500))
})

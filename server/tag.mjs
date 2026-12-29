// Reads Nova's two follow radios and works out where the wrist tag is, for body.seen().
// The line protocol, the sums and what is not verified are in docs/robot.md.
//
// Each radio measures its own distance to the tag. The tag's direction comes from the difference
// between the two: with the radios 70 mm apart it is never more than 70 mm, which is about as large
// as the error of one radio reading. So this reader averages, measures its own noise, and says
// nothing at all when it cannot tell the direction. The body then waits, by its half-second rule.

export const BASELINE_MM = 70 // between the two radios
export const WINDOW_MS = 500 // readings older than this are never used. The average of what is used is about half as old
export const FRESH_MS = 250 // the newest pair has to be newer than this
export const PAIR_MS = 40 // a left and a right reading count as one moment if this close
export const MIN_PAIRS = 3
export const NOISE_MS = 8000 // the radios' noise is measured over this long
export const SUDDEN_MS = 500 // and over each half second of the last second, so radios that turn noisy are caught at once
export const WARM = 16 // so many steps between pairs before the noise figure is trusted
export const CAUTION = 1.2
export const FLOOR_MM = 10 // the radios are never believed to be quieter than this, pair to pair
// The smoothed difference may be this unsure (one standard deviation) and no more. It is 15 degrees
// of bearing for a tag straight ahead: asin(18 / 70). Above it the reader declines to steer.
export const SURE_MM = 18
export const NEAR_MM = 100, FAR_MM = 12000 // a distance outside these is not a reading
export const TICK_MS = 100 // how often the body is told
export const LIVE_MS = 1500 // no pair for this long: the reader is not delivering
export const LIVE_SURE_MS = 5000 // no sure direction for this long: not delivering either
const SETTLE_MS = 300 // after a port opens or a radio restarts, how old its lines are is not known yet
const DRIFT = 0.002 // the radio's clock and ours may drift apart by this much: 2 ms a second
const BAUD = 115200
const MAX_TRIM = 300

// One line per distance: "U <L|R> <count 0-65535> <radio's own ms> <distance in mm> <check>".
// The check is two capital hex digits: every character before its space, XORed together.
export function check(text) {
  let x = 0
  for (let i = 0; i < text.length; i++) x ^= text.charCodeAt(i) & 0xff
  return x.toString(16).toUpperCase().padStart(2, '0')
}
export const rangeLine = (id, seq, ms, mm) => { const s = `U ${id} ${seq} ${ms} ${mm}`; return `${s} ${check(s)}` }
const LINE = /^(U ([LR]) (\d{1,5}) (\d{1,10}) (\d{1,5})) ([0-9A-F]{2})$/
// "S <L|R> <radio's own ms> <check>": the radio has just started, so its count and its clock begin again.
const START = /^(S ([LR]) (\d{1,10})) ([0-9A-F]{2})$/
export const startLine = (id, ms) => { const s = `S ${id} ${ms}`; return `${s} ${check(s)}` }
export function parseStart(line) {
  const m = START.exec(line)
  return m && check(m[1]) === m[4] && Number(m[3]) <= 0xffffffff ? { id: m[2], ms: Number(m[3]) } : null
}
export function parseLine(line) {
  const m = LINE.exec(line)
  if (!m || check(m[1]) !== m[6]) return null
  const seq = Number(m[3]), ms = Number(m[4]), mm = Number(m[5])
  return seq <= 0xffff && ms <= 0xffffffff ? { id: m[2], seq, ms, mm } : null
}

// How unsure the bearing is, in degrees, for a tag straight ahead. sigma: the error of one radio
// reading in mm (one standard deviation), taken as independent between readings. pairs: how many
// pairs are averaged. Errors that stay the same from reading to reading do not average away, so the
// real figure can be worse than this and is never better.
export function bearingError(sigma, { pairs = 4, baseline = BASELINE_MM } = {}) {
  const mm = (sigma * Math.SQRT2) / Math.sqrt(pairs)
  return { mm, degrees: mm >= baseline ? 90 : (Math.asin(mm / baseline) * 180) / Math.PI, sure: mm <= SURE_MM }
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length
const middle = (list) => { const s = [...list].sort((a, b) => a - b), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2 }

// The sums, with no ports and no clock of their own: add(id, mm, at) takes one distance and when it
// was measured, estimate(now) gives where the tag is, or null with no usable readings.
export function createEstimator({ baseline = BASELINE_MM, trim = 0 } = {}) {
  const alone = { L: [], R: [] } // readings still waiting for the other radio's
  let pairs = [], late = [], steps = [], last = -Infinity, before = null
  const other = (id) => (id === 'L' ? 'R' : 'L')
  return {
    add(id, mm, at) {
      if (!(id === 'L' || id === 'R') || !(mm >= NEAR_MM && mm <= FAR_MM) || !Number.isFinite(at)) return false
      const there = alone[other(id)]
      let best = -1
      for (let i = 0; i < there.length; i++) if (Math.abs(there[i].at - at) <= PAIR_MS && (best < 0 || Math.abs(there[i].at - at) < Math.abs(there[best].at - at))) best = i
      if (best < 0) {
        alone[id].push({ mm, at })
        if (alone[id].length > 8) alone[id].shift()
        return true
      }
      const [mate] = there.splice(best, 1)
      there.splice(0, best) // what is older than its partner will never get one
      const l = id === 'L' ? mm : mate.mm, r = id === 'L' ? mate.mm : mm
      // A pair is as old as its older half.
      const pair = { at: Math.min(at, mate.at), diff: l - r - trim, mm: (l + r) / 2 }
      pairs.push(pair)
      late.push(pair)
      if (before && Math.abs(pair.at - before.at) <= WINDOW_MS) steps.push({ at: pair.at, size: Math.min(Math.abs(pair.diff - before.diff), 2 * baseline) })
      before = pair
      last = Math.max(last, pair.at)
      return true
    },
    lastPair: () => last,
    estimate(now) {
      pairs = pairs.filter((p) => now - p.at <= WINDOW_MS && p.at <= now)
      for (const id of ['L', 'R']) alone[id] = alone[id].filter((p) => now - p.at <= WINDOW_MS)
      // Old readings go before anything is decided, also when there are too few pairs for an answer.
      steps = steps.filter((s) => now - s.at <= NOISE_MS)
      late = late.filter((p) => now - p.at <= 2 * SUDDEN_MS && p.at <= now)
      if (pairs.length < MIN_PAIRS || now - Math.max(...pairs.map((p) => p.at)) > FRESH_MS) return null
      // One wild reading must not pull the average: what lies far from the middle one is left out.
      const mid = middle(pairs.map((p) => p.diff)), spread = 1.4826 * middle(pairs.map((p) => Math.abs(p.diff - mid)))
      const kept = pairs.filter((p) => Math.abs(p.diff - mid) <= 3 * Math.max(spread, FLOOR_MM))
      for (const p of pairs) if (!kept.includes(p)) p.wild = true
      const n = kept.length
      if (n < MIN_PAIRS) return null
      const at = mean(kept.map((p) => p.at)), diff = mean(kept.map((p) => p.diff))
      // How much one pair scatters, from the steps between pairs that follow each other over the last few
      // seconds. A tag that moves sideways changes the difference slowly, which hardly shows in a step.
      // Every pair counts here, also the wild ones left out above: more than two of those in the time, and it declines.
      // So few steps give a rough figure, which can come out too low by chance, so it is taken a fifth higher.
      // Radios that were quiet for long and turn noisy, as when the child's body comes between: the long look
      // alone would go on trusting them for seconds. So each half second of the last second is measured by
      // itself too, and the worst figure of all counts. One wild pair in that second is forgiven, as above:
      // the step is then taken across it. Getting quiet again is believed only after the long time.
      const scatter = (list) => (list.length ? CAUTION * Math.sqrt(mean(list.map((s) => s.size ** 2)) / 2) : Infinity)
      const calm = late.filter((p) => p.wild).length === 1 ? late.filter((p) => !p.wild) : late
      const jumps = calm.slice(1).map((p, i) => ({ at: p.at, size: Math.min(Math.abs(p.diff - calm[i].diff), 2 * baseline) }))
      const sudden = jumps.filter((j) => now - j.at <= SUDDEN_MS).map((end) => scatter(jumps.filter((j) => j.at <= end.at && end.at - j.at < SUDDEN_MS)))
      const noise = Math.max(FLOOR_MM, scatter(steps), ...sudden)
      const sigma = noise / Math.sqrt(n)
      // A difference larger than the radios are apart cannot be: one of them is being fooled.
      const sure = steps.length >= WARM && sigma <= SURE_MM && Math.abs(diff) <= baseline + 2 * sigma
      // The bearing is pulled toward straight ahead by as much as it is unsure, so noise alone turns nothing.
      const pulled = Math.sign(diff) * Math.max(0, Math.abs(diff) - sigma)
      const bearing = (Math.asin(Math.max(-1, Math.min(1, pulled / baseline))) * 180) / Math.PI
      // The distance is the middle one of the pairs, not their average: an exchange in which both radios read
      // far too long has the right difference and is kept, and must not make the tag look further away.
      return { bearing, metres: middle(kept.map((p) => p.mm)) / 1000, age: now - at, sure, diff, sigma, noise, pairs: n }
    },
  }
}

// From a bench run: was the tag's side told right? left and right are lists of estimates (or null)
// taken while the tag was held to Nova's left and to its right. Wrong answers count far more than none.
export function judge({ left, right }) {
  const count = (list, sign) => {
    const sure = list.filter((e) => e?.sure)
    return { all: list.length, good: sure.filter((e) => Math.sign(e.bearing) === sign).length, bad: sure.filter((e) => Math.sign(e.bearing) === -sign).length }
  }
  const l = count(left, -1), r = count(right, 1), all = l.all + r.all
  const good = all ? (l.good + r.good) / all : 0, bad = all ? (l.bad + r.bad) / all : 0
  const swapped = all > 0 && bad >= 0.8
  return { can: all >= 20 && good >= 0.8 && bad <= 0.02 && l.good > 0 && r.good > 0, good, bad, quiet: all ? 1 - good - bad : 1, swapped }
}

// paths: one or two serial ports, as a list or with commas between. Each line names its own radio,
// so it does not matter which radio is on which port, or whether both share one.
// onSeen(bearing, metres, age): only a direction the reader is sure of, with the true age of its readings.
// onLive(yes): the reader started or stopped delivering. Resolves to null with nothing to read.
const CLOCK_TURN = 2 ** 32, EARLY_MS = 1000

export async function createTagReader({ paths, Serial, trim = 0, log = () => {}, onSeen = () => {}, onLive = () => {}, onRange = () => {}, now = () => performance.now(), every = TICK_MS } = {}) {
  const list = (Array.isArray(paths) ? paths : String(paths ?? '').split(',')).map((p) => String(p).trim()).filter(Boolean)
  if (!list.length) return null
  const SerialPort = Serial ?? (await import('serialport').catch(() => null))?.SerialPort
  if (!SerialPort) { log('The serialport package is not installed, so following is off.'); return null }
  let shift = Number(trim)
  if (!Number.isFinite(shift) || Math.abs(shift) > MAX_TRIM) { log('NOVA_TAG_TRIM is not a number of millimetres between -300 and 300, so it is not used.'); shift = 0 }
  const estimator = createEstimator({ trim: shift })
  const clocks = { L: {}, R: {} }, counts = { lines: 0, bad: 0, lost: 0 }
  let closed = false, live = false, lastSure = -Infinity, clash = -Infinity, latest = null, started = -Infinity

  function take(text, at, from) {
    const began = parseStart(text)
    if (began) {
      // The radio's new clock is tied to ours by this line itself, not by the first distance after it:
      // distances that then come late show their real age. Its count begins again too.
      counts.lines++
      const c = clocks[began.id]
      if (c.from && c.from !== from && at - c.heard < LIVE_MS) { clash = at; return }
      Object.assign(c, { from, ms: began.ms, seq: -1, heard: at, ranged: -Infinity, off: at - began.ms, settle: at + SETTLE_MS })
      return
    }
    const p = parseLine(text)
    if (!p) { if (text) counts.bad++; return }
    counts.lines++
    const c = clocks[p.id]
    // The same radio name on two ports means two radios were given the same side. Neither is believed.
    if (c.from && c.from !== from && at - c.heard < LIVE_MS) { clash = at; return }
    // A new port or a restart: how old this radio's lines are has to be found out again. Silence alone is
    // not such a reason: lines that waited in a buffer through it would then pass for new ones.
    // A radio says so itself when it starts (above), since its clock may already have passed the last time
    // we heard it. Nothing is guessed from a jump in its count: many lost readings look the same there.
    // The radio's clock is 32 bits wide and begins again at nought after about 50 days. A jump back of more
    // than half of that is taken for this turn, however long the radio was silent over it: the same clock
    // going on, so what is known of its timing is kept. Unless the line then comes sooner than that timing
    // allows: then it was a restart whose start line was lost.
    const lag = at - p.ms
    const turned = c.from === from && c.ms - p.ms > CLOCK_TURN / 2 && lag >= c.off + CLOCK_TURN - EARLY_MS
    if (turned) c.off += CLOCK_TURN
    const fresh = c.from !== from || (p.ms < c.ms && !turned)
    if (!fresh && p.seq === c.seq) return // the same reading twice
    if (!fresh) counts.lost += (p.seq - c.seq - 1) & 0xffff
    if (fresh) { c.off = Infinity; c.settle = at + SETTLE_MS }
    // The radio stamps each reading with its own clock. The smallest gap ever seen between that clock and
    // ours is taken as no delay at all, so a line that waited in a buffer shows its real age. It can only
    // make a reading look older than it is, never newer.
    c.off = Math.min(lag, c.off === Infinity ? lag : c.off + DRIFT * (at - c.heard))
    Object.assign(c, { from, ms: p.ms, seq: p.seq, heard: at, ranged: at, mm: p.mm })
    if (at < c.settle) return
    const measured = p.ms + c.off
    onRange(p.id, p.mm, measured)
    estimator.add(p.id, p.mm, measured)
  }

  const ports = list.map((path) => {
    const it = { path, port: null, retry: null, wait: 3000, said: null }
    const say = (text) => { if (it.said !== text) { it.said = text; log(text) } } // once, not at every try
    function lost(mine) {
      if (it.port !== mine) return
      it.port = null
      for (const c of Object.values(clocks)) if (c.from === it) { c.from = null; c.heard = -Infinity; c.ranged = -Infinity }
      if (closed) return
      // Tried again, politely: after 3 seconds, then less and less often, up to every half minute.
      it.retry = setTimeout(open, it.wait)
      it.wait = Math.min(it.wait * 2, 30000)
    }
    function open() {
      if (closed) return
      let mine, buffer = ''
      try { mine = new SerialPort({ path, baudRate: BAUD, autoOpen: false }) } catch (e) { say(`Follow radio on ${path}: ${e.message}`); it.port = mine = {}; return lost(mine) }
      it.port = mine
      mine.on('error', (e) => say(`Follow radio on ${path}: ${e.message}`))
      mine.on('close', () => lost(mine))
      mine.on('data', (chunk) => {
        if (closed || it.port !== mine) return
        const at = now()
        buffer += chunk.toString('latin1')
        const lines = buffer.split('\n')
        buffer = lines.pop().slice(-64) // no line is longer than 40 characters
        for (const line of lines) { try { take(line.trim(), at, it) } catch (e) { say(`Follow radio on ${path}: ${e.message}`) } }
      })
      mine.open((e) => {
        if (e) { say(`Follow radio not found on ${path}: ${e.message}`); return lost(mine) }
        if (closed) return mine.close()
        if (it.said) log(`Follow radio on ${path} is back.`)
        it.said = null
        it.wait = 3000
        mine.flush?.(() => {}) // what the system kept from before is old
      })
    }
    open()
    return it
  })

  function tick() {
    if (closed) return
    const at = now()
    try {
      latest = estimator.estimate(at)
    } catch (e) { latest = null; log(`Follow radios: ${e.message}`) }
    const twins = at - clash < LIVE_MS
    if (twins) latest = null
    if (latest?.sure && latest.age >= 0 && latest.age < 500) {
      lastSure = at
      try { onSeen(latest.bearing, latest.metres, latest.age) } catch (e) { log(`Follow radios: ${e.message}`) }
    }
    const flowing = at - estimator.lastPair() <= LIVE_MS
    if (!flowing) started = -Infinity
    else if (started === -Infinity) started = at
    // Delivering: pairs have come steadily for a second, and a direction was sure not long ago.
    const yes = !twins && flowing && at - started >= 1000 && at - lastSure <= LIVE_SURE_MS
    if (yes !== live) { live = yes; try { onLive(live) } catch (e) { log(`Follow radios: ${e.message}`) } }
  }
  const timer = every > 0 ? setInterval(tick, every) : null

  return {
    delivering: () => live,
    tick,
    // For the bench tool and for a look at what is wrong.
    status() {
      const at = now(), heard = (c) => (c.ranged > -Infinity && at - c.ranged <= LIVE_MS ? { mm: c.mm, ago: at - c.ranged } : null)
      return {
        open: ports.filter((p) => p.port?.isOpen).length, ports: ports.length, left: heard(clocks.L), right: heard(clocks.R),
        twins: at - clash < LIVE_MS, estimate: latest, delivering: live, ...counts,
      }
    },
    close() {
      closed = true
      clearInterval(timer)
      for (const p of ports) { clearTimeout(p.retry); if (p.port?.isOpen) p.port.close() }
      live = false
    },
  }
}

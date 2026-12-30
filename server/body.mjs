// Talks to Nova's body: an Arduino over USB serial, and optionally espeak-ng for a voice.
// Line protocol, documented in docs/robot.md. With no Arduino everything still runs.
import { spawn } from 'node:child_process'
import { STOPS, NEEDS_BUTTON } from '../src/shared/stops.js'

export const MOODS = ['happy', 'curious', 'wow', 'love', 'think', 'sleepy']
const BEAT_MS = 150, TAG_MS = 500
// How near Nova comes when it follows. The radios measure straight to the tag, which is worn up to
// about 0.75 m above them, so 1.3 m to the tag is about 1 m along the floor: Nova stops a good step
// behind the child's heels, and never where a step back would land on it.
export const FOLLOW_SLOW_M = 2.0, FOLLOW_STOP_M = 1.3
const WAITS = new Set([null, 'near', 'tag']) // following goes on by itself after these. Every other stop ends it

export async function createBody({ path, speech, log, onTouch, onStatus, onEvent = () => {}, Serial, tag }) {
  let port = null, ready = false, closed = false, retry = null, talking = null, talkTimer = null, motion = false, roam = false, following = false, halt = null, heard = null, reason = null, tagLost = false, opened = false, mixedUp = false
  const SerialPort = Serial ?? (path ? (await import('serialport').catch(() => null))?.SerialPort : null)
  if (path && !SerialPort) log('The serialport package is not installed, so the robot body is off.')

  // One line at a time, with time to leave, so nothing old waits in the serial buffer. Of each kind only
  // the newest is kept (W wheels, E permit, M mood, S speech), and a stop goes before everything else.
  const waiting = new Map(), LINE_MS = 15 // the longest line takes about 11 ms at 9600 baud
  let gap = null
  function next() {
    gap = null
    if (!ready || !waiting.size) return
    const kind = waiting.get('E') === 'E 0' ? 'E' : waiting.get('W') === 'W 0 0' ? 'W' : waiting.keys().next().value
    port.write(`${waiting.get(kind)}\n`)
    waiting.delete(kind)
    gap = setTimeout(next, LINE_MS)
  }
  const send = (line) => { if (!ready) return; waiting.set(line[0], line); if (!gap) next() }
  const allow = () => send(`E ${motion ? 1 : 0}`)
  const setReady = (v) => { if (!v) waiting.clear(); if (ready !== v) { ready = v; onStatus(v) } }

  // The Arduino has already stopped the wheels by itself. "why" is null once all is well again.
  // It repeats itself, so only news is passed on.
  function stopped(why) {
    const ends = following && !WAITS.has(why)
    if (ends) stop()
    if (!ends && why === reason) return
    reason = why
    onEvent(why)
  }

  // What stopped Nova is over. A tag that went quiet meanwhile is still missing, so say that next.
  const cleared = () => stopped(following && tagLost ? 'tag' : null)

  // The Arduino always starts stopped and knows only that it started. What stopped it before that may still
  // need a look, such as hair in a wheel, so an older reason stays until the go button has been pressed.
  const awake = () => stopped(NEEDS_BUTTON.has(reason) && reason !== 'start' ? reason : mixedUp ? 'restart' : 'start')

  function open() {
    if (closed || !SerialPort) return
    opened = true
    let buffer = ''
    // 9600 baud on purpose: the LED library pauses interrupts and faster bytes get lost.
    const mine = (port = new SerialPort({ path, baudRate: 9600, autoOpen: false }))
    const lost = () => {
      if (port !== mine) return
      port = null
      setReady(false)
      if (!closed) retry = setTimeout(open, 3000)
    }
    mine.on('error', (e) => log(`Robot body: ${e.message}`))
    mine.on('close', lost)
    mine.on('data', (chunk) => {
      if (closed) return
      buffer = (buffer + chunk.toString('latin1')).slice(-256)
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines.map((l) => l.trim())) {
        if (line === 'R') {
          // Opening the port restarts the Arduino. If it starts again after that, it was not our doing.
          mixedUp = !opened
          opened = false
          setReady(true)
          allow()
          if (!NEEDS_BUTTON.has(reason)) cleared()
        }
        if (line.startsWith('T ')) onTouch(line.slice(2))
        if (line === 'X ok') cleared()
        else if (line === 'X start') awake()
        else if (line.startsWith('X ') && Object.hasOwn(STOPS, line.slice(2))) stopped(line.slice(2))
      }
    })
    mine.open((e) => {
      if (e) { log(`Robot body not found on ${path}: ${e.message}`); lost() } else if (closed) mine.close()
    })
  }
  open()
  // The heartbeat: half a second without "E 1" and the Arduino stops everything that moves. This sends one
  // often enough that one or two may get lost, and past the queue, so nothing holds it up: it takes only 4 ms.
  // "E 0" is repeated too, so one lost line cannot leave the motors on.
  const beats = [setInterval(() => { if (motion && ready) port.write('E 1\n') }, BEAT_MS), setInterval(() => { if (!motion) allow() }, 2000)]

  // Wheels. Each "W left right" (-100 to 100) keeps them turning for half a second at most,
  // here and again in the Arduino, so a dropped phone or a lost line stops the robot.
  // TURN is the most one wheel may differ from the middle, so it never spins fast.
  const TOP = 60, TURN = 25, clamp = (v, m) => Math.max(-m, Math.min(m, Number.isFinite(v) ? v : 0))
  function wheels(left, right) {
    clearTimeout(halt)
    const ok = motion && roam
    const a = clamp(left, 1) * TOP, b = clamp(right, 1) * TOP, mid = (a + b) / 2, turn = clamp((a - b) / 2, TURN)
    const l = ok ? Math.round(mid + turn) : 0, r = ok ? Math.round(mid - turn) : 0
    send(`W ${l} ${r}`)
    if (l || r) halt = setTimeout(() => send('W 0 0'), 500)
  }
  function endFollow() {
    clearTimeout(heard)
    following = false
    tagLost = false
    if (reason === 'tag') { reason = null; onEvent(null) }
  }
  function stop() {
    clearTimeout(halt)
    endFollow()
    send('W 0 0')
  }
  // Following only ever acts on where the tag is now. With no newer reading in time, it stops and waits.
  function expectTag(age = 0) {
    clearTimeout(heard)
    heard = setTimeout(() => { clearTimeout(halt); send('W 0 0'); tagLost = true; if (reason === null) stopped('tag') }, TAG_MS - age)
  }

  function hush() {
    clearTimeout(talkTimer)
    talking?.kill()
    talking = null
    send('S 0')
  }

  return {
    connected: () => ready,
    settings(s) {
      motion = s.motion === true
      roam = s.roam === true
      allow()
      if (!motion || !roam) stop()
      if (!s.voice) hush()
    },
    react({ mood, say }, settings) {
      if (MOODS.includes(mood)) send(`M ${mood}`)
      hush()
      if (!say) return
      send('S 1')
      if (speech && settings.voice) {
        // Arguments go straight to the program, never through a shell. "--" ends the options.
        const mine = (talking = spawn('espeak-ng', ['-s', '145', '-p', '70', '--', say], { stdio: 'ignore' }))
        mine.on('error', () => log('espeak-ng is not installed: sudo apt install espeak-ng'))
        mine.on('close', () => { if (talking === mine) { talking = null; send('S 0') } })
      } else talkTimer = setTimeout(() => send('S 0'), Math.min(8000, 60 * say.length))
    },
    // From the app's joystick: x is the turn, y is forward, each from -1 to 1. Steering by hand ends following.
    drive(x, y) {
      endFollow()
      wheels(clamp(y, 1) + clamp(x, 1) * 0.6, clamp(y, 1) - clamp(x, 1) * 0.6)
    },
    stop,
    // Following needs a tag reader, which calls seen() a few times a second. With none it stays off.
    canFollow: () => !!tag,
    following: () => following,
    reason: () => reason,
    follow(on) {
      following = !!on && !!tag && motion && roam
      if (following) expectTag()
      else stop()
      return following
    },
    // Where the tag is: bearing in degrees (0 ahead, positive to the right), distance in metres, and how many
    // milliseconds ago it was measured. The reader works out the bearing from its two radios, 70 mm apart.
    seen(bearing, metres, age = 0) {
      if (!following || !(age >= 0 && age < TAG_MS)) return // too old to act on
      expectTag(age)
      tagLost = false
      if (reason === 'tag') stopped(null)
      const turn = clamp(bearing / 60, 1), go = metres > FOLLOW_SLOW_M ? 0.8 : metres > FOLLOW_STOP_M ? 0.4 : 0
      wheels(go + turn * 0.5, go - turn * 0.5)
    },
    close() {
      closed = true
      clearTimeout(halt); clearTimeout(heard)
      beats.forEach(clearInterval); clearTimeout(retry)
      hush()
      clearTimeout(gap)
      if (ready) for (const line of waiting.values()) port.write(`${line}\n`)
      if (port?.isOpen) port.close()
    },
  }
}

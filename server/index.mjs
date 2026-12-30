// The MyVerse base station. Runs on the Raspberry Pi inside the robot (or any computer):
// serves the game and the companion app, holds the shared universe, and drives the body.
import http from 'node:http'
import net from 'node:net'
import { readFile, writeFile, rename, mkdir, stat, link, copyFile, open, readdir, unlink } from 'node:fs/promises'
import { gzip } from 'node:zlib'
import { promisify } from 'node:util'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { Universe } from '../src/shared/universe.js'
import { STOPS, NEEDS_BUTTON } from '../src/shared/stops.js'
import { createDoor, isStop } from '../src/shared/lock.js'
import { createBody } from './body.mjs'
import { createTagReader } from './tag.mjs'
import { openPin } from './pin.mjs'

const squash = promisify(gzip)
// Text and the star map shrink well. Fonts are already packed.
const SQUASHED = new Set(['.html', '.js', '.css', '.json', '.svg', '.bin'])
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.bin': 'application/octet-stream', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }

// A hostile website can point its own name at this machine (DNS rebinding), so names must be
// ones we know. A bare IP address cannot be faked that way. MYVERSE_HOST adds a custom name.
const own = os.hostname().toLowerCase().split('.')[0]
const NAMES = new Set(['localhost', os.hostname().toLowerCase(), ...['', '.local', '.lan', '.home', '.home.arpa', '.internal'].map((s) => own + s), process.env.MYVERSE_HOST?.toLowerCase()])
const isOurs = (name) => net.isIP(name.replace(/^\[|\]$/g, '')) > 0 || NAMES.has(name)

// Has the disk write down what it was given, or a power cut could still lose it.
async function sync(target, flags) {
  const f = await open(target, flags)
  try { await f.sync() } finally { await f.close() }
}
// A new name in a folder has to reach the disk too. Some systems cannot do that for a folder, and that is
// no failed save. Any other error is. Windows says it with a permission error, which elsewhere is a real one.
const CANNOT = new Set(['EINVAL', 'EISDIR', 'EBADF', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'])
const cannot = (code) => CANNOT.has(code) || (process.platform === 'win32' && (code === 'EPERM' || code === 'EACCES'))
const syncFolder = (file) => sync(path.dirname(file), 'r').catch((e) => { if (!cannot(e.code)) throw e })

// Replaces a file so that a power cut leaves the old one or the new one, never half of one.
// ready: runs once the contents are on disk and before they take the old file's place.
// done: runs once they have taken it. What fails after that no longer brings the old file back.
async function replace(file, text, { ready, done, mode } = {}) {
  await writeFile(`${file}.tmp`, text, mode && { mode })
  await sync(`${file}.tmp`, 'r+') // first the contents, then the name
  await ready?.()
  await rename(`${file}.tmp`, file)
  done?.()
  await syncFolder(file)
}

// A new folder is a new name too, in the folder above it.
async function makeFolder(folder, log) {
  const first = await mkdir(folder, { recursive: true }) // the topmost one that was not there yet
  if (!first) return
  try {
    for (let d = path.resolve(folder); ; d = path.dirname(d)) {
      await syncFolder(d)
      if (d === path.resolve(first) || d === path.dirname(d)) return
    }
  } catch (e) { log(`The folder for the saved universe may not survive a power cut yet: ${e.message}`) }
}

// Removes the damaged saves that were set aside next to this save, and nothing else.
// What goes wrong is only logged: the start over itself is already saved. Says whether all are gone.
// upTo: only those set aside until then. again: that it failed was logged before.
async function sweep(file, log, upTo = Infinity, again = false) {
  const start = `${path.basename(file)}.damaged-`, folder = path.dirname(file)
  try {
    const copies = (await readdir(folder)).filter((f) => f.startsWith(start) && /^\d+$/.test(f.slice(start.length)) && Number(f.slice(start.length)) <= upTo)
    if (!copies.length) return true
    const failed = (await Promise.allSettled(copies.map((f) => unlink(path.join(folder, f))))).find((r) => r.reason)
    await syncFolder(file)
    if (failed) throw failed.reason
    log('Someone started over, so the damaged saves that were set aside are removed.')
    return true
  } catch (e) { if (!again) log(`Could not remove every damaged save that was set aside: ${e.message}`); return false }
}

// Without a start over the damaged saves stay, as someone may want to repair one. Only the newest few, so they cannot fill the disk.
const MOST_DAMAGED = 5
async function trim(file, log) {
  const start = `${path.basename(file)}.damaged-`, folder = path.dirname(file)
  try {
    const times = (await readdir(folder)).filter((f) => f.startsWith(start) && /^\d+$/.test(f.slice(start.length))).map((f) => Number(f.slice(start.length)))
    for (const at of times.sort((a, b) => b - a).slice(MOST_DAMAGED)) await unlink(path.join(folder, `${start}${at}`))
  } catch (e) { log(`Could not remove an old damaged save: ${e.message}`) } // tried again at the next start
}

// How long Nova waits for a tag that has gone quiet before following ends. Longer, and it could start to move when nobody expects it.
export const TAG_WAIT_MS = 20000

export async function startServer({ port = 8080, dist = path.join(root, 'dist'), file = path.join(root, 'data', 'universe.json'), serial, Serial, tag, tagSerial, tagTrim, tagClock, tagWait = TAG_WAIT_MS, speech = false, log = console.log, clock } = {}) {
  await makeFolder(path.dirname(file), log)
  let saved = null, damaged = false
  // A save that is there but cannot be read just now may be fine, so it is left alone and nothing starts.
  const text = await readFile(file, 'utf8').catch((e) => {
    if (e.code === 'ENOENT') return null
    throw new Error(`The saved universe could not be opened, so MyVerse did not start. The file was left as it is: ${e.message}`)
  })
  if (text !== null) {
    try { saved = JSON.parse(text) } catch { /* damaged */ }
    // Readable, but not a universe we know, is damaged too: it must not be replaced without a copy.
    if (saved?.version !== 1) {
      log('The saved universe could not be read. A new one is started, with voice and moving switched off.')
      // What the grown-up had switched off cannot be known any more, so nothing starts switched on.
      saved = { version: 1, settings: { voice: false, motion: false } }
      damaged = true
    }
  }
  const universe = new Universe(saved)
  // The robot may move only if a save says so. With no save, or one that does not say, a grown-up has to switch it on.
  for (const k of ['motion', 'roam']) universe.state.settings[k] = saved?.settings?.[k] === true
  // The clock never jumps, unlike the time of day, which a Raspberry Pi only learns some time after it starts.
  const keeper = await openPin({ folder: path.dirname(file), write: (to, text, done) => replace(to, text, { mode: 0o600, done }), syncFolder, log, now: clock })
  const aside = `${file}.damaged-${Date.now()}`

  // save() resolves to whether everything so far is on disk.
  // A switch counts as on once a save made after it was last switched on has reached the disk. touched: when it was last switched either way.
  const SWITCHES = ['voice', 'motion', 'roam'], since = { voice: 0, motion: 0, roam: 0 }, touched = { ...since }
  // tick counts every change. savedAt is the last one on disk, resetAt the last start over,
  // sweptAt the last start over after which the damaged saves were removed.
  let tick = 0, savedAt = 0, resetAt = 0, sweptAt = 0
  let left = 0 // when the start over was whose damaged saves could not all be removed at this start. Later ones stay.
  let body, dirty = false, writing = Promise.resolve(true), healthy = true, owed = null, resets = 0, newest = 0, replaced = false
  let onDisk = structuredClone(universe.state.settings)
  // A removal that failed is tried again with every later save, and on its own when there is nothing to save.
  const tidy = async () => {
    if (resetAt > sweptAt && resetAt <= savedAt) { const upTo = resetAt; if (await sweep(file, log)) { sweptAt = upTo; left = 0 } }
    else if (left && await sweep(file, log, left, true)) left = 0
  }
  const save = () => {
    if (!dirty) return resetAt > sweptAt || left ? (writing = writing.then(async (ok) => { await tidy(); return ok })) : writing
    dirty = false
    const json = JSON.stringify(universe.state), settings = structuredClone(universe.state.settings), at = tick
    writing = writing.then(async () => {
      // A damaged save is kept under another name, never lost. It stays in place until this very moment,
      // so if its replacement cannot be written, the next start finds it damaged again and keeps things off.
      await replace(file, json, { ready: async () => {
        if (!damaged) return
        await link(file, aside).catch(async () => { await copyFile(file, aside); await sync(aside, 'r+') }) // some disks have no links
        damaged = false
        replaced = true
        await syncFolder(file)
        log('The damaged universe was set aside.')
      } })
      onDisk = settings
      savedAt = at
      body?.settings(heard()) // a voice switched on may now be heard
      // A damaged save can still hold the old nickname and progress, so it goes once the start over is on disk.
      await tidy()
      if (replaced) { replaced = false; await trim(file, log) }
      return true
    }).catch((e) => { dirty = true; log(`Could not save: ${e.message}`); return false })
      .then((ok) => {
        const news = ok || healthy // each save that works is told, a failing one only when it begins to fail
        healthy = ok
        if (news) broadcast(savedNews())
        // A settings change whose own save failed is told once a later save has it on disk.
        if (ok && owed) { broadcast(latest(whole(owed))); owed = null }
        return ok
      })
    return writing
  }
  const saver = setInterval(save, 3000)

  // Files are read and squashed once, then served from memory until they change on disk.
  const files = new Map()
  async function load(target) {
    const info = await stat(target)
    if (!info.isFile()) throw new Error('not a file')
    const tag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`
    let hit = files.get(target)
    if (hit?.tag !== tag) {
      const body = await readFile(target)
      hit = { tag, body, zipped: SQUASHED.has(path.extname(target)) && body.length > 1024 ? await squash(body) : null }
      files.set(target, hit)
    }
    return hit
  }

  const server = http.createServer(async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
    let name
    try { name = decodeURIComponent(new URL(req.url, 'http://x').pathname) } catch { return res.writeHead(400).end() }
    if (name === '/') name = '/index.html'
    if (name === '/companion') name = '/companion.html'
    const target = path.normalize(path.join(dist, name))
    if (!target.startsWith(dist + path.sep) || name.includes('\0')) return res.writeHead(403).end()
    try {
      const hit = await load(target)
      const head = { 'content-type': TYPES[path.extname(target)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', etag: hit.tag, vary: 'accept-encoding', 'cache-control': name.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache' }
      // A browser that already holds this exact file is told so, instead of being sent it again.
      if (req.headers['if-none-match'] === hit.tag) return res.writeHead(304, head).end()
      const small = hit.zipped && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
      const body = small ? hit.zipped : hit.body
      res.writeHead(200, { ...head, 'content-length': body.length, ...(small ? { 'content-encoding': 'gzip' } : {}) })
      res.end(req.method === 'HEAD' ? undefined : body)
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found. Run "npm run build" first?')
    }
  })

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })
  server.on('upgrade', (req, socket, head) => {
    // Only pages served by this machine may connect, so other websites open in a
    // browser on the same network cannot reach the robot.
    let sameSite = false
    try {
      const { host, hostname } = new URL(req.headers.origin)
      sameSite = host === req.headers.host && isOurs(hostname)
    } catch { /* no or bad origin */ }
    if (!sameSite || req.url !== '/ws' || wss.clients.size >= 32) return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws))
  })

  // The tag reader, if its radios are plugged in and named in NOVA_TAG. It only ever calls body.seen(),
  // so every rule of the body still holds: the settings, the go button, each stop and the half second.
  let quiet = null
  const reader = await createTagReader({
    paths: tag, Serial: tagSerial, trim: tagTrim, log, now: tagClock,
    onSeen: (bearing, metres, age) => body?.seen(bearing, metres, age),
    onLive(yes) {
      clearTimeout(quiet)
      // A tag that stays away ends following, so Nova does not set off much later when someone walks past.
      if (!yes) quiet = setTimeout(() => { if (body.following()) { body.follow(false); broadcast(roamNews()) } }, tagWait)
      if (body) broadcast(roamNews())
    },
  })
  body = await createBody({
    path: serial, Serial, speech, log, tag: !!reader,
    onTouch: () => apply({ t: 'touch' }),
    onStatus: (connected) => broadcast({ t: 'body', connected }),
    onEvent: stopNews,
  })
  // all: everything sent before this is on disk. erasing: a start over is not on disk yet.
  const savedNews = () => ({ t: 'saved', ok: healthy, all: savedAt === tick, erasing: resetAt > savedAt, ...waiting() })
  // pending: what each switch was last set to, for those where that is not on disk yet. Off works at once,
  // but until it is on disk a restart could undo it, so no page may show it as done.
  function waiting() {
    const list = SWITCHES.filter((k) => touched[k] > savedAt)
    return list.length ? { pending: Object.fromEntries(list.map((k) => [k, universe.state.settings[k]])) } : {}
  }
  function broadcast(msg) {
    const text = JSON.stringify(msg)
    for (const c of wss.clients) if (c.readyState === 1) c.send(text)
  }
  // Sound, and voice going off, are told at once, so late news of an older save must not switch them back.
  const latest = (m) => {
    const { sound, voice } = universe.state.settings
    m.settings.sound = sound
    m.settings.voice &&= voice
    return m
  }
  // For everything that shows the settings: what is being switched on shows once it is saved.
  const whole = (m) => {
    const settings = { ...m.settings }
    for (const k of SWITCHES) settings[k] &&= since[k] <= savedAt
    return { ...m, settings, ...waiting() }
  }
  // The body follows the same rule: voice, moving and driving go off at once, and on only when the save has it.
  const heard = () => whole({ settings: universe.state.settings }).settings
  // The Follow button shows only while the reader really delivers. While Nova follows it stays, to switch following off.
  const tagReady = () => !!reader?.delivering()
  const roamNews = () => ({ t: 'roam', following: body.following(), canFollow: body.canFollow() && (tagReady() || body.following()), stop: body.reason() })
  // Nova says why it stopped, but not over and over when the same thing keeps happening.
  let told = null, toldAt = 0
  function stopNews(why) {
    broadcast(roamNews())
    const { settings } = universe.state
    // With driving off, only a stop that also keeps the head, ears and tail still is worth saying.
    if (!why || !settings.motion || !(settings.roam || NEEDS_BUTTON.has(why)) || (why === told && Date.now() - toldAt < 15000)) return
    told = why; toldAt = Date.now()
    const m = universe.nova({ say: STOPS[why], mood: universe.state.brain.mood })
    broadcast(m)
    body.react(m, heard())
  }
  // Tells everyone the settings once they are on disk.
  function tellSaved(settings) {
    // A copy, so a later change cannot alter what this save is reported to hold.
    const copy = structuredClone({ t: 'settings', settings }), era = resets, mine = ++newest
    owed = null
    save().then((ok) => {
      if (ok && era === resets) broadcast(latest(whole(copy)))
      // A start over came after this change: its news must not undo that, but what is now on disk is still told, and nothing newer that is not.
      else if (ok) broadcast(latest(whole({ t: 'settings', settings: { ...onDisk, nickname: universe.state.settings.nickname } })))
      else if (!ok && mine === newest) owed = copy // a newer change has its own news
    })
  }
  function apply(msg) {
    // Driving is not part of the adventure, so it is never stored: after a restart the robot stands still.
    if (msg?.t === 'drive') {
      const was = body.following()
      body.drive(Number(msg.x), Number(msg.y))
      if (was && !body.following()) broadcast(roamNews()) // steering by hand ended following: the pages must hear it
      return
    }
    if (msg?.t === 'stop') { body.stop(); return broadcast(roamNews()) }
    if (msg?.t === 'follow') { body.follow(msg.on === true && tagReady()); return broadcast(roamNews()) }
    const before = { ...universe.state.settings }
    const out = universe.handle(msg)
    if (out.length || msg.t === 'active') { dirty = true; tick++ }
    for (const k of SWITCHES) if (universe.state.settings[k] !== before[k]) { touched[k] = tick; if (!before[k]) since[k] = tick }
    // The robot comes first: what was switched off stops before anything is told or saved.
    if (out.some((m) => m.t === 'settings' || m.t === 'state')) body.settings(heard())
    for (const m of out) {
      // The body obeys a switch-off at once. A switch-on reaches it, and is shown, only after it is on disk,
      // so "motion off" on the phone is still off after a power cut.
      if (m.t === 'settings') {
        // The game goes quiet at once, as the body does. The other settings still wait for the save.
        broadcast({ t: 'sound', sound: m.settings.sound !== false })
        // So does every browser that speaks for Nova. Switching the voice on waits for the save.
        if (!m.settings.voice) broadcast({ t: 'voice', voice: false })
        if (waiting().pending) broadcast(savedNews())
        tellSaved(m.settings)
      } else if (m.t === 'state') {
        // Starting over replaces the settings, so older settings news must not arrive after it.
        resets++
        // A power cut before the save would bring the old adventure back, so that it is not saved yet is told first.
        resetAt = tick
        universe.state.erasedAt = Date.now() // saved too, so the next start can finish removing what is left
        broadcast(savedNews())
        broadcast(whole(m))
        tellSaved(m.settings)
      } else broadcast(m)
      if (m.t === 'nova') body.react(m, heard())
      if (m.t === 'settings' || m.t === 'state') broadcast(roamNews())
    }
  }
  body.settings(heard())
  // What replaces a damaged save goes to disk now, or a power cut would bring back a new start with everything switched on.
  if (damaged) { dirty = true; tick++; await save() }
  else {
    // An earlier start over may have been stopped before it could remove these.
    const { erasedAt } = universe.state
    if (erasedAt > 0 && !(await sweep(file, log, erasedAt))) left = erasedAt
    await trim(file, log)
  }

  wss.on('connection', (ws) => {
    let budget = 40
    const refill = setInterval(() => { budget = Math.min(40, budget + 20); ws.door.look() }, 1000)
    const tell = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)) }
    ws.door = createDoor(keeper, { act: apply, tell, changed: () => { for (const c of wss.clients) if (c !== ws) c.door?.news() } })
    ws.alive = true
    ws.on('pong', () => { ws.alive = true })
    ws.on('error', () => {})
    ws.on('close', () => clearInterval(refill))
    ws.on('message', (data) => {
      const spent = budget-- <= 0
      try {
        const msg = JSON.parse(data)
        // A stop is never lost, however much this page has sent. The robot obeys; there is no news of it each time.
        if (spent && isStop(msg)) {
          body.stop()
          const { motion, roam } = universe.state.settings
          if (msg.t !== 'settings' || !((msg.motion === false && motion) || (msg.roam === false && roam))) return
        } else if (spent) return
        ws.door.take(msg)?.catch((e) => log(`The grown-up lock failed: ${e.message}`))
      } catch { /* not a valid message */ }
    })
    ws.send(JSON.stringify(whole(universe.snapshot())))
    ws.send(JSON.stringify({ t: 'body', connected: body.connected() }))
    ws.send(JSON.stringify(roamNews()))
    ws.send(JSON.stringify(savedNews()))
    ws.door.news()
  })
  const heartbeat = setInterval(() => {
    for (const c of wss.clients) {
      if (!c.alive) { c.terminate(); continue }
      c.alive = false
      c.ping()
    }
  }, 20000)

  await new Promise((ok, bad) => { server.once('error', bad); server.listen(port, ok) })
  return {
    port: server.address().port, universe,
    async close() {
      clearInterval(saver); clearInterval(heartbeat)
      for (const c of wss.clients) c.terminate()
      clearTimeout(quiet)
      reader?.close()
      body.close()
      await new Promise((ok) => server.close(ok))
      await keeper.settled() // a PIN may still be on its way to the disk
      if (!(await save()) && !(await save())) throw new Error('The universe could not be saved.')
    },
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = await startServer({ port: +(process.env.PORT ?? 8080), serial: process.env.NOVA_SERIAL, tag: process.env.NOVA_TAG, tagTrim: process.env.NOVA_TAG_TRIM ?? 0, speech: process.env.NOVA_SPEECH === '1' })
  console.log('MyVerse is running. Open one of these on the same Wi-Fi:')
  const hosts = Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4').map((i) => (i.internal ? 'localhost' : i.address))
  for (const h of hosts) console.log(`  Game       http://${h}:${app.port}/\n  Companion  http://${h}:${app.port}/companion`)
  for (const s of ['SIGINT', 'SIGTERM']) process.once(s, async () => {
    try { await app.close(); process.exit(0) } catch (e) { console.error(e.message); process.exit(1) }
  })
}

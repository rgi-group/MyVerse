import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, access } from 'node:fs/promises'
import { stickPush } from '../src/game/stick.js'
import { foldWords } from '../src/game/fit.js'
import { canKeep, keepAsApp, loaded } from '../src/shared/install.js'

const at = (name) => new URL(`../${name}`, import.meta.url)

test('the thumb pad rests in the middle and gives a direction further out', () => {
  assert.deepEqual(stickPush(0, 0, 50), { x: 0, y: 0 })
  assert.deepEqual(stickPush(6, -6, 50), { x: 0, y: 0 }) // a resting thumb does not walk
  const up = stickPush(0, -40, 50)
  assert.equal(up.x, 0)
  assert.ok(Math.abs(up.y - 0.8) < 1e-9) // up the screen is forward
  const right = stickPush(40, 0, 50)
  assert.ok(Math.abs(right.x - 0.8) < 1e-9)
  assert.equal(Math.abs(right.y), 0)
})

test('the thumb pad never pushes harder than full, however far the thumb slides', () => {
  for (const [dx, dy] of [[500, 0], [-300, 400], [0, 9999], [70, -70]]) {
    const p = stickPush(dx, dy, 50)
    assert.ok(Math.hypot(p.x, p.y) <= 1 + 1e-9, `${dx},${dy}`)
    assert.ok(Math.hypot(p.x, p.y) > 0.99, `${dx},${dy}`)
  }
})

test('a pad with no size, or a thumb that is nowhere, is rest', () => {
  for (const [dx, dy, r] of [[10, 10, 0], [NaN, 3, 50], [3, NaN, 50], [10, 10, NaN], [10, 10, -5]]) assert.deepEqual(stickPush(dx, dy, r), { x: 0, y: 0 })
})

test('the button that puts the panel away says what it will do', () => {
  assert.equal(foldWords(false).text, 'Hide')
  assert.equal(foldWords(true).text, 'Show')
  assert.notEqual(foldWords(false).label, foldWords(true).label)
})

test('the game is kept like an app only where a browser allows it', () => {
  const nav = { serviceWorker: {} }
  const page = (over = {}) => { const w = { navigator: nav, isSecureContext: true, ...over }; w.top = over.top ?? w; return w }
  assert.equal(canKeep(page()), true)
  assert.equal(canKeep(page({ isSecureContext: false })), false) // plain http on the home network
  assert.equal(canKeep(page({ top: {} })), false) // shown inside another page
  assert.equal(canKeep(page({ navigator: {} })), false) // a browser without the feature
  assert.equal(keepAsApp(page({ isSecureContext: false })), false)
})

test('keeping the game registers the file next to the page, once the page has loaded', async () => {
  const asked = [], waits = []
  const w = { navigator: { serviceWorker: { register: (u) => { asked.push(String(u)); return Promise.resolve() } } }, isSecureContext: true, document: { baseURI: 'https://example.test/play/index.html' }, addEventListener: (kind, f) => waits.push([kind, f]) }
  w.top = w
  assert.equal(keepAsApp(w), true)
  assert.deepEqual(asked, [])
  assert.equal(waits[0][0], 'load')
  const told = []
  w.navigator.serviceWorker.ready = Promise.resolve({ active: { postMessage: (m) => told.push(m) } })
  w.performance = { getEntriesByType: () => [{ name: 'https://example.test/play/assets/a-1.js' }, { name: 'https://other.test/x.js' }, { name: 'not a url' }] }
  await waits[0][1]()
  assert.deepEqual(asked, ['https://example.test/play/sw.js'])
  // The page tells the keeper what it loaded before the keeper was there, and only its own files.
  assert.equal(told.length, 1)
  assert.ok(told[0].keep.includes('https://example.test/play/index.html') && told[0].keep.includes('https://example.test/play/assets/a-1.js') && told[0].keep.includes('https://example.test/play/companion.html'))
  assert.ok(told[0].keep.every((u) => u.startsWith('https://example.test/')))
  assert.equal(new Set(told[0].keep).size, told[0].keep.length)
  const first = loaded({ document: w.document })
  for (const f of ['', 'index.html', 'companion.html', 'manifest.webmanifest', 'data/stars.bin', 'data/named.json', 'planets/Mars.webp']) assert.ok(first.includes('https://example.test/play/' + f), f)
  for (const f of first) if (!f.endsWith('/')) await access(at('public/' + f.replace('https://example.test/play/', '')).pathname.replace('/public/index.html', '/index.html').replace('/public/companion.html', '/companion.html'))
})

test('after one visit the kept copy holds the page and its files, so the next visit needs no connection', async () => {
  const code = await readFile(at('public/sw.js'), 'utf8')
  const heard = {}, store = new Map(), names = new Map([['myverse-0', 1], ['other-app-offline-v3', 1], ['myverse-1', 1]])
  const kept = { match: async (r) => store.get(r.url ?? r), put: async (r, v) => { store.set(r.url ?? r, v) } }
  let online = true, flaky = true
  const fetch = async (r) => { const url = r.url ?? r; if (!online || /broken/.test(url) || (flaky && /c-9\.js$/.test(url))) throw new TypeError('offline'); return { ok: true, type: 'basic', url, from: 'net', clone() { return this }, text: async () => (/companion\.html$/.test(url) ? '<link href="./assets/c-9.css"><script src="./assets/c-9.js"></script><a href="./index.html">' : '') } }
  const self = { location: { origin: 'https://example.test', href: 'https://example.test/play/sw.js' }, addEventListener: (kind, f) => { heard[kind] = f }, skipWaiting() {}, clients: { claim() {} } }
  new Function('self', 'caches', 'fetch', code)(self, { open: async () => kept, keys: async () => [...names.keys()], delete: async (n) => names.delete(n) }, fetch)
  let work
  heard.activate({ waitUntil: (p) => { work = p } })
  await work
  assert.deepEqual([...names.keys()], ['other-app-offline-v3', 'myverse-1']) // another app's files are not ours to delete
  heard.message({ data: { keep: ['https://example.test/play/index.html', 'https://example.test/play/broken.js', 'https://other.test/x.js', 'https://example.test/ws', 'https://example.test/play/assets/a-1.js', 'https://example.test/play/companion.html'] }, waitUntil: (p) => { work = p } })
  await work
  // The companion's script failed this once. Its page is kept, and the script is not.
  assert.equal(store.has('https://example.test/play/assets/c-9.js'), false)
  flaky = false
  heard.message({ data: { keep: ['https://example.test/play/index.html', 'https://example.test/play/companion.html'] }, waitUntil: (p) => { work = p } })
  await work
  // On the next visit the kept page is read again, so the missing script is fetched then.
  // The other page's own script and style are found in it and kept too.
  assert.deepEqual([...store.keys()], ['https://example.test/play/index.html', 'https://example.test/play/assets/a-1.js', 'https://example.test/play/companion.html', 'https://example.test/play/assets/c-9.css', 'https://example.test/play/assets/c-9.js'])
  heard.message({ data: 'something else', waitUntil() { throw new Error('not for us') } })
  online = false
  const ask = (url) => new Promise((done, fail) => heard.fetch({ request: { method: 'GET', url, mode: 'navigate' }, respondWith: (p) => p.then(done, fail) }))
  assert.equal((await ask('https://example.test/play/index.html')).url, 'https://example.test/play/index.html')
  assert.equal((await ask('https://example.test/play/assets/a-1.js')).url, 'https://example.test/play/assets/a-1.js')
})

test('the app card names the game, opens it full screen, and its pictures are there', async () => {
  const card = JSON.parse(await readFile(at('public/manifest.webmanifest'), 'utf8'))
  assert.equal(card.name, 'MyVerse')
  assert.equal(card.display, 'standalone')
  assert.equal(card.start_url, './') // works from any folder it is served in
  assert.ok(card.icons.some((i) => i.sizes === '192x192') && card.icons.some((i) => i.sizes === '512x512') && card.icons.some((i) => i.purpose === 'maskable'))
  for (const i of [...card.icons, ...card.shortcuts.flatMap((s) => s.icons)]) await access(at(`public/${i.src}`))
  await access(at('public/apple-touch-icon.png'))
  const page = await readFile(at('index.html'), 'utf8')
  assert.match(page, /<link rel="manifest" href="manifest\.webmanifest">/)
  assert.match(page, /<link rel="apple-touch-icon" href="apple-touch-icon\.png">/)
})

test('the kept copy never answers for the live link, other sites, or anything that changes the game', async () => {
  const code = await readFile(at('public/sw.js'), 'utf8')
  const heard = {}
  const self = { location: { origin: 'https://example.test' }, addEventListener: (kind, f) => { heard[kind] = f }, skipWaiting() {}, clients: { claim() {} } }
  new Function('self', 'caches', 'fetch', code)(self, {}, () => { throw new Error('not asked') })
  const taken = (method, url) => { let took = false; heard.fetch({ request: { method, url, mode: 'cors' }, respondWith() { took = true } }); return took }
  assert.equal(taken('GET', 'https://example.test/ws'), false)
  assert.equal(taken('POST', 'https://example.test/anything'), false)
  assert.equal(taken('GET', 'https://other.test/assets/x.js'), false)
})

test('with no connection the kept copy answers, and a fresh answer is kept for next time', async () => {
  const code = await readFile(at('public/sw.js'), 'utf8')
  const heard = {}, store = new Map()
  const kept = { match: async (r) => store.get(r.url), put: async (r, v) => { store.set(r.url, v) } }
  let online = true
  const fetch = async (r) => { if (!online) throw new TypeError('offline'); return { ok: true, type: 'basic', from: 'net', url: r.url, clone() { return { ...this, from: 'kept' } } } }
  const self = { location: { origin: 'https://example.test' }, addEventListener: (kind, f) => { heard[kind] = f }, skipWaiting() {}, clients: { claim() {} } }
  new Function('self', 'caches', 'fetch', code)(self, { open: async () => kept }, fetch)
  const ask = (url) => new Promise((done, fail) => heard.fetch({ request: { method: 'GET', url, mode: 'navigate' }, respondWith: (p) => p.then(done, fail) }))
  assert.equal((await ask('https://example.test/index.html')).from, 'net')
  online = false
  assert.equal((await ask('https://example.test/index.html')).from, 'kept')
  await assert.rejects(ask('https://example.test/never-seen.html'))
  // A file with a fingerprint in its name never changes, so the kept one is used even when online.
  online = true
  await ask('https://example.test/assets/a-123.js')
  online = false
  assert.equal((await ask('https://example.test/assets/a-123.js')).from, 'kept')
})

test('the server sends the app card and its pictures as what they are', async () => {
  const code = await readFile(at('server/index.mjs'), 'utf8')
  assert.match(code, /'\.webmanifest': 'application\/manifest\+json'/)
  assert.match(code, /'\.png': 'image\/png'/)
})

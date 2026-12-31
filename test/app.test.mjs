import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bridge } from '../src/app/bridge.js'
import { baseAddress, samePage, pageHost } from '../mobile/lib/address.js'
import { question, passes } from '../mobile/lib/gate.js'
import { message, put, hear, start, missed, kept } from '../mobile/lib/pages.js'
import { speak } from '../src/shared/face.js'

// A page as the app shows it: its own storage, and the app listening.
class FakeStorage {
  #map = new Map()
  get length() { return this.#map.size }
  key(i) { return [...this.#map.keys()][i] ?? null }
  getItem(k) { return this.#map.get(String(k)) ?? null }
  setItem(k, v) { if (this.full) throw new Error('full'); this.#map.set(String(k), String(v)) }
  removeItem(k) { this.#map.delete(String(k)) }
}
function page({ saved = {}, had = {}, object } = {}) {
  const told = [], events = []
  const localStorage = new FakeStorage(), sessionStorage = new FakeStorage()
  for (const [k, v] of Object.entries(had)) localStorage.setItem(k, v)
  const w = {
    localStorage, sessionStorage, navigator: { locks: {} }, MYVERSE_SAVED: saved,
    ReactNativeWebView: { postMessage: (s) => told.push(JSON.parse(s)), ...(object ? { injectedObjectJson: () => JSON.stringify(object) } : {}) },
    StorageEvent: class { constructor(type, init) { Object.assign(this, { type }, init) } },
    dispatchEvent: (e) => events.push(e),
  }
  return { w, told, events }
}
// Each fake page has its own storage class in real life; here they share one, so put it back after each test.
const { setItem, removeItem } = FakeStorage.prototype
const tidy = () => Object.assign(FakeStorage.prototype, { setItem, removeItem })

test('a browser page has no bridge', () => {
  assert.equal(bridge({ localStorage: new FakeStorage(), navigator: {} }), false)
})

test('the adventure the app kept is put in place, and what only the page has is sent on', (t) => {
  t.after(tidy)
  const { w, told } = page({ saved: { 'myverse-v1': '{"a":1}' }, had: { 'myverse-v1': '{"old":1}', 'myverse-quality': '2', other: 'x' } })
  assert.equal(bridge(w), true)
  assert.equal(w.localStorage.getItem('myverse-v1'), '{"a":1}')
  assert.deepEqual(told, [{ t: 'save', k: 'myverse-quality', v: '2' }, { t: 'ready' }])
  assert.equal(bridge(w), false, 'only once per page')
})

test('every save and removal of the game is told to the app, and nothing else', (t) => {
  t.after(tidy)
  const { w, told } = page()
  bridge(w)
  told.length = 0
  w.localStorage.setItem('myverse-v1', 'one')
  w.localStorage.removeItem('myverse-v1')
  w.localStorage.setItem('something-else', 'x')
  w.sessionStorage.setItem('myverse-kept', 'y')
  assert.deepEqual(told, [{ t: 'save', k: 'myverse-v1', v: 'one' }, { t: 'save', k: 'myverse-v1', v: null }])
})

test('a save the page could not make is not told as made', (t) => {
  t.after(tidy)
  const { w, told } = page()
  bridge(w)
  told.length = 0
  w.localStorage.full = true
  assert.throws(() => w.localStorage.setItem('myverse-v1', 'one'))
  assert.deepEqual(told, [])
})

test('the kept adventure that comes with the page is used first', (t) => {
  t.after(tidy)
  const { w, told } = page({ saved: { 'myverse-v1': 'older way' }, object: { saved: { 'myverse-v1': 'with the page' } } })
  bridge(w)
  assert.equal(w.localStorage.getItem('myverse-v1'), 'with the page')
  assert.deepEqual(told, [{ t: 'ready' }])
})

test('a page the kept adventure did not reach sends nothing to the app, and asks to start again', (t) => {
  t.after(tidy)
  const { w, told } = page({ saved: null, had: { 'myverse-v1': 'stale' } })
  delete w.MYVERSE_SAVED
  bridge(w)
  w.localStorage.setItem('myverse-v1', 'built on stale')
  w.localStorage.removeItem('myverse-quality')
  assert.deepEqual(told, [{ t: 'norestore' }])
})

test('a page too full to take the kept adventure sends nothing to the app either', (t) => {
  t.after(tidy)
  const { w, told } = page({ saved: { 'myverse-v1': 'newer' }, had: { 'myverse-v1': 'stale' } })
  w.localStorage.full = true
  bridge(w)
  w.localStorage.full = false
  w.localStorage.setItem('myverse-v1', 'built on stale')
  assert.deepEqual(told, [{ t: 'norestore' }])
})

test('a save the app could not keep stays the page\'s, and is sent again at the next start', (t) => {
  t.after(tidy)
  const first = page()
  bridge(first.w)
  first.w.localStorage.setItem('myverse-v1', 'new')
  first.w.myverseApp.missed('myverse-v1')
  first.told.length = 0
  first.w.localStorage.setItem('myverse-v1', 'newer')
  assert.deepEqual(first.told, [{ t: 'save', k: 'myverse-v1', v: 'newer' }], 'the note itself is not sent to the app')
  tidy()
  // The app starts again with its old copy.
  const had = Object.fromEntries(['myverse-v1', 'myverse-app-missed'].map((k) => [k, first.w.localStorage.getItem(k)]))
  const next = page({ saved: { 'myverse-v1': 'old' }, had })
  bridge(next.w)
  assert.equal(next.w.localStorage.getItem('myverse-v1'), 'newer')
  assert.deepEqual(next.told, [{ t: 'save', k: 'myverse-v1', v: 'newer' }, { t: 'ready' }])
  next.w.myverseApp.kept('myverse-v1')
  assert.equal(next.w.localStorage.getItem('myverse-app-missed'), null)
  tidy()
  // A removal the app missed is sent again too.
  const gone = page({ saved: { 'myverse-v1': 'old' }, had: { 'myverse-app-missed': '["myverse-v1"]' } })
  bridge(gone.w)
  assert.deepEqual(gone.told, [{ t: 'save', k: 'myverse-v1', v: null }, { t: 'ready' }])
})

test('what the other page saved is put in place without telling the app again', (t) => {
  t.after(tidy)
  const { w, told, events } = page()
  bridge(w)
  told.length = 0
  w.myverseApp.put('myverse-v1', 'theirs')
  assert.equal(w.localStorage.getItem('myverse-v1'), 'theirs')
  w.myverseApp.put('myverse-v1', null)
  assert.equal(w.localStorage.getItem('myverse-v1'), null)
  assert.deepEqual(told, [])
  assert.deepEqual(events.map((e) => [e.type, e.key, e.newValue]), [['storage', 'myverse-v1', 'theirs'], ['storage', 'myverse-v1', null]])
})

test('the two pages talk through the app', (t) => {
  t.after(tidy)
  const { w, told } = page()
  bridge(w)
  told.length = 0
  assert.equal(w.navigator.locks, undefined, 'each page saves as a tab without locks does')
  const a = new w.BroadcastChannel('myverse-v1'), b = new w.BroadcastChannel('other'), got = []
  a.onmessage = (e) => got.push(e.data)
  b.onmessage = () => got.push('wrong channel')
  a.postMessage({ t: 'state', n: 1 })
  assert.deepEqual(told, [{ t: 'cast', name: 'myverse-v1', data: { t: 'state', n: 1 } }])
  w.myverseApp.hear('myverse-v1', { t: 'saved' })
  assert.deepEqual(got, [{ t: 'saved' }])
  a.close()
  w.myverseApp.hear('myverse-v1', { t: 'saved' })
  a.postMessage('late')
  assert.equal(got.length, 1)
  assert.equal(told.length, 1)
})

test('in the app Nova speaks with the device voice', (t) => {
  const told = []
  globalThis.ReactNativeWebView = { postMessage: (s) => told.push(JSON.parse(s)) }
  t.after(() => { delete globalThis.ReactNativeWebView })
  speak('Hello!')
  speak('')
  assert.deepEqual(told, [{ t: 'say', text: 'Hello!' }, { t: 'say', text: '' }])
})

test('only home-network addresses are taken for the base station', () => {
  assert.equal(baseAddress('192.168.1.20:8080'), '192.168.1.20:8080')
  assert.equal(baseAddress(' http://10.0.0.7/ '), '10.0.0.7:8080')
  assert.equal(baseAddress('nova.local:80'), 'nova.local:80')
  assert.equal(baseAddress(baseAddress('nova.local:80')), 'nova.local:80', 'read back from storage, the port is still 80')
  assert.equal(pageHost('nova.local:80'), 'nova.local', 'the device leaves the usual port off a link, so the app does too')
  assert.equal(pageHost('nova.local:8080'), 'nova.local:8080')
  assert.equal(baseAddress('0xbeef.local'), '0xbeef.local:8080')
  assert.equal(baseAddress('172.31.255.1:9000'), '172.31.255.1:9000')
  assert.equal(baseAddress('Nova.local'), 'nova.local:8080')
  assert.equal(baseAddress('raspberrypi:8080'), 'raspberrypi:8080')
  assert.equal(baseAddress('nova.home.arpa:81'), 'nova.home.arpa:81')
  for (const bad of ['', null, '8.8.8.8', '172.32.0.1', '192.169.1.1', '1.2.3', '256.1.1.1', '010.0.0.1', 'example.com', 'nova.local.example.com', 'https://192.168.1.2', '192.168.1.2/path', '192.168.1.2:0', '192.168.1.2:70000', 'a b', '12345', 'user@192.168.1.2', '-nova.local', '[::1]', '0x08080808', '0x08080808:8080', '0x0a000001', '0x'])
    assert.equal(baseAddress(bad), null, String(bad))
})

test('the app tells its stored pages apart by file name, and others by their whole address', () => {
  assert.equal(samePage('file:///private/var/x/game.html', 'file:///var/x/game.html'), true)
  assert.equal(samePage('file:///var/x/game.html#top', 'file:///var/x/game.html'), true)
  assert.equal(samePage('file:///var/x/companion.html', 'file:///var/x/game.html'), false)
  assert.equal(samePage('file:///var/x/', 'file:///var/y/'), false)
  assert.equal(samePage('http://192.168.1.20:8080/', 'http://192.168.1.20:8080/'), true)
  assert.equal(samePage('http://192.168.1.20:8080/companion.html', 'http://192.168.1.20:8080/'), false)
  assert.equal(samePage('http://evil.example/game.html', 'file:///var/x/game.html'), false)
  assert.equal(samePage('https://example.com/', undefined), false)
})

test('the grown-up check asks a two-step sum and takes only the right number', () => {
  for (const r of [0, 0.5, 0.999]) {
    const q = question(() => r), [a, b] = q.words.split(' × ').map(Number)
    assert.ok(a >= 12 && a <= 19 && b >= 6 && b <= 9)
    assert.equal(q.answer, a * b)
    assert.equal(passes(q, ` ${q.answer} `), true)
    for (const no of ['', 'abc', q.answer + 1, `${q.answer}.0`, `0x${q.answer.toString(16)}`]) assert.equal(passes(q, no), false, String(no))
  }
})

test('the app takes only the messages it knows, and no saves from a base station page', () => {
  assert.deepEqual(message('{"t":"save","k":"myverse-v1","v":"x","more":1}'), { t: 'save', k: 'myverse-v1', v: 'x' })
  assert.deepEqual(message('{"t":"save","k":"myverse-v1","v":null}'), { t: 'save', k: 'myverse-v1', v: null })
  assert.equal(message('{"t":"save","k":"app-base","v":"evil.example"}'), null)
  assert.equal(message('{"t":"save","k":"myverse-v1","v":5}'), null)
  assert.equal(message('{"t":"save","k":"myverse-v1","v":"x"}', { remote: true }), null)
  assert.equal(message('{"t":"cast","name":"myverse-v1","data":1}', { remote: true }), null)
  assert.deepEqual(message('{"t":"cast","name":"myverse-v1","data":{"a":1}}'), { t: 'cast', name: 'myverse-v1', data: { a: 1 } })
  assert.deepEqual(message('{"t":"say","text":"hi"}', { remote: true }), { t: 'say', text: 'hi' })
  assert.equal(message(JSON.stringify({ t: 'say', text: 'a'.repeat(2000) })).text.length, 600)
  assert.deepEqual(message('{"t":"grownups"}'), { t: 'grownups' })
  assert.deepEqual(message('{"t":"ready","x":1}'), { t: 'ready' })
  assert.deepEqual(message('{"t":"norestore"}'), { t: 'norestore' })
  assert.equal(message('{"t":"ready"}', { remote: true }), null)
  for (const bad of ['', 'null', '5', '{"t":"other"}', '{"t":"say"}', 'not json']) assert.equal(message(bad), null, bad)
})

test('what the app says to a page goes in as data, never as script', () => {
  const nasty = '");alert(1);//\u2028</script>'
  const seen = []
  const window = { myverseApp: { put: (...a) => seen.push(a), hear: (...a) => seen.push(a), missed: (...a) => seen.push(['missed', ...a]), kept: (...a) => seen.push(['kept', ...a]) } }
  const run = (code) => new Function('window', code)(window)
  run(put('myverse-v1', nasty)); run(hear('myverse-v1', { text: nasty })); run(put('myverse-v1', null))
  assert.deepEqual(seen, [['myverse-v1', nasty], ['myverse-v1', { text: nasty }], ['myverse-v1', null]])
  run(missed(nasty)); run(kept(nasty))
  assert.deepEqual(seen.slice(3), [['missed', nasty], ['kept', nasty]])
  seen.length = 3
  run(start({ 'myverse-v1': nasty }))
  assert.deepEqual(window.MYVERSE_SAVED, { 'myverse-v1': nasty })
  assert.ok(!start({ k: '\u2028\u2029' }).includes('\u2028') && !start({ k: '\u2028\u2029' }).includes('\u2029'))
  new Function('window', put('k', 'v'))({}) // a page with no bridge: nothing happens
})

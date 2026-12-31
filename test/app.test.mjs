import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bridge } from '../src/app/bridge.js'
import { baseAddress, samePage } from '../mobile/lib/address.js'
import { question, passes } from '../mobile/lib/gate.js'
import { message, put, hear, start } from '../mobile/lib/pages.js'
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
function page({ saved, had = {} } = {}) {
  const told = [], events = []
  const localStorage = new FakeStorage(), sessionStorage = new FakeStorage()
  for (const [k, v] of Object.entries(had)) localStorage.setItem(k, v)
  const w = {
    localStorage, sessionStorage, navigator: { locks: {} }, MYVERSE_SAVED: saved,
    ReactNativeWebView: { postMessage: (s) => told.push(JSON.parse(s)) },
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
  assert.deepEqual(told, [{ t: 'save', k: 'myverse-quality', v: '2' }])
  assert.equal(bridge(w), false, 'only once per page')
})

test('every save and removal of the game is told to the app, and nothing else', (t) => {
  t.after(tidy)
  const { w, told } = page()
  bridge(w)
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
  w.localStorage.full = true
  assert.throws(() => w.localStorage.setItem('myverse-v1', 'one'))
  assert.deepEqual(told, [])
})

test('what the other page saved is put in place without telling the app again', (t) => {
  t.after(tidy)
  const { w, told, events } = page()
  bridge(w)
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
  assert.equal(baseAddress('172.31.255.1:9000'), '172.31.255.1:9000')
  assert.equal(baseAddress('Nova.local'), 'nova.local:8080')
  assert.equal(baseAddress('raspberrypi:8080'), 'raspberrypi:8080')
  assert.equal(baseAddress('nova.home.arpa:81'), 'nova.home.arpa:81')
  for (const bad of ['', null, '8.8.8.8', '172.32.0.1', '192.169.1.1', '1.2.3', '256.1.1.1', '010.0.0.1', 'example.com', 'nova.local.example.com', 'https://192.168.1.2', '192.168.1.2/path', '192.168.1.2:0', '192.168.1.2:70000', 'a b', '12345', 'user@192.168.1.2', '-nova.local', '[::1]'])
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
  for (const bad of ['', 'null', '5', '{"t":"other"}', '{"t":"say"}', 'not json']) assert.equal(message(bad), null, bad)
})

test('what the app says to a page goes in as data, never as script', () => {
  const nasty = '");alert(1);//\u2028</script>'
  const seen = []
  const window = { myverseApp: { put: (...a) => seen.push(a), hear: (...a) => seen.push(a) } }
  const run = (code) => new Function('window', code)(window)
  run(put('myverse-v1', nasty)); run(hear('myverse-v1', { text: nasty })); run(put('myverse-v1', null))
  assert.deepEqual(seen, [['myverse-v1', nasty], ['myverse-v1', { text: nasty }], ['myverse-v1', null]])
  run(start({ 'myverse-v1': nasty }))
  assert.deepEqual(window.MYVERSE_SAVED, { 'myverse-v1': nasty })
  assert.ok(!start({ k: '\u2028\u2029' }).includes('\u2028') && !start({ k: '\u2028\u2029' }).includes('\u2029'))
  new Function('window', put('k', 'v'))({}) // a page with no bridge: nothing happens
})

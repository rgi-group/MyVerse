// What the app says to a page, written as the script the page runs. Everything goes in as data.
const call = (name, ...args) => `window.myverseApp&&window.myverseApp.${name}(${args.map((a) => JSON.stringify(a)).join(',')});true;`
export const put = (key, value) => call('put', key, value)
export const hear = (name, data) => call('hear', name, data)
export const missed = (key) => call('missed', key)
export const kept = (key) => call('kept', key)
// Runs before the page's own scripts: the adventure the app has kept.
// A page can end a script early with these two characters, so they are written another way.
export const start = (saved) => `window.MYVERSE_SAVED=${JSON.stringify(saved).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')};true;`

const OURS = /^myverse-/
// A page's message, checked. Pages from a base station keep their adventure there, so they may not save here.
export function message(text, { remote = false } = {}) {
  let m
  try { m = JSON.parse(text) } catch { return null }
  if (!m || typeof m !== 'object') return null
  if (m.t === 'say') return typeof m.text === 'string' ? { t: 'say', text: m.text.slice(0, 600) } : null
  if (m.t === 'grownups') return { t: 'grownups' }
  if (remote) return null
  if (m.t === 'ready' || m.t === 'norestore') return { t: m.t }
  if (m.t === 'save') return typeof m.k === 'string' && OURS.test(m.k) && (m.v === null || typeof m.v === 'string') ? { t: 'save', k: m.k, v: m.v } : null
  if (m.t === 'cast') return typeof m.name === 'string' && OURS.test(m.name) ? { t: 'cast', name: m.name, data: m.data } : null
  return null
}

// The base station is the small computer inside Nova's home that the robot talks to. The app only
// ever goes to an address on the home network: a private number address, or a plain or home-network name.
const HOME_NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.(local|lan|home|home\.arpa|internal))?$/
const privateNumber = (h) => {
  const p = h.split('.')
  if (p.length !== 4 || p.some((n) => !/^(0|[1-9]\d{0,2})$/.test(n) || +n > 255)) return false
  const [a, b] = p.map(Number)
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}
// Gives 'host:port', or null when the text is not a home-network address.
export function baseAddress(text) {
  const m = /^(?:http:\/\/)?([^/:\s]+)(?::(\d{1,5}))?\/?$/.exec(String(text ?? '').trim().toLowerCase())
  if (!m) return null
  const host = m[1], port = m[2] === undefined ? 8080 : +m[2]
  if (port < 1 || port > 65535) return null
  // A name made of digits alone, or written like a hexadecimal number, is read as a number address.
  if (/^[\d.]+$/.test(host) ? !privateNumber(host) : !HOME_NAME.test(host) || /^(\d+|0x[\da-f]*)$/.test(host)) return null
  return `${host}:${port}`
}
// The address as it stands in a page's link. The usual web port is left off there, as the device
// leaves it off when it names the page.
export const pageHost = (base) => base.replace(/:80$/, '')
// Whether two addresses are the same page. A device can name one stored file in two ways
// (with and without a leading folder), so stored pages are told apart by their file name.
const leaf = (u) => (u.startsWith('file://') ? u.slice(u.lastIndexOf('/') + 1) : null)
export function samePage(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const x = a.split('#')[0], y = b.split('#')[0]
  return x === y || (leaf(x) !== null && leaf(x) !== '' && leaf(x) === leaf(y))
}

// Keeps the game's own files on the phone or tablet, so it opens without a connection.
// New files are always asked for first; the kept copy is only for when nothing answers.
// Files with a fingerprint in their name never change, so those come from the kept copy at once.
const MINE = 'myverse-', KEPT = MINE + '1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // Only this game's own old copies go. Another app at the same address keeps its files.
  for (const name of await caches.keys()) if (name.startsWith(MINE) && name !== KEPT) await caches.delete(name)
  await self.clients.claim()
})()))
// The page was loaded before this file could listen, so it sends a list of what it loaded.
// Those are kept now, and the very next visit works with no connection.
self.addEventListener('message', (e) => {
  const list = e.data?.keep
  if (!Array.isArray(list)) return
  e.waitUntil((async () => {
    const kept = await caches.open(KEPT)
    const todo = list.slice(0, 200)
    for (let i = 0; i < todo.length && i < 400; i++) {
      try {
        const url = new URL(todo[i], self.location.href)
        if (url.origin !== self.location.origin || /\/ws$/.test(url.pathname)) continue
        let have = await kept.match(url.href)
        if (!have) {
          const got = await fetch(url.href)
          if (!got.ok || got.type !== 'basic') continue
          have = got.clone()
          await kept.put(url.href, got)
        }
        // A page names its own script and style files. Those are kept with it. A page kept on an
        // earlier visit is read again too, so a file that failed then is fetched now.
        if (/\/$|\.html$/.test(url.pathname)) for (const m of (await have.clone().text()).matchAll(/(?:src|href)="([^"#?]+\.(?:js|css))"/g)) todo.push(new URL(m[1], url.href).href)
      } catch { /* one file that cannot be fetched does not stop the rest */ }
    }
  })())
})
self.addEventListener('fetch', (e) => {
  const ask = e.request, url = new URL(ask.url)
  if (ask.method !== 'GET' || url.origin !== self.location.origin || /\/ws$/.test(url.pathname)) return
  e.respondWith((async () => {
    const kept = await caches.open(KEPT)
    if (/\/assets\//.test(url.pathname)) { const hit = await kept.match(ask); if (hit) return hit }
    try {
      const got = await fetch(ask)
      if (got.ok && got.type === 'basic') kept.put(ask, got.clone()).catch(() => {})
      return got
    } catch (err) {
      const hit = await kept.match(ask, { ignoreSearch: ask.mode === 'navigate' })
      if (hit) return hit
      throw err
    }
  })())
})

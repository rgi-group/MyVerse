// Keeps the game's own files on the phone or tablet, so it opens without a connection.
// New files are always asked for first; the kept copy is only for when nothing answers.
// Files with a fingerprint in their name never change, so those come from the kept copy at once.
const KEPT = 'myverse-1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name !== KEPT) await caches.delete(name)
  await self.clients.claim()
})()))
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

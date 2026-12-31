// Where the star map and the planet pictures come from. On the web they sit next to the page.
// The phone and tablet app swaps this file for one that carries them inside the page itself.
export const file = (path) => `./${path}`
export const read = async (path) => {
  const r = await fetch(file(path))
  if (!r.ok) throw new Error(`${path}: ${r.status}`)
  return r
}

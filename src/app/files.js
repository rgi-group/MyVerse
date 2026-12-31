// The app's copy of shared/files.js: everything is carried inside the page, so the app works
// with no network and asks its device for no other file.
import meta from '../../public/data/meta.json?raw'
import named from '../../public/data/named.json?raw'
import stars from '../../public/data/stars.bin?inline'

const pictures = import.meta.glob('../../public/planets/*.webp', { eager: true, query: '?inline', import: 'default' })
const text = { 'data/meta.json': meta, 'data/named.json': named }
const bytes = (dataUrl) => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0))

export const file = (path) => pictures[`../../public/${path}`] ?? `./${path}`
export const read = async (path) => {
  if (path in text) return new Response(text[path])
  if (path === 'data/stars.bin') return new Response(bytes(stars))
  throw new Error(`${path}: not in the app`)
}

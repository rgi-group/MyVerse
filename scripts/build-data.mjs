// Builds public/data from the real catalogs:
//   HYG 4.1 (Hipparcos + Yale + Gliese stars) and the Open Exoplanet Catalogue.
// Usage: npm run data            downloads the catalogs
//        npm run data -- <dir>   uses <dir>/hyg.csv and <dir>/oec.csv
import { readFile, writeFile, mkdir } from 'node:fs/promises'

const SOURCES = {
  'hyg.csv': 'https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv',
  'oec.csv': 'https://raw.githubusercontent.com/OpenExoplanetCatalogue/oec_tables/master/comma_separated/open_exoplanet_catalogue.txt',
}
const dir = process.argv[2]
async function load(name) {
  if (dir) return readFile(`${dir}/${name}`, 'utf8')
  const res = await fetch(SOURCES[name])
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  return res.text()
}

function parse(text) {
  const rows = text.split('\n').map((l) => l.trim()).filter(Boolean).map((line) =>
    [...line.matchAll(/("([^"]*)"|[^,]*)(,|$)/g)].map((m) => m[2] ?? m[1]))
  const head = rows[0].map((h) => h.replace('#', '').trim())
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}
const num = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : +v)
const round = (v, d = 3) => (v == null ? null : +v.toPrecision(d))
const RAD = Math.PI / 180

// Equatorial J2000 -> galactic, with the galaxy's disc lying flat (y is up) and its centre at +x.
export function toGalactic(x, y, z) {
  const gx = -0.0548755604 * x - 0.8734370902 * y - 0.4838350155 * z
  const gy = 0.4941094279 * x - 0.44482963 * y + 0.7469822445 * z
  const gz = -0.867666149 * x - 0.1980763734 * y + 0.4559837762 * z
  return [gx, gz, -gy]
}
const sexagesimal = (s) => {
  const [d, m = 0, sec = 0] = s.replace('+', '').split(/\s+/).map(Number)
  return (s.startsWith('-') ? -1 : 1) * (Math.abs(d) + m / 60 + sec / 3600)
}
// Ballesteros' formula inverted numerically: star temperature -> B-V colour.
function colourIndex(t) {
  let lo = -0.4, hi = 2.5
  for (let i = 0; i < 30; i++) {
    const c = (lo + hi) / 2
    const temp = 4600 * (1 / (0.92 * c + 1.7) + 1 / (0.92 * c + 0.62))
    if (temp > t) lo = c
    else hi = c
  }
  return lo
}

// The catalog lists some planets under an older name for their star, which would split one
// system in two, and three planets twice. Matching by position instead would wrongly join
// real pairs of stars such as XO-2N and XO-2S.
const RENAMED = {
  'EPIC 201912552 b': 'K2-18 b', 'KOI-314 b': 'Kepler-138 c', 'KOI-314 c': 'Kepler-138 d', 'PH3 c': 'Kepler-289 d', 'KOI-1474 b': 'Kepler-419 b',
  'KMT-2021-BLG-1303L b': 'KMT-2021-BLG-1303 b', 'KMT-2021-BLG-1554L b': 'KMT-2021-BLG-1554 b', 'MOA-2020-BLG-135L b': 'MOA-2020-BLG-135 b',
}

const [hyg, oec] = (await Promise.all([load('hyg.csv'), load('oec.csv')])).map(parse)

// HYG marks stars with no usable distance as 100000 pc. They cannot be placed, so they are left out.
const stars = hyg.filter((s) => +s.dist < 100000).map((s) => {
  const label = s.proper || (s.hip ? `HIP ${s.hip}` : s.gl || `HYG ${s.id}`)
  return { label, eq: [+s.x, +s.y, +s.z], dist: +s.dist, mag: +s.absmag, ci: num(s.ci) ?? 0.8, hip: num(s.hip) ?? -s.id, hd: s.hd, hipId: s.hip, gl: s.gl, named: !!s.proper, planets: [] }
})
const byName = new Map()
for (const s of stars) for (const k of [s.label, s.hd && `HD ${s.hd}`, s.hipId && `HIP ${s.hipId}`, s.gl && s.gl.replace(/^Gl\s*/, 'Gliese ')]) if (k && !byName.has(k)) byName.set(k, s)
const cells = new Map()
const cellKey = (d) => d.map((v) => Math.round(v * 50)).join()
for (const s of stars) {
  if (!s.dist) continue
  const k = cellKey(s.eq.map((v) => v / s.dist))
  cells.has(k) ? cells.get(k).push(s) : cells.set(k, [s])
}
function nearest(dir, dist) {
  // Nearby stars drift noticeably between catalog epochs, so they get a wider search.
  let best = null, bestDot = Math.cos((dist < 100 ? 0.06 : 0.02) * RAD)
  const c = dir.map((v) => Math.round(v * 50))
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++)
    for (const s of cells.get([c[0] + i, c[1] + j, c[2] + k].join()) ?? []) {
      // Divide by the vector's own length: HYG's x,y,z and dist columns disagree slightly.
      const dot = (s.eq[0] * dir[0] + s.eq[1] * dir[1] + s.eq[2] * dir[2]) / Math.hypot(...s.eq)
      if (dot > bestDot && Math.abs(s.dist - dist) < 0.25 * dist) { best = s; bestDot = dot }
    }
  return best
}

const hosts = new Map()
const seen = new Set()
let skipped = 0
for (const p of oec) {
  if (!p.list?.includes('Confirmed planets') || p.list.includes('Solar System')) continue
  const dist = num(p.system_distance)
  if (!dist || !p.system_rightascension) { skipped++; continue }
  p.name = RENAMED[p.name] ?? p.name
  if (seen.has(p.name)) continue
  seen.add(p.name)
  const host = p.name.replace(/\s+(b|c|d|e|f|g|h|i|j)$/, '')
  if (host === p.name) continue // free-floating, no star to visit
  if (!hosts.has(host)) {
    const ra = sexagesimal(p.system_rightascension) * 15 * RAD, dec = sexagesimal(p.system_declination) * RAD
    const d = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)]
    let s = byName.get(host) ?? nearest(d, dist)
    if (!s) {
      const t = num(p.hoststar_temperature) ?? 5000, r = num(p.hoststar_radius) ?? 0.8
      // Brightness estimated from the star's size and temperature.
      const mag = 4.74 - 2.5 * Math.log10(r * r * (t / 5772) ** 4)
      s = { label: host, eq: d.map((v) => v * dist), dist, mag, ci: colourIndex(t), hip: 0, planets: [] }
      stars.push(s)
    } else if (!s.named) s.label = host
    s.named = true
    hosts.set(host, s)
  }
  const mj = num(p.mass), rj = num(p.radius)
  hosts.get(host).planets.push([p.name, round(rj && rj * 11.209), round(mj && mj * 317.83), round(num(p.period), 4), round(num(p.semimajoraxis)), round(num(p.temperature)), num(p.discoveryyear)])
}

stars.sort((a, b) => (b.label === 'Sol') - (a.label === 'Sol') || !!b.named - !!a.named || a.dist - b.dist)
// The game uses the name as the star's identity, so each must be different.
const labels = new Set()
for (const s of stars) {
  if (labels.has(s.label)) s.label += s.hip > 0 ? ` (HIP ${s.hip})` : ` (HYG ${-s.hip})`
  labels.add(s.label)
}
const cols = 6
const bin = new Float32Array(stars.length * cols)
stars.forEach((s, i) => bin.set([...(s.dist ? toGalactic(...s.eq) : [0, 0, 0]), s.mag, s.ci, s.hip], i * cols))
const named = stars.filter((s) => s.named).map((s) => (s.planets.length ? { name: s.label, planets: s.planets } : { name: s.label }))
await mkdir('public/data', { recursive: true })
await writeFile('public/data/stars.bin', Buffer.from(bin.buffer))
await writeFile('public/data/named.json', '[\n' + named.map((n) => JSON.stringify(n)).join(',\n') + '\n]\n')
const planets = named.reduce((n, s) => n + (s.planets?.length ?? 0), 0)
await writeFile('public/data/meta.json', JSON.stringify({ stars: stars.length, planets, planetSystems: hosts.size, planetsWithoutDistance: skipped }) + '\n')
console.log(await readFile('public/data/meta.json', 'utf8'))

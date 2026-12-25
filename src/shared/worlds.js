import { rng, clamp } from './rng.js'

// NASA/JPL "Approximate Positions of the Planets" elements (J2000, valid 1800-2050).
// a (AU), e, mean longitude L, longitude of perihelion w, inclination i, node n (deg);
// dL and dw are degrees per century. Used to place the planets where they are today.
const SOLAR = [
  ['Mercury', 0.383, 0.055, 440, 'rock', 0.38709927, 0.20563593, 252.2503235, 77.45779628, 7.00497902, 48.33076593, 149472.67411175, 0.16047689, 88],
  ['Venus', 0.949, 0.815, 737, 'venus', 0.72333566, 0.00677672, 181.9790995, 131.60246718, 3.39467605, 76.67984255, 58517.81538729, 0.00268329, 224.7],
  ['Earth', 1, 1, 288, 'temperate', 1.00000261, 0.01671123, 100.46457166, 102.93768193, 0, 0, 35999.37244981, 0.32327364, 365.25],
  ['Mars', 0.532, 0.107, 210, 'mars', 1.52371034, 0.0933941, -4.55343205, -23.94362959, 1.84969142, 49.55953891, 19140.30268499, 0.44441088, 687],
  ['Jupiter', 11.21, 317.8, 165, 'gas', 5.202887, 0.04838624, 34.39644051, 14.72847983, 1.30439695, 100.47390909, 3034.74612775, 0.21252668, 4331],
  ['Saturn', 9.45, 95.2, 134, 'gas', 9.53667594, 0.05386179, 49.95424423, 92.59887831, 2.48599187, 113.66242448, 1222.49362201, -0.41897216, 10747],
  ['Uranus', 4.01, 14.5, 76, 'icegiant', 19.18916464, 0.04725744, 313.23810451, 170.9542763, 0.77263783, 74.01692503, 428.48202785, 0.40805281, 30589],
  ['Neptune', 3.88, 17.1, 72, 'icegiant', 30.06992276, 0.00859048, -55.12002969, 44.96476227, 1.77004347, 131.78422574, 218.45945325, -0.32241464, 59800],
]
// Moons to land on: name, radius and mass in Earths, temperature in kelvin, kind, days to go around its planet.
const MOONS = {
  Earth: [['Moon', 0.273, 0.0123, 250, 'rock', 27.3]],
  Jupiter: [['Io', 0.286, 0.015, 110, 'lava', 1.77], ['Europa', 0.245, 0.008, 102, 'ice', 3.55]],
  Saturn: [['Titan', 0.404, 0.0225, 94, 'titan', 15.9]],
}
const RAD = Math.PI / 180

export function heliocentric(el, date) {
  const T = (date.getTime() / 86400000 + 2440587.5 - 2451545) / 36525
  const peri = el.w + el.dw * T
  const M = (((el.L + el.dL * T - peri) % 360) + 360) % 360 * RAD
  let E = M
  for (let i = 0; i < 8; i++) E -= (E - el.e * Math.sin(E) - M) / (1 - el.e * Math.cos(E))
  const px = Math.cos(E) - el.e
  const py = Math.sqrt(1 - el.e ** 2) * Math.sin(E)
  const o = (peri - el.n) * RAD, n = el.n * RAD, i = el.i * RAD
  const u = px * Math.cos(o) - py * Math.sin(o)
  const v = px * Math.sin(o) + py * Math.cos(o)
  return {
    x: el.a * (Math.cos(n) * u - Math.sin(n) * Math.cos(i) * v),
    y: el.a * (Math.sin(n) * u + Math.cos(n) * Math.cos(i) * v),
    z: el.a * Math.sin(i) * v,
  }
}

export function classify(radius, tempK) {
  if (radius > 6) return 'gas'
  if (radius > 2.2) return 'icegiant'
  if (tempK > 1000) return 'lava'
  if (tempK > 330) return 'desert'
  if (tempK > 235) return 'temperate'
  return 'ice'
}

export const TYPE_LABEL = {
  gas: 'Gas giant', icegiant: 'Ice giant', lava: 'Lava world', desert: 'Hot desert world', temperate: 'Mild world',
  ice: 'Frozen world', rock: 'Rocky world', mars: 'Cold desert world', venus: 'Cloudy oven world', titan: 'Hazy moon',
}

const finish = (p) => ({ ...p, gravity: p.gravity ?? clamp(p.mass / p.radius ** 2, 0.05, 6) })

export function solarPlanets(date = new Date()) {
  return SOLAR.map(([name, radius, mass, temp, type, a, e, L, w, i, n, dL, dw, period]) => {
    const pos = heliocentric({ a, e, L, w, i, n, dL, dw }, date)
    const moons = (MOONS[name] ?? []).map(([moon, r, m, t, kind, days]) => finish({ id: `sol:${moon}`, name: moon === 'Moon' ? 'The Moon' : moon, real: true, radius: r, mass: m, temp: t, type: kind, period: days, moonOf: name }))
    return finish({ id: `sol:${name}`, name, real: true, radius, mass, temp, type, a, period, angle: Math.atan2(pos.y, pos.x), rings: name === 'Saturn', moons })
  })
}

const massToRadius = (m) => (m < 2 ? m ** 0.28 : m < 130 ? 0.81 * m ** 0.59 : 12)
const radiusToMass = (r) => (r < 1.2 ? r ** 3.6 : r < 11 ? (r / 0.81) ** 1.7 : 318)

// rows: [name, radius, mass, periodDays, semiMajorAU, equilibriumTempK, discoveryYear], any may be null
export function exoPlanets(rows, star) {
  return rows.map(([name, radius, mass, period, a, temp, year]) => {
    const guessed = []
    if (radius == null) { radius = mass == null ? 1.5 : massToRadius(mass); guessed.push('size') }
    if (mass == null) { mass = radiusToMass(radius); guessed.push('mass') }
    if (a == null) { a = period ? (period / 365.25) ** (2 / 3) : 1; guessed.push('orbit') }
    if (temp == null) { temp = 278 * luminosity(star.absmag) ** 0.25 / Math.sqrt(a); guessed.push('temperature') }
    if (period == null) { period = 365.25 * a ** 1.5; guessed.push('period') }
    return finish({ id: `exo:${name}`, name, real: true, guessed, radius, mass, period, a, temp, year, type: classify(radius, temp), angle: rng(name)() * 6.283 })
  }).sort((p, q) => p.a - q.a)
}

export const luminosity = (absmag) => clamp(10 ** (0.4 * (4.74 - absmag)), 1e-4, 1e6)

export function imaginedPlanets(star) {
  const r = rng(`planets:${star.id}`)
  const L = luminosity(star.absmag)
  const count = 2 + Math.floor(r() * 5)
  let a = Math.sqrt(L) * (0.25 + r() * 0.3)
  return Array.from({ length: count }, (_, i) => {
    const temp = 278 * L ** 0.25 / Math.sqrt(a)
    const big = r() < (temp < 220 ? 0.6 : 0.12)
    const radius = big ? 3 + r() * 9 : 0.4 + r() * 1.6
    const p = finish({
      id: `img:${star.id}:${i}`, name: `${star.name} ${'bcdefgh'[i]}`, real: false, radius,
      mass: radiusToMass(radius), temp, a, period: 365.25 * a ** 1.5, type: classify(radius, temp),
      angle: r() * 6.283, rings: big && r() < 0.5,
    })
    a *= 1.45 + r() * 0.7
    return p
  })
}

// What a creature living there has to cope with.
export function environment(p) {
  const c = p.temp - 273
  const hostile = ['gas', 'icegiant', 'lava', 'venus'].includes(p.type) || c > 80 || c < -90 || p.id === 'sol:Mercury' || !!p.moonOf
  const rand = rng(`env:${p.id}`)
  return {
    dome: hostile,
    tempC: hostile ? 18 : clamp(c, -80, 70),
    gravity: clamp(p.gravity, 0.1, 3),
    light: hostile ? 0.6 : clamp(0.25 + (p.temp - 180) / 220),
    water: p.id === 'sol:Earth' ? 0.7 : p.type === 'temperate' ? 0.35 + rand() * 0.6 : p.type === 'ice' ? 0.4 : hostile ? 0.5 : 0.08,
  }
}

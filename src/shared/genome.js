import { clamp, rng } from './rng.js'

// A teaching model of DNA. Each gene is a codon of three bases read as a number 0-63.
// Real genes are far longer and rarely map to one trait; the mechanics here (codons,
// mutation, inheritance, selection) are the real ideas, simplified.
export const BASES = 'ACGT'
export const GENES = [
  { key: 'size', label: 'Size', low: 'tiny', high: 'huge' },
  { key: 'legs', label: 'Legs', low: 'none', high: 'eight' },
  { key: 'reach', label: 'Leg length', low: 'stubby', high: 'long' },
  { key: 'fur', label: 'Fur', low: 'smooth', high: 'fluffy' },
  { key: 'leaf', label: 'Sun leaves', low: 'none', high: 'leafy' },
  { key: 'fins', label: 'Fins', low: 'none', high: 'big' },
  { key: 'eyes', label: 'Eyes', low: 'small', high: 'giant' },
  { key: 'hue', label: 'Colour', low: 'red', high: 'pink' },
]
export const GENOME_LENGTH = GENES.length * 3
export const isGenome = (g) => typeof g === 'string' && g.length === GENOME_LENGTH && /^[ACGT]+$/.test(g)

const codonValue = (c) => (BASES.indexOf(c[0]) * 16 + BASES.indexOf(c[1]) * 4 + BASES.indexOf(c[2])) / 63

export function traits(genome) {
  return Object.fromEntries(GENES.map((g, i) => [g.key, codonValue(genome.slice(i * 3, i * 3 + 3))]))
}
export const legCount = (t) => Math.round(t.legs * 4) * 2

export function randomGenome(r = Math.random) {
  return Array.from({ length: GENOME_LENGTH }, () => BASES[Math.floor(r() * 4)]).join('')
}

export function cycleBase(genome, i) {
  return genome.slice(0, i) + BASES[(BASES.indexOf(genome[i]) + 1) % 4] + genome.slice(i + 1)
}

export function mutate(genome, rate = 0.05, r = Math.random) {
  return [...genome].map((b) => (r() < rate ? BASES[Math.floor(r() * 4)] : b)).join('')
}

// Each whole gene comes from one parent or the other.
export function breed(a, b, r = Math.random) {
  let child = ''
  for (let i = 0; i < GENOME_LENGTH; i += 3) child += (r() < 0.5 ? a : b).slice(i, i + 3)
  return mutate(child, 0.02, r)
}

export function ideal(env) {
  return {
    size: clamp(1.05 - env.gravity * 0.4, 0.1, 0.95),
    reach: clamp(0.95 - env.gravity * 0.35, 0.05, 0.95),
    fur: clamp((25 - env.tempC) / 80),
    leaf: env.light,
    fins: env.water,
    eyes: 1 - env.light,
  }
}

const HINTS = {
  size: ['too small to hold on to its heat and food', 'too heavy for this gravity'],
  reach: ['legs too short to stride in this gravity', 'legs too long and wobbly for this gravity'],
  fur: ['not furry enough for this cold', 'too furry for this heat'],
  leaf: ['needs more leaves to catch the light', 'has more leaves than the light can feed'],
  fins: ['needs bigger fins for all this water', 'fins are too big for such a dry place'],
  eyes: ['eyes too small for the dim light', 'eyes too big for the bright light'],
}

export function fitness(genome, env) {
  const t = traits(genome), want = ideal(env)
  let sum = 0, worst = null, gap = 0
  const keys = Object.keys(want)
  for (const k of keys) {
    const d = t[k] - want[k]
    sum += 1 - Math.abs(d)
    if (Math.abs(d) > Math.abs(gap)) { gap = d; worst = k }
  }
  return {
    score: clamp(sum / keys.length),
    hint: Math.abs(gap) < 0.15 ? 'fits this world beautifully' : HINTS[worst][gap < 0 ? 0 : 1],
  }
}

// One generation: 12 babies with small random copying mistakes; the best suited survives.
// The parent competes too, so a generation can stall but never go backwards.
export function evolve(genome, env, r = Math.random) {
  const brood = [genome, ...Array.from({ length: 12 }, () => mutate(genome, 0.08, r))]
  return brood.map((g) => ({ genome: g, score: fitness(g, env).score })).sort((a, b) => b.score - a.score)
}

export const INGREDIENTS = [
  { key: 'water', label: 'Liquid water', needed: true, why: 'Water lets molecules move around and meet.' },
  { key: 'carbon', label: 'Carbon', needed: true, why: 'Carbon atoms link into the long chains life is built from.' },
  { key: 'energy', label: 'Sunlight', needed: true, why: 'Life needs a steady supply of energy.' },
  { key: 'gold', label: 'Gold', needed: false, why: 'Gold is pretty, but it hardly reacts with anything.' },
  { key: 'helium', label: 'Helium', needed: false, why: 'Helium almost never joins up with other atoms.' },
  { key: 'plastic', label: 'Plastic', needed: false, why: 'Plastic is made by people. Early life had none.' },
]
export const seedGenome = (id) => randomGenome(rng(id))

// Nova's printed body has pieces that click on and off. These are all the pieces there are:
// two kinds of ears, two kinds of tail and one snout. A face with no snout piece is the other choice.
export const SWAP_PIECES = {
  ears: { long: 'long ears', round: 'round ears' },
  tail: { long: 'long tail', short: 'short tail' },
  snout: { cone: 'cone snout', none: 'no snout' },
}
// Which pieces match a creature. The rule is our own invention, kept simple enough to say out loud:
// little fur gives long ears, big fins give a long tail, small eyes give a snout.
// Returns null for anything that is not a genome.
export function buildCard(genome) {
  if (!isGenome(genome)) return null
  const t = traits(genome)
  const ears = t.fur < 0.5 ? 'long' : 'round', tail = t.fins >= 0.5 ? 'long' : 'short', snout = t.eyes < 0.5 ? 'cone' : 'none'
  return {
    ears, tail, snout,
    // What a grown-up does, one line for each place on the body.
    steps: [`Click on the ${SWAP_PIECES.ears[ears]}.`, `Click on the ${SWAP_PIECES.tail[tail]}.`, snout === 'cone' ? 'Click on the cone snout.' : 'Leave the snout off.'],
    // Why, for the child, in the same order.
    why: [
      ears === 'long' ? 'It has little fur, so it gets long ears.' : 'It is fluffy, so it gets round ears.',
      tail === 'long' ? 'It has big fins, so it gets a long tail.' : 'It has small fins, so it gets a short tail.',
      snout === 'cone' ? 'It has small eyes, so it gets a snout to sniff with.' : 'It has big eyes, so it needs no snout.',
    ],
  }
}

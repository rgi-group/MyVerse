import { newBrain, novaView, observe, answer } from './brain.js'
import { isGenome } from './genome.js'
import { nameChoices, makeName } from './names.js'
import { EXPERIMENTS } from './experiments.js'

// All shared state and every rule about changing it. The Raspberry Pi runs one of these
// for the whole house; with no Pi, the browser runs its own copy.
export const LIMITS = { creatures: 12, blocks: 500, worlds: 500, names: 5000, span: 14, height: 12 }
export const BLOCKS = ['red', 'yellow', 'teal', 'white', 'ink', 'glass', 'dome', 'telescope', 'rocket', 'tree', 'lamp']
const TAGS = new Set(['sun', 'star', 'planet', 'redStar', 'blueStar', 'giantStar', 'exoplanet', 'imagined', 'galaxyCentre', 'farGalaxy',
  'Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune',
  'gas', 'icegiant', 'lava', 'desert', 'temperate', 'ice', 'rock', 'mars', 'venus', 'titan', 'Moon', 'Io', 'Europa', 'Titan'])
const CLIENT_EVENTS = new Set(['visitStar', 'visitPlanet', 'land', 'gene', 'evolve', 'jump', 'ride', 'shrink'])
// Every world hides this many glow gems, and has these kinds of things for the scanner to find.
export const GEMS = 6
export const FINDS = ['rock', 'crystal', 'tree', 'cap']

const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 80 && !v.includes('__')
const inSpan = (v) => Number.isInteger(v) && Math.abs(v) <= LIMITS.span
// Letters, digits and a little punctuation only: no markup, no control characters, no letters that look like nothing.
// Cut by whole characters, never through the middle of one.
const cleanText = (v, n) => (typeof v === 'string' ? [...v.normalize('NFC').replace(/[^\p{L}\p{N} .,'+()\-]|[\u115f\u1160\u3164\uffa0]/gu, '').trim()].slice(0, n).join('').trim() : '')
const cleanNick = (v) => cleanText(v, 16) || 'Explorer'
const dayOf = (now) => { const d = new Date(now); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` }

export const newState = () => ({
  version: 1, brain: newBrain(), names: {}, worlds: {}, nextId: 1,
  look: null, // the creature whose pieces the printed Nova wears: { genome }, or null for none chosen
  settings: { nickname: 'Explorer', voice: true, sound: true, motion: true, roam: false, playMinutes: 0 },
  changed: {}, // how many times each setting has been set, so a tab can tell when another one did
  play: { day: '', ms: 0, last: 0, told: false },
})

export class Universe {
  constructor(state) {
    const fresh = newState()
    this.state = state?.version === 1 ? { ...fresh, ...state, settings: { ...fresh.settings, ...state.settings } } : fresh
    this.state.settings.nickname = cleanNick(this.state.settings.nickname) // the file could have been edited by hand
    this.state.look = isGenome(this.state.look?.genome) ? { genome: this.state.look.genome } : null
  }

  snapshot() {
    const { names, worlds, settings, brain, changed, look } = this.state
    // resets: how many times someone started over, so a page can tell that it happened.
    // run: which adventure this is. Older saves have no name for it, so there the count is used.
    return { t: 'state', names, worlds, settings, nova: novaView(brain), quiz: brain.quiz, resets: changed.reset ?? 0, run: this.run, look }
  }

  get run() { return this.state.run ?? this.state.changed.reset ?? 0 }

  world(id) {
    return this.stored(id) ?? { creatures: [], blocks: [] }
  }

  // Returns the messages to broadcast. Anything malformed is ignored and returns [].
  handle(msg, now = Date.now()) {
    if (!msg || typeof msg !== 'object') return []
    // Meant for another adventure, from before a start over. Older pages do not say which they mean.
    if (msg.run !== undefined && msg.run !== this.run) return []
    const { brain, settings } = this.state
    const out = []
    const feel = (event) => {
      const reply = observe(brain, event, now)
      if (reply) out.push(this.nova(reply))
    }
    switch (msg.t) {
      case 'event':
        if (!CLIENT_EVENTS.has(msg.kind)) return []
        feel({ kind: msg.kind, name: cleanText(msg.name, 40), tags: (Array.isArray(msg.tags) ? msg.tags : []).filter((t) => TAGS.has(t)) })
        break
      case 'experiment':
        // The game checks the guess against the world's numbers and reports how it went.
        if (!EXPERIMENTS.includes(msg.id)) return []
        feel({ kind: 'experiment', tags: msg.right === true ? ['goodGuess'] : [] })
        break
      case 'touch':
        feel({ kind: 'touch' })
        break
      case 'answer': {
        // An answer to an earlier quiz does not count for this one. Older pages do not say which they mean.
        if (msg.quiz !== undefined && msg.quiz !== brain.quiz?.id) return []
        const reply = answer(brain, msg.choice, now)
        if (reply) out.push(this.nova(reply))
        break
      }
      case 'name': {
        const { names } = this.state
        // Only the imagined stars (u:) can be named, once, from the offered choices.
        if (!isId(msg.id) || !msg.id.startsWith('u:') || names[msg.id] || Object.keys(names).length >= LIMITS.names) return []
        if (!nameChoices(msg.id).includes(msg.name)) return []
        names[msg.id] = msg.name
        out.push({ t: 'named', id: msg.id, name: msg.name })
        feel({ kind: 'nameStar', name: msg.name })
        break
      }
      case 'life': {
        const w = isGenome(msg.genome) && this.edit(msg.world)
        if (!w) return []
        const parents = msg.parents === true
        if (w.creatures.length >= LIMITS.creatures) return [this.nova({ say: 'This world is full of life! Let us find another one.', mood: 'happy' })]
        const id = this.state.nextId++
        const creature = { id, genome: msg.genome, name: makeName(`creature:${id}:${msg.genome}`) }
        w.creatures.push(creature)
        out.push({ t: 'world', id: msg.world, world: w })
        feel({ kind: parents ? 'breed' : 'seed', name: creature.name })
        break
      }
      case 'look': {
        // Which creature the printed Nova should look like. A grown-up swaps the pieces by hand.
        // null goes back to no creature chosen.
        if (msg.genome !== null && !isGenome(msg.genome)) return []
        if ((this.state.look?.genome ?? null) === msg.genome) return []
        this.state.look = msg.genome ? { genome: msg.genome } : null
        this.state.changed.look = (this.state.changed.look ?? 0) + 1
        // Told on its own, with no word or mood from Nova, so the robot's body does not react to it.
        return [{ t: 'look', look: this.state.look }]
      }
      case 'build': {
        const { x, y, z, kind } = msg
        if (!BLOCKS.includes(kind) || !inSpan(x) || !inSpan(z) || !Number.isInteger(y) || y < 0 || y > LIMITS.height) return []
        const w = this.edit(msg.world)
        if (!w || w.blocks.length >= LIMITS.blocks || w.blocks.some((b) => b.x === x && b.y === y && b.z === z)) return []
        w.blocks.push({ x, y, z, kind })
        out.push({ t: 'world', id: msg.world, world: w })
        feel({ kind: 'build', tags: [kind] })
        break
      }
      case 'collect': {
        const w = Number.isInteger(msg.i) && msg.i >= 0 && msg.i < GEMS && this.edit(msg.world)
        if (!w || w.gems?.includes(msg.i)) return []
        w.gems = [...(w.gems ?? []), msg.i]
        out.push({ t: 'world', id: msg.world, world: w })
        feel({ kind: 'gem', tags: w.gems.length === GEMS ? ['gemsAll'] : [] })
        break
      }
      case 'scan': {
        // Remembers which kinds of things have been scanned on this world.
        const kinds = [...new Set(Array.isArray(msg.kinds) ? msg.kinds : [])].filter((k) => FINDS.includes(k))
        const w = kinds.length ? this.edit(msg.world) : null
        const fresh = w ? kinds.filter((k) => !w.found?.includes(k)) : []
        if (fresh.length) {
          w.found = [...(w.found ?? []), ...fresh]
          out.push({ t: 'world', id: msg.world, world: w })
        }
        feel({ kind: 'scan', tags: fresh.length ? ['discover'] : [], times: fresh.length })
        break
      }
      case 'unbuild': {
        const w = this.stored(msg.world)
        const i = w ? w.blocks.findIndex((b) => b.x === msg.x && b.y === msg.y && b.z === msg.z) : -1
        // Another block may have taken its place, unseen by the player. Older pages do not say which kind they mean.
        if (i < 0 || (msg.kind !== undefined && msg.kind !== w.blocks[i].kind)) return []
        w.blocks.splice(i, 1)
        out.push({ t: 'world', id: msg.world, world: w })
        break
      }
      case 'settings':
        for (const k of Object.keys(settings)) if (k in msg) this.state.changed[k] = (this.state.changed[k] ?? 0) + 1
        if ('nickname' in msg) settings.nickname = cleanNick(msg.nickname)
        if (typeof msg.voice === 'boolean') settings.voice = msg.voice
        if (typeof msg.sound === 'boolean') settings.sound = msg.sound
        if (typeof msg.motion === 'boolean') settings.motion = msg.motion
        if (typeof msg.roam === 'boolean') settings.roam = msg.roam
        if (Number.isFinite(msg.playMinutes)) settings.playMinutes = Math.min(240, Math.max(0, Math.round(msg.playMinutes)))
        return [{ t: 'settings', settings }]
      case 'active': // still playing, for example just looking around
        break
      case 'reset': {
        // Erases the adventure. What the grown-up switched off stays off.
        const { changed } = this.state
        this.state = newState()
        this.state.changed = { ...changed, nickname: (changed.nickname ?? 0) + 1, reset: (changed.reset ?? 0) + 1 }
        // The count comes round again when a start over is lost before it is saved, this name does not.
        this.state.run = `${this.state.changed.reset}-${Math.random().toString(36).slice(2)}`
        Object.assign(this.state.settings, { voice: settings.voice, sound: settings.sound, motion: settings.motion, roam: settings.roam === true, playMinutes: settings.playMinutes })
        return [this.snapshot()]
      }
      default:
        return []
    }
    out.push(...this.tick(now))
    return out
  }

  // Only a world really stored here, never something every object has, such as "constructor".
  stored(id) {
    return typeof id === 'string' && Object.hasOwn(this.state.worlds, id) ? this.state.worlds[id] : undefined
  }

  edit(id) {
    if (!isId(id)) return null
    const { worlds } = this.state
    if (!Object.hasOwn(worlds, id)) {
      if (Object.keys(worlds).length >= LIMITS.worlds) return null
      worlds[id] = { creatures: [], blocks: [] }
    }
    return worlds[id]
  }

  // Counts active play and has Nova get sleepy once when the grown-up's limit is reached.
  tick(now) {
    const { play, settings, brain } = this.state
    if (now > play.last && play.day !== dayOf(now)) Object.assign(play, { day: dayOf(now), ms: 0, last: now, told: false })
    // The game reports in every 30 seconds while someone plays, so a longer gap was a break.
    // An older action redone later must not wind the clock back, or play would be counted twice.
    const gap = now - play.last
    if (gap > 0 && gap <= 60e3) play.ms += gap
    if (gap > 0) play.last = now
    if (!settings.playMinutes || play.told || play.ms < settings.playMinutes * 60e3) return []
    play.told = true
    brain.mood = 'sleepy'
    return [this.nova({ say: 'I am getting sleepy. Shall we save our adventure and rest?', mood: 'sleepy' })]
  }

  // Always carries the open quiz, so other events do not take its answer buttons away.
  nova({ say, mood, right }) {
    this.state.brain.mood = mood
    return { t: 'nova', say, mood, quiz: this.state.brain.quiz, right, nova: novaView(this.state.brain) }
  }
}

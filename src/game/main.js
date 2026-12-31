import '../shared/host.js' // first, so the app can put the saved adventure in place before anything reads it
import * as THREE from 'three'
import { createGalaxy, LANDMARKS, LY } from './galaxy.js'
import { createSystem, planetPalette } from './system.js'
import { worldLook } from './look.js'
import { quality, watchSpeed, settleQuality } from './quality.js'
import { GEMS } from '../shared/universe.js'
import { play, mood, setSound } from './sound.js'
import { logbook } from '../shared/log.js'
import { createSurface, createLab } from './surface.js'
import { createCell, CELL_PARTS } from './cell.js'
import { createSea } from './sea.js'
import { refocus, strayLook } from './panel.js'
import { fitScreen } from './fit.js'
import { createStick } from './stick.js'
import { keepAsApp } from '../shared/install.js'
import { experimentsFor } from '../shared/experiments.js'
import { starTemp, starKind, tempColour } from './colour.js'
import { solarPlanets, exoPlanets, imaginedPlanets, TYPE_LABEL, seaZone, seaPress } from '../shared/worlds.js'
import { GENES, INGREDIENTS, SWAP_PIECES, buildCard, traits, fitness, evolve, breed, cycleBase, seedGenome, randomGenome } from '../shared/genome.js'
import { nameChoices } from '../shared/names.js'
import { connect } from '../shared/link.js'
import { keep, settled, restarted, lost, dropped, leave } from './kept.js'
import { drawFace, speak } from '../shared/face.js'
import { inApp, tellApp } from '../shared/app.js'

const $ = (id) => document.getElementById(id)
// Tiny element builder. Text always goes in as text, never as markup.
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props)
  for (const [k, v] of Object.entries(props)) if (k.startsWith('aria-')) n.setAttribute(k, v)
  n.append(...kids.flat().filter((k) => k != null && k !== false))
  return n
}
// Like replaceChildren, but skips the null and false of optional parts.
const fill = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k != null && k !== false))
const button = (text, className, onclick, extra = {}) => el('button', { textContent: text, className, onclick, type: 'button', ...extra })
const badge = (real) => el('span', { className: real ? 'tag' : 'tag made-up', textContent: real ? 'Real' : 'Imagined' })
const facts = (rows) => el('dl', {}, rows.filter((r) => r[1]).flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })]))
const fmt = (v) => (v >= 1000 ? Math.round(v).toLocaleString('en') : Number(v.toPrecision(3)).toLocaleString('en'))

const canvas = $('sky')
const state = { names: {}, worlds: {}, settings: { voice: true }, body: false, look: null }
const same = (a, b) => a === b || (!!a && !!b && (a.id ?? a.name) !== undefined && (a.id ?? a.name) === (b.id ?? b.name)) // the same place, even as a fresh object
let waiting = null // a flight or landing asked for before the adventure is known; it starts when it is
let galaxy, view = 'loading', active = null, system = null, surface = null, lab = null, cell = null, sea = null
// tests: the experiments of this landing. riding: the ship is a rover just now.
let tests = null, riding = false, rode = false, part = null
// seaTest: the experiment the submarine does on this landing. shown: what the depth read-out says now.
let seaTest = null, shown = {}
let here = null, chosen = null, planet = null, planets = []
let tool = 'look', piece = 'red', draft = null, soup = new Set(), brood = null, parents = null, release = null, quiz = null
let touched = false, busy = false, found = [], jumped = false, snap = null
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

// ---- Nova -------------------------------------------------------------------------------
function showQuiz(q) {
  quiz = q
  const ask = quiz && !$('say').textContent.includes(quiz.q) ? [el('p', { textContent: quiz.q })] : []
  $('quiz').replaceChildren(...ask, ...(quiz?.options ?? []).map((o) => button(o, '', () => link.send({ t: 'answer', choice: o, quiz: q.id }))))
}
function showNova(n, say) {
  drawFace($('face'), n.mood)
  if (say) $('say').textContent = say
  $('mission').replaceChildren(...(n.mission
    ? [el('b', { textContent: 'Mission ' }), n.mission.text + (n.mission.need > 1 ? ` (${n.mission.have} of ${n.mission.need})` : '')]
    : ['Every mission is done. The universe is yours!']))
}
// A creature leaves the lab only once the universe has really taken it in. The news can come
// on its own or, after a dropped connection, inside the whole state.
function freed(w) {
  if (!(view === 'lab' && release && draft?.genome === release.genome && w.creatures.some((c) => c.genome === release.genome && !release.before.has(c.id)))) return false
  keep(planet.id, draft, release.before, release.run)
  draft = release = null
  tool = 'look' // back outside to meet the new creature, not to the building pieces
  setView('surface')
  return true
}
const world = () => state.worlds[planet?.id] ?? { creatures: [], blocks: [] }
// Without a base station this can be called at once, so all it needs stands above it.
const link = connect((m) => {
  if (m.t === 'state') {
    Object.assign(state, { names: m.names, worlds: m.worlds, settings: m.settings, nova: m.nova, run: m.run ?? m.resets, look: m.look ?? null })
    if (waiting && state.run !== undefined) { const go = waiting; waiting = null; go() }
    const aside = restarted(state.run)
    setSound(m.settings.sound !== false)
    showNova(m.nova, m.quiz ? `Do you remember? ${m.quiz.q}` : m.nova.facts ? `Welcome back, ${m.settings.nickname}! What shall we find out today?` : 'Hello! I am Nova, your robot scientist. Tap a star and let us find things out!')
    showQuiz(m.quiz)
    surface?.sync(world())
    sea?.sync(world())
    // A creature the lab had offered again stays with its own adventure, so the lab closes.
    if (aside) { draft = release = null; setView('surface') } else freed(world())
    if (parents) parents = []
    if (view !== 'loading' && !galaxy.flying()) refresh()
  } else if (m.t === 'nova') {
    if (m.nova.missionsDone > (state.nova?.missionsDone ?? Infinity) || m.nova.level > (state.nova?.level ?? Infinity)) play('win')
    state.nova = m.nova
    showNova(m.nova, m.say)
    showQuiz(m.quiz)
    // When the robot is connected it does the talking.
    if (m.say && touched && state.settings.voice && !state.body) speak(m.say)
  } else if (m.t === 'sound') {
    setSound(m.sound)
    if (m.sound && touched) mood(moodSeed())
  } else if (m.t === 'voice') {
    state.settings.voice = m.voice
    if (!m.voice) speak('')
  } else if (m.t === 'saved') {
    $('unerased').hidden = !m.erasing
    $('unsaved').hidden = m.ok || !!m.erasing
    if (m.all) settled(state.worlds, m.run)
  } else if (m.t === 'named') {
    state.names[m.id] = m.name
    if (here?.id === m.id || chosen?.id === m.id) refresh()
  } else if (m.t === 'world') {
    const was = state.worlds[m.id] ?? { creatures: [], blocks: [] }
    state.worlds[m.id] = m.world
    if (planet?.id !== m.id) return
    if ((m.world.gems?.length ?? 0) > (was.gems?.length ?? 0)) play('gem')
    else if (m.world.creatures.length > was.creatures.length) play('life')
    else if (m.world.blocks.length !== was.blocks.length) play(m.world.blocks.length > was.blocks.length ? 'build' : 'remove')
    surface?.sync(m.world)
    sea?.sync(m.world)
    if (!freed(m.world)) { if (view === 'surface') drawTools(); else if (view === 'sea') drawSea() }
  } else if (m.t === 'look') {
    // The printed Nova's pieces. Told by the screen only: the robot's body does nothing for this.
    state.look = m.look
    if (m.look) {
      $('say').textContent = 'I will look like your creature! Ask a grown-up to swap my pieces.'
      showQuiz(quiz) // the question moves next to its answers
    }
    if (view === 'lab') drawLab()
  } else if (m.t === 'settings') {
    state.settings = m.settings
    setSound(m.settings.sound !== false)
    if (m.settings.sound !== false && touched) mood(moodSeed())
    if (!m.settings.voice) speak('')
  } else if (m.t === 'body') state.body = m.connected
  else if (m.t === 'link' && !m.online && !m.local) {
    $('say').textContent = 'I lost our base station. I am calling it again.'
    showQuiz(quiz) // the question moves next to its answers
  }
})
// Everything done here is meant for the adventure on this screen, and for no other that began since.
const post = link.send
link.send = (m) => post({ run: state.run, ...m })
$('face').onclick = () => link.send({ t: 'touch' })
fitScreen()
createStick($('stick'))
keepAsApp()
addEventListener('pointerdown', () => { touched = true; mood(moodSeed()) }, { once: true })
// Looking around changes nothing, but it is still play time.
let lastActive = 0
for (const kind of ['pointerdown', 'pointermove', 'wheel', 'keydown']) addEventListener(kind, () => {
  if (Date.now() - lastActive < 30e3) return
  lastActive = Date.now()
  link.send({ t: 'active' })
}, { passive: true })

// ---- Moving between galaxy, star system, planet and lab ---------------------------------
const starName = (s) => state.names[s.id] ?? s.name

// Each place hums its own notes: the galaxy, each star, each world and the lab.
const moodSeed = () => (view === 'loading' ? null : view === 'galaxy' ? 0 : [...(view === 'system' ? here.id : view === 'lab' ? 'lab' : view === 'cell' ? 'cell' : view === 'sea' ? `sea:${planet.id}` : planet.id)].reduce((n, c) => n + c.charCodeAt(0), 0))
function setView(next) {
  waiting = null // going somewhere else drops a flight or landing that was still waiting
  view = next
  document.body.dataset.view = next
  galaxy.controls.enabled = next === 'galaxy'
  if (system) system.controls.enabled = next === 'system'
  if (surface) surface.controls.enabled = next === 'surface'
  if (sea) sea.controls.enabled = next === 'sea'
  active = { galaxy, system, surface, lab, cell, sea }[next]
  if (next === 'galaxy') { system?.dispose(); system = null; planets = [] }
  if (next !== 'surface' && next !== 'lab' && next !== 'cell' && next !== 'sea') { surface?.dispose(); surface = null }
  if (next !== 'sea') { sea?.dispose(); sea = null }
  if (next !== 'lab') { lab?.dispose(); lab = null }
  if (next !== 'cell') { cell?.dispose(); cell = null }
  canvas.style.touchAction = 'none' // three.js sets this back to auto when old controls are disposed
  $('labels').replaceChildren()
  labelCache.clear()
  labelList = []
  labelAge = 1
  settleQuality()
  resize()
  refresh()
  if (touched) mood(moodSeed())
}
function refresh() {
  const back = { system: 'Galaxy', surface: 'Orbit', lab: 'Outside', cell: 'Life Lab', sea: 'Surface' }[view]
  $('back').hidden = !back
  $('back').textContent = back ?? ''
  $('goto').hidden = view !== 'galaxy'
  $('log').hidden = view === 'loading' || view === 'lab' || view === 'cell'
  $('card').hidden = true
  $('tools').hidden = true
  const title = (name, real, text) => { $('title').textContent = name; $('sub').replaceChildren(real == null ? '' : badge(real), ` ${text}`) }
  if (view === 'galaxy') {
    title(here.landmark ? here.name : `Near ${starName(here)}`, here.landmark ? null : here.real, distanceText(here))
    if (chosen) starCard(chosen)
  } else if (view === 'system') {
    title(starName(here), here.real, planetsNote())
    planetCard(chosen)
  } else if (view === 'surface') {
    title(planetName(planet), planet.real, planet.real ? `${planet.moonOf ? 'moon' : 'planet'}, with an imagined landscape` : 'world')
    if (planet.id === 'sol:Earth') $('sub').replaceChildren(badge(true), ' Home sweet home')
    drawTools()
  } else if (view === 'lab') {
    title('Life Lab', null, `Making life for ${planetName(planet)}`)
    drawLab()
  } else if (view === 'cell') {
    title('Inside a cell', null, 'Your ship has shrunk very, very small')
    drawCell()
  } else if (view === 'sea') {
    title(surface.sea.kind === 'ice' ? 'Under the ice' : 'Under the sea', surface.sea.real, surface.sea.label)
    shown = {}
    drawSea()
  }
}
const distanceText = (s) => {
  const d = s.pos.length() * LY
  return d < 0.01 ? 'Our own star' : `${fmt(d)} light-years from home`
}
const planetsNote = () => (here.id === 's:Sol' ? 'star. Planets are placed for today, not to scale.'
  : planets[0]?.real ? `star with ${planets.length} known planet${planets.length > 1 ? 's' : ''}` : here.real ? 'star. No planets are known here yet, so these are imagined.' : 'star and planets, in space nobody has mapped')
const planetName = (p) => (p.real ? p.name : `${starName(here)} ${p.name.split(' ').at(-1)}`)

function starTags(s) {
  const t = starTemp(s.ci), tags = ['star']
  if (s.id === 's:Sol') tags.push('sun')
  else if (s.absmag < -2) tags.push('giantStar')
  if (t > 10000) tags.push('blueStar')
  if (t < 3900) tags.push('redStar')
  return tags
}
function fly(s) {
  if (state.run === undefined) { // no adventure known yet: wait for it, so the visit can be counted in it
    const was = chosen // not if the player has gone elsewhere or picked something else meanwhile
    waiting = () => { if (view === 'galaxy' && (same(chosen, was) || same(chosen, s))) fly(s) }
    $('title').textContent = 'Getting ready…'
    return
  }
  chosen = null
  here = s
  $('card').hidden = true
  $('title').textContent = `Flying to ${starName(s)}`
  $('sub').textContent = distanceText(s)
  play('fly')
  const run = state.run // a flight begun in one adventure does not count in the next
  galaxy.flyTo(s.pos, s.view ?? 4, () => {
    chosen = s
    if (state.run === run) link.send({ t: 'event', kind: 'visitStar', name: starName(s), tags: s.tags ?? starTags(s) })
    refresh()
  }, s.landmark ? null : tempColour(starTemp(s.ci)))
}
// Big thin letters across the sky when you arrive somewhere.
function announce(name, note) {
  const b = $('banner')
  b.firstChild.textContent = name
  b.lastChild.textContent = note
  b.classList.remove('show')
  void b.offsetWidth
  b.classList.add('show')
}
// Changes the scene behind a wash of colour, like flying through the air of a planet.
function through(colour, change) {
  if (busy) return
  if (calm) return change()
  busy = true
  $('warp').style.background = colour
  $('warp').classList.add('on')
  setTimeout(() => { busy = false; try { change() } finally { $('warp').classList.remove('on') } }, 470)
}
function enterSystem() {
  planets = here.id === 's:Sol' ? solarPlanets() : here.planets ? exoPlanets(here.planets, here) : imaginedPlanets(here)
  system = createSystem(canvas, here, planets)
  chosen = null
  setView('system')
  announce(starName(here), planets.length === 1 ? 'One planet' : `${planets.length} planets`)
}
// A moon is shown at the planet it goes around.
const orbitOf = (p) => (p.moonOf ? `sol:${p.moonOf}` : p.id)
function choosePlanet(p) {
  chosen = p
  system.focus(orbitOf(p))
  const tags = ['planet']
  if (p.id.startsWith('sol:')) tags.push(p.id.slice(4))
  else tags.push(p.real ? 'exoplanet' : 'imagined')
  link.send({ t: 'event', kind: 'visitPlanet', name: planetName(p), tags })
  refresh()
}
function land() {
  const p = chosen
  if (busy) return
  if (state.run === undefined) { // as with a flight
    const sys = system // only if the same planet is still chosen in the same system when the adventure is known
    waiting = () => { if (system && system === sys && same(chosen, p)) land() }
    $('title').textContent = 'Getting ready…'
    return
  }
  const run = state.run // as with a flight
  system.dive(orbitOf(p))
  through(`#${worldLook(p, planetPalette(p)).horizon.getHexString()}`, () => {
    planet = p
    tool = 'look'
    found = []
    jumped = false
    // The dive experiment is done by the submarine, so it is not in the list for the land.
    const all = experimentsFor(p), under = all.find((e) => e.id === 'dive')
    tests = { list: all.filter((e) => e !== under), at: 0, guess: null, shown: false }
    seaTest = under ? { e: under, guess: null, shown: false } : null
    riding = rode = false
    surface = createSurface(canvas, planet, tempColour(starTemp(here.ci)), planets, { onGem: (i) => link.send({ t: 'collect', world: planet.id, i }), onJump: noteJump, onDrive: () => { if (!rode) { rode = true; link.send({ t: 'event', kind: 'ride' }) } } })
    surface.sync(world())
    setView('surface')
    announce(planetName(planet), TYPE_LABEL[planet.type])
    play('land')
    if (state.run === run) link.send({ t: 'event', kind: 'land', name: planetName(planet), tags: planet.id.startsWith('sol:') ? [planet.id.slice(4), planet.type] : [planet.type] })
  })
}
$('back').onclick = () => {
  if (view === 'sea') rise(); else if (view === 'cell') { lab = createLab(canvas); lab.show(draft.genome); setView('lab'); freed(world()) } else if (view === 'lab') { leave(planet.id, draft, release); draft = release = null; setView('surface') } else if (view === 'surface') through('#0d0a14', () => { chosen = planet; system.focus(orbitOf(planet)); setView('system') }); else if (!busy) { chosen = here; setView('galaxy') }
}

// ---- Cards ------------------------------------------------------------------------------
function starCard(s) {
  const at = s.id === here.id, temp = starTemp(s.ci)
  const nameable = s.id.startsWith('u:') && at && !state.names[s.id]
  $('card').hidden = false
  fill($('card'), 
    el('h2', { textContent: starName(s) }),
    s.landmark ? el('p', { textContent: s.what }) : facts([['Kind', starKind(temp)], ['Heat', `${fmt(Math.round((temp - 273) / 100) * 100)} \u00b0C`], ['Known planets', s.id === 's:Sol' ? '8' : s.planets ? String(s.planets.length) : '']]),
    nameable ? el('div', {}, el('p', { textContent: 'You found it first! Choose its name:' }), el('div', { className: 'row' }, nameChoices(s.id).map((n) => button(n, 'yellow', () => link.send({ t: 'name', id: s.id, name: n }))))) : null,
    at ? (s.landmark ? null : button('Visit its planets', 'red', enterSystem)) : button('Fly there', 'red', () => fly(s)),
  )
}
function planetCard(p) {
  $('card').hidden = false
  const list = el('div', { className: 'row' }, planets.map((q) => button(q.real ? q.name.replace(`${here.name} `, '') : planetName(q).split(' ').at(-1), '', () => choosePlanet(q), { 'aria-pressed': String(q === p) })))
  if (!p) return fill($('card'), el('h2', { textContent: 'Choose a planet' }), list)
  const about = (k, text) => (p.guessed?.includes(k) ? `about ${text}, a guess` : text)
  fill($('card'), 
    el('h2', { textContent: planetName(p) }),
    facts([
      ['Kind', TYPE_LABEL[p.type]], ['Size', about('size', `${fmt(p.radius)} \u00d7 Earth`)], p.moonOf ? ['Goes around', `${p.moonOf}, every ${fmt(p.period)} days`] : ['Year', about('period', p.period < 700 ? `${fmt(p.period)} days` : `${fmt(p.period / 365.25)} Earth years`)],
      ['Gravity', p.guessed?.some((k) => k === 'mass' || k === 'size') ? `about ${fmt(p.gravity)} \u00d7 Earth, a guess` : `${fmt(p.gravity)} \u00d7 Earth`],
      ['Heat', about('temperature', `${fmt(Math.round(p.temp - 273))} \u00b0C`)], ['Found in', p.year ? String(p.year) : ''],
    ]),
    p.real && !p.id.startsWith('sol:') ? el('p', { className: 'small', textContent: 'The planet is real. Its colours are imagined, because no telescope can see them yet.' }) : null,
    button('Land here', 'red', land),
    p.moons?.length ? el('div', { className: 'row' }, el('b', { textContent: p.moons.length > 1 ? 'Moons to visit' : 'Moon to visit' }), p.moons.map((m) => button(m.name, 'white', () => choosePlanet(m)))) : null,
    p.moonOf ? button(`Back to ${p.moonOf}`, 'white', () => choosePlanet(planets.find((q) => q.name === p.moonOf))) : null,
    list,
  )
}

const PIECES = [['red', '#ff5a36'], ['yellow', '#ffc933'], ['teal', '#16a394'], ['white', '#f7f4f0'], ['ink', '#3b3047'], ['glass', '#bfeef2'], ['dome', ''], ['telescope', ''], ['rocket', ''], ['tree', ''], ['lamp', '']]
function drawTools() {
  const w = world(), set = (t) => () => { tool = t; surface.hover(null); if (t === 'build' || t === 'remove') { surface.goHome(); if (riding) ride() } drawTools() }
  $('tools').hidden = false
  $('tools').replaceChildren(
    el('div', { className: 'row' }, button('Look', '', set('look'), { 'aria-pressed': String(tool === 'look') }), button('Build', '', set('build'), { 'aria-pressed': String(tool === 'build' || tool === 'remove') }), button('Life Lab', 'teal', openLab), button('Experiment', 'yellow', set('test'), { 'aria-pressed': String(tool === 'test') }), tool === 'look' && button('Scan', 'yellow', scan), tool === 'look' && surface.canRide && button(riding ? 'Back to ship' : 'Rover', 'white', ride), tool === 'look' && surface.sea && button('Dive', 'teal', dive), tool === 'look' && button('Jump', 'white', () => { if (surface.jump()) noteJump() }), tool === 'look' && button('Photo', 'white', () => { snap = planetName(planet) })),
    tool === 'test' ? testPanel() : tool === 'look'
      ? el('p', { textContent: `${w.creatures.length} creature${w.creatures.length === 1 ? '' : 's'} and ${w.blocks.length} building piece${w.blocks.length === 1 ? '' : 's'} here. Glow gems found: ${w.gems?.length ?? 0} of ${GEMS}. Gravity is ${planet.guessed?.some((g) => g === 'mass' || g === 'size') ? 'about ' : ''}${fmt(planet.gravity)} \u00d7 Earth\u2019s.${surface.env.dome ? ' This world is too harsh for life outside, so creatures live in invisible domes.' : ''} Tap the ground to walk.` })
      : el('div', { className: 'pieces' },
        PIECES.map(([k, c]) => {
          const b = button('', '', () => { tool = 'build'; piece = k; surface.goHome(); drawTools() }, { 'aria-pressed': String(tool === 'build' && piece === k) })
          if (c) { const i = el('i'); i.style.background = c; b.append(i) }
          b.append({ ink: 'Dark' }[k] ?? k[0].toUpperCase() + k.slice(1))
          return b
        }), button('Remove', '', set('remove'), { 'aria-pressed': String(tool === 'remove') })),
    ...(tool === 'test' ? [] : tool === 'look' ? (found.length ? [el('div', { className: 'finds' }, found.map((f) => el('p', {}, badge(f.real), ` ${f.name}. ${f.fact}`)))] : [])
      : [el('p', { className: 'small', textContent: tool === 'remove' ? 'Tap a piece to take it away.' : 'Tap the ground near your ship, or tap a block to stack on it.' })]),
  )
}

// Nova's experiments: a question, a guess, a test, and what we found out.
function testPanel() {
  const t = tests, e = t.list[t.at]
  if (!e) return el('div', {}, el('p', { textContent: 'You have done every experiment here. Fly to another world and try them again!' }))
  if (t.guess == null) return el('div', {}, el('h2', { textContent: e.q }), el('p', { textContent: 'First, make your guess.' }),
    el('div', { className: 'row' }, e.options.map((o, i) => button(o, '', () => { t.guess = i; drawTools() }))))
  if (!t.shown) return el('div', {}, el('h2', { textContent: e.q }), el('p', { textContent: `Your guess: ${e.options[t.guess]}. Now let us test it!` }),
    button(e.test, 'red', () => {
      // The jump is the test, so wait until the explorer can really jump.
      if (e.id === 'jump') { if (!surface.jump()) return; noteJump() }
      play('scan')
      t.shown = true
      link.send({ t: 'experiment', id: e.id, right: t.guess === e.answer })
      drawTools()
    }))
  const right = t.guess === e.answer
  return el('div', {}, el('h2', { textContent: right ? 'Your guess was right!' : `It is: ${e.options[e.answer]}` }),
    el('p', {}, badge(planet.real), ` ${e.result}${!planet.real ? ' This world is imagined, and so are its numbers.' : e.guess ? ' Nobody has been here to measure, so this number is a careful guess by scientists.' : ''}`),
    button(t.at + 1 < t.list.length ? 'Next experiment' : 'Done', 'yellow', () => { t.at++; t.guess = null; t.shown = false; drawTools() }))
}
// The ship changes shape into a rover and back.
function ride() {
  riding = surface.ride(!riding)
  play('fly')
  announce(riding ? 'Rover' : 'Ship', riding ? 'Your ship changed shape' : 'Your ship is back on its feet')
  drawTools()
}

// The ship changes shape into a submarine and goes under the sea, or under the ice.
const seaColour = () => `#${(surface.sea.kind === 'ice' ? new THREE.Color('#2f6f9c') : worldLook(planet, planetPalette(planet)).water).getHexString()}`
function dive() {
  if (view !== 'surface' || !surface.sea) return
  through(seaColour(), () => {
    if (view !== 'surface') return // the player went somewhere else meanwhile
    riding = surface.ride(false)
    sea = createSea(canvas, planet, surface.sea, worldLook(planet, planetPalette(planet)), { onGem: (i) => link.send({ t: 'collect', world: planet.id, i }) })
    sea.sync(world())
    found = []
    setView('sea')
    announce('Submarine', 'Your ship changed shape')
    play('fly')
  })
}
function rise() {
  through(seaColour(), () => {
    if (view !== 'sea') return
    found = []
    setView('surface')
    announce('Ship', 'Back on dry land')
    play('land')
  })
}
const depthLine = (m) => `Depth: ${fmt(m)} metres`
const pressLine = (m) => ` The ${surface.sea.liquid} presses ${surface.sea.about ? 'about ' : ''}${fmt(seaPress(surface.sea, m))} times as hard as the air at home.`
function drawSea() {
  const o = surface.sea, m = Math.round(sea.depth()), z = seaZone(o, m), t = seaTest, level = sea.level()
  const held = $('tools').contains(document.activeElement) ? document.activeElement.textContent : null, scroll = $('tools').scrollTop
  const bar = el('div', { className: 'bar' }, el('i'))
  bar.firstChild.style.width = `${m / o.deep * 100}%`
  shown = { m, zone: z, level, depth: el('b', { textContent: depthLine(m) }), press: document.createTextNode(pressLine(m)), bar: bar.firstChild }
  $('tools').hidden = false
  fill($('tools'),
    el('div', { className: 'row' },
      button('Go deeper', 'teal', () => { if (sea.deeper()) play('tap') }, { disabled: level >= sea.levels - 1 }), button('Go up', 'white', () => { if (sea.higher()) play('tap') }, { disabled: level <= 0 }),
      button('Scan', 'yellow', scanSea), button('Photo', 'white', () => { snap = `${planetName(planet)} sea` }), button('Back to the top', 'red', rise)),
    el('p', {}, shown.depth), bar,
    el('p', {}, badge(true), ` ${z.name}. ${z.fact}`),
    !t ? null : t.guess == null ? el('div', {}, el('h3', { textContent: t.e.q }), el('p', { textContent: 'First, make your guess.' }), el('div', { className: 'row' }, t.e.options.map((x, i) => button(x, '', () => { t.guess = i; drawSea() }))))
      : !t.shown ? el('p', { textContent: `Your guess: ${t.e.options[t.guess]}. Go to the bottom to test it!` })
        : el('div', {}, el('h3', { textContent: t.guess === t.e.answer ? 'Your guess was right!' : `It is: ${t.e.options[t.e.answer]}` }), el('p', {}, badge(planet.real), ` ${t.e.result}${!planet.real ? ' This world is imagined, and so are its numbers.' : t.e.guess ? ' Nobody has been here to measure, so this number is a careful guess by scientists.' : ''}`)),
    found.length ? el('div', { className: 'finds' }, found.map((f) => el('p', {}, badge(f.real), ` ${f.name}. ${f.fact}`))) : null,
    el('p', { className: 'small' }, badge(o.real), shown.press),
    el('p', { className: 'small' }, badge(false), ` ${o.note}`),
    el('p', { className: 'small', textContent: `Glow gems found: ${world().gems?.length ?? 0} of ${GEMS}. Tap the water to steer, or slide the round pad. Keys: arrows steer, F goes deeper, R goes up.` }),
  )
  $('tools').scrollTop = scroll
  // The buttons were made anew, so a keyboard player keeps their place.
  // When their button is gone, or can no longer be pressed, the first one that can takes over.
  refocus([...$('tools').querySelectorAll('button')], held)?.focus()
}
// Every frame under water: the depth read-out, the name of each new layer, and the test at the bottom.
function tickSea() {
  const o = surface.sea, m = Math.round(sea.depth()), z = seaZone(o, m), t = seaTest
  if (t && t.guess != null && !t.shown && sea.atBottom()) {
    t.shown = true
    play('scan')
    link.send({ t: 'experiment', id: t.e.id, right: t.guess === t.e.answer })
    shown.zone = null
  }
  if (z !== shown.zone || sea.level() !== shown.level) {
    if (shown.zone && z !== shown.zone) { announce(z.name, `${fmt(m)} metres down`); play('tap') }
    drawSea()
  } else if (m !== shown.m) {
    shown.m = m
    shown.depth.textContent = depthLine(m)
    shown.press.nodeValue = pressLine(m)
    shown.bar.style.width = `${m / o.deep * 100}%`
  }
}
function scanSea() {
  const seen = sea.scan()
  if (!seen) return
  play('scan')
  found = seen.length ? seen : [{ real: true, name: 'Nothing close by', fact: 'Steer further, or change depth, and scan again.' }]
  link.send({ t: 'scan', world: planet.id, kinds: seen.map((f) => f.shape) })
  drawSea()
}

// Nova hears about the first jump of each landing.
function noteJump() {
  play('jump')
  if (jumped) return
  jumped = true
  link.send({ t: 'event', kind: 'jump' })
}
function scan() {
  const seen = surface.scan()
  if (!seen) return
  play('scan')
  found = seen.length ? seen : [{ real: true, name: 'Nothing close by', fact: 'Walk further and scan again.' }]
  link.send({ t: 'scan', world: planet.id, kinds: seen.map((f) => f.shape) })
  drawTools()
}

// ---- Life Lab ---------------------------------------------------------------------------
function openLab() {
  lab = createLab(canvas)
  draft = lost(state.worlds)
  if (draft) lab.show(draft.genome)
  soup = new Set()
  brood = null
  parents = null
  release = null
  setView('lab')
}
function setDraft(genome, family = null, mixed = false) {
  draft = { genome, mixed }
  brood = family
  lab.show(genome)
  drawLab()
}
function drawLab() {
  $('tools').hidden = false
  const scroll = $('tools').scrollTop
  const w = world(), env = surface.env
  if (parents) {
    $('tools').replaceChildren(
      el('h2', { textContent: 'Choose two parents' }),
      el('div', { className: 'row' }, w.creatures.map((c) => button(c.name, '', () => {
        parents = parents.some((p) => p.id === c.id) ? parents.filter((p) => p.id !== c.id) : [...parents, c].slice(-2)
        lab.show(c.genome)
        drawLab()
      }, { 'aria-pressed': String(parents.some((p) => p.id === c.id)) }))),
      button('Make a baby', 'red', () => { const [a, b] = parents; parents = null; setDraft(breed(a.genome, b.genome), null, true) }, { disabled: parents.length < 2 }),
      button('Go back', '', () => { parents = null; drawLab() }),
    )
  } else if (!draft) {
    const ready = soup.size === 3 && INGREDIENTS.every((i) => soup.has(i.key) === i.needed)
    const wrong = INGREDIENTS.find((i) => soup.has(i.key) && !i.needed)
    const last = INGREDIENTS.find((i) => i.key === [...soup].at(-1))
    fill($('tools'),
      el('h2', { textContent: 'What does life need?' }),
      el('p', { textContent: 'Choose three things for your pond.' }),
      el('div', { className: 'row' }, INGREDIENTS.map((i) => button(i.label, '', () => { soup.has(i.key) ? soup.delete(i.key) : soup.add(i.key); drawLab() }, { 'aria-pressed': String(soup.has(i.key)) }))),
      ...(last ? [el('p', { textContent: last.why })] : []),
      button(ready ? 'Start life!' : soup.size >= 3 && wrong ? `Try without ${wrong.label.toLowerCase()}` : 'Start life!', 'red', () => setDraft(seedGenome(`${planet.id}:${Date.now()}`)), { disabled: !ready }),
      ...(w.creatures.length > 1 ? [button('Raise a baby from two creatures', 'teal', () => { parents = []; drawLab() })] : []),
      ...(w.creatures.length ? [el('h3', { textContent: 'Who shall Nova look like?' }),
        el('div', { className: 'row' }, w.creatures.map((c) => button(c.name, '', () => { lab.show(c.genome); link.send({ t: 'look', genome: state.look?.genome === c.genome ? null : c.genome }) }, { 'aria-pressed': String(state.look?.genome === c.genome) })))] : []),
      state.look ? lookCard(state.look.genome, true) : null,
      // A look taken from a creature that does not live here has no button above to take it away.
      strayLook(state.look, w.creatures) ? button('Take this look away', 'white', () => link.send({ t: 'look', genome: null })) : null,
      el('p', { className: 'small', textContent: 'How life really began is still a mystery. Scientists are working on it.' }),
    )
  } else {
    const t = traits(draft.genome), fit = fitness(draft.genome, env)
    $('tools').replaceChildren(
      el('h2', { textContent: `${Math.round(fit.score * 100)}% suited to this world` }),
      (() => { const b = el('div', { className: 'bar' }, el('i')); b.firstChild.style.width = `${fit.score * 100}%`; return b })(),
      el('p', { textContent: `It ${fit.hint.startsWith('fits') || fit.hint.startsWith('needs') || fit.hint.startsWith('has') ? '' : fit.hint.startsWith('legs') || fit.hint.startsWith('eyes') || fit.hint.startsWith('fins') ? 'has ' : 'is '}${fit.hint}.` }),
      ...(brood ? [el('div', { className: 'brood', 'aria-label': 'How well each of the family is suited' }, brood.map((b, i) => { const n = el('i', { className: i ? '' : 'best' }); n.style.height = `${Math.max(8, (b.score - 0.3) / 0.7 * 100)}%`; return n })), el('p', { className: 'small', textContent: 'Each bar is one of the family. The best suited one lives on.' })] : []),
      el('div', { className: 'row' },
        button('Next generation', 'yellow', () => { const family = evolve(draft.genome, env); setDraft(family[0].genome, family, draft.mixed); link.send({ t: 'event', kind: 'evolve' }) }),
        button('Set it free', 'red', () => {
          if (release?.genome === draft.genome && Date.now() - release.at < 2000) return // a double tap
          release = { genome: draft.genome, before: new Set(world().creatures.map((c) => c.id)), at: Date.now(), run: state.run }
          link.send({ t: 'life', world: planet.id, genome: draft.genome, parents: draft.mixed })
        })),
      lookCard(draft.genome, state.look?.genome === draft.genome),
      button(state.look?.genome === draft.genome ? 'This is Nova\u2019s look' : 'Make this Nova\u2019s look', 'white', () => link.send({ t: 'look', genome: state.look?.genome === draft.genome ? null : draft.genome }), { 'aria-pressed': String(state.look?.genome === draft.genome) }),
      el('h3', { textContent: 'Its DNA. Tap a letter to change it.' }),
      ...GENES.map((g, i) => {
        const bar = el('div', { className: 'bar', title: `${g.low} to ${g.high}` }, el('i'))
        bar.firstChild.style.width = `${t[g.key] * 100}%`
        if (g.key === 'hue') bar.firstChild.style.background = `hsl(${t.hue * 331} 72% 50%)`
        return el('div', { className: 'gene' }, el('b', { textContent: g.label }), el('span', {}, [0, 1, 2].map((k) => {
          const at = i * 3 + k, base = draft.genome[at]
          return button(base, base, () => { setDraft(cycleBase(draft.genome, at), null, draft.mixed); link.send({ t: 'event', kind: 'gene' }) }, { 'aria-label': `${g.label}, letter ${k + 1}: ${base}` })
        })), bar)
      }),
      button('Shrink and look inside', 'teal', shrink),
      button('Surprise me', '', () => { dropped(); setDraft(randomGenome()) }),
    )
  }
  $('tools').scrollTop = scroll
}

// The printed pieces that match a creature. Nova's real body has ears, a tail and a snout that click on.
// chosen: this creature is Nova's look now.
function lookCard(genome, chosen) {
  const card = buildCard(genome)
  return el('div', { className: 'finds' },
    el('h3', { textContent: chosen ? 'Nova\u2019s look' : 'If Nova looked like this' }),
    el('p', { textContent: `${[SWAP_PIECES.ears[card.ears], SWAP_PIECES.tail[card.tail], SWAP_PIECES.snout[card.snout]].join(', ')}.` }),
    card.why.map((line) => el('p', { className: 'small', textContent: line })),
    el('p', { className: 'small' }, badge(false), chosen ? ' We made up this rule. A grown-up clicks the pieces on. The list is in the Nova app.' : ' We made up this rule.'))
}

// The ship shrinks and flies inside one cell of the creature on the stand.
function shrink() {
  const mine = draft
  through('#3fb7a6', () => {
    if (view !== 'lab' || draft !== mine) return // the player left the lab while the ship was shrinking
    cell = createCell(canvas, draft.genome)
    part = null
    setView('cell')
    announce('Inside a cell', 'Shrunk a million times')
    link.send({ t: 'event', kind: 'shrink' })
  })
}
function drawCell() {
  $('tools').hidden = false
  const p = CELL_PARTS.find((x) => x.id === part)
  fill($('tools'),
    el('p', { textContent: 'Tap a part to find out what it does.' }),
    el('div', { className: 'row' }, CELL_PARTS.map((x) => button(x.name, '', () => { part = x.id; cell.look(x.id); play('tap'); drawCell() }, { 'aria-pressed': String(part === x.id) }))),
    p ? el('p', {}, badge(true), ` ${p.fact}`) : null,
    el('p', { className: 'small' }, badge(false), ' This creature is imagined, but the parts are the ones inside real animal cells. Real cells are far too small to fly in.'),
  )
}

// ---- Places list ------------------------------------------------------------------------
const PLACES = [['Sol', 'Home, with eight planets'], ['TRAPPIST-1', 'Seven rocky planets'], ['Proxima Centauri', 'The nearest star to the Sun'], ['Sirius', 'The brightest star in our night sky'], ['Betelgeuse', 'A huge red star in Orion'], ['Rigel', 'A hot blue giant'], ['Helvetios', 'First Sun-like star found with a planet'], ['Vega', 'A bright white star']]
const show = (name) => (name === 'Sol' ? 'The Sun' : name)
function result(label, note, cls, go) {
  const b = button(label, cls, () => { $('places').close(); go() })
  b.append(el('small', { textContent: note }))
  return b
}
function listPlaces(q = '') {
  q = q.trim().toLowerCase()
  let out
  if (q) {
    const named = Object.entries(state.names).filter(([, n]) => n.toLowerCase().includes(q)).map(([id, n]) => ({ id, name: n }))
    const found = galaxy.named.filter((s) => show(s.name).toLowerCase().includes(q) || s.planets?.some((p) => p[0].toLowerCase().includes(q)))
      .sort((a, b) => a.name.length - b.name.length).slice(0, 24)
    out = [...named.slice(0, 6).map((n) => result(n.name, 'You named this star', 'yellow', () => fly(unknown(n.id)))),
      ...found.map((s) => result(show(s.name), s.planets ? `${s.planets.length} known planet${s.planets.length > 1 ? 's' : ''}` : 'Star', '', () => fly(galaxy.find(s.name))))]
    if (!out.length) out = [el('p', { textContent: 'Nothing with that name. Try Sirius, Kepler or Vega.' })]
  } else {
    out = [result('Unmapped space', 'Find a star nobody has named', 'yellow', () => fly(randomUnknown())),
      ...PLACES.map(([n, note]) => result(show(n), note, '', () => fly(galaxy.find(n)))),
      ...LANDMARKS.map((l) => result(l.name, l.what, '', () => fly({ ...l, landmark: true, real: true })))]
  }
  $('results').replaceChildren(...out)
}
// Rebuilds an imagined star from its id alone.
function unknown(id) {
  const centre = new THREE.Vector3(...id.slice(2).split(',').slice(0, 3).map((v) => v * 25))
  return galaxy.unknownStars(centre).find((s) => s.id === id)
}
function randomUnknown() {
  for (;;) {
    const a = Math.random() * 6.283, d = 400 + Math.random() * 5000
    const list = galaxy.unknownStars(new THREE.Vector3(Math.cos(a) * d, (Math.random() - 0.5) * 200, Math.sin(a) * d)).filter((s) => !state.names[s.id])
    if (list.length) return list[Math.floor(Math.random() * list.length)]
  }
}
// ---- Logbook ----------------------------------------------------------------------------
$('log').onclick = () => {
  if (!state.nova) return
  const { stats, badges } = logbook(state.nova, state.worlds, state.names), won = badges.filter((b) => b.earned).length
  fill($('logstats'), facts(stats))
  fill($('badges'), el('h3', { textContent: `Badges: ${won} of ${badges.length}` }), el('div', { className: 'badges' }, badges.map((b) => el('div', { className: b.earned ? 'badge earned' : 'badge' },
    el('b', { textContent: b.name }), el('span', { textContent: b.earned ? `${b.text}. Earned!` : b.need > 1 ? `${b.text} (${b.have} of ${b.need})` : b.text })))))
  $('logbook').showModal()
}

// In the app the grown-up screen is a second page, which the app opens after its own check.
if (inApp()) { $('grownups').hidden = false; $('grownups').onclick = () => { $('logbook').close(); tellApp({ t: 'grownups' }) } }

$('goto').onclick = () => { $('search').value = ''; listPlaces(); $('places').showModal() }
$('search').oninput = (e) => listPlaces(e.target.value)

// ---- Taps, labels, frame loop -----------------------------------------------------------
let down = null
canvas.addEventListener('pointerdown', (e) => { down = e.isPrimary ? { x: e.clientX, y: e.clientY } : null })
canvas.addEventListener('pointerup', (e) => {
  if (!down || !e.isPrimary || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 9) { down = null; return }
  down = null
  const box = [e.clientX, e.clientY, innerWidth, innerHeight]
  if (view === 'galaxy' && !galaxy.flying()) {
    const s = galaxy.pick(...box)
    if (s) { chosen = s; refresh() }
  } else if (view === 'system') {
    const p = system.pick(...box)
    if (p) choosePlanet(p)
  } else if (view === 'surface' && (tool === 'build' || tool === 'remove')) {
    const p = surface.target(...box, tool === 'remove')
    if (p) link.send(tool === 'remove' ? { t: 'unbuild', world: planet.id, x: p.x, y: p.y, z: p.z, kind: p.kind } : { t: 'build', world: planet.id, kind: piece, ...p })
  } else if (view === 'surface') surface.walkTo(...box)
  else if (view === 'sea') sea.goTo(...box)
})
canvas.addEventListener('pointermove', (e) => { if (view === 'surface' && tool === 'build' && e.pointerType === 'mouse') surface.hover(surface.target(e.clientX, e.clientY, innerWidth, innerHeight, false)) })

const labelCache = new Map()
const spot = new THREE.Vector3()
let labelList = [], labelAge = 1
function drawLabels(dt) {
  labelAge += dt
  if (labelAge > 0.4) {
    labelAge = 0
    if (view === 'galaxy') {
      const far = galaxy.controls.getDistance() > 5000
      labelList = galaxy.flying() ? [] : far ? [{ key: 'mapped', name: 'Our Sun and the mapped stars', pos: galaxy.star(0).pos, go() {} }] : galaxy.nearby(innerWidth < 600 ? 6 : 11).map((s) => ({ key: s.id, name: s.name, pos: s.pos, go: () => { chosen = s; refresh() } }))
      for (const l of LANDMARKS) if (!galaxy.flying() && l.size && galaxy.controls.getDistance() > 5000) labelList.push({ key: l.id, name: l.name, pos: l.pos, go: () => { chosen = { ...l, landmark: true, real: true }; refresh() } })
      if (chosen && !chosen.landmark && !labelList.some((l) => l.key === chosen.id)) labelList.push({ key: chosen.id, name: starName(chosen), pos: chosen.pos, go() {} })
    } else if (view === 'system') labelList = system.labels().map((l) => ({ key: l.id, name: planetName(planets.find((p) => p.id === l.id)), pos: l.pos, lift: l.lift, go: () => choosePlanet(planets.find((p) => p.id === l.id)) }))
    else if (view === 'surface') labelList = surface.labels().map((l) => ({ key: l.id, name: l.name, pos: l.pos, lift: l.lift, go() {} }))
    else if (view === 'sea') labelList = sea.labels().map((l) => ({ key: l.id, name: l.name, pos: l.pos, lift: l.lift, go: () => sea.steer(l.pos) }))
    else if (view === 'cell') labelList = cell.labels().map((l) => ({ key: l.id, name: l.name, pos: l.pos, lift: 0, go: () => { part = l.id; cell.look(l.id); drawCell() } }))
    else labelList = []
    const keep = new Set(labelList.map((l) => l.key))
    for (const [k, n] of labelCache) if (!keep.has(k)) { n.remove(); labelCache.delete(k) }
  }
  const taken = []
  for (const l of labelList) {
    let n = labelCache.get(l.key)
    if (!n) { n = button('', '', null, { tabIndex: -1 }); labelCache.set(l.key, n); $('labels').append(n) }
    if (n.textContent !== l.name) { n.textContent = l.name; n.w = n.offsetWidth }
    n.onclick = l.go
    spot.copy(l.pos)
    if (l.lift) spot.y += l.lift * 1.15
    spot.project(active.camera)
    const x = (spot.x * 0.5 + 0.5) * innerWidth - (view === 'galaxy' ? -9 : n.w / 2), y = (0.5 - spot.y * 0.5) * innerHeight - (view === 'galaxy' ? 12 : 30)
    const clash = taken.some((t) => Math.abs(t.y - y) < 24 && x < t.x + t.w && t.x < x + n.w)
    n.style.visibility = spot.z > 1 || clash || y < 60 || y > innerHeight || x + n.w < 0 || x > innerWidth ? 'hidden' : ''
    if (!clash) taken.push({ x, y, w: n.w })
    n.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`
  }
}

let renderer
function resize() {
  if (!renderer) return
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality.ratio))
  renderer.setSize(innerWidth, innerHeight, false)
  if (!active) return
  const cam = active.camera
  cam.aspect = innerWidth / innerHeight
  // Keep the subject clear of the panels: they cover the right side, or the bottom on phones.
  const narrow = innerWidth <= 820
  if (view === 'galaxy') cam.clearViewOffset()
  else cam.setViewOffset(innerWidth, innerHeight, narrow ? 0 : 150, narrow ? innerHeight * 0.13 : 0, innerWidth, innerHeight)
  cam.fov = (view === 'lab' ? 38 : 52) * (cam.aspect < 0.8 && view !== 'galaxy' ? (view === 'lab' ? 2 : 1.35) : 1)
  cam.updateProjectionMatrix()
}
addEventListener('resize', resize)

async function start() {
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  } catch {
    $('sub').textContent = 'This device cannot show 3D graphics (WebGL is off).'
    return
  }
  renderer.shadowMap.enabled = true
  try {
    galaxy = await createGalaxy(canvas, (bytes) => { $('sub').textContent = `Loading the real stars: ${Math.round(bytes / 24).toLocaleString('en')}` })
  } catch (e) {
    console.error(e)
    $('sub').textContent = 'The star map did not load. Check the connection and reload the page.'
    return
  }
  $('about').textContent = `${galaxy.meta.stars.toLocaleString('en')} stars and ${galaxy.meta.planets.toLocaleString('en')} planets here are real, from the HYG star database (CC BY-SA 4.0) and the Open Exoplanet Catalogue. Our galaxy has at least 100 billion stars, and most have never been mapped. Anything marked Imagined fills those gaps. Planet maps: Solar System Scope (CC BY 4.0).`
  here = galaxy.star(0)
  chosen = here
  setView('galaxy')
  const clock = new THREE.Clock(), stats = window.myverseStats = {} // for checking speed while testing
  let time = 0
  renderer.setAnimationLoop(() => {
    const real = clock.getDelta(), dt = Math.min(real, 0.1)
    time += dt
    active.update(dt, time)
    if (view === 'sea') tickSea()
    drawLabels(dt)
    renderer.render(active.scene, active.camera)
    if (snap) {
      // Saves the picture just drawn, without the buttons.
      const name = `MyVerse ${snap}.png`
      snap = null
      play('tap')
      canvas.toBlob((blob) => { if (blob) { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) } })
    }
    if (watchSpeed(real, stats)) resize()
    Object.assign(stats, { level: quality.level, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles })
  })
}
start()

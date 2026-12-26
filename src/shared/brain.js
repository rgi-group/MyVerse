import { FACTS } from './facts.js'

// Nova's brain. It is deliberately small and readable: no cloud, no microphone, no
// profile sent anywhere. Nova "learns" three things about the player:
//   interests - which topics they keep choosing, fading so that tastes can change
//   facts     - what they have been taught and how well they remember it
//   counts    - what they have done, which decides the next mission
const TOPICS = ['stars', 'planets', 'life', 'build']
const MIN = 60e3, DAY = 864e5
const REVIEW_AFTER = [2 * MIN, 10 * MIN, DAY, 3 * DAY, 7 * DAY, 21 * DAY]
const QUIZ_GAP = 90e3

const EVENTS = {
  visitStar: { topic: 'stars', xp: 5 }, visitPlanet: { topic: 'planets', xp: 6 }, land: { topic: 'planets', xp: 4 },
  nameStar: { topic: 'stars', xp: 10 }, gene: { topic: 'life', xp: 1 }, seed: { topic: 'life', xp: 12 },
  evolve: { topic: 'life', xp: 2 }, breed: { topic: 'life', xp: 10 }, build: { topic: 'build', xp: 1 }, touch: { xp: 1 }, scan: { topic: 'planets', xp: 1 }, gem: { topic: 'planets', xp: 5 }, jump: { topic: 'planets', xp: 1 },
  experiment: { topic: 'planets', xp: 6 }, ride: { topic: 'build', xp: 3 }, shrink: { topic: 'life', xp: 6 },
}

export const MISSIONS = [
  { id: 'mars', topic: 'planets', tag: 'land:Mars', text: 'Fly home to the Sun and land on Mars' },
  { id: 'red', topic: 'stars', tag: 'redStar', text: 'Find a red star' },
  { id: 'exo', topic: 'planets', tag: 'exoplanet', text: 'Visit a real planet around another star' },
  { id: 'seed', topic: 'life', tag: 'seed', text: 'Start life on a new world' },
  { id: 'blocks', topic: 'build', tag: 'build', n: 10, text: 'Build something with 10 pieces' },
  { id: 'blue', topic: 'stars', tag: 'blueStar', text: 'Find a hot blue star' },
  { id: 'unknown', topic: 'stars', tag: 'nameStar', text: 'Name a star in unmapped space' },
  { id: 'evolve', topic: 'life', tag: 'evolve', n: 5, text: 'Help a creature change over 5 generations' },
  { id: 'saturn', topic: 'planets', tag: 'Saturn', text: 'See the rings of Saturn' },
  { id: 'breed', topic: 'life', tag: 'breed', text: 'Raise a baby from two creatures' },
  { id: 'telescope', topic: 'build', tag: 'telescope', text: 'Put a telescope on another world' },
  { id: 'centre', topic: 'stars', tag: 'galaxyCentre', text: 'Travel to the middle of the galaxy' },
  { id: 'village', topic: 'build', tag: 'build', n: 60, text: 'Build a village of 60 pieces' },
  { id: 'moon', topic: 'planets', tag: 'land:Moon', text: 'Land on the Moon' },
  { id: 'scan', topic: 'planets', tag: 'scan', text: 'Land on a planet and use your scanner' },
  { id: 'gem', topic: 'planets', tag: 'gem', text: 'Find a glow gem hidden on a planet' },
  { id: 'jump', topic: 'planets', tag: 'jump', text: 'Jump on a planet to feel its gravity' },
  { id: 'test', topic: 'planets', tag: 'experiment', text: 'Do an experiment: guess, then test' },
  { id: 'rover', topic: 'build', tag: 'ride', text: 'Turn your ship into a rover and go for a drive' },
  { id: 'cell', topic: 'life', tag: 'shrink', text: 'Shrink down and look inside a creature' },
  { id: 'giant', topic: 'stars', tag: 'giantStar', text: 'Find a giant star' },
  { id: 'rocket', topic: 'build', tag: 'rocket', text: 'Build a rocket' },
  { id: 'family', topic: 'life', tag: 'breed', n: 3, text: 'Raise 3 babies' },
  { id: 'jupiter', topic: 'planets', tag: 'land:Jupiter', text: 'Float above the clouds of Jupiter' },
  { id: 'namer', topic: 'stars', tag: 'nameStar', n: 3, text: 'Name 3 stars in unmapped space' },
  { id: 'finds', topic: 'planets', tag: 'discover', n: 6, text: 'Scan 6 new kinds of things' },
  { id: 'lamps', topic: 'build', tag: 'lamp', n: 4, text: 'Light up a base with 4 lamps' },
  { id: 'zoo', topic: 'life', tag: 'seed', n: 5, text: 'Start 5 new kinds of life' },
  { id: 'andromeda', topic: 'stars', tag: 'farGalaxy', text: 'Fly out to another galaxy' },
  { id: 'gems', topic: 'planets', tag: 'gem', n: 12, text: 'Find 12 glow gems' },
  { id: 'lava', topic: 'planets', tag: 'land:lava', text: 'Land on a lava world' },
  { id: 'clear', topic: 'planets', tag: 'gemsAll', text: 'Find every glow gem on one planet' },
  { id: 'titan', topic: 'planets', tag: 'land:Titan', text: 'Visit Titan, the hazy moon of Saturn' },
  { id: 'tests', topic: 'planets', tag: 'experiment', n: 8, text: 'Do 8 experiments' },
  { id: 'hunch', topic: 'planets', tag: 'goodGuess', n: 5, text: 'Guess right in 5 experiments' },
  { id: 'voyager', topic: 'planets', tag: 'land', n: 15, text: 'Make 15 landings' },
  { id: 'evolve2', topic: 'life', tag: 'evolve', n: 25, text: 'Help creatures change over 25 generations' },
  { id: 'city', topic: 'build', tag: 'build', n: 200, text: 'Build a city of 200 pieces' },
]

const STAGES = [[1, 'Spark'], [3, 'Scout'], [6, 'Navigator'], [10, 'Stargazer'], [14, 'Pathfinder'], [19, 'Galaxy Guide']]
export const levelOf = (xp) => 1 + Math.floor(Math.sqrt(xp / 30))
const xpFor = (level) => 30 * (level - 1) ** 2

export const newBrain = () => ({
  xp: 0, interests: { stars: 0, planets: 0, life: 0, build: 0 }, counts: {}, facts: {}, done: [], quiz: null, lastQuiz: 0, mood: 'happy',
})

export function favourite(brain) {
  const best = TOPICS.reduce((a, b) => (brain.interests[b] > brain.interests[a] ? b : a))
  return brain.interests[best] >= 2 ? best : null
}

export function mission(brain) {
  const open = MISSIONS.filter((m) => !brain.done.includes(m.id))
  const fav = favourite(brain)
  // Mostly follow the player's interest, but every third mission stretches them.
  const stretch = brain.done.length % 3 === 2
  const m = open.find((x) => fav && (x.topic === fav) !== stretch) ?? open[0]
  return m ? { id: m.id, text: m.text, have: Math.min(brain.counts[m.tag] ?? 0, m.n ?? 1), need: m.n ?? 1 } : null
}

export function novaView(brain) {
  const level = levelOf(brain.xp)
  return {
    level, stage: STAGES.findLast(([l]) => level >= l)[1], mood: brain.mood,
    progress: (brain.xp - xpFor(level)) / (xpFor(level + 1) - xpFor(level)),
    interests: { ...brain.interests }, favourite: favourite(brain),
    facts: Object.keys(brain.facts).length, factsTotal: FACTS.length,
    remembered: Object.values(brain.facts).filter((f) => f.box >= 3).length,
    missionsDone: brain.done.length, mission: mission(brain), counts: { ...brain.counts },
  }
}

const tell = (fact, level) => (level >= 3 ? `${fact.text} ${fact.more}` : fact.text)

function startQuiz(brain, now, r) {
  if (brain.quiz || now - brain.lastQuiz < QUIZ_GAP) return null
  const due = FACTS.filter((f) => brain.facts[f.id]?.due <= now).sort((a, b) => brain.facts[a.id].due - brain.facts[b.id].due)[0]
  if (!due) return null
  const options = [...due.a]
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]]
  }
  brain.lastQuiz = now
  brain.quiz = { id: due.id, q: due.q, options }
  return brain.quiz
}

// event: { kind, name?, tags?: string[] } -> what Nova says and feels
export function observe(brain, event, now = Date.now(), r = Math.random) {
  const rule = EVENTS[event.kind]
  if (!rule) return null
  const before = levelOf(brain.xp)
  brain.xp += rule.xp
  if (rule.topic) {
    for (const t of TOPICS) brain.interests[t] *= 0.97
    brain.interests[rule.topic] += 1
  }
  const tags = [...new Set([event.kind, ...(event.tags ?? [])])]
  if (event.kind === 'land') tags.push(...tags.slice(1).map((t) => `land:${t}`))
  // times lets one event stand for several finds, such as a scan that spots three new kinds.
  for (const t of tags) brain.counts[t] = (brain.counts[t] ?? 0) + (t === event.kind ? 1 : Math.max(1, Math.min(8, event.times ?? 1)))

  const say = []
  let mood = 'happy'
  for (const m of MISSIONS) {
    if (!brain.done.includes(m.id) && (brain.counts[m.tag] ?? 0) >= (m.n ?? 1)) {
      brain.done.push(m.id)
      brain.xp += 15
      say.push('Mission complete!')
      mood = 'wow'
    }
  }
  const level = levelOf(brain.xp)
  if (level > before) {
    say.push(`I grew to level ${level}, thanks to you!`)
    mood = 'wow'
  }
  const specific = tags.filter((t) => t !== 'star' && t !== 'planet')
  const fact = FACTS.find((f) => specific.includes(f.when) && !brain.facts[f.id]) ?? FACTS.find((f) => tags.includes(f.when) && !brain.facts[f.id])
  if (fact) {
    brain.facts[fact.id] = { box: 0, due: now + REVIEW_AFTER[0] }
    say.push(tell(fact, level))
    if (mood === 'happy') mood = 'curious'
  }
  let quiz = null
  if (event.kind === 'touch') {
    say.push(['That tickles!', 'High five!', 'Hello, explorer!', 'I like flying with you.', 'I wonder what we will find out today.', 'Why? is my favourite question.'][Math.floor(r() * 6)])
    mood = 'love'
  } else if (event.kind === 'experiment') {
    // A wrong guess is praised too: finding out is the point.
    const right = tags.includes('goodGuess')
    say.unshift(right ? 'Your guess was right! Guess, then test. That is how scientists work.' : 'Surprise! Now we know something new. Wrong guesses teach scientists the most.')
    if (mood === 'happy') mood = right ? 'wow' : 'curious'
  } else if (!say.length) {
    quiz = startQuiz(brain, now, r)
    if (quiz) {
      say.push(`Do you remember? ${quiz.q}`)
      mood = 'think'
    } else if (event.name && (event.kind === 'visitStar' || event.kind === 'visitPlanet')) say.push(`Welcome to ${event.name}!`)
    else if (event.kind === 'seed' || event.kind === 'breed') say.push(`Hello, little ${event.name}!`)
  }
  brain.mood = mood
  return { say: say.join(' '), mood, quiz }
}

export function answer(brain, choice, now = Date.now()) {
  const quiz = brain.quiz
  const fact = quiz?.options.includes(choice) && FACTS.find((f) => f.id === quiz.id)
  if (!fact) return null
  brain.quiz = null
  const memory = brain.facts[fact.id]
  const right = choice === fact.a[0]
  memory.box = right ? Math.min(memory.box + 1, REVIEW_AFTER.length - 1) : 0
  memory.due = now + REVIEW_AFTER[memory.box]
  brain.xp += right ? 8 : 3
  brain.mood = right ? 'wow' : 'love'
  return { right, mood: brain.mood, say: right ? `Yes! ${fact.a[0]}.` : `Good try. It is: ${fact.a[0]}. ${fact.text} We can practise again later.` }
}

import { ocean, seaPress } from './worlds.js'

// Nova is a scientist: ask a question, make a guess, then test it. Every experiment here is
// answered from the world's own numbers, so the result is as real as the world's data.
const round = (v) => (v >= 100 ? Math.round(v).toLocaleString('en') : String(Number(v.toPrecision(2))))
const three = (v, low, high) => (v < low ? 0 : v <= high ? 1 : 2)

export const EXPERIMENTS = ['jump', 'heat', 'size', 'year', 'dive']

// planet: { gravity, temp (kelvin), radius, period (days), moonOf?, guessed? }
export function experimentsFor(planet) {
  const guessed = (...keys) => keys.some((k) => planet.guessed?.includes(k))
  const c = Math.round(planet.temp - 273)
  // The game stops gravity at 6 so that a jump is still a jump. The explanation uses the real pull.
  const pull = planet.mass && planet.radius ? Math.max(planet.gravity, planet.mass / planet.radius ** 2) : planet.gravity
  const capped = planet.gravity >= 6 && round(pull) !== round(planet.gravity)
  const list = [
    {
      id: 'jump', q: 'How high will you jump here?', test: 'Jump to test it',
      options: ['Higher than on Earth', 'About the same', 'Lower than on Earth'],
      answer: three(planet.gravity, 0.8, 1.25),
      result: `Gravity here pulls ${round(pull)} times as hard as on Earth. ${['Less pull means a higher jump.', 'That is close to home, so you jump about the same.', 'More pull means a lower jump.'][three(planet.gravity, 0.8, 1.25)]}${capped ? ` You could not really jump at all, so the game only pulls ${round(planet.gravity)} times as hard.` : ''}`,
      guess: guessed('mass', 'size'),
    },
    {
      id: 'heat', q: 'How warm is it here?', test: 'Hold up the thermometer',
      options: ['Colder than ice', 'Right for puddles', 'Hotter than a kettle'],
      answer: three(c, 0, 100),
      result: `It is about ${round(Math.abs(c))} degrees ${c < 0 ? 'below zero' : 'Celsius'} here. Ice melts at 0 and a kettle boils at 100.`,
      guess: guessed('temperature'),
    },
    {
      id: 'size', q: 'Is this world bigger or smaller than Earth?', test: 'Measure it',
      options: ['Smaller than Earth', 'About the same', 'Bigger than Earth'],
      answer: three(planet.radius, 0.8, 1.25),
      result: `It is ${round(planet.radius)} times as wide as Earth.`,
      guess: guessed('size'),
    },
  ]
  if (!planet.moonOf) list.push({
    id: 'year', q: 'Is a year here shorter or longer than a year on Earth?', test: 'Start the clock',
    options: ['Shorter', 'About the same', 'Longer'],
    answer: three(planet.period, 300, 430),
    result: planet.period < 700 ? `One trip around its star takes ${round(planet.period)} days. Earth takes 365.` : `One trip around its star takes ${round(planet.period / 365.25)} Earth years.`,
    guess: guessed('period'),
  })
  // Only on a world with a sea. The submarine does this one, at the bottom of its dive.
  const sea = ocean(planet)
  if (sea) {
    // The gauge at the bottom of this dive, next to the sea on Earth at the same depth. It follows from gravity,
    // from how heavy the liquid is, and from what lies on top of the sea.
    const here = seaPress(sea, sea.deep), home = 1 + 0.1 * sea.deep, answer = three(here / home, 0.8, 1.25)
    // Under a lid of ice the pull of gravity alone does not tell which sea presses harder.
    const metre = three(sea.per / 0.1, 0.8, 1.25), lid = sea.kind === 'ice'
    const why = lid
      ? `${['Weaker gravity means each metre adds less squeeze.', 'Gravity here is close to home, so each metre adds about the same.', 'Stronger gravity means each metre adds more squeeze.'][metre]} ${
        answer > metre ? `But the ${planet.id === 'sol:Europa' ? 'thick ' : ''}ice on top presses hard as well.` : 'The ice on top presses too.'}`
      : ['Weaker gravity means a gentler squeeze.', 'Gravity here is close to home, so the squeeze is too.', 'Stronger gravity means a harder squeeze.'][answer]
    list.push({
      id: 'dive', q: 'Does this sea press harder than the sea at home?', test: 'Dive to the bottom',
      options: ['More gently', 'About the same', 'Harder'], answer,
      result: planet.id === 'sol:Earth' ? 'This is the sea at home! Every 10 metres down adds as much squeeze as all the air above you.'
        : `At the bottom of this dive the sea presses ${sea.about ? 'about ' : ''}${round(here)} times as hard as the air at home. The sea on Earth presses ${round(home)} times as hard at that depth. ${why}${
          sea.kind === 'methane' ? ' Methane is lighter than water, and that helps too.' : sea.real ? '' : planet.real ? ' The sea here is imagined.' : ''}`,
      guess: guessed('mass', 'size'),
    })
  }
  return list
}

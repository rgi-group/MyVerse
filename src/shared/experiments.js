// Nova is a scientist: ask a question, make a guess, then test it. Every experiment here is
// answered from the world's own numbers, so the result is as real as the world's data.
const round = (v) => (v >= 100 ? Math.round(v).toLocaleString('en') : String(Number(v.toPrecision(2))))
const three = (v, low, high) => (v < low ? 0 : v <= high ? 1 : 2)

export const EXPERIMENTS = ['jump', 'heat', 'size', 'year']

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
  return list
}

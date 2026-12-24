import { rng, pick } from './rng.js'

// Children never type public names. They choose from generated ones, so nothing
// personal or unkind can be written into a universe other people can see.
const START = ['Lu', 'Zo', 'Mi', 'Ta', 'Or', 'Vee', 'Ka', 'Nim', 'Sol', 'Pip', 'Ari', 'Bo', 'Quil', 'Fen', 'Ola']
const MIDDLE = ['ra', 'li', 'mo', 'vi', 'na', 'do', 'ri', 'lu', 'be', 'zu']
const END = ['ra', 'lo', 'nix', 'mi', 'th', 'bel', 'ria', 'pop', 'wen', 'dor', 'sy']

export function makeName(seed) {
  const r = rng(seed)
  return pick(r, START) + (r() < 0.45 ? pick(r, MIDDLE) : '') + pick(r, END)
}

export function nameChoices(id) {
  const names = new Set()
  for (let i = 0; names.size < 4; i++) names.add(makeName(`${id}#${i}`))
  return [...names]
}

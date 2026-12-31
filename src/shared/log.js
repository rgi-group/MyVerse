import { MISSIONS } from './brain.js'
import { GEMS } from './universe.js'

// The explorer's logbook: everything done so far, and the badges it has earned.
// nova is novaView(brain); worlds and names come from the shared state.
export function logbook(nova, worlds = {}, names = {}) {
  const all = Object.values(worlds), sum = (f) => all.reduce((n, w) => n + f(w), 0)
  const gems = sum((w) => w.gems?.length ?? 0), found = sum((w) => w.found?.length ?? 0)
  const creatures = sum((w) => w.creatures.length), blocks = sum((w) => w.blocks.length)
  const cleared = all.filter((w) => w.gems?.length === GEMS).length, named = Object.keys(names).length
  const c = nova.counts ?? {}, did = (k) => c[k] ?? 0
  const badge = (name, text, have, need = 1) => ({ name, text, have: Math.min(have, need), need, earned: have >= need })
  return {
    stats: [
      ['Nova', `Level ${nova.level}, ${nova.stage}`], ['Missions done', `${nova.missionsDone} of ${MISSIONS.length}`],
      ['Facts learned', `${nova.facts} of ${nova.factsTotal}`], ['Facts remembered', String(nova.remembered)],
      ['Landings', String(did('land'))], ['Experiments', String(did('experiment'))], ['Glow gems', String(gems)], ['Things scanned', String(found)],
      ['Creatures alive', String(creatures)], ['Building pieces', String(blocks)], ['Stars named', String(named)],
    ],
    badges: [
      badge('First steps', 'Land on a planet', did('land')),
      badge('Home planet', 'Land on Earth', did('land:Earth')),
      badge('Moon walker', 'Land on the Moon', did('land:Moon')),
      badge('Far traveller', 'Visit a planet of another star', did('exoplanet')),
      badge('Star namer', 'Name a star', named),
      badge('Sharp eyes', 'Scan 8 new kinds of things', found, 8),
      badge('Gem hunter', 'Find 10 glow gems', gems, 10),
      badge('Clean sweep', 'Find every glow gem on one planet', cleared),
      badge('Treasure master', 'Find 50 glow gems', gems, 50),
      badge('Junior scientist', 'Do your first experiment', did('experiment')),
      badge('Lab coat', 'Do 15 experiments', did('experiment'), 15),
      badge('Good hunch', 'Guess right 10 times', did('goodGuess'), 10),
      badge('Rover driver', 'Drive the rover on 3 landings', did('ride'), 3),
      badge('Tiny traveller', 'Shrink down inside a creature', did('shrink')),
      badge('High jumper', 'Jump on 5 landings', did('jump'), 5),
      badge('Life maker', 'Start life on a world', did('seed')),
      badge('Big family', 'Raise 5 babies', did('breed'), 5),
      badge('Builder', 'Place 30 building pieces', did('build'), 30),
      badge('Architect', 'Place 150 building pieces', did('build'), 150),
      badge('Good memory', 'Remember 10 facts well', nova.remembered, 10),
      badge('Professor', 'Learn 40 facts', nova.facts, 40),
      badge('Galaxy guide', 'Reach level 10 with Nova', nova.level, 10),
    ],
  }
}

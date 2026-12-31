// The creatures last set free are kept aside until they are surely saved. If one is lost before that,
// the lab offers it again. The browser holds them for this tab, so they also outlive a reload.
const KEY = 'myverse-freed'
const MOST = 8
let kept = [], now // now: the adventure on screen
const offered = new Set() // those the lab is showing. They stay kept, as a reload would lose them again.
try { kept = [JSON.parse(sessionStorage.getItem(KEY)) ?? []].flat().map((k) => ({ ...k, run: k.run ?? k.resets })) } catch { /* nothing kept */ }

function put(list) {
  kept = list
  try { list.length ? sessionStorage.setItem(KEY, JSON.stringify(list)) : sessionStorage.removeItem(KEY) } catch { /* kept until the page closes */ }
}
// Its number can change when it is saved later, so it is known by its DNA and by not being there before.
const lives = (worlds, k) => !!worlds[k.world]?.creatures.some((c) => c.genome === k.genome && !k.before.includes(c.id))

// Each creature belongs to one adventure (run) and is offered only in that one. Those of another adventure
// wait, as a start over that is not saved can still be lost. Once the adventure on screen is saved, they go.
// An older base station does not say which adventure it is, so then they all count as belonging to it.
const ours = (k) => now === undefined || k.run === undefined || k.run === now

// The player threw away or replaced what the lab offered, so it is not kept any longer.
export function dropped() {
  if (offered.size) put(kept.filter((k) => !offered.has(k)))
  offered.clear()
}
// run: the adventure it was set free in. If the lab had offered it, this takes the place of what was kept.
export function keep(world, { genome, mixed }, before, run) {
  dropped()
  put([...kept, { world, genome, mixed, before: [...before], run }].slice(-MOST))
}
// The player leaves the lab with this creature. If it was set free but the universe has not answered,
// say because the connection is gone, it is kept, so the lab offers it again if it never arrives.
// release.run: the adventure it was set free in, which may no longer be the one on screen.
export function leave(world, draft, release) {
  if (draft && release?.genome === draft.genome) keep(world, draft, release.before, release.run)
  else dropped()
}
// Tells which adventure is on screen now. True when what the lab offered belongs to another one:
// it waits with the others again, and the lab must let go of it.
export function restarted(run) {
  if (run === undefined) return false
  now = run
  // An older save only counts its start overs. A lower count is a lost start over, and the next one would get the same number.
  for (const k of kept) if (k.run === undefined || (typeof k.run === 'number' && run < k.run)) k.run = run
  if (kept.length) put(kept)
  const aside = [...offered].filter((k) => !ours(k))
  for (const k of aside) offered.delete(k)
  return aside.length > 0
}
// Everything in these worlds is saved, so a creature that is there is safe. run: the adventure that was saved.
// It can be another than the one on screen, when another tab could not save its start over. Then nothing is sure yet.
export function settled(worlds, run = now) {
  if (kept.length && run === now) put(kept.filter((k) => ours(k) && !lives(worlds, k)))
}
// The first lost creature that is not offered yet, if there is one. It stays kept until it is set free or dropped.
export function lost(worlds) {
  const k = kept.find((x) => ours(x) && !offered.has(x) && !lives(worlds, x))
  if (!k) return null
  offered.add(k)
  return { genome: k.genome, mixed: k.mixed }
}

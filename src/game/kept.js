// The creatures last set free are kept aside until they are surely saved. If one is lost before that,
// the lab offers it again. The browser holds them for this tab, so they also outlive a reload.
const KEY = 'myverse-freed'
const MOST = 8
let kept = [], now // now: the adventure on screen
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

// run: the adventure it was set free in.
export const keep = (world, { genome, mixed }, before, run) => put([...kept, { world, genome, mixed, before: [...before], run }].slice(-MOST))
// Tells which adventure is on screen now.
export function restarted(run) {
  if (run === undefined) return
  now = run
  // An older save only counts its start overs. A lower count is a lost start over, and the next one would get the same number.
  if (kept.length) put(kept.map((k) => (k.run === undefined || (typeof k.run === 'number' && run < k.run) ? { ...k, run } : k)))
}
// Everything in these worlds is saved, so a creature that is there is safe. run: the adventure that was saved.
// It can be another than the one on screen, when another tab could not save its start over. Then nothing is sure yet.
export function settled(worlds, run = now) {
  if (kept.length && run === now) put(kept.filter((k) => ours(k) && !lives(worlds, k)))
}
// The first lost creature, if there is one. Each is offered once, so the lab can also start something new.
export function lost(worlds) {
  const k = kept.find((x) => ours(x) && !lives(worlds, x))
  if (!k) return null
  put(kept.filter((x) => x !== k))
  return { genome: k.genome, mixed: k.mixed }
}

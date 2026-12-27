// The creatures last set free are kept aside until they are surely saved. If one is lost before that,
// the lab offers it again. The browser holds them for this tab, so they also outlive a reload.
const KEY = 'myverse-freed'
const MOST = 8
let kept = []
try { kept = [JSON.parse(sessionStorage.getItem(KEY)) ?? []].flat() } catch { /* nothing kept */ }

function put(list) {
  kept = list
  try { list.length ? sessionStorage.setItem(KEY, JSON.stringify(list)) : sessionStorage.removeItem(KEY) } catch { /* kept until the page closes */ }
}
// Its number can change when it is saved later, so it is known by its DNA and by not being there before.
const lives = (worlds, k) => !!worlds[k.world]?.creatures.some((c) => c.genome === k.genome && !k.before.includes(c.id))

// resets: how many times someone had started over when it was set free.
export const keep = (world, { genome, mixed }, before, resets) => put([...kept, { world, genome, mixed, before: [...before], resets }].slice(-MOST))
// Starting over takes the creatures from before it too. An older base station does not count them, so then they stay.
export function restarted(resets) {
  if (kept.length && resets !== undefined) put(kept.filter((k) => !(resets > k.resets)).map((k) => ({ ...k, resets })))
}
// Everything in these worlds is saved, so a creature that is there is safe.
export function settled(worlds) { if (kept.length) put(kept.filter((k) => !lives(worlds, k))) }
// The first lost creature, if there is one. Each is offered once, so the lab can also start something new.
export function lost(worlds) {
  const k = kept.find((x) => !lives(worlds, x))
  if (!k) return null
  put(kept.filter((x) => x !== k))
  return { genome: k.genome, mixed: k.mixed }
}

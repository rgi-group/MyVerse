// The creature last set free is kept aside until it is surely saved. If it is lost before that,
// the lab offers it again. The browser holds it for this tab, so it also outlives a reload.
const KEY = 'myverse-freed'
let kept = null
try { kept = JSON.parse(sessionStorage.getItem(KEY)) } catch { /* nothing kept */ }

function put(v) {
  kept = v
  try { v ? sessionStorage.setItem(KEY, JSON.stringify(v)) : sessionStorage.removeItem(KEY) } catch { /* kept until the page closes */ }
}
// Its number can change when it is saved later, so it is known by its DNA and by not being there before.
const lives = (worlds) => !!worlds[kept.world]?.creatures.some((c) => c.genome === kept.genome && !kept.before.includes(c.id))

export const keep = (world, { genome, mixed }, before) => put({ world, genome, mixed, before: [...before] })
export const forget = () => put(null)
// Everything so far is saved, so a creature that is there is safe.
export function settled(worlds) { if (kept && lives(worlds)) forget() }
// The lost creature, if there is one. It is offered once, so the lab can also start something new.
export function lost(worlds) {
  if (!kept || lives(worlds)) return null
  const { genome, mixed } = kept
  forget()
  return { genome, mixed }
}

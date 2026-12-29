// Bench test for Nova's follow radios. A grown-up runs it on the Raspberry Pi, with MyVerse stopped:
//
//   NOVA_TAG=/dev/serial/by-id/<left>,/dev/serial/by-id/<right> node scripts/tag-bench.mjs --metres 1
//
// It shows the distances live, measures how noisy the radios are, and ends with a plain verdict:
// "can tell left from right at N metres" or "cannot". Do it at 1 m and again at 3 m. See docs/robot.md.
//   --metres N    how far away the tag is held (1 if left out)
//   --seconds N   how long each of the three steps measures (20 if left out, 10 at least)
//   --watch       only show the live readings, until Ctrl-C
import { createInterface } from 'node:readline/promises'
import { createTagReader, createEstimator, judge, bearingError, SURE_MM, BASELINE_MM } from '../server/tag.mjs'

const args = process.argv.slice(2), opt = (name, or) => { const i = args.indexOf(`--${name}`); return i < 0 ? or : Number(args[i + 1]) }
const metres = opt('metres', 1), seconds = Math.max(10, opt('seconds', 20)), watch = args.includes('--watch')
const say = (text = '') => console.log(text)
if (!process.env.NOVA_TAG || !(metres >= 0.5 && metres <= 10) || !Number.isFinite(seconds)) {
  say('Give the radios\' ports in NOVA_TAG, with a comma between, and a distance from 0.5 to 10:')
  say('  NOVA_TAG=/dev/serial/by-id/<left>,/dev/serial/by-id/<right> node scripts/tag-bench.mjs --metres 1')
  process.exit(2)
}

const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length
const spread = (l) => { const m = mean(l); return Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, l.length - 1)) }
const now = () => performance.now()
const raw = createEstimator() // with no trim, to measure the radios' own offset
let fitted = null, ranges = { L: [], R: [] }
const reader = await createTagReader({
  paths: process.env.NOVA_TAG, log: say,
  onRange(id, mm, at) { ranges[id].push(mm); raw.add(id, mm, at); fitted?.add(id, mm, at) },
})
if (!reader) process.exit(2)

const side = (e) => (!e ? 'tag not heard' : !e.sure ? 'cannot tell the direction' : e.bearing > 0 ? `${e.bearing.toFixed(0)} degrees to the right` : e.bearing < 0 ? `${(-e.bearing).toFixed(0)} degrees to the left` : 'straight ahead')
const mm = (r) => (r ? `${(r.mm / 1000).toFixed(3)} m` : '   --   ')
// Looks ten times a second, prints twice a second, and keeps what it saw.
async function measure(ms, estimator) {
  const seen = [], diffs = []
  ranges = { L: [], R: [] }
  const end = now() + ms
  for (let i = 0; now() < end; i++) {
    await new Promise((ok) => setTimeout(ok, 100))
    const e = estimator.estimate(now()), s = reader.status()
    seen.push(e)
    if (e) diffs.push(e.diff)
    if (i % 5 === 0) say(`  left ${mm(s.left)}   right ${mm(s.right)}   difference ${e ? `${e.diff >= 0 ? '+' : ''}${e.diff.toFixed(0)} mm` : '--'}   noise ${e && Number.isFinite(e.noise) ? `${e.noise.toFixed(0)} mm` : '--'}   ${side(e)}`)
  }
  return { seen, diffs, ranges, status: reader.status() }
}
const done = (code) => { reader.close(); process.exit(code) }
process.on('SIGINT', () => done(130))

say('Waiting for both radios and the tag...')
for (let i = 0; i < 150 && !(reader.status().left && reader.status().right); i++) await new Promise((ok) => setTimeout(ok, 100))
const first = reader.status()
if (first.twins) { say('Both radios say they are the same side. Load the "left" sketch into one and the "right" sketch into the other.'); done(2) }
if (!first.left || !first.right) {
  say(`Not heard: ${[!first.left && 'the left radio', !first.right && 'the right radio'].filter(Boolean).join(' and ')}. ${first.open} of ${first.ports} ports are open, ${first.bad} lines could not be read.`)
  say('Check the leads, that the tag has power, and that each board has its own sketch.')
  say(`VERDICT: cannot tell left from right at ${metres} metres.`)
  done(1)
}
if (watch) { for (;;) await measure(60000, raw) }

const ask = createInterface({ input: process.stdin, output: process.stdout })
say(`\nNova stands on the floor, switched on, with its body closed. Measure from the middle of its back hump.`)
await ask.question(`Step 1 of 3. Hold the tag ${metres} m STRAIGHT AHEAD of Nova, as high as it is worn. Keep it still. Then press Enter. `)
const ahead = await measure(seconds * 1000, raw)
if (ahead.diffs.length < 20) { say('The tag was heard too seldom to measure anything.'); say(`VERDICT: cannot tell left from right at ${metres} metres.`); done(1) }
const trim = Math.round(mean(ahead.diffs)), one = Math.max(spread(ahead.ranges.L), spread(ahead.ranges.R)), rate = Math.min(ahead.ranges.L.length, ahead.ranges.R.length) / seconds
say(`\n  Each radio gave ${rate.toFixed(1)} readings a second. One reading is off by about ${one.toFixed(0)} mm (held still, so the real figure in play is worse).`)
say(`  Left and right differ by ${trim} mm with the tag straight ahead. That is the radios' own offset.`)
say(`  For the direction, one reading may be off by about 25 mm at most. These sums say ${bearingError(one, { pairs: Math.max(1, Math.round(rate / 2)) }).sure ? 'that is enough' : 'that is not enough'}.`)
if (Math.abs(trim) > BASELINE_MM) say(`  An offset of more than ${BASELINE_MM} mm is very large. Set each board's antenna delay first (docs/robot.md).`)

fitted = createEstimator({ trim })
const sideways = (metres / 2).toFixed(2)
await ask.question(`\nStep 2 of 3. Move the tag ${sideways} m to Nova's LEFT, still ${metres} m ahead. Keep it still. Then press Enter. `)
const left = await measure(seconds * 1000, fitted)
await ask.question(`\nStep 3 of 3. Now ${sideways} m to Nova's RIGHT of the middle, still ${metres} m ahead. Keep it still. Then press Enter. `)
const right = await measure(seconds * 1000, fitted)
ask.close()

const verdict = judge({ left: left.seen, right: right.seen }), pc = (x) => `${(100 * x).toFixed(0)}%`
say(`\n  Right side told in ${pc(verdict.good)} of looks, wrong side in ${pc(verdict.bad)}, no answer in ${pc(verdict.quiet)}.`)
say(`  The reader answers only when its smoothed difference is sure to ${SURE_MM} mm, which is 15 degrees.`)
if (verdict.swapped) say('  Left and right came out the wrong way round every time: the two radios are in each other\'s place. Put each in the other\'s place, or load each with the other\'s sketch. Swapping USB leads changes nothing.')
if (verdict.can) {
  say(`\nVERDICT: can tell left from right at ${metres} metres.`)
  say(`Start MyVerse with NOVA_TAG_TRIM=${trim}. If the test at another distance gives an offset more than 10 mm away from ${trim}, the radios are not good enough to follow.`)
  say('This was a still tag in clear view. A child who walks, turns away or has the tag behind an arm is harder. Try following with a grown-up first.')
} else say(`\nVERDICT: cannot tell left from right at ${metres} metres.\nFollowing will not work like this, and Nova will only say that it cannot find the tag.`)
done(verdict.can ? 0 : 1)

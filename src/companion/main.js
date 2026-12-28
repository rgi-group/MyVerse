import { connect } from '../shared/link.js'
import { drawFace, speak } from '../shared/face.js'
import { STOPS } from '../shared/stops.js'

const $ = (id) => document.getElementById(id)
const LIKES = { stars: 'Stars', planets: 'Planets', life: 'Life', build: 'Building' }
let settings = null, tapped = false, body = false, lost = false, quiz = null, roam = { following: false, canFollow: false, stop: null }, held = null, resets = 0, run
// Each switch, and what it was set to here without an answer yet (asked), or with one but not saved yet (pending).
const SWITCHES = { voice: 'voice', motion: 'motion', roam: 'roam-on' }
let asked = {}, pending = {}, healthy = true, back = false

drawFace($('face'))
const link = connect((m) => {
  if (m.settings || m.t === 'saved') hearSwitches(m)
  if (m.t === 'state') { if (m.run !== run) $('nickname').value = m.settings.nickname; run = m.run; showNova(m.nova); showSettings(m.settings); showResets(m.resets); showQuiz(m.quiz) } // the quiz last, so its question is there whatever was just said
  if (m.t === 'settings') showSettings(m.settings)
  // Quiet at once. The switch itself still shows what is saved.
  if (m.t === 'voice') { settings.voice = m.voice; if (!m.voice) speak('') }
  if (m.t === 'nova') {
    showNova(m.nova)
    if (m.say) $('say').textContent = m.say
    showQuiz(m.quiz)
    // Speaks only on a phone someone has touched, so a tablet and a phone do not talk over each other,
    // and not at all when the robot is there to do the talking.
    if (m.say && tapped && !body && settings?.voice) speak(m.say)
  }
  if (m.t === 'link') {
    $('where').textContent = m.online ? 'Connected to your base station. Everything is stored there, at home.'
      : m.local ? 'No base station found. Progress is stored in this browser only, and shared with the game in this browser.' : 'Lost the base station. Trying again.'
    const gone = !m.online && !m.local
    if (m.online) back = true
    if (gone !== lost) {
      lost = gone
      $('say').textContent = lost ? 'I cannot hear the base station. Trying again.' : 'There you are! I can hear you again.'
      showQuiz(quiz)
    }
    showSwitches()
  }
  if (m.t === 'body') { body = m.connected; if (body) speak(''); showRoam() }
  if (m.t === 'roam') { roam = m; showRoam() }
  if (m.t === 'saved') { $('unerased').hidden = !m.erasing; $('unsaved').hidden = m.ok || !!m.erasing }
})

// Fewer than before means that the last start over was lost before it was saved.
function showResets(n) {
  if (n < resets) $('say').textContent = 'Starting over was not saved, so the old adventure is back.'
  resets = n
}
function showQuiz(q) {
  quiz = q
  const ask = []
  if (q && !$('say').textContent.includes(q.q)) {
    ask.push(document.createElement('p'))
    ask[0].textContent = q.q
  }
  $('quiz').replaceChildren(...ask, ...(q?.options ?? []).map((o) => {
    const b = document.createElement('button')
    b.textContent = o
    b.onclick = () => link.send({ t: 'answer', choice: o, quiz: q.id, run })
    return b
  }))
}
function showNova(n) {
  drawFace($('face'), n.mood)
  $('stage').textContent = `Nova the ${n.stage}`
  $('level').textContent = `Level ${n.level}`
  $('progress').style.width = `${Math.round(n.progress * 100)}%`
  $('mission').textContent = n.mission ? `Mission: ${n.mission.text}${n.mission.need > 1 ? ` (${n.mission.have} of ${n.mission.need})` : ''}` : 'Every mission is done. The universe is yours!'
  const top = Math.max(5, ...Object.values(n.interests))
  $('likes').innerHTML = Object.entries(LIKES).map(([k, l]) => `<div class="stat"><span>${l}</span><div class="bar"><i style="width:${Number(n.interests[k]) / top * 100}%"></i></div></div>`).join('')
  $('learned').textContent = `${n.facts} of ${n.factsTotal} space facts found. ${n.remembered} remembered well. ${n.missionsDone} missions finished.`
}
function showSettings(s) {
  settings = s
  if (document.activeElement !== $('nickname')) $('nickname').value = s.nickname
  $('sound').checked = s.sound
  if (!s.voice) speak('')
  showSwitches()
  showRoam()
  $('playMinutes').value = String(s.playMinutes)
}

// Off counts only once it is stored: until then a restart could switch it on again.
function hearSwitches(m) {
  const was = pending, open = m.pending ?? {}, all = m.settings
  if (m.t === 'saved') healthy = m.ok
  for (const [k, id] of Object.entries(SWITCHES)) {
    if (k in open) delete asked[k] // the base station has it, and says itself when it is saved
    else if (k in was) {
      if (settings && !all) settings[k] = was[k]
      if (!(k in asked)) $(`${id}-note`).textContent = 'Saved.'
    }
    if (!all || !(k in asked) || k in open) continue
    if ((all[k] === true) === asked[k]) { delete asked[k]; $(`${id}-note`).textContent = 'Saved.' }
    else if (m.t === 'state' && back) { delete asked[k]; $(`${id}-note`).textContent = 'That did not reach Nova. Please set it again.' }
  }
  pending = open
  if (m.t === 'state') back = false
  if (settings && !all) { showSwitches(); showRoam() }
}
const wanted = (k) => asked[k] ?? pending[k]
function showSwitches() {
  for (const [k, id] of Object.entries(SWITCHES)) {
    const want = wanted(k), open = want !== undefined
    $(id).checked = open ? want : settings?.[k] === true
    $(id).indeterminate = open // a dash, neither on nor off
    if (!open) continue
    $(`${id}-note`).textContent = k in asked ? (lost ? `No connection, so this has not changed yet.${want || k === 'voice' ? '' : ' To stop the robot now, switch off its power.'}` : 'Saving. Please wait.')
      : healthy ? (want ? 'Saving. It goes on once it is saved.' : 'It is off now. Saving. Please wait.')
        : want ? 'This could not be saved, so it stays off. Trying again.'
          : 'It is off now, but this could not be saved. It may come on again after a restart. Trying again.'
  }
}
function setSwitch(k, on) {
  asked[k] = on
  showSwitches()
  showRoam()
  link.send({ t: 'settings', [k]: on })
}

$('face').onclick = () => { tapped = true; link.send({ t: 'touch' }) }
const a = 6 + Math.floor(Math.random() * 7), b = 6 + Math.floor(Math.random() * 7)
$('sum').textContent = `${a} \u00d7 ${b}`
$('unlock').onsubmit = (e) => {
  e.preventDefault()
  if (Number($('gate-answer').value) !== a * b) { $('gate-answer').value = ''; return }
  $('gate').hidden = true
  $('settings').hidden = false
}
// A name typed in an adventure that has since been erased goes with it: the field is emptied above,
// and a name already on its way is left out by the adventure it names.
$('nickname').onchange = (e) => link.send({ t: 'settings', nickname: e.target.value, run })
$('sound').onchange = (e) => link.send({ t: 'settings', sound: e.target.checked })
$('voice').onchange = (e) => { if (!e.target.checked) speak(''); setSwitch('voice', e.target.checked) }
$('motion').onchange = (e) => setSwitch('motion', e.target.checked)
$('roam-on').onchange = (e) => setSwitch('roam', e.target.checked)
$('playMinutes').onchange = (e) => link.send({ t: 'settings', playMinutes: Number(e.target.value) })
// The start over names the adventure that was on screen at the first tap, so it cannot erase a newer one.
let sure = false, erase
$('reset').onclick = (e) => {
  if (!sure) { sure = true; erase = run; e.target.textContent = 'Tap again to erase everything'; setTimeout(() => { sure = false; e.target.textContent = 'Start over' }, 4000); return }
  link.send({ t: 'reset', run: erase })
}

// Driving. The robot only moves while a button is held: each message keeps the wheels turning
// for half a second, so letting go, a locked phone or a lost connection all stop it.
function showRoam() {
  const on = body && settings?.roam === true && settings?.motion === true && wanted('motion') !== false && wanted('roam') !== false
  $('roam').hidden = !on
  if (!on) letGo()
  $('follow').hidden = !roam.canFollow
  $('follow').setAttribute('aria-pressed', String(roam.following))
  $('follow').textContent = roam.following ? 'Stop following' : 'Follow me'
  $('roam-note').textContent = roam.following ? 'Nova is following the wrist tag.'
    : roam.canFollow ? 'Hold an arrow to drive. Let go to stop.' : 'Hold an arrow to drive. Let go to stop. Following needs the wrist tag, which is not set up yet.'
  const why = STOPS[roam.stop] ?? ''
  if ($('roam-stop').textContent !== why) $('roam-stop').textContent = why // unchanged words are not read out again
}
let stepping = false // a keyboard step owns the drive, so a pointer leaving a button must not end it
function letGo() {
  if (held === null) return
  clearInterval(held)
  held = null
  stepping = false
  link.send({ t: 'stop' })
}
for (const b of $('pad').querySelectorAll('[data-x]')) {
  const go = () => link.send({ t: 'drive', x: Number(b.dataset.x), y: Number(b.dataset.y) })
  b.onpointerdown = (e) => { e.preventDefault(); letGo(); go(); held = setInterval(go, 200) }
  const lift = () => { if (!stepping) letGo() }
  for (const end of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(end, lift)
  // For keyboards and switches: one press is one short step. It counts as held until the step is over, so leaving the page stops it too.
  b.onclick = (e) => { if (e.detail === 0) { clearInterval(held); go(); stepping = true; held = setTimeout(() => { held = null; stepping = false }, 600) } }
}
$('halt').onclick = () => { letGo(); link.send({ t: 'stop' }) }
$('follow').onclick = () => link.send({ t: 'follow', on: !roam.following })
addEventListener('blur', letGo)
document.addEventListener('visibilitychange', () => { if (document.hidden) letGo() })

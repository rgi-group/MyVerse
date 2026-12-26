// Talks to Nova's body: an Arduino over USB serial, and optionally espeak-ng for a voice.
// Line protocol, documented in docs/robot.md. With no Arduino everything still runs.
import { spawn } from 'node:child_process'

export const MOODS = ['happy', 'curious', 'wow', 'love', 'think', 'sleepy']

export async function createBody({ path, speech, log, onTouch, onStatus, Serial }) {
  let port = null, ready = false, closed = false, retry = null, talking = null, talkTimer = null, motion = true
  const SerialPort = Serial ?? (path ? (await import('serialport').catch(() => null))?.SerialPort : null)
  if (path && !SerialPort) log('The serialport package is not installed, so the robot body is off.')

  const send = (line) => { if (ready) port.write(`${line}\n`) }
  const allow = () => send(`E ${motion ? 1 : 0}`)
  const setReady = (v) => { if (ready !== v) { ready = v; onStatus(v) } }

  function open() {
    if (closed || !SerialPort) return
    let buffer = ''
    // 9600 baud on purpose: the LED library pauses interrupts and faster bytes get lost.
    const mine = (port = new SerialPort({ path, baudRate: 9600, autoOpen: false }))
    const lost = () => {
      if (port !== mine) return
      port = null
      setReady(false)
      if (!closed) retry = setTimeout(open, 3000)
    }
    mine.on('error', (e) => log(`Robot body: ${e.message}`))
    mine.on('close', lost)
    mine.on('data', (chunk) => {
      if (closed) return
      buffer = (buffer + chunk.toString('latin1')).slice(-256)
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines.map((l) => l.trim())) {
        if (line === 'R') { setReady(true); allow() }
        if (line.startsWith('T ')) onTouch(line.slice(2))
      }
    })
    mine.open((e) => {
      if (e) { log(`Robot body not found on ${path}: ${e.message}`); lost() } else if (closed) mine.close()
    })
  }
  open()
  // The Arduino stops moving unless it is told "E 1" at least every 5 seconds. Repeating the
  // setting also means that one lost line cannot leave the motors on after "motion off".
  const beat = setInterval(allow, 2000)

  function hush() {
    clearTimeout(talkTimer)
    talking?.kill()
    talking = null
    send('S 0')
  }

  return {
    connected: () => ready,
    settings(s) {
      motion = s.motion
      allow()
      if (!s.voice) hush()
    },
    react({ mood, say }, settings) {
      if (MOODS.includes(mood)) send(`M ${mood}`)
      hush()
      if (!say) return
      send('S 1')
      if (speech && settings.voice) {
        // Arguments go straight to the program, never through a shell. "--" ends the options.
        const mine = (talking = spawn('espeak-ng', ['-s', '145', '-p', '70', '--', say], { stdio: 'ignore' }))
        mine.on('error', () => log('espeak-ng is not installed: sudo apt install espeak-ng'))
        mine.on('close', () => { if (talking === mine) { talking = null; send('S 0') } })
      } else talkTimer = setTimeout(() => send('S 0'), Math.min(8000, 60 * say.length))
    },
    close() {
      closed = true
      clearInterval(beat); clearTimeout(retry)
      hush()
      if (port?.isOpen) port.close()
    },
  }
}

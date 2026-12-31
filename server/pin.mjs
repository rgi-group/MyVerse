// The base station's grown-up PIN. It has its own file next to the saved universe, so it is never part of
// what is sent to the game, a start over keeps it, and deleting that one file is the way back from a forgotten PIN.
import { readFile, unlink } from 'node:fs/promises'
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import path from 'node:path'
import { createKeeper } from '../src/shared/lock.js'

export const PIN_FILE = 'grown-up-pin.json'
const COST = 2 ** 15 // about 32 MB for a moment, which a small Raspberry Pi can spare
const slow = promisify(scrypt)
const scramble = (pin, salt, cost) => slow(pin, salt, 32, { N: cost, r: 8, p: 1, maxmem: 64 * 2 ** 20 })
const fits = (r) => r?.version === 1 && typeof r.salt === 'string' && typeof r.hash === 'string' && Buffer.from(r.hash, 'base64').length === 32 && Number.isInteger(r.cost)

// write(file, text, done): returns once the text is safely on disk. done: called when it has taken the old one's place,
// which can still be followed by an error. syncFolder(file): returns once a removal is safely on disk.
export async function openPin({ folder, write, syncFolder, log, now = () => performance.now() }) {
  const file = path.join(folder, PIN_FILE)
  let record = null
  try {
    record = JSON.parse(await readFile(file, 'utf8'))
    if (!fits(record)) throw new Error('it is not a PIN file')
  } catch (e) {
    // A PIN that cannot be read is still a PIN: nothing opens until someone at the machine removes the file.
    record = e.code === 'ENOENT' ? null : undefined
    if (record === undefined) log(`The grown-up PIN could not be read, so the settings stay locked. To choose a new one, delete ${file} and restart.`)
  }
  return createKeeper({
    now,
    load: () => record,
    async store(next) {
      try {
        // From the moment the file has changed, so has the PIN, also when the disk then fails to confirm it.
        const done = () => { record = next }
        if (next) await write(file, JSON.stringify(next), done)
        else { await unlink(file).catch((e) => { if (e.code !== 'ENOENT') throw e }); done(); await syncFolder(file) }
      } catch (e) { log(`Could not save the grown-up PIN: ${e.message}`); throw e }
    },
    async make(pin) {
      const salt = randomBytes(16)
      return { version: 1, salt: salt.toString('base64'), cost: COST, hash: (await scramble(pin, salt, COST)).toString('base64'), tries: 0 }
    },
    check: async (pin, r) => timingSafeEqual(await scramble(pin, Buffer.from(r.salt, 'base64'), r.cost), Buffer.from(r.hash, 'base64')),
  })
}

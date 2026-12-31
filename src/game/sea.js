import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { seaLight, SUNK } from '../shared/worlds.js'
import { rng, clamp } from '../shared/rng.js'
import { quality } from './quality.js'
import { stick } from './stick.js'
import { subMesh } from './look.js'

// Under the sea. The ship has changed shape into a submarine. The light fades on the way down,
// and the things to scan sit at the depth where they belong. sea is ocean(planet) from the world
// model, look is the paint of the world above. hooks.onGem(i) tells the game a gem was reached.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const TALL = 40, REACH = 56 // the whole dive, and how far from the middle the submarine may go
// The depths the submarine stops at, as parts of the whole dive.
export const LEVELS = [0.04, 0.27, 0.5, 0.75, 1]

const solid = (geo, color, extra = {}) => new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.7, flatShading: true, ...extra }))
const put = (m, x, y, z) => { m.position.set(x, y, z); return m }

// One thing for the scanner. sway(time) moves it a little, where movement is welcome.
function thing(draw, look, r) {
  const g = new THREE.Group()
  let lift = 2, sway = null
  if (draw === 'kelp') {
    const blades = Array.from({ length: 6 }, (_, i) => {
      const tall = 4 + r() * 3.5, blade = solid(new THREE.CylinderGeometry(0.04, 0.2, tall, 5).translate(0, tall / 2, 0), look.flora[i % look.flora.length] ?? new THREE.Color('#5c8a3a'))
      return put(blade, Math.cos(i * 1.05) * 0.7, 0, Math.sin(i * 1.05) * 0.7)
    })
    g.add(...blades)
    lift = 6
    sway = (time) => blades.forEach((b, i) => { b.rotation.z = Math.sin(time * 0.9 + i) * 0.12; b.rotation.x = Math.cos(time * 0.7 + i * 2) * 0.08 })
  } else if (draw === 'jelly') {
    const colour = look.flora[1] ?? new THREE.Color('#ff9ecf')
    const bell = solid(new THREE.SphereGeometry(1.1, 14, 8, 0, 6.2832, 0, Math.PI / 2), colour, { transparent: true, opacity: 0.75, emissive: colour, emissiveIntensity: 0.5, flatShading: false, side: THREE.DoubleSide })
    bell.scale.y = 0.8
    g.add(bell, ...Array.from({ length: 5 }, (_, i) => put(solid(new THREE.CylinderGeometry(0.05, 0.02, 2.2, 5), colour, { emissive: colour, emissiveIntensity: 0.3 }), Math.cos(i * 1.26) * 0.55, -1.1, Math.sin(i * 1.26) * 0.55)))
    lift = 1.6
    sway = (time) => { g.position.y = g.userData.y + Math.sin(time * 0.8) * 0.5; bell.scale.x = bell.scale.z = 1 + Math.sin(time * 1.6) * 0.06 }
  } else if (draw === 'vent') {
    const puffs = [0, 1, 2].map((i) => put(solid(new THREE.IcosahedronGeometry(0.5 + i * 0.25, 0), '#2a2622', { transparent: true, opacity: 0.6 }), 0, 4.4 + i * 1.3, 0))
    g.add(put(solid(new THREE.CylinderGeometry(0.9, 1.5, 1.8, 7), '#3a322c'), 0, 0.9, 0), put(solid(new THREE.CylinderGeometry(0.55, 0.9, 1.6, 7), '#2f2925'), 0, 2.5, 0),
      put(solid(new THREE.CylinderGeometry(0.42, 0.5, 0.5, 7), '#ff7a2a', { emissive: '#ff5a10', emissiveIntensity: 1.2 }), 0, 3.5, 0), ...puffs)
    lift = 7
    sway = (time) => puffs.forEach((p, i) => { p.position.y = 4.2 + ((time * 0.6 + i * 1.3) % 3.9) })
  } else if (draw === 'spike') {
    // Hangs down from the ice.
    for (let i = 0; i < 6; i++) { const tall = 1.5 + r() * 3.5; g.add(put(solid(new THREE.ConeGeometry(0.3 + r() * 0.4, tall, 5).rotateX(Math.PI), '#dff2ff', { roughness: 0.25 }), (r() - 0.5) * 4, -tall / 2, (r() - 0.5) * 4)) }
    lift = -4.5
  } else if (draw === 'crystal') {
    for (let i = 0; i < 4; i++) { const tall = 1.6 + r() * 2.2; g.add(put(solid(new THREE.ConeGeometry(0.4, tall, 5), look.crystal, { roughness: 0.25, emissive: look.crystal, emissiveIntensity: 0.5 }), (r() - 0.5) * 2, tall / 2, (r() - 0.5) * 2)) }
    lift = 4
  } else {
    for (let i = 0; i < 4; i++) { const s = 0.5 + r() * 0.9; g.add(put(solid(new THREE.IcosahedronGeometry(s, 0), look.ground.clone().offsetHSL(0, -0.1, -0.15 + r() * 0.1)), (r() - 0.5) * 3.5, s * 0.5, (r() - 0.5) * 3.5)) }
  }
  return { g, lift, sway }
}

export function createSea(canvas, planet, sea, look, hooks = {}) {
  const r = rng(`sea:${planet.id}`)
  const base = sea.kind === 'methane' ? look.water.clone().lerp(look.horizon, 0.45) : sea.kind === 'ice' ? new THREE.Color('#2f6f9c') : look.water.clone()
  const bright = base.clone().lerp(new THREE.Color('#ffffff'), sea.kind === 'ice' ? 0.05 : 0.3), dark = base.clone().multiplyScalar(0.05), shade = bright.clone()
  const scene = new THREE.Scene()
  scene.background = shade
  scene.fog = new THREE.Fog(shade, 4, 90)
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400)
  const controls = new OrbitControls(camera, canvas)
  Object.assign(controls, { enableDamping: true, enablePan: false, minDistance: 5, maxDistance: 26 })
  const sky = new THREE.HemisphereLight(bright, dark, 1.6)
  scene.add(sky)

  // The top of the sea, seen from below: bright water, or a lid of ice with the hole we came through.
  const roof = new THREE.Mesh(new THREE.CircleGeometry(320, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: sea.kind === 'ice' ? '#bfe2f5' : bright.clone().lerp(new THREE.Color('#ffffff'), 0.5) }))
  roof.position.y = 0.6
  scene.add(roof)
  if (sea.kind === 'ice') scene.add(put(new THREE.Mesh(new THREE.CircleGeometry(4.5, 24).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false })), 0, 0.5, 0))

  const P = Array.from({ length: 4 }, () => [r() * 6.28, 0.04 + r() * 0.08, r() * 6.28])
  const floorY = (x, z) => -(TALL + 3.4) + P.reduce((s, [a, f, p]) => s + Math.sin((x * Math.cos(a) + z * Math.sin(a)) * f + p), 0) * 0.4
  if (sea.floor) {
    const n = quality.level >= 2 ? 36 : 64, geo = new THREE.PlaneGeometry(300, 300, n, n).rotateX(-Math.PI / 2), at = geo.attributes.position
    for (let i = 0; i < at.count; i++) at.setY(i, floorY(at.getX(i), at.getZ(i)))
    geo.computeVertexNormals()
    scene.add(solid(geo, look.shore.clone().lerp(look.ground, 0.4).multiplyScalar(0.8), { roughness: 0.95 }))
  }

  // Sea plants need light, so they stand on a hill that reaches up into the bright water.
  const plant = sea.finds.find((f) => f.draw === 'kelp')
  let mount = null
  if (plant && sea.floor) {
    const a = r() * 6.28, top = -plant.at * TALL - 1.5, low = -(TALL + 6)
    mount = { x: Math.cos(a) * 24, z: Math.sin(a) * 24, top, low, thin: 3, wide: 13 }
    scene.add(put(solid(new THREE.CylinderGeometry(mount.thin, mount.wide, top - low, 9), look.high.clone().multiplyScalar(0.7), { roughness: 0.95 }), mount.x, (top + low) / 2, mount.z))
  }
  // How far from the middle of the hill the submarine is kept, at this height.
  const around = (y) => mount.thin + (mount.wide - mount.thin) * clamp((mount.top - y) / (mount.top - mount.low)) + 2.4
  const sways = []
  const finds = sea.finds.map((f) => {
    const a = r() * 6.28, d = 16 + r() * 26
    let x = Math.cos(a) * d, z = Math.sin(a) * d, y = f.at >= 1 && sea.floor ? floorY(x, z) : f.at <= 0 ? 0.6 : -f.at * TALL
    if (f === plant && mount) ({ x, z, top: y } = mount)
    const { g, lift, sway } = thing(f.draw, look, r)
    g.position.set(x, y, z)
    g.userData.y = y
    if (sway) sways.push(sway)
    scene.add(g)
    return { ...f, pos: g.position, lift }
  })

  // The sunken glow gems, each in a beam of light that runs the whole way down.
  const gems = []
  {
    const body = new THREE.OctahedronGeometry(0.6), beam = new THREE.CylinderGeometry(0.16, 0.16, TALL + 4, 6, 1, true)
    const glow = new THREE.MeshStandardMaterial({ color: '#ffe14d', emissive: '#ffb300', emissiveIntensity: 1.6, roughness: 0.2, flatShading: true, fog: false })
    const light = new THREE.MeshBasicMaterial({ color: '#ffe89a', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide })
    SUNK.forEach((i, k) => {
      const a = (k + r()) / SUNK.length * 6.2832, d = 20 + r() * 28, y = -LEVELS[k % 2 ? 4 : 2] * TALL
      const group = new THREE.Group(), stone = new THREE.Mesh(body, glow), ray = new THREE.Mesh(beam, light)
      stone.scale.y = 1.4
      ray.position.y = -(TALL + 4) / 2 - 0.5 - y
      group.add(stone, ray)
      let x = Math.cos(a) * d, z = Math.sin(a) * d
      if (mount) {
        // Never inside the hill, where the submarine is not let in.
        const ox = x - mount.x, oz = z - mount.z, od = Math.hypot(ox, oz), clear = around(y) + 1
        if (od < clear) { const [ux, uz] = od > 1e-6 ? [ox / od, oz / od] : [Math.cos(a), Math.sin(a)]; x = mount.x + ux * clear; z = mount.z + uz * clear }
      }
      group.position.set(x, y, z)
      scene.add(group)
      gems.push({ i, group, stone, taken: false, asked: null })
    })
  }

  // Tiny bits drifting in the water. Fewer on a slower device, and still for those who asked for less movement.
  const bits = new Float32Array((quality.level >= 3 ? 110 : 240) * 3)
  for (let i = 0; i < bits.length; i++) bits[i] = (r() - 0.5) * 50
  const snow = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(bits, 3)), new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, transparent: true, opacity: 0.45, depthWrite: false }))
  snow.frustumCulled = false
  scene.add(snow)

  // One lamp on the nose to see by, and a small one so the submarine itself is never lost in the dark.
  const sub = subMesh(), lamp = new THREE.PointLight('#fff3d0', 130, 40, 1.6), glow = new THREE.PointLight('#fff3d0', 9, 10, 1.4)
  sub.rotation.order = 'YXZ'
  lamp.position.set(0, 0.4, 3.4)
  glow.position.set(0, 3, -0.5)
  sub.add(lamp, glow)
  scene.add(sub)
  const pos = new THREE.Vector3(0, -0.5, 0)
  let level = 0, goal = null, heading = 0.6, left = 0, scanAge = 9, marks = []
  camera.position.set(9, -1.2, 13)
  controls.target.copy(pos)

  const pulse = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshBasicMaterial({ color: '#9ff6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }))
  pulse.visible = false
  scene.add(pulse)

  const move = (by) => { const next = clamp(level + by, 0, LEVELS.length - 1); if (next === level) return false; level = next; return true }
  const keys = new Set()
  const typing = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.querySelector('dialog[open]')
  const onKey = (e) => {
    if (!controls.enabled) { keys.clear(); return }
    if (e.type === 'keydown' && !e.repeat && !typing() && !e.ctrlKey && !e.metaKey && !e.altKey && /^(KeyF|KeyR|PageDown|PageUp)$/.test(e.code)) { e.preventDefault(); move(e.code === 'KeyF' || e.code === 'PageDown' ? 1 : -1) }
    if (e.type === 'keyup' || typing()) keys.delete(e.code); else if (/^(Arrow|Key[WASD]$)/.test(e.code)) { keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault() }
  }
  const onBlur = () => keys.clear()
  addEventListener('keydown', onKey)
  addEventListener('keyup', onKey)
  addEventListener('blur', onBlur)

  // A tap is read on a sheet through the submarine: flat at its own depth when the camera looks down or up at it,
  // upright and facing the camera when it looks from the side. FAR is how far a tap on the flat sheet may send it.
  const ray = new THREE.Raycaster(), sheet = new THREE.Plane(), FAR = 45
  const spot = new THREE.Vector3(), foot = new THREE.Vector3()
  const hit = new THREE.Vector3(), step = new THREE.Vector3(), side = new THREE.Vector3()
  const metres = () => clamp(-pos.y / TALL) * sea.deep

  return {
    scene, camera, controls, levels: LEVELS.length,
    sync(world) { for (const g of gems) g.taken = !!world.gems?.includes(g.i) },
    // Steers toward the tapped spot. The submarine keeps its depth.
    goTo(x, y, w, h) {
      camera.updateMatrixWorld()
      ray.setFromCamera(new THREE.Vector2(x / w * 2 - 1, 1 - y / h * 2), camera)
      const line = ray.ray
      // A tap on the beam of a gem, or on a thing near enough to see, steers to it. A finger is wider far away.
      let best = null, miss = 1
      const aim = (at, gap, reach) => { const k = gap / Math.max(reach, 0.03 * hit.distanceTo(line.origin)); if (k < miss) { miss = k; best = at } }
      for (const g of gems) if (g.group.visible) aim(g.group.position, Math.sqrt(line.distanceSqToSegment(spot.copy(g.group.position).setY(0.5), foot.copy(g.group.position).setY(-TALL - 4), hit)), 1.2)
      for (const f of finds) { spot.copy(f.pos).y += f.lift / 2; line.closestPointToPoint(spot, hit); if (hit.distanceTo(line.origin) < scene.fog.far) aim(f.pos, hit.distanceTo(spot), 2.5) }
      if (best) { goal = { x: best.x, z: best.z }; return true }
      // Seen from the side the flat sheet is nearly edge on, and a finger's width on it is half the sea.
      // Then the tap says only how far to the left or the right.
      const steep = Math.abs(camera.position.y - pos.y) / camera.position.distanceTo(pos) >= 0.25
      sheet.setFromNormalAndCoplanarPoint(side.set(0, 1, 0), pos)
      if (!steep || !line.intersectPlane(sheet, hit) || Math.hypot(hit.x - pos.x, hit.z - pos.z) > FAR) {
        sheet.setFromNormalAndCoplanarPoint(camera.getWorldDirection(side), pos)
        if (!line.intersectPlane(sheet, hit)) return false
      }
      const d = Math.hypot(hit.x, hit.z), k = d > REACH ? REACH / d : 1
      goal = { x: hit.x * k, z: hit.z * k }
      return true
    },
    // Steers to a thing the scanner has named, when its name is tapped.
    steer(at) { goal = { x: at.x, z: at.z } },
    deeper: () => move(1),
    higher: () => move(-1),
    level: () => level,
    depth: metres,
    // True once the submarine has stopped at its deepest level.
    atBottom: () => level === LEVELS.length - 1 && pos.y + LEVELS[level] * TALL < 1.5,
    // A scanner pulse, as on land: the different things close by, and the way to the nearest gem.
    scan() {
      if (scanAge < 1.8) return null
      scanAge = 0
      pulse.position.copy(pos)
      marks = finds.map((f) => [f, f.pos.distanceTo(pos)]).filter((f) => f[1] < 30).sort((a, b) => a[1] - b[1]).slice(0, 4).map(([f]) => f)
      const out = marks.map(({ name, fact, real, shape }) => ({ name, fact, real, shape }))
      const gem = gems.filter((g) => !g.taken && g.asked == null).map((g) => [g, Math.hypot(g.group.position.x - pos.x, g.group.position.z - pos.z)]).sort((a, b) => a[1] - b[1])[0]
      if (gem) {
        const dy = gem[0].group.position.y - pos.y
        marks = [...marks, { name: 'Glow gem', pos: gem[0].group.position, lift: 1.2 }]
        out.push({ name: 'Glow gem', fact: `The nearest one is about ${Math.max(1, Math.round(gem[1] / 0.7))} steps away${dy < -3 ? ', and deeper down' : dy > 3 ? ', and higher up' : ''}. Look for its beam of light.`, real: false, shape: 'gem' })
      }
      return out
    },
    update(dt, time) {
      let mx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
      let mz = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)
      if (controls.enabled) { mx += stick.x; mz += stick.y } // the thumb pad on a touch screen
      let moving = false
      if (mx || mz) {
        goal = null
        camera.getWorldDirection(step).setY(0)
        if (step.lengthSq() < 1e-6) step.set(0, 0, -1) // looking straight up or down
        step.normalize()
        side.set(-step.z, 0, step.x)
        step.multiplyScalar(mz).addScaledVector(side, mx).normalize()
        moving = true
      } else if (goal) {
        step.set(goal.x - pos.x, 0, goal.z - pos.z)
        left = step.length()
        if (left < 0.35) goal = null; else { step.normalize(); moving = true }
      }
      if (moving) {
        const pace = Math.min(9 * dt, goal ? left : Infinity)
        pos.x += step.x * pace; pos.z += step.z * pace
        heading = Math.atan2(step.x, step.z)
      }
      const d = Math.hypot(pos.x, pos.z)
      if (d > REACH) { pos.x *= REACH / d; pos.z *= REACH / d }
      const want = -LEVELS[level] * TALL, dy = want - pos.y
      pos.y += clamp(dy, -6 * dt, 6 * dt)
      if (mount && pos.y < mount.top + 2.2) {
        // Steers around the hill instead of through it.
        const wide = around(pos.y), ox = pos.x - mount.x, oz = pos.z - mount.z, od = Math.hypot(ox, oz) || 1
        if (od < wide) { pos.x = mount.x + ox / od * wide; pos.z = mount.z + oz / od * wide; if (goal && Math.hypot(goal.x - mount.x, goal.z - mount.z) < wide) goal = null }
      }
      if (sea.floor) pos.y = Math.max(pos.y, floorY(pos.x, pos.z) + 1.7)
      sub.position.copy(pos)
      if (!calm) sub.position.y += Math.sin(time * 1.3) * 0.12
      sub.rotation.y += Math.atan2(Math.sin(heading - sub.rotation.y), Math.cos(heading - sub.rotation.y)) * Math.min(1, dt * 5)
      sub.rotation.x += (clamp(-dy / 6, -0.3, 0.3) - sub.rotation.x) * Math.min(1, dt * 4)
      if (!calm && (moving || Math.abs(dy) > 0.05)) sub.userData.prop.rotation.z += dt * 14
      if (!calm) for (const s of sways) s(time)

      for (const g of gems) {
        const at = g.group.position, near = Math.hypot(at.x - pos.x, at.z - pos.z) < 2.6 && Math.abs(at.y - pos.y) < 2.6
        // Asks once, and asks again later if the answer never came.
        if (near && !g.taken && g.asked == null) { g.asked = time; hooks.onGem?.(g.i) }
        if (g.asked != null && time - g.asked > 5) g.asked = null
        g.group.visible = !g.taken && g.asked == null
        if (g.group.visible && !calm) { g.stone.rotation.y = time * 1.5 + g.i; g.stone.position.y = Math.sin(time * 2 + g.i) * 0.25 }
      }
      scanAge += dt
      pulse.visible = scanAge < 1.8
      if (pulse.visible) { pulse.scale.setScalar(1 + scanAge * 18); pulse.material.opacity = 0.22 * (1 - scanAge / 1.8) }
      if (scanAge > 10) marks = []

      step.copy(pos).sub(controls.target)
      controls.target.add(step)
      camera.position.add(step)
      controls.update(dt)
      camera.position.y = clamp(camera.position.y, sea.floor ? floorY(camera.position.x, camera.position.z) + 0.8 : -TALL - 12, -0.6)

      // The deeper, the darker: the water, the mist and the light from above all fade together.
      const k = seaLight(sea, metres())
      shade.copy(dark).lerp(bright, k)
      scene.fog.color.copy(shade)
      scene.fog.far = 30 + 70 * k
      sky.intensity = 0.2 + 1.5 * k

      const a = snow.geometry.attributes.position
      for (let i = 0; i < a.count; i++) {
        if (!calm) a.setY(i, a.getY(i) - dt * (0.2 + (i % 5) * 0.06))
        for (let c = 0; c < 3; c++) { const v = a.getComponent(i, c) - camera.position.getComponent(c); if (Math.abs(v) > 25) a.setComponent(i, c, camera.position.getComponent(c) - Math.sign(v) * 25) }
      }
      a.needsUpdate = true
    },
    labels: () => (scanAge > 0.6 ? marks.map((f, i) => ({ name: f.name, id: `s${i}${f.name}`, pos: f.pos, lift: f.lift })) : []),
    dispose() {
      removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); removeEventListener('blur', onBlur)
      controls.dispose()
      scene.traverse((m) => { m.geometry?.dispose(); for (const x of [m.material].flat()) x?.dispose(); if (m.isLight) m.dispose() })
    },
  }
}

import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { environment, ocean, SUNK } from '../shared/worlds.js'
import { rng, clamp } from '../shared/rng.js'
import { LIMITS, GEMS } from '../shared/universe.js'
import { creatureMesh, animateCreature, isSharedGeometry } from './creature.js'
import { planetPalette } from './system.js'
import { quality } from './quality.js'
import { stick } from './stick.js'
import { worldLook, skyDome, skyPlanet, scatter, shipMesh, roverMesh, explorerMesh, droneMesh } from './look.js'

const COLOURS = { red: '#ff5a36', yellow: '#ffc933', teal: '#16a394', white: '#f7f4f0', ink: '#3b3047' }

function noise2(seed) {
  const r = rng(seed), P = Array.from({ length: 6 }, () => [r() * 6.28, r() * 0.13 + 0.05, r() * 6.28])
  return (x, z) => P.reduce((s, [a, f, p], i) => s + Math.sin((x * Math.cos(a) + z * Math.sin(a)) * f * (1 + i * 0.4) + p) / (1 + i * 0.5), 0) / 3
}

function prop(kind) {
  const g = new THREE.Group()
  const mesh = (geo, color, x, y, z, extra = {}) => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra }))
    m.position.set(x, y, z); m.castShadow = true
    g.add(m)
    return m
  }
  if (COLOURS[kind]) {
    mesh(new THREE.BoxGeometry(0.98, 0.98, 0.98), COLOURS[kind], 0, 0.5, 0).receiveShadow = true
  } else if (kind === 'glass') mesh(new THREE.BoxGeometry(0.98, 0.98, 0.98), '#bfeef2', 0, 0.5, 0, { transparent: true, opacity: 0.45, roughness: 0.1 })
  else if (kind === 'dome') {
    mesh(new THREE.CylinderGeometry(2.1, 2.2, 0.25, 32), '#f7f4f0', 0, 0.12, 0)
    mesh(new THREE.SphereGeometry(2, 32, 16, 0, 6.2832, 0, Math.PI / 2), '#c9f1f5', 0, 0.2, 0, { transparent: true, opacity: 0.32, roughness: 0.05, side: THREE.DoubleSide }).castShadow = false
    mesh(new THREE.TorusGeometry(2, 0.05, 8, 40, Math.PI), '#ff5a36', 0, 0.2, 0)
  } else if (kind === 'telescope') {
    for (let i = 0; i < 3; i++) { const l = mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 8), '#3b3047', Math.cos(i * 2.09) * 0.25, 0.6, Math.sin(i * 2.09) * 0.25); l.rotation.set(Math.sin(i * 2.09) * -0.35, 0, Math.cos(i * 2.09) * 0.35) }
    const t = mesh(new THREE.CylinderGeometry(0.24, 0.17, 1.4, 20), '#f7f4f0', 0, 1.4, 0); t.rotation.set(0.7, 0, 0)
    const r = mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.14, 20), '#ff5a36', 0, 1.9, 0.42); r.rotation.set(0.7, 0, 0)
  } else if (kind === 'rocket') {
    mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.9, 24), '#f7f4f0', 0, 1.4, 0)
    mesh(new THREE.ConeGeometry(0.42, 0.9, 24), '#ff5a36', 0, 2.8, 0)
    mesh(new THREE.SphereGeometry(0.17, 16, 12), '#16a394', 0, 1.8, 0.36)
    for (let i = 0; i < 3; i++) { const f = mesh(new THREE.BoxGeometry(0.08, 0.8, 0.5), '#ff5a36', Math.sin(i * 2.09) * 0.5, 0.45, Math.cos(i * 2.09) * 0.5); f.rotation.y = i * 2.09 }
  } else if (kind === 'tree') {
    mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.9, 8), '#7a4f33', 0, 0.45, 0)
    mesh(new THREE.IcosahedronGeometry(0.6, 1), '#4caf50', 0, 1.3, 0, { flatShading: true })
    mesh(new THREE.IcosahedronGeometry(0.4, 1), '#6cc56f', 0.2, 1.8, 0.1, { flatShading: true })
  } else if (kind === 'lamp') {
    mesh(new THREE.CylinderGeometry(0.05, 0.08, 1.4, 10), '#3b3047', 0, 0.7, 0)
    mesh(new THREE.SphereGeometry(0.24, 20, 14), '#ffe9a0', 0, 1.5, 0, { emissive: '#ffc933', emissiveIntensity: 1.3 })
  }
  return g
}
function free(o) {
  o.traverse((m) => {
    if (m.geometry && !isSharedGeometry(m.geometry)) m.geometry.dispose()
    for (const x of [m.material].flat()) x?.dispose()
    if (m.isInstancedMesh || m.isLight) m.dispose() // a light frees its shadow map
  })
  o.removeFromParent()
}

const SUN = new THREE.Vector3(-0.4, 0.28, -0.87).normalize()
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v) }
const HOME = { x: 2, z: 5 }, REACH = 330

// A whole landscape to walk across. The middle is kept flat for building; hills, lakes and
// mountains lie beyond. siblings are the other planets of this star, shown in the sky.
// hooks.onGem(i) and hooks.onJump() tell the game what the explorer did.
export function createSurface(canvas, planet, sunColour, siblings = [], hooks = {}) {
  const env = environment(planet), palette = planetPalette(planet), look = worldLook(planet, palette), hill = noise2(`land:${planet.id}`)
  const cloudy = planet.type === 'gas' || planet.type === 'icegiant'
  const sea = cloudy || !look.water ? null : planet.type === 'lava' ? 'lava' : planet.type === 'ice' ? 'ice' : planet.type === 'titan' ? 'water' : !env.dome && env.water > 0.3 ? 'water' : null
  const waterLevel = sea ? -1.2 : -99, reach = cloudy ? 18 : REACH
  const sunTint = new THREE.Color().setRGB(...sunColour).lerp(new THREE.Color('#fff'), 0.5)
  const scene = new THREE.Scene()
  scene.fog = look.stars === 1 ? null : new THREE.Fog(look.horizon, 50, 430)
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2400)
  camera.position.set(HOME.x + 9, 4.2, HOME.z + 13)
  const controls = new OrbitControls(camera, canvas)
  Object.assign(controls, { enableDamping: true, enablePan: false, minDistance: 3, maxDistance: 60, maxPolarAngle: 1.58 })
  controls.target.set(HOME.x, 1.2, HOME.z)

  scene.add(new THREE.HemisphereLight(look.horizon.clone().lerp(new THREE.Color('#fff'), 0.4), look.ground, look.stars === 1 ? 0.9 : 1.5))
  const sun = new THREE.DirectionalLight(sunTint, 2.7)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(quality.level >= 2 ? 1024 : 2048)
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, far: 220 })
  sun.shadow.normalBias = 0.05
  scene.add(sun, sun.target)

  // The sky travels with the camera, so it always looks far away.
  const sky = new THREE.Group()
  sky.add(skyDome(look, SUN, sunTint))
  // A moon has its planet hanging in the sky.
  const parent = planet.moonOf && siblings.find((p) => p.name === planet.moonOf)
  if (!look.real || parent) {
    const mine = siblings.findIndex((p) => p.id === planet.id)
    const near = parent ? [[parent]] : siblings.map((p, i) => [p, Math.abs(i - mine)]).filter(([p]) => p.id !== planet.id).sort((a, b) => a[1] - b[1]).slice(0, 2)
    near.forEach(([p], i) => {
      const radius = (i ? 60 : 150) * clamp(p.radius ** 0.3, 0.7, 1.8)
      const ball = skyPlanet(p.id === 'sol:Earth' ? ['#1f6fa8', '#4f9d4e', '#e9e2c4'] : planetPalette(p), p.type === 'gas' || p.type === 'icegiant', look, SUN, radius)
      ball.position.copy(i ? new THREE.Vector3(0.1, 0.3, -1) : new THREE.Vector3(-0.7, 0.2, -0.68)).normalize().multiplyScalar(1250)
      if (p.rings) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 1.3, radius * 2.1, 72), new THREE.MeshBasicMaterial({ color: new THREE.Color(planetPalette(p)[1]).lerp(look.horizon, 0.4), side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false, fog: false }))
        ring.rotation.set(-1.15, 0.25, 0)
        ball.add(ring)
      }
      sky.add(ball)
    })
  }
  scene.add(sky)

  const cloud = (x, z) => -7 + hill(x * 0.3, z * 0.3) * 3.5
  const height = (x, z) => {
    if (cloudy) return 0
    const d = Math.hypot(x, z)
    return smooth((d - 20) / 24) * (hill(x * 0.3, z * 0.3) * 15 + hill(x, z) * 3 + (sea ? -1.5 : 3.5) + smooth((d - 190) / 170) * 46)
  }
  const ground = (x, z) => Math.max(height(x, z), waterLevel - 0.45)
  // Small squares near home, bigger ones far away.
  const land = new THREE.PlaneGeometry(2, 2, quality.level >= 2 ? 120 : 160, quality.level >= 2 ? 120 : 160).rotateX(-Math.PI / 2)
  const lp = land.attributes.position, col = new Float32Array(lp.count * 3), c = new THREE.Color(), snow = new THREE.Color('#ffffff')
  const spread = (v) => Math.sign(v) * Math.abs(v) ** 1.5 * 400
  for (let i = 0; i < lp.count; i++) {
    const x = spread(lp.getX(i)), z = spread(lp.getZ(i)), y = cloudy ? cloud(x, z) : height(x, z)
    lp.setXYZ(i, x, y, z)
    c.copy(look.ground).lerp(look.patch, smooth(hill(x * 0.12 + 40, z * 0.12 - 17) * 1.5 + 0.5))
    if (sea) c.lerp(look.shore, smooth((waterLevel + 1 - y) / 0.9))
    c.lerp(look.high, smooth((y - 13) / 10))
    if (planet.temp < 300 && !cloudy && look.stars < 1) c.lerp(snow, smooth((y - 34) / 8) * 0.85)
    c.offsetHSL(0, 0, hill(x * 5, z * 5) * 0.03).toArray(col, i * 3)
  }
  land.setAttribute('color', new THREE.BufferAttribute(col, 3))
  land.computeVertexNormals()
  const floor = new THREE.Mesh(land, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: !cloudy }))
  floor.receiveShadow = true
  scene.add(floor)
  let finds = [], tend = null
  if (cloudy) {
    // Giants have no ground, so explorers get a floating platform above the clouds.
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(21, 17, 1.6, 56), new THREE.MeshStandardMaterial({ color: '#f2ede6', roughness: 0.7 }))
    deck.position.y = -0.8; deck.receiveShadow = true
    const rim = new THREE.Mesh(new THREE.TorusGeometry(21, 0.35, 12, 72).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#ff5a36', roughness: 0.5 }))
    scene.add(deck, rim)
  } else {
    if (sea) {
      const water = new THREE.Mesh(new THREE.CircleGeometry(560, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial(sea === 'lava' ? { color: '#ff6a1f', emissive: '#ff4a10', emissiveIntensity: 0.9 }
        : sea === 'ice' ? { color: look.water, roughness: 0.2 } : { color: look.water, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.88 }))
      water.position.y = waterLevel
      water.receiveShadow = true
      scene.add(water)
    }
    const grown = scatter(planet, look, height, waterLevel)
    finds = grown.finds
    tend = grown.tend
    scene.add(grown.group)
  }

  // Dust or pollen drifting in the air, wherever there is air.
  let motes = null
  if (look.stars < 1) {
    const r = rng(7), p = new Float32Array(260 * 3)
    for (let i = 0; i < p.length; i++) p[i] = (r() - 0.5) * 60
    motes = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)), new THREE.PointsMaterial({ color: look.horizon.clone().lerp(new THREE.Color('#fff'), 0.6), size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false }))
    motes.frustumCulled = false
    scene.add(motes)
  }

  const ship = shipMesh(), explorer = explorerMesh(), drone = droneMesh()
  ship.position.set(-10, 0, -16)
  ship.rotation.y = 0.6
  explorer.position.set(HOME.x, 0, HOME.z)
  drone.position.set(HOME.x + 0.8, 1.9, HOME.z)
  // The ship can change shape into a rover and carry the explorer.
  const rover = roverMesh()
  rover.visible = false
  let riding = false, drove = false, left = 0
  scene.add(ship, explorer, drone, rover)
  let landing = calm ? 1 : 0, goal = null, heading = 0, stride = 0, lift = 0, rise = 0
  // Real gravity decides the jump. Very weak gravity is held back a little, so a jump does not last all day.
  const pull = 20 * clamp(planet.gravity, 0.15, 6)
  const jump = () => { if (landing < 1 || lift > 0 || rise > 0) return false; rise = 5.6; return true }

  // Glow gems: six on every world, each under a beam of light so it can be seen from far away.
  // Where there is a sea to dive in, two of them lie under it, and the submarine fetches those.
  const gems = [], deep = ocean(planet)
  {
    const r = rng(`gems:${planet.id}`), body = new THREE.OctahedronGeometry(0.6), beam = new THREE.CylinderGeometry(0.16, 0.16, 80, 6, 1, true)
    const glow = new THREE.MeshStandardMaterial({ color: '#ffe14d', emissive: '#ffb300', emissiveIntensity: 1.6, roughness: 0.2, flatShading: true, fog: false })
    const light = new THREE.MeshBasicMaterial({ color: '#ffe89a', transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide })
    for (let i = 0; i < GEMS; i++) {
      if (deep && SUNK.includes(i)) { gems.push({ sunk: true, taken: false }); continue }
      let x = 0, z = 0
      for (let tries = 0; tries < 30; tries++) {
        const a = (i + r()) / GEMS * 6.2832, d = cloudy ? 14 : 45 + r() * (60 + i * 35)
        x = Math.cos(a) * d; z = Math.sin(a) * d
        if (cloudy || (height(x, z) > waterLevel + 0.4 && height(x, z) < 30)) break
      }
      const group = new THREE.Group(), stone = new THREE.Mesh(body, glow), ray = new THREE.Mesh(beam, light)
      stone.scale.y = 1.4
      ray.position.y = 40
      group.add(stone, ray)
      group.position.set(x, ground(x, z) + 1.3, z)
      scene.add(group)
      gems.push({ group, stone, taken: false, asked: null })
    }
  }
  const pulse = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.MeshBasicMaterial({ color: '#9ff6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }))
  pulse.visible = false
  scene.add(pulse)
  let scanAge = 9, marks = []

  const keys = new Set()
  const typing = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.querySelector('dialog[open]')
  const onKey = (e) => {
    // Keys do nothing while the player is somewhere else, such as the Life Lab.
    if (!controls.enabled) { keys.clear(); return }
    if (e.code === 'Space' && e.type === 'keydown' && !typing() && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); if (!e.repeat && jump()) hooks.onJump?.() }
    if (e.type === 'keyup' || typing()) keys.delete(e.code); else if (/^(Arrow|Key[WASD]$)/.test(e.code)) { keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault() }
  }
  const onBlur = () => keys.clear()
  addEventListener('keydown', onKey)
  addEventListener('keyup', onKey)
  addEventListener('blur', onBlur)

  const ghost = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.02, 1.02), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, depthWrite: false }))
  ghost.visible = false
  scene.add(ghost)

  const blocks = new Map(), animals = new Map()
  const key = (b) => `${b.x},${b.y},${b.z}`
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitPoint = new THREE.Vector3(), step = new THREE.Vector3(), side = new THREE.Vector3()
  const point = (x, y, w, h) => ray.setFromCamera(new THREE.Vector2(x / w * 2 - 1, 1 - y / h * 2), camera)

  function aim(x, y, w, h) {
    point(x, y, w, h)
    const hit = ray.intersectObjects([...blocks.values()].map((b) => b.group), true)[0]
    if (hit) {
      let o = hit.object
      while (!o.userData.block) o = o.parent
      return { block: o.userData.block, normal: hit.face.normal.clone().transformDirection(hit.object.matrixWorld) }
    }
    return ray.ray.intersectPlane(plane, hitPoint) ? { ground: hitPoint } : null
  }
  function follow() {
    step.set(explorer.position.x, explorer.position.y + 1.2, explorer.position.z).sub(controls.target)
    controls.target.add(step)
    camera.position.add(step)
  }

  return {
    scene, camera, controls, env,
    sea: deep, // the sea the submarine can dive in here, or null
    sync(world) {
      gems.forEach((g, i) => { g.taken = !!world.gems?.includes(i) })
      const keep = new Set(world.blocks.map((b) => key(b) + b.kind))
      for (const [k, b] of blocks) if (!keep.has(k + b.kind)) { free(b.group); blocks.delete(k) }
      for (const b of world.blocks) if (!blocks.has(key(b))) {
        const group = prop(b.kind)
        group.position.set(b.x, b.y, b.z)
        group.userData.block = b
        scene.add(group)
        blocks.set(key(b), { group, kind: b.kind })
      }
      // Compares DNA too: after "Start over" the numbers begin again at 1.
      const alive = new Map(world.creatures.map((c) => [c.id, c.genome]))
      for (const [id, a] of animals) if (alive.get(id) !== a.c.genome) { free(a.mesh); animals.delete(id) }
      for (const c of world.creatures) if (!animals.has(c.id)) {
        const mesh = creatureMesh(c.genome), a = Math.random() * 6.28
        mesh.position.set(Math.cos(a) * 5, 0, Math.sin(a) * 5)
        scene.add(mesh)
        animals.set(c.id, { mesh, c, goal: null, wait: Math.random() * 3 })
      }
    },
    // Where a new piece would go for a tap: on the ground, or against the face that was tapped.
    target(x, y, w, h, removing) {
      const a = aim(x, y, w, h)
      if (!a) return null
      if (removing) return a.block ?? null
      let p
      if (a.block) {
        const solid = COLOURS[a.block.kind] || a.block.kind === 'glass'
        const n = solid ? a.normal.round() : new THREE.Vector3(0, 1, 0)
        p = { x: a.block.x + n.x, y: a.block.y + n.y, z: a.block.z + n.z }
      } else p = { x: Math.round(a.ground.x), y: 0, z: Math.round(a.ground.z) }
      p = { x: p.x + 0, y: p.y + 0, z: p.z + 0 }
      return Math.abs(p.x) <= LIMITS.span && Math.abs(p.z) <= LIMITS.span && p.y >= 0 && p.y <= LIMITS.height ? p : null
    },
    hover(p) { ghost.visible = !!p; if (p) ghost.position.set(p.x, p.y + 0.5, p.z) },
    // Sends the explorer walking to the tapped spot.
    walkTo(x, y, w, h) {
      if (landing < 1) return false
      point(x, y, w, h)
      const hit = cloudy ? (ray.ray.intersectPlane(plane, hitPoint) && hitPoint) : ray.intersectObject(floor)[0]?.point
      if (!hit) return false
      const d = Math.hypot(hit.x, hit.z), k = d > reach ? reach / d : 1
      goal = { x: hit.x * k, z: hit.z * k }
      return true
    },
    // Building happens at home, so the explorer comes back to the ship for it.
    jump,
    // Changes the ship into a rover, or back. Not above the clouds of a gas giant.
    ride(on) { riding = !!on && !cloudy; return riding },
    canRide: !cloudy,
    gravity: planet.gravity,
    gemsLeft: () => gems.filter((g) => !g.taken).length,
    goHome() {
      goal = null
      if (Math.hypot(explorer.position.x, explorer.position.z) < 24) return
      explorer.position.set(HOME.x, 0, HOME.z)
      drone.position.set(HOME.x + 0.8, 1.9, HOME.z)
      follow()
    },
    // A scanner pulse. Returns up to four different things close by, or null while one is running.
    scan() {
      if (scanAge < 1.8 || landing < 1) return null
      scanAge = 0
      pulse.position.copy(explorer.position)
      const p = explorer.position, seen = new Set()
      marks = finds.map((f) => [f, Math.hypot(f.x - p.x, f.z - p.z)]).filter((f) => f[1] < 90).sort((a, b) => a[1] - b[1])
        .filter(([f]) => !seen.has(f.name) && seen.add(f.name)).slice(0, 4).map(([f]) => ({ ...f, pos: new THREE.Vector3(f.x, f.y, f.z) }))
      const out = marks.map(({ name, fact, real, shape }) => ({ name, fact, real, shape }))
      // The scanner also points the way to the nearest gem that is still hidden.
      const gem = gems.filter((g) => !g.sunk && !g.taken && g.asked == null).map((g) => [g, Math.hypot(g.group.position.x - p.x, g.group.position.z - p.z)]).sort((a, b) => a[1] - b[1])[0]
      if (gem) {
        marks.push({ name: 'Glow gem', pos: gem[0].group.position, lift: 1.2 })
        out.push({ name: 'Glow gem', fact: `The nearest one is about ${Math.max(1, Math.round(gem[1] / 0.7))} steps away. Look for its beam of light.`, real: false, shape: 'gem' })
      } else if (gems.some((g) => g.sunk && !g.taken)) out.push({ name: 'Glow gem', fact: `The ones still hidden are under the ${deep.kind === 'ice' ? 'ice' : 'sea'}. Dive to find them.`, real: false, shape: 'gem' })
      return out
    },
    update(dt, time) {
      if (landing < 1) {
        landing = Math.min(1, landing + dt / 3.2)
        const k = 1 - landing
        ship.position.set(-10 - k * k * 25, k * k * 85, -16 - k * k * 70)
        ship.rotation.x = -k * 0.25
      }
      const flame = ship.userData.flame
      flame.visible = landing < 1
      flame.scale.setScalar(0.8 + Math.sin(time * 40) * 0.15)
      drone.visible = landing === 1
      explorer.visible = landing === 1 && !riding
      rover.visible = landing === 1 && riding
      ship.visible = !rover.visible

      const p = explorer.position
      let mx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
      let mz = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)
      if (controls.enabled) { mx += stick.x; mz += stick.y } // the thumb pad on a touch screen
      let moving = false
      if (landing === 1 && (mx || mz)) {
        goal = null
        camera.getWorldDirection(step).setY(0).normalize()
        side.set(-step.z, 0, step.x)
        step.multiplyScalar(mz).addScaledVector(side, mx).normalize()
        moving = true
      } else if (goal) {
        step.set(goal.x - p.x, 0, goal.z - p.z)
        left = step.length()
        if (left < 0.35) goal = null; else { step.normalize(); moving = true }
      }
      if (moving) {
        // A tapped spot is never overshot, however fast the rover or slow the frame.
        const pace = Math.min((riding ? 15 : 7) * dt, goal ? left : Infinity), nx = p.x + step.x * pace, nz = p.z + step.z * pace, d = Math.hypot(nx, nz), k = d > reach ? reach / d : 1
        p.x = nx * k; p.z = nz * k
        heading = Math.atan2(step.x, step.z)
        stride += dt * 11
      }
      if (rise || lift > 0) {
        // The exact arc for this step, so a slow frame cannot swallow a jump on a heavy world.
        lift += rise * dt - pull * dt * dt / 2
        rise -= pull * dt
        if (lift <= 0) lift = rise = 0
      }
      p.y = ground(p.x, p.z) + lift
      for (const [i, g] of gems.entries()) {
        if (g.sunk) continue
        const near = landing === 1 && Math.hypot(g.group.position.x - p.x, g.group.position.z - p.z) < 2.4
        // Asks once, and asks again later if the answer never came.
        if (near && !g.taken && g.asked == null) { g.asked = time; hooks.onGem?.(i) }
        if (g.asked != null && time - g.asked > 5) g.asked = null
        g.group.visible = !g.taken && g.asked == null
        if (g.group.visible) { g.stone.rotation.y = time * 1.5 + i; g.stone.position.y = Math.sin(time * 2 + i) * 0.25 }
      }
      explorer.rotation.y += Math.atan2(Math.sin(heading - explorer.rotation.y), Math.cos(heading - explorer.rotation.y)) * Math.min(1, dt * 9)
      explorer.userData.legs.forEach((l, i) => { l.rotation.x = moving ? Math.sin(stride + i * Math.PI) * 0.7 : 0 })
      rover.position.copy(p)
      rover.rotation.y = explorer.rotation.y
      if (riding && moving) {
        for (const w of rover.userData.wheels) w.rotation.x += dt * 30
        if (!drove) { drove = true; hooks.onDrive?.() }
      }
      side.set(Math.cos(explorer.rotation.y) * 0.8, (riding ? 2.75 : 1.95) + Math.sin(time * 2.2) * 0.12, -Math.sin(explorer.rotation.y) * 0.8).add(p)
      drone.position.lerp(side, Math.min(1, dt * 4))
      drone.rotation.y = explorer.rotation.y
      follow()

      for (const a of animals.values()) {
        const q = a.mesh.position
        if (a.goal) {
          const dx = a.goal.x - q.x, dz = a.goal.z - q.z, d = Math.hypot(dx, dz)
          const nx = q.x + dx / d * dt * 1.3, nz = q.z + dz / d * dt * 1.3
          if (d < 0.2 || blocks.has(`${Math.round(nx)},0,${Math.round(nz)}`)) { a.goal = null; a.wait = 1 + Math.random() * 4 } else {
            q.x = nx; q.z = nz
            const want = Math.atan2(dx, dz), diff = Math.atan2(Math.sin(want - a.mesh.rotation.y), Math.cos(want - a.mesh.rotation.y))
            a.mesh.rotation.y += diff * Math.min(1, dt * 5)
          }
        } else if ((a.wait -= dt) < 0) { const t = Math.random() * 6.28, d = Math.random() * 13; a.goal = { x: Math.cos(t) * d, z: Math.sin(t) * d } }
        animateCreature(a.mesh, time + a.c.id, !!a.goal)
      }

      scanAge += dt
      pulse.visible = scanAge < 1.8
      if (pulse.visible) { pulse.scale.setScalar(1 + scanAge * 50); pulse.material.opacity = 0.22 * (1 - scanAge / 1.8) }
      if (scanAge > 10) marks = []

      controls.update(dt)
      const low = (cloudy ? 0 : ground(camera.position.x, camera.position.z)) + 0.7
      if (camera.position.y < low) camera.position.y = low
      sun.castShadow = quality.shadows
      sun.position.copy(controls.target).addScaledVector(SUN, 90)
      sun.target.position.copy(controls.target)
      sky.position.copy(camera.position)
      tend?.(camera.position)
      if (motes) {
        const a = motes.geometry.attributes.position
        for (let i = 0; i < a.count; i++) {
          a.setY(i, a.getY(i) + dt * (0.25 + (i % 5) * 0.08))
          for (let k = 0; k < 3; k++) { const v = a.getComponent(i, k) - camera.position.getComponent(k); if (Math.abs(v) > 30) a.setComponent(i, k, camera.position.getComponent(k) - Math.sign(v) * 30) }
        }
        a.needsUpdate = true
      }
    },
    labels: () => [...[...animals.values()].map((a) => ({ name: a.c.name, id: `c${a.c.id}`, pos: a.mesh.position, lift: a.mesh.userData.height })),
      ...(scanAge > 0.6 ? marks.map((f, i) => ({ name: f.name, id: `s${i}${f.name}`, pos: f.pos, lift: f.lift })) : [])],
    dispose() {
      removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); removeEventListener('blur', onBlur)
      controls.dispose()
      while (scene.children.length) free(scene.children[0])
    },
  }
}

// The Life Lab: one creature on a lit stand, rebuilt whenever its DNA changes.
export function createLab(canvas) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#0f7d74')
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60)
  camera.position.set(2.6, 2.3, 5.4)
  const controls = new OrbitControls(camera, canvas)
  Object.assign(controls, { enablePan: false, enableDamping: true, autoRotate: !matchMedia('(prefers-reduced-motion: reduce)').matches, autoRotateSpeed: 1.2, minDistance: 3, maxDistance: 9, maxPolarAngle: 1.5 })
  controls.target.set(0, 0.95, 0)
  const key = new THREE.DirectionalLight('#fff4dd', 3)
  key.position.set(3, 6, 4); key.castShadow = true
  key.shadow.normalBias = 0.03
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.3, 48), new THREE.MeshStandardMaterial({ color: '#ffc933', roughness: 0.6 }))
  stand.position.y = -0.15; stand.receiveShadow = true
  scene.add(key, new THREE.HemisphereLight('#d8fff8', '#0a4f49', 1.6), stand)
  let mesh = null, pop = 1
  return {
    scene, camera, controls,
    show(genome) { if (mesh) free(mesh); mesh = genome ? creatureMesh(genome) : null; if (mesh) { scene.add(mesh); pop = 0.86 } },
    update(dt, time) {
      if (mesh) { pop += (1 - pop) * Math.min(1, dt * 9); mesh.scale.setScalar(pop); animateCreature(mesh, time, false) }
      controls.update(dt)
    },
    dispose() { controls.dispose(); while (scene.children.length) free(scene.children[0]) },
  }
}

import * as THREE from 'three'
import { quality } from './quality.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { rng, clamp } from '../shared/rng.js'
import { makeName } from '../shared/names.js'
import { starTemp, tempColour } from './colour.js'

// One unit is one parsec. The Sun is at the origin; the galactic centre is at +x.
export const LY = 3.26156
const CENTRE = new THREE.Vector3(8178, 0, 0)
const CELL = 25, REACH = 4, MAPPED = 160 // beyond this many parsecs imagined stars fill the gaps

const at = (l, b, d) => {
  const L = l * Math.PI / 180, B = b * Math.PI / 180
  return new THREE.Vector3(Math.cos(B) * Math.cos(L) * d, Math.sin(B) * d, -Math.cos(B) * Math.sin(L) * d)
}
// Real positions, from galactic longitude, latitude and distance.
export const LANDMARKS = [
  { id: 'g:centre', name: 'Sagittarius A*', what: 'The black hole in the middle of our galaxy', pos: CENTRE, tags: ['galaxyCentre'], view: 60 },
  { id: 'g:milkyway', name: 'The whole Milky Way', what: 'Our home galaxy, seen from above', pos: CENTRE, tags: ['star'], view: 34000 },
  { id: 'g:lmc', name: 'Large Magellanic Cloud', what: 'A small galaxy near ours', pos: at(280.47, -32.89, 49600), tags: ['farGalaxy'], view: 16000, size: 9900, hue: 0.6 },
  { id: 'g:smc', name: 'Small Magellanic Cloud', what: 'A small galaxy near ours', pos: at(302.8, -44.3, 62400), tags: ['farGalaxy'], view: 12000, size: 5800, hue: 0.6 },
  { id: 'g:andromeda', name: 'Andromeda galaxy', what: 'The nearest big galaxy to ours', pos: at(121.17, -21.57, 778000), tags: ['farGalaxy'], view: 95000, size: 46000, hue: 0.1 },
  { id: 'g:triangulum', name: 'Triangulum galaxy', what: 'A spiral galaxy near Andromeda', pos: at(133.61, -31.33, 850000), tags: ['farGalaxy'], view: 40000, size: 18700, hue: 0.58 },
]

const starMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  uniforms: { dpr: { value: 1 }, far: { value: 0 } },
  vertexShader: `attribute vec3 tint; attribute float mag; uniform float dpr, far; varying vec3 c; varying float a;
    void main(){ vec4 p = modelViewMatrix * vec4(position,1.); float d = max(length(p.xyz), .01);
      float m = mag + 5. * log(d / 10.) / log(10.);          // how bright it looks from here
      float s = clamp(8.2 - m, 0., 13.);
      gl_PointSize = (2.4 + s * 1.9) * dpr; a = clamp(.24 + s * .15, mix(.05, .2, far), 1.) * mix(1., .3, far); c = tint;
      gl_Position = projectionMatrix * p; }`,
  fragmentShader: `varying vec3 c; varying float a; void main(){ float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard;
      float core = smoothstep(.42, .1, r); gl_FragColor = vec4(mix(c, vec3(1.), core * .75), a * (core + .5 * pow(1. - r, 2.))); }`,
})
const cloudMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  uniforms: { dpr: { value: 1 }, scale: { value: 900 }, glow: { value: 1 } },
  vertexShader: `attribute vec3 tint; attribute float size; uniform float dpr, scale, glow; varying vec3 c; varying float a;
    void main(){ vec4 p = modelViewMatrix * vec4(position,1.); float s = size * scale / max(-p.z, 1.);
      gl_PointSize = clamp(s, 1.2, 70.) * dpr; a = glow * (size > 100. ? .1 : clamp(.3 + s * .12, .2, .7)) * smoothstep(size * 1.5, size * 6., -p.z); c = tint;
      gl_Position = projectionMatrix * p; }`,
  fragmentShader: `varying vec3 c; varying float a; void main(){ float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard; gl_FragColor = vec4(c, a * (1. - r) * (1. - r)); }`,
})

function points(material, attrs) {
  const g = new THREE.BufferGeometry()
  for (const [k, [array, n]] of Object.entries(attrs)) g.setAttribute(k, new THREE.BufferAttribute(array, n))
  const p = new THREE.Points(g, material)
  p.frustumCulled = false
  return p
}

// A model of the Milky Way's shape (bar, bulge, four arms). An artist's impression, not a catalog.
function milkyWay() {
  const n = 62000, pos = new Float32Array(n * 3), tint = new Float32Array(n * 3), size = new Float32Array(n), r = rng(42)
  const gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.2832 * r())
  for (let i = 0; i < n; i++) {
    let R, th, y, c
    const kind = r()
    if (kind < 0.2) {
      const x = gauss() * 1700, z = gauss() * 750, t = 0.47
      R = Math.hypot(x, z); th = Math.atan2(z, x) + t; y = gauss() * 480 * Math.exp(-R / 4500)
      c = [1, 0.8, 0.52]
    } else if (kind < 0.78) {
      R = 3000 + 12500 * r() ** 1.15
      // Logarithmic spiral, about 13 degrees of pitch.
      th = Math.floor(r() * 4) * 1.5708 + Math.log(R / 3000) / Math.tan(0.227) + gauss() * (0.12 + 500 / R)
      y = gauss() * 110
      c = r() < 0.12 ? [1, 0.42, 0.55] : [0.55 + r() * 0.2, 0.7, 1]
    } else {
      R = -3800 * Math.log(1 - r() * 0.985); th = r() * 6.2832; y = gauss() * 230
      c = [1, 0.86, 0.7]
    }
    pos.set([CENTRE.x + R * Math.cos(th), y, R * Math.sin(th)], i * 3)
    tint.set(c, i * 3)
    size[i] = r() < 0.06 ? 500 + r() * 900 : 12 + r() * 22
  }
  return points(cloudMaterial(), { position: [pos, 3], tint: [tint, 3], size: [size, 1] })
}

function farGalaxy(l) {
  const n = 5000, pos = new Float32Array(n * 3), tint = new Float32Array(n * 3), size = new Float32Array(n), r = rng(l.id)
  const tilt = new THREE.Euler(0.6 + r(), r() * 3, 0.4), v = new THREE.Vector3(), warm = l.hue < 0.3
  for (let i = 0; i < n; i++) {
    const R = l.size * 0.5 * r() ** 1.3, arm = Math.floor(r() * 2) * 3.1416 + Math.log(1 + R / l.size * 8) * 3 + (r() - 0.5) * 1.3
    v.set(R * Math.cos(arm), (r() - 0.5) * l.size * 0.05, R * Math.sin(arm)).applyEuler(tilt).add(l.pos).toArray(pos, i * 3)
    tint.set(R < l.size * 0.12 || warm ? [1, 0.84, 0.62] : [0.65, 0.78, 1], i * 3)
    size[i] = l.size * (r() < 0.05 ? 0.06 : 0.004)
  }
  return points(cloudMaterial(), { position: [pos, 3], tint: [tint, 3], size: [size, 1] })
}

// The imagined stars around a point. Deterministic, so everyone finds the same ones.
export function unknownStars(centre) {
  const list = [], [cx, cy, cz] = centre.toArray().map((v) => Math.round(v / CELL))
  for (let x = cx - REACH; x <= cx + REACH; x++) for (let y = cy - REACH; y <= cy + REACH; y++) for (let z = cz - REACH; z <= cz + REACH; z++) {
    const px = x * CELL, py = y * CELL, pz = z * CELL
    if (Math.hypot(px, py, pz) < MAPPED + CELL) continue
    const R = Math.hypot(px - CENTRE.x, pz)
    if (R > 16000 || Math.abs(py) > 2500) continue
    const r = rng(`${x},${y},${z}`)
    const n = 5 * Math.exp(-Math.abs(py) / 320) * clamp(1.6 - R / 12000, 0.15, 1.6)
    for (let i = 0; i < n; i++) {
      if (r() > n - i) break
      const q = r(), id = `u:${x},${y},${z},${i}`
      // Mostly small red and orange stars, a few bright blue ones, as in the real galaxy.
      const [ci, mag] = q < 0.55 ? [1.35 + r() * 0.4, 7 + r() * 3] : q < 0.8 ? [0.8 + r() * 0.4, 5.5 + r()] : q < 0.94 ? [0.4 + r() * 0.35, 3 + r() * 2] : [-0.2 + r() * 0.2, -3 + r() * 3]
      list.push({ id, name: `Unmapped star ${makeName(`${id}!`).toUpperCase().slice(0, 3)}-${Math.floor(r() * 900 + 100)}`, real: false, ci, absmag: mag, pos: new THREE.Vector3(px + (r() - 0.5) * CELL, py + (r() - 0.5) * CELL, pz + (r() - 0.5) * CELL) })
    }
  }
  return list
}

export async function createGalaxy(canvas, onProgress) {
  const get = async (p) => { const r = await fetch(p); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r }
  const [meta, named, buffer] = await Promise.all([
    get('./data/meta.json').then((r) => r.json()), get('./data/named.json').then((r) => r.json()),
    get('./data/stars.bin').then(async (r) => {
      const chunks = [], reader = r.body.getReader()
      let have = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value); have += value.length; onProgress(have)
      }
      return new Blob(chunks).arrayBuffer()
    }),
  ])
  const raw = new Float32Array(buffer), n = raw.length / 6
  const pos = new Float32Array(n * 3), tint = new Float32Array(n * 3), mag = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    pos.set(raw.subarray(i * 6, i * 6 + 3), i * 3)
    mag[i] = raw[i * 6 + 3]
    tint.set(tempColour(starTemp(raw[i * 6 + 4])), i * 3)
  }
  const star = (i) => {
    const hip = raw[i * 6 + 5], info = named[i]
    const name = i === 0 ? 'The Sun' : info?.name ?? (hip > 0 ? `HIP ${hip}` : `HYG ${-hip}`)
    return { id: i === 0 ? 's:Sol' : `s:${name}`, name, real: true, planets: info?.planets, ci: raw[i * 6 + 4], absmag: mag[i], pos: new THREE.Vector3().fromArray(pos, i * 3) }
  }

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#0d0a14')
  const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 4e6)
  camera.position.set(-3, 2.2, 5)
  const controls = new OrbitControls(camera, canvas)
  Object.assign(controls, { enablePan: false, enableDamping: true, minDistance: 1.2, maxDistance: 120000, autoRotate: true, autoRotateSpeed: 0.25, zoomSpeed: 1.6 })
  const real = points(starMaterial(), { position: [pos, 3], tint: [tint, 3], mag: [mag, 1] })
  const disc = milkyWay()
  const others = LANDMARKS.filter((l) => l.size).map(farGalaxy)
  // A soft halo marks the star we are visiting.
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color('#ffd9a0') } },
    vertexShader: 'varying vec2 u; void main(){ u = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec2 u; uniform vec3 c; void main(){ float r = length(u); float g = max(0., 1. - r); float ray = pow(max(0., 1. - abs(u.x * u.y) * 60.), 3.) * g * .5; gl_FragColor = vec4(mix(c, vec3(1.), smoothstep(.12, .03, r)), pow(g, 3.) + ray * g + smoothstep(.1, .05, r)); }',
  }))
  halo.renderOrder = 5
  scene.add(disc, ...others, real, halo)

  let imagined = null, imaginedList = [], imaginedAt = null
  function refreshUnknown() {
    const key = controls.target.toArray().map((v) => Math.round(v / CELL)).join()
    if (key === imaginedAt) return
    imaginedAt = key
    if (imagined) { scene.remove(imagined); imagined.geometry.dispose(); imagined.material.dispose() }
    imaginedList = unknownStars(controls.target)
    const m = imaginedList.length, p = new Float32Array(m * 3), c = new Float32Array(m * 3), g = new Float32Array(m)
    imaginedList.forEach((s, i) => { s.pos.toArray(p, i * 3); c.set(tempColour(starTemp(s.ci)), i * 3); g[i] = s.absmag })
    imagined = points(starMaterial(), { position: [p, 3], tint: [c, 3], mag: [g, 1] })
    scene.add(imagined)
  }

  let flight = null
  const v = new THREE.Vector3(), w = new THREE.Vector3()
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  return {
    scene, camera, controls, star, named, meta, unknownStars,
    find: (name) => { const i = named.findIndex((s) => s.name === name); return i < 0 ? null : star(i) },
    flyTo(to, view, done, tint) {
      const from = controls.target.clone(), dir = camera.position.clone().sub(from), d0 = dir.length()
      dir.normalize()
      if (view > 5000) dir.set(0.25, 0.75, 0.6).normalize()
      flight = { from, to: to.clone(), d0, d1: view, dir0: camera.position.clone().sub(from).normalize(), dir, t: 0, time: still.matches ? 0.01 : clamp(1.6 + Math.log10(1 + from.distanceTo(to)) * 0.5, 1.6, 4), done }
      controls.enabled = false
      if (tint) halo.material.uniforms.c.value.setRGB(...tint)
    },
    flying: () => !!flight,
    update(dt) {
      if (flight) {
        const f = flight
        f.t = Math.min(1, f.t + dt / f.time)
        const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2
        controls.target.lerpVectors(f.from, f.to, e)
        v.lerpVectors(f.dir0, f.dir, e).normalize()
        camera.position.copy(controls.target).addScaledVector(v, Math.exp(Math.log(f.d0) * (1 - e) + Math.log(f.d1) * e))
        camera.lookAt(controls.target)
        if (f.t === 1) { flight = null; controls.enabled = true; refreshUnknown(); f.done?.() }
      } else controls.update(dt)
      controls.autoRotate = !still.matches
      refreshUnknownOnce()
      halo.visible = !flight && controls.getDistance() < 60 && controls.target.distanceTo(CENTRE) > 1
      halo.position.copy(controls.target)
      halo.quaternion.copy(camera.quaternion)
      halo.scale.setScalar(controls.getDistance() * 0.42)
      const dist = camera.position.length(), dpr = Math.min(devicePixelRatio, quality.ratio), scale = innerHeight / 1.04
      for (const s of [real, imagined]) if (s) { s.material.uniforms.dpr.value = dpr; s.material.uniforms.far.value = clamp(dist / 3000) }
      for (const g of [disc, ...others]) { g.material.uniforms.dpr.value = dpr; g.material.uniforms.scale.value = scale }
      disc.material.uniforms.glow.value = 0.45 + 0.55 * clamp(Math.log10(1 + controls.getDistance()) / 4)
    },
    // The star nearest to a tap, preferring brighter ones when the choice is close.
    pick(x, y, width, height) {
      let best = null, score = 26 ** 2
      camera.updateMatrixWorld()
      const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements
      const test = (X, Y, Z, M, make) => {
        const q = m[3] * X + m[7] * Y + m[11] * Z + m[15]
        if (q <= 0.05) return
        const dx = ((m[0] * X + m[4] * Y + m[8] * Z + m[12]) / q * 0.5 + 0.5) * width - x
        const dy = (0.5 - (m[1] * X + m[5] * Y + m[9] * Z + m[13]) / q * 0.5) * height - y
        const d2 = dx * dx + dy * dy
        if (d2 > 676) return
        const s = d2 + 9 * clamp(M + 5 * Math.log10(q / 10), -4, 16)
        if (s < score) { score = s; best = make }
      }
      for (let i = 0; i < n; i++) test(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], mag[i], i)
      for (const s of imaginedList) test(s.pos.x, s.pos.y, s.pos.z, s.absmag, s)
      return best == null ? null : typeof best === 'number' ? star(best) : best
    },
    // Named stars near where we are, for labels.
    nearby(count) {
      const c = controls.target, reach = controls.getDistance() * 1.6 + 1, found = []
      for (let i = 0; i < named.length; i++) {
        const d = Math.hypot(pos[i * 3] - c.x, pos[i * 3 + 1] - c.y, pos[i * 3 + 2] - c.z)
        if (d < reach) found.push([mag[i] + d / reach * 6, i])
      }
      return found.sort((a, b) => a[0] - b[0]).slice(0, count).map(([, i]) => star(i))
    },
    project(p, width, height) {
      w.copy(p).project(camera)
      return w.z > 1 ? null : { x: (w.x * 0.5 + 0.5) * width, y: (0.5 - w.y * 0.5) * height }
    },
  }
  function refreshUnknownOnce() { if (!flight) refreshUnknown() }
}

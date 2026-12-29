import * as THREE from 'three'
import { quality } from './quality.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rng } from '../shared/rng.js'
import { makeName } from '../shared/names.js'
import { scanFacts } from './finds.js'

// How a world is painted. Our own planets keep colours close to the real ones; every other
// world gets a bold, imagined palette, because no telescope can see those landscapes yet.
const hsl = (h, s, l) => new THREE.Color().setHSL(((h % 1) + 1) % 1, s, l)
const SOL = {
  Earth: { top: '#3f8fe0', horizon: '#c4e4f4', ground: '#5aa84f', patch: '#7dba55', shore: '#e6d9a8', high: '#8d9089', water: '#1f6fa8', flora: ['#3f9a4a', '#6cc56f', '#8fd06a'], plants: 1, stars: 0 },
  Mars: { top: '#b98f72', horizon: '#e8c8a6', ground: '#b4532c', patch: '#c96a3c', shore: '#c96a3c', high: '#7a331d', stars: 0 },
  Venus: { top: '#b8862c', horizon: '#f0cf7a', ground: '#8a6a3a', patch: '#9c7a44', shore: '#9c7a44', high: '#5f4726', stars: 0 },
  Moon: { top: '#04030a', horizon: '#121016', ground: '#8f8c88', patch: '#a3a09b', shore: '#a3a09b', high: '#5f5c59', stars: 1 },
  Io: { top: '#04030a', horizon: '#1a1410', ground: '#c9b04a', patch: '#d9c35c', shore: '#ff7a2a', high: '#7a5a2a', water: '#ff6a1f', stars: 1 },
  Europa: { top: '#04030a', horizon: '#10121c', ground: '#d9d4c8', patch: '#c9b9a0', shore: '#b08a6a', high: '#f2f2f2', stars: 1 },
  Titan: { top: '#9a6a1e', horizon: '#e0a850', ground: '#7a5a30', patch: '#8c6a3a', shore: '#5a4020', high: '#b89a70', water: '#3a2c18', stars: 0 },
  Mercury: { top: '#04030a', horizon: '#15111d', ground: '#8a7f78', patch: '#9a9088', shore: '#9a9088', high: '#57504c', stars: 1 },
}

export function worldLook(planet, palette) {
  const sol = planet.id.startsWith('sol:'), r = rng(`paint:${planet.id}`), h = r()
  let look
  if (sol && SOL[planet.id.slice(4)]) look = { ...SOL[planet.id.slice(4)] }
  else if (planet.type === 'gas' || planet.type === 'icegiant') look = { top: new THREE.Color(palette[2]).multiplyScalar(0.55), horizon: palette[1], ground: palette[0], patch: palette[1], shore: palette[1], high: palette[2], stars: 0.2 }
  else if (planet.type === 'temperate') {
    const sky = h + 0.42 + r() * 0.16
    look = { top: hsl(sky, 0.62, 0.42), horizon: hsl(sky + 0.08, 0.7, 0.8), ground: hsl(h, 0.62, 0.46), patch: hsl(h + 0.07, 0.66, 0.54), shore: hsl(h + 0.12, 0.45, 0.78), high: hsl(h + 0.5, 0.16, 0.5),
      water: hsl(sky - 0.05, 0.6, 0.42), flora: [hsl(h + 0.5, 0.7, 0.55), hsl(h + 0.33, 0.75, 0.6), hsl(h - 0.08, 0.7, 0.42)], plants: 1, crystals: 0.3, stars: 0.25 }
  } else if (planet.type === 'desert') {
    const g = [0.05, 0.1, 0.93, 0.78][Math.floor(r() * 4)], sky = g + 0.5
    look = { top: hsl(sky, 0.5, 0.45), horizon: hsl(g + 0.03, 0.75, 0.8), ground: hsl(g, 0.6, 0.55), patch: hsl(g + 0.04, 0.65, 0.63), shore: hsl(g + 0.05, 0.5, 0.75), high: hsl(g - 0.03, 0.45, 0.33),
      flora: [hsl(g + 0.45, 0.6, 0.45), hsl(g + 0.55, 0.65, 0.55), hsl(g + 0.4, 0.5, 0.4)], plants: 0.25, crystals: 0.6, stars: 0.3 }
  } else if (planet.type === 'ice') {
    look = { top: hsl(h, 0.5, 0.4), horizon: hsl(h + 0.07, 0.6, 0.86), ground: hsl(h + 0.02, 0.3, 0.86), patch: hsl(h + 0.05, 0.42, 0.78), shore: hsl(h, 0.5, 0.7), high: hsl(h, 0.22, 0.95), water: hsl(h, 0.55, 0.6), crystals: 1, stars: 0.4 }
  } else if (planet.type === 'lava') {
    look = { top: '#1c0a14', horizon: '#7a2416', ground: '#33211f', patch: '#45292a', shore: '#ff7a2a', high: '#1c1414', water: '#ff6a1f', crystals: 0.7, stars: 0.3 }
  } else look = { top: '#04030a', horizon: '#15111d', ground: palette[0], patch: palette[1], shore: palette[1], high: palette[2], crystals: 0.5, stars: 1 }
  look.crystal = hsl(h + 0.6, 0.75, 0.62)
  for (const k of ['top', 'horizon', 'ground', 'patch', 'shore', 'high', 'water']) if (look[k]) look[k] = new THREE.Color(look[k])
  look.flora = (look.flora ?? []).map((c) => new THREE.Color(c))
  look.plants ??= 0
  look.crystals = sol ? 0 : look.crystals ?? 0
  look.real = sol
  return look
}

// Sky dome: a colour ramp from the horizon up, the sun with its glow, and stars where the air is thin.
export function skyDome(look, sunDir, sunColour) {
  return new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: look.top }, low: { value: look.horizon }, sun: { value: sunDir }, tint: { value: sunColour }, stars: { value: look.stars } },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 top, low, sun, tint; uniform float stars;
      float h(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main(){ vec3 v = normalize(d); float up = max(v.y, 0.);
        vec3 col = mix(low, top, pow(up, .5));
        float s = max(dot(v, sun), 0.);
        col += tint * (pow(s, 6.) * .2 + pow(s, 60.) * .45 + smoothstep(.9993, .9996, s) * 3.);
        vec3 cell = floor(v * 190.); float star = step(.9965, h(cell)) * smoothstep(.02, .3, v.y);
        col += star * stars * (.5 + .5 * h(cell + 7.));
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  }))
}

// A neighbour world hanging in the sky, hazy with the colour of the air in front of it.
export function skyPlanet(palette, banded, look, sunDir, radius) {
  return new THREE.Mesh(new THREE.SphereGeometry(radius, 40, 28), new THREE.ShaderMaterial({
    fog: false, uniforms: { a: { value: new THREE.Color(palette[0]) }, b: { value: new THREE.Color(palette[1]) }, c: { value: new THREE.Color(palette[2]) }, haze: { value: look.horizon.clone().lerp(look.top, 0.5) }, sun: { value: sunDir }, bands: { value: banded ? 1 : 0 }, clear: { value: look.stars } },
    vertexShader: 'varying vec3 n, o; void main(){ n = normalize(mat3(modelMatrix) * normal); o = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 n, o; uniform vec3 a, b, c, haze, sun; uniform float bands, clear;
      float h(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float N(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){ float f = N(o * 3.) * .6 + N(o * 7.) * .4; f = mix(f, N(vec3(o.y * 9. + f, 3., 1.)), bands);
        vec3 col = mix(a, b, smoothstep(.4, .55, f)); col = mix(col, c, smoothstep(.62, .75, f));
        float lit = smoothstep(-.2, .4, dot(normalize(n), sun));
        gl_FragColor = vec4(mix(haze, col * (.25 + lit), mix(.28 + .34 * lit, .9, clear)), 1.);
        #include <colorspace_fragment>
      }`,
  }))
}

// ---- Things that grow or lie on the ground ----------------------------------------------
function part(geo, colour, x, y, z, sx = 1, sy = 1, sz = 1, tilt = 0, turn = 0) {
  if (geo.index) geo = geo.toNonIndexed() // some shapes come without an index, and merging needs them all alike
  geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, turn, 0, 'YXZ')), new THREE.Vector3(sx, sy, sz)))
  const c = new THREE.Color(colour), col = new Float32Array(geo.attributes.position.count * 3)
  for (let i = 0; i < col.length; i += 3) c.toArray(col, i)
  return geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
}
const dark = (c, k = 0.45) => c.clone().multiplyScalar(k)
const SHAPES = {
  tree: (c, far) => [part(new THREE.CylinderGeometry(0.16, 0.3, 3, far ? 4 : 7, 1, true), dark(c[2]), 0, 1.5, 0), part(new THREE.IcosahedronGeometry(1.25, far ? 0 : 1), c[0], 0, 3.6, 0, 1, 0.85, 1),
    part(new THREE.IcosahedronGeometry(0.8, far ? 0 : 1), c[0].clone().offsetHSL(0.03, 0, 0.08), 0.9, 2.9, 0.3), part(new THREE.IcosahedronGeometry(0.7, far ? 0 : 1), c[0].clone().offsetHSL(-0.03, 0, -0.06), -0.8, 3, -0.4)],
  cap: (c, far) => [part(new THREE.CylinderGeometry(0.1, 0.2, 2.6, far ? 4 : 6, 1, true), c[1].clone().lerp(new THREE.Color('#fff'), 0.6), 0, 1.3, 0), part(new THREE.ConeGeometry(1.5, 0.7, far ? 6 : 9), c[1], 0, 2.9, 0),
    ...(far ? [] : [part(new THREE.SphereGeometry(0.22, 6, 4), '#ffffff', 0, 2.5, 0)])],
  tuft: (c) => [0, 1, 2, 3, 4].map((i) => part(new THREE.ConeGeometry(0.07, 0.9, 4, 1, true), i % 2 ? c[2] : c[2].clone().offsetHSL(0.04, 0, 0.1), Math.cos(i * 1.26) * 0.12, 0.4, Math.sin(i * 1.26) * 0.12, 1, 1, 1, 0.35, i * 1.26)),
  crystal: (c) => [part(new THREE.ConeGeometry(0.45, 2.6, 5), c, 0, 1.3, 0), part(new THREE.ConeGeometry(0.3, 1.6, 5), c.clone().offsetHSL(0.04, 0, 0.1), 0.45, 0.7, 0.1, 1, 1, 1, 0.5, 1),
    part(new THREE.ConeGeometry(0.25, 1.3, 5), c.clone().offsetHSL(-0.04, 0, -0.08), -0.35, 0.55, -0.2, 1, 1, 1, 0.55, 4)],
  rock: (c) => [part(new THREE.IcosahedronGeometry(1, 0), c, 0, 0.3, 0, 1, 0.75, 1)],
}

// Scatters the scenery, and remembers what each kind is so the scanner can name it.
const SQUARE = 80
export function scatter(planet, look, height, waterLevel) {
  const r = rng(`grow:${planet.id}`), group = new THREE.Group(), finds = [], patches = []
  const stone = look.ground.clone().offsetHSL(0, -0.1, -0.12)
  const says = scanFacts(planet.id)
  const kinds = [
    ['rock', 150, stone, look.real ? 'rock' : 'stone', says.rock, look.real, 1],
    ['crystal', Math.round(90 * look.crystals), look.crystal, 'crystal', 'Real crystals grow slowly, atom by atom.', false, 1],
    ['tree', Math.round(150 * look.plants), look.flora, planet.id === 'sol:Earth' ? 'tree' : 'bulb tree', says.tree, planet.id === 'sol:Earth', 1],
    ['cap', planet.id === 'sol:Earth' ? 0 : Math.round(110 * look.plants), look.flora, 'umbrella plant', 'Wide tops catch more light.', false, 1],
    ['tuft', Math.round(700 * look.plants), look.flora, 'grass', 'Grass bends in wind instead of breaking.', planet.id === 'sol:Earth', 0],
  ]
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
  for (const [shape, wanted, colour, label, fact, real, listed] of kinds) {
    // Slower devices get thinner grass.
    const count = shape === 'tuft' && quality.level >= 3 ? Math.round(wanted / 2) : wanted
    if (!count) continue
    const geo = mergeGeometries(SHAPES[shape](colour)), simple = shape === 'tree' || shape === 'cap' ? mergeGeometries(SHAPES[shape](colour, true)) : null
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: shape === 'crystal' ? 0.25 : 0.9, ...(shape === 'crystal' ? { emissive: look.crystal, emissiveIntensity: 0.35 } : {}) })
    const name = real ? label[0].toUpperCase() + label.slice(1) : `${makeName(`${planet.id}:${shape}`)} ${label}`
    // The land is cut into squares, so only what is in view and close enough gets drawn.
    const squares = new Map()
    let n = 0
    for (let tries = 0; n < count && tries < count * 6; tries++) {
      const a = r() * 6.2832, d = 22 + r() ** 1.6 * 310, x = Math.cos(a) * d, z = Math.sin(a) * d, y = height(x, z)
      if (y < waterLevel + 0.25 || (shape !== 'rock' && shape !== 'crystal' && y > 20)) continue
      const s = shape === 'rock' ? 0.3 + r() ** 3 * 3.2 : shape === 'tuft' ? 0.7 + r() * 0.9 : 0.6 + r() * 1.1
      q.setFromAxisAngle(up, r() * 6.2832)
      const square = `${Math.floor(x / SQUARE)},${Math.floor(z / SQUARE)}`
      if (!squares.has(square)) squares.set(square, [])
      squares.get(square).push(m.compose(new THREE.Vector3(x, y - 0.05, z), q, new THREE.Vector3(s, s * (0.8 + r() * 0.5), s)).clone())
      n++
      if (listed) finds.push({ x, y, z, lift: shape === 'rock' ? s * 0.9 : s * 3.6, name, fact, real, shape })
    }
    for (const [square, list] of squares) {
      const make = (g) => {
        const mesh = new THREE.InstancedMesh(g, material, list.length)
        list.forEach((matrix, i) => mesh.setMatrixAt(i, matrix))
        mesh.computeBoundingSphere()
        mesh.castShadow = shape !== 'tuft'
        mesh.receiveShadow = true
        group.add(mesh)
        return mesh
      }
      const [i, k] = square.split(',').map(Number)
      // Grass is only drawn close by. Trees far away are drawn with fewer corners.
      patches.push({ x: (i + 0.5) * SQUARE, z: (k + 0.5) * SQUARE, near: make(geo), far: simple && make(simple), reach: shape === 'tuft' ? 110 : 440 })
    }
  }
  // Call every frame with the place the camera is looking from.
  const tend = (eye) => {
    for (const p of patches) {
      const d = Math.hypot(p.x - eye.x, p.z - eye.z) - SQUARE * 0.71
      p.near.visible = d < (p.far ? 90 : p.reach)
      if (p.far) p.far.visible = !p.near.visible && d < p.reach
    }
  }
  return { group, finds, tend }
}

function solid(geo, color, extra = {}) {
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.55, flatShading: true, ...extra }))
  m.castShadow = true
  return m
}
const at = (m, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => { m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz); return m }

// The explorer's starship. Its nose points along +z and it stands on y = 0.
export function shipMesh() {
  const g = new THREE.Group()
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.6, 10), new THREE.MeshBasicMaterial({ color: '#8fe9ff', transparent: true, opacity: 0.85, fog: false }))
  g.add(
    at(solid(new THREE.SphereGeometry(1, 12, 8), '#f7f4f0'), 0, 1.5, 0, 1.15, 0.8, 3),
    at(solid(new THREE.SphereGeometry(1, 12, 8), '#17323f', { roughness: 0.1, metalness: 0.4 }), 0, 1.95, 1.05, 0.72, 0.5, 1.15),
    at(solid(new THREE.BoxGeometry(6.4, 0.16, 1.7), '#ff5a36'), 0, 1.45, -0.9),
    at(solid(new THREE.BoxGeometry(0.16, 1.5, 1.4), '#ff5a36'), 0, 2.4, -2.2, 1, 1, 1, -0.3),
    at(solid(new THREE.CylinderGeometry(0.55, 0.7, 1.1, 10), '#3b3047'), 0, 1.5, -3, 1, 1, 1, Math.PI / 2),
    ...[[-1.1, 1.3], [1.1, 1.3], [0, -1.9]].map(([x, z]) => at(solid(new THREE.CylinderGeometry(0.07, 0.07, 1, 6), '#3b3047'), x, 0.5, z)),
    ...[[-1.1, 1.3], [1.1, 1.3], [0, -1.9]].map(([x, z]) => at(solid(new THREE.CylinderGeometry(0.3, 0.34, 0.1, 8), '#3b3047'), x, 0.05, z)),
    at(flame, 0, 0.2, -0.6, 1, 1, 1, Math.PI),
    ...shipEyes(2.02, 2.02),
  )
  g.userData.flame = flame
  return g
}
// The ship is a friend too: two soft eyes on its window.
const shipEyes = (y, z) => [-0.3, 0.3].map((x) => at(new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff1a8', fog: false })), x, y, z, 1, 1.25, 0.6))

// The same ship after changing shape into a rover: six wheels, nose along +z, on y = 0.
export function roverMesh() {
  const g = new THREE.Group()
  const wheels = [-1.05, 0, 1.05].flatMap((z) => [-0.85, 0.85].map((x) => at(solid(new THREE.CylinderGeometry(0.36, 0.36, 0.3, 12), '#3b3047'), x, 0.36, z, 1, 1, 1, 0, 0, Math.PI / 2)))
  g.add(...wheels,
    at(solid(new THREE.BoxGeometry(1.5, 0.3, 2.9), '#ff5a36'), 0, 0.62, 0),
    at(solid(new THREE.SphereGeometry(1, 12, 8), '#f7f4f0'), 0, 1.05, -0.1, 0.72, 0.5, 1.25),
    at(solid(new THREE.SphereGeometry(1, 12, 8), '#17323f', { roughness: 0.1, metalness: 0.4 }), 0, 1.28, 0.62, 0.5, 0.36, 0.62),
    at(solid(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 5), '#3b3047'), -0.45, 1.75, -0.9),
    at(solid(new THREE.SphereGeometry(0.09, 8, 6), '#ffc933'), -0.45, 2.22, -0.9),
    ...shipEyes(1.3, 1.2).map((e) => { e.scale.multiplyScalar(0.8); e.position.x *= 0.75; return e }),
  )
  g.userData.wheels = wheels
  return g
}

// The same ship after changing shape into a submarine: short fins, a little tower, a propeller
// and two lamps. Its nose points along +z and its middle is at y = 0.
export function subMesh() {
  const g = new THREE.Group(), prop = new THREE.Group()
  prop.add(solid(new THREE.BoxGeometry(1.5, 0.24, 0.07), '#ffc933'), solid(new THREE.BoxGeometry(0.24, 1.5, 0.07), '#ffc933'))
  prop.position.set(0, 0, -3.5)
  const lamp = (x) => at(new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff6c8', fog: false })), x, -0.3, 2.1)
  g.add(
    at(solid(new THREE.SphereGeometry(1, 12, 8), '#f7f4f0'), 0, 0, 0, 1.2, 0.95, 3),
    at(solid(new THREE.SphereGeometry(1, 12, 8), '#17323f', { roughness: 0.1, metalness: 0.4 }), 0, 0.42, 1.2, 0.74, 0.5, 1.1),
    at(solid(new THREE.CylinderGeometry(0.5, 0.62, 0.7, 10), '#ff5a36'), 0, 0.98, -0.4),
    at(solid(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 6), '#3b3047'), 0, 1.6, -0.4),
    at(solid(new THREE.SphereGeometry(0.11, 8, 6), '#ffc933'), 0, 1.98, -0.4),
    at(solid(new THREE.BoxGeometry(3.6, 0.14, 0.9), '#ff5a36'), 0, -0.1, -0.5),
    at(solid(new THREE.BoxGeometry(0.14, 1.5, 0.8), '#ff5a36'), 0, 0, -2.5),
    at(solid(new THREE.BoxGeometry(1.9, 0.14, 0.8), '#ff5a36'), 0, 0, -2.5),
    at(solid(new THREE.CylinderGeometry(0.4, 0.6, 0.8, 10), '#3b3047'), 0, 0, -3, 1, 1, 1, Math.PI / 2),
    prop, lamp(-0.7), lamp(0.7),
    ...shipEyes(0.5, 2.17),
  )
  g.userData.prop = prop
  return g
}

// The explorer in a space suit, about 1.6 tall, facing +z.
export function explorerMesh() {
  const g = new THREE.Group()
  const legs = [-0.14, 0.14].map((x) => at(solid(new THREE.CylinderGeometry(0.11, 0.12, 0.6, 8), '#f7f4f0'), x, 0.3, 0))
  g.add(...legs,
    at(solid(new THREE.CapsuleGeometry(0.27, 0.36, 4, 10), '#f7f4f0'), 0, 0.92, 0),
    at(solid(new THREE.BoxGeometry(0.42, 0.5, 0.2), '#ff5a36'), 0, 0.98, -0.27),
    at(solid(new THREE.SphereGeometry(0.3, 14, 10), '#f7f4f0', { flatShading: false }), 0, 1.42, 0),
    at(solid(new THREE.SphereGeometry(0.24, 14, 10), '#17323f', { roughness: 0.1, metalness: 0.5, flatShading: false }), 0, 1.42, 0.11, 1, 0.8, 1),
    ...[-0.36, 0.36].map((x) => at(solid(new THREE.CapsuleGeometry(0.08, 0.34, 3, 6), '#f7f4f0'), x, 0.95, 0, 1, 1, 1, 0, 0, x * 0.5)),
  )
  g.userData.legs = legs
  return g
}

// Nova as a small flying helper, keeping the explorer company.
export function droneMesh() {
  const g = new THREE.Group(), eye = () => solid(new THREE.SphereGeometry(0.06, 8, 6), '#1a1420', { flatShading: false })
  g.add(solid(new THREE.SphereGeometry(0.3, 16, 12), '#ff8a3d', { flatShading: false }), at(solid(new THREE.SphereGeometry(0.21, 14, 10), '#fff4e6', { flatShading: false }), 0, 0, 0.14),
    at(eye(), -0.09, 0.03, 0.33), at(eye(), 0.09, 0.03, 0.33), at(solid(new THREE.CylinderGeometry(0.015, 0.015, 0.25, 5), '#3b3047'), 0, 0.4, 0), at(solid(new THREE.SphereGeometry(0.05, 8, 6), '#ffc933', { emissive: '#ffc933', emissiveIntensity: 1 }), 0, 0.54, 0))
  // Lab goggles pushed up on the forehead.
  const lens = () => solid(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 12), '#bfeef2', { roughness: 0.1, metalness: 0.3, flatShading: false })
  const rim = () => solid(new THREE.TorusGeometry(0.08, 0.02, 6, 14), '#3b3047', { flatShading: false })
  for (const x of [-0.1, 0.1]) g.add(at(lens(), x, 0.2, 0.2, 1, 1, 1, 0.95), at(rim(), x, 0.2, 0.2, 1, 1, 1, -0.62))
  return g
}

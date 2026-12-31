import { file } from '../shared/files.js'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { rng } from '../shared/rng.js'
import { tempColour, starTemp } from './colour.js'

const PALETTE = {
  gas: [['#c98d5b', '#f1dcb6', '#9a5a3a'], ['#d6a26a', '#fbe9c9', '#b06f55'], ['#7d8fb8', '#d9e2f2', '#51608a']],
  icegiant: [['#4fb3c4', '#b8eef0', '#2c7f9e'], ['#5b7fe0', '#a9c1ff', '#3551a8']],
  lava: [['#2a1716', '#ff6a1f', '#ffd25a']], desert: [['#c77d45', '#eabf85', '#8b4d2c'], ['#b8925a', '#ecd9a8', '#7c5a35']],
  temperate: [['#1f6fa8', '#4f9d4e', '#e9e2c4'], ['#157f86', '#8f6bb0', '#f0e6d2'], ['#2458a0', '#c98b3d', '#f3ead4']],
  ice: [['#a9d3e6', '#f3fbff', '#6b9cba']], rock: [['#8a7f78', '#b9aea4', '#57504c']], mars: [['#b4532c', '#de8f5c', '#7a331d']], titan: [['#c98a2c', '#e0a84a', '#8a5a1c']], venus: [['#d8b26a', '#f4e0ac', '#a9793b']],
}
export function planetPalette(p) {
  const list = PALETTE[p.type]
  return list[Math.floor(rng(`look:${p.id}`)() * list.length)]
}

const noisePlanet = (p) => {
  const c = planetPalette(p).map((h) => new THREE.Color(h))
  return new THREE.ShaderMaterial({
    uniforms: { a: { value: c[0] }, b: { value: c[1] }, c: { value: c[2] }, seed: { value: rng(p.id)() * 50 }, bands: { value: p.type === 'gas' ? 1 : p.type === 'icegiant' ? 0.55 : 0 }, lava: { value: p.type === 'lava' ? 1 : 0 } },
    vertexShader: `varying vec3 o, n, w; void main(){ o = normalize(position); n = normalize(mat3(modelMatrix) * normal); w = (modelMatrix * vec4(position,1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w,1.); }`,
    fragmentShader: `varying vec3 o, n, w; uniform vec3 a, b, c; uniform float seed, bands, lava;
      float h(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float N(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      float F(vec3 p){ return N(p)*.5 + N(p*2.1)*.27 + N(p*4.3)*.15 + N(p*8.7)*.08; }
      void main(){ vec3 q = o * 2.2 + seed; float f = F(q + F(q*1.7)*.7);
        float band = F(vec3(o.y * 7. + F(q)*1.3, seed, 0.));
        float v = mix(f, band, bands);
        vec3 col = mix(a, b, smoothstep(.44, .54, v)); col = mix(col, c, smoothstep(.6, .72, v));
        vec3 l = normalize(-w); float d = max(dot(n, l), 0.);
        float rim = pow(1. - max(dot(n, normalize(cameraPosition - w)), 0.), 3.);
        gl_FragColor = vec4(col * (d * 1.15 + .05) + b * rim * (d + .08) * .5 + lava * b * smoothstep(.5,.6,v) * .5, 1.);
        #include <colorspace_fragment>
      }`,
  })
}
const loader = new THREE.TextureLoader()
function mapped(name) {
  const map = loader.load(file(`planets/${name}.webp`))
  map.colorSpace = THREE.SRGBColorSpace
  return new THREE.MeshStandardMaterial({ map, roughness: 0.95 })
}

function ringMesh(radius, p) {
  const inner = radius * 1.25, outer = radius * 2.3
  const g = new THREE.RingGeometry(inner, outer, 96, 1), uv = g.attributes.uv, q = g.attributes.position
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (Math.hypot(q.getX(i), q.getY(i)) - inner) / (outer - inner), 0.5)
  const map = loader.load(file('planets/ring.webp'))
  map.colorSpace = THREE.SRGBColorSpace
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, transparent: true, depthWrite: false, color: p.real ? '#ffffff' : planetPalette(p)[1] }))
  m.rotation.x = -Math.PI / 2
  return m
}

// Orbits are evenly spaced and sizes squeezed so everything fits on a screen. The angles of
// our own planets are where they really are today.
export function createSystem(canvas, star, planets) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#0d0a14')
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 4000)
  // Soft coloured mist behind everything. Real space is black; this is only for beauty.
  const tint = rng(`mist:${star.id}`), hue = tint()
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { a: { value: new THREE.Color().setHSL(hue, 0.75, 0.5) }, b: { value: new THREE.Color().setHSL((hue + 0.3 + tint() * 0.3) % 1, 0.8, 0.5) }, seed: { value: tint() * 40 } },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 a, b; uniform float seed;
      float h(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float N(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      float F(vec3 p){ return N(p)*.5 + N(p*2.1)*.27 + N(p*4.3)*.15 + N(p*8.7)*.08; }
      void main(){ vec3 v = normalize(d); float f = F(v * 1.6 + seed), g = F(v * 2.3 - seed + f);
        vec3 col = vec3(.035, .028, .06) + a * pow(f, 3.2) * .5 + b * pow(g, 3.6) * .45;
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  })))
  const controls = new OrbitControls(camera, canvas)
  const gap = 5.2, first = 9, edge = first + gap * Math.max(planets.length - 1, 0)
  camera.position.set(0, edge * 0.85 + 6, edge * 1.15 + 9)
  Object.assign(controls, { enablePan: false, enableDamping: true, minDistance: 4, maxDistance: edge * 4 + 20, maxPolarAngle: Math.PI * 0.95 })

  const colour = new THREE.Color().setRGB(...tempColour(starTemp(star.ci)))
  const size = THREE.MathUtils.clamp(3.4 - star.absmag * 0.14, 1.6, 4.6)
  const sun = new THREE.Mesh(new THREE.SphereGeometry(size, 48, 32), new THREE.MeshBasicMaterial({ color: colour.clone().lerp(new THREE.Color('#fff'), 0.45) }))
  sun.add(...[1.35, 1.9].map((k, i) => new THREE.Mesh(new THREE.SphereGeometry(size * k, 32, 24), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide, uniforms: { c: { value: colour }, k: { value: i ? 0.45 : 0.9 } },
    vertexShader: 'varying vec3 n, v; void main(){ vec4 p = modelViewMatrix * vec4(position,1.); n = normalize(normalMatrix * normal); v = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying vec3 n, v; uniform vec3 c; uniform float k; void main(){ float d = max(-dot(n, v), 0.); gl_FragColor = vec4(c, k * d * d); }',
  }))))
  const light = new THREE.PointLight(colour.clone().lerp(new THREE.Color('#fff'), 0.6), 3.4, 0, 0)
  scene.add(sun, light, new THREE.AmbientLight('#8a7fb0', 0.18))

  const r = rng(9), dust = new Float32Array(2400 * 3)
  for (let i = 0; i < 2400; i++) new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(900).toArray(dust, i * 3)
  const sky = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dust, 3)), new THREE.PointsMaterial({ color: '#b9b2cf', size: 1.6, sizeAttenuation: false }))
  scene.add(sky)

  const bodies = planets.map((p, i) => {
    const orbit = first + gap * i, radius = 0.62 * p.radius ** 0.42
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 40), p.id.startsWith('sol:') ? mapped(p.name) : noisePlanet(p))
    if (p.name === 'Uranus') mesh.rotation.z = 1.7
    if (p.name === 'Earth') mesh.rotation.z = 0.41
    const holder = new THREE.Group()
    holder.add(mesh)
    if (p.rings) { const ring = ringMesh(radius, p); ring.rotation.x += 0.45; mesh.rotation.x = 0.45; holder.add(ring) }
    const path = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 128 }, (_, k) => new THREE.Vector3(Math.cos(k * 0.0490874) * orbit, 0, Math.sin(k * 0.0490874) * orbit))), new THREE.LineBasicMaterial({ color: '#584d70' }))
    scene.add(holder, path)
    return { p, holder, mesh, orbit, radius, angle: p.angle }
  })
  const place = (b) => b.holder.position.set(Math.cos(b.angle) * b.orbit, 0, -Math.sin(b.angle) * b.orbit)
  bodies.forEach(place)

  let focus = null
  const v = new THREE.Vector3()
  return {
    scene, camera, controls,
    focus(id) { focus = bodies.find((b) => b.p.id === id) ?? null; if (focus) { focus.arrive = false; focus.dive = false } controls.minDistance = 4 },
    // Rushes in towards a planet, for landing.
    dive(id) { focus = bodies.find((b) => b.p.id === id) ?? null; if (focus) { focus.arrive = false; focus.dive = true; controls.minDistance = 0.1 } },
    update(dt) {
      for (const b of bodies) {
        b.mesh.rotateY(dt * 0.12)
        if (!b.p.id.startsWith('sol:')) { b.angle += dt * 0.25 / (1 + b.orbit / 6); place(b) }
      }
      const target = focus ? focus.holder.position : v.set(0, 0, 0)
      const before = controls.target.clone()
      controls.target.lerp(target, Math.min(1, dt * 4))
      camera.position.add(before.subVectors(controls.target, before))
      if (focus) {
        const want = focus.dive ? focus.radius * 1.6 : focus.radius * 7 + 1.5, off = camera.position.clone().sub(controls.target), d = off.length()
        if (focus.arrive !== true) { camera.position.copy(controls.target).add(off.multiplyScalar(1 + (want / d - 1) * Math.min(1, dt * 3))); if (Math.abs(d - want) < want * 0.05) focus.arrive = true }
      }
      controls.update(dt)
    },
    pick(x, y, width, height) {
      let best = null, near = 44
      for (const b of bodies) {
        v.copy(b.holder.position).project(camera)
        const px = Math.hypot((v.x * 0.5 + 0.5) * width - x, (0.5 - v.y * 0.5) * height - y) - b.radius / camera.position.distanceTo(b.holder.position) * height
        if (v.z < 1 && px < near) { near = px; best = b.p }
      }
      return best
    },
    labels: () => bodies.map((b) => ({ name: b.p.name, id: b.p.id, pos: b.holder.position, lift: b.radius })),
    dispose: () => disposeScene(scene, controls),
  }
}

export function disposeScene(scene, controls) {
  controls?.dispose()
  scene.traverse((o) => {
    o.geometry?.dispose()
    for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.dispose() }
  })
}

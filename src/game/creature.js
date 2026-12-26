import * as THREE from 'three'
import { traits, legCount } from '../shared/genome.js'

const ball = new THREE.SphereGeometry(1, 24, 18)
const spike = new THREE.ConeGeometry(0.5, 1, 6)
const tube = new THREE.CylinderGeometry(0.5, 0.42, 1, 10)
const leafShape = new THREE.SphereGeometry(1, 12, 8)
const SHARED = new Set([ball, spike, tube, leafShape])
export const isSharedGeometry = (g) => SHARED.has(g)

// Builds a body from a genome. Feet stand at y = 0 and it faces +z.
export function creatureMesh(genome) {
  const t = traits(genome)
  const root = new THREE.Group(), body = new THREE.Group()
  const hue = t.hue * 0.92
  const skin = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.72, 0.56), roughness: 0.7 })
  const belly = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.6, 0.78), roughness: 0.8 })
  const dark = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.65, 0.36), roughness: 0.8 })
  const white = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25 })
  const black = new THREE.MeshStandardMaterial({ color: '#1a1420', roughness: 0.15 })
  const green = new THREE.MeshStandardMaterial({ color: '#43a047', roughness: 0.8 })
  const add = (geo, mat, [x, y, z], [sx, sy, sz], parent = body) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true
    parent.add(m)
    return m
  }
  const s = 0.35 + t.size * 0.65, legs = legCount(t), reach = legs ? 0.15 + t.reach * 0.9 : 0
  add(ball, skin, [0, 0, 0], [s * 0.85, s * 0.78, s])
  add(ball, belly, [0, -s * 0.16, s * 0.12], [s * 0.72, s * 0.66, s * 0.9])
  const head = new THREE.Group()
  head.position.set(0, s * 0.62, s * 0.72)
  body.add(head)
  const hs = s * 0.62
  add(ball, skin, [0, 0, 0], [hs, hs * 0.92, hs * 0.9], head)
  const e = hs * (0.17 + t.eyes * 0.3)
  for (const side of [-1, 1]) {
    add(ball, white, [side * hs * 0.42, hs * 0.22, hs * 0.72], [e, e, e * 0.7], head)
    add(ball, black, [side * hs * 0.4, hs * 0.22, hs * 0.72 + e * 0.42], [e * 0.58, e * 0.58, e * 0.4], head)
    add(ball, white, [side * hs * 0.4 + e * 0.2, hs * 0.22 + e * 0.22, hs * 0.72 + e * 0.78], [e * 0.16, e * 0.16, e * 0.1], head)
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(hs * 0.2, hs * 0.035, 6, 14, Math.PI), black)
  mouth.position.set(0, -hs * 0.2, hs * 0.84)
  mouth.rotation.z = Math.PI
  head.add(mouth)

  const feet = []
  for (let i = 0; i < legs; i++) {
    const side = i % 2 ? 1 : -1, row = legs === 2 ? 0 : Math.floor(i / 2) / (legs / 2 - 1) - 0.5
    const hip = new THREE.Group()
    hip.position.set(side * s * 0.52, -s * 0.35, -row * s * 1.3)
    const w = 0.09 + s * 0.13
    add(tube, dark, [side * 0.04, -reach / 2, 0], [w, reach + s * 0.3, w], hip)
    add(ball, dark, [side * 0.04, -reach - s * 0.1, w * 0.4], [w * 0.8, w * 0.45, w], hip)
    body.add(hip)
    feet.push(hip)
  }
  if (t.fur > 0.15) {
    const n = Math.round(40 + t.fur * 170), fur = new THREE.InstancedMesh(spike, dark, n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3()
    const long = s * (0.1 + t.fur * 0.32)
    for (let i = 0; i < n; i++) {
      const y = 1 - 2 * (i + 0.5) / n, a = i * 2.39996, r = Math.sqrt(1 - y * y)
      d.set(Math.cos(a) * r, y, Math.sin(a) * r)
      const face = d.z > 0.55 && y > 0 ? 0 : 1
      q.setFromUnitVectors(up, d)
      m.compose(new THREE.Vector3(d.x * s * 0.85, d.y * s * 0.78, d.z * s), q, new THREE.Vector3(s * 0.13 * face, long * face, s * 0.13 * face))
      fur.setMatrixAt(i, m)
    }
    body.add(fur)
  }
  const leaves = Math.round(t.leaf * 7)
  for (let i = 0; i < leaves; i++) {
    const l = add(leafShape, green, [0, 0, 0], [s * 0.2, s * 0.05, s * (0.3 + t.leaf * 0.35)])
    const k = i - (leaves - 1) / 2
    l.position.set(k * s * 0.16, s * (0.92 - Math.abs(k) * 0.05), -s * 0.35)
    l.rotation.set(-0.7, k * 0.5, 0)
  }
  if (t.fins > 0.15) {
    const f = s * t.fins
    for (const side of [-1, 1]) {
      const fin = add(ball, belly, [side * s * 0.95, 0, 0.05], [f * 0.55, f * 0.07, f * 0.38])
      fin.rotation.z = side * -0.5
    }
    const tail = add(ball, belly, [0, s * 0.1, -s * 1.15], [f * 0.07, f * 0.6, f * 0.45])
    tail.rotation.x = -0.4
  }
  const stand = legs ? reach + s * 0.5 : s * 0.72
  body.position.y = stand
  root.add(body)
  root.userData = { feet, body, head, stand, height: stand + s * 1.3, slither: !legs }
  return root
}

export function animateCreature(root, time, moving) {
  const { feet, body, head, stand, slither } = root.userData
  feet.forEach((f, i) => { f.rotation.x = moving ? Math.sin(time * 9 + (i % 2 ? Math.PI : 0) + Math.floor(i / 2)) * 0.5 : 0 })
  body.position.y = stand + (moving ? Math.abs(Math.sin(time * 9)) * (slither ? 0.18 : 0.05) : Math.sin(time * 2.2) * 0.02)
  head.rotation.z = Math.sin(time * 1.3) * 0.09
  head.rotation.y = Math.sin(time * 0.7) * 0.2
}

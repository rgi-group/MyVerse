import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { shipMesh } from './look.js'
import { rng } from '../shared/rng.js'

// The ship shrinks until one cell is as big as a cave. The parts are the real parts of an
// animal cell; the creature they belong to is imagined.
export const CELL_PARTS = [
  { id: 'membrane', name: 'Cell skin', fact: 'The thin skin around a cell is called the membrane. It lets food in and keeps the cell together.' },
  { id: 'nucleus', name: 'Nucleus', fact: 'The nucleus is the control room. It keeps the DNA safe.' },
  { id: 'dna', name: 'DNA', fact: 'DNA is the recipe for the whole creature, written with four letters: A, C, G and T.' },
  { id: 'power', name: 'Power station', fact: 'These beans are mitochondria. They turn food into energy for the cell.' },
  { id: 'builders', name: 'Builders', fact: 'These dots are ribosomes. They read the recipe and build the parts the creature needs.' },
]
const BASE = { A: '#ff7a52', C: '#5b9bff', G: '#3ecfa4', T: '#c08bea' }
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

export function createCell(canvas, genome) {
  const r = rng(`cell:${genome}`)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#123a4a')
  scene.fog = new THREE.Fog('#123a4a', 16, 44)
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 80)
  camera.position.set(9, 3.5, 12)
  const controls = new OrbitControls(camera, canvas)
  Object.assign(controls, { enablePan: false, enableDamping: true, autoRotate: !calm, autoRotateSpeed: 0.5, minDistance: 5, maxDistance: 17 })
  scene.add(new THREE.HemisphereLight('#d8fff8', '#2a1840', 2.2))
  const lamp = new THREE.PointLight('#fff1c8', 260, 60)
  lamp.position.set(6, 9, 8)
  scene.add(lamp)
  const soft = (geo, color, extra = {}) => new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.45, ...extra }))

  // We are inside, so the skin of the cell is seen from within.
  const membrane = soft(new THREE.IcosahedronGeometry(21, 3), '#3fb7a6', { side: THREE.BackSide, flatShading: true, roughness: 0.8 })
  const nucleus = soft(new THREE.SphereGeometry(4, 32, 20), '#8d5fd3', { transparent: true, opacity: 0.38, depthWrite: false })
  scene.add(membrane, nucleus)

  // The creature's own DNA as a twisted ladder: one rung for each letter.
  const dna = new THREE.Group()
  const rail = [new THREE.BufferGeometry(), new THREE.BufferGeometry()], points = [[], []]
  ;[...genome].forEach((letter, i) => {
    const y = (i - (genome.length - 1) / 2) * 0.26, a = i * 0.55
    const rung = soft(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 6), BASE[letter], { emissive: BASE[letter], emissiveIntensity: 0.35 })
    rung.position.y = y
    rung.rotation.set(0, -a, Math.PI / 2)
    dna.add(rung)
    for (const k of [0, 1]) points[k].push(new THREE.Vector3(Math.cos(a) * (k ? 0.75 : -0.75), y, Math.sin(a) * (k ? 0.75 : -0.75)))
  })
  rail.forEach((g, k) => dna.add(new THREE.Line(g.setFromPoints(new THREE.CatmullRomCurve3(points[k]).getPoints(80)), new THREE.LineBasicMaterial({ color: '#fff4e6' }))))
  scene.add(dna)

  const place = (min, max) => new THREE.Vector3().setFromSphericalCoords(min + r() * (max - min), 0.5 + r() * 2.1, r() * 6.28)
  const beans = Array.from({ length: 6 }, () => {
    const m = soft(new THREE.CapsuleGeometry(0.7, 1.5, 6, 12), '#ff8a3d')
    m.position.copy(place(7.5, 13))
    m.rotation.set(r() * 3, r() * 3, r() * 3)
    scene.add(m)
    return m
  })
  const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshStandardMaterial({ color: '#ffe08a' }), 90)
  const spot = new THREE.Matrix4()
  for (let i = 0; i < dots.count; i++) dots.setMatrixAt(i, spot.setPosition(place(5.5, 17)))
  scene.add(dots)

  // The shrunken ship, pottering around the nucleus.
  const ship = shipMesh()
  ship.scale.setScalar(0.22)
  ship.userData.flame.visible = false
  scene.add(ship)

  const marks = [
    { id: 'nucleus', pos: new THREE.Vector3(0, 4.2, 0) }, { id: 'dna', pos: new THREE.Vector3(0, -2.2, 0) },
    { id: 'power', pos: beans[0].position }, { id: 'builders', pos: place(6, 9) }, { id: 'membrane', pos: new THREE.Vector3(-11, 6, -12) },
  ]
  return {
    scene, camera, controls,
    labels: () => marks.map((m) => ({ id: m.id, name: CELL_PARTS.find((p) => p.id === m.id).name, pos: m.pos, lift: 0 })),
    // Turns the view toward one part.
    look(id) {
      const m = marks.find((x) => x.id === id)
      if (!m) return
      controls.autoRotate = false
      const from = m.pos.clone().setY(m.pos.y * 0.3).normalize().multiplyScalar(-11).setY(3)
      camera.position.copy(m.pos.lengthSq() < 30 ? new THREE.Vector3(7, 3, 9) : from)
    },
    update(dt, time) {
      dna.rotation.y = time * 0.4
      beans.forEach((b, i) => { b.position.y += Math.sin(time * 0.6 + i * 2) * dt * 0.25; b.rotation.z += dt * 0.08 })
      const a = time * 0.35
      ship.position.set(Math.cos(a) * 6.2, 1.2 + Math.sin(time * 0.9) * 0.5, Math.sin(a) * 6.2)
      ship.rotation.y = -a
      controls.update(dt)
    },
    dispose() {
      controls.dispose()
      scene.traverse((m) => { m.geometry?.dispose(); for (const x of [m.material].flat()) x?.dispose() })
    },
  }
}

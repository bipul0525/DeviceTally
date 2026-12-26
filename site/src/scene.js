// The flock: one sheep per agent, its ear tag says what backs its "done".
// The page works without this file; it is loaded after the text (see main.js).
import {
  BufferAttribute, CanvasTexture, CapsuleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, Group,
  HemisphereLight, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, MeshBasicMaterial, PCFShadowMap, PerspectiveCamera,
  PlaneGeometry, Points, RingGeometry, PointsMaterial, BufferGeometry, Quaternion, Scene, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const DAY = { sky: new Color('#3e6cc0'), ground: new Color('#2a55a6'), sun: 3.1, hemi: 1.7 }
const NIGHT = { sky: new Color('#101b3a'), ground: new Color('#182a57'), sun: 0.75, hemi: 0.75 }
const GREEN = '#3aac83', AMBER = '#e8a531', BLUE = '#8db8f5'

let seed = 11
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (x) => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10) }
const mix = (a, b, t) => a + (b - a) * t
const TRACK = { x: 6.6, z: -0.6, r: 1.25 }
const hill = (x, z) => 0.55 * Math.sin(x * 0.21 + 0.6) * Math.cos(z * 0.17) + 0.22 * Math.sin(x * 0.5 + z * 0.33) - Math.max(0, -z - 9) * 0.05 + Math.exp(-((x + 9) ** 2 + (z + 20) ** 2) / 90) * 3

// Wool: overlapping balls around an egg, as in the logo.
function woolGeometry(fine) {
  const parts = []
  const n = 66
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, a = i * 2.39996, r = Math.sqrt(1 - y * y)
    const s = 0.22 + rnd() * 0.13
    const g = new IcosahedronGeometry(s, fine)
    g.translate(r * Math.cos(a) * 0.58, y * 0.5, r * Math.sin(a) * 0.84)
    parts.push(g)
  }
  const core = new IcosahedronGeometry(0.72, 3); core.scale(0.9, 0.8, 1.15); parts.push(core)
  const g = mergeGeometries(parts)
  // A little curl in the surface, so it isn't plastic.
  const p = g.attributes.position, nn = g.attributes.normal
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const d = 0.012 * Math.sin(x * 31 + y * 17) * Math.sin(y * 29 + z * 23) * Math.sin(z * 27 + x * 11)
    p.setXYZ(i, x + nn.getX(i) * d, y + nn.getY(i) * d, z + nn.getZ(i) * d)
  }
  return g
}
function fringeGeometry() {
  const at = [[-0.2, 0.2, 0.12, 0.17], [0, 0.26, 0.14, 0.2], [0.2, 0.2, 0.12, 0.17], [-0.1, 0.33, 0.02, 0.19], [0.12, 0.33, 0.02, 0.19]]
  return mergeGeometries(at.map(([x, y, z, s]) => new IcosahedronGeometry(s, 3).translate(x, y, z)))
}

function tagTexture(name, line, color) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 400
  const g = c.getContext('2d')
  g.fillStyle = color; g.fillRect(0, 0, 512, 400)
  g.fillStyle = '#14203d'
  g.beginPath(); g.arc(256, 52, 20, 0, 7); g.fill()
  g.textAlign = 'center'
  g.font = '800 104px Gabarito, system-ui, sans-serif'; g.fillText(name, 256, 208, 460)
  g.font = '700 62px Gabarito, system-ui, sans-serif'; g.fillText(line, 256, 308, 460)
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8
  return t
}

export async function start(canvas, { still = false } = {}) {
  try { await document.fonts.load('800 40px Gabarito') } catch {}
  const small = Math.min(innerWidth, innerHeight) < 600
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  const scene = new Scene()
  scene.background = new Color()
  scene.fog = new Fog(0, 13, 44)
  const camera = new PerspectiveCamera(34, 1, 0.1, 120)

  const hemi = new HemisphereLight('#dfeaff', '#36549a', 1)
  const sun = new DirectionalLight('#fff3dc', 1)
  sun.position.set(7, 11, 8)
  sun.castShadow = true
  sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048)
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 40 })
  sun.shadow.radius = 5; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03
  scene.add(hemi, sun)

  // Ground
  const land = new PlaneGeometry(90, 70, 120, 96); land.rotateX(-Math.PI / 2); land.translate(0, 0, -16)
  const lp = land.attributes.position
  for (let i = 0; i < lp.count; i++) lp.setY(i, hill(lp.getX(i), lp.getZ(i)))
  land.computeVertexNormals()
  const groundMat = new MeshStandardMaterial({ roughness: 1 })
  const ground = new Mesh(land, groundMat); ground.receiveShadow = true; scene.add(ground)

  // Grass: one blade, many times, bent by the wind on the graphics card.
  const count = small ? 7000 : 26000
  const blade = new PlaneGeometry(0.024, 0.3, 1, 3); blade.translate(0, 0.15, 0)
  const bp = blade.attributes.position
  for (let i = 0; i < bp.count; i++) bp.setX(i, bp.getX(i) * (1 - bp.getY(i) / 0.32))
  const bn = blade.attributes.normal
  for (let i = 0; i < bn.count; i++) bn.setXYZ(i, 0, 1, 0)
  const wind = { value: 0 }
  const grassMat = new MeshStandardMaterial({ roughness: 1, side: DoubleSide })
  grassMat.onBeforeCompile = (s) => {
    s.uniforms.wind = wind
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wind;')
      .replace('#include <begin_vertex>', `vec3 transformed = position;
        vec2 at = instanceMatrix[3].xz;
        float h = position.y / 0.3;
        transformed.x += h * h * (0.05 * sin(wind * 1.4 + at.x * 0.9 + at.y * 0.5) + 0.03 * sin(wind * 2.7 + at.x * 3.1));`)
  }
  const grass = new InstancedMesh(blade, grassMat, count)
  const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), v = new Vector3(), sc = new Vector3(), tint = new Color()
  for (let i = 0; i < count; i++) {
    const x = (rnd() - 0.5) * 32 + 3, z = 9 - Math.pow(rnd(), 1.3) * 27
    const off = Math.abs(Math.hypot(x - TRACK.x, z - TRACK.z) - TRACK.r) < 0.26
    q.setFromAxisAngle(up, (rnd() - 0.5) * 2.2); sc.set(1, off ? 0 : 0.45 + rnd() * 0.8, 1)
    m.compose(v.set(x, hill(x, z) - 0.02, z), q, sc); grass.setMatrixAt(i, m)
    grass.setColorAt(i, tint.setScalar(0.92 + rnd() * 0.4))
  }
  grass.receiveShadow = true; grass.frustumCulled = false; scene.add(grass)

  // Sheep
  const woolG = woolGeometry(small ? 2 : 3), fringeG = fringeGeometry()
  const wool = new MeshStandardMaterial({ color: '#fbfaf6', roughness: 0.95 })
  const black = new MeshStandardMaterial({ color: '#1c1d22', roughness: 0.62 })
  const white = new MeshBasicMaterial({ color: '#ffffff' })
  const cord = new MeshStandardMaterial({ color: '#d8deea', roughness: 0.6 })
  const headG = new SphereGeometry(0.3, 32, 24); headG.scale(0.86, 1.2, 0.86)
  const earG = new SphereGeometry(0.17, 20, 14); earG.scale(1.55, 0.62, 0.42); earG.translate(0.2, 0, 0)
  const eyeG = new SphereGeometry(0.05, 16, 12); eyeG.scale(0.82, 1.08, 0.5)
  const legG = new CapsuleGeometry(0.075, 0.42, 4, 10)
  const tagG = new RoundedBoxGeometry(0.46, 0.36, 0.035, 3, 0.05)
  { // the box's faces all show the whole picture: keep it on the front and back only
    const uv = tagG.attributes.uv, p = tagG.attributes.position, n = tagG.attributes.normal
    for (let i = 0; i < uv.count; i++) {
      if (Math.abs(n.getZ(i)) > 0.5) uv.setXY(i, clamp((n.getZ(i) > 0 ? p.getX(i) : -p.getX(i)) / 0.46 + 0.5), clamp(p.getY(i) / 0.36 + 0.5))
      else uv.setXY(i, 0.02, 0.02)
    }
  }
  const flock = []
  const sheep = (o) => {
    const root = new Group(), body = new Group(), head = new Group(), tag = new Group()
    const add = (parent, geo, mat, x = 0, y = 0, z = 0) => { const k = new Mesh(geo, mat); k.position.set(x, y, z); k.castShadow = true; k.receiveShadow = true; parent.add(k); return k }
    add(body, woolG, wool)
    body.position.y = 1.02; root.add(body)
    const legs = [[-0.3, 0.45], [0.3, 0.45], [-0.3, -0.45], [0.3, -0.45]].map(([x, z]) => { const l = new Group(); l.position.set(x, 0.62, z); add(l, legG, black, 0, -0.3, 0); root.add(l); return l })
    head.position.set(0, 0.26, 1.02); body.add(head)
    add(head, headG, black, 0, -0.06, 0.06); add(head, fringeG, wool, 0, 0, -0.04)
    const earL = new Group(), earR = new Group()
    earR.position.set(0.2, 0.06, 0.02); earL.position.set(-0.2, 0.06, 0.02); earL.scale.x = -1
    earR.rotation.z = -0.3; earL.rotation.z = 0.3
    add(earR, earG, black); add(earL, earG, black); head.add(earR, earL)
    const eyes = [-0.115, 0.115].map((x) => { const e = add(head, eyeG, white, x, 0.02, 0.3); e.castShadow = false; return e })
    // The tag hangs from the ear by a short loop.
    tag.position.set(0.5, -0.05, 0.22); head.add(tag)
    add(tag, new CylinderGeometry(0.009, 0.009, 0.12, 6), cord, 0, -0.02, 0)
    const face = new MeshStandardMaterial({ map: tagTexture(o.name, o.line, o.color), roughness: 0.55, emissive: '#ffffff', emissiveIntensity: 0.12 })
    face.emissiveMap = face.map
    add(tag, tagG, face, 0, -0.24, 0)
    root.position.set(o.x, hill(o.x, o.z) - 0.02, o.z); root.rotation.y = o.turn; root.scale.setScalar(o.size ?? 1)
    scene.add(root)
    flock.push({ ...o, root, body, head, legs, eyes, tag, phase: rnd() * 9, blink: rnd() * 4, look: 0 })
  }
  sheep({ name: 'web-app', line: 'Tests stale', color: AMBER, x: 0.2, z: 1.0, turn: 0.28, does: 'look' })
  sheep({ name: 'api', line: 'Tests passed', color: GREEN, x: 3.3, z: 0.6, turn: 0.1, does: 'look' })
  sheep({ name: 'mobile', line: 'Stuck', color: AMBER, x: TRACK.x, z: TRACK.z, turn: 0, does: 'circle' })
  sheep({ name: 'docs', line: 'Working', color: BLUE, x: 1.7, z: -4.2, turn: 0.9, does: 'graze' })
  sheep({ name: 'billing', line: 'Working', color: BLUE, x: 5.2, z: -6.4, turn: -0.9, does: 'graze' })
  sheep({ name: 'search', line: 'Working', color: BLUE, x: 2.6, z: -10.5, turn: 0.2, does: 'graze' })
  if (!small) {
    sheep({ name: 'design', line: 'Working', color: BLUE, x: 10.4, z: -6.8, turn: -0.5, does: 'graze' })
    sheep({ name: 'infra', line: 'Working', color: BLUE, x: 8.2, z: -12, turn: 0.7, does: 'graze' })
  }
  // The track the stuck one has worn into the hill.
  const path = new RingGeometry(TRACK.r - 0.24, TRACK.r + 0.24, 72, 4); path.rotateX(-Math.PI / 2)
  const pp = path.attributes.position
  for (let i = 0; i < pp.count; i++) { const x = pp.getX(i) + TRACK.x, z = pp.getZ(i) + TRACK.z; pp.setXYZ(i, x, hill(x, z) + 0.03, z) }
  path.computeVertexNormals()
  const pathMat = new MeshStandardMaterial({ roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const worn = new Mesh(path, pathMat); worn.receiveShadow = true; scene.add(worn)

  // Stars, for the last scene
  const sp = new Float32Array(500 * 3)
  for (let i = 0; i < 500; i++) { const a = rnd() * 2.6 + 0.25, e = 0.1 + rnd() * 0.9; sp.set([-Math.cos(a) * Math.cos(e) * 80, Math.sin(e) * 80, -Math.sin(a) * Math.cos(e) * 80], i * 3) }
  const starG = new BufferGeometry(); starG.setAttribute('position', new BufferAttribute(sp, 3))
  const stars = new Points(starG, new PointsMaterial({ color: '#dfe8ff', size: small ? 1.8 : 2.4, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }))
  scene.add(stars)

  // Where the camera is in each scene: [from, at, how much further on a phone, how far left there].
  const V = (x, y, z) => new Vector3(x, y, z)
  const views = [
    [V(1.6, 2.35, 10.8), V(2.1, 1.3, -0.6), 1.12, 1],
    [V(1.5, 2.0, 5.9), V(0.75, 1.36, 1.6), 1.05, 0.35],
    [V(4.4, 2.0, 6.2), V(3.65, 1.42, 1.2), 1.05, 0.35],
    [V(6.6, 3.7, 7.2), V(6.1, 1.1, -0.6), 1.2, -0.4],
    [V(2.6, 3.6, 13.5), V(3.0, 2.6, -2), 1.1, 0.9],
  ]
  let W = 0, H = 0
  const size = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h || (w === W && h === H)) return
    W = w; H = h
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.6 : 1.75))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.fov = w < h ? 46 : 34
    // The words have the left on a wide window and the bottom on a phone: the scene moves over.
    if (w > 860) camera.setViewOffset(w, h, -w * 0.19, 0, w, h); else camera.setViewOffset(w, h, 0, h * 0.17, w, h)
    camera.updateProjectionMatrix()
  }

  const pointer = { x: 0, y: 0 }
  addEventListener('pointermove', (e) => { pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = (e.clientY / innerHeight) * 2 - 1 }, { passive: true })
  const from = new Vector3(), at = new Vector3()
  let shown = null, want = 0, last = 0

  function draw(now) {
    const t = now / 1000, dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now
    size()
    shown = shown === null || still ? want : shown + (want - shown) * (1 - Math.exp(-dt * 7))
    const i = Math.min(views.length - 2, Math.floor(shown)), k = smooth((shown - i - 0.18) / 0.64)
    const far = W < H ? mix(views[i][2], views[i + 1][2], k) : 1
    from.lerpVectors(views[i][0], views[i + 1][0], k); at.lerpVectors(views[i][1], views[i + 1][1], k)
    from.sub(at).multiplyScalar(far).add(at)
    const left = W < H ? mix(views[i][3], views[i + 1][3], k) : 0; from.x -= left; at.x -= left
    from.x += pointer.x * 0.12 + Math.sin(t * 0.3) * 0.04; from.y -= pointer.y * 0.06
    camera.position.copy(from); camera.lookAt(at)

    const night = smooth((shown - 3.15) / 0.7)
    scene.background.lerpColors(DAY.sky, NIGHT.sky, night); scene.fog.color.copy(scene.background)
    groundMat.color.lerpColors(DAY.ground, NIGHT.ground, night); grassMat.color.copy(groundMat.color).multiplyScalar(1.25); pathMat.color.copy(groundMat.color).multiplyScalar(0.62)
    sun.intensity = mix(DAY.sun, NIGHT.sun, night); hemi.intensity = mix(DAY.hemi, NIGHT.hemi, night)
    sun.color.set('#fff3dc').lerp(tint.set('#a9c2ff'), night)
    stars.material.opacity = night
    wind.value = t

    for (const s of flock) {
      const b = Math.sin(t * 1.7 + s.phase)
      let y = 1.02 + b * 0.008, nod = 0, turn = 0, step = 0
      if (s.does === 'circle') {
        const a = t * 0.42, r = TRACK.r
        if (night < 0.98) {
          s.root.position.x = s.x + Math.cos(-a) * r; s.root.position.z = s.z + Math.sin(-a) * r
          s.root.position.y = hill(s.root.position.x, s.root.position.z) - 0.02
          s.root.rotation.y = a + Math.PI
        }
        step = (1 - night) * 0.42; nod = 0.12; turn = 0.25
      } else if (s.does === 'graze') {
        nod = mix(0.75 + Math.max(0, Math.sin(t * 0.35 + s.phase)) * -0.7 + 0.04 * Math.sin(t * 5 + s.phase), 0.25, night)
      } else {
        turn = clamp(pointer.x * 0.35 - s.turn * 0.55, -0.6, 0.6); nod = 0.02 + pointer.y * 0.12 + b * 0.015
      }
      // At night they lie down.
      s.body.position.y = mix(y, 0.6, night); nod = mix(nod, 0.32, night); turn *= 1 - night
      s.head.rotation.x += (nod - s.head.rotation.x) * 0.08; s.head.rotation.y += (turn - s.head.rotation.y) * 0.08
      if (s.does === 'graze') s.head.position.y = 0.26 - s.head.rotation.x * 0.32
      s.legs.forEach((l, n) => { l.rotation.x = Math.sin(t * 5 + (n === 0 || n === 3 ? 0 : Math.PI)) * step + night * (n < 2 ? -1.35 : 1.35); l.position.y = mix(0.62, 0.3, night) })
      s.tag.rotation.z = Math.sin(t * 1.9 + s.phase) * 0.06; s.tag.rotation.x = -s.head.rotation.x
      const shut = night > 0.75 ? 0.12 : (t + s.blink) % 4.3 < 0.13 ? 0.1 : 1
      for (const e of s.eyes) e.scale.y += (shut - e.scale.y) * 0.5
    }
    renderer.render(scene, camera)
  }

  let raf = 0, on = false
  const loop = (now) => { draw(now); raf = on ? requestAnimationFrame(loop) : 0 }
  return {
    to(x) { want = clamp(x, 0, views.length - 1); if (still) draw(4000) },
    run(yes) { on = yes && !still; if (on && !raf) raf = requestAnimationFrame(loop) },
    draw,
  }
}

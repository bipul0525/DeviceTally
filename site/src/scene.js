// The flock: one sheep per agent, its ear tag says what backs its "done".
// The page works without this file; it is loaded after the text (see main.js).
import {
  BufferAttribute, CanvasTexture, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, Group,
  HemisphereLight, IcosahedronGeometry, InstancedMesh, LatheGeometry, Line, LineBasicMaterial, Matrix4, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera,
  PlaneGeometry, Points, RingGeometry, PointsMaterial, BufferGeometry, Quaternion, Scene, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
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

// One skin over many balls: every vertex is pushed out from the middle to where the balls, melted
// into each other, end. `blend` is how soft the folds between them are; the folds are darker.
function melt(balls, detail, blend, [cx, cy, cz] = [0, 0, 0]) {
  let g = new IcosahedronGeometry(1, detail)
  g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g, 1e-4)
  const near = (x, y, z) => { // distance to the melted surface
    let sum = 0, min = 9
    for (const [a, b, c, r, sy = 1] of balls) {
      const d = Math.hypot(x - a, (y - b) / sy, z - c) - r
      if (d < min) min = d
      sum += Math.exp(-d / blend)
    }
    return [-Math.log(sum) * blend, min]
  }
  const p = g.attributes.position, shade = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    let t = 2.2, d = [0, 0]
    for (let k = 0; k < 16; k++) { d = near(cx + x * t, cy + y * t, cz + z * t); t -= d[0] * 0.85; if (Math.abs(d[0]) < 0.002) break }
    p.setXYZ(i, cx + x * t, cy + y * t, cz + z * t)
    const fold = clamp((d[1] - d[0]) / (blend * 1.5)) // how much more than one ball there is
    shade.set([1 - fold * 0.3, 1 - fold * 0.25, 1 - fold * 0.13], i * 3)
  }
  g.setAttribute('color', new BufferAttribute(shade, 3))
  g.computeVertexNormals()
  return g
}
function woolGeometry(detail) {
  const balls = [[0, 0, 0, 0.56], [0, 0, 0.36, 0.52], [0, 0.02, -0.36, 0.54]]
  const n = 58
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, a = i * 2.39996 + rnd() * 0.35, r = Math.sqrt(1 - y * y)
    balls.push([r * Math.cos(a) * 0.55, y * 0.47 + 0.02, r * Math.sin(a) * 0.82, 0.17 + rnd() * 0.09])
  }
  balls.push([0, 0.2, 0.86, 0.25], [-0.15, 0.08, 0.84, 0.21], [0.15, 0.08, 0.84, 0.21], [0, 0.12, -1.0, 0.13]) // neck, tail
  return melt(balls, detail, 0.036)
}
const fringeGeometry = (detail) => melt([
  [0, 0.27, 0.02, 0.17], [-0.15, 0.25, 0.04, 0.14], [0.15, 0.25, 0.04, 0.14], [0, 0.25, 0.17, 0.12], [-0.1, 0.35, 0, 0.13], [0.11, 0.35, -0.02, 0.13],
  [-0.21, 0.14, -0.1, 0.15], [0.21, 0.14, -0.1, 0.15], [0, 0.16, -0.16, 0.22],
], detail, 0.03, [0, 0.25, 0])
// Forehead, cheeks and a muzzle that narrows.
const headGeometry = () => melt([[0, 0.05, 0.01, 0.2], [0, -0.1, 0.06, 0.172], [0, -0.24, 0.15, 0.15], [0, -0.3, 0.19, 0.12]], 22, 0.075, [0, -0.08, 0.06])
function earGeometry() { // a leaf: thin, wide in the middle, a soft point, the end hanging
  const g = new SphereGeometry(1, 28, 18), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), u = (x + 1) / 2, w = 0.35 + 0.65 * Math.sin(Math.PI * Math.pow(u, 0.75))
    p.setXYZ(i, u * 0.43 - 0.02, p.getY(i) * 0.105 * w - u * u * 0.1, p.getZ(i) * 0.05 * w - (1 - p.getY(i) ** 2) * 0.012 + u * 0.03)
  }
  g.computeVertexNormals(); return g
}
const legGeometry = () => new LatheGeometry([[0, -0.6], [0.088, -0.6], [0.09, -0.55], [0.07, -0.51], [0.056, -0.45], [0.05, -0.32], [0.062, -0.25], [0.06, -0.18], [0.085, 0], [0.1, 0.12], [0, 0.14]].map(([x, y]) => new Vector2(x, y)), 18)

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
  sun.shadow.radius = 5; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.13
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
  const woolG = woolGeometry(small ? 30 : 46), fringeG = fringeGeometry(small ? 14 : 22)
  const wool = new MeshStandardMaterial({ color: '#fffdf8', roughness: 1, vertexColors: true })
  // The curl of the fleece is only in how it takes the light, and its edge glows a little.
  wool.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 at;').replace('#include <begin_vertex>', '#include <begin_vertex>\nat = position;')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 at;
      float curl(vec3 p) {
        p += 0.35 * sin(p.yzx * 1.7);
        return sin(p.x) * sin(p.y) * sin(p.z) + 0.5 * sin(p.x * 2.1 + 1.3) * sin(p.y * 2.3) * sin(p.z * 1.9 + 0.7);
      }`).replace('#include <normal_fragment_maps>', `
        vec3 c = at * 26.0; float e = 0.12, c0 = curl(c);
        vec3 bump = vec3(curl(c + vec3(e, 0., 0.)) - c0, curl(c + vec3(0., e, 0.)) - c0, curl(c + vec3(0., 0., e)) - c0) / e;
        float close = smoothstep(16.0, 4.0, length(vViewPosition));
        normal = normalize(normal - 0.17 * close * (viewMatrix * vec4(bump, 0.)).xyz);`)
      .replace('#include <opaque_fragment>', `
        outgoingLight += diffuseColor.rgb * vec3(0.72, 0.84, 1.0) * 0.16 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.0);
        #include <opaque_fragment>`)
  }
  const black = new MeshStandardMaterial({ color: '#1d1e24', roughness: 0.72 })
  const white = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, emissive: '#ffffff', emissiveIntensity: 0.35 })
  const pupil = new MeshStandardMaterial({ color: '#0d0e12', roughness: 0.15 })
  const cord = new MeshStandardMaterial({ color: '#d8deea', roughness: 0.6 })
  const headG = headGeometry(), earG = earGeometry(), legG = legGeometry()
  const eyeG = new SphereGeometry(0.052, 20, 16); eyeG.scale(0.86, 1.08, 0.55)
  const pupilG = new SphereGeometry(0.026, 16, 12); pupilG.scale(1, 1.25, 0.5)
  // Eyes sit on the skin, wherever that is.
  const hp = headG.attributes.position; let skin = 0
  for (let i = 0; i < hp.count; i++) if (Math.hypot(hp.getX(i) - 0.105, hp.getY(i) - 0.03) < 0.03) skin = Math.max(skin, hp.getZ(i))
  const glintG = new SphereGeometry(0.008, 8, 6)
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
    const legs = [[-0.3, 0.45], [0.3, 0.45], [-0.3, -0.45], [0.3, -0.45]].map(([x, z]) => { const l = new Group(); l.position.set(x, 0.62, z); add(l, legG, black); root.add(l); return l })
    head.position.set(0, 0.26, 1.02); body.add(head)
    add(head, headG, black); add(head, fringeG, wool, 0, -0.02, 0)
    const earL = new Group(), earR = new Group()
    earR.position.set(0.18, 0.08, 0); earL.position.set(-0.18, 0.08, 0); earL.scale.x = -1
    earR.rotation.z = -0.12; earL.rotation.z = 0.12
    add(earR, earG, black); add(earL, earG, black); head.add(earR, earL)
    const eyes = [-1, 1].map((side) => {
      const e = new Group(); e.position.set(side * 0.105, 0.03, skin - 0.006); e.rotation.y = side * 0.38; head.add(e)
      add(e, eyeG, white); const look = new Group(); e.add(look)
      add(look, pupilG, pupil, -side * 0.008, 0, 0.024); add(look, glintG, white, 0.008 - side * 0.008, 0.013, 0.037)
      e.traverse((k) => { k.castShadow = false }); e.userData.look = look
      return e
    })
    // The tag hangs from the ear by a short loop.
    tag.position.set(0.5, -0.03, 0.2); head.add(tag)
    add(tag, new CylinderGeometry(0.009, 0.009, 0.12, 6), cord, 0, -0.02, 0)
    const face = new MeshStandardMaterial({ map: tagTexture(o.name, o.line, o.color), roughness: 0.55, emissive: '#ffffff', emissiveIntensity: 0.12 })
    face.emissiveMap = face.map
    add(tag, tagG, face, 0, -0.24, 0)
    root.position.set(o.x, hill(o.x, o.z) - 0.02, o.z); root.rotation.y = o.turn; root.scale.setScalar(o.size ?? 1)
    scene.add(root)
    flock.push({ ...o, root, body, head, legs, eyes, tag, phase: rnd() * 9, blink: rnd() * 4, awake: 0 })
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

  // The night: stars that twinkle in three groups, one that falls, fireflies, and the letter z.
  const dots = (n, place, color, size) => {
    const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(place(i), i * 3)
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(a, 3))
    const d = new Points(g, new PointsMaterial({ color, size, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }))
    d.frustumCulled = false; scene.add(d); return d
  }
  const inSky = () => { const a = rnd() * 2.6 + 0.25, e = 0.1 + rnd() * 0.9; return [-Math.cos(a) * Math.cos(e) * 80, Math.sin(e) * 80, -Math.sin(a) * Math.cos(e) * 80] }
  const px = small ? 1.6 : 1.75
  const stars = [1, 1.3, 1.8].map((k, n) => dots([240, 170, 90][n], inSky, '#dfe8ff', k * px))
  const flies = Array.from({ length: small ? 12 : 22 }, () => ({ x: -3 + rnd() * 13, y: 0.3 + rnd() * 1.5, z: 4 - rnd() * 9, p: rnd() * 9, s: 0.25 + rnd() * 0.35 }))
  const glow = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), k = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    k.addColorStop(0, '#fff3c4'); k.addColorStop(0.18, '#ffcf66'); k.addColorStop(0.4, 'rgba(255,190,70,.22)'); k.addColorStop(1, 'rgba(255,190,70,0)')
    g.fillStyle = k; g.fillRect(0, 0, 64, 64); return new CanvasTexture(c)
  })()
  for (const f of flies) { f.dot = new Sprite(new SpriteMaterial({ map: glow, transparent: true, opacity: 0, depthWrite: false, fog: false })); f.dot.scale.setScalar(0.2); scene.add(f.dot) }
  const zed = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '800 120px Gabarito, system-ui, sans-serif'; g.fillText('z', 64, 96); return new CanvasTexture(c) })()
  for (const s of flock.filter((x) => x.does !== 'graze')) {
    s.zeds = [0, 1, 2].map(() => { const k = new Sprite(new SpriteMaterial({ map: zed, color: '#c9d8ff', transparent: true, opacity: 0, depthWrite: false, fog: false })); scene.add(k); return k })
  }
  const fallG = new BufferGeometry(); fallG.setAttribute('position', new BufferAttribute(new Float32Array(6), 3)); fallG.setAttribute('color', new BufferAttribute(new Float32Array([1, 1, 1, 0.06, 0.1, 0.23]), 3))
  const falling = new Line(fallG, new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, fog: false, depthWrite: false })); falling.frustumCulled = false; scene.add(falling)
  function nightLife(t, night) {
    stars.forEach((d, n) => { d.material.opacity = night * (0.62 + 0.38 * Math.sin(t * (0.9 + n * 0.55) + n * 2.1)) })
    for (const f of flies) {
      f.dot.position.set(f.x + Math.sin(t * f.s + f.p) * 1.1, 0, f.z + Math.cos(t * f.s * 0.8 + f.p) * 0.8)
      f.dot.position.y = hill(f.dot.position.x, f.dot.position.z) + f.y + Math.sin(t * f.s * 1.7 + f.p) * 0.25
      f.dot.material.opacity = night * Math.pow(Math.max(0, Math.sin(t * 0.9 + f.p * 3)), 2)
    }
    for (const s of flock) s.zeds?.forEach((k, n) => {
      const u = (t * 0.2 + s.phase + n / 3) % 1
      s.head.getWorldPosition(k.position)
      k.position.x += 0.34 + u * 0.45 + Math.sin(u * 7 + n) * 0.07; k.position.y += 0.5 + u * 1.15; k.position.z += 0.3
      k.scale.setScalar(0.13 + u * 0.24); k.material.rotation = Math.sin(u * 5 + s.phase) * 0.25
      k.material.opacity = smooth((night - 0.7) / 0.3) * Math.sin(Math.PI * u) * (1 - s.awake) * 0.95
    })
    const every = 5.5, u = (t % every) / 1.1, turn = Math.floor(t / every), side = ((turn * 0.618) % 1) * 26
    falling.material.opacity = u < 1 ? night * Math.sin(Math.PI * u) : 0
    if (u < 1) {
      const x = 4 + side - u * 13, y = 25 - ((turn * 0.37) % 1) * 6 - u * 5.5
      fallG.attributes.position.array.set([x, y, -48, x + 3.6, y + 1.5, -48]); fallG.attributes.position.needsUpdate = true
    }
  }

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

  const pointer = { x: 0, y: 0, px: -999, py: -999 }
  const point = (e) => { pointer.px = e.clientX; pointer.py = e.clientY; pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = (e.clientY / innerHeight) * 2 - 1 }
  addEventListener('pointermove', point, { passive: true }); addEventListener('pointerdown', point, { passive: true })
  const spot = new Vector3()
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
    const box = night > 0.5 ? canvas.getBoundingClientRect() : null
    wind.value = t

    for (const s of flock) {
      // Asleep, one wakes when the pointer comes near.
      let near = 0
      if (box) {
        s.head.getWorldPosition(spot).project(camera)
        near = Math.hypot((spot.x + 1) / 2 * W + box.left - pointer.px, (1 - spot.y) / 2 * H + box.top - pointer.py) < Math.max(60, W * 0.075) ? 1 : 0
      }
      s.awake += (near - s.awake) * (1 - Math.exp(-dt * (near ? 7 : 1.3)))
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
      s.body.position.y = mix(y, 0.6, night); nod = mix(nod, mix(0.36 + Math.sin(t * 1.25 + s.phase) * 0.05, -0.12, s.awake), night)
      turn = mix(turn, clamp(pointer.x * 0.5 - s.turn * 0.5, -0.6, 0.6) * s.awake, night)
      const air = night * (1 - s.awake * 0.5) * Math.sin(t * 1.25 + s.phase) // a sleeper's slow breath
      s.body.scale.set(1 + air * 0.012, 1 + air * 0.03, 1 + air * 0.008)
      s.head.rotation.x += (nod - s.head.rotation.x) * 0.08; s.head.rotation.y += (turn - s.head.rotation.y) * 0.08
      if (s.does === 'graze') s.head.position.y = 0.26 - s.head.rotation.x * 0.32
      s.legs.forEach((l, n) => { l.rotation.x = Math.sin(t * 5 + (n === 0 || n === 3 ? 0 : Math.PI)) * step + night * (n < 2 ? -1.35 : 1.35); l.position.y = mix(0.62, 0.3, night) })
      s.tag.rotation.z = Math.sin(t * 1.9 + s.phase) * 0.06; s.tag.rotation.x = -s.head.rotation.x
      const shut = night > 0.75 && s.awake < 0.35 ? 0.12 : (t + s.blink) % 4.3 < 0.13 ? 0.1 : 1
      for (const e of s.eyes) { e.scale.y += (shut - e.scale.y) * 0.5; e.userData.look.position.set(clamp(pointer.x * 0.02, -0.012, 0.012), -pointer.y * 0.012, 0) }
    }
    nightLife(t, night)
    renderer.render(scene, camera)
  }

  let raf = 0, on = false
  const loop = (now) => { draw(now); raf = on ? requestAnimationFrame(loop) : 0 }
  return {
    to(x) { want = clamp(x, 0, views.length - 1); if (still) draw(4000) },
    cut() { shown = null },
    run(yes) { on = yes && !still; if (on && !raf) raf = requestAnimationFrame(loop) },
    draw,
  }
}

import * as T from 'three'
import type { Pose, Rect, World } from '../types/protocol'

type Ink = CanvasRenderingContext2D
const roof = 5.6,
  eye = 0.78,
  rad = Math.PI / 180
const yellow = '#ffbd29'
function sheet(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas.getContext('2d', { willReadFrequently: true })!
}
function paint(c: Ink, color: string | CanvasGradient, x: number, y: number, w: number, h: number) {
  c.fillStyle = color
  c.fillRect(x, y, w, h)
}
function fade(c: Ink, height: number, ...colors: string[]) {
  const g = c.createLinearGradient(0, 0, 0, height)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  return g
}
function hazard(c: Ink, x: number, y: number, w: number, h: number) {
  c.save()
  c.beginPath()
  c.rect(x, y, w, h)
  c.clip()
  paint(c, '#171b20', x, y, w, h)
  c.translate(x, y)
  c.transform(1, 0, -0.72, 1, 0, 0)
  const step = Math.min(52, h * 1.5)
  for (let i = 0; i < w + h; i += step) paint(c, yellow, i, 0, step * 0.5, h)
  c.restore()
}
function grain(c: Ink, strength: number) {
  const image = c.getImageData(0, 0, c.canvas.width, c.canvas.height)
  const data = image.data
  for (let i = 0; i < data.length; i += 4) {
    const n = (Math.random() - 0.5) * strength
    for (let j = 0; j < 3; j++) data[i + j] = data[i + j]! + n
  }
  c.putImageData(image, 0, 0)
  return c.canvas
}
function lamp(c: Ink, x: number, y: number, w: number, h: number) {
  c.save()
  c.shadowBlur = 35
  c.shadowColor = '#abdeff'
  paint(c, '#d5f2ff', x, y, w, h)
  c.shadowBlur = 10
  paint(c, 'white', x, y, w, h)
  c.restore()
}

// Bake light pools, slab joints, aggregate, lane paint and contact shadows once per map.
function concrete(world: World, bays: number) {
  const n = 2048,
    u = n / world.size,
    span = n / bays
  const c = sheet(n, n)
  paint(c, '#505963', 0, 0, n, n)
  for (let x = span / 2; x < n; x += span)
    for (let y = span / 2; y < n; y += span) {
      const glow = c.createRadialGradient(x, y, 0, x, y, span * 0.77)
      glow.addColorStop(0, '#daeaf5b0')
      glow.addColorStop(0.44, '#b3c6d966')
      glow.addColorStop(1, '#adcad900')
      paint(c, glow, x - span, y - span, 2 * span, 2 * span)
    }
  for (const res of [32, 128, 512]) {
    const layer = sheet(res, res)
    paint(layer, '#888', 0, 0, res, res)
    c.globalAlpha = 0.18
    c.drawImage(grain(layer, 200), 0, 0, n, n)
    c.globalAlpha = 1
  }
  for (let i = 0; i < n; i += span / 2) {
    for (const [d, color] of [
      [0, '#22283199'],
      [2, '#ecfaff55'],
    ] as const) {
      paint(c, color, i + d, 0, 2, n)
      paint(c, color, 0, i + d, n, 2)
    }
  }
  for (let i = 0; i < 4; i++) {
    paint(c, fade(c, u, '#07111bee', '#07111b00'), 0, 0, n, u)
    paint(c, yellow, 0, u * 0.5, n, 8)
    for (let j = 0; j < bays; j++) hazard(c, j * span + span * 0.25, u * 0.2, span * 0.5, 21)
    c.translate(n, 0)
    c.rotate(Math.PI / 2)
  }
  for (let i = 0; i < n; i += u * 1.2) paint(c, '#ffdb73dd', i, n / 2 - 4, u * 0.53, 8)
  // Broken approach markings in the central aisle.
  c.save()
  c.translate(n / 2, n)
  for (let y = u; y < n; y += u * 2) {
    for (const side of [-1, 1]) paint(c, '#f5c347cc', side * u * 1.56 - 4, -y, 8, u * 1.55)
    if (y > n / 2) continue
    c.beginPath()
    c.moveTo(-u * 0.36, -y)
    c.lineTo(0, -y - u * 0.24)
    c.lineTo(u * 0.36, -y)
    c.strokeStyle = '#f9eac0aa'
    c.lineWidth = 10
    c.stroke()
  }
  c.restore()
  for (const { x, y, w, h } of world.obstacles) {
    c.save()
    c.translate(x * u, (world.size - y - h) * u)
    c.strokeStyle = yellow
    c.lineWidth = 8
    c.strokeRect(-24, -24, w * u + 48, h * u + 48)
    for (const offset of [-25, h * u + 8]) hazard(c, w * u * 0.18, offset, w * u * 0.64, 17)
    c.shadowColor = '#060d18'
    c.shadowBlur = 72
    c.shadowOffsetX = 26
    c.shadowOffsetY = 18
    paint(c, '#121a22', 0, 0, w * u, h * u)
    c.shadowBlur = 22
    c.shadowOffsetX = c.shadowOffsetY = 0
    paint(c, '#0b1118', -3, -3, w * u + 6, h * u + 6)
    c.restore()
  }
  for (let i = 0; i < 50000; i++)
    paint(
      c,
      '#181a2033',
      Math.random() * n,
      Math.random() * n,
      1 + Math.random() * 5,
      1 + Math.random() * 2,
    )
  return grain(c, 40)
}
function wall(index: number) {
  const c = sheet(512, 704)
  paint(c, fade(c, 704, '#101824', '#677789', '#a2aeb5', '#687681', '#263240'), 0, 0, 512, 704)
  for (let i = 0; i < 512; i += 24) {
    paint(c, '#101a2855', i, 0, 5, 704)
    paint(c, '#ffffff40', i + 5, 0, 2, 704)
  }
  paint(c, '#243646', 0, 502, 512, 202)
  paint(c, yellow, 0, 502, 512, 7)
  paint(c, '#131b23', 0, 668, 512, 36)
  if (index % 2 === 0) {
    paint(c, '#161f28', 48, 269, 416, 435)
    for (let y = 283; y < 702; y += 15) paint(c, '#697a86', 65, y, 382, 13)
    hazard(c, 65, 665, 382, 26)
    lamp(c, 179, 249, 154, 7)
    paint(c, '#172535', 176, 318, 160, 98)
    c.fillStyle = '#edf4f5'
    c.font = 'bold 74px monospace'
    c.fillText(`0${index + 1}`, 210, 393)
  } else {
    paint(c, '#18232c', 183, 431, 146, 273)
    paint(c, '#596d76', 192, 438, 128, 266)
    paint(c, '#293947', 211, 467, 90, 64)
    lamp(c, 230, 407, 52, 10)
  }
  paint(c, '#15212f', 0, 82, 512, 125)
  for (let i = 0; i < 8; i++) lamp(c, 4 + i * 64, 94, 57, 95)
  for (const x of [0, 489]) {
    paint(c, '#17242f', x, 0, 23, 704)
    paint(c, '#536578', x + 4, 0, 15, 704)
    hazard(c, x, 536, 23, 158)
  }
  return grain(c, 17)
}
function ceiling() {
  const c = sheet(512, 512)
  paint(c, fade(c, 512, '#111924', '#485866', '#121a25'), 0, 0, 512, 512)
  for (let i = 0; i < 512; i += 20) paint(c, '#080e1866', 0, i, 512, 6)
  for (const x of [0, 135, 369, 502]) {
    paint(c, '#101820', x, 0, 10, 512)
    paint(c, '#8598a6', x, 0, 2, 512)
  }
  paint(c, '#14202a', 207, 122, 98, 268)
  for (const x of [218, 257]) lamp(c, x, 131, 36, 250)
  return c.canvas
}
function container(index: number, doors: boolean) {
  const c = sheet(640, 512)
  const colors = ['#bd4d28', '#2c647f', '#537673', '#ca7026', '#34557a']
  const base = index < 0 ? '#e09a22' : colors[index % colors.length]!
  paint(c, base, 0, 0, 640, 512)
  for (let x = 18; x < 610; x += 40) {
    paint(c, '#0c111939', x, 18, 23, 474)
    paint(c, '#090d1866', x, 18, 6, 474)
    paint(c, '#ffe8cf44', x + 23, 18, 5, 474)
  }
  paint(c, fade(c, 512, '#111e30ab', '#d2e8ff20', '#26170c16', '#060f22b8'), 0, 0, 640, 512)
  for (const y of [0, 488]) {
    paint(c, '#121d29', 0, y, 640, 24)
    paint(c, base, 0, y + 4, 640, 15)
    paint(c, '#ffffff55', 0, y + 4, 640, 2)
  }
  for (const x of doors ? [0, 310, 618] : [0, 618]) {
    paint(c, '#131a23', x, 0, 22, 512)
    paint(c, base, x + 3, 0, 16, 512)
    for (let y = 12; y < 512; y += 60) paint(c, '#c1bcb3', x + 6, y, 6, 6)
  }
  if (doors)
    for (const x of [50, 268, 364, 578]) {
      paint(c, '#15191f99', x - 5, 20, 22, 470)
      paint(c, '#868e92', x, 20, 11, 470)
      paint(c, '#e2ded7', x + 2, 20, 3, 470)
      for (const y of [46, 226, 402, 450]) paint(c, '#454953', x - 7, y, 25, 13)
      paint(c, '#c6c1b5', x - 15, 380, 48, 9)
    }
  const id = index < 0 ? 'AGV' : `C-${String(index + 1).padStart(2, '0')}`
  c.fillStyle = '#f7f5e7'
  c.font = '900 78px Arial'
  c.fillText(id, 78, 157)
  c.font = 'bold 16px monospace'
  c.fillText('LOGISTICS  /  ' + id, 82, 188)
  paint(c, '#e9e6d7', 423, 94, 104, 68)
  for (let i = 430; i < 517; i += 5) paint(c, '#192329', i, 102, 1 + Math.random() * 3, 39)
  hazard(c, 395, 328, 150, 31)
  hazard(c, 88, 416, 144, 31)
  return grain(c, 22)
}

type Cargo = { rect: Rect; height: number; front: HTMLCanvasElement; side: HTMLCanvasElement }
function cargo(rect: Rect, i: number): Cargo {
  return { rect, height: i < 0 ? 1.12 : 2.45, front: container(i, true), side: container(i, false) }
}
function assets(world: World) {
  const bays = Math.max(1, Math.round(world.size / 4))
  return {
    size: world.size,
    bays,
    floor: concrete(world, bays),
    top: ceiling(),
    walls: Array.from({ length: bays }, (_, i) => wall(i)),
    boxes: world.obstacles.map(cargo),
    moving: cargo(world.dynamic, -1),
  }
}
type Warehouse = ReturnType<typeof assets>

// Map XY -> Three X,-Z. A zero yaw looks east; positive yaw turns left.
function sceneFor(a: Warehouse) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(60, 1, 0.025, 100)
  const { size, bays } = a,
    span = size / bays
  scene.fog = new T.FogExp2(0x99b2c3, 0.022)
  const materials = new Map<HTMLCanvasElement, T.MeshBasicMaterial>()
  function material(image: HTMLCanvasElement) {
    let m = materials.get(image)
    if (!m) {
      const map = new T.CanvasTexture(image)
      map.colorSpace = T.SRGBColorSpace
      map.anisotropy = 8
      m = new T.MeshBasicMaterial({ map })
      materials.set(image, m)
    }
    return m
  }
  const plane = new T.PlaneGeometry(),
    cube = new T.BoxGeometry()
  function panel(image: HTMLCanvasElement, w: number, h: number, x: number, y: number, z: number) {
    const mesh = new T.Mesh(plane, material(image))
    mesh.scale.set(w, h, 1)
    mesh.position.set(x, y, z)
    scene.add(mesh)
    return mesh
  }
  panel(a.floor, size, size, size / 2, 0, -size / 2).rotation.x = -Math.PI / 2
  const top = panel(a.top, size, size, size / 2, roof, -size / 2)
  top.rotation.x = Math.PI / 2
  const tile = top.material.map!
  tile.wrapS = tile.wrapT = T.RepeatWrapping
  tile.repeat.set(bays, bays)
  const steel = new T.MeshBasicMaterial({ color: 0x18212a }),
    rim = new T.MeshBasicMaterial({ color: 0x53616e })
  function beam(x: number, z: number, w: number, d: number) {
    const mesh = new T.Mesh(cube, [steel, steel, steel, rim, steel, steel])
    mesh.scale.set(w, 0.29, d)
    mesh.position.set(x, roof - 0.15, z)
    scene.add(mesh)
  }
  a.walls.forEach((image, i) => {
    const mid = span * (i + 0.5)
    panel(image, span, roof, mid, roof / 2, -size)
    panel(image, span, roof, mid, roof / 2, 0).rotation.y = Math.PI
    panel(image, span, roof, 0, roof / 2, -mid).rotation.y = Math.PI / 2
    panel(image, span, roof, size, roof / 2, -mid).rotation.y = -Math.PI / 2
    beam(span * i, -size / 2, 0.16, size)
    beam(size / 2, -span * i, size, 0.16)
  })
  const strip = new T.MeshBasicMaterial({ color: 0xf3fcff, fog: false })
  const lightTexture = sheet(256, 128)
  const halo = lightTexture.createRadialGradient(128, 64, 0, 128, 64, 64)
  halo.addColorStop(0, '#bef2ffd9')
  halo.addColorStop(0.36, '#92d4ff56')
  halo.addColorStop(1, '#83cfff00')
  paint(lightTexture, halo, 0, 0, 256, 128)
  const bloom = new T.SpriteMaterial({
    map: new T.CanvasTexture(lightTexture.canvas),
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  for (let i = 0; i < bays; i++)
    for (let j = 0; j < bays; j++) {
      const x = span * (i + 0.5),
        z = -span * (j + 0.5)
      const unit = new T.Mesh(cube, [steel, steel, steel, strip, strip, strip])
      unit.position.set(x, roof - 1, z)
      unit.scale.set(1.65, 0.095, 0.34)
      scene.add(unit)
      const glow = new T.Sprite(bloom)
      glow.position.set(x, roof - 1.08, z)
      glow.scale.set(6, 1.45, 1)
      scene.add(glow)
      for (const side of [-1, 1]) {
        const wire = new T.Mesh(cube, steel)
        wire.position.set(x + side * 0.62, roof - 0.5, z)
        wire.scale.set(0.018, 1, 0.018)
        scene.add(wire)
      }
    }
  function crate(b: Cargo) {
    const f = material(b.front),
      s = material(b.side)
    const mesh = new T.Mesh(
      cube,
      b.rect.w > b.rect.h ? [f, f, steel, steel, s, s] : [s, s, steel, steel, f, f],
    )
    scene.add(mesh)
    return mesh
  }
  function place(mesh: T.Mesh, r: Rect, h: number) {
    mesh.scale.set(r.w, h, r.h)
    mesh.position.set(r.x + r.w / 2, h / 2, -r.y - r.h / 2)
  }
  for (const b of a.boxes) place(crate(b), b.rect, b.height)
  const moving = crate(a.moving)
  const shadow = new T.MeshBasicMaterial({ color: 0x070f19, transparent: true, opacity: 0.54 })
  const foot = new T.Mesh(plane, shadow)
  foot.rotation.x = -Math.PI / 2
  scene.add(foot)
  return {
    draw(renderer: T.WebGLRenderer, p: Pose, fov: number) {
      const r = p.dynamic
      place(moving, r, a.moving.height)
      foot.scale.set(r.w + 0.16, r.h + 0.16, 1)
      foot.position.set(moving.position.x, 0.003, moving.position.z)
      camera.aspect = renderer.domElement.width / renderer.domElement.height
      camera.fov = fov
      camera.updateProjectionMatrix()
      camera.position.set(p.x, eye, -p.y)
      camera.rotation.set(p.pitch * rad, (p.yaw - 90) * rad, -p.roll * rad, 'YXZ')
      renderer.render(scene, camera)
    },
    dispose() {
      plane.dispose()
      cube.dispose()
      steel.dispose()
      rim.dispose()
      shadow.dispose()
      strip.dispose()
      bloom.map?.dispose()
      bloom.dispose()
      materials.forEach((m) => {
        m.map?.dispose()
        m.dispose()
      })
    },
  }
}

// CPU fallback: inverse-project floor/roof pixels and intersect vertical faces per column.
function software(a: Warehouse, c: Ink) {
  function pixels(image: HTMLCanvasElement) {
    return new Uint32Array(
      image.getContext('2d')!.getImageData(0, 0, image.width, image.height).data.buffer,
    )
  }
  const floor = pixels(a.floor),
    top = pixels(a.top),
    span = a.size / a.bays
  const boxes = [...a.boxes, a.moving]
  return (p: Pose, fov: number) => {
    const { width: w, height: h } = c.canvas
    const f = h / 2 / Math.tan((fov * rad) / 2),
      horizon = h / 2 + f * Math.tan(p.pitch * rad)
    const cos = Math.cos(p.yaw * rad),
      sin = Math.sin(p.yaw * rad)
    const frame = c.createImageData(w, h),
      out = new Uint32Array(frame.data.buffer)
    a.moving.rect = p.dynamic
    for (let col = 0; col < w; col++) {
      const k = (col - w / 2) / f,
        dx = cos + k * sin || 1e-8,
        dy = sin - k * cos || 1e-8
      const center = horizon + (col - w / 2) * Math.tan(p.roll * rad)
      const tx = ((dx > 0 ? a.size : 0) - p.x) / dx,
        ty = ((dy > 0 ? a.size : 0) - p.y) / dy
      const depth = Math.min(tx, ty)
      for (let row = 0; row < h; row++) {
        const below = row > center,
          d = ((below ? eye : eye - roof) * f) / (row - center)
        if (d > depth || d < 0) continue
        const x = p.x + d * dx,
          y = p.y + d * dy
        out[row * w + col] = below
          ? floor[Math.floor((1 - y / a.size) * 2048) * 2048 + Math.floor((x / a.size) * 2048)]
          : top[Math.floor(((y % span) / span) * 512) * 512 + Math.floor(((x % span) / span) * 512)]
      }
    }
    c.putImageData(frame, 0, 0)
    for (let col = 0; col < w; col++) {
      const k = (col - w / 2) / f,
        dx = cos + k * sin || 1e-8,
        dy = sin - k * cos || 1e-8
      const center = horizon + (col - w / 2) * Math.tan(p.roll * rad)
      const tx = ((dx > 0 ? a.size : 0) - p.x) / dx,
        ty = ((dy > 0 ? a.size : 0) - p.y) / dy
      const depth = Math.min(tx, ty),
        u = (tx < ty ? p.y + depth * dy : p.x + depth * dx) / span
      const hits = [
        {
          depth,
          image: a.walls[Math.min(a.bays - 1, Math.max(0, Math.floor(u)))],
          u: u % 1,
          height: roof,
        },
      ]
      for (const box of boxes) {
        const { x, y, w: bw, h: bh } = box.rect
        const x1 = (x - p.x) / dx,
          x2 = (x + bw - p.x) / dx,
          y1 = (y - p.y) / dy,
          y2 = (y + bh - p.y) / dy
        const nearX = Math.min(x1, x2),
          nearY = Math.min(y1, y2),
          d = Math.max(nearX, nearY)
        if (d <= 0 || d > Math.min(Math.max(x1, x2), Math.max(y1, y2))) continue
        const side = nearX > nearY
        let t = side ? (p.y + dy * d - y) / bh : (p.x + dx * d - x) / bw
        if (side ? dx > 0 : dy < 0) t = 1 - t
        hits.push({
          depth: d,
          image: side === bw > bh ? box.front : box.side,
          u: t,
          height: box.height,
        })
      }
      for (const hit of hits.sort((l, r) => r.depth - l.depth)) {
        const { image, height } = hit,
          scale = f / hit.depth
        c.drawImage(
          image,
          Math.min(image.width - 1, Math.max(0, hit.u * image.width)),
          0,
          1,
          image.height,
          col,
          center + (eye - height) * scale,
          1,
          height * scale,
        )
      }
    }
  }
}

export function createCamera(canvas: HTMLCanvasElement, world: World) {
  const a = assets(world)
  const context = canvas.getContext('webgl2', { antialias: true, alpha: false })
  const renderer = context ? new T.WebGLRenderer({ canvas, context, antialias: true }) : null
  const scene = renderer ? sceneFor(a) : null
  const cpu = renderer ? null : software(a, canvas.getContext('2d')!)
  let current: Pose | undefined
  return {
    draw(target: Pose, dt: number, width: number, height: number) {
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        (renderer ? 1920 : 800) / width,
        (renderer ? 1080 : 540) / height,
      )
      const w = Math.max(1, Math.round(width * ratio)),
        h = Math.max(1, Math.round(height * ratio))
      if (canvas.width !== w || canvas.height !== h) {
        if (renderer) renderer.setSize(w, h, false)
        else {
          canvas.width = w
          canvas.height = h
        }
      }
      const dynamic = target.dynamic ?? world.dynamic
      if (!current || dt > 500) current = { ...target, dynamic: { ...dynamic } }
      const p = current,
        alpha = 1 - Math.exp(-dt / 65)
      for (const key of ['x', 'y', 'pitch', 'roll'] as const)
        p[key] += (target[key] - p[key]) * alpha
      const diff = (target.yaw - p.yaw) * rad
      p.yaw += (Math.atan2(Math.sin(diff), Math.cos(diff)) / rad) * alpha
      for (const key of ['x', 'y', 'w', 'h'] as const)
        p.dynamic[key] += (dynamic[key] - p.dynamic[key]) * alpha
      const fov = Math.max(50, Math.min(78, (2 * Math.atan((1.16 * h) / w)) / rad))
      if (renderer && scene) scene.draw(renderer, p, fov)
      else cpu?.(p, fov)
    },
    dispose() {
      scene?.dispose()
      renderer?.dispose()
    },
  }
}

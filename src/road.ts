import type { Sim, Car } from './engine.ts'
import { CHANGE_TIME, DT, LANE_WIDTH } from './engine.ts'

// Positions are in metres. A single projection is shared by the highway,
// vehicle models and the intent overlay. Drawing never advances the model.
type RoadCtx = CanvasRenderingContext2D
type RoadPoint = [number, number]
type RoadFill = string | CanvasGradient
type RoadProject = (lateral: number, distance: number, elevation?: number) => RoadPoint

const roadBackdrop = new WeakMap<HTMLCanvasElement, { sky: HTMLCanvasElement; water: HTMLCanvasElement }>()

function roadGradient(c: RoadCtx, y: number, end: number, ...stops: [number, string][]) {
  const grad = c.createLinearGradient(0, y, 0, end)
  for (const [t, color] of stops) grad.addColorStop(t, color)
  return grad
}

function roadPath(c: RoadCtx, points: RoadPoint[], paint: RoadFill, width = 0) {
  c.beginPath()
  c.moveTo(...points[0])
  for (let i = 1; i < points.length; i++) c.lineTo(...points[i])
  if (width) {
    c.strokeStyle = paint
    c.lineWidth = width
    c.stroke()
  } else {
    c.closePath()
    c.fillStyle = paint
    c.fill()
  }
}

function roadGlow(c: RoadCtx, x: number, y: number, size: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, size)
  g.addColorStop(0, color)
  g.addColorStop(1, 'transparent')
  c.fillStyle = g
  c.fillRect(x - size, y - size, size * 2, size * 2)
}

// Painted once per canvas size. A private PRNG keeps window lights, mountain
// silhouettes and surface grain independent of the traffic generator.
function paintSky(c: RoadCtx, w: number, h: number, horizon: number) {
  let state = 1214
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  c.fillStyle = roadGradient(
    c,
    0,
    horizon,
    [0, '#07162f'],
    [0.34, '#153b6a'],
    [0.67, '#387ab0'],
    [0.91, '#78b7d4'],
    [1, '#f2c8a9'],
  )
  c.fillRect(0, 0, w, horizon + 1)
  roadGlow(c, w * 0.38, horizon * 0.94, horizon * 1.9, '#73c6ff55')
  for (let i = 0; i < 90; i++) {
    c.fillStyle = 'rgba(192,231,255,' + random() * 0.55 + ')'
    c.fillRect(random() * w, random() * horizon * 0.56, 0.9, 0.9)
  }
  for (let i = 0; i < 85; i++) {
    const x = random() * w,
      y = (0.24 + random() * 0.6) * horizon
    c.fillStyle = random() > 0.5 ? '#fcddce14' : '#19457e2e'
    c.beginPath()
    c.ellipse(x, y, random() * w * 0.14, random() * h * 0.004, -0.035, 0, Math.PI * 2)
    c.fill()
  }
  for (let layer = 0; layer < 3; layer++) {
    const pts: RoadPoint[] = [[0, horizon]]
    let jitter = 0
    for (let x = 0; x <= w + 4; x += 3) {
      const f = x / w,
        r = layer * 1.26
      jitter = jitter * 0.85 + (random() - 0.5) * h * 0.006
      const peak =
        Math.abs(f - 0.5) * 0.75 +
        0.12 * Math.sin(f * 13 + r) +
        0.05 * Math.cos(f * 39 + r) +
        0.05 * Math.sin(f * 79 + r)
      pts.push([x, horizon * (0.81 + layer * 0.088 - peak * 0.65) + jitter])
    }
    pts.push([w, horizon])
    roadPath(c, pts, ['#356596', '#264e77', '#1b3c60'][layer])
  }
  // Staggered skyline. Angled shoulders and lit crowns break the roofline.
  const tower = (x: number, bottom: number, bw: number, bh: number, near: boolean, crown = false) => {
    const y = bottom - bh
    const side = bw * 0.27
    c.fillStyle = near ? '#0c233f' : '#254972'
    c.fillRect(x, y, bw, bh)
    c.fillStyle = near ? '#183858' : '#376089'
    c.fillRect(x + bw - side, y, side, bh)
    c.fillStyle = '#78c5e577'
    c.fillRect(x, y, bw, 1)
    if (bh > horizon * 0.24) {
      c.fillStyle = near ? '#132f4a' : '#305881'
      c.fillRect(x + bw * 0.13, y - bw * 0.25, bw * 0.63, bw * 0.25)
      if (crown || random() > 0.65) {
        c.fillRect(x + bw * 0.42, y - bh * 0.19, 1, bh * 0.2)
        c.fillStyle = '#ff9a99'
        c.fillRect(x + bw * 0.42, y - bh * 0.19, 1.3, 1.3)
      }
    }
    if (crown) {
      c.fillStyle = '#8adffa'
      c.fillRect(x + bw - side, y, 1, bh * 0.83)
      c.fillRect(x + 1, y, 1, bh * 0.83)
      c.fillRect(x + bw * 0.13, y - bw * 0.25, bw * 0.63, 1)
    }
    const dx = near ? 3 : 2.25,
      dy = near ? 3.1 : 2.4
    for (let row = y + 2; row < bottom - 1; row += dy) {
      for (let col = x + 1; col < x + bw - 1; col += dx) {
        const k = random()
        if (k > 0.61) continue
        c.fillStyle = k < 0.08 ? '#ffcf91bf' : k < 0.18 ? '#70d6ffb0' : '#8dcdf451'
        c.fillRect(col, row, dx * 0.48, near ? 1.15 : 0.9)
      }
    }
  }
  for (let x = 0; x < w; ) {
    const bw = 3 + random() * h * 0.021
    tower(x, horizon + 1, bw, (0.045 + random() * 0.24) * horizon, false)
    x += bw + random() * 3
  }
  for (const [f, height, width] of [
    [0.225, 0.34, 0.028],
    [0.276, 0.48, 0.032],
    [0.304, 0.38, 0.023],
    [0.613, 0.31, 0.022],
    [0.648, 0.57, 0.032],
    [0.665, 0.43, 0.021],
    [0.728, 0.38, 0.028],
  ]) {
    tower(f * w, horizon + 1, width * h, height * horizon, true, height > 0.46)
  }
  for (let x = 0; x < w; ) {
    const bw = 4 + random() * h * 0.035
    tower(x, horizon + 1, bw, (0.02 + random() * 0.15 + Math.abs(x / w - 0.5) * 0.25) * horizon, true)
    x += bw + random() * 3
  }
  c.fillStyle = roadGradient(
    c,
    horizon * 0.55,
    horizon,
    [0, '#8cdbff00'],
    [0.85, '#5aaafe25'],
    [1, '#7dc9ef5a'],
  )
  c.fillRect(0, horizon * 0.55, w, horizon * 0.46)
  c.fillStyle = roadGradient(
    c,
    horizon,
    h,
    [0, '#445e77'],
    [0.055, '#263e54'],
    [0.23, '#18283b'],
    [0.6, '#111d2e'],
    [1, '#081322'],
  )
  c.fillRect(0, horizon, w, h - horizon)
  for (let i = 0; i < w * h * 0.085; i++) {
    const x = random() * w,
      y = horizon + random() * (h - horizon)
    c.fillStyle = random() > 0.45 ? '#baddfc0b' : '#060c1824'
    c.fillRect(x, y, random() * 1.6 + 0.5, 0.8)
  }
  const v = c.createLinearGradient(0, 0, w, 0)
  v.addColorStop(0, '#010c22aa')
  v.addColorStop(0.35, '#0e203300')
  v.addColorStop(0.65, '#0e203300')
  v.addColorStop(1, '#010c22aa')
  c.fillStyle = v
  c.fillRect(0, 0, w, h)
}

// Rippled city lights in the water below the bridge.
function paintWater(c: RoadCtx, sky: HTMLCanvasElement, w: number, h: number, horizon: number) {
  let seed = 567
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const sy = sky.height / h
  c.fillStyle = roadGradient(
    c,
    horizon,
    h,
    [0, '#16314c'],
    [0.16, '#10253f'],
    [0.48, '#091833'],
    [1, '#060f23'],
  )
  c.fillRect(0, horizon, w, h - horizon)
  for (let i = 0; i < horizon * 0.85; i++) {
    const t = i / horizon
    c.globalAlpha = (1 - t) * 0.48
    c.drawImage(
      sky,
      0,
      Math.floor((horizon - i - 1) * sy),
      sky.width,
      1,
      (rand() - 0.5) * (3 + 28 * t),
      horizon + i,
      w,
      1.2,
    )
  }
  c.globalAlpha = 1
  for (let i = 0; i < w * 0.16; i++) {
    const x = rand() * w
    const warm = rand() < 0.29
    const height = (0.09 + 0.78 * rand()) * horizon
    const y = horizon + rand() * 2
    c.fillStyle = warm ? '#f8bd76' : '#75cbfc'
    c.fillRect(x, y, rand() * 1.7 + 0.6, 1.12)
    if (i % 3 === 0) roadGlow(c, x, y, 5, warm ? '#ffa251ad' : '#00abffa6')
    c.fillStyle = warm ? '#f8b97f' : '#85ceff'
    for (let j = 2; j < height; j += 1.21 + rand() * 2.6) {
      const t = j / height
      const r = (1.5 + rand() * 4) * (0.6 + 2 * t)
      c.globalAlpha = (1 - t) * (0.13 + rand() * 0.53)
      c.fillRect(x - r / 2 + (rand() - 0.5) * (2 + 9 * t), y + j, r, 0.83)
    }
    c.globalAlpha = 1
  }
  for (let i = 0; i < w * 6; i++) {
    const y = rand() * 0.62
    c.fillStyle = rand() < 0.5 ? '#010b2166' : '#8faee417'
    c.fillRect(rand() * w, horizon + y * h, rand() * (5 + y * 22), 0.66)
  }
}

function roadSurface(
  c: RoadCtx,
  p: RoadProject,
  w: number,
  h: number,
  horizon: number,
  pos: number,
  near: number,
  scale: (z: number) => number,
) {
  const line = (points: RoadPoint[], fill: RoadFill, width = 0) => roadPath(c, points, fill, width)
  const band = (x: number, width: number, start: number, end: number, paint: RoadFill, y = 0) =>
    line(
      [
        p(x - width / 2, start, y),
        p(x + width / 2, start, y),
        p(x + width / 2, end, y),
        p(x - width / 2, end, y),
      ],
      paint,
    )
  const far = 520
  for (let k = -1; k <= 1; k++) {
    for (const offset of [-0.82, 0.82]) band(k * 3.6 + offset, 0.65, near, far, '#030a171e')
  }
  // Thin reflective dashes on a 12 m pitch.
  for (const dir of [-1, 1]) {
    band(dir * 5.4, 0.13, near, far, dir < 0 ? '#ffce80' : '#cde6f8')
    band(dir * 5.64, 0.045, near, far, '#7496af')
    band(dir * 6.14, 0.91, near, far, '#192b3e')
    for (let z = near - 12 - ((((pos + near) % 12) + 12) % 12); z < far; z += 12) {
      if (z + 4 > near) {
        band(dir * 1.8, 0.16, Math.max(z, near), z + 4, '#daecff')
        band(dir * 1.8, 0.25, Math.max(z, near), z + 4, '#d4f5ff1c')
      }
      if (z > near) band(dir * 5.75, 0.067, z, z + 0.18, '#c3e7ff')
    }
    // Continuous elevated median walls, sweeping rails and reflective studs.
    const railNear = near - 4.2
    const wall = (x: number, low: number, high: number, color: RoadFill) =>
      line(
        [p(dir * x, railNear, low), p(dir * x, far, low), p(dir * x, far, high), p(dir * x, railNear, high)],
        color,
      )
    wall(7.1, 0, 1.18, '#0a1829')
    wall(6.62, 0, 0.36, '#1a3046')
    wall(6.62, 0.32, 0.38, '#486078')
    wall(6.62, 0.19, 0.23, '#0e1f30')
    for (let z = railNear + 3 - ((((pos + railNear) % 3) + 3) % 3); z < far; z += 3) {
      const width = scale(z)
      line([p(dir * 6.74, z, 0.27), p(dir * 6.74, z, 1.06)], '#2a455e', Math.max(0.25, width * 0.12))
      line([p(dir * 6.78, z, 0.27), p(dir * 6.78, z, 1.06)], '#738ba7', Math.max(0.15, width * 0.046))
    }
    for (const height of [0.54, 0.97]) {
      wall(6.6, height - 0.08, height + 0.088, '#3b526d')
      wall(6.6, height - 0.03, height + 0.03, '#1d324a')
      wall(6.6, height + 0.05, height + 0.085, '#8aa9c4')
    }
    for (let z = railNear + 9 - ((((pos + railNear) % 9) + 9) % 9); z < far; z += 9) {
      const [x, y] = p(dir * 6.57, z, 0.97)
      const r = Math.max(0.55, 0.07 * scale(z))
      roadGlow(c, x, y, r * 4, '#ffb665c4')
      c.fillStyle = '#ffdb9b'
      c.fillRect(x - r * 0.5, y - r * 0.56, r, r * 1.12)
    }
    // Lamps at the road edges, modelled at human scale.
    const period = 33
    for (let z = period * 9 + period - ((pos + period - 15) % period); z > railNear; z -= period) {
      const s = scale(z),
        x = 7.5 * dir
      const [lx, ly] = p(dir * 5.36, z, 6.68)
      line(
        [
          p(x, z, 0),
          p(x, z, 5.94),
          p(x - dir * 0.55, z, 6.4),
          p(x - dir * 1.68, z, 6.74),
          p(dir * 5.36, z, 6.74),
        ],
        '#142a41',
        Math.max(1, 0.095 * s),
      )
      line([p(x - dir * 0.045, z, 0.15), p(x - dir * 0.045, z, 5.92)], '#4b6e8b', Math.max(0.35, 0.026 * s))
      line([p(x - dir * 1.72, z, 6.68), p(dir * 5.36, z, 6.68)], '#defaff', Math.max(1, 0.075 * s))
      roadGlow(c, lx + dir * 0.1 * s, ly, s * 1.3, '#65cfff96')
      roadGlow(c, lx + dir * 0.1 * s, ly, s * 0.45, '#cafbffbd')
      const [bx, by] = p(dir * 5.36, z, 0)
      c.save()
      c.translate(bx, by)
      c.scale(1.7, 0.4)
      roadGlow(c, 0, 0, s * 2, '#9cd5ff16')
      c.restore()
    }
  }
  c.fillStyle = roadGradient(
    c,
    horizon,
    horizon + h * 0.235,
    [0, '#80bce6a0'],
    [0.26, '#65b0ee3a'],
    [1, '#30699400'],
  )
  c.fillRect(0, horizon, w, h * 0.235)
}

// A smooth visual cue for a target lane, not a second control policy.
function roadIntent(c: RoadCtx, p: RoadProject, sim: Sim) {
  const start = (sim.ego.lane - 1) * LANE_WIDTH
  const elapsed = (sim.ticks - sim.shiftStart) * DT
  const speed = Math.max(1, sim.ego.v)
  let length = Math.min(56, Math.max(12, speed * 2.15))
  for (const car of sim.traffic) {
    if (car.lane === sim.targetLane && car.x > sim.ego.x) {
      length = Math.min(length, car.x - sim.ego.x - 2.6)
    }
  }
  const x = (d: number) => {
    const t = Math.min(1, (elapsed + d / speed) / CHANGE_TIME)
    const lane = sim.originLane + (sim.targetLane - sim.originLane) * t * t * (3 - 2 * t)
    return (lane - 1) * LANE_WIDTH
  }
  const edge = (dx: number) =>
    Array.from({ length: 41 }, (_, i) => {
      const d = (length * i) / 40
      return p(x(d) + dx, d)
    })
  const paint = roadGradient(
    c,
    p(0, 0)[1],
    p(0, length)[1],
    [0, '#11f3dc96'],
    [0.57, '#0ae7e686'],
    [0.9, '#12cef15c'],
    [1, '#15e9fd11'],
  )
  const outline = roadGradient(
    c,
    p(0, 0)[1],
    p(0, length)[1],
    [0, '#4dfffa'],
    [0.75, '#50fff5df'],
    [1, '#14bfe740'],
  )
  roadPath(c, [...edge(-1.12), ...edge(1.12).reverse()], paint)
  for (const side of [-1, 1]) {
    roadPath(c, edge(side * 1.12), '#0afff53d', 5)
    roadPath(c, edge(side * 1.12), outline, 1.6)
  }
  const n = length < 7 ? 0 : Math.min(5, Math.ceil(length / 8))
  const motion = (sim.ego.x * 0.018) % 1
  for (let j = 0; j < n; j++) {
    const f = (j + motion) / n,
      d = length * f
    if (d < 1) continue
    const at = (dx: number, dt: number) => p(x(d + dt) + dx, d + dt)
    c.save()
    c.globalAlpha = f > 0.78 ? (1 - f) / 0.22 : 1
    roadPath(
      c,
      [at(-0.61, 0), at(0, 1.56), at(0.61, 0), at(0.61, -0.83), at(0, 0.7), at(-0.61, -0.83)],
      '#9dfffb',
    )
    c.restore()
  }
  // Range rings projected onto the road, clipped under the car.
  for (const radius of [2.56, 3.44, 4.48]) {
    c.save()
    c.setLineDash(radius > 4 ? [3, 6] : [])
    const ring = Array.from({ length: 97 }, (_, i): RoadPoint => {
      const t = (i * Math.PI) / 48
      return p(start + Math.sin(t) * radius * 0.81, Math.cos(t) * radius)
    })
    roadPath(c, ring, radius < 3 ? '#38eee96a' : '#38eee942', 1)
    c.restore()
  }
}

const roadPaint = [
  ['#b4fff9', '#4bf1e8', '#06c6cc', '#087185', '#073045'],
  ['#e4eef6', '#b9cfdd', '#93acc3', '#536e87', '#1e3145'],
  ['#e0f1ff', '#8bb0e3', '#4c7fbd', '#274575', '#0c1e35'],
  ['#fdffff', '#f2f9ff', '#d3ddeb', '#697c92', '#26384a'],
  ['#9ab7d0', '#647f9c', '#435970', '#27394d', '#101c32'],
]

// The same longitudinal profile is used at every distance; parallax and
// rotation follow the projected 3D vertices rather than a scaled bitmap.
function roadCar(c: RoadCtx, p: RoadProject, q: Car, ego: Car, k: number, target: number, braking: boolean) {
  const isEgo = q === ego,
    dx = (q.lane - 1) * LANE_WIDTH,
    dist = q.x - ego.x
  const lean = isEgo
    ? Math.sin((q.lane - Math.floor(q.lane)) * Math.PI) * Math.sign(target - q.lane) * 0.095
    : 0
  const cos = Math.cos(lean),
    sin = Math.sin(lean)
  const pt = (x: number, z: number, h: number): RoadPoint =>
    p(dx + cos * x + sin * z, dist + cos * z - sin * x, h)
  const line = (points: RoadPoint[], fill: RoadFill, width = 0) => roadPath(c, points, fill, width)
  const rect = (a: number, b: number, z: number, y: number, depth: number, color: RoadFill) =>
    line([pt(a, z, y), pt(b, z, y), pt(b, z, y + depth), pt(a, z, y + depth)], color)
  const [lit, hi, base, low, shade] = roadPaint[isEgo ? 0 : 1 + (Math.abs(q.id) % 4)]
  const [cx, cy] = pt(0, 0, 0)
  const top = pt(0, 1.05, 1.42)[1],
    bottom = pt(0, -2.28, 0.04)[1]
  if (bottom < 0 || top > c.canvas.height + 20) return
  const glow = (x: number, z: number, h: number, size: number, color: string) =>
    roadGlow(c, ...pt(x, z, h), k * size, color)

  c.save()
  if (dist > 70) c.globalAlpha = Math.max(0.09, 1 - (dist - 70) / 190)
  if (isEgo) {
    roadGlow(c, cx, cy, k * 2.2, '#00fbed52')
    roadGlow(c, cx, bottom, k * 1.65, '#07f5df3d')
  }
  for (let steps = 0; steps < 3; steps++) {
    const r = 1.18 - steps * 0.09
    line(
      [
        pt(-r, -2.19, 0),
        pt(-r, 1.99, 0),
        pt(0, 2.46, 0),
        pt(r, 1.99, 0),
        pt(r, -2.19, 0),
        pt(0.73, -2.53, 0),
        pt(-0.73, -2.53, 0),
      ],
      '#02061490',
    )
  }
  if (k < 6) {
    rect(-0.92, 0.92, -2.21, 0, 0.96, low)
    rect(-0.71, 0.71, -1.2, 0.95, 0.48, shade)
    line([pt(-0.65, 0.6, 1.4), pt(0.65, 0.6, 1.4)], hi, 0.85)
    rect(-0.86, -0.35, -2.24, 0.52, 0.21, '#ff675c')
    rect(0.35, 0.86, -2.24, 0.52, 0.21, '#ff675c')
    c.restore()
    return
  }

  for (const d of [-1, 1]) {
    // Tyres, metal sill, side glazing, mirror and shoulder edge.
    for (const z of [-1.54, 1.47]) {
      line(
        [
          pt(0.69 * d, z - 0.36, 0.04),
          pt(0.92 * d, z - 0.36, 0.04),
          pt(0.92 * d, z + 0.23, 0.04),
          pt(0.92 * d, z + 0.27, 0.46),
          pt(0.69 * d, z - 0.25, 0.46),
        ],
        '#060b14',
      )
    }
    line(
      [
        pt(0.89 * d, -2.13, 0.15),
        pt(0.92 * d, 1.97, 0.16),
        pt(0.86 * d, 2.14, 0.8),
        pt(0.75 * d, 1.25, 1.1),
        pt(0.69 * d, 0.64, 1.4),
        pt(0.67 * d, -0.65, 1.4),
        pt(0.83 * d, -1.65, 1.02),
        pt(0.91 * d, -2.05, 0.91),
      ],
      low,
    )
    line(
      [
        pt(0.89 * d, -2.15, 0.23),
        pt(0.93 * d, 1.8, 0.2),
        pt(0.91 * d, 2, 0.73),
        pt(0.87 * d, 1.72, 0.87),
        pt(0.86 * d, 0.75, 0.94),
        pt(0.76 * d, -1.64, 1),
        pt(0.91 * d, -2.11, 0.8),
      ],
      low,
    )
    if (k > 17 && !isEgo && d * (cx - c.canvas.clientWidth / 2) < 0) {
      line([pt(0.925 * d, -1.96, 0.26), pt(0.925 * d, 1.91, 0.26)], shade, 0.06 * k)
      line([pt(0.922 * d, 1.72, 0.72), pt(0.922 * d, -1.74, 0.72)], base, 0.04 * k)
      for (const z of [-1.5, 1.45]) {
        const wheel = (radius: number) =>
          Array.from({ length: 20 }, (_, i) =>
            pt(
              0.93 * d,
              z + radius * Math.cos((i * Math.PI) / 10),
              0.33 + radius * Math.sin((i * Math.PI) / 10),
            ),
          )
        line(wheel(0.355), '#030916')
        line(wheel(0.215), '#53637b')
        line(wheel(0.17), '#0f2039')
      }
    }
    line(
      [
        pt(0.85 * d, 1.02, 0.95),
        pt(0.67 * d, 0.58, 1.37),
        pt(0.69 * d, -0.69, 1.37),
        pt(0.84 * d, -1.48, 0.98),
      ],
      '#0c2239',
    )
    line(
      [pt(0.84 * d, 1, 0.95), pt(0.72 * d, 0.58, 1.36), pt(0.69 * d, -0.68, 1.36), pt(0.84 * d, -1.53, 0.98)],
      hi,
      0.026 * k,
    )
    line(
      [
        pt(0.81 * d, 0.63, 0.86),
        pt(1.04 * d, 0.76, 0.94),
        pt(1.075 * d, 0.9, 0.99),
        pt(0.87 * d, 0.98, 1.02),
        pt(0.8 * d, 0.94, 1.02),
      ],
      low,
    )
    line(
      [
        pt(0.84 * d, 0.71, 0.93),
        pt(1.04 * d, 0.76, 0.94),
        pt(1.075 * d, 0.9, 0.99),
        pt(0.93 * d, 0.98, 1.02),
      ],
      hi,
    )
    line([pt(0.88 * d, 1.15, 0.89), pt(0.94 * d, -1.45, 0.86), pt(0.89 * d, -2.14, 0.81)], lit, 0.02 * k)
  }
  // Roof and rear glass. A thin offset edge catches the skyline reflection.
  const roof = roadGradient(c, top, bottom, [0, lit], [0.08, hi], [0.38, base], [1, shade])
  line(
    [
      pt(-0.82, -1.9, 0.96),
      pt(-0.68, -0.72, 1.39),
      pt(-0.64, 0.54, 1.42),
      pt(-0.47, 0.74, 1.4),
      pt(0.47, 0.74, 1.4),
      pt(0.64, 0.54, 1.42),
      pt(0.68, -0.72, 1.39),
      pt(0.82, -1.9, 0.96),
    ],
    roof,
  )
  const glass = roadGradient(
    c,
    top,
    bottom,
    [0, '#537894'],
    [0.2, '#172d46'],
    [0.45, '#061325'],
    [0.56, '#183448'],
    [1, '#38496c'],
  )
  line(
    [
      pt(-0.57, 0.4, 1.43),
      pt(-0.36, 0.53, 1.43),
      pt(0.36, 0.53, 1.43),
      pt(0.57, 0.4, 1.43),
      pt(0.57, -0.44, 1.42),
      pt(-0.57, -0.44, 1.42),
    ],
    glass,
  )
  line(
    [
      pt(-0.58, -0.56, 1.41),
      pt(0.58, -0.56, 1.41),
      pt(0.72, -1.58, 1.04),
      pt(0.58, -1.69, 1.02),
      pt(-0.58, -1.69, 1.02),
      pt(-0.72, -1.58, 1.04),
    ],
    glass,
  )
  if (k > 12) {
    line(
      [pt(-0.56, 0.38, 1.43), pt(-0.35, 0.53, 1.43), pt(0.33, 0.53, 1.43), pt(0.57, 0.38, 1.43)],
      '#e7ffff8a',
      0.018 * k,
    )
    line(
      [pt(-0.56, -0.6, 1.41), pt(-0.66, -1.46, 1.08), pt(-0.35, -1.58, 1.04), pt(0.21, -0.6, 1.41)],
      '#83c7ff25',
    )
    line(
      [pt(0.57, -0.62, 1.41), pt(0.37, -0.62, 1.41), pt(-0.13, -1.66, 1.03), pt(0.02, -1.66, 1.03)],
      '#83c7ff1a',
    )
    for (let i = 0; i < 5; i++) {
      const z = -0.73 - i * 0.17,
        y = 1.36 - 0.062 * i
      line([pt(-0.55, z, y), pt(0.55, z, y)], '#81b1d835', Math.max(0.38, k * 0.009))
    }
    line([pt(-0.06, -0.6, 1.4), pt(0, -0.38, 1.52), pt(0.06, -0.6, 1.4)], shade)
  }
  // Sculpted rear, trunk lip and tail lamp signature.
  const finish = roadGradient(
    c,
    pt(0, -1.64, 1)[1],
    bottom,
    [0, hi],
    [0.16, base],
    [0.28, low],
    [0.38, shade],
    [0.49, base],
    [0.72, low],
    [1, shade],
  )
  line(
    [
      pt(-0.72, -1.57, 1.03),
      pt(0.72, -1.57, 1.03),
      pt(0.89, -1.89, 0.96),
      pt(0.91, -2.15, 0.75),
      pt(0.9, -2.26, 0.4),
      pt(0.82, -2.18, 0.2),
      pt(0.67, -2.22, 0.13),
      pt(-0.67, -2.22, 0.13),
      pt(-0.82, -2.18, 0.2),
      pt(-0.9, -2.26, 0.4),
      pt(-0.91, -2.15, 0.75),
      pt(-0.89, -1.89, 0.96),
    ],
    finish,
  )
  line(
    [
      pt(-0.88, -1.96, 0.95),
      pt(-0.66, -2.2, 0.97),
      pt(0, -2.28, 0.97),
      pt(0.66, -2.2, 0.97),
      pt(0.88, -1.96, 0.95),
    ],
    lit,
    0.025 * k,
  )
  line(
    [
      pt(-0.85, -2.17, 0.9),
      pt(-0.54, -2.27, 0.86),
      pt(0.54, -2.27, 0.86),
      pt(0.85, -2.17, 0.9),
      pt(0.84, -2.23, 0.68),
      pt(0.57, -2.29, 0.64),
      pt(-0.57, -2.29, 0.64),
      pt(-0.84, -2.23, 0.68),
    ],
    '#071525',
  )
  const red = braking ? '#ff4441' : '#ff524d'
  line(
    [pt(-0.8, -2.2, 0.82), pt(-0.43, -2.29, 0.77), pt(0.43, -2.29, 0.77), pt(0.8, -2.2, 0.82)],
    red,
    Math.max(0.65, 0.026 * k),
  )
  for (const d of [-1, 1]) {
    glow(d * 0.65, -2.26, 0.76, braking ? 0.65 : 0.38, braking ? '#ff1c13e0' : '#ff20169a')
    line(
      [
        pt(0.82 * d, -2.21, 0.8),
        pt(0.78 * d, -2.24, 0.72),
        pt(0.54 * d, -2.27, 0.71),
        pt(0.39 * d, -2.29, 0.77),
      ],
      red,
      Math.max(0.84, 0.053 * k),
    )
    line([pt(0.79 * d, -2.23, 0.79), pt(0.51 * d, -2.29, 0.76)], '#ffafa0', Math.max(0.4, 0.026 * k))
    line(
      [
        pt(0.87 * d, -2.2, 0.55),
        pt(0.74 * d, -2.22, 0.6),
        pt(0.4 * d, -2.29, 0.59),
        pt(0.68 * d, -2.29, 0.52),
      ],
      hi,
    )
    line([pt(0.8 * d, -2.22, 0.38), pt(0.62 * d, -2.29, 0.37)], '#ff5541', Math.max(0.42, 0.027 * k))
  }
  line(
    [
      pt(-0.74, -2.26, 0.21),
      pt(-0.54, -2.29, 0.36),
      pt(0.54, -2.29, 0.36),
      pt(0.74, -2.26, 0.21),
      pt(0.6, -2.29, 0.12),
      pt(0, -2.29, 0.09),
      pt(-0.6, -2.29, 0.12),
    ],
    '#071421',
  )
  line([pt(-0.58, -2.27, 0.19), pt(0, -2.3, 0.15), pt(0.58, -2.27, 0.19)], base, 0.022 * k)
  rect(-0.23, 0.23, -2.3, 0.39, 0.135, '#182c3d')
  rect(-0.16, 0.16, -2.31, 0.42, 0.066, '#91a6b6')
  line([pt(-0.077, -2.31, 0.69), pt(0, -2.31, 0.65), pt(0.077, -2.31, 0.69)], '#d4ecf6', 0.027 * k)
  if (braking) {
    rect(-0.23, 0.23, -0.65, 1.37, 0.04, '#ff4034')
    glow(0, -0.65, 1.37, 0.36, '#ff403485')
  }
  if (!isEgo && dist > 0 && dist < 95 && k > 6) {
    const gap = k * 1.31
    const s = Math.max(3, k * 0.28)
    c.globalAlpha = Math.min(1, (95 - dist) / 38)
    for (const d of [-1, 1]) {
      const x = cx + d * gap
      for (const y of [top - k * 0.17, bottom + k * 0.07]) {
        line(
          [
            [x - d * s, y],
            [x, y],
            [x, y + (y < cy ? s : -s)],
          ],
          '#5ceff0be',
          1,
        )
      }
    }
  }
  c.restore()
}

export function drawRoad(canvas: HTMLCanvasElement, s: Sim): void {
  const c = canvas.getContext('2d')
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!c || !w || !h) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const W = Math.round(w * dpr),
    H = Math.round(h * dpr)
  const horizon = h * 0.27
  const unit = Math.min(w / 11.5, h / 8.9),
    camera = 18.4
  const f = camera * unit
  const cameraHeight = (h * 0.785 - horizon) / unit
  const viewX = (s.ego.lane - 1) * LANE_WIDTH * 0.83
  const k = (d: number) => f / (camera + d)
  const p: RoadProject = (x, d, elev = 0) => {
    const m = k(d)
    return [w / 2 + (x - viewX) * m, horizon + (cameraHeight - elev) * m]
  }
  const near = (f * cameraHeight) / (h - horizon + 2) - camera
  let bg = roadBackdrop.get(canvas)
  if (!bg || W !== bg.sky.width || H !== bg.sky.height) {
    const sky = document.createElement('canvas')
    sky.width = canvas.width = W
    sky.height = canvas.height = H
    const background = sky.getContext('2d')!
    background.scale(W / w, H / h)
    paintSky(background, w, h, horizon)
    const water = document.createElement('canvas')
    water.width = W
    water.height = H
    const river = water.getContext('2d')!
    river.scale(W / w, H / h)
    paintWater(river, sky, w, h, horizon)
    bg = { sky, water }
    roadBackdrop.set(canvas, bg)
  }
  c.setTransform(W / w, 0, 0, H / h, 0, 0)
  c.drawImage(bg.sky, 0, 0, w, h)
  c.save()
  c.beginPath()
  c.moveTo(0, horizon)
  c.lineTo(w / 2, horizon)
  c.lineTo(...p(-6.67, near))
  c.lineTo(0, h)
  c.closePath()
  c.moveTo(w, horizon)
  c.lineTo(w / 2, horizon)
  c.lineTo(...p(6.67, near))
  c.lineTo(w, h)
  c.closePath()
  c.clip()
  c.drawImage(bg.water, 0, 0, w, h)
  c.restore()
  c.lineJoin = 'round'
  roadSurface(c, p, w, h, horizon, s.ego.x, near, k)
  roadIntent(c, p, s)
  const visible = s.traffic.filter((car) => car.x > s.ego.x + near - 5 && car.x < s.ego.x + 256)
  visible.push(s.ego)
  visible.sort((a, b) => b.x - a.x)
  for (const car of visible) {
    roadCar(
      c,
      p,
      car,
      s.ego,
      k(car.x - s.ego.x),
      s.targetLane,
      (car === s.ego ? s.accel : s.streams[car.lane].accel) < -0.6,
    )
  }
}

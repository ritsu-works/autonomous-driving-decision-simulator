import { createSim, step, DURATION, type Sim } from './engine.ts'

// The muted curve is a complete deterministic replay, never fed back to a policy.
export type Trace = { time: number; speed: number }[]
export function forecast(s: Sim): Trace {
  const copy = createSim(s.scenario, s.policy, s.seed)
  const result: Trace = []
  while (true) {
    result.push({ time: copy.time, speed: copy.ego.v * 3.6 })
    if (copy.done) return result
    for (let i = 0; i < 5 && !copy.done; i++) step(copy)
  }
}

export function chartTime(canvas: HTMLCanvasElement, clientX: number) {
  return (
    Math.min(
      1,
      Math.max(0, (clientX - canvas.getBoundingClientRect().left - 31) / (canvas.clientWidth - 48)),
    ) * DURATION
  )
}

export function drawChart(canvas: HTMLCanvasElement, trace: Trace, s: Sim) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  const c = canvas.getContext('2d')!
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
  }
  c.setTransform(ratio, 0, 0, ratio, 0, 0)
  c.clearRect(0, 0, w, h)
  const x = (time: number) => 31 + (time / DURATION) * (w - 48)
  const y = (v: number) => h - 24 - (v / 100) * (h - 36)
  c.font = '12px Arial,sans-serif'
  c.lineWidth = 1
  c.strokeStyle = '#2a394a'
  c.textAlign = 'right'
  c.fillStyle = '#94a8c0'
  for (const v of [0, 50, 100]) {
    c.beginPath()
    c.moveTo(31, y(v))
    c.lineTo(w - 17, y(v))
    c.stroke()
    c.fillText(String(v), 23, y(v) + 4)
  }
  c.textAlign = 'center'
  for (let i = 0; i <= 60; i += w < 440 ? 20 : 10) c.fillText(i + 's', x(i), h - 4)
  const cursor = x(s.time)
  const path = new Path2D()
  path.moveTo(x(0), y(trace[0].speed))
  for (const d of trace) path.lineTo(x(d.time), y(d.speed))
  const shade = new Path2D(path)
  shade.lineTo(x(trace.at(-1)!.time), y(0))
  shade.lineTo(31, y(0))
  shade.closePath()
  const gradient = c.createLinearGradient(0, 0, 0, h - 24)
  gradient.addColorStop(0, 'rgba(41,203,195,.22)')
  gradient.addColorStop(1, 'rgba(41,203,195,0)')
  c.fillStyle = gradient
  c.fill(shade)
  c.lineJoin = 'round'
  c.lineWidth = 1.7
  c.strokeStyle = '#448d98'
  c.stroke(path)
  c.save()
  c.beginPath()
  c.rect(0, 0, cursor, h)
  c.clip()
  c.fill(shade)
  c.strokeStyle = '#43e6d2'
  c.lineWidth = 2.5
  c.stroke(path)
  c.restore()
  c.strokeStyle = '#46e3cd99'
  c.lineWidth = 1
  c.beginPath()
  c.moveTo(cursor, 5)
  c.lineTo(cursor, h - 24)
  c.stroke()
  c.fillStyle = '#43e6d2'
  c.beginPath()
  c.arc(cursor, y(s.ego.v * 3.6), 4.5, 0, 2 * Math.PI)
  c.fill()
}

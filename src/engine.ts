/** A deterministic, fixed-step teaching model. See docs/model.md for units and assumptions. */
export type Scenario = 'highway' | 'braking' | 'dense' | 'blocked'
export type Policy = 'ev' | 'rule'
export type Action = 'keep' | 'left' | 'right' | 'slow' | 'stop'
export interface Car {
  id: number
  lane: number
  x: number
  v: number
}
export interface Candidate {
  action: Action
  score: number
  feasible: boolean
  cruiseReward: number
  brakeReward: number
  reason: 'edge' | 'busy' | 'gap' | null
}
export interface Decision {
  time: number
  action: Action
  speed: number
  gap: number
  score: number
}
interface Pulse {
  start: number
  end: number
  speed: number
}
interface Stream {
  v: number
  cruise: number
  pulses: Pulse[]
  accel: number
}
export interface Sim {
  time: number
  ego: Car
  traffic: Car[]
  candidates: Candidate[]
  action: Action
  policy: Policy
  scenario: Scenario
  seed: number
  done: boolean
  collision: boolean
  changes: number
  hardBrakes: number
  events: Decision[]
  brakeProbability: number
  targetLane: number
  accel: number
  decisions: number
  ticks: number
  originLane: number
  shiftStart: number
  streams: Stream[]
}
const HZ = 20
export const DT = 1 / HZ
export const DURATION = 60
export const LENGTH = 4.6
export const WIDTH = 1.85
export const LANE_WIDTH = 3.6
export const HORIZON = 3
export const CHANGE_TIME = 2
const CRUISE = 100 / 3.6
const DECISION_TICKS = HZ / 2
const SHIFT_TICKS = CHANGE_TIME / DT
const ACTIONS: Action[] = ['keep', 'left', 'right', 'slow', 'stop']
const BASE_PROBABILITY: Record<Scenario, number> = {
  highway: 0.12,
  braking: 0.32,
  dense: 0.22,
  blocked: 0.15,
}

// Only traffic creation consumes randomness. Replaying the same seed never
// depends on how many decisions a policy takes or how far the ego car travels.
function trafficPlan(scenario: Scenario, seed: number) {
  let n = seed >>> 0
  function random() {
    n = (Math.imul(1664525, n) + 1013904223) >>> 0
    return n / 4294967296
  }
  // Skip the highly correlated first outputs for consecutive seeds.
  for (let i = 0; i < 16; i++) random()
  const jitter = (amplitude: number) => amplitude * (2 * random() - 1)
  const traffic: Car[] = []
  const streams: Stream[] = []
  const blocked = scenario === 'blocked'
  const dense = scenario === 'dense'
  for (let lane = 0; lane < 3; lane++) {
    const cruise =
      {
        highway: [24, 17, 20],
        braking: [24, 25, 24],
        dense: [18, 15, 17],
        blocked: [23, 18, 21],
      }[scenario][lane] + jitter(1.5)
    const pulses: Pulse[] = []
    if (blocked) pulses.push({ start: 0, end: 13 + jitter(1), speed: 0 })
    if (scenario === 'braking' && lane === 1) {
      pulses.push({ start: 2 + jitter(0.6), end: 6 + jitter(0.5), speed: 0 })
    }
    // Each lane is a convoy. Its vehicles follow the same external speed
    // schedule and preserve their mutual spacing throughout a run.
    for (let t = (blocked ? 24 : 11) + lane * 3; t < DURATION; t += 17) {
      const start = t + jitter(2.5)
      pulses.push({ start, end: start + 4 + jitter(1.5), speed: cruise * (0.54 + jitter(0.23)) })
    }
    streams.push({ v: blocked ? 0 : cruise, cruise, pulses, accel: 0 })
    const add = (x: number) =>
      traffic.push({
        id: traffic.length + 1,
        lane,
        x,
        v: blocked ? 0 : cruise,
      })
    const first =
      {
        highway: [75, 52, 29],
        braking: [6, 38, 3],
        dense: [14, 30, 21],
        blocked: [16, 85, 15],
      }[scenario][lane] + jitter(4)
    const spacing = dense ? 42 : blocked ? 49 : 88
    // The opposite end of a convoy is intentionally finite. No cars are
    // inserted based on ego position or teleported away to prevent a crash.
    if (!blocked && lane !== 1) {
      add((dense ? -24 : lane === 0 ? -46 : -36) + jitter(3))
    }
    if (!blocked && lane === 1 && scenario !== 'braking') add(-85 + jitter(7))
    for (let x = first; x < 950; x += spacing + jitter(spacing * 0.18)) add(x)
  }
  return { traffic, streams }
}

function overlaps(lane: number, other: number) {
  return Math.abs(lane - other) * LANE_WIDTH <= WIDTH
}
function nearest(s: Sim, lane: number) {
  let car: Car | undefined
  for (const other of s.traffic) {
    if (other.x >= s.ego.x && overlaps(lane, other.lane) && (!car || other.x < car.x)) {
      car = other
    }
  }
  return car
}
export function frontGap(s: Sim): number {
  const lead = nearest(s, s.ego.lane)
  return lead ? lead.x - s.ego.x - LENGTH : Infinity
}
function intention(a: Action) {
  return a === 'left' ? -1 : a === 'right' ? 1 : 0
}
function acceleration(a: Action) {
  return a === 'stop' ? -7.5 : a === 'slow' ? -2.5 : 1.8
}
function minmax(x: number, low: number, high: number) {
  return Math.max(low, Math.min(high, x))
}
// Exact integration up to the velocity limit, then coast for the residual time.
function distance(v: number, a: number, t: number, limit = CRUISE) {
  if (a === 0) return v * t
  const powered = minmax(((a > 0 ? limit : 0) - v) / a, 0, t)
  return v * t + a * powered * (t - powered / 2)
}
function smoothLane(from: number, to: number, elapsed: number) {
  const p = minmax(elapsed / CHANGE_TIME, 0, 1)
  return from + (to - from) * p * p * (3 - 2 * p)
}
function exclusion(s: Sim, action: Action): Candidate['reason'] {
  const move = intention(action)
  if (!move) return null
  if (s.originLane !== s.targetLane) return 'busy'
  const lane = s.targetLane + move
  if (lane < 0 || lane > 2) return 'edge'
  const { v, x } = s.ego
  const lead = nearest(s, s.ego.lane)
  if (lead && lead.x - x - LENGTH - Math.max(0, v - lead.v) * 1.2 < Math.max(5, 0.5 * v)) {
    return 'gap'
  }
  const end = x + distance(v, acceleration(action), CHANGE_TIME)
  for (const car of s.traffic) {
    if (car.lane !== lane) continue
    const ahead = car.x >= x
    const sign = ahead ? 1 : -1
    const limit = LENGTH + (ahead ? Math.max(10, 0.95 * v) : Math.max(13, 1.15 * car.v))
    if (sign * (car.x - x) < limit || sign * (car.x + car.v * CHANGE_TIME - end) < limit) {
      return 'gap'
    }
  }
  return null
}

/**
 * Conditional return for a held command. The two outcomes differ only in
 * whether vehicles initially ahead brake. Scores are utilities, not odds.
 */
function utility(s: Sim, action: Action, cars: Car[], braking: boolean): number {
  const { v, x } = s.ego
  const a = acceleration(action)
  const shift = intention(action)
  const since = shift ? 0 : (s.ticks - s.shiftStart) * DT
  const target = s.targetLane + shift
  let margin = 1
  for (let t = 0.5; t <= HORIZON; t += 0.5) {
    const lane = smoothLane(s.originLane, target, since + t)
    const pos = x + distance(v, a, t)
    const speed = minmax(v + a * t, 0, CRUISE)
    for (const car of cars) {
      if (!overlaps(lane, car.lane)) continue
      const ahead = car.x >= x
      const decel = ahead && braking ? -6 : 0
      const dx = car.x + distance(car.v, decel, t) - pos
      const gap = (ahead ? dx : -dx) - LENGTH
      if (gap <= 0) return -100
      const leadSpeed = Math.max(0, car.v + decel * t)
      const buffer = ahead ? 4 + 1.2 * speed + 0.5 * Math.max(0, speed - leadSpeed) : 4 + 0.75 * car.v
      margin = Math.min(margin, gap / buffer)
    }
  }
  const comfort = shift ? 5 : action === 'slow' ? 2 : action === 'stop' && v > 1 ? 15 : 0
  const progress = distance(v, a, HORIZON) / (CRUISE * HORIZON)
  return minmax(70 * progress + 30 - 100 * (1 - margin) - comfort, -100, 100)
}

function evaluate(s: Sim): Candidate[] {
  const leader = nearest(s, s.ego.lane)
  s.brakeProbability = leader && s.streams[leader.lane].accel < 0 ? 0.8 : BASE_PROBABILITY[s.scenario]
  const p = s.brakeProbability
  const local = s.traffic.filter((c) => Math.abs(c.x - s.ego.x) <= 170)
  return ACTIONS.map((action) => {
    const reason = exclusion(s, action)
    const cruiseReward = reason ? -100 : utility(s, action, local, false)
    const brakeReward = reason ? -100 : utility(s, action, local, true)
    const score = minmax((1 - p) * cruiseReward + p * brakeReward, -100, 100)
    return { action, feasible: reason === null, reason, score, cruiseReward, brakeReward }
  })
}
function rule(s: Sim): Action {
  const lead = nearest(s, s.ego.lane)
  if (!lead) return 'keep'
  const gap = lead.x - s.ego.x - LENGTH
  const closing = Math.max(0, s.ego.v - lead.v)
  if (gap < 4 + 0.5 * closing + Math.max(0, s.ego.v ** 2 - lead.v ** 2) / 15 || (lead.v < 1 && gap < 6)) {
    return 'stop'
  }
  if (gap >= Math.max(5 + 1.2 * s.ego.v, 3.2 * closing)) return 'keep'
  for (const c of s.candidates) {
    if (!intention(c.action) || !c.feasible) continue
    const next = nearest(s, s.targetLane + intention(c.action))
    if (!next || next.x > lead.x + 10) return c.action
  }
  return 'slow'
}
function decide(s: Sim) {
  s.candidates = evaluate(s)
  const viable = s.candidates.filter((c) => c.feasible)
  const best = viable.reduce((a, b) => (b.score > a.score ? b : a))
  const evChoice = best.score <= -100 ? 'stop' : best.action
  const action = s.policy === 'ev' ? evChoice : rule(s)
  if (intention(action)) {
    s.shiftStart = s.ticks
    s.targetLane += intention(action)
  }
  s.action = action
  s.decisions++
  s.events.push({
    time: s.time,
    action,
    speed: s.ego.v,
    gap: frontGap(s),
    score: viable.find((c) => c.action === action)!.score,
  })
}

export function createSim(scenario: Scenario, policy: Policy, seed: number): Sim {
  const s: Sim = {
    scenario,
    policy,
    seed,
    ...trafficPlan(scenario, seed),
    time: 0,
    ticks: 0,
    decisions: 0,
    done: false,
    collision: false,
    changes: 0,
    hardBrakes: 0,
    action: 'keep',
    events: [],
    candidates: [],
    brakeProbability: 0,
    accel: 0,
    ego: { id: 0, x: 0, lane: 1, v: scenario === 'dense' ? 18 : 25 },
    originLane: 1,
    targetLane: 1,
    shiftStart: 0,
  }
  decide(s)
  return s
}

function advanceTraffic(s: Sim) {
  for (const stream of s.streams) {
    const pulse = stream.pulses.find((p) => p.start <= s.time && s.time < p.end)
    const goal = pulse ? pulse.speed : stream.cruise
    stream.accel = minmax((goal - stream.v) / DT, -6, 2)
    stream.v = Math.max(0, stream.v + stream.accel * DT)
  }
  for (const car of s.traffic) {
    const v = s.streams[car.lane].v
    car.x += ((car.v + v) * DT) / 2
    car.v = v
  }
}

export function step(s: Sim): void {
  if (s.done) return
  advanceTraffic(s)
  const { ego } = s
  const a = acceleration(s.action)
  ego.x += distance(ego.v, a, DT)
  const before = ego.v
  ego.v = minmax(before + a * DT, 0, CRUISE)
  const actual = (ego.v - before) / DT
  if (actual < -4 && s.accel >= -4) s.hardBrakes++
  s.accel = actual
  s.ticks++
  s.time = s.ticks / HZ
  if (s.originLane !== s.targetLane) {
    const elapsed = s.ticks - s.shiftStart
    ego.lane = smoothLane(s.originLane, s.targetLane, elapsed * DT)
    if (elapsed >= SHIFT_TICKS) {
      s.originLane = s.targetLane
      s.changes++
    }
  }
  s.collision = s.traffic.some((c) => Math.abs(c.x - ego.x) <= LENGTH && overlaps(c.lane, ego.lane))
  s.done = s.collision || s.time >= DURATION
  if (!s.done && s.ticks % DECISION_TICKS === 0) decide(s)
}

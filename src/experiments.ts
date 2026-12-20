import { createSim, step, type Scenario, type Policy } from './engine.ts'

/** Per-run metrics. Speed is in km/h, distance in m, elapsed time in s.
 * A single trial's collision is 0 or 1. Its mean is the fraction of runs hit. */
export interface Metrics {
  speed: number
  distance: number
  changes: number
  hardBrakes: number
  collision: number
  elapsed: number
}
export interface Pair {
  seed: number
  ev: Metrics
  rule: Metrics
}

function run(scenario: Scenario, policy: Policy, seed: number): Metrics {
  const s = createSim(scenario, policy, seed)
  const start = s.ego.x
  while (!s.done) step(s)
  const distance = s.ego.x - start
  return {
    speed: (3.6 * distance) / s.time,
    distance,
    changes: s.changes,
    hardBrakes: s.hardBrakes,
    collision: Number(s.collision),
    elapsed: s.time,
  }
}

/** Each policy gets a fresh simulation with the same exogenous traffic. */
export function pair(scenario: Scenario, seed: number): Pair {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError('Seed must be an unsigned 32-bit integer')
  }
  return { seed, ev: run(scenario, 'ev', seed), rule: run(scenario, 'rule', seed) }
}

/** Each seed carries equal weight, even when a collision ended a run early. */
export function average(rows: readonly Pair[], policy: Policy): Metrics {
  if (!rows.length) throw new RangeError('At least one pair is required')
  const sum: Metrics = { speed: 0, distance: 0, changes: 0, hardBrakes: 0, collision: 0, elapsed: 0 }
  const fields = Object.keys(sum) as (keyof Metrics)[]
  for (const row of rows) {
    for (const key of fields) sum[key] += row[policy][key]
  }
  for (const key of fields) sum[key] /= rows.length
  return sum
}

/** Tidy, unrounded observations. Fields are restricted to enum values or numbers. */
export function toCSV(scenario: Scenario, rows: readonly Pair[]): string {
  const lines = ['scenario,seed,policy,speed_kmh,distance_m,lane_changes,hard_brakes,collision,elapsed_s']
  for (const row of rows) {
    for (const policy of ['ev', 'rule'] as const) {
      const m = row[policy]
      lines.push(
        [
          scenario,
          row.seed,
          policy,
          m.speed,
          m.distance,
          m.changes,
          m.hardBrakes,
          m.collision,
          m.elapsed,
        ].join(','),
      )
    }
  }
  return lines.join('\r\n') + '\r\n'
}

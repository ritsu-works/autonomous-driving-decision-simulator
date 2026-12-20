import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createSim, step } from '../src/engine.ts'
import { pair, average, toCSV } from '../src/experiments.ts'

test('a paired run reports metrics for the same seed as two independent replays', () => {
  const p = pair('braking', 0)
  assert.equal(p.seed, 0)
  for (const policy of ['ev', 'rule']) {
    const s = createSim('braking', policy, 0)
    while (!s.done) step(s)
    assert.deepEqual(p[policy], {
      speed: (3.6 * s.ego.x) / s.time,
      distance: s.ego.x,
      changes: s.changes,
      hardBrakes: s.hardBrakes,
      collision: Number(s.collision),
      elapsed: s.time,
    })
  }
  assert.deepEqual(pair('braking', 0), p)
})

test('sample means give every run equal weight and preserve collision denominators', () => {
  const short = { speed: 72, distance: 200, elapsed: 10, changes: 0, hardBrakes: 2, collision: 1 }
  const full = { speed: 36, distance: 600, elapsed: 60, changes: 3, hardBrakes: 0, collision: 0 }
  const rows = [
    { seed: 1, ev: short, rule: full },
    { seed: 2, ev: full, rule: full },
  ]
  assert.deepEqual(average(rows, 'ev'), {
    speed: 54,
    distance: 400,
    elapsed: 35,
    changes: 1.5,
    hardBrakes: 1,
    collision: 0.5,
  })
  assert.deepEqual(average(rows, 'rule'), full)
  assert.throws(() => average([], 'rule'), RangeError)
})

test('CSV exports both policies, preserving the raw numbers of each seed', () => {
  const rows = [pair('highway', 42), pair('highway', 0xffffffff)]
  const [header, ...data] = toCSV('highway', rows).trimEnd().split('\r\n')
  assert.equal(
    header,
    'scenario,seed,policy,speed_kmh,distance_m,lane_changes,hard_brakes,collision,elapsed_s',
  )
  assert.equal(data.length, 4)
  for (const [i, line] of data.entries()) {
    const row = rows[Math.floor(i / 2)]
    const policy = i % 2 ? 'rule' : 'ev'
    const m = row[policy]
    const [name, seed, label, ...fields] = line.split(',')
    assert.deepEqual([name, Number(seed), label], ['highway', row.seed, policy])
    assert.deepEqual(fields.map(Number), [
      m.speed,
      m.distance,
      m.changes,
      m.hardBrakes,
      m.collision,
      m.elapsed,
    ])
  }
})

test('invalid seeds, empty trials and overflowing seed windows fail explicitly', () => {
  for (const seed of [-1, 1.5, NaN, Infinity, 2 ** 32]) {
    assert.throws(() => pair('dense', seed), RangeError)
  }
  for (const args of [['0'], ['1.5'], ['2', '4294967295'], ['1', '-1']]) {
    const result = spawnSync(process.execPath, ['scripts/benchmark.mjs', ...args], { encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Usage:/)
  }
})

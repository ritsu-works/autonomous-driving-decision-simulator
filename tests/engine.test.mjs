import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSim, step, frontGap, DT, DURATION } from '../src/engine.ts'

const scenarios = ['highway', 'braking', 'dense', 'blocked']
const policies = ['ev', 'rule']
const actions = ['keep', 'left', 'right', 'slow', 'stop']
const ticks = Math.round(DURATION / DT)

function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`)
}

// A finite budget makes nonterminating episodes fail without hanging CI.
function run(s, observe = () => {}) {
  observe(s)
  for (let i = 0; i < ticks && !s.done; i++) {
    step(s)
    observe(s)
  }
  assert.ok(s.done, 'episode exceeded its duration')
  return s
}

test('identical seeds replay the same actions, traffic and outcomes after unrelated runs', () => {
  const baseline = structuredClone(run(createSim('highway', 'ev', 101)))
  run(createSim('dense', 'rule', 48))
  const replay = run(createSim('highway', 'ev', 101))
  assert.deepEqual(replay, baseline)
  assert.notDeepEqual(run(createSim('highway', 'ev', 102)).traffic, baseline.traffic)
})

test('both policies face the same traffic at matching simulated times', () => {
  for (const scenario of scenarios) {
    const a = createSim(scenario, 'ev', 42)
    const b = createSim(scenario, 'rule', 42)
    for (let i = 0; i <= ticks; i++) {
      if (i % 20 === 0 || a.done || b.done) {
        assert.deepEqual(a.traffic, b.traffic, `${scenario} at ${a.time}s`)
      }
      if (a.done || b.done) break
      step(a)
      step(b)
    }
  }
})

test('front gap uses bumper clearance and ignores adjacent and following cars', () => {
  const s = createSim('highway', 'ev', 4)
  const car = (id, delta, lane) => ({ ...s.traffic[0], id, x: s.ego.x + delta, lane })
  s.traffic = [car(1, -6, 1), car(2, 9, 0), car(3, 12, 2)]
  assert.equal(frontGap(s), Infinity)
  s.traffic.push(car(4, 100, 1), car(5, 24.6, 1))
  near(frontGap(s), 20)
})

test('EV maximizes a probability-weighted score over feasible candidates only', () => {
  let mixed = false
  let excluded = false
  for (const scenario of scenarios) {
    let previousCount = 0
    run(createSim(scenario, 'ev', 37), (s) => {
      if (previousCount === s.events.length) return
      previousCount = s.events.length
      const p = s.brakeProbability
      assert.ok(p >= 0 && p <= 1)
      assert.deepEqual(new Set(s.candidates.map((c) => c.action)), new Set(actions))
      for (const c of s.candidates) {
        near(c.score, (1 - p) * c.cruiseReward + p * c.brakeReward)
        if (c.feasible && p > 0 && p < 1 && Math.abs(c.cruiseReward - c.brakeReward) > 0.01) mixed = true
        if (!c.feasible) excluded = true
      }
      const chosen = s.candidates.find((c) => c.action === s.action)
      assert.ok(chosen?.feasible)
      near(chosen.score, Math.max(...s.candidates.filter((c) => c.feasible).map((c) => c.score)))
      near(s.events.at(-1).score, chosen.score)
    })
  }
  assert.ok(mixed, 'at least one feasible action has distinct weighted outcomes')
  assert.ok(excluded, 'the feasibility mask was exercised')
})

test('the rule baseline is distinct from the EV maximizer and respects the mask', () => {
  let choseByRule = false
  for (const scenario of scenarios) {
    let previousCount = 0
    run(createSim(scenario, 'rule', 37), (s) => {
      if (previousCount === s.events.length) return
      previousCount = s.events.length
      const chosen = s.candidates.find((c) => c.action === s.action)
      assert.ok(chosen?.feasible)
      if (s.candidates.some((c) => c.feasible && c.score > chosen.score + 1e-8)) choseByRule = true
    })
  }
  assert.ok(choseByRule, 'baseline always selected the maximum EV')
})

test('a lane change cannot point off the road, enter an occupied space, or interrupt a turn', () => {
  const exclusions = new Set()
  for (const scenario of scenarios) {
    const s = createSim(scenario, 'ev', 42)
    run(s, (state) => {
      if (state.time % 0.5 !== 0 || state.done) return
      for (const c of state.candidates) {
        if (!c.feasible) exclusions.add(c.reason)
        assert.equal(c.reason === null, c.feasible)
        if (c.action !== 'left' && c.action !== 'right') continue
        if (c.feasible) {
          const destination = state.ego.lane + (c.action === 'left' ? -1 : 1)
          assert.ok(Number.isInteger(destination) && destination >= 0 && destination <= 2)
          assert.ok(
            !state.traffic.some((car) => car.lane === destination && Math.abs(car.x - state.ego.x) <= 4.6),
          )
        }
      }
    })
  }
  assert.deepEqual(exclusions, new Set(['gap', 'edge', 'busy']))
})

test('a clear road has finite scores and a speed consistent with the 100 km/h limit', () => {
  const s = createSim('highway', 'rule', 23)
  s.traffic = []
  run(s, (state) => {
    if (state.time < 0.5) return
    assert.equal(state.action, 'keep')
    assert.equal(frontGap(state), Infinity)
    assert.ok(state.candidates.every((c) => c.score >= -100 && c.score <= 100))
    assert.ok(state.ego.v <= 100 / 3.6 + 1e-8)
  })
  near(s.ego.v * 3.6, 100)
  assert.equal(s.hardBrakes, 0)
  assert.equal(s.time, DURATION)
})

test('an overlap terminates the episode instead of moving the obstacle away', () => {
  const s = createSim('highway', 'ev', 13)
  const obstacle = s.traffic[0]
  Object.assign(obstacle, { lane: s.ego.lane, x: s.ego.x, v: s.ego.v })
  step(s)
  assert.ok(s.done && s.collision)
  assert.ok(Math.abs(obstacle.x - s.ego.x) < 4.6)
  const frozen = structuredClone(s)
  step(s)
  assert.deepEqual(s, frozen)
})

test('a blocked road permits a true standstill and subsequent restart', () => {
  for (const policy of policies) {
    // Stop observing once the queue has released. Later traffic is independent.
    const s = createSim('blocked', policy, 42)
    for (let i = 0; i < ticks && !s.done && s.ego.v > 0; i++) step(s)
    assert.equal(s.ego.v, 0, `${policy} never reached zero speed`)
    const stopX = s.ego.x
    for (let i = 0; i < 10; i++) step(s)
    near(s.ego.x, stopX)
    for (let i = 0; i < ticks && !s.done && s.ego.v < 1; i++) step(s)
    assert.ok(s.ego.v >= 1, `${policy} did not resume after traffic cleared`)
    assert.equal(s.collision, false)
  }
})

for (const scenario of scenarios) {
  for (const policy of policies) {
    test(`${scenario} / ${policy} keeps SI units, lane bounds, counters and decision cadence`, () => {
      const s = createSim(scenario, policy, 2026)
      near(s.time, 0)
      near(s.ego.x, 0)
      assert.equal(s.events.length, 1)
      for (let i = 1; i <= ticks && !s.done; i++) {
        const { x, lane, v } = s.ego
        const { hardBrakes, accel, changes, events } = s
        const count = events.length
        step(s)
        near(s.time, i * DT)
        assert.ok(s.ego.v >= 0 && Number.isFinite(s.ego.v))
        // The displacement must lie between the Euler estimates at each end of the tick.
        const dx = s.ego.x - x
        assert.ok(dx >= Math.min(v, s.ego.v) * DT - 1e-8 && dx <= Math.max(v, s.ego.v) * DT + 1e-8)
        assert.ok(s.ego.lane >= 0 && s.ego.lane <= 2)
        assert.ok(Math.abs(s.ego.lane - lane) < 0.1, 'instant lane jump')
        assert.ok(Number.isInteger(s.targetLane) && s.targetLane >= 0 && s.targetLane <= 2)
        assert.ok(Number.isInteger(s.changes) && s.changes >= changes)
        const enteredHardBrake = s.accel < -4 && accel >= -4
        assert.equal(s.hardBrakes, hardBrakes + Number(enteredHardBrake))
        assert.equal(s.decisions, s.events.length)
        if (s.events.length > count) {
          const event = s.events.at(-1)
          near(event.speed, s.ego.v)
          near(event.time, s.time)
          assert.equal(event.action, s.action)
        }
        if (!s.done) assert.equal(s.events.length, 1 + Math.floor((s.time + 1e-8) / 0.5))
      }
      assert.ok(s.done && (s.collision || Math.abs(s.time - DURATION) < 1e-8))
      for (const [i, event] of s.events.entries()) near(event.time, i * 0.5)
      const frozen = structuredClone(s)
      step(s)
      assert.deepEqual(s, frozen)
    })
  }
}

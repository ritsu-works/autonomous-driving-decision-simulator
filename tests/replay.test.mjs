import test from 'node:test'
import assert from 'node:assert/strict'
import { createSim, step } from '../src/engine.ts'
import { forecast } from '../src/chart.ts'

test('the README braking example first diverges at 1.0 s', () => {
  const ev = createSim('braking', 'ev', 42),
    rule = createSim('braking', 'rule', 42)
  for (let i = 0; i < 20; i++) {
    assert.equal(ev.action, rule.action)
    step(ev)
    step(rule)
  }
  assert.deepEqual(ev.ego, rule.ego)
  assert.equal(ev.time, 1)
  assert.equal(ev.action, 'slow')
  assert.equal(rule.action, 'keep')
  assert.equal(ev.events.at(-1).gap.toFixed(1), '33.5')
  assert.equal(ev.events.at(-1).score.toFixed(1), '75.3')
  assert.equal(rule.events.at(-1).score.toFixed(1), '60.5')
})

test('the chart uses a separate replay and agrees with live ticks through contact or completion', () => {
  for (const policy of ['ev', 'rule']) {
    for (const scenario of ['highway', 'dense', 'braking', 'blocked']) {
      const state = createSim(scenario, policy, 42)
      const before = structuredClone(state)
      const preview = forecast(state)
      assert.deepEqual(state, before)
      for (const sample of preview) {
        while (!state.done && state.time < sample.time) step(state)
        assert.equal(sample.time, state.time)
        assert.equal(sample.speed, state.ego.v * 3.6)
      }
      assert.ok(state.done)
    }
  }
})

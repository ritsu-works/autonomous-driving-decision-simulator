// Run the same paired protocol as the browser. Node 24 strips TypeScript types.
import { pair, average } from '../src/experiments.ts'

const args = process.argv.slice(2)
const count = Number(args[0] ?? 100)
const first = Number(args[1] ?? 42)
if (
  args.length > 2 ||
  args.some((arg) => !/^\d+$/.test(arg)) ||
  count < 1 ||
  count > 10000 ||
  first + count - 1 > 0xffffffff
) {
  console.error('Usage: npm run bench -- [pair-count 1..10000] [first-seed 0..4294967295]')
  console.error('The last seed must also fit in an unsigned 32-bit integer.')
  process.exit(1)
}

console.log(`Paired comparison: ${count} seeds per scenario (${first}..${first + count - 1}).`)
console.log('Per-run means include trials that stopped early on collision.')
const summary = []
for (const scenario of ['highway', 'braking', 'dense', 'blocked']) {
  const rows = Array.from({ length: count }, (_, i) => pair(scenario, first + i))
  for (const policy of ['ev', 'rule']) {
    const m = average(rows, policy)
    const round = (n) => Number(n.toFixed(3))
    summary.push({
      scenario,
      policy,
      'speed (km/h)': round(m.speed),
      'distance (m)': round(m.distance),
      'lane changes': round(m.changes),
      'hard brakes': round(m.hardBrakes),
      'collision (%)': round(m.collision * 100),
      'elapsed (s)': round(m.elapsed),
    })
  }
}
console.table(summary)

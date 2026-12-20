import { createSim, frontGap, step, DT, type Action, type Policy, type Scenario } from './engine.ts'
import { drawRoad } from './road.ts'
import { forecast, drawChart, chartTime } from './chart.ts'
import { icon } from './icons.ts'
import { lang, t, setLanguage, type Language } from './i18n.ts'
import { setupComparison, showComparison } from './comparison.ts'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const button = (id: string) => el<HTMLButtonElement>(id)
const text = (id: string, value: string) => {
  if (el(id).textContent !== value) el(id).textContent = value
}
const road = el<HTMLCanvasElement>('road'),
  chart = el<HTMLCanvasElement>('chart')
const seedField = el<HTMLInputElement>('seed'),
  seek = el<HTMLInputElement>('seek')
const mode = el<HTMLSelectElement>('scenario'),
  rate = el<HTMLSelectElement>('rate')
const language = el<HTMLSelectElement>('language'),
  dialog = el<HTMLDialogElement>('dialog')
let scenario: Scenario = 'highway',
  policy: Policy = 'ev',
  seed = 42
let sim = createSim(scenario, policy, seed),
  trace = forecast(sim)
let comparisonSeed: number | undefined
let running = false,
  comparing = false,
  oldTick = -1
let waiting = 0,
  lastFrame = 0,
  frameId = 0
const clock = (seconds: number) =>
  String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
const endTime = () => trace.at(-1)!.time
const label = (id: string, key: string) => {
  const node = el(id)
  node.title = t(key)
  node.setAttribute('aria-label', t(key))
}

function controls() {
  const state = sim.collision
    ? 'collision'
    : sim.done
      ? 'complete'
      : running
        ? 'running'
        : sim.ticks
          ? 'paused'
          : 'ready'
  text('state', t(state))
  el('badge').dataset.state = state
  button('play').innerHTML = icon(running ? 'pause' : 'play')
  label('play', running ? 'pause' : sim.done ? 'restart' : 'play')
  button('step').disabled = sim.done
  seek.max = String(endTime())
  text('duration', clock(endTime()))
  for (const [key, active] of Object.entries({
    ev: policy === 'ev',
    rule: policy === 'rule',
    drive: !comparing,
    compare: comparing,
  })) {
    button(key).classList.toggle('active', active)
    button(key).setAttribute('aria-pressed', String(active))
  }
}

function scores() {
  const picked = sim.candidates.find((c) => c.action === sim.action)!
  el('turn').innerHTML = icon(picked.action)
  text('score', picked.score.toFixed(1))
  text('action', t(picked.action))
  text('prob', Math.round(sim.brakeProbability * 100) + '%')
  const list = el('options')
  for (const c of sim.candidates) {
    const id = 'opt-' + c.action
    if (!document.getElementById(id)) {
      const b = document.createElement('button')
      b.id = id
      b.onclick = () => explain(c.action)
      list.appendChild(b)
    }
    const b = button(id)
    const selected = c.action === sim.action
    b.className = 'option' + (selected ? ' chosen' : '') + (c.feasible ? '' : ' off')
    const reason = c.reason === 'gap' ? 'gapReason' : c.reason
    b.title = reason ? t(reason) : t('explain')
    const width = c.feasible ? Math.abs(c.score) : 0
    b.innerHTML =
      '<span>' +
      icon(c.action) +
      t(c.action) +
      '</span><span class="bar"><span ' +
      (c.score < 0 ? 'class="neg" style="left:auto;right:0;' : 'style="') +
      'width:' +
      width +
      '%"></span></span>' +
      (c.feasible ? '<b>' + c.score.toFixed(1) + '</b>' : '<b class="off">' + t('off') + '</b>')
  }
}

function logs() {
  const box = el('events')
  const scroll = box.scrollTop
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.eventTime
  box.innerHTML = sim.events
    .slice()
    .reverse()
    .map(
      (e) =>
        '<button class="logrow" data-event-time="' +
        e.time +
        '" title="' +
        t('replay') +
        '">' +
        '<span>' +
        e.time.toFixed(1) +
        ' s</span><span>' +
        t(e.action) +
        '</span><span>' +
        (e.speed * 3.6).toFixed(1) +
        '</span><span>' +
        e.score.toFixed(1) +
        '</span></button>',
    )
    .join('')
  box.scrollTop = scroll
  if (focused)
    box.querySelector<HTMLElement>('[data-event-time="' + focused + '"]')?.focus({ preventScroll: true })
}

function render(full = false) {
  if (comparing) return
  const gap = frontGap(sim)
  const mean = sim.time ? ((sim.ego.x / sim.time) * 3.6).toFixed(1) : '–'
  text('velocity', String(Math.round(sim.ego.v * 3.6)))
  text('lane', Math.round(sim.ego.lane + 1) + ' / 3')
  text('gap', Number.isFinite(gap) ? Math.max(0, gap).toFixed(1) + ' m' : t('none'))
  text('time', clock(sim.time) + '.' + Math.floor((sim.ticks % 20) / 2))
  seek.value = String(sim.time)
  seek.style.setProperty('--pos', (100 * sim.time) / endTime() + '%')
  seek.setAttribute('aria-valuetext', sim.time.toFixed(2) + ' s')
  text('metric-distance', sim.ego.x.toFixed(1))
  text('metric-avg', mean)
  text('metric-changes', String(sim.changes))
  text('metric-hardBrakes', String(sim.hardBrakes))
  if (full || oldTick !== sim.decisions) {
    scores()
    logs()
    oldTick = sim.decisions
  }
  drawRoad(road, sim)
  drawChart(chart, trace, sim)
}

function updateLanguage() {
  setLanguage(language.value as Language)
  document.documentElement.lang = lang
  document.title = 'LaneLab · ' + t('title')
  document.querySelectorAll<HTMLElement>('[data-t]').forEach((n) => (n.textContent = t(n.dataset.t!)))
  document.querySelectorAll<HTMLElement>('[data-tip]').forEach((n) => label(n.id, n.dataset.tip!))
  const info = [
    ['distance', 'm'],
    ['avg', 'km/h'],
    ['changes', t('times')],
    ['hardBrakes', t('times')],
  ]
  el('metrics').innerHTML = info
    .map(
      ([key, unit]) =>
        '<div><small>' +
        t(key) +
        '</small><b><span class="value" id="metric-' +
        key +
        '"></span> <span>' +
        unit +
        '</span></b></div>',
    )
    .join('')
  text('chartLabel', t('velocity'))
  controls()
  if (comparing) showComparison(scenario, comparisonSeed ?? seed)
  else render(true)
}

function pause() {
  running = false
  cancelAnimationFrame(frameId)
  waiting = 0
  controls()
}
function animate(now: number) {
  if (!running) return
  waiting += Math.min(0.15, (now - lastFrame) / 1000) * Number(rate.value)
  lastFrame = now
  const before = sim.ticks
  while (waiting + 1e-9 >= DT && !sim.done) {
    step(sim)
    waiting -= DT
  }
  if (before !== sim.ticks) render()
  if (sim.done) pause()
  else frameId = requestAnimationFrame(animate)
}
function toggle() {
  if (running) {
    pause()
    return
  }
  if (sim.done) jump(0)
  lastFrame = performance.now()
  running = true
  controls()
  frameId = requestAnimationFrame(animate)
}
function jump(seconds: number) {
  pause()
  const tick = Math.round(seconds / DT)
  if (tick < sim.ticks || tick === 0) sim = createSim(scenario, policy, seed)
  while (!sim.done && sim.ticks < tick) step(sim)
  controls()
  render(true)
  el('events').scrollTop = 0
}
function sizeSeed() {
  seedField.closest('.selectors')?.classList.toggle('long-seed', seedField.value.length >= 7)
  seedField.style.width = Math.max(3, Math.min(seedField.value.length + 0.5, 11)) + 'ch'
}
function reload(keepBatch = false) {
  if (!keepBatch) comparisonSeed = undefined
  pause()
  seedField.value = String(comparing ? (comparisonSeed ?? seed) : seed)
  sizeSeed()
  sim = createSim(scenario, policy, seed)
  trace = forecast(sim)
  el('events').scrollTop = 0
  controls()
  if (comparing) showComparison(scenario, comparisonSeed ?? seed)
  else render(true)
}
function tab(compare: boolean) {
  comparing = compare
  seedField.value = String(comparing ? (comparisonSeed ?? seed) : seed)
  sizeSeed()
  pause()
  el('simulation').hidden = el('policyBox').hidden = compare
  el('batch').hidden = el('batchBox').hidden = !compare
  if (compare) showComparison(scenario, comparisonSeed ?? seed)
  else render(true)
}

function modal(title: string, content: string) {
  pause()
  text('title', title)
  el('dialogContent').innerHTML = content
  dialog.showModal()
}
const p = (key: string) => '<p>' + t(key) + '</p>'
function explain(action: Action) {
  const opt = sim.candidates.find((c) => c.action === action)!
  const percent = Math.round(sim.brakeProbability * 100)
  const reason = opt.reason === 'gap' ? 'gapReason' : opt.reason
  const entry = (title: string, value: string) =>
    '<span>' + title + '<b class="mono">' + value + '</b></span>'
  const detail = reason
    ? p(reason)
    : '<div class="formula">' +
      entry(t('normal'), 100 - percent + '% × ' + opt.cruiseReward.toFixed(2)) +
      entry(t('brake'), percent + '% × ' + opt.brakeReward.toFixed(2)) +
      entry('EV', opt.score.toFixed(2)) +
      '</div>'
  modal(
    t(action) + ' · ' + sim.events.at(-1)!.time.toFixed(1) + ' s',
    detail + p('model') + p(policy + 'Text') + p('assumption'),
  )
}
function expand() {
  const large = el('viewer').classList.toggle('expanded')
  button('expand').innerHTML = icon(large ? 'shrink' : 'expand')
  button('expand').setAttribute('aria-pressed', String(large))
  document
    .querySelectorAll<HTMLElement>('header,.tools,.analysis,.logs,.telemetry,footer')
    .forEach((n) => (n.inert = large))
}
function exportLog() {
  const lines = ['scenario,seed,policy,time_s,action,speed_kmh,front_gap_m,expected_reward']
  for (const e of sim.events)
    lines.push(
      [
        scenario,
        seed,
        policy,
        e.time,
        e.action,
        e.speed * 3.6,
        Number.isFinite(e.gap) ? e.gap : '',
        e.score,
      ].join(','),
    )
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }))
  a.download = ['lanelab', scenario, seed, policy, 'decisions.csv'].join('-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

document.querySelectorAll<HTMLElement>('[data-icon]').forEach((n) => (n.innerHTML = icon(n.dataset.icon!)))
button('drive').onclick = () => tab(false)
button('compare').onclick = () => tab(true)
button('play').onclick = toggle
button('step').onclick = () => jump((Math.floor(sim.time * 2) + 1) / 2)
button('reset').onclick = () => jump(0)
button('expand').onclick = expand
button('download').onclick = exportLog
button('help').onclick = () =>
  modal(t('help'), ['controls', 'reading', 'preview', 'method', 'caution'].map(p).join(''))
button('choice').onclick = button('explain').onclick = () => explain(sim.action)
button('risk').onclick = () => modal(t('prob'), p('assumption') + p('model') + p('evText'))
button('close').onclick = () => dialog.close()
dialog.onclick = (e) => {
  const r = dialog.getBoundingClientRect()
  if (
    e.target === dialog &&
    (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
  )
    dialog.close()
}
button('shuffle').onclick = () => {
  seed = ((comparing ? (comparisonSeed ?? seed) : seed) + 1 + Math.floor(Math.random() * 9999)) % 10000
  reload()
}
for (const pol of ['ev', 'rule'] as const)
  button(pol).onclick = () => {
    if (policy !== pol) {
      policy = pol
      reload(true)
    }
  }
mode.onchange = () => {
  if (comparing && comparisonSeed !== undefined) seed = comparisonSeed
  scenario = mode.value as Scenario
  reload()
}
seedField.oninput = sizeSeed
seedField.onchange = () => {
  if (seedField.value === '' || !seedField.validity.valid) {
    seedField.value = String(comparing ? (comparisonSeed ?? seed) : seed)
    sizeSeed()
    return
  }
  seed = seedField.valueAsNumber
  reload()
}
seedField.onkeydown = (e) => {
  if (e.key === 'Enter') seedField.blur()
}
seek.oninput = () => jump(seek.valueAsNumber)
chart.onclick = (e) => jump(chartTime(chart, e.clientX))
el('events').onclick = (e) => {
  const row = (e.target as Element).closest<HTMLElement>('[data-event-time]')
  if (row) jump(Number(row.dataset.eventTime))
}
language.onchange = updateLanguage
document.addEventListener('visibilitychange', () => {
  if (document.hidden && running) pause()
})
window.addEventListener('keydown', (e) => {
  if (dialog.open || comparing) return
  if (e.key === 'Escape' && el('viewer').classList.contains('expanded')) expand()
  if (e.code === 'Space' && !(e.target as HTMLElement).closest('select,input,button') && !e.repeat) {
    e.preventDefault()
    toggle()
  }
})
setupComparison((nextSeed, nextPolicy) => {
  comparisonSeed ??= seed
  seed = nextSeed
  policy = nextPolicy
  tab(false)
  reload(true)
  window.scrollTo(0, 0)
})
updateLanguage()
new ResizeObserver(() => {
  if (!comparing) render()
}).observe(road)
new ResizeObserver(() => {
  if (!comparing) drawChart(chart, trace, sim)
}).observe(chart)

import { lang, t } from './i18n.ts'
import { average, pair, toCSV, type Metrics, type Pair } from './experiments.ts'
import type { Scenario, Policy } from './engine.ts'

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const policies = ['ev', 'rule'] as const
const text = (ko: string, ja: string, en: string) => ({ ko, ja, en })[lang]

interface Experiment {
  scenario: Scenario
  seed: number
  rows: Pair[]
  total: number
}
let current: Experiment | undefined

interface Measure {
  key: keyof Metrics
  label: string
  unit: string
  decimals: number
  max?: number
}

function bars(rows: Pair[]) {
  const metrics: Measure[] = [
    { key: 'collision', label: t('rateCrash'), unit: '%', decimals: 0, max: 100 },
    { key: 'speed', label: t('avg'), unit: 'km/h', decimals: 1, max: 100 },
    { key: 'distance', label: t('distance'), unit: 'm', decimals: 1 },
    { key: 'hardBrakes', label: t('hardBrakes'), unit: '', decimals: 2 },
    { key: 'changes', label: t('changes'), unit: '', decimals: 2 },
    { key: 'elapsed', label: t('elapsed'), unit: 's', decimals: 2, max: 60 },
  ]
  const results = { ev: average(rows, 'ev'), rule: average(rows, 'rule') }
  const legend = policies.map((p) => `<span class="cmp-${p}"><i></i>${t(p)}</span>`).join('')
  const panels = metrics
    .map(({ key, label, unit, decimals, max }) => {
      const values = policies.map((p) => results[p][key] * (key === 'collision' ? 100 : 1))
      const ceiling = max ?? Math.max(1, ...values)
      const tracks = policies
        .map((p, i) => {
          const val = values[i]
          const width = Math.min(100, (val / ceiling) * 100)
          return `<div class="cmp-line cmp-${p}" title="${t(p)}">
        <span class="cmp-track"><i style="width:${width}%"></i></span>
        <b class="mono" aria-label="${t(p)} ${val.toFixed(decimals)} ${unit}">${val.toFixed(decimals)}</b>
      </div>`
        })
        .join('')
      return `<div class="cmp-metric"><h3>${label}<small>${unit}</small></h3>${tracks}</div>`
    })
    .join('')
  get('bars').innerHTML = `<div class="cmp-key">${legend}</div><div class="cmp-charts">${panels}</div>`
}

function report(rows: Pair[]) {
  const headings = [
    t('seed'),
    text('정책', '方策', 'Policy'),
    t('avg') + ' · km/h',
    t('distance') + ' · m',
    t('changes'),
    t('hardBrakes'),
    t('elapsed') + ' · s',
    text('결과', '結果', 'Result'),
  ]
  const head = headings.map((label) => `<th scope="col">${label}</th>`).join('')
  const body = rows
    .map((row) => {
      const lines = policies
        .map((p) => {
          const m = row[p]
          const replay = `${t('seed')} ${row.seed} · ${t(p)} · ${text('다시 보기', '再生', 'Replay')}`
          return `<tr data-seed="${row.seed}" data-policy="${p}">
        <td>${row.seed}</td>
        <td><button class="cmp-${p}" title="${replay}" aria-label="${replay}">
           <svg width="10" height="11" viewBox="0 0 10 12" fill="currentColor" aria-hidden="true"><path d="M1 1L9 6L1 11Z"/></svg>
           ${t(p)}</button></td>
        <td>${m.speed.toFixed(1)}</td><td>${m.distance.toFixed(1)}</td>
        <td>${m.changes}</td><td>${m.hardBrakes}</td>
        <td>${m.elapsed.toFixed(2)}</td>
        <td class="${m.collision ? 'cmp-hit' : ''}">${m.collision ? t('collision') : text('완주', '完走', 'Finished')}</td>
      </tr>`
        })
        .join('')
      return `<tbody>${lines}</tbody>`
    })
    .join('')
  get('rows').innerHTML = `<table aria-label="${t('reports')}"><thead><tr>${head}</tr></thead>${body}</table>`
}

function status(job: Experiment) {
  const { scenario, seed, rows, total } = job
  const complete = rows.length === total
  const bar = get<HTMLProgressElement>('progress')
  bar.max = total
  bar.value = rows.length
  bar.hidden = complete
  bar.setAttribute('aria-label', t('compare'))
  for (const id of ['csv', 'run', 'count'])
    get<HTMLButtonElement | HTMLSelectElement>(id).disabled = !complete
  const count = complete ? total : `${rows.length} / ${total}`
  const summary = text(
    `정책별 ${count}회`,
    `各方策 ${count} 回`,
    `${count} run${total === 1 ? '' : 's'} per policy`,
  )
  const suffix = complete ? '' : ' · ' + text('계산 중…', '計算中…', 'Computing…')
  const last = (seed + total - 1) >>> 0
  const range =
    total === 1 ? seed : `${seed} – ${last}` + (last < seed ? text(' (순환)', ' (折り返し)', ' (wrap)') : '')
  get('batchText').textContent = `${t(scenario)} · ${t('seed')} ${range} · ${summary}${suffix}`
}

function display(job: Experiment) {
  status(job)
  if (job.rows.length === job.total) {
    bars(job.rows)
    report(job.rows)
  }
}

function run(scenario: Scenario, seed: number, total: number) {
  const job: Experiment = { scenario, seed, total, rows: [] }
  current = job
  get('bars').replaceChildren()
  get('rows').replaceChildren()
  get('rows').scrollTop = 0
  // Yield between short batches. Replacing current cancels stale callbacks.
  function compute() {
    if (current !== job) return
    const until = performance.now() + 12
    do {
      job.rows.push(pair(scenario, (seed + job.rows.length) >>> 0))
    } while (job.rows.length < total && performance.now() < until)
    display(job)
    if (job.rows.length < total) window.setTimeout(compute, 0)
  }
  compute()
}

export function showComparison(scenario: Scenario, seed: number): void {
  if (current && current.scenario === scenario && current.seed === seed) display(current)
  else run(scenario, seed, Number(get<HTMLSelectElement>('count').value))
}

export function setupComparison(replay: (seed: number, policy: Policy) => void): void {
  get('run').addEventListener('click', () => {
    if (current) run(current.scenario, current.seed, Number(get<HTMLSelectElement>('count').value))
  })
  get('csv').addEventListener('click', () => {
    if (!current || current.rows.length !== current.total) return
    const { scenario, seed, rows } = current
    const blob = new Blob([toCSV(scenario, rows)], { type: 'text/csv;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `lanelab-${scenario}-${seed}-${rows.length}-pairs.csv`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  })
  get('rows').addEventListener('click', (event) => {
    const row = event.target instanceof Element && event.target.closest<HTMLTableRowElement>('tr[data-seed]')
    if (row) replay(Number(row.dataset.seed), row.dataset.policy as Policy)
  })
}

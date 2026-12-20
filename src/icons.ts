// 24 × 24 line symbols inherited from the surrounding control.
const art: Record<string, string> = {
  wheel:
    '<circle cx="12" cy="12" r="9.3"/><path d="M3 10q9-5 18 0m-18 1q8 1 8 10m10-10q-8 1-8 10"/><circle cx="12" cy="12" r="1.5"/>',
  road: '<path d="M3 21 8 3m8 0 5 18M12 4v3m0 4v2m0 4v4"/>',
  compare: '<path d="M3 20h18M6 16V9m6 7V4m6 12V7"/>',
  globe: '<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.4" ry="9.5"/><path d="M3 12h18"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  help: '<circle cx="12" cy="12" r="9.25"/><path d="M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 2.6m0 3h.01"/>',
  info: '<circle cx="12" cy="12" r="9.25"/><path d="M12 11v5m0-9h.01"/>',
  shuffle: '<path d="M3 6h2c6 0 6 12 12 12h4m-3-3 3 3-3 3M3 18h2q2 0 4-3m4-6q2-3 4-3h4m-3-3 3 3-3 3"/>',
  expand: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/>',
  shrink: '<path d="M4 8h4V4m12 4h-4V4M4 16h4v4m12-4h-4v4"/>',
  play: '<path d="M6.5 4.6Q6.5 3.1 8 4l12 7.2q1.2.8 0 1.6L8 20q-1.5.9-1.5-.6z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="4"/>',
  step: '<path d="m5 5 10 7-10 7zM19 5v14"/>',
  reset: '<path d="M3 4v6h6M3 10a9 9 0 1 1 1.5 8"/>',
  brain:
    '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 2v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3M9 19v3m6-3v3M10 10h4v4h-4z"/>',
  pulse: '<path d="M2 12h5l3-9 4 18 3-9h5"/>',
  history: '<path d="M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v5l3 2"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  list: '<path d="M4 6h.1M4 12h.1M4 18h.1M9 6h11M9 12h11M9 18h11"/>',
  close: '<path d="M5 5l14 14M19 5 5 19"/>',
  keep: '<path d="M12 21V3m-7 7 7-7 7 7"/>',
  left: '<path d="M18 21v-6q0-7-7-7H4m5-5L4 8l5 5"/>',
  right: '<path d="M6 21v-6q0-7 7-7h7m-5-5 5 5-5 5"/>',
  slow: '<path d="m5 6 7 6 7-6M5 13l7 6 7-6"/>',
  stop: '<path d="M8 2.5h8L21.5 8v8L16 21.5H8L2.5 16V8zM12 7v6m0 4h.01"/>',
  brake:
    '<circle cx="12" cy="12" r="7"/><path d="M4 5a11 11 0 0 0 0 14m16-14a11 11 0 0 1 0 14M12 8v5m0 2.8v.1"/>',
}
export function icon(name: string) {
  return (
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    art[name] +
    '</svg>'
  )
}

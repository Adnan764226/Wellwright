import { esc, hideTip, monthName, showTip } from './util'

export interface Series { name: string; color: string; values: (number | null)[]; dash?: boolean; dots?: boolean }
export interface ChartSpec {
  label: string
  months: string[]
  lines: Series[]
  band?: { name: string; color: string; low: (number | null)[]; high: (number | null)[] }
  fmt: (v: number) => string
  /** vertical marks with a short name */
  marks?: { month: string; text: string }[]
  zero?: boolean
  max?: number
  height?: number
}
function ticks(lo: number, hi: number, n: number) {
  const raw = (hi - lo) / n || 1
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw)!
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v)
  return out
}

export function drawChart(host: HTMLElement, c: ChartSpec) {
  const W = Math.max(280, host.clientWidth)
  const H = c.height ?? 260
  const all = [...c.lines.flatMap((l) => l.values), ...(c.band ? [...c.band.low, ...c.band.high] : [])].filter((v): v is number => v !== null)
  let lo = Math.min(0, ...all)
  let hi = c.max ?? Math.max(...all, 1e-9)
  if (c.max === undefined) hi += (hi - lo) * 0.06
  const ys = ticks(lo, hi, H < 200 ? 3 : 4)
  if (ys[0] > lo) lo -= (hi - lo) * 0.04
  const left = Math.max(...ys.map((v) => c.fmt(v).length)) * 7 + 12
  const [top, right, bottom] = [c.marks?.length ? 34 : 10, 10, 24]
  const n = c.months.length
  const x = (i: number) => left + ((W - left - right) * i) / Math.max(1, n - 1)
  const y = (v: number) => top + ((H - top - bottom) * (hi - v)) / (hi - lo)
  const path = (vs: (number | null)[]) => {
    let d = ''
    vs.forEach((v, i) => { if (v !== null) d += `${i && vs[i - 1] !== null ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}` })
    return d
  }
  const years = c.months.map((m, i) => ({ m, i })).filter((d) => d.m.endsWith('-01'))
  const every = Math.ceil(years.length / Math.max(2, Math.floor((W - left) / 58)))
  let s = ys.map((v) => `<line class="grid${v === 0 ? ' base' : ''}" x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}"/><text x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${esc(c.fmt(v))}</text>`).join('')
  s += years.filter((_, k) => k % every === 0).map((d) => `<text x="${x(d.i)}" y="${H - 6}" text-anchor="middle">${d.m.slice(0, 4)}</text>`).join('')
  if (c.band) {
    const idx = c.band.low.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0)
    if (idx.length) s += `<path fill="${c.band.color}" class="band" d="M${idx.map((i) => `${x(i).toFixed(1)} ${y(Math.min(hi, c.band!.high[i]!)).toFixed(1)}`).join('L')}L${idx.reverse().map((i) => `${x(i).toFixed(1)} ${y(c.band!.low[i]!).toFixed(1)}`).join('L')}Z"/>`
  }
  s += c.lines.map((l) => `<path class="line" stroke="${l.color}" ${l.dash ? 'stroke-dasharray="2 5"' : ''} d="${path(l.values)}"/>` + (l.dots ? l.values.map((v, i) => (v === null ? '' : `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${l.color}" class="dot"/>`)).join('') : '')).join('')
  let lastEnd = -Infinity
  let row = 0
  for (const m of (c.marks ?? []).map((m) => ({ ...m, i: c.months.indexOf(m.month) })).filter((m) => m.i >= 0).sort((a, b) => a.i - b.i)) {
    const w = m.text.length * 6.6
    const flip = x(m.i) + w + 8 > W - right
    const from = flip ? x(m.i) - w : x(m.i)
    row = from < lastEnd + 8 ? 1 - row : 0
    lastEnd = Math.max(lastEnd, from + w)
    s += `<line class="mark" x1="${x(m.i)}" x2="${x(m.i)}" y1="${row * 14 + 4}" y2="${H - bottom}"/><text class="marktext" x="${x(m.i) + (flip ? -5 : 5)}" y="${row * 14 + 12}" text-anchor="${flip ? 'end' : 'start'}">${esc(m.text)}</text>`
  }
  const keys = [...c.lines.map((l) => `<span><i class="key${l.dash ? ' dash' : ''}" style="--c:${l.color}"></i>${esc(l.name)}</span>`), ...(c.band ? [`<span><i class="key area" style="--c:${c.band.color}"></i>${esc(c.band.name)}</span>`] : [])]
  host.innerHTML = `${keys.length > 1 ? `<div class="legend">${keys.join('')}</div>` : ''}<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(c.label)}">${s}<line class="cross" y1="${top}" y2="${H - bottom}" visibility="hidden"/></svg>`
  const svg = host.querySelector('svg')!
  const cross = svg.querySelector('.cross')!
  svg.onpointermove = (e) => {
    const b = svg.getBoundingClientRect()
    const i = Math.max(0, Math.min(n - 1, Math.round(((((e.clientX - b.left) * W) / b.width - left) / (W - left - right)) * (n - 1))))
    cross.setAttribute('x1', String(x(i)))
    cross.setAttribute('x2', String(x(i)))
    cross.setAttribute('visibility', 'visible')
    const rows = c.lines.filter((l) => l.values[i] !== null).map((l) => `<div><i class="key" style="--c:${l.color}"></i>${esc(l.name)} <b>${esc(c.fmt(l.values[i]!))}</b></div>`)
    if (c.band && c.band.low[i] !== null) rows.push(`<div><i class="key area" style="--c:${c.band.color}"></i>${esc(c.fmt(c.band.low[i]!))} to ${esc(c.fmt(c.band.high[i]!))}</div>`)
    showTip(`<strong>${monthName(c.months[i])}</strong>${rows.join('') || '<div>No record</div>'}`, e.clientX, e.clientY)
  }
  svg.onpointerleave = () => (cross.setAttribute('visibility', 'hidden'), hideTip())
}

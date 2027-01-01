import type { Month, Well } from './data'
import type { Life } from './economics'
import { findResets, producing } from './forecast'
import { median } from './random'

export interface Warning {
  kind: 'loss' | 'drop' | 'water' | 'shutdown' | 'reset' | 'data'
  level: 'act' | 'watch' | 'note'
  title: string
  evidence: string
}
const pct = (x: number) => `${Math.round(x * 100)}%`
const name = (t: string) => new Date(t + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const vol = (x: number) => Math.round(x * 6.2898).toLocaleString('en-US')

export function findWarnings(well: Well, months: Month[], life: Life | null): Warning[] {
  const out: Warning[] = []
  const ps = producing(months)
  const n = ps.length
  if (life?.status === 'losing-now') out.push({ kind: 'loss', level: 'act', title: 'Losing money now', evidence: 'At these prices and costs, the forecast shows a loss from the first month.' })
  else if (life?.status === 'dated' && life.monthsLeft.mid <= 12)
    out.push({ kind: 'loss', level: 'act', title: 'Close to the end of its paying life', evidence: `Middle forecast: ${Math.round(life.monthsLeft.mid)} more paying months, ending ${name(life.mid!)}.` })

  if (n >= 6) {
    const now = median(ps.slice(-2).map((m) => m.oilRate))
    const before = median(ps.slice(-6, -2).map((m) => m.oilRate))
    if (now < 0.7 * before)
      out.push({ kind: 'drop', level: 'act', title: 'Sudden drop in oil', evidence: `Down ${pct(1 - now / before)}: from ${vol(before)} to ${vol(now)} barrels per producing day, comparing the last two months with the four before.` })
    const last = ps[n - 1]
    const ago = ps[Math.max(0, n - 7)]
    const rise = last.waterCut - ago.waterCut
    if (rise >= 0.1) out.push({ kind: 'water', level: 'watch', title: 'Water share rising fast', evidence: `Water rose from ${pct(ago.waterCut)} of the liquid in ${name(ago.t)} to ${pct(last.waterCut)} in ${name(last.t)}.` })
    else if (last.waterCut >= 0.9) out.push({ kind: 'water', level: 'watch', title: 'Mostly water', evidence: `${pct(last.waterCut)} of the liquid is water: about ${Math.round(last.waterCut / (1 - last.waterCut))} barrels of water for every barrel of oil.` })
  }

  const recent = months.slice(-3)
  const rec = recent.reduce((a, m) => a + m.recorded, 0)
  const up = recent.reduce((a, m) => a + m.uptime * m.recorded, 0) / rec
  if (n && up < 0.7) out.push({ kind: 'shutdown', level: up < 0.4 ? 'act' : 'watch', title: 'Shut down for long spells', evidence: `Ran ${pct(up)} of the recorded time from ${name(recent[0].t)} to ${name(recent[recent.length - 1].t)}.` })

  for (const i of findResets(ps)) {
    const b = median(ps.slice(i - 3, i).map((m) => m.oilRate))
    out.push({ kind: 'reset', level: 'note', title: `Output jumped in ${name(ps[i].t)}`, evidence: `From ${vol(b)} to ${vol(ps[i].oilRate)} barrels per producing day; water share went from ${pct(ps[i - 1].waterCut)} to ${pct(ps[i].waterCut)}. This often follows a well repair or a new zone. The data does not say which.` })
  }
  const bad = well.days.filter((d) => d.flags.length).length
  if (bad) out.push({ kind: 'data', level: 'note', title: `${bad} suspect ${bad === 1 ? 'row' : 'rows'} in the data`, evidence: 'Kept as they were and listed under "Suspect rows".' })
  return out
}

/** Higher needs attention sooner. */
export function urgency(ws: Warning[], life: Life | null): number {
  const s = ws.reduce((a, w) => a + (w.level === 'act' ? 10 : w.level === 'watch' ? 3 : 0), 0)
  return s + (life ? 5 / (1 + life.monthsLeft.mid / 12) : 0)
}

/** Forecast from a past date using only earlier data, then compare with what the well really did. */
import type { Month } from './data'
import { forecast, MODEL_ERROR, producing, type Forecast } from './forecast'
import { mean, quantile } from './random'

export interface Check {
  cutoff: string
  forecast: Forecast
  actual: Month[]
  /** totals over the checked months, Sm3 */
  total: { actual: number; low: number; mid: number; high: number; flat: number }
  /** signed error of the middle forecast, share of actual */
  miss: number
  flatMiss: number
  inside: boolean
}

export function backtest(all: Month[], cutoff: string, horizon: number, seed = 1, modelError = MODEL_ERROR): Check | { error: string } {
  const past = all.filter((m) => m.t < cutoff)
  const actual = all.filter((m) => m.t >= cutoff).slice(0, horizon)
  if (!actual.length) return { error: 'There is nothing after this date to compare with.' }
  const f = forecast(past, horizon, seed, modelError)
  if ('error' in f) return f
  // compare only months that have a record
  const have = new Set(actual.map((m) => m.t))
  const idx = f.months.map((t, i) => (have.has(t) ? i : -1)).filter((i) => i >= 0)
  if (!idx.length) return { error: 'There is nothing after this date to compare with.' }
  const totals = f.paths.oil.map((p) => idx.reduce((a, i) => a + p[i], 0))
  const real = actual.filter((m) => f.months.includes(m.t)).reduce((a, m) => a + m.oil, 0)
  const recent = past.slice(-3)
  const flat = mean(recent.map((m) => m.oil)) * idx.length
  const total = { actual: real, low: quantile(totals, 0.1), mid: quantile(totals, 0.5), high: quantile(totals, 0.9), flat }
  return { cutoff, forecast: f, actual, total, miss: (total.mid - real) / real, flatMiss: (flat - real) / real, inside: real >= total.low && real <= total.high }
}

export interface Score {
  well: string
  checks: { cutoff: string; miss: number; flatMiss: number; inside: boolean }[]
}
/** Every third month from month 12 on, wherever a full 12 months of outcome exists. */
export function scoreWell(name: string, all: Month[], horizon = 12, modelError = MODEL_ERROR): Score {
  const ps = producing(all)
  const checks: Score['checks'] = []
  if (ps.length >= 12) {
    const start = all.findIndex((m) => m.t === ps[11].t) + 1
    const lastOil = all.findLastIndex((m) => m.oil > 0)
    for (let i = start; i + horizon - 1 <= lastOil; i += 3) {
      const c = backtest(all, all[i].t, horizon, 1, modelError)
      if (!('error' in c)) checks.push({ cutoff: c.cutoff, miss: c.miss, flatMiss: c.flatMiss, inside: c.inside })
    }
  }
  return { well: name, checks }
}

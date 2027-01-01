import { BBL_PER_SM3, SCF_PER_SM3 } from './data'
import type { Forecast } from './forecast'
import { quantile } from './random'

export interface Costs {
  /** $ per barrel */
  oilPrice: number
  /** $ per thousand cubic feet */
  gasPrice: number
  /** $ per month to keep the well running at all */
  fixed: number
  /** $ per barrel of oil lifted */
  lifting: number
  /** $ per barrel of water handled */
  water: number
  /** share of revenue paid away, 0..1 */
  royalty: number
}
/** Illustrative starting values, not real costs for any field. */
export const DEFAULT_COSTS: Costs = { oilPrice: 70, gasPrice: 3, fixed: 700_000, lifting: 6, water: 0.3, royalty: 0.1 }

/** Profit for one month, volumes in Sm3. */
export function monthlyProfit(oil: number, gas: number, water: number, c: Costs): number {
  const bbl = oil * BBL_PER_SM3
  return (bbl * c.oilPrice + ((gas * SCF_PER_SM3) / 1000) * c.gasPrice) * (1 - c.royalty) - bbl * c.lifting - water * BBL_PER_SM3 * c.water - c.fixed
}

export interface Life {
  status: 'losing-now' | 'dated' | 'beyond'
  /** month the well stops paying for itself; null means beyond the forecast */
  low: string | null
  mid: string | null
  high: string | null
  /** months of profitable life, capped at the forecast length */
  monthsLeft: { low: number; mid: number; high: number }
  profit: { low: number[]; mid: number[]; high: number[] }
  /** total profit until the well stops paying, undiscounted $ */
  value: { low: number; mid: number; high: number }
}

/** A well stops paying at the first of three losing months in a row. */
export function endOfProfit(f: Forecast, c: Costs): Life {
  const H = f.months.length
  const N = f.paths.oil.length
  const ends = new Float64Array(N)
  const values = new Float64Array(N)
  const net = f.paths.oil.map((o, p) => {
    const w = f.paths.water[p]
    const row = new Float64Array(H)
    let end = H
    let run = 0
    for (let i = 0; i < H; i++) {
      row[i] = monthlyProfit(o[i], o[i] * f.gasPerOil, w[i], c)
      run = row[i] < 0 ? run + 1 : 0
      if (run === 3 && end === H) end = i - 2
    }
    ends[p] = end
    for (let i = 0; i < end; i++) values[p] += row[i]
    return row
  })
  const q = (a: ArrayLike<number>) => ({ low: quantile(a, 0.1), mid: quantile(a, 0.5), high: quantile(a, 0.9) })
  const e = q(ends)
  const at = (n: number) => (Math.round(n) >= H ? null : f.months[Math.round(n)])
  const profit = { low: [] as number[], mid: [] as number[], high: [] as number[] }
  const col = new Float64Array(N)
  for (let i = 0; i < H; i++) {
    for (let p = 0; p < N; p++) col[p] = net[p][i]
    const b = q(col)
    profit.low.push(b.low), profit.mid.push(b.mid), profit.high.push(b.high)
  }
  return {
    status: e.mid < 1 ? 'losing-now' : e.mid >= H ? 'beyond' : 'dated',
    low: at(e.low), mid: at(e.mid), high: at(e.high),
    monthsLeft: e, profit, value: q(values),
  }
}

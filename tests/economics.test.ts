import { describe, expect, it } from 'vitest'
import { DEFAULT_COSTS, endOfProfit, monthlyProfit } from '../src/engine/economics'
import { forecast, type Forecast } from '../src/engine/forecast'
import { findWarnings, urgency } from '../src/engine/warnings'
import type { Well } from '../src/engine/data'
import { decline, months } from './helpers'

const f = forecast(months(decline(24, 300, 0.03), { cut: 0.5 }), 360) as Forecast
const well: Well = { name: 'x', cadence: 'daily', days: [] }

describe('economics', () => {
  it('matches a hand-worked month', () => {
    // 1000 Sm3 oil = 6289.8 bbl. (6289.8*70 + 3531.47*3)*0.9 - 6289.8*6 - 12579.6*0.3 - 100000
    const p = monthlyProfit(1000, 100_000, 2000, { oilPrice: 70, gasPrice: 3, fixed: 100_000, lifting: 6, water: 0.3, royalty: 0.1 })
    expect(p).toBeCloseTo(396257.4 + 9534.97 - 37738.8 - 3773.88 - 100000, 0)
  })
  it('a higher oil price never shortens the life', () => {
    let prev = -1
    for (const oilPrice of [20, 40, 60, 80, 120]) {
      const l = endOfProfit(f, { ...DEFAULT_COSTS, oilPrice })
      expect(l.monthsLeft.mid).toBeGreaterThanOrEqual(prev)
      expect(l.monthsLeft.low).toBeLessThanOrEqual(l.monthsLeft.high)
      prev = l.monthsLeft.mid
    }
  })
  it('finds the month a clean decline stops paying', () => {
    const g = forecast(months(decline(24, 300, 0.03)), 120) as Forecast
    const c = { oilPrice: 50, gasPrice: 0, fixed: 1_000_000, lifting: 0, water: 0, royalty: 0 }
    // break-even rate = 1e6 / (50 * 6.2898 * 30.4) = 104.6 Sm3/d; ln(300/104.6)/0.03 = 35.1 months from start, 11 to 12 after month 24
    expect(Math.abs(endOfProfit(g, c).monthsLeft.mid - 11.5)).toBeLessThanOrEqual(1.5)
  })
  it('says so when already losing or still paying at the limit', () => {
    const lose = endOfProfit(f, { ...DEFAULT_COSTS, fixed: 1e8 })
    expect(lose.status).toBe('losing-now')
    const beyond = endOfProfit(f, { ...DEFAULT_COSTS, fixed: 0, water: 0 })
    expect([beyond.status, beyond.mid]).toEqual(['beyond', null])
  })
})

describe('warnings', () => {
  const kinds = (m: ReturnType<typeof months>) => findWarnings(well, m, null).map((w) => w.kind)
  it('stays quiet on a smooth decline', () => expect(kinds(months(decline(24, 300, 0.03), { cut: 0.3 }))).toEqual([]))
  it('catches a drop', () => expect(kinds(months([300, 295, 290, 285, 280, 275, 150, 145]))).toContain('drop'))
  it('catches rising water and gives the numbers', () => {
    const m = months(decline(8, 300, 0.01), { cut: [0.3, 0.3, 0.32, 0.36, 0.4, 0.45, 0.5, 0.55] })
    expect(findWarnings(well, m, null).find((w) => w.kind === 'water')!.evidence).toBe('Water rose from 30% of the liquid in Feb 2010 to 55% in Aug 2010.')
  })
  it('catches shutdowns', () => expect(kinds(months(decline(8, 300, 0.01), { uptime: [1, 1, 1, 1, 1, 0.3, 0, 0.5] }))).toContain('shutdown'))
  it('ranks a losing well above a healthy one', () => {
    const lose = endOfProfit(f, { ...DEFAULT_COSTS, fixed: 1e8 })
    const fine = endOfProfit(f, { ...DEFAULT_COSTS, fixed: 0 })
    const m = months(decline(24, 300, 0.03))
    expect(urgency(findWarnings(well, m, lose), lose)).toBeGreaterThan(urgency(findWarnings(well, m, fine), fine))
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { backtest, scoreWell, type Check } from '../src/engine/backtest'
import { isProducer, parseCsv, parseProduction, toMonthly } from '../src/engine/data'
import { decline, months } from './helpers'

describe('past-date check', () => {
  it('cannot see past the cutoff', () => {
    const a = months(decline(40, 500, 0.03))
    const b = a.map((m) => (m.t >= '2012-01' ? { ...m, oil: m.oil * 9, oilRate: m.oilRate * 9, water: 1e6 } : m))
    const [x, y] = [a, b].map((m) => backtest(m, '2012-01', 12) as Check)
    expect(x.forecast.oil).toEqual(y.forecast.oil)
    expect(x.total.actual).not.toEqual(y.total.actual)
  })
  it('scores a perfect decline near zero and beats the flat guess', () => {
    const c = backtest(months(decline(40, 500, 0.03)), '2012-01', 12) as Check
    expect(Math.abs(c.miss)).toBeLessThan(0.02)
    expect(Math.abs(c.flatMiss)).toBeGreaterThan(0.1)
    expect(c.inside).toBe(true)
  })
  it('explains when there is nothing to compare', () => {
    expect(backtest(months(decline(20, 500, 0.03)), '2030-01', 12)).toHaveProperty('error')
    expect(backtest(months(decline(20, 500, 0.03)), '2010-03', 12)).toHaveProperty('error')
  })
})

it('scores the real wells (printed, not tuned)', () => {
  const p = parseProduction(parseCsv(readFileSync('src/data/volve.csv', 'utf8')), 'sm3', 'europe')
  const rows = p.wells.map((w) => [w.name, toMonthly(w)] as const).filter(([, m]) => isProducer(m)).map(([n, m]) => scoreWell(n, m))
  const med = (x: number[]) => x.map(Math.abs).sort((a, b) => a - b)[x.length >> 1]
  const all = rows.flatMap((r) => r.checks)
  for (const r of [...rows, { well: 'ALL', checks: all }])
    if (r.checks.length)
      console.log(r.well.padEnd(12), 'checks', r.checks.length, 'typical error', (med(r.checks.map((c) => c.miss)) * 100).toFixed(0) + '%', 'flat', (med(r.checks.map((c) => c.flatMiss)) * 100).toFixed(0) + '%', 'inside', r.checks.filter((c) => c.inside).length, 'beats flat', r.checks.filter((c) => Math.abs(c.miss) < Math.abs(c.flatMiss)).length)
    else console.log(r.well, 'too short to score')
  expect(all.length).toBeGreaterThan(30)
})

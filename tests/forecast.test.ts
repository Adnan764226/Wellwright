import { describe, expect, it } from 'vitest'
import { forecast, type Forecast } from '../src/engine/forecast'
import { daysIn } from '../src/engine/data'
import { decline, months } from './helpers'

const ok = (f: ReturnType<typeof forecast>) => {
  if ('error' in f) throw new Error(f.error)
  return f as Forecast
}
const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

describe('forecast', () => {
  for (const [label, D, b] of [['exponential', 0.03, 0], ['hyperbolic', 0.08, 0.5]] as const)
    it(`recovers a known ${label} decline within 5%`, () => {
      const truth = decline(48, 500, D, b)
      const f = ok(forecast(months(truth.slice(0, 24)), 24))
      const real = total(truth.slice(24).map((r, i) => r * daysIn(f.months[i])))
      expect(Math.abs(total(f.oil.mid) / real - 1)).toBeLessThan(0.05)
    })
  it('orders low, middle and high, and widens with time', () => {
    const f = ok(forecast(months(decline(30, 500, 0.03).map((r, i) => r * (1 + 0.1 * Math.sin(i * 2)))), 36))
    f.months.forEach((_, i) => {
      expect(f.oil.low[i]).toBeLessThanOrEqual(f.oil.mid[i])
      expect(f.oil.mid[i]).toBeLessThanOrEqual(f.oil.high[i])
    })
    const w = (i: number) => f.oil.high[i] / f.oil.low[i]
    expect(w(35)).toBeGreaterThan(w(0))
  })
  it('gives the same answer twice', () => {
    const m = months(decline(20, 300, 0.05))
    expect(ok(forecast(m, 12)).oil).toEqual(ok(forecast(m, 12)).oil)
  })
  it('fits only what follows a reset', () => {
    const f = ok(forecast(months([...decline(40, 1000, 0.08), ...decline(14, 400, 0.05)]), 12))
    expect(f.resetAt).toBe('2013-05')
    expect(f.fitStart >= '2013-05').toBe(true)
    expect(f.borrowedDecline).toBe(false)
    expect(f.oil.mid[0] / daysIn(f.months[0]) / (400 * Math.exp(-0.05 * 14))).toBeCloseTo(1, 1)
  })
  it('borrows the older decline just after a reset', () => {
    const f = ok(forecast(months([...decline(40, 1000, 0.08), 400, 390, 380]), 12))
    expect(f.borrowedDecline).toBe(true)
    expect(f.annualDecline).toBeGreaterThan(0.5)
  })
  it('refuses to forecast from too little history', () => {
    expect(forecast(months([5, 4, 3]), 12)).toEqual({ error: expect.stringMatching(/3 producing months/) })
    expect(forecast([], 12)).toEqual({ error: expect.stringMatching(/0 producing months/) })
  })
  it('forecasts rising water', () => {
    const cut = Array.from({ length: 24 }, (_, i) => 0.2 + i * 0.02)
    const f = ok(forecast(months(decline(24, 500, 0.03), { cut }), 24))
    const wc = (i: number) => f.water.mid[i] / (f.water.mid[i] + f.oil.mid[i])
    expect(wc(0)).toBeGreaterThan(0.6)
    expect(wc(23)).toBeGreaterThan(wc(0))
  })
  it('does not count shut-in months as decline', () => {
    const uptime = Array.from({ length: 24 }, (_, i) => (i === 10 ? 0 : i % 5 === 0 ? 0.4 : 1))
    const f = ok(forecast(months(decline(24, 500, 0.02), { uptime }), 12))
    expect(f.annualDecline).toBeCloseTo(1 - Math.exp(-0.24), 1)
  })
})

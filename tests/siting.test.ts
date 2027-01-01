import { describe, expect, it } from 'vitest'
import { EXAMPLES, exampleReservoir, gridFromPoints, parsePoints, type Point, type Reservoir } from '../src/engine/reservoir'
import { chooseWells, DEFAULT_PHYSICS as P, DEFAULT_SITE_COSTS as C, Field, oilInPlace, riskTest, scoreMap, startRate, wellValue } from '../src/engine/siting'
import { rng } from '../src/engine/random'

function flat(n: number, net: (k: number) => number = () => 20): Reservoir {
  const f = (v: number) => new Float64Array(n * n).fill(v)
  return { name: 't', madeUp: true, nx: n, ny: n, cell: 200, x0: 0, y0: 0, top: f(2000), net: Float64Array.from({ length: n * n }, (_, k) => net(k)), por: f(0.2), so: f(0.7), perm: f(200), known: f(1), active: new Uint8Array(n * n).fill(1), contact: null, points: [], existing: [] }
}
const value = (r: Reservoir, w: number[]) => new Field(r, C, P, w).total()

describe('sums worked by hand', () => {
  it('oil in place', () => expect(oilInPlace(flat(3), 0, 1.3)).toBeCloseTo((200 * 200 * 20 * 0.2 * 0.7) / 1.3))
  it('radial inflow', () => {
    // 100 mD * 10 m * 40 bar / (18.66 * 1 * 1.3 * (ln(500/0.108) - 0.75)) = 40000 / (24.258 * 7.690)
    expect(startRate(100, 10, P)).toBeCloseTo(214.4, 0)
    expect(startRate(1e5, 50, P)).toBe(P.maxRate)
    expect(startRate(100, 0, P)).toBe(0)
  })
  it('an empty spot loses exactly the drilling cost', () => expect(wellValue(0, 0, 2000, C)).toBe(-(C.drillBase + 2000 * C.drillMetre)))
  it('oil is conserved when wells overlap', () => {
    const r = flat(12)
    const f = new Field(r, C, P, [65, 66, 78])
    const got = f.results().reduce((a, w) => a + w.oil, 0)
    expect(got).toBeLessThan(f.mobile.reduce((a, b) => a + b, 0))
    const rev = new Field(r, C, P, [78, 66, 65]).results().reduce((a, w) => a + w.oil, 0)
    expect(got).toBeCloseTo(rev, 3)
  })
})

describe('choosing wells', () => {
  it('finds the one rich patch', () => {
    const r = flat(15, (k) => 5 + 40 * Math.exp(-(((k % 15) - 10) ** 2 + (Math.floor(k / 15) - 4) ** 2) / 6))
    expect(chooseWells(r, 1, C, P).picks).toEqual([4 * 15 + 10])
  })
  it('keeps the second well away from the first', () => {
    const { picks } = chooseWells(flat(15), 2, C, P)
    const d = Math.hypot((picks[0] % 15) - (picks[1] % 15), Math.floor(picks[0] / 15) - Math.floor(picks[1] / 15)) * 200
    expect(d).toBeGreaterThan(P.reach)
  })
  it('never picks a blocked spot', () => {
    const r = flat(15, (k) => (k % 15 > 7 ? 40 : 12))
    const blocked = Uint8Array.from({ length: 225 }, (_, k) => (k % 15 > 7 ? 1 : 0))
    for (const k of chooseWells(r, 3, C, P, blocked).picks) expect(k % 15).toBeLessThanOrEqual(7)
    expect(chooseWells(r, 3, C, P, new Uint8Array(225).fill(1))).toEqual({ picks: [], stopped: 'no-room' })
  })
  it('recommends nothing when nothing pays', () => expect(chooseWells(flat(10), 3, { ...C, oilPrice: 10 }, P)).toEqual({ picks: [], stopped: 'unprofitable' }))
  it('gets within 5% of an exhaustive search on small maps', () => {
    for (let s = 1; s <= 8; s++) {
      const q = rng(s)
      const bumps = Array.from({ length: 4 }, () => [q.next() * 9, q.next() * 9, 10 + 30 * q.next()])
      const r = flat(9, (k) => 4 + bumps.reduce((a, [x, y, h]) => a + h * Math.exp(-(((k % 9) - x) ** 2 + (Math.floor(k / 9) - y) ** 2) / 3), 0))
      let top = -Infinity
      for (let a = 0; a < 81; a++) for (let b = a + 1; b < 81; b++) top = Math.max(top, value(r, [a, b]))
      expect(value(r, chooseWells(r, 2, C, P).picks) / top).toBeGreaterThan(0.95)
    }
  })
  it('works on every example and beats an evenly spaced layout', () => {
    for (const e of EXAMPLES) {
      const r = exampleReservoir(e.id)
      const t = performance.now()
      const plan = chooseWells(r, 4, C, P)
      const ms = performance.now() - t
      const v = (w: number[]) => new Field(r, C, P, [...r.existing, ...w], new Set(r.existing)).total()
      const even = [18, 37].flatMap((j) => [18, 37].map((i) => j * r.nx + i))
      const risk = riskTest(r, plan.picks, C, P)
      console.log(e.id, plan.stopped, plan.picks.length, `${ms.toFixed(0)}ms`, `plan $${(v(plan.picks) / 1e6).toFixed(0)}M even $${(v(even) / 1e6).toFixed(0)}M`, risk.sites.map((s) => `${s.rate.toFixed(0)}/d ${(s.oil / 1e3).toFixed(0)}k $${(s.value.low / 1e6).toFixed(0)}..${(s.value.high / 1e6).toFixed(0)}M ${(s.chance * 100).toFixed(0)}% be${s.breakEven?.toFixed(0)}`).join(' | '))
      expect(plan.picks.length).toBeGreaterThan(0)
      expect(v(plan.picks)).toBeGreaterThan(v(even))
    }
  })
})

describe('risk', () => {
  const r = exampleReservoir('dome')
  const { picks } = chooseWells(r, 2, C, P)
  it('is ordered, repeatable and responds to price', () => {
    const a = riskTest(r, picks, C, P)
    expect(a).toEqual(riskTest(r, picks, C, P))
    for (const s of a.sites) expect(s.value.low <= s.value.mid && s.value.mid <= s.value.high).toBe(true)
    expect(riskTest(r, picks, { ...C, oilPrice: 30 }, P).chance).toBeLessThanOrEqual(a.chance)
  })
  it('is wider far from measured points', () => {
    const w = (known: number) => { const s = riskTest({ ...r, known: new Float64Array(r.top.length).fill(known) }, picks, C, P).sites[0]; return s.value.high - s.value.low }
    expect(w(0.1)).toBeGreaterThan(w(0.95))
  })
  it('handles an empty plan', () => expect(riskTest(r, [], C, P).sites).toEqual([]))
})

describe('uploaded points', () => {
  const p = (x: number, y: number, o: Partial<Point> = {}): Point => ({ x, y, top: 2000, net: 20, por: 0.2, so: 0.7, perm: 100, ...o })
  const sq = [p(0, 0), p(1000, 0), p(0, 1000), p(1000, 1000, { net: 40 })]
  it('honours the measured values', () => {
    const g = gridFromPoints(sq, null) as Reservoir
    const k = Math.floor((1000 - g.y0) / g.cell) * g.nx + Math.floor((1000 - g.x0) / g.cell)
    expect(g.net[k]).toBeGreaterThan(38)
    expect(scoreMap(g, [], C, P).some((v) => Number.isFinite(v))).toBe(true)
  })
  it('refuses points it cannot map, with the reason', () => {
    const e = (ps: Point[]) => (gridFromPoints(ps, null) as { error: string }).error
    expect(e([p(0, 0), p(1, 1), p(2, 2), p(3, 3)])).toMatch(/one line/)
    expect(e([p(0, 0), p(0, 0), p(0, 0), p(5, 0)])).toMatch(/has 2/)
    expect(e([...sq, p(5, 9, { por: 22 })])).toMatch(/fractions/)
    expect(parsePoints([['x', 'y', 'porosity']])).toEqual({ error: expect.stringMatching(/top depth, net thickness, oil saturation, permeability/) })
  })
})

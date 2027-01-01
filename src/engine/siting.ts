/** Where to drill: value every spot, pick a set of wells that do not compete, then test the picks. */
import { BBL_PER_SM3 } from './data'
import { quantile, rng } from './random'
import { centre, oilColumn, type Reservoir } from './reservoir'

export interface SiteCosts {
  /** $ per barrel */
  oilPrice: number
  /** all running costs, $ per barrel */
  running: number
  /** $ per well per year */
  fixedYear: number
  /** $ per well before any depth */
  drillBase: number
  /** $ per metre drilled */
  drillMetre: number
  royalty: number
  /** yearly discount rate */
  discount: number
}
export interface Physics {
  /** how far a well can drain, m */
  reach: number
  /** share of nearby oil that can ever be produced */
  recovery: number
  /** pressure pull at the well, bar */
  drawdown: number
  viscosity: number
  bo: number
  /** Sm3 per day the equipment can handle */
  maxRate: number
}
/** Illustrative starting values. */
export const DEFAULT_SITE_COSTS: SiteCosts = { oilPrice: 70, running: 15, fixedYear: 2_000_000, drillBase: 8_000_000, drillMetre: 9_000, royalty: 0.1, discount: 0.1 }
export const DEFAULT_PHYSICS: Physics = { reach: 500, recovery: 0.35, drawdown: 40, viscosity: 1, bo: 1.3, maxRate: 1000 }
const YEARS = 25
const RW = 0.108

/** Oil under one cell at surface conditions, Sm3. */
export const oilInPlace = (r: Reservoir, k: number, bo: number, shift = 0) => (r.active[k] ? (r.cell * r.cell * oilColumn(r, k, shift) * r.por[k] * r.so[k]) / bo : 0)

/** Steady radial inflow (Darcy), Sm3 per day. */
export function startRate(permMd: number, thickness: number, p: Physics): number {
  if (thickness <= 0) return 0
  return Math.min(p.maxRate, (permMd * thickness * p.drawdown) / (18.66 * p.viscosity * p.bo * (Math.log(p.reach / RW) - 0.75)))
}

/** Discounted profit of one well, $. Output declines exponentially from `rate` until `oil` is used up. */
export function wellValue(rate: number, oil: number, depth: number, c: SiteCosts, sunk = false): number {
  const drill = sunk ? 0 : c.drillBase + c.drillMetre * depth
  if (rate <= 0 || oil <= 0) return -drill
  const D = (rate / oil) * 365.25
  const margin = (c.oilPrice * (1 - c.royalty) - c.running) * BBL_PER_SM3
  let v = -drill
  for (let y = 0; y < YEARS; y++) {
    const cash = oil * (Math.exp(-D * y) - Math.exp(-D * (y + 1))) * margin - c.fixedYear
    if (cash < 0) break
    v += cash / (1 + c.discount) ** (y + 0.5)
  }
  return v
}

interface Kernel { di: number; dj: number; w: number }
export function kernel(r: Reservoir, reach: number): Kernel[] {
  const n = Math.ceil(reach / r.cell)
  const out: Kernel[] = []
  for (let dj = -n; dj <= n; dj++)
    for (let di = -n; di <= n; di++) {
      const w = 1 - ((di * di + dj * dj) * r.cell * r.cell) / (reach * reach)
      if (w > 0) out.push({ di, dj, w })
    }
  return out
}

export class Field {
  readonly mobile: Float64Array
  private readonly ker: Kernel[]
  private readonly wells: number[] = []
  private near: { id: number; w: number }[][]
  private oil: number[] = []
  constructor(readonly r: Reservoir, readonly c: SiteCosts, readonly p: Physics, wells: number[] = [], private sunk = new Set<number>()) {
    this.ker = kernel(r, p.reach)
    this.mobile = Float64Array.from(r.top, (_, k) => oilInPlace(r, k, p.bo) * p.recovery)
    this.near = Array.from({ length: r.top.length }, () => [])
    for (const w of wells) this.add(w)
  }
  private each(k: number, f: (cell: number, w: number) => void) {
    const i = k % this.r.nx
    const j = (k - i) / this.r.nx
    for (const q of this.ker) {
      const a = i + q.di
      const b = j + q.dj
      if (a >= 0 && b >= 0 && a < this.r.nx && b < this.r.ny) f(b * this.r.nx + a, q.w)
    }
  }
  value(well: number, oil: number) {
    return wellValue(startRate(this.r.perm[well], oilColumn(this.r, well), this.p), oil, this.r.top[well], this.c, this.sunk.has(well))
  }
  /** Oil each well would get, with a new well at k. Wells share a cell in proportion to how well each reaches it. */
  private with(k: number): { own: number; loss: Map<number, number> } {
    let own = 0
    const loss = new Map<number, number>()
    this.each(k, (cell, w) => {
      const m = this.mobile[cell]
      if (m <= 0) return
      const here = this.near[cell]
      if (!here.length) return void (own += m * w)
      let sum = 0
      let miss = 1
      for (const h of here) (sum += h.w), (miss *= 1 - h.w)
      const total = m * (1 - miss * (1 - w))
      own += (total * w) / (sum + w)
      for (const h of here) loss.set(h.id, (loss.get(h.id) ?? 0) + h.w * ((m * (1 - miss)) / sum - total / (sum + w)))
    })
    return { own, loss }
  }
  /** Change in the whole field's value if a well is drilled at k. */
  gain(k: number): number {
    const { own, loss } = this.with(k)
    let v = this.value(k, own)
    for (const [id, l] of loss) v += this.value(this.wells[id], this.oil[id] - l) - this.value(this.wells[id], this.oil[id])
    return v
  }
  add(k: number) {
    const { own, loss } = this.with(k)
    for (const [id, l] of loss) this.oil[id] -= l
    const id = this.wells.push(k) - 1
    this.oil.push(own)
    this.each(k, (cell, w) => this.near[cell].push({ id, w }))
  }
  results() {
    return this.wells.map((k, i) => ({ k, oil: this.oil[i], value: this.value(k, this.oil[i]) }))
  }
  total() {
    return this.results().reduce((a, w) => a + w.value, 0)
  }
}

export type Blocked = Uint8Array | null
const free = (r: Reservoir, blocked: Blocked, taken: number[]) => {
  const out: number[] = []
  const t = new Set(taken)
  for (let k = 0; k < r.top.length; k++) if (r.active[k] && !blocked?.[k] && !t.has(k)) out.push(k)
  return out
}

/** Value of drilling one more well at every cell; NaN where drilling is not possible. */
export function scoreMap(r: Reservoir, wells: number[], c: SiteCosts, p: Physics, blocked: Blocked = null): Float64Array {
  const f = new Field(r, c, p, [...r.existing, ...wells], new Set(r.existing))
  const out = new Float64Array(r.top.length).fill(NaN)
  for (const k of free(r, blocked, [...r.existing, ...wells])) out[k] = f.gain(k)
  return out
}
const best = (m: Float64Array) => {
  let k = -1
  for (let i = 0; i < m.length; i++) if (!Number.isNaN(m[i]) && (k < 0 || m[i] > m[k])) k = i
  return k
}

export interface Plan {
  picks: number[]
  /** why it stopped before the requested number */
  stopped: 'asked' | 'unprofitable' | 'no-room'
}
export function chooseWells(r: Reservoir, n: number, c: SiteCosts, p: Physics, blocked: Blocked = null): Plan {
  let picks: number[] = []
  let stopped: Plan['stopped'] = 'asked'
  while (picks.length < n) {
    const m = scoreMap(r, picks, c, p, blocked)
    const k = best(m)
    if (k < 0 || m[k] <= 0) {
      stopped = k < 0 ? 'no-room' : 'unprofitable'
      break
    }
    picks.push(k)
  }
  // try moving each well while the others stay put
  for (let pass = 0; pass < 4 && picks.length > 1; pass++) {
    let moved = false
    for (let i = 0; i < picks.length; i++) {
      const rest = picks.filter((_, j) => j !== i)
      const m = scoreMap(r, rest, c, p, blocked)
      const k = best(m)
      if (k !== picks[i] && m[k] > m[picks[i]] + 1) (picks[i] = k), (moved = true)
    }
    if (!moved) break
  }
  const f = new Field(r, c, p, [...r.existing, ...picks], new Set(r.existing))
  const val = new Map(f.results().map((w) => [w.k, w.value]))
  picks = picks.sort((a, b) => val.get(b)! - val.get(a)!)
  return { picks, stopped }
}

export interface Site {
  k: number
  x: number
  y: number
  depth: number
  column: number
  por: number
  perm: number
  /** metres of rock top above the water, or null */
  aboveWater: number | null
  known: number
  /** Sm3 per day */
  rate: number
  /** Sm3 over its life */
  oil: number
  drillCost: number
  value: { base: number; low: number; mid: number; high: number }
  chance: number
  /** oil price at which it only just pays, $ */
  breakEven: number | null
  /** distance to the nearest other well, m */
  nearest: number | null
}

/** Judge wells together on many plausible versions of the reservoir. */
export function riskTest(r: Reservoir, picks: number[], c: SiteCosts, p: Physics, runs = 400, seed = 7): { sites: Site[]; total: { low: number; mid: number; high: number }; chance: number } {
  const all = [...r.existing, ...picks]
  const f = new Field(r, c, p, all, new Set(r.existing))
  const base = f.results().slice(r.existing.length)
  const ker = kernel(r, p.reach)
  // oil near each well as the water level moves, relative to today's estimate
  const shifts = Array.from({ length: 9 }, (_, i) => (i - 4) * 5)
  const curve = picks.map((k) => {
    const at = shifts.map((s) => {
      let sum = 0
      const i = k % r.nx
      const j = (k - i) / r.nx
      for (const q of ker) {
        const a = i + q.di
        const b = j + q.dj
        if (a >= 0 && b >= 0 && a < r.nx && b < r.ny) sum += oilInPlace(r, b * r.nx + a, p.bo, s) * q.w
      }
      return sum
    })
    return at.map((v) => (at[4] > 0 ? v / at[4] : 0))
  })
  const rand = rng(seed)
  const values = picks.map(() => new Float64Array(runs))
  const totals = new Float64Array(runs)
  for (let n = 0; n < runs; n++) {
    const rock = Math.exp(0.18 * rand.normal())
    const flow = Math.exp(0.4 * rand.normal())
    const rec = Math.exp(0.15 * rand.normal())
    const shift = r.contact === null ? 0 : Math.max(-20, Math.min(20, 6 * rand.normal()))
    picks.forEach((k, i) => {
      const local = 0.12 + 0.55 * (1 - r.known[k])
      const here = Math.exp(local * rand.normal() - (local * local) / 2)
      const s = shift / 5 + 4
      const a = Math.floor(Math.min(7, s))
      const water = curve[i][a] + (curve[i][a + 1] - curve[i][a]) * (s - a)
      const rate = startRate(r.perm[k] * flow * Math.exp(local * rand.normal()), oilColumn(r, k, shift) * Math.sqrt(here), p)
      values[i][n] = wellValue(rate, base[i].oil * rock * rec * here * water, r.top[k], c)
      totals[n] += values[i][n]
    })
  }
  const q = (a: Float64Array) => ({ low: quantile(a, 0.1), mid: quantile(a, 0.5), high: quantile(a, 0.9) })
  const paying = (a: Float64Array) => a.filter((v) => v > 0).length / runs
  const sites = picks.map((k, i): Site => {
    const pos = centre(r, k)
    const rate = startRate(r.perm[k], oilColumn(r, k), p)
    const dist = all.filter((o) => o !== k).map((o) => { const e = centre(r, o); return Math.hypot(e.x - pos.x, e.y - pos.y) })
    let breakEven: number | null = null
    const at = (oilPrice: number) => wellValue(rate, base[i].oil, r.top[k], { ...c, oilPrice })
    if (at(1000) > 0) {
      let [lo, hi] = [0, 1000]
      while (hi - lo > 0.05) at((lo + hi) / 2) > 0 ? (hi = (lo + hi) / 2) : (lo = (lo + hi) / 2)
      breakEven = hi
    }
    return {
      k, ...pos, depth: r.top[k], column: oilColumn(r, k), por: r.por[k], perm: r.perm[k], known: r.known[k],
      aboveWater: r.contact === null ? null : r.contact - r.top[k],
      rate, oil: base[i].oil, drillCost: c.drillBase + c.drillMetre * r.top[k],
      value: { base: base[i].value, ...q(values[i]) }, chance: paying(values[i]), breakEven, nearest: dist.length ? Math.min(...dist) : null,
    }
  })
  return { sites, total: picks.length ? q(totals) : { low: 0, mid: 0, high: 0 }, chance: picks.length ? paying(totals) : 0 }
}

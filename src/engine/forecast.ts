/**
 * Oil: an Arps decline curve fitted to the most recent stable stretch of producing-day rates.
 * Water: the water-oil ratio grows exponentially with cumulative oil (a standard diagnostic).
 * Range: refit to resampled scatter, plus a random drift, 300 times.
 */
import { addMonths, daysIn, type Month } from './data'
import { mean, median, quantile, rng } from './random'

export interface Band { low: number[]; mid: number[]; high: number[] }
export interface Forecast {
  months: string[]
  oil: Band
  water: Band
  gas: Band
  /** one row per simulated future: monthly Sm3 */
  paths: { oil: Float64Array[]; water: Float64Array[] }
  gasPerOil: number
  /** fitted producing-day rate over the window used, for drawing */
  fit: { months: string[]; rate: number[] }
  fitStart: string
  resetAt: string | null
  borrowedDecline: boolean
  /** first-year decline, 0..1 */
  annualDecline: number
  b: number
  uptime: number
}
export const MIN_MONTHS = 6
const WINDOW = 24
const PATHS = 300
/** After decline slows to this monthly rate it stays there, so long tails do not become absurd. */
const MIN_DECLINE = 0.004
/**
 * Chance that the curve itself is wrong (a repair, a choke change, water breaking through), as a
 * log error after 12 months that grows with the square root of time. Scatter alone gave ranges that
 * held only about 55% of real outcomes instead of 80%. See scripts/calibrate.ts for how this was sized.
 */
export const MODEL_ERROR = 0.35

export const producing = (ms: Month[]) => ms.filter((m) => m.oil > 0 && m.oilRate > 0 && m.uptime * m.recorded >= 3)
const index = (t: string) => +t.slice(0, 4) * 12 + +t.slice(5, 7)

/** Months where output jumped and stayed up: usually a workover or a new zone. */
export function findResets(ps: Month[]): number[] {
  const out: number[] = []
  for (let i = 3; i < ps.length - 1; i++) {
    const before = median(ps.slice(i - 3, i).map((m) => m.oilRate))
    const after = median(ps.slice(i, i + 3).map((m) => m.oilRate))
    if (ps[i].oilRate > 1.5 * before && after > 1.4 * before && (!out.length || i - out[out.length - 1] >= 3)) out.push(i)
  }
  return out
}

function shape(t: number, D: number, b: number): number {
  if (b < 1e-6) return Math.exp(-D * t)
  if (D <= MIN_DECLINE) return Math.exp(-D * t)
  const tSwitch = (D / MIN_DECLINE - 1) / (b * D)
  if (t <= tSwitch) return Math.pow(1 + b * D * t, -1 / b)
  return Math.pow(1 + b * D * tSwitch, -1 / b) * Math.exp(-MIN_DECLINE * (t - tSwitch))
}

const BS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]
const DS = Array.from({ length: 140 }, (_, i) => 0.0005 * Math.pow(700, i / 139))

interface Fit { lnq: number; D: number; b: number }
/** Log of every trial curve at every time, computed once so refits are cheap. */
function curves(ts: number[]) {
  return BS.flatMap((b) => DS.map((D) => ({ b, D, ln: ts.map((t) => Math.log(shape(t, D, b))) })))
}
function fitArps(cs: ReturnType<typeof curves>, y: number[], w: number[]): Fit {
  const W = w.reduce((a, b) => a + b, 0)
  let best: Fit = { lnq: 0, D: 0.01, b: 0 }
  let err = Infinity
  for (const c of cs) {
    let s = 0
    for (let i = 0; i < y.length; i++) s += w[i] * (y[i] - c.ln[i])
    const lnq = s / W
    let e = 0
    for (let i = 0; i < y.length; i++) e += w[i] * (y[i] - lnq - c.ln[i]) ** 2
    if (e < err - 1e-12) (err = e), (best = { lnq, D: c.D, b: c.b })
  }
  return best
}

export function forecast(all: Month[], horizon: number, seed = 1, modelError = MODEL_ERROR): Forecast | { error: string } {
  const ps = producing(all)
  if (ps.length < MIN_MONTHS) return { error: `Not enough history: ${ps.length} producing months, and a forecast needs at least ${MIN_MONTHS}.` }

  const resets = findResets(ps)
  const reset = resets.length ? resets[resets.length - 1] : null
  let from = reset ?? 0
  const peak = (a: number, z: number) => {
    let k = a
    for (let i = a; i < z; i++) if (ps[i].oilRate > ps[k].oilRate) k = i
    return k
  }
  // start at the peak since the reset, but never fit fewer than six points if six exist
  from = Math.max(Math.min(peak(from, ps.length), Math.max(from, ps.length - MIN_MONTHS)), ps.length - WINDOW)
  const borrowed = reset !== null && ps.length - reset < MIN_MONTHS
  let win = ps.slice(from)
  let prior: Fit | null = null
  if (borrowed) {
    const old = ps.slice(Math.max(0, reset - WINDOW), reset)
    const t0 = index(old[0].t)
    prior = fitArps(curves(old.map((m) => index(m.t) - t0)), old.map((m) => Math.log(m.oilRate)), old.map((m) => m.uptime))
    win = ps.slice(reset)
  }

  const t0 = index(win[0].t)
  const last = all[all.length - 1].t
  const ts = win.map((m) => index(m.t) - t0)
  const y = win.map((m) => Math.log(m.oilRate))
  const w = win.map((m) => Math.max(0.1, m.uptime))
  const cs = curves(ts)
  const doFit = (yy: number[]): Fit => {
    if (!prior) return fitArps(cs, yy, w)
    const c = ts.map((t) => Math.log(shape(t, prior.D, prior.b)))
    return { D: prior.D, b: prior.b, lnq: mean(yy.map((v, i) => v - c[i])) }
  }
  const main = doFit(y)
  const fitted = ts.map((t) => main.lnq + Math.log(shape(t, main.D, main.b)))
  const resid = y.map((v, i) => v - fitted[i])
  const scatter = Math.max(0.03, Math.sqrt(resid.reduce((a, r) => a + r * r, 0) / Math.max(1, resid.length - 2)))

  // water-oil ratio against cumulative oil
  let cum = 0
  const wor: { x: number; y: number }[] = []
  for (const m of win) {
    cum += m.oil
    if (m.water > 0) wor.push({ x: cum, y: Math.log(m.water / m.oil) })
  }
  const recent = win.slice(-3)
  const worNow = recent.reduce((a, m) => a + Math.max(0, m.water), 0) / recent.reduce((a, m) => a + m.oil, 0)
  let k = 0
  if (wor.length >= 4) {
    const mx = mean(wor.map((p) => p.x))
    const my = mean(wor.map((p) => p.y))
    const sxx = wor.reduce((a, p) => a + (p.x - mx) ** 2, 0)
    k = sxx > 0 ? Math.max(0, wor.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / sxx) : 0
  }

  const year = all.slice(-12).filter((m) => m.oil > 0)
  const ups = year.map((m) => m.uptime)
  const uptime = mean(ups)
  const gasPerOil = year.reduce((a, m) => a + Math.max(0, m.gas), 0) / year.reduce((a, m) => a + m.oil, 0)

  const months = Array.from({ length: horizon }, (_, i) => addMonths(last, i + 1))
  const days = months.map(daysIn)
  const lead = index(last) - t0
  const rand = rng(seed)
  const oilPaths: Float64Array[] = []
  const waterPaths: Float64Array[] = []
  let tilt = 0
  for (let p = 0; p < PATHS; p++) {
    // resample scatter in runs of three, because neighbouring months err together
    const yy: number[] = []
    while (yy.length < fitted.length) {
      const s = rand.int(resid.length)
      for (let j = 0; j < 3 && yy.length < fitted.length; j++) yy.push(fitted[yy.length] + resid[(s + j) % resid.length])
    }
    const f = doFit(yy)
    const up = mean(ups.map(() => ups[rand.int(ups.length)]))
    const kp = k * Math.exp(0.3 * rand.normal())
    const o = new Float64Array(horizon)
    const wa = new Float64Array(horizon)
    // mirrored pairs, so chance cannot push the middle forecast up or down
    if (p % 2 === 0) tilt = rand.normal()
    else tilt = -tilt
    const wrong = modelError * tilt
    let drift = 0
    let made = 0
    for (let i = 0; i < horizon; i++) {
      drift += 0.5 * scatter * rand.normal()
      o[i] = Math.exp(f.lnq + drift + wrong * Math.sqrt((i + 1) / 12)) * shape(lead + i + 1, f.D, f.b) * days[i] * up
      made += o[i]
      wa[i] = o[i] * Math.min(200, worNow * Math.exp(Math.min(20, kp * made)))
    }
    oilPaths.push(o)
    waterPaths.push(wa)
  }
  const band = (paths: Float64Array[], f = 1): Band => {
    const b: Band = { low: [], mid: [], high: [] }
    const col = new Float64Array(PATHS)
    for (let i = 0; i < horizon; i++) {
      for (let p = 0; p < PATHS; p++) col[p] = paths[p][i] * f
      b.low.push(quantile(col, 0.1)), b.mid.push(quantile(col, 0.5)), b.high.push(quantile(col, 0.9))
    }
    return b
  }
  return {
    months,
    oil: band(oilPaths),
    water: band(waterPaths),
    gas: band(oilPaths, gasPerOil),
    paths: { oil: oilPaths, water: waterPaths },
    gasPerOil,
    fit: { months: win.map((m) => m.t), rate: fitted.map(Math.exp) },
    fitStart: win[0].t,
    resetAt: reset === null ? null : ps[reset].t,
    borrowedDecline: borrowed,
    annualDecline: 1 - shape(lead + 12, main.D, main.b) / shape(lead, main.D, main.b),
    b: main.b,
    uptime,
  }
}

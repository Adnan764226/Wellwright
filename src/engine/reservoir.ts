/** Maps of the rock: from made-up examples, or from points the visitor uploads. */
import { toNumber, type Cell } from './data'
import { median, rng } from './random'

export interface Reservoir {
  name: string
  madeUp: boolean
  nx: number
  ny: number
  /** cell size, m */
  cell: number
  x0: number
  y0: number
  /** depth to the top of the rock, m */
  top: Float64Array
  /** oil-bearing thickness if there were no water contact, m */
  net: Float64Array
  por: Float64Array
  so: Float64Array
  /** millidarcies */
  perm: Float64Array
  /** 1 at a measured point, falling towards 0 far from any */
  known: Float64Array
  /** 0 where there is no usable data */
  active: Uint8Array
  /** depth below which the rock holds water, m; null if unknown */
  contact: number | null
  points: { x: number; y: number }[]
  /** wells already there */
  existing: number[]
}
export interface Point { x: number; y: number; top: number; net: number; por: number; so: number; perm: number }

export const EXAMPLES = [
  { id: 'dome', name: 'Quiet dome', about: 'One broad hill of rock with oil trapped at the top. The simple case.' },
  { id: 'channel', name: 'Buried river', about: 'Good sand follows an old, winding river bed. Most of the map is poor rock.' },
  { id: 'twin', name: 'Two hills', about: 'A tall hill and a shallow one, with two wells already on the tall one.' },
] as const
export type ExampleId = (typeof EXAMPLES)[number]['id']

const N = 56
const CELL = 75

function noise(seed: number, scale: number) {
  const r = rng(seed)
  const waves = Array.from({ length: 14 }, () => {
    const a = r.next() * 2 * Math.PI
    const f = (0.5 + r.next()) / scale
    return { kx: Math.cos(a) * f, ky: Math.sin(a) * f, p: r.next() * 2 * Math.PI }
  })
  return (x: number, y: number) => waves.reduce((s, w) => s + Math.sin(2 * Math.PI * (w.kx * x + w.ky * y) + w.p), 0) / Math.sqrt(7)
}

export function exampleReservoir(id: ExampleId): Reservoir {
  const seed = { dome: 11, channel: 23, twin: 37 }[id]
  const [a, b, c] = [noise(seed, 1500), noise(seed + 1, 1100), noise(seed + 2, 900)]
  const L = N * CELL
  const f = () => new Float64Array(N * N)
  const r: Reservoir = {
    name: EXAMPLES.find((e) => e.id === id)!.name, madeUp: true, nx: N, ny: N, cell: CELL, x0: 0, y0: 0,
    top: f(), net: f(), por: f(), so: f(), perm: f(), known: f(), active: new Uint8Array(N * N).fill(1), contact: 0, points: [], existing: [],
  }
  const hill = (x: number, y: number, cx: number, cy: number, sx: number, sy: number, h: number) => h * Math.exp(-(((x - cx * L) / (sx * L)) ** 2) - ((y - cy * L) / (sy * L)) ** 2)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const k = j * N + i
      const x = (i + 0.5) * CELL
      const y = (j + 0.5) * CELL
      let quality: number
      if (id === 'dome') {
        r.top[k] = 2650 - hill(x, y, 0.47, 0.54, 0.36, 0.27, 130) + 5 * a(x, y)
        quality = 0.5 + 0.17 * b(x, y)
        r.contact = 2612
      } else if (id === 'channel') {
        r.top[k] = 2460 - 55 * (y / L) - 25 * (x / L) + 5 * a(x, y)
        const mid = L * (0.5 + 0.2 * Math.sin((y / L) * 5.2 + 0.6) + 0.05 * Math.sin((y / L) * 13))
        quality = 0.06 + 0.82 * Math.exp(-(((x - mid) / (0.085 * L)) ** 2)) + 0.05 * b(x, y)
        r.contact = 2436
      } else {
        r.top[k] = 3090 - hill(x, y, 0.3, 0.63, 0.19, 0.21, 135) - hill(x, y, 0.72, 0.33, 0.17, 0.2, 92) + 5 * a(x, y)
        quality = 0.5 + 0.17 * b(x, y)
        r.contact = 3045
      }
      const q = Math.max(0.03, Math.min(1, quality))
      r.net[k] = 4 + 34 * q
      r.por[k] = 0.1 + 0.17 * q
      r.so[k] = 0.55 + 0.27 * q
      r.perm[k] = Math.exp(1.2 + 5.4 * q + 0.25 * c(x, y))
    }
  const pr = rng(seed + 9)
  for (let i = 0; i < 9; i++) r.points.push({ x: (0.12 + 0.76 * pr.next()) * L, y: (0.12 + 0.76 * pr.next()) * L })
  if (id === 'twin') {
    r.existing = [cellAt(r, 0.27 * L, 0.66 * L), cellAt(r, 0.36 * L, 0.57 * L)]
    for (const e of r.existing) r.points.push(centre(r, e))
  }
  setKnown(r, 900)
  return r
}

export const cellAt = (r: Reservoir, x: number, y: number) =>
  Math.max(0, Math.min(r.ny - 1, Math.floor((y - r.y0) / r.cell))) * r.nx + Math.max(0, Math.min(r.nx - 1, Math.floor((x - r.x0) / r.cell)))
export const centre = (r: Reservoir, k: number) => ({ x: r.x0 + ((k % r.nx) + 0.5) * r.cell, y: r.y0 + (Math.floor(k / r.nx) + 0.5) * r.cell })
/** Thickness that sits above the water, m. */
export const oilColumn = (r: Reservoir, k: number, shift = 0) => (r.contact === null ? r.net[k] : Math.max(0, Math.min(r.net[k], r.contact + shift - r.top[k])))

function setKnown(r: Reservoir, range: number) {
  for (let k = 0; k < r.top.length; k++) {
    const c = centre(r, k)
    r.known[k] = Math.exp(-Math.min(...r.points.map((p) => Math.hypot(p.x - c.x, p.y - c.y))) / range)
  }
}

const HEADS: Record<keyof Point, string[]> = {
  x: ['x', 'easting', 'utmx', 'xm'],
  y: ['y', 'northing', 'utmy', 'ym'],
  top: ['topdepth', 'top', 'depth', 'topdepthm'],
  net: ['netthickness', 'thickness', 'net', 'netpay', 'netthicknessm'],
  por: ['porosity', 'por', 'phi'],
  so: ['oilsaturation', 'so', 'saturation', 'oilsat'],
  perm: ['permeability', 'perm', 'k', 'permeabilitymd'],
}
const LABEL: Record<keyof Point, string> = { x: 'x', y: 'y', top: 'top depth', net: 'net thickness', por: 'porosity', so: 'oil saturation', perm: 'permeability' }

export function parsePoints(rows: Cell[][]): { points: Point[]; notes: string[] } | { error: string } {
  if (!rows.length) return { error: 'The file is empty.' }
  const names = rows[0].map((c) => String(c ?? '').toLowerCase().replace(/[^a-z]/g, ''))
  const at = {} as Record<keyof Point, number>
  const missing: string[] = []
  for (const f of Object.keys(HEADS) as (keyof Point)[]) {
    at[f] = names.findIndex((n) => HEADS[f].includes(n))
    if (at[f] === -1) missing.push(LABEL[f])
  }
  if (missing.length) return { error: `These columns are missing: ${missing.join(', ')}.` }
  const points: Point[] = []
  let skipped = 0
  for (const r of rows.slice(1)) {
    const p = {} as Point
    let good = true
    for (const f of Object.keys(HEADS) as (keyof Point)[]) {
      const v = toNumber(r[at[f]])
      if (v === null) good = false
      else p[f] = v
    }
    if (good) points.push(p)
    else skipped++
  }
  return { points, notes: skipped ? [`${skipped} rows with blank or unreadable values were left out.`] : [] }
}

export function gridFromPoints(input: Point[], contact: number | null): Reservoir | { error: string } {
  const seen = new Map<string, Point>()
  for (const p of input) if (!seen.has(`${p.x},${p.y}`)) seen.set(`${p.x},${p.y}`, p)
  const ps = [...seen.values()]
  if (ps.length < 4) return { error: `At least 4 different locations are needed. This file has ${ps.length}.` }
  if (ps.some((p) => p.por > 1 || p.so > 1)) return { error: 'Porosity and oil saturation should be fractions, such as 0.22, not percentages.' }
  if (ps.some((p) => p.por < 0 || p.so < 0 || p.net < 0 || p.perm < 0)) return { error: 'Thickness, porosity, saturation and permeability cannot be negative.' }
  const xs = ps.map((p) => p.x)
  const ys = ps.map((p) => p.y)
  const [xa, xb, ya, yb] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const mx = xs.reduce((a, b) => a + b, 0) / ps.length
  const my = ys.reduce((a, b) => a + b, 0) / ps.length
  let [sxx, syy, sxy] = [0, 0, 0]
  for (const p of ps) (sxx += (p.x - mx) ** 2), (syy += (p.y - my) ** 2), (sxy += (p.x - mx) * (p.y - my))
  const half = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy ** 2)
  if ((sxx + syy) / 2 - half < 1e-3 * ((sxx + syy) / 2 + half)) return { error: 'All the points lie on one line, so there is no area to map.' }

  const near = ps.map((p) => Math.min(...ps.filter((q) => q !== p).map((q) => Math.hypot(p.x - q.x, p.y - q.y))))
  const spacing = median(near)
  const cell = Math.max(xb - xa, yb - ya) / 50
  const pad = Math.max(cell * 2, spacing / 2)
  const nx = Math.ceil((xb - xa + 2 * pad) / cell)
  const ny = Math.ceil((yb - ya + 2 * pad) / cell)
  const f = () => new Float64Array(nx * ny)
  const r: Reservoir = { name: 'Your data', madeUp: false, nx, ny, cell, x0: xa - pad, y0: ya - pad, top: f(), net: f(), por: f(), so: f(), perm: f(), known: f(), active: new Uint8Array(nx * ny), contact, points: ps.map(({ x, y }) => ({ x, y })), existing: [] }
  const reach = 2 * Math.max(...near)
  for (let k = 0; k < nx * ny; k++) {
    const c = centre(r, k)
    let W = 0
    let dmin = Infinity
    const v = { top: 0, net: 0, por: 0, so: 0, perm: 0 }
    for (const p of ps) {
      const d2 = (p.x - c.x) ** 2 + (p.y - c.y) ** 2
      dmin = Math.min(dmin, Math.sqrt(d2))
      const w = 1 / (d2 + (0.05 * spacing) ** 2) ** 1.5
      W += w
      v.top += w * p.top, v.net += w * p.net, v.por += w * p.por, v.so += w * p.so, v.perm += w * Math.log(Math.max(1e-3, p.perm))
    }
    r.top[k] = v.top / W, r.net[k] = v.net / W, r.por[k] = v.por / W, r.so[k] = v.so / W, r.perm[k] = Math.exp(v.perm / W)
    r.active[k] = dmin <= reach ? 1 : 0
  }
  setKnown(r, Math.max(spacing, cell * 3))
  return r
}

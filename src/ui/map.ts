import { centre, type Reservoir } from '../engine/reservoir'

export type Rgb = [number, number, number]
export const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb
export function ramp(stops: Rgb[], t: number): Rgb {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  return stops[i].map((v, c) => v + (stops[i + 1][c] - v) * (x - i)) as Rgb
}

/** Smoothly scaled cell colours, north up. */
export function paint(canvas: HTMLCanvasElement, r: Reservoir, color: (k: number) => Rgb | null) {
  const small = document.createElement('canvas')
  small.width = r.nx
  small.height = r.ny
  const ctx = small.getContext('2d')!
  const img = ctx.createImageData(r.nx, r.ny)
  for (let j = 0; j < r.ny; j++)
    for (let i = 0; i < r.nx; i++) {
      const c = color(j * r.nx + i)
      const o = ((r.ny - 1 - j) * r.nx + i) * 4
      if (c) img.data.set([c[0], c[1], c[2], 255], o)
    }
  ctx.putImageData(img, 0, 0)
  canvas.width = r.nx * 14
  canvas.height = r.ny * 14
  const out = canvas.getContext('2d')!
  out.imageSmoothingEnabled = true
  out.imageSmoothingQuality = 'high'
  out.drawImage(small, 0, 0, canvas.width, canvas.height)
}

/** Contour lines by marching squares, in cell units with north up. */
export function contour(r: Reservoir, v: ArrayLike<number>, level: number): string {
  let d = ''
  const P = (i: number, j: number) => [i + 0.5, r.ny - j - 0.5]
  for (let j = 0; j < r.ny - 1; j++)
    for (let i = 0; i < r.nx - 1; i++) {
      const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]]
      if (c.some(([a, b]) => !r.active[b * r.nx + a])) continue
      const z = c.map(([a, b]) => v[b * r.nx + a] - level)
      const hits: number[][] = []
      for (let e = 0; e < 4; e++) {
        const f = (e + 1) % 4
        if (z[e] > 0 === z[f] > 0) continue
        const t = z[e] / (z[e] - z[f])
        const [p, q] = [P(c[e][0], c[e][1]), P(c[f][0], c[f][1])]
        hits.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
      }
      for (let h = 0; h + 1 < hits.length; h += 2) d += `M${hits[h].map((n) => n.toFixed(2)).join(' ')}L${hits[h + 1].map((n) => n.toFixed(2)).join(' ')}`
    }
  return d
}
export const toMap = (r: Reservoir, k: number) => ({ x: (k % r.nx) + 0.5, y: r.ny - Math.floor(k / r.nx) - 0.5 })
export function compass(r: Reservoir, from: number, to: number): string {
  const [a, b] = [centre(r, from), centre(r, to)]
  const names = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east']
  return names[(Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) + 8) % 8]
}

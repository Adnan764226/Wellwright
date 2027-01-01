/** Small seeded generator, so the same inputs always give the same answer. */
export function rng(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())
  return { next, normal, int: (n: number) => Math.floor(next() * n) }
}
export const median = (xs: number[]) => quantile(xs, 0.5)
export function quantile(xs: ArrayLike<number>, p: number): number {
  const s = Float64Array.from(xs).sort()
  const i = (s.length - 1) * p
  const lo = Math.floor(i)
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo)
}
export const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

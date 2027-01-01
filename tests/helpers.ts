import { addMonths, daysIn, type Month } from '../src/engine/data'
export function months(rates: number[], opt: { start?: string; uptime?: number | number[]; cut?: number | number[] } = {}): Month[] {
  return rates.map((r, i) => {
    const t = addMonths(opt.start ?? '2010-01', i)
    const up = Array.isArray(opt.uptime) ? opt.uptime[i] : (opt.uptime ?? 1)
    const cut = Array.isArray(opt.cut) ? opt.cut[i] : (opt.cut ?? 0)
    const oil = r * daysIn(t) * up
    return { t, oil, gas: oil * 100, water: (oil * cut) / (1 - cut), inject: 0, recorded: daysIn(t), calendarDays: daysIn(t), uptime: up, oilRate: up ? r : 0, waterCut: cut }
  })
}
export const decline = (n: number, q: number, D: number, b = 0) => Array.from({ length: n }, (_, t) => (b ? q * (1 + b * D * t) ** (-1 / b) : q * Math.exp(-D * t)))

// Sizes MODEL_ERROR. Each well is judged with a value chosen only from the other wells.
// Also writes src/data/scores.json, which the page shows as it is. Usage: npm run calibrate
import { readFileSync, writeFileSync } from 'node:fs'
import { scoreWell } from '../src/engine/backtest'
import { isProducer, parseCsv, parseProduction, toMonthly } from '../src/engine/data'

const p = parseProduction(parseCsv(readFileSync('src/data/volve.csv', 'utf8')), 'sm3', 'europe')
const wells = p.wells.map((w) => ({ name: w.name, m: toMonthly(w) })).filter((w) => isProducer(w.m))
const levels = [0, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.6]
const table = wells.map((w) => ({ name: w.name, hits: levels.map((l) => scoreWell(w.name, w.m, 12, l).checks.map((c) => c.inside)) })).filter((w) => w.hits[0].length)
const share = (ws: typeof table, l: number) => { const h = ws.flatMap((w) => w.hits[l]); return h.filter(Boolean).length / h.length }
const pick = (ws: typeof table) => { const l = levels.findIndex((_, i) => share(ws, i) >= 0.8); return l < 0 ? levels.length - 1 : l }
levels.forEach((l, i) => console.log(l, (share(table, i) * 100).toFixed(0) + '%', table.map((w) => `${w.name} ${w.hits[i].filter(Boolean).length}/${w.hits[i].length}`).join('  ')))
console.log('value from all wells:', levels[pick(table)])
let ok = 0, n = 0
for (const w of table) { const l = pick(table.filter((x) => x !== w)); const h = w.hits[l].filter(Boolean).length; ok += h; n += w.hits[l].length; console.log('held out', w.name, 'value', levels[l], `${h}/${w.hits[l].length}`) }
console.log(`held-out result: ${ok}/${n} = ${((ok / n) * 100).toFixed(0)}%`)

const checks = wells.map((w) => scoreWell(w.name, w.m)).filter((w) => w.checks.length)
const round = (x: number) => Math.round(x * 1000) / 1000
writeFileSync('src/data/scores.json', JSON.stringify({ horizonMonths: 12, heldOut: { inside: ok, of: n }, wells: checks.map((w) => ({ well: w.well, checks: w.checks.map((c) => ({ ...c, miss: round(c.miss), flatMiss: round(c.flatMiss) })) })) }, null, 1) + '\n')
const all = checks.flatMap((w) => w.checks)
const med = (x: number[]) => { const s = x.map(Math.abs).sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 }
for (const w of [...checks, { well: 'ALL', checks: all }]) console.log(w.well, w.checks.length, 'median miss', med(w.checks.map((c) => c.miss)).toFixed(3), 'flat', med(w.checks.map((c) => c.flatMiss)).toFixed(3), 'closer', w.checks.filter((c) => Math.abs(c.miss) < Math.abs(c.flatMiss)).length, 'inside', w.checks.filter((c) => c.inside).length)

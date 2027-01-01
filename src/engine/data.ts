/** Reading production files: find the columns, convert units, flag suspect rows. Nothing is silently changed. */

export type Cell = string | number | boolean | Date | null | undefined
export type Unit = 'sm3' | 'bbl'
export const BBL_PER_SM3 = 6.2898
export const SCF_PER_SM3 = 35.3147

export interface Day {
  date: string
  hours: number | null
  oil: number | null
  gas: number | null
  water: number | null
  inject: number | null
  flags: string[]
}
export interface Well {
  name: string
  cadence: 'daily' | 'monthly'
  days: Day[]
}
export interface Month {
  t: string
  oil: number
  gas: number
  water: number
  inject: number
  /** days with a record this month (missing days are not zeros) */
  recorded: number
  calendarDays: number
  /** share of recorded time the well was running, 0..1 */
  uptime: number
  /** Sm3 per producing day */
  oilRate: number
  /** water / (water + oil), 0..1 */
  waterCut: number
}
export interface Parsed {
  wells: Well[]
  notes: string[]
  error?: string
}

type Field = 'date' | 'year' | 'month' | 'well' | 'hours' | 'oil' | 'gas' | 'water' | 'inject' | 'kind' | 'type'

const ALIASES: Record<Field, string[]> = {
  date: ['date', 'dateprd', 'day', 'productiondate', 'proddate', 'time', 'period'],
  year: ['year', 'yr'],
  month: ['month', 'mo'],
  well: ['npdwellborename', 'wellname', 'well', 'wellborename', 'wellbore', 'wellborecode', 'name', 'wellid', 'uwi', 'api'],
  hours: ['onstreamhrs', 'onstream', 'hours', 'hrs', 'hoursonstream', 'uptimehours', 'producinghours'],
  oil: ['boreoilvol', 'oil', 'oilvol', 'oilvolume', 'oilsm3', 'oilbbl', 'oilbbls', 'oilm3', 'oilproduction'],
  gas: ['boregasvol', 'gas', 'gasvol', 'gasvolume', 'gassm3', 'gasmcf', 'gasscf', 'gasm3', 'gasproduction'],
  water: ['borewatvol', 'water', 'watervol', 'watervolume', 'watersm3', 'waterbbl', 'waterbbls', 'waterm3', 'waterproduction'],
  inject: ['borewivol', 'wi', 'waterinjection', 'waterinjected', 'injection', 'inject'],
  kind: ['flowkind'],
  type: ['welltype'],
}

const norm = (c: Cell) => String(c ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

export function toNumber(c: Cell): number | null {
  if (typeof c === 'number') return Number.isFinite(c) ? c : null
  if (c == null || typeof c === 'boolean' || c instanceof Date) return null
  let s = c.trim().replace(/\s/g, '')
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '')
  else if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.')
  if (s === '' || !/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null
  return Number(s)
}

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null
}

function toDate(c: Cell, order: 'dmy' | 'mdy'): string | null {
  if (c instanceof Date) return Number.isNaN(+c) ? null : c.toISOString().slice(0, 10)
  if (typeof c === 'number') return c > 20000 && c < 80000 ? new Date((c - 25569) * 864e5).toISOString().slice(0, 10) : null
  if (typeof c !== 'string') return null
  const s = c.trim()
  let m = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?/.exec(s)
  if (m) return iso(+m[1], +m[2], m[3] ? +m[3] : 1)
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s)
  if (m) return order === 'dmy' ? iso(+m[3], +m[2], +m[1]) : iso(+m[3], +m[1], +m[2])
  if (/^\d{5}$/.test(s)) return toDate(Number(s), order)
  if (/[a-z]{3}/i.test(s)) {
    const d = new Date(s + ' UTC')
    if (!Number.isNaN(+d)) return d.toISOString().slice(0, 10)
  }
  return null
}

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const first = src.slice(0, src.indexOf('\n') === -1 ? undefined : src.indexOf('\n'))
  const delim = [',', ';', '\t'].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a))
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') (cell += '"'), i++
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === delim) row.push(cell), (cell = '')
    else if (ch === '\n') row.push(cell.replace(/\r$/, '')), rows.push(row), (row = []), (cell = '')
    else cell += ch
  }
  if (cell !== '' || row.length) row.push(cell.replace(/\r$/, '')), rows.push(row)
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

/** Hours in the local day. European clocks change on the last Sunday of March and October. */
export function dayLength(date: string, clock: 'europe' | 'unknown'): number {
  const d = new Date(date + 'T00:00:00Z')
  const lastSunday = d.getUTCDay() === 0 && d.getUTCDate() > 24
  const mo = d.getUTCMonth() + 1
  if (mo === 10 && lastSunday) return 25
  if (clock === 'europe') return mo === 3 && lastSunday ? 23 : 24
  return mo === 11 && d.getUTCDay() === 0 && d.getUTCDate() <= 7 ? 25 : 24
}

export function parseProduction(rows: Cell[][], unit: Unit, clock: 'europe' | 'unknown' = 'unknown'): Parsed {
  const fail = (error: string): Parsed => ({ wells: [], notes: [], error })
  if (!rows.length) return fail('The file is empty.')

  let head = -1
  let col: Partial<Record<Field, number>> = {}
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const names = rows[i].map(norm)
    const found: Partial<Record<Field, number>> = {}
    for (const f of Object.keys(ALIASES) as Field[])
      for (const a of ALIASES[f]) {
        const at = names.indexOf(a)
        if (at !== -1 && !Object.values(found).includes(at)) {
          found[f] = at
          break
        }
      }
    if (found.oil !== undefined && (found.date !== undefined || (found.year !== undefined && found.month !== undefined))) {
      head = i
      col = found
      break
    }
    if (Object.keys(found).length > Object.keys(col).length) col = found
  }
  if (head === -1) {
    const missing = [
      col.oil === undefined && 'an oil volume column (for example "Oil")',
      col.date === undefined && col.year === undefined && 'a date column (for example "Date")',
    ].filter(Boolean)
    return fail(`I could not find ${missing.join(' or ') || 'a header row'}. The first row should name the columns.`)
  }

  const get = (r: Cell[], f: Field) => (col[f] === undefined ? undefined : r[col[f]!])
  const body = rows.slice(head + 1)
  const notes: string[] = []

  let first12 = false
  let second12 = false
  let slashed = 0
  if (col.date !== undefined)
    for (const r of body) {
      const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{4}/.exec(String(get(r, 'date') ?? '').trim())
      if (m) slashed++, (first12 ||= +m[1] > 12), (second12 ||= +m[2] > 12)
    }
  const order = second12 && !first12 ? 'mdy' : 'dmy'
  if (first12 && second12) return fail('The dates mix day-first and month-first order. Use one format, such as 2016-08-31.')
  if (slashed && !first12 && !second12) notes.push('Dates like 03/04/2016 were read as day first (3 April).')

  const k = unit === 'bbl' ? 1 / BBL_PER_SM3 : 1
  const kGas = unit === 'bbl' ? 1000 / SCF_PER_SM3 : 1
  const mul = (n: number | null, f: number) => (n === null ? null : n * f)

  const byWell = new Map<string, Map<string, Day>>()
  let badDates = 0
  let badOil = 0
  let dupes = 0
  for (const r of body) {
    let date: string | null
    if (col.date !== undefined) date = toDate(get(r, 'date'), order)
    else {
      const y = toNumber(get(r, 'year'))
      const m = toNumber(get(r, 'month'))
      date = y && m ? iso(y, m, 1) : null
    }
    if (!date) {
      if (r.some((c) => toNumber(c) !== null)) badDates++
      continue
    }
    const rawOil = get(r, 'oil')
    const oil = mul(toNumber(rawOil), k)
    if (oil === null && rawOil != null && String(rawOil).trim() !== '' && !/^(null|nan|n\/a|-)$/i.test(String(rawOil).trim())) badOil++
    const day: Day = {
      date,
      hours: toNumber(get(r, 'hours')),
      oil,
      gas: mul(toNumber(get(r, 'gas')), kGas),
      water: mul(toNumber(get(r, 'water')), k),
      inject: mul(toNumber(get(r, 'inject')), k),
      flags: [],
    }
    if (norm(get(r, 'kind')) === 'production' && norm(get(r, 'type')) === 'wi') day.flags.push('Labelled as an injector while producing')
    const name = String(get(r, 'well') ?? '').trim() || 'Your well'
    let days = byWell.get(name)
    if (!days) byWell.set(name, (days = new Map()))
    if (days.has(date)) dupes++
    else days.set(date, day)
  }
  if (!byWell.size) return fail('No rows had a date I could read. Use a format such as 2016-08-31.')
  if (badDates) notes.push(`${badDates} rows were left out because their date could not be read.`)
  if (badOil) notes.push(`${badOil} oil values were not numbers and are treated as missing.`)
  if (dupes) notes.push(`${dupes} rows repeated a well and date. The first of each was kept.`)

  const wells: Well[] = []
  for (const [name, map] of byWell) {
    const days = [...map.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
    const gaps = days.slice(1).map((d, i) => (+new Date(d.date) - +new Date(days[i].date)) / 864e5).sort((a, b) => a - b)
    const cadence = gaps.length && gaps[gaps.length >> 1] >= 25 ? 'monthly' : 'daily'
    for (const d of days) flagDay(d, cadence, clock)
    wells.push({ name, cadence, days })
  }
  return { wells, notes }
}

function flagDay(d: Day, cadence: Well['cadence'], clock: 'europe' | 'unknown') {
  const vols = [d.oil, d.gas, d.water, d.inject]
  if (vols.some((v) => v !== null && v < 0)) d.flags.push('Negative volume')
  if (d.hours === null) return
  const any = vols.some((v) => v !== null && v > 0)
  if (d.hours === 0 && any) d.flags.push('Volume with zero running hours')
  if (d.hours > 0 && !any) d.flags.push('Running hours with no volume')
  if (d.hours < 0) d.flags.push('Negative running hours')
  const limit = cadence === 'daily' ? dayLength(d.date, clock) : daysIn(d.date.slice(0, 7)) * 24 + 1
  if (d.hours > limit + 1e-6) d.flags.push(`More running hours than the ${cadence === 'daily' ? 'day' : 'month'} has (${limit})`)
}

export const daysIn = (ym: string) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()
export const addMonths = (ym: string, n: number) => {
  const i = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 + n
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`
}

/** Monthly totals. Months with no record at all are absent, not zero. */
export function toMonthly(well: Well): Month[] {
  const groups = new Map<string, Day[]>()
  for (const d of well.days) {
    const t = d.date.slice(0, 7)
    const g = groups.get(t)
    if (g) g.push(d)
    else groups.set(t, [d])
  }
  const out: Month[] = []
  for (const [t, ds] of groups) {
    const sum = (f: 'oil' | 'gas' | 'water' | 'inject') => ds.reduce((a, d) => a + (d[f] ?? 0), 0)
    const calendarDays = daysIn(t)
    const recorded = well.cadence === 'monthly' ? calendarDays : ds.length
    const oil = sum('oil')
    const water = sum('water')
    const known = ds.some((d) => d.hours !== null)
    const running = known
      ? ds.reduce((a, d) => a + (d.hours ?? 0), 0) / 24
      : well.cadence === 'monthly'
        ? oil > 0 ? calendarDays : 0
        : ds.filter((d) => (d.oil ?? 0) > 0).length
    out.push({
      t, oil, water, gas: sum('gas'), inject: sum('inject'), recorded, calendarDays,
      uptime: Math.max(0, Math.min(1, running / recorded)),
      oilRate: running > 0 ? oil / running : 0,
      waterCut: oil + water > 0 ? Math.max(0, water / (oil + water)) : 0,
    })
  }
  return out.sort((a, b) => (a.t < b.t ? -1 : 1))
}

export const isProducer = (months: Month[]) => months.some((m) => m.oil > 0)

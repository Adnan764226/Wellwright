import scores from '../data/scores.json'
import volve from '../data/volve.csv?raw'
import { backtest, type Check } from '../engine/backtest'
import { isProducer, parseCsv, parseProduction, toMonthly, type Month, type Unit, type Well } from '../engine/data'
import { DEFAULT_COSTS, endOfProfit, type Life } from '../engine/economics'
import { findResets, forecast, MIN_MONTHS, producing, type Forecast } from '../engine/forecast'
import { quantile } from '../engine/random'
import { findWarnings, urgency, type Warning } from '../engine/warnings'
import { drawChart } from './chart'
import { $, bbl, bindSliders, esc, int, latest, money, monthName, pct, readTable, slider, type SliderSpec } from './util'

const SPECS: SliderSpec[] = [
  { key: 'oilPrice', label: 'Oil price, per barrel', min: 20, max: 140, step: 1, show: (v) => `$${v}` },
  { key: 'fixed', label: 'Cost to keep it running, per month', min: 0, max: 3e6, step: 25e3, show: money },
  { key: 'lifting', label: 'Lifting cost, per barrel of oil', min: 0, max: 40, step: 0.5, show: (v) => `$${v.toFixed(2)}` },
  { key: 'water', label: 'Water handling, per barrel of water', min: 0, max: 3, step: 0.05, show: (v) => `$${v.toFixed(2)}` },
  { key: 'gasPrice', label: 'Gas price, per 1,000 cubic feet', min: 0, max: 15, step: 0.25, show: (v) => `$${v.toFixed(2)}` },
  { key: 'royalty', label: 'Royalty', min: 0, max: 0.5, step: 0.01, show: pct },
]
const HORIZON = 360
interface Row { well: Well; months: Month[]; f: Forecast | { error: string }; life: Life | null; warnings: Warning[]; score: number }

export function checkView(root: HTMLElement) {
  const costs = { ...DEFAULT_COSTS }
  let source: 'volve' | 'mine' = 'volve'
  let rows: Row[] = []
  let skipped: string[] = []
  let current = ''
  let past = -1
  let span: 'recent' | 'all' = 'recent'
  let file: File | null = null

  root.innerHTML = `
    <section class="verdict" aria-live="polite"><h1 id="c-head"></h1><p id="c-sub"></p></section>
    <div class="work">
      <div class="stage">
        <div class="wellrow" id="c-wells" role="group" aria-label="Wells, most urgent first"></div>
        <div class="headrow"><h2>Oil output</h2><div class="seg" role="group" aria-label="Time shown"><button data-span="recent" aria-pressed="true">Recent years</button><button data-span="all" aria-pressed="false">Whole life</button></div></div><p class="lede" id="c-oilnote"></p>
        <div id="c-oil"></div>
        <label class="time slider"><span>Forecast as if today were</span><output id="c-when"></output><input type="range" id="c-past" min="0" step="1"></label>
        <p class="outcome" id="c-outcome" aria-live="polite"></p>
        <div class="pair"><div><h2>Water in the liquid</h2><div id="c-water"></div></div><div><h2>Monthly profit</h2><div id="c-profit"></div></div></div>
        <details><summary>Show the numbers</summary><div class="scroll" id="c-table"></div></details>
      </div>
      <aside class="panel">
        <label class="pick wide">Wells from <select id="c-src"><option value="volve">Volve field, 2008 to 2016 (real)</option><option value="mine" hidden>Your file</option></select></label>
        <div id="c-sliders">${SPECS.map((s) => slider(s, costs[s.key as keyof typeof costs])).join('')}</div>
        <p class="about">These prices and costs are examples. The Volve data does not include any.</p>
        <details class="up"><summary>Use your own well data</summary>
          <p>A .csv or .xlsx file, daily or monthly. It needs a date and an oil volume. Well name, running hours, gas and water are used if they are there.</p>
          <label class="pick wide">Volumes are in <select id="c-unit"><option value="bbl">barrels (gas in 1,000 cubic feet)</option><option value="sm3">cubic metres</option></select></label>
          <label class="button">Choose a file<input type="file" id="c-file" accept=".csv,.xlsx,.txt"></label>
          <p>It stays on your computer.</p><p class="msg" id="c-msg" role="status"></p>
        </details>
        <button class="button" id="c-print">Print or save a one-page report</button>
      </aside>
    </div>
    <section><h2>What needs attention</h2><ul class="warnings" id="c-warn"></ul></section>
    <section id="c-track"></section>
    <details class="explain" id="c-flags"></details>
    <details class="explain"><summary>How the forecast works, and what it leaves out</summary>
      <p>Wellwright fits a standard decline curve (exponential to harmonic) to the last two years of output, or to the months since output last jumped. Water is forecast from how fast its share has grown with each barrel produced.</p>
      <p>It then draws 300 possible futures, varying the scatter, the curve and the running time. “Low” and “high” are the values that 8 in 10 of those futures fall between. The spread was widened after a check against real outcomes showed that the first version was too sure of itself.</p>
      <p>The well stops paying at the first of three losing months in a row. The forecast cannot foresee repairs, new zones or a decision to close the whole field. Shutdown and clean-up costs are not included.</p>
    </details>`

  function load(wells: Well[]) {
    skipped = []
    rows = []
    for (const well of wells) {
      const months = toMonthly(well)
      if (!isProducer(months)) { skipped.push(well.name); continue }
      // records after the last oil are closure, not decline
      const lastOil = months.findLastIndex((m) => m.oil > 0)
      rows.push({ well, months, f: forecast(months.slice(0, lastOil + 1), HORIZON), life: null, warnings: [], score: 0 })
    }
    price()
    current = rows[0]?.well.name ?? ''
    select(current)
  }
  function price() {
    for (const w of rows) {
      w.life = 'error' in w.f ? null : endOfProfit(w.f, costs)
      w.warnings = findWarnings(w.well, w.months, w.life)
      w.score = urgency(w.warnings, w.life)
    }
    rows.sort((a, b) => b.score - a.score || (a.well.name < b.well.name ? -1 : 1))
  }
  const row = () => rows.find((w) => w.well.name === current)
  const live = (w: Row) => w.months.slice(0, w.months.findLastIndex((m) => m.oil > 0) + 1)

  function select(name: string) {
    current = name
    const w = row()
    if (!w) return
    const ms = live(w)
    const s = $<HTMLInputElement>('#c-past', root)
    s.min = String(Math.min(ms.length, Math.max(MIN_MONTHS, ms.findIndex((_, i) => producing(ms.slice(0, i + 1)).length >= MIN_MONTHS) + 1)))
    s.max = String(ms.length)
    s.value = s.max
    past = ms.length
    draw()
  }

  function status(w: Row): [string, string] {
    if (!w.life) return ['none', 'Too little history']
    if (w.life.status === 'losing-now') return ['act', 'Losing money']
    if (w.life.status === 'beyond') return ['ok', 'Pays for 30+ years']
    return [w.life.monthsLeft.mid <= 12 ? 'act' : w.life.monthsLeft.mid <= 36 ? 'watch' : 'ok', `Pays until ${monthName(w.life.mid!)}`]
  }

  function draw() {
    const w = row()
    if (!w) return
    $('#c-wells', root).innerHTML = rows.map((x) => { const [c, t] = status(x); return `<button data-well="${esc(x.well.name)}" aria-pressed="${x === w}"><b>${esc(x.well.name)}</b><span class="st ${c}">${t}</span></button>` }).join('') + (skipped.length ? `<p class="about">Not shown because they never produced oil: ${skipped.map(esc).join(', ')}.</p>` : '')

    const ms = live(w)
    const now = past >= ms.length
    const known = ms.slice(0, past)
    const later = ms.slice(past)
    const f = now ? w.f : forecast(known, HORIZON)
    const bad = 'error' in f
    const life = bad ? null : now ? w.life : endOfProfit(f, costs)
    const check: Check | null = !now && !bad ? ((c) => ('miss' in c ? c : null))(backtest(ms, later[0].t, Math.min(12, later.length))) : null
    const asOf = known[known.length - 1].t
    const nm = esc(w.well.name)

    const head = $('#c-head', root)
    const sub = $('#c-sub', root)
    if (!life || bad) {
      head.textContent = `${w.well.name} is too new to forecast.`
      sub.textContent = bad ? f.error : ''
    } else {
      const between = `Most likely between ${life.low ? monthName(life.low) : 'the end of the 30-year forecast'} and ${life.high ? monthName(life.high) : 'beyond the 30-year forecast'}`
      head.textContent = life.status === 'losing-now' ? `${w.well.name} no longer pays for itself.` : life.status === 'beyond' ? `${w.well.name} would still pay in 30 years.` : `${w.well.name} pays for itself until about ${monthName(life.mid!, 'long')}.`
      sub.innerHTML = `${life.status === 'losing-now' ? (life.high && life.monthsLeft.high >= 1 ? `At best it might last until ${monthName(life.high)}` : 'None of the likely futures turns a profit') : between}, at $${costs.oilPrice} oil and ${money(costs.fixed)} a month to run. ${life.value.mid > 0 ? `Middle estimate of the profit over that time: <b>${money(life.value.mid)}</b>.` : ''} ${source === 'volve' ? `Based on data to ${monthName(asOf)}; the field closed in September 2016.` : `Based on data to ${monthName(asOf)}.`}`
    }

    const ahead = bad ? 0 : Math.min(HORIZON, Math.max(24, later.length, Math.ceil(life!.monthsLeft.mid) + 12, Math.min(96, Math.ceil(life!.monthsLeft.high))))
    const axis = [...known.map((m) => m.t), ...(bad ? [] : f.months.slice(0, ahead))]
    const byMonth = new Map(ms.map((m) => [m.t, m]))
    const days = (t: string) => new Date(Date.UTC(+t.slice(0, 4), +t.slice(5), 0)).getUTCDate()
    const place = (v: ArrayLike<number>, g: (x: number, t: string) => number) => axis.map((t, i) => (i < known.length ? null : g(v[i - known.length], t)))
    const daily = (m?: Month) => (m ? bbl(m.oil / m.recorded) : null)
    const css = getComputedStyle(document.documentElement)
    const [c1, c2] = [css.getPropertyValue('--oil').trim(), css.getPropertyValue('--flare').trim()]
    const perDay = (x: number, t: string) => bbl(x) / days(t)
    const history = axis.map((t, i) => (i < known.length ? daily(byMonth.get(t)) : null))
    const actual = axis.map((t, i) => (i >= known.length - 1 && !now ? daily(byMonth.get(t)) : null))
    const resets = findResets(producing(known))
    const marks = resets.map((i) => ({ month: producing(known)[i].t, text: 'Output jumped' }))
    if (life?.mid && axis.includes(life.mid)) marks.push({ month: life.mid, text: 'Stops paying' })

    const cut = span === 'all' ? 0 : Math.max(0, known.length - 30)
    drawChart($('#c-oil', root), {
      label: `Oil output of ${w.well.name}, past and forecast, in barrels per day`, months: axis.slice(cut), height: 300, marks, fmt: int,
      lines: [{ name: 'Measured', color: c1, values: history.slice(cut) }, ...(bad ? [] : [{ name: 'Middle forecast', color: c1, values: place(f.oil.mid, perDay).slice(cut), dash: true }]), ...(now ? [] : [{ name: 'What really happened', color: c2, values: actual.slice(cut) }])],
      band: bad ? undefined : { name: '8 in 10 forecasts', color: c1, low: place(f.oil.low, perDay).slice(cut), high: place(f.oil.high, perDay).slice(cut) },
    })
    $('#c-oilnote', root).textContent = bad ? 'Average barrels per day.' : `Average barrels per day. Fitted to ${monthName(f.fitStart)} onwards; output is falling about ${pct(f.annualDecline)} a year.${f.borrowedDecline ? ' Output jumped too recently to judge its new decline, so the earlier one is used.' : ''}`
    $('#c-when', root).textContent = now ? `${monthName(asOf)} (latest)` : monthName(asOf)
    $('#c-past', root).setAttribute('aria-valuetext', monthName(asOf))
    $('#c-outcome', root).innerHTML = now
      ? bad ? '' : 'Drag back in time to hide what came next and test the forecast against it.'
      : check
        ? `<b>${check.inside ? 'The range held.' : 'The range missed.'}</b> Over the next ${check.actual.length} months ${nm} made ${int(bbl(check.total.actual))} barrels. The middle forecast was ${int(bbl(check.total.mid))}, ${Math.round(Math.abs(check.miss) * 100)}% too ${check.miss > 0 ? 'high' : 'low'}, with a range of ${int(bbl(check.total.low))} to ${int(bbl(check.total.high))}.${later.length < 6 ? ' That is a short test.' : ''}`
        : 'There is not enough history before this date for a forecast.'

    const share = (o: number, x: number) => (o + x > 0 ? x / (o + x) : 0)
    drawChart($('#c-water', root), {
      label: `Share of water in the liquid from ${w.well.name}`, months: axis, height: 190, max: 1, fmt: pct,
      lines: [{ name: 'Measured', color: css.getPropertyValue('--water').trim(), values: axis.map((t, i) => (i < known.length && byMonth.get(t) && byMonth.get(t)!.oil > 0 ? byMonth.get(t)!.waterCut : null)) }, ...(bad ? [] : [{ name: 'Forecast', color: css.getPropertyValue('--water').trim(), dash: true, values: axis.map((_, i) => (i < known.length ? null : share(f.oil.mid[i - known.length], f.water.mid[i - known.length]))) }])],
    })
    const pay = f && !bad && life ? life.profit : null
    const pm = bad ? [] : f.months.slice(0, ahead)
    const box = $('#c-profit', root)
    if (pay) drawChart(box, { label: `Forecast monthly profit of ${w.well.name}`, months: pm, height: 190, fmt: money, lines: [{ name: 'Middle', color: c1, values: pay.mid.slice(0, ahead), dash: true }], band: { name: '8 in 10 forecasts', color: c1, low: pay.low.slice(0, ahead), high: pay.high.slice(0, ahead) } })
    else box.innerHTML = '<p class="lede">No forecast yet.</p>'

    const warns = now ? w.warnings : findWarnings({ ...w.well, days: w.well.days.filter((d) => d.date.slice(0, 7) <= asOf) }, known, life)
    $('#c-warn', root).innerHTML = warns.map((x) => `<li class="${x.level}"><span class="st ${x.level === 'note' ? 'none' : x.level}">${{ act: 'Act', watch: 'Watch', note: 'Note' }[x.level]}</span><div><b>${esc(x.title)}</b><p>${esc(x.evidence)}</p></div></li>`).join('') || '<li><div><b>Nothing stands out.</b><p>No drops, water jumps or long shutdowns in recent months.</p></div></li>'

    $('#c-table', root).innerHTML = `<table><thead><tr><th>Month</th><th>Oil, bbl/day</th><th>Low</th><th>High</th><th>Water share</th><th>Profit</th></tr></thead><tbody>${axis.map((t, i) => { const j = i - known.length; const m = byMonth.get(t); return j < 0 ? `<tr><th>${monthName(t)}</th><td>${int(daily(m) ?? 0)}</td><td></td><td></td><td>${m ? pct(m.waterCut) : ''}</td><td></td></tr>` : `<tr class="fc"><th>${monthName(t)} (forecast)</th><td>${int(perDay((f as Forecast).oil.mid[j], t))}</td><td>${int(perDay((f as Forecast).oil.low[j], t))}</td><td>${int(perDay((f as Forecast).oil.high[j], t))}</td><td>${pct(share((f as Forecast).oil.mid[j], (f as Forecast).water.mid[j]))}</td><td>${money(life!.profit.mid[j])}</td></tr>` }).join('')}</tbody></table>`

    const flagged = w.well.days.filter((d) => d.flags.length)
    const n = (v: number | null) => (v === null ? 'blank' : v.toLocaleString('en-US', { maximumFractionDigits: 1 }))
    const fl = $('#c-flags', root)
    fl.hidden = !flagged.length
    fl.innerHTML = `<summary>Suspect rows in ${nm} (${flagged.length})</summary><p>These rows contradict themselves. They are shown as recorded and still counted. Volumes are in cubic metres.</p><div class="scroll"><table><thead><tr><th>Date</th><th>Problem</th><th>Hours</th><th>Oil</th><th>Water</th></tr></thead><tbody>${flagged.map((d) => `<tr><th>${d.date}</th><td>${d.flags.map(esc).join('; ')}</td><td>${n(d.hours)}</td><td>${n(d.oil)}</td><td>${n(d.water)}</td></tr>`).join('')}</tbody></table></div>`
  }

  function track() {
    const el = $('#c-track', root)
    el.hidden = source !== 'volve'
    const all = scores.wells.flatMap((w) => w.checks)
    const med = (v: number[]) => pct(quantile(v.map(Math.abs), 0.5))
    const line = (name: string, c: typeof all) => `<tr><th>${name}</th><td>${c.length}</td><td>${med(c.map((x) => x.miss))}</td><td>${med(c.map((x) => x.flatMiss))}</td><td>${c.filter((x) => x.inside).length} of ${c.length}</td></tr>`
    el.innerHTML = `<h2>How good are these forecasts?</h2>
      <p>Wellwright forecast the next 12 months from ${all.length} past dates, seeing only earlier data, and was compared with what the wells did. Its typical miss was <b>${med(all.map((x) => x.miss))}</b>. Assuming output stays level missed by ${med(all.map((x) => x.flatMiss))}. It did worse than that simple guess on F-11 and F-15 D.</p>
      <div class="scroll"><table class="score"><thead><tr><th>Well</th><th>Forecasts checked</th><th>Typical miss</th><th>If output stayed level</th><th>Inside the range</th></tr></thead><tbody>${scores.wells.map((w) => line(w.well, w.checks)).join('')}${line('All', all)}</tbody></table></div>
      <p class="lede">The range should hold 8 times in 10. Its width was set using these same wells; when each well was judged only by the others, it held ${scores.heldOut.inside} of ${scores.heldOut.of} times. The checks overlap in time, so they are not ${all.length} independent tests. F-5 produced oil for too short a time to check.</p>`
  }

  const redraw = latest(draw)
  root.addEventListener('click', (e) => {
    const sp = (e.target as HTMLElement).dataset.span
    if (sp) {
      span = sp as typeof span
      root.querySelectorAll<HTMLElement>('[data-span]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.span === sp)))
      draw()
    }
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-well]')
    if (b) {
      select(b.dataset.well!)
      root.querySelector<HTMLElement>('[data-well][aria-pressed=true]')?.focus()
    }
  })
  $<HTMLInputElement>('#c-past', root).oninput = (e) => ((past = Number((e.target as HTMLInputElement).value)), redraw())
  const reprice = latest(() => (price(), draw()))
  bindSliders($('#c-sliders', root), SPECS, (key, v) => ((costs[key as keyof typeof costs] = v), reprice()))
  async function fromFile() {
    if (!file) return
    const msg = $('#c-msg', root)
    try {
      const p = parseProduction(await readTable(file), $<HTMLSelectElement>('#c-unit', root).value as Unit)
      if (p.error) throw new Error(p.error)
      if (!p.wells.some((w) => w.days.some((d) => (d.oil ?? 0) > 0))) throw new Error('No oil production was found in this file.')
      source = 'mine'
      const s = $<HTMLSelectElement>('#c-src', root)
      s.querySelector<HTMLOptionElement>('[value=mine]')!.hidden = false
      s.value = 'mine'
      load(p.wells)
      track()
      msg.textContent = `Loaded ${p.wells.length} ${p.wells.length === 1 ? 'well' : 'wells'}. ${p.notes.join(' ')}`
    } catch (err) {
      msg.textContent = (err as Error).message
    }
  }
  $<HTMLInputElement>('#c-file', root).onchange = (e) => {
    file = (e.target as HTMLInputElement).files?.[0] ?? file
    ;(e.target as HTMLInputElement).value = ''
    void fromFile()
  }
  $<HTMLSelectElement>('#c-unit', root).onchange = () => { if (source === 'mine') void fromFile() }
  const sample = () => ((source = 'volve'), load(parseProduction(parseCsv(volve), 'sm3', 'europe').wells), track())
  $<HTMLSelectElement>('#c-src', root).onchange = (e) => ((e.target as HTMLSelectElement).value === 'mine' ? void fromFile() : sample())
  $('#c-print', root).onclick = () => print()
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw)
  let width = 0
  new ResizeObserver(([e]) => { if (Math.abs(e.contentRect.width - width) > 2) (width = e.contentRect.width), redraw() }).observe($('#c-oil', root))
  sample()
}

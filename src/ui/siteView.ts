import { EXAMPLES, exampleReservoir, gridFromPoints, oilColumn, parsePoints, type ExampleId, type Reservoir } from '../engine/reservoir'
import { chooseWells, DEFAULT_PHYSICS, DEFAULT_SITE_COSTS, riskTest, scoreMap, type Plan, type Site } from '../engine/siting'
import { contour, hex, paint, ramp, toMap, type Rgb } from './map'
import { $, bbl, bindSliders, chance, hideTip, int, latest, money, pct, readTable, showTip, slider, type SliderSpec } from './util'

const SPECS: SliderSpec[] = [
  { key: 'n', label: 'Wells you can afford', min: 1, max: 8, step: 1, show: String },
  { key: 'oilPrice', label: 'Oil price, per barrel', min: 20, max: 140, step: 1, show: (v) => `$${v}` },
  { key: 'drillBase', label: 'Cost to set up each well', min: 1e6, max: 60e6, step: 1e6, show: money },
  { key: 'drillMetre', label: 'Drilling cost, per metre', min: 1000, max: 40000, step: 500, show: (v) => `$${int(v)}` },
  { key: 'running', label: 'Running cost, per barrel', min: 2, max: 60, step: 1, show: (v) => `$${v}` },
]
const MORE: SliderSpec[] = [
  { key: 'reach', label: 'How far a well drains', min: 200, max: 1200, step: 50, show: (v) => `${v} m` },
  { key: 'recovery', label: 'Share of oil that can be recovered', min: 0.05, max: 0.6, step: 0.01, show: pct },
  { key: 'discount', label: 'Yearly discount rate', min: 0, max: 0.25, step: 0.01, show: pct },
  { key: 'royalty', label: 'Royalty', min: 0, max: 0.5, step: 0.01, show: pct },
]
type Layer = 'value' | 'oil' | 'perm' | 'known'
type Tool = 'look' | 'own' | 'block'
const LAYERS: Record<Layer, string> = { value: 'Profit from one well', oil: 'Oil-bearing thickness', perm: 'How easily oil flows', known: 'How well we know the rock' }

export function siteView(root: HTMLElement) {
  let r: Reservoir = exampleReservoir('dome')
  const costs = { ...DEFAULT_SITE_COSTS }
  const phys = { ...DEFAULT_PHYSICS }
  let n = 3
  let layer: Layer = 'value'
  let tool: Tool = 'look'
  let own: number | null = null
  let blocked = new Uint8Array(r.top.length)
  let map = new Float64Array()
  let plan: Plan = { picks: [], stopped: 'asked' }
  let risk = riskTest(r, [], costs, phys)
  let ownSite: Site | null = null
  let cursor = -1
  let upload: { file: File } | null = null

  root.innerHTML = `
    <section class="verdict" aria-live="polite"><h1 id="s-head"></h1><p id="s-sub"></p></section>
    <div class="work">
      <div class="stage">
        <div class="bar">
          <div class="seg" role="group" aria-label="Map tool">
            <button data-tool="look" aria-pressed="true">Look around</button>
            <button data-tool="own" aria-pressed="false">Try my own spot</button>
            <button data-tool="block" aria-pressed="false">Block an area</button>
          </div>
          <label class="pick">Show <select id="s-layer">${Object.entries(LAYERS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        </div>
        <p class="hint" id="s-hint"></p>
        <div class="mapwrap"><div class="map" id="s-map" tabindex="0" role="application" aria-label="Reservoir map. Use the arrow keys to move and Enter to use the chosen tool." aria-describedby="s-hint">
          <canvas></canvas><svg preserveAspectRatio="none"></svg>
        </div>
        <div class="scale" id="s-scale"></div></div>
        <p class="sr" id="s-live" aria-live="polite"></p>
      </div>
      <aside class="panel">
        <label class="pick wide">Reservoir <select id="s-res">${EXAMPLES.map((e) => `<option value="${e.id}">${e.name} (made up)</option>`).join('')}<option value="mine" hidden>Your data</option></select></label>
        <p class="about" id="s-about"></p>
        <div id="s-sliders">${SPECS.map((s) => slider(s, s.key === 'n' ? n : costs[s.key as keyof typeof costs])).join('')}
        <details><summary>More assumptions</summary>${MORE.map((s) => slider(s, s.key in phys ? phys[s.key as keyof typeof phys] : costs[s.key as keyof typeof costs])).join('')}</details></div>
        <details class="up"><summary>Use your own map data</summary>
          <p>A .csv or .xlsx file with one row per location and these columns: x, y, top depth, net thickness, porosity, oil saturation, permeability. Use metres, fractions and millidarcies.</p>
          <label class="field">Depth of the water level, m (optional)<input type="number" id="s-contact" inputmode="decimal"></label>
          <label class="button">Choose a file<input type="file" id="s-file" accept=".csv,.xlsx,.txt"></label>
          <p>It stays on your computer.</p><p class="msg" id="s-msg" role="status"></p>
        </details>
      </aside>
    </div>
    <section id="s-picks"></section>
    <details class="explain"><summary>How the spots are chosen, and what this leaves out</summary>
      <p>For every spot, Wellwright adds up the oil a well could reach, works out how fast the rock would let it flow, and turns that into a lifetime profit after drilling costs. It takes the best spot, removes the oil that well would drain, and looks again. Then it tries moving each well to see if the group does better.</p>
      <p>Each group is re-tested on 400 versions of the reservoir, with more or less oil, slower or faster rock and a higher or lower water level. Rock far from a measured point is varied more.</p>
      <p>It does not model faults that block flow, pressure falling over time, slanted wells or drilling hazards. Use it to compare ideas. It is not a basis for drilling a real well.</p>
    </details>`

  const mapEl = $('#s-map', root)
  const canvas = $<HTMLCanvasElement>('canvas', mapEl)
  const svg = $<SVGSVGElement>('svg', mapEl)
  const dark = matchMedia('(prefers-color-scheme: dark)')

  function legend(): { color: (k: number) => Rgb | null; html: string } {
    const seq = (dark.matches ? ['#1c2b2a', '#1d5d56', '#1fa195', '#a9ece0'] : ['#e6f3ef', '#8fd0c1', '#1c9a83', '#07473d']).map(hex)
    const grey = hex(dark.matches ? '#2b3131' : '#d5d9d8')
    const bar = `linear-gradient(90deg,${seq.map((c) => `rgb(${c})`).join(',')})`
    const show = (vals: ArrayLike<number>, lo: number, hi: number, fmt: (v: number) => string, log = false) => ({
      color: (k: number): Rgb | null => (!r.active[k] || Number.isNaN(vals[k]) ? (r.active[k] ? grey : null) : layer === 'value' && vals[k] <= 0 ? grey : ramp(seq, log ? Math.log(Math.max(vals[k], lo) / lo) / Math.log(hi / lo) : (vals[k] - lo) / (hi - lo || 1))),
      html: `${layer === 'value' ? `<span class="chip"></span><span>Loses money</span>` : ''}<span class="num">${fmt(lo)}</span><span class="grad" style="background:${bar}"></span><span class="num">${fmt(hi)}</span>`,
    })
    if (layer === 'value') return show(map, 0, Math.max(1, ...map.filter((v) => !Number.isNaN(v))), money)
    if (layer === 'oil') { const v = r.top.map((_, k) => oilColumn(r, k)); return show(v, 0, Math.max(...v), (x) => `${Math.round(x)} m`) }
    if (layer === 'perm') return show(r.perm, Math.max(1, Math.min(...r.perm)), Math.max(...r.perm), (x) => `${int(x)} mD`, true)
    return show(r.known, 0, 1, (x) => (x ? 'measured' : 'a guess'))
  }

  function drawMap() {
    if (map.length !== r.top.length) return // not calculated yet
    const l = legend()
    paint(canvas, r, l.color)
    mapEl.style.aspectRatio = `${r.nx} / ${r.ny}`
    mapEl.style.setProperty('--ratio', String(r.nx / r.ny))
    svg.setAttribute('viewBox', `0 0 ${r.nx} ${r.ny}`)
    let lo = Infinity, hi = -Infinity
    r.top.forEach((v, k) => { if (r.active[k]) (lo = Math.min(lo, v)), (hi = Math.max(hi, v)) })
    const step = [5, 10, 20, 25, 50, 100, 250].find((s) => (hi - lo) / s <= 9) ?? 500
    let s = ''
    for (let v = Math.ceil(lo / step) * step; v < hi; v += step) s += `<path class="iso" d="${contour(r, r.top, v)}"/>`
    if (r.contact !== null) s += `<path class="water" d="${contour(r, r.top, r.contact)}"/>`
    for (let k = 0; k < blocked.length; k++) if (blocked[k]) { const p = toMap(r, k); s += `<rect class="blocked" x="${p.x - 0.5}" y="${p.y - 0.5}" width="1.02" height="1.02"/>` }
    const R = phys.reach / r.cell
    for (const p of r.points) { const x = (p.x - r.x0) / r.cell, y = r.ny - (p.y - r.y0) / r.cell; if (r.points.length < 80) s += `<path class="point" d="M${x - 0.5} ${y}h1M${x} ${y - 0.5}v1"/>` }
    const pin = (k: number, cls: string, text: string) => { const p = toMap(r, k); return `<circle class="reach ${cls}" cx="${p.x}" cy="${p.y}" r="${R}"/><g class="pin ${cls}" transform="translate(${p.x} ${p.y}) scale(${r.nx / 56})"><circle r="1.55"/><text y=".62" text-anchor="middle">${text}</text></g>` }
    s += r.existing.map((k) => pin(k, 'old', '')).join('') + plan.picks.map((k, i) => pin(k, 'new', String(i + 1))).join('')
    if (own !== null) s += pin(own, 'own', 'A')
    if (cursor >= 0) { const p = toMap(r, cursor); s += `<rect class="cursor" x="${p.x - 0.8}" y="${p.y - 0.8}" width="1.6" height="1.6"/>` }
    svg.innerHTML = s
    const km = r.nx * r.cell > 3000 ? 1000 : r.nx * r.cell > 600 ? 200 : 50
    $('#s-scale', root).innerHTML = `<div class="ramp">${l.html}</div><div class="keys"><span><i class="k new"></i>Suggested well</span>${r.existing.length ? '<span><i class="k old"></i>Existing well</span>' : ''}${own !== null ? '<span><i class="k own"></i>Your spot</span>' : ''}<span><i class="k pt"></i>Measured point</span><span><i class="k iso"></i>Depth, every ${step} m</span>${r.contact === null ? '' : '<span><i class="k wat"></i>Water level</span>'}</div>`
    mapEl.querySelector('.km')?.remove()
    mapEl.insertAdjacentHTML('beforeend', `<span class="km" style="width:${(100 * km) / (r.nx * r.cell)}%">${km >= 1000 ? '1 km' : `${km} m`}</span>`)
  }

  function why(s: Site, i: number): string {
    const parts = [`${Math.round(s.column)} m of oil-bearing rock`, `${pct(s.por)} pore space`, `${int(s.perm)} mD`]
    if (s.aboveWater !== null) parts.push(`rock top ${Math.round(s.aboveWater)} m above the water`)
    const gap = s.nearest === null ? '' : s.nearest > 2 * phys.reach ? ` Its drainage area does not overlap any other well.` : ` It shares some oil with a well ${(s.nearest / 1000).toFixed(1)} km away, and still adds value.`
    const guess = s.known < 0.45 ? ' It is far from any measured point, so check the rock here first.' : ''
    return `${i === 0 ? 'The most valuable spot. ' : ''}${parts.join(', ')}.${gap}${guess}`
  }

  function drawPicks() {
    const s = risk.sites
    const head = $('#s-head', root)
    const sub = $('#s-sub', root)
    const what = r.madeUp ? 'on this made-up reservoir' : 'on your map'
    if (!s.length) {
      head.textContent = plan.stopped === 'no-room' ? 'Every spot is blocked.' : 'Don’t drill here at these prices.'
      sub.textContent = plan.stopped === 'no-room' ? 'Clear some of the blocked area to get a suggestion.' : 'No spot on the map earns back its drilling cost. Try a higher oil price or cheaper drilling.'
    } else {
      head.textContent = s.length === 1 ? 'Drill one well, at the spot marked 1.' : `Drill ${s.length} wells, starting at the spot marked 1.`
      sub.innerHTML = `Together they should earn <b>${money(risk.total.mid)}</b> after costs ${what}, and most likely between ${money(risk.total.low)} and ${money(risk.total.high)}.${plan.stopped !== 'asked' ? ` You could afford ${n}, but another well would lose money.` : ''}`
    }
    const rows = [...s.map((x, i) => ({ x, tag: String(i + 1), cls: 'new', text: why(x, i) })), ...(ownSite ? [{ x: ownSite, tag: 'A', cls: 'own', text: ownText(ownSite) }] : [])]
    const lo = Math.min(0, ...rows.map((q) => q.x.value.low))
    const hi = Math.max(1, ...rows.map((q) => q.x.value.high))
    const at = (v: number) => (100 * (v - lo)) / (hi - lo)
    $('#s-picks', root).innerHTML = rows.length ? `<h2>What each well should earn</h2><p class="lede">Dot: middle estimate. Bar: 8 in 10 simulated outcomes fall inside it.</p><ol class="wells">${rows.map(({ x, tag, cls, text }) => `
      <li><span class="tag ${cls}">${tag}</span>
      <div class="range" role="img" aria-label="Middle ${money(x.value.mid)}, from ${money(x.value.low)} to ${money(x.value.high)}"><i class="nil" style="left:${at(0)}%"></i><i class="span ${cls}" style="left:${at(x.value.low)}%;width:${at(x.value.high) - at(x.value.low)}%"></i><i class="mid ${cls}" style="left:${at(x.value.mid)}%"></i></div>
      <dl><div><dt>Profit</dt><dd>${money(x.value.mid)}</dd></div><div><dt>Range</dt><dd>${money(x.value.low)} to ${money(x.value.high)}</dd></div><div><dt>Chance it pays</dt><dd>${chance(x.chance)}</dd></div><div><dt>Pays above</dt><dd>${x.breakEven === null ? 'never' : `$${Math.ceil(x.breakEven)} oil`}</dd></div><div><dt>First output</dt><dd>${int(bbl(x.rate))} bbl/day</dd></div><div><dt>Drilling</dt><dd>${money(x.drillCost)}</dd></div></dl>
      <p>${text}</p></li>`).join('')}</ol><p class="lede">Prices and costs are your slider settings, not real quotes. “Chance it pays” covers uncertain rock only, not accidents or a well that fails while being drilled.</p>` : ''
  }
  function ownText(x: Site) {
    const top = Math.max(...map.filter((v) => !Number.isNaN(v)))
    const mine = map[own!]
    const gap = top - mine
    const lead = gap <= Math.abs(top) * 0.02 ? 'As good as the best spot on the map.' : `As a single well, it earns ${money(gap)} less than the best spot on the map.`
    return `Your spot, judged alone. ${lead} ${Math.round(x.column)} m of oil-bearing rock, ${pct(x.por)} pore space, ${int(x.perm)} mD.`
  }

  const compute = latest(() => {
    map = scoreMap(r, [], costs, phys, blocked) as Float64Array<ArrayBuffer>
    plan = chooseWells(r, n, costs, phys, blocked)
    risk = riskTest(r, plan.picks, costs, phys)
    // number them by the figure people see
    risk.sites.sort((a, b) => b.value.mid - a.value.mid)
    plan.picks = risk.sites.map((s) => s.k)
    if (own !== null && Number.isNaN(map[own])) own = null
    ownSite = own === null ? null : riskTest(r, [own], costs, phys).sites[0]
    drawMap()
    drawPicks()
  })
  function load(next: Reservoir) {
    r = next
    blocked = new Uint8Array(r.top.length)
    own = null
    cursor = -1
    const e = EXAMPLES.find((x) => x.name === r.name)
    $('#s-about', root).textContent = e && r.madeUp ? `${e.about} This reservoir is made up.` : `Built from your ${r.points.length} points by weighting the nearest ones most.`
    compute()
  }
  function setTool(t: Tool) {
    tool = t
    root.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)))
    mapEl.dataset.tool = t
    $('#s-hint', root).innerHTML = { look: 'Point at the map to see what one well would earn there.', own: 'Click the map to test a spot against the suggestions.', block: 'Drag over places where you cannot drill. <button class="link" id="s-clear">Clear blocked areas</button>' }[t]
  }

  const cellOf = (e: PointerEvent) => {
    const b = mapEl.getBoundingClientRect()
    const i = Math.floor(((e.clientX - b.left) / b.width) * r.nx)
    const j = r.ny - 1 - Math.floor(((e.clientY - b.top) / b.height) * r.ny)
    return i < 0 || j < 0 || i >= r.nx || j >= r.ny ? -1 : j * r.nx + i
  }
  const describe = (k: number) => {
    if (!r.active[k]) return ['No data here', '']
    const v = map[k]
    return [r.existing.includes(k) ? 'Existing well' : Number.isNaN(v) ? 'Blocked' : `${v < 0 ? 'Would lose' : 'Would earn'} ${money(Math.abs(v))}`, `${Math.round(oilColumn(r, k))} m of oil-bearing rock, ${int(r.perm[k])} mD, ${int(r.top[k])} m deep`]
  }
  const block = (k: number) => {
    const i = k % r.nx
    const j = (k - i) / r.nx
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (a * a + b * b <= 5 && i + a >= 0 && i + a < r.nx && j + b >= 0 && j + b < r.ny) blocked[(j + b) * r.nx + i + a] = 1
    drawMap()
  }
  const place = (k: number) => {
    if (!r.active[k] || Number.isNaN(map[k])) return
    own = k
    compute()
  }
  let painting = false
  mapEl.addEventListener('pointerdown', (e) => {
    const k = cellOf(e)
    if (k < 0) return
    if (tool === 'own') place(k)
    if (tool === 'block') (painting = true), mapEl.setPointerCapture(e.pointerId), block(k)
  })
  mapEl.addEventListener('pointermove', (e) => {
    const k = cellOf(e)
    if (k < 0) return hideTip()
    if (painting) return block(k)
    const [a, b] = describe(k)
    showTip(`<strong>${a}</strong><div>${b}</div>`, e.clientX, e.clientY)
  })
  const stop = () => { if (painting) (painting = false), compute() }
  mapEl.addEventListener('pointerup', stop)
  mapEl.addEventListener('pointercancel', stop)
  mapEl.addEventListener('pointerleave', hideTip)
  mapEl.addEventListener('keydown', (e) => {
    const d = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: r.nx, ArrowDown: -r.nx } as Record<string, number>)[e.key]
    if (d !== undefined) {
      e.preventDefault()
      if (cursor < 0) cursor = plan.picks[0] ?? Math.floor(r.ny / 2) * r.nx + (r.nx >> 1)
      else {
        const next = cursor + d
        if (next >= 0 && next < r.top.length && (Math.abs(d) !== 1 || Math.floor(next / r.nx) === Math.floor(cursor / r.nx))) cursor = next
      }
      drawMap()
      $('#s-live', root).textContent = describe(cursor).join('. ')
    } else if ((e.key === 'Enter' || e.key === ' ') && cursor >= 0 && tool !== 'look') {
      e.preventDefault()
      if (tool === 'own') place(cursor)
      else block(cursor), compute()
    }
  })

  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    if (t.dataset.tool) setTool(t.dataset.tool as Tool)
    if (t.id === 's-clear') blocked.fill(0), compute()
  })
  $<HTMLSelectElement>('#s-layer', root).onchange = (e) => ((layer = (e.target as HTMLSelectElement).value as Layer), drawMap())
  $<HTMLSelectElement>('#s-res', root).onchange = (e) => {
    const v = (e.target as HTMLSelectElement).value
    if (v === 'mine') void fromFile()
    else load(exampleReservoir(v as ExampleId))
  }
  async function fromFile() {
    if (!upload) return
    const msg = $('#s-msg', root)
    try {
      const got = parsePoints(await readTable(upload.file))
      if ('error' in got) throw new Error(got.error)
      const c = $<HTMLInputElement>('#s-contact', root).value
      const g = gridFromPoints(got.points, c === '' ? null : Number(c))
      if ('error' in g) throw new Error(g.error)
      msg.textContent = `Loaded ${g.points.length} locations. ${got.notes.join(' ')}`
      const sel = $<HTMLSelectElement>('#s-res', root)
      sel.querySelector<HTMLOptionElement>('[value=mine]')!.hidden = false
      sel.value = 'mine'
      load(g)
    } catch (err) {
      msg.textContent = (err as Error).message
    }
  }
  $<HTMLInputElement>('#s-file', root).onchange = (e) => {
    const f = (e.target as HTMLInputElement).files?.[0]
    if (f) (upload = { file: f }), void fromFile()
    ;(e.target as HTMLInputElement).value = ''
  }
  $<HTMLInputElement>('#s-contact', root).onchange = () => { if (!r.madeUp) void fromFile() }
  bindSliders($('#s-sliders', root), [...SPECS, ...MORE], (key, v) => {
    if (key === 'n') n = v
    else if (key in phys) phys[key as keyof typeof phys] = v
    else costs[key as keyof typeof costs] = v
    compute()
  })
  dark.addEventListener('change', drawMap)
  setTool('look')
  load(r)
}

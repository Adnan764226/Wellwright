import readXlsx from 'read-excel-file/universal-single-thread'
import { BBL_PER_SM3, parseCsv, type Cell } from '../engine/data'

export const $ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
export const int = (n: number) => Math.round(n).toLocaleString('en-US')
export const pct = (n: number) => `${Math.round(n * 100)}%`
export const bbl = (sm3: number) => sm3 * BBL_PER_SM3
export function money(n: number): string {
  const a = Math.abs(n)
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(1)}B` : a >= 1e7 ? `${Math.round(a / 1e6)}M` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${Math.round(a / 1e3)}K` : `${Math.round(a)}`
  return `${n < 0 && !/^[0.]+[BMK]?$/.test(s) ? '−' : ''}$${s}`
}
export const chance = (p: number) => (p > 0.99 ? 'over 99%' : p < 0.01 ? 'under 1%' : pct(p))
export const monthName = (t: string, style: 'short' | 'long' = 'short') =>
  new Date(`${t}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: style, year: 'numeric', timeZone: 'UTC' })

export interface SliderSpec { key: string; label: string; min: number; max: number; step: number; show: (v: number) => string }
export const slider = (s: SliderSpec, value: number) => `
  <label class="slider"><span>${s.label}</span><output>${s.show(value)}</output>
  <input type="range" data-key="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${value}" aria-valuetext="${esc(s.show(value))}"></label>`
export function bindSliders(root: HTMLElement, specs: SliderSpec[], onChange: (key: string, v: number) => void) {
  root.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement
    const s = specs.find((x) => x.key === t.dataset.key)
    if (!s) return
    const v = Number(t.value)
    t.previousElementSibling!.textContent = s.show(v)
    t.setAttribute('aria-valuetext', s.show(v))
    onChange(s.key, v)
  })
}

/** Runs the latest request once per frame, so dragging stays smooth. */
export function latest(f: () => void) {
  let queued = false
  return () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      f()
    })
  }
}

export async function readTable(file: File): Promise<Cell[][]> {
  if (/\.xls$/i.test(file.name)) throw new Error('This is the old .xls format. Save it as .xlsx or .csv and try again.')
  if (/\.xlsx$/i.test(file.name)) {
    try {
      const sheets = (await readXlsx(await file.arrayBuffer())) as unknown as { data: Cell[][] }[]
      return sheets[0].data
    } catch {
      throw new Error('This spreadsheet could not be opened. Try saving it as .csv.')
    }
  }
  return parseCsv(await file.text())
}

let tip: HTMLElement | null = null
export function showTip(html: string, x: number, y: number) {
  if (!tip) {
    tip = document.createElement('div')
    tip.className = 'tip'
    tip.setAttribute('aria-hidden', 'true')
    document.body.append(tip)
  }
  tip.innerHTML = html
  tip.hidden = false
  const r = tip.getBoundingClientRect()
  tip.style.left = `${Math.max(8, Math.min(innerWidth - r.width - 8, x + 14))}px`
  tip.style.top = `${y + 18 + r.height > innerHeight ? y - r.height - 12 : y + 18}px`
}
export const hideTip = () => { if (tip) tip.hidden = true }

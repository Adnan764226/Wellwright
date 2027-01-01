import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { dayLength, parseCsv, parseProduction, toMonthly } from '../src/engine/data'

const csv = (s: string, unit: 'sm3' | 'bbl' = 'sm3', clock: 'europe' | 'unknown' = 'europe') => parseProduction(parseCsv(s), unit, clock)

describe('reading files', () => {
  it('finds columns by common names and skips title rows', () => {
    const p = csv('Field report,,\nWell Name,Date,Oil (bbl),Water_Vol\nA-1,2016-01-01,62.898,0\n', 'bbl')
    expect(p.error).toBeUndefined()
    expect(p.wells[0].name).toBe('A-1')
    expect(p.wells[0].days[0].oil).toBeCloseTo(10)
  })
  it('reads monthly tables with a units row', () => {
    const p = csv('Wellbore name,Year,Month,On Stream,Oil\n,,,hrs,Sm3\nB,2015,1,700,"1,200.5"\nB,2015,2,600,1100\nB,2015,3,600,1000\n')
    expect(p.wells[0].cadence).toBe('monthly')
    expect(p.notes).toEqual([])
    expect(toMonthly(p.wells[0])[0].oil).toBeCloseTo(1200.5)
  })
  it('works out day-first and month-first dates', () => {
    expect(csv('Date,Oil\n31/01/2016,1\n').wells[0].days[0].date).toBe('2016-01-31')
    expect(csv('Date,Oil\n01/31/2016,1\n').wells[0].days[0].date).toBe('2016-01-31')
    expect(csv('Date,Oil\n03/04/2016,1\n').notes[0]).toMatch(/day first/)
    expect(csv('Date,Oil\n31/01/2016,1\n01/31/2016,1\n').error).toMatch(/mix/)
  })
  it('names the problem in a bad file', () => {
    expect(csv('Date,Pressure\n2016-01-01,5\n').error).toMatch(/oil volume column/)
    expect(csv('').error).toMatch(/empty/)
    expect(csv('Date,Oil\nsoon,5\n').error).toMatch(/date/)
    const p = csv('Date,Oil\n2016-01-01,oops\n2016-01-01,4\nsoon,5\n')
    expect(p.notes.join(' ')).toMatch(/1 oil values were not numbers.*1 rows repeated/)
    expect(p.notes.join(' ')).toMatch(/1 rows were left out/)
  })
})

describe('flags', () => {
  const flags = (row: string, clock: 'europe' | 'unknown' = 'europe') => csv(`Date,Hours,Oil,Water\n${row}\n`, 'sm3', clock).wells[0].days[0].flags
  it('knows clock-change days', () => {
    expect(dayLength('2014-10-26', 'europe')).toBe(25)
    expect(dayLength('2015-03-29', 'europe')).toBe(23)
    expect(flags('2014-10-26,25,10,0')).toEqual([])
    expect(flags('2014-10-27,25,10,0')[0]).toMatch(/More running hours/)
    expect(flags('2015-03-29,24,10,0')[0]).toMatch(/\(23\)/)
    expect(flags('2015-03-29,24,10,0', 'unknown')).toEqual([])
  })
  it('flags contradictions but keeps the values', () => {
    expect(flags('2015-01-01,0,10,0')).toEqual(['Volume with zero running hours'])
    expect(flags('2015-01-01,5,0,0')).toEqual(['Running hours with no volume'])
    const d = csv('Date,Hours,Oil,Water\n2015-01-01,24,10,-3\n').wells[0].days[0]
    expect(d.flags).toEqual(['Negative volume'])
    expect(d.water).toBe(-3)
  })
})

describe('monthly totals', () => {
  it('does not treat missing days as zero', () => {
    const m = toMonthly(csv('Date,Hours,Oil\n2015-01-01,24,10\n2015-01-02,12,5\n').wells[0])[0]
    expect(m.recorded).toBe(2)
    expect(m.uptime).toBeCloseTo(0.75)
    expect(m.oilRate).toBeCloseTo(10)
  })
})

describe('the real Volve file', () => {
  const p = csv(readFileSync('src/data/volve.csv', 'utf8'))
  const all = p.wells.flatMap((w) => w.days)
  it('has every row and well', () => {
    expect(all.length).toBe(15634)
    expect(p.wells.map((w) => w.name).sort()).toEqual(['15/9-F-1 C', '15/9-F-11', '15/9-F-12', '15/9-F-14', '15/9-F-15 D', '15/9-F-4', '15/9-F-5'])
    expect(p.notes).toEqual([])
  })
  it('flags the 79 contradicting rows an independent study found', () => {
    const count = (s: string) => all.filter((d) => d.flags.some((f) => f.startsWith(s))).length
    expect(count('Volume with zero')).toBe(34)
    expect(count('Running hours with no')).toBe(16)
    expect(count('Negative volume')).toBe(4)
    expect(count('Labelled as an injector')).toBe(18)
    expect(count('More running hours')).toBe(7)
    expect(all.filter((d) => d.flags.length).length).toBe(79)
  })
  it('matches the published field total of about 10 million Sm3', () => {
    expect(all.reduce((a, d) => a + (d.oil ?? 0), 0) / 1e6).toBeCloseTo(10.04, 2)
  })
})

import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import writeXlsx from 'write-excel-file/node'
import readXlsx from 'read-excel-file/universal-single-thread'
import { parseProduction, type Cell } from '../src/engine/data'

it('reads a real Excel file with real dates', async () => {
  const path = join(tmpdir(), `wellwright-${process.pid}.xlsx`)
  const rows = [['Well', 'Date', 'Oil'], ...Array.from({ length: 8 }, (_, i) => ['B-7', new Date(Date.UTC(2020, i, 1)), 1000 - i * 50])]
  await writeXlsx(rows.map((r) => r.map((value) => (value instanceof Date ? { value, type: Date, format: 'yyyy-mm-dd' } : { value }))) as never).toFile(path)
  const buf = readFileSync(path)
  rmSync(path)
  const sheets = (await readXlsx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer)) as unknown as { data: Cell[][] }[]
  const p = parseProduction(sheets[0].data, 'bbl')
  expect(p.error).toBeUndefined()
  expect(p.wells[0]).toMatchObject({ name: 'B-7', cadence: 'monthly' })
  expect(p.wells[0].days.map((d) => d.date).slice(0, 2)).toEqual(['2020-01-01', '2020-02-01'])
})

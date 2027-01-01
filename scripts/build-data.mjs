// Converts the downloaded Volve daily table into the small CSV the page loads. Values are unchanged.
// Usage: node scripts/build-data.mjs <path to Daily_Production_Data.parquet>
import { writeFileSync } from 'node:fs'
import { parquetReadObjects, asyncBufferFromFile } from 'hyparquet'
import { compressors } from 'hyparquet-compressors'

const source = process.argv[2] ?? 'data/raw/Daily_Production_Data.parquet'
const [head, ...rows] = await parquetReadObjects({ file: await asyncBufferFromFile(source), compressors })
if (rows.length !== 15634) throw new Error(`Expected 15,634 rows, found ${rows.length}`)

const keep = ['NPD_WELL_BORE_NAME', 'DATEPRD', 'ON_STREAM_HRS', 'BORE_OIL_VOL', 'BORE_GAS_VOL', 'BORE_WAT_VOL', 'BORE_WI_VOL', 'FLOW_KIND', 'WELL_TYPE']
const key = Object.fromEntries(Object.entries(head).map(([k, v]) => [v, k]))
for (const k of keep) if (!key[k]) throw new Error(`Column ${k} is missing`)
const lines = rows.map((r) => keep.map((k) => (k === 'DATEPRD' ? r[key[k]].slice(0, 10) : (r[key[k]] ?? ''))).join(','))
writeFileSync('src/data/volve.csv', [keep.join(','), ...lines].join('\n') + '\n')
console.log(`Wrote src/data/volve.csv with ${lines.length} rows`)

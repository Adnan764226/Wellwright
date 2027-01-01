# Wellwright Implementation Plan

> **For agentic workers:** use superpowers:executing-plans, task by task.

**Goal:** One self-contained web page with two tools: choose well locations, and judge how long a well is worth running.
**Architecture:** Pure TypeScript calculation modules in `src/engine`, with no page code in them. Views in `src/ui` call them. Vite inlines everything into one HTML file.
**Tech stack:** TypeScript, Vite, Vitest, hyparquet (data script only), read-excel-file (uploads).
**Spec:** [design.md](design.md)

## Global constraints

- Internal units: m, Sm3, days. Display: barrels and US dollars. 1 Sm3 = 6.2898 bbl.
- Every forecast has low, middle and high values (10th, 50th, 90th percentile).
- Costs and prices are labelled as assumptions wherever a result uses them.
- Suspect rows are flagged, never silently changed. A missing day is not a zero.
- Example reservoirs are labelled as made up.
- Credit Equinor and the former partners with a link to the terms. No promotional use of their names.
- No network requests at run time. Uploads stay in the page.
- Randomness is seeded, so the same inputs give the same answer.

## Review focus

1. Upload with unknown headers, blank cells or text dates: a message names the problem. (Task 1)
2. A well with under 6 producing months: "not enough history", no invented forecast. (Task 2)
3. A well already losing money, or still profitable at the 30-year limit: say so, not a fake date. (Task 3)
4. No spot makes money, or every spot is blocked: recommend no wells and explain. (Task 5)
5. Map points in a line, duplicated, or too few: refuse with a reason. (Task 5)

## Tasks

### 1. Data: `src/engine/data.ts`, `scripts/build-data.mjs`
Produces `parseProduction(rows: Cell[][], unit): {wells: Well[], problems: string[]}`, `toMonthly(well): Month[]`.
`Day {date, hours, oil, gas, water, inject, flags[]}`; `Month {t, oil, gas, water, days, uptime, oilRate, waterCut}`.
- [x] Tests: header aliases, daily and monthly input, barrels to Sm3, 25-hour day accepted only on the October clock change, zero-hour volume flagged, negative water flagged and kept, missing day not counted as zero, bad file message.
- [x] Implement; build script writes `src/data/volve.csv` and checks 15,634 rows.

### 2. Forecast: `src/engine/forecast.ts`
Produces `forecast(months, horizon, seed): Forecast | {error}` with `oil`, `water`, `gas` paths, `fitStart`, `decline`, `b`.
- [x] Tests: recovers known exponential and hyperbolic declines within 5%; fits after a reset; low <= middle <= high; same seed gives same answer; under 6 months gives an error.
- [x] Implement Arps fit on log rate, reset detection, water-oil ratio against cumulative oil, bootstrap range.

### 3. Economics and warnings: `src/engine/economics.ts`, `src/engine/warnings.ts`
Produces `endOfProfit(forecast, costs)`, `findWarnings(well, months): Warning[]`, `rankWells(...)`.
- [x] Tests: hand-worked monthly profit; higher price never shortens life; already-losing and beyond-limit cases; drop, water rise and shutdown each fire on made-up data and stay quiet on a smooth decline.

### 4. Past-date check: `src/engine/backtest.ts`
Produces `backtest(months, cutoff, horizon)`, `scoreAll(wells)`: error, share inside range, comparison with a flat guess.
- [x] Tests: no data after the cutoff can change the forecast; perfect decline scores near zero error.
- [x] Run on real wells and record results unedited.

### 5. Siting: `src/engine/reservoir.ts`, `src/engine/siting.ts`
Produces `gridFromPoints`, `exampleReservoir(id)`, `scoreMap(res, wells, econ)`, `chooseWells(res, n, econ, blocked)`, `riskTest(res, picks, econ)`.
- [x] Tests: hand-worked oil in place and inflow rate; one rich patch is found; second well avoids the first; blocked cells never chosen; picks reach at least 95% of exhaustive-search profit on a small map; no-profit map gives no wells; bad points refused.

### 6. Site: `index.html`, `src/ui/*`, `src/style.css`
- [x] Two tools, sample data, uploads, sliders, maps and charts, printable report, download button, light and dark, phone width, keyboard.
- [x] Build to one file; confirm no outside requests and that it opens from disk.

### 7. Check and README
- [x] Drive both tools in the browser, at phone width and in dark mode. Fix what is found.
- [x] README: method, limits, results, data credit, how to rebuild.

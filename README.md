# Wellwright

Two tools for thinking about oil wells, in one web page that also works offline.

**[Open Wellwright](https://adnan764226.github.io/Wellwright/)**

- **Where to drill:** picks the best spots on a reservoir map for the wells you can afford.
- **When to stop:** forecasts a well's output and finds the month it stops paying for itself.

Everything runs in the browser. Files you upload never leave your computer.

## Try it

Use the link above, or open `wellwright.html`. It is the whole app in one file. **Download the app** on the page saves the same file.

To work on it (needs Node 22 or later):

```bash
npm install
npm run dev
```

`npm test` runs the tests and `npm run build` remakes `wellwright.html`.

## How good are the forecasts?

The Volve field closed in 2016, so its wells' real outcomes are known. Wellwright forecast the next 12 months from 62 past dates, seeing only earlier data each time.

| Well | Forecasts checked | Typical miss | If output stayed level | Real result inside the range |
|---|---|---|---|---|
| F-1 C | 1 | 15% | 75% | 1 |
| F-11 | 6 | 32% | 27% | 4 |
| F-12 | 27 | 21% | 46% | 18 |
| F-14 | 25 | 15% | 40% | 25 |
| F-15 D | 3 | 24% | 18% | 2 |
| **All** | **62** | **18%** | **40%** | **50** |

- **It loses to the simple guess on F-11 and F-15 D.** Both had too little steady decline to learn from, and few checks.
- **The first version's range was too narrow.** It held about 55% of outcomes instead of 80%. I added an allowance for the curve itself being wrong. Judging each well with a value set only by the others, the range held 50 of 62 times (81%).
- **These are not 62 independent tests.** They overlap in time and come from five wells in one field. Other fields may behave differently.

Run `npm run calibrate` to reproduce this.

## How it works

**When to stop.** An Arps decline curve is fitted to the last 24 producing months, or to the months since output last jumped. F-12 shows why: its output jumped about fivefold in January 2015. Water is forecast from how its ratio to oil grows with each barrel produced. 300 simulated futures give the low, middle and high cases. The well stops paying at the first of three losing months in a row.

**Where to drill.** Each spot is valued from the oil a well can reach, its starting rate (Darcy radial inflow) and its discounted profit after drilling. Wells are added one at a time, each taking the oil it would drain, and are then moved if that helps the group. On small test maps this gets within 5% of checking every possible pair. Each plan is re-tested on 400 variations of the rock.

The code that calculates is in `src/engine`, separate from the page in `src/ui`.

## Limits

- **Prices and costs are examples.** The Volve data has none.
- **The example reservoirs are made up.** The Volve production file has no maps or rock data, so Wellwright makes no claim about where to drill at Volve.
- **Left out:** faults that block flow, pressure changes over time, slanted wells, drilling hazards, repairs, and clean-up costs.
- It is a learning project, not engineering or investment advice.

## Data

`src/data/volve.csv` holds all 15,634 daily rows with unchanged values and fewer columns. The page flags 79 rows that contradict themselves and keeps them. That matches [an independent study](https://tesseractsemantics.com/research/volve-daily-data-defects).

To rebuild it, download `volve-production.zip` from [Open Well Data on Zenodo](https://doi.org/10.5281/zenodo.24921750), put `Daily_Production_Data.parquet` in `data/raw/`, and run `npm run data`.

Contains data from the Volve field, made available by Equinor and the former Volve licence partners (ExxonMobil Exploration & Production Norway AS and Bayerngas Norge AS) under these [terms and conditions](https://equinoropendata.blob.core.windows.net/disclaimers/HRS%20and%20Terms%20and%20conditions%20for%20license%20to%20data%20-%20Volve.pdf). The data may not be sold. They have not reviewed or endorsed this project. See also `data/VOLVE-DATA-LICENCE.txt`.

## Licence

The code is under the [MIT License](LICENSE). That does not cover the Volve data in `src/data/volve.csv` and inside `wellwright.html`, which stays under the terms above, or the Archivo typeface, which is under the SIL Open Font License.

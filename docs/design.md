# Wellwright: design

Two tools on one site: **Site a well** (where to drill) and **Check a well**
(when to stop). "Wright" means a builder, as in shipwright.

Date: 2027-01-01

## Purpose

A portfolio project. A web page takes a well's production history and answers
one question: **how long is this well worth running, and how sure are we?**

A reviewer should be able to open a link, understand a real well within a
minute, then read the code and find it careful.

## What was agreed

- A portfolio piece, built around real Volve field data, with solid engineering.
- Input: upload a spreadsheet of daily or monthly oil, gas and water volumes, or
  open a built-in sample well.
- Forecast: past production plus expected decline, with low, middle and high cases.
- Profit: sliders for oil price, running costs and royalty; monthly profit and
  the date the well stops paying for itself.
- Warnings: sudden drops, rising water, shutdowns, each explained in plain words.
- Comparison: several wells ranked by which needs attention first.
- Report: a one-page summary to share.
- Every forecast shows its uncertainty. Every warning shows its numbers.

## Approved addition: check the forecast against what happened

Volve production ran from 2007 to 2016 and has ended, so the real outcome is
known. The page will let you pick a past date, forecast using only the data
before it, and compare the result with what the well then did. It reports the
error, how often reality fell inside the low-high range, and whether the method
beat a simple "carry on at the current rate" guess.

Results are published as they come out, including the poor ones.

## Added 2027-01-01: Site a well

Asked for: an app that calculates where to build wells, included in the site,
downloadable, with a good name. The rest of this section is the builder's calls.

**What it does.** You open an example reservoir or upload map points, set the
costs, and choose how many wells you can afford. It marks the best spots on a
map, in order, and says why each was chosen. You can place your own well to
compare it, and paint areas where drilling is not allowed.

**How it decides.** For every spot on the map:

1. Oil reachable from there: rock area x thickness x porosity x oil share, less
   what neighbouring wells already drain.
2. Starting rate from the standard radial inflow (Darcy) equation.
3. Lifetime profit: production declining from that rate, discounted, less the
   drilling cost, which rises with depth.

It picks the best spot, removes the oil that well would drain, and repeats. It
then tries moving each well to see if the set improves. It stops early when no
remaining spot makes money, and says so.

**Uncertainty.** Each pick is re-tested on many plausible versions of the
reservoir. The page shows the low, middle and high profit and the chance of
making money. Spots far from any measured point are treated as less certain.

**Honesty.** The production file has no maps or rock data, so this tool uses
made-up example reservoirs, labelled as made up, or the visitor's own data. It
never presents a location as a real Volve recommendation. It is a screening aid:
it does not model faults that block flow, pressure over time or drilling hazards.

**Upload columns:** x, y, top depth, net thickness, porosity, oil saturation,
permeability (metres, fractions, millidarcies).

## Added 2027-01-01: download

The whole site is one HTML file. A "Download" button saves it, and it then works
offline by double-clicking, with both tools and the sample wells inside.

## Findings from the real file

- F-12's water share fell from 96% to 31% in January 2015 and oil rose about
  fivefold. The forecast must detect a reset and fit only what came after it.
- Water share climbs steadily in every main well, so water is forecast too, and
  handling it costs money.
- F-4 never produced oil. F-5 produced for five months, too short to score.

## Not in the first version

- Live sensor connections
- Machine-learning predictions
- Accounts, or a server that stores data
- Reserves certification or investment advice

## It has failed if

- It shows a single confident number with no range.
- Assumed costs look like real Volve costs.
- Bad source rows are silently changed or dropped.

## The data

Source: Volve daily and monthly production, Open Well Data copy v1.4.1,
<https://doi.org/10.5281/zenodo.24921750>. Values are unchanged from the original.

Reported facts the design depends on, to be re-checked once the file is here:

- 15,634 daily rows, 7 wellbores. Volumes are in standard cubic metres (Sm3).
- F-4 is a water injector. F-5 was an injector until April 2016, then a producer.
  Role is therefore decided by date, not by well.
- One published study found 79 self-contradicting rows, such as volumes with zero
  running hours and negative water. It also found 228 missing well-days.
- Days with 25 running hours can be correct: they are autumn clock-change days.

Suspect rows are kept, flagged and listed on the page with the reason.
Missing days are treated as missing, never as zero.

**The data contains no prices or costs.** Slider defaults are illustrative
assumptions and are labelled that way beside the result.

## Licence duties

Terms: [Equinor terms for the Volve data](https://equinoropendata.blob.core.windows.net/disclaimers/HRS%20and%20Terms%20and%20conditions%20for%20license%20to%20data%20-%20Volve.pdf)

- Use and sharing are allowed, including commercially. Selling the data is not.
- Credit Equinor and the former licence partners (ExxonMobil Exploration &
  Production Norway AS, Bayerngas Norge AS) and link the terms, on the page and
  in the README.
- Do not use the companies' names to promote the project. The project is called
  "Wellwright", and Volve appears only as the data source.
- The code gets its own licence, separate from the data's.

## Approaches

| | Trade-off |
|---|---|
| **A. Web page that does everything in the browser (chosen)** | One link, free to host, and uploaded data never leaves the visitor's computer. The maths is written in TypeScript, without Python's science libraries. |
| B. Python calculations behind a web page | Familiar to data teams, but needs a running server, and uploads would leave the visitor's computer. |
| C. Python notebook | Quickest to make, but reviewers read it rather than use it, and similar Volve notebooks already exist. |

A was the web page described in the conversation and approved there. Running
entirely in the browser is the builder's call.

## How it is built (builder's calls)

- TypeScript and Vite, published as a static site.
- The calculation code is separate from the page and tested on its own:
  - `data`: read, validate and flag rows
  - `forecast`: standard decline curves (exponential, hyperbolic, harmonic) and
    the low-high range
  - `economics`: monthly profit and the end-of-profit date
  - `warnings`: the rules and the evidence for each
  - `backtest`: forecast from a past date and score it
  - `siting`: score every spot, choose a set of wells, test the uncertainty
- Tests use made-up wells whose correct answer is known, plus the real wells.
- A script converts the downloaded file into the small file the page loads, so
  anyone can reproduce it from the source.

## Done means

1. The sample wells load with no setup, and an uploaded file works too.
2. Changing a slider updates the end-of-profit date at once.
3. Forecast code recovers the known answer on made-up wells.
4. The past-date check runs on every well with enough history, and its scores are
   shown on the page.
5. Every flagged row and warning can be traced to its source numbers.
6. The page works on a phone, by keyboard, and in light and dark mode.
7. The well picker finds the best spot when the answer is known in advance, and
   its picks are close to an exhaustive search on small maps.
8. The downloaded file works with no internet.
9. The README explains the method, limits, results and data credit.

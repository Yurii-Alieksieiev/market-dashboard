# Market Simulator

A realtime fintech dashboard built with Angular. A WebAssembly generator (written in AssemblyScript) runs inside a Web Worker and produces simulated trades; the app turns them into live per-instrument metrics.

- **Repository:** https://github.com/Yurii-Alieksieiev/market-dashboard
- **Live demo:** https://yurii-alieksieiev.github.io/market-dashboard/

Every push to `main` is built, tested and deployed automatically (see [Deployment](#deployment)).

## Features

**Dashboard** – one row per instrument (ALFA, BETA, …) with:

| Metric | Calculation |
| --- | --- |
| Last price | price of the latest trade |
| Spread | `ask − bid` of the latest snapshot |
| Volume | sum of all trade quantities since the run started |
| VWAP | `Σ(price × qty) / Σ qty` since the run started |
| Imbalance | `(bidQty − askQty) / (bidQty + askQty)` from the latest snapshot |

Values are unavailable (`—`) until data arrives or when a denominator is zero. A Pause/Resume button and a status pill show the producer state.

**Settings** – a validated form (all integers):

| Setting | Default | Range |
| --- | --- | --- |
| Instrument count | 5 | 1–50 |
| Updates per batch | 100 | 1–1000 |
| Batch interval (ms) | 500 | 50–2000 |

Editing the form changes nothing until **Apply**, which starts a new run, clears all values and totals, and starts generation even if the previous run was paused. Navigating between pages keeps the run and its running/paused state.

## Prerequisites

- Node.js `^22.22.3`, `^24.15.0` or `>=26` (required by Angular 22; CI uses Node 24)
- npm

```bash
npm install
```

## Run

```bash
npm start
```

Open http://localhost:4200/. `npm start` compiles the Wasm module first (`prestart` runs `npm run asbuild`), then starts the dev server.

## Build

```bash
npm run build
```

The `prebuild` hook compiles `assembly/index.ts` to `build/producer.wasm`, and the Angular build copies it to `dist/market-dashboard/browser/wasm/`. To build only the Wasm module:

```bash
npm run asbuild
```

## Test

```bash
npm test               # Wasm generator tests, then Angular unit tests
npm run test:wasm      # compiles the Wasm and runs tests/generator.test.mjs (node:test)
npm run test:app       # Angular unit tests (Jest + jest-preset-angular, jsdom)
npm run test:app:watch # Jest in watch mode
npm run test:coverage  # Jest with a coverage report (printed, plus coverage/ as HTML and lcov)
```

No browser is needed. Tests use fixed inputs, fake producers and Jest fake timers, so none of them wait on real time.

| Area | Where |
| --- | --- |
| Metric calculations (worked example, zero denominators, instrument isolation) | `src/app/services/market-metrics.spec.ts` |
| Pause/resume, Apply reset, rejection of stale-run results, initialization errors | `src/app/services/market-data.service.spec.ts` |
| Settings validation and Apply behaviour | `src/app/features/settings/settings.component.spec.ts` |
| Worker request/response matching | `src/app/services/producer.service.spec.ts` |
| Dashboard rendering and controls | `src/app/features/dashboard/dashboard.component.spec.ts` |
| Generator: batch sizes, valid values, per-instrument state, seeding | `tests/generator.test.mjs` (runs the compiled Wasm) |

## Architecture

```
assembly/index.ts            Wasm generator (AssemblyScript)
src/app/workers/             Web Worker that loads and calls the Wasm
src/app/services/
  producer.service.ts        Talks to the worker (request/response by id)
  market-metrics.ts          Pure metric logic (accumulate trades, derive display values)
  market-data.service.ts     Run lifecycle: settings, timer, pause/resume, UI publishing
src/app/features/            Dashboard and Settings pages
src/app/shared/components/   Button, card, status pill
```

**Wasm generator.** `init(instrumentCount, seed)` seeds an xorshift32 random generator and gives each instrument a starting bid between $10 and $150. `generateBatch(size)` returns a flat `Int32Array` with 7 integers per update:

```
[instrumentId, tradePriceCents, tradeQty, bidCents, askCents, bidQty, askQty]
```

The bid is kept per instrument and drifts by a few cents on each update, so prices evolve instead of being re-randomized. The ask is always above the bid, the trade price is the bid or the ask, and quantities stay positive (trades) or nonnegative (book). The randomness and price logic run entirely in Wasm.

**Worker.** The worker fetches `wasm/producer.wasm`, instantiates it, and answers `init` / `generateBatch` requests. Each request carries an id, and the batch buffer is transferred rather than copied.

**Metrics.** All calculation lives in `market-metrics.ts`. Prices stay in integer cents the whole way through, including `Σ(price × qty)`; they are converted to dollars only when building the display values. Only running totals are stored, never the trade history.

**Run lifecycle.** `MarketDataService` is a root-level singleton, so the run survives navigation and only one producer ever exists. A timer asks the worker for a batch every *batch interval*.
- *Apply* increments a run id, re-initializes the generator, and creates fresh totals. Any batch still in flight from an older run is discarded when it arrives, so it can't overwrite the new run.
- *Pause* stops the timer, and *Resume* restarts it, so nothing is generated for the paused interval.
- Every trade is added to the totals as soon as its batch arrives, but the table is refreshed at most every 250 ms, and the timers run outside the Angular zone, which keeps the UI responsive at high rates (up to 1000 updates every 50 ms).
- If the worker or Wasm fails to load, the dashboard shows an error banner with the reason, and Apply can be used to retry. The worker is terminated when the service is destroyed.

## Deployment

`.github/workflows/deploy.yml` runs on every push to `main`:

1. install dependencies (`npm ci`)
2. compile the Wasm and run the generator tests
3. run the Angular unit tests
4. build with the repository's base href and copy `index.html` to `404.html` (so deep links work on GitHub Pages)
5. publish to GitHub Pages

A failing test stops the pipeline before anything is deployed.

# Fuel Cost Optimizer

A single-page web app for analyzing whether to **tanker fuel** from origin or **purchase at destination** for multi-leg flight operations. Runs entirely in the browser — no backend, no login, no data leaves your device.

Live app: **[https://flas-tech.github.io/fuel-cost-optimizer/](https://flas-tech.github.io/fuel-cost-optimizer/)**

---

## Features

- **Multi-leg trip planning** — add unlimited legs, each with its own origin/destination in ICAO or FAA identifier format.
- **Fuel type selection** — Jet A, Jet A-1, Jet B, 100LL, UL94, Mogas, SAF (with correct base densities per ASTM D1655 / CAN 2-3, 25-M82).
- **Temperature-corrected density** — enter fuel temperature or click **Auto-fill Temp** to pull current METAR-adjacent temperature from Open-Meteo. Density is corrected at −0.08%/°C from the 15°C reference.
- **FBO price lookup** — click **Lookup Prices** to open AirNav and 100LL.com FBO listings in new tabs; enter the actual FBO price. Regional average is auto-filled as a starting number and highlighted in yellow so you know to override it.
- **Fee columns** — Ramp, Handling, Landing, Facility, Overnight, Other. Each has a *waivable* checkbox (waivable fees are removed when you purchase fuel at that FBO).
- **Tankering optimization** — greedy per-leg algorithm compares "tanker from origin" vs. "buy at destination" including the fuel-burn penalty for carrying extra weight (default 3%, adjustable).
- **Max fuel load constraint** — default **14,620 lb** (per user spec), overridable per trip. Tankering is capped when the total origin buy would exceed max.
- **Detailed calculations output** — every leg shows the full math in plain language for record-keeping.
- **Printable PDF report** — includes trip number, date, pilot/copilot, tail number, all calculations, and a signature line.
- **Save / Load** — export your trip inputs as JSON and reload later.

## How the optimization works

For each leg *i*:

1. Determine fuel needed at destination arrival = burn for the next leg (or minimum reserve on the last leg).
2. **Option A — Tanker**: buy the extra fuel plus a burn penalty at origin; carry it through; pay destination fees (waivable fees stay because no fuel is purchased at destination).
3. **Option B — Buy at destination**: purchase fuel at destination and have waivable fees waived.
4. Compare total cost of each option, respecting the max fuel load. Recommend the cheaper one.
5. Aggregate all legs into a total savings figure and percentage vs. the buy-at-destination baseline.

## Data sources

- **Airport coordinates**: built-in cache of major US airports; falls back to the [OurAirports](https://ourairports.com/data/) open dataset at runtime.
- **Weather (fuel temperature proxy)**: [Open-Meteo](https://open-meteo.com/) free API, no key.
- **Regional retail fuel averages**: AirNav.com published regional averages, used only as starting numbers.
- **Live FBO prices**: linked out to [AirNav](https://airnav.com) and [100ll.com](http://100ll.com). No paid API is bundled — enter the actual quote from your FBO.

## Local development

```bash
git clone https://github.com/flas-tech/fuel-cost-optimizer.git
cd fuel-cost-optimizer
python3 -m http.server 8000
# open http://localhost:8000
```

## Deployment

Static site — deploys directly to GitHub Pages. Push to `main`, enable Pages from repository settings pointing at the root of `main`.

## Disclaimer

This tool is a **planning aid only**. Actual fuel loads, prices, fees, and burns must be verified with the pilot's flight plan, aircraft POH/AFM, and the FBO of choice at time of departure. The tankering penalty (default 3%) is a rough industry average; use your operator's actual carriage penalty for precise numbers.

## License

MIT

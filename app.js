/* Fuel Cost Optimizer - core app logic */

// ---------- Fuel density model (ASTM D1655 / CAN 2-3, 25-M82) ----------
// Base densities at 15°C reference temperature (lb/US gal).
const FUEL_DENSITIES_15C = {
  "JETA":  6.71,
  "JETA1": 6.71,
  "JETB":  6.53,
  "100LL": 6.01,
  "UL94":  6.02,
  "MOGAS": 6.15,
  "SAF":   6.66
};
// Thermal expansion coefficient: density decreases ~0.08% per °C above 15°C (industry standard).
// (Sunoco/Wikipedia: 0.1% per 1°C; conservative widely-cited value 0.08%/°C.)
const DENSITY_TEMP_COEF = 0.0008;

function densityAtTemp(fuelType, tempC) {
  const base = FUEL_DENSITIES_15C[fuelType] || 6.71;
  const dT = (typeof tempC === 'number' && !isNaN(tempC)) ? (tempC - 15) : 0;
  return base * (1 - DENSITY_TEMP_COEF * dT);
}

// ---------- State ----------
let LEG_COUNT = 0;
const state = { legs: [] };

// ---------- DOM helpers ----------
const $ = sel => document.querySelector(sel);
const $$ = sel => document.querySelectorAll(sel);
const fmt$ = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 });
const fmt0 = n => Math.round(n).toLocaleString('en-US');

// ---------- Leg management ----------
function addLeg(data) {
  LEG_COUNT++;
  const tpl = $('#leg-template').content.cloneNode(true);
  const leg = tpl.querySelector('.leg');
  leg.dataset.index = LEG_COUNT;
  leg.querySelector('.leg-num').textContent = LEG_COUNT;

  // Remove handler
  leg.querySelector('.btn-remove').addEventListener('click', () => {
    leg.remove();
    renumberLegs();
  });

  // Airport code uppercasing + code display
  const origInput = leg.querySelector('.airport-origin');
  const destInput = leg.querySelector('.airport-dest');
  const origCodeDisplay = leg.querySelector('.origin-code');
  const destCodeDisplay = leg.querySelector('.dest-code');
  origInput.addEventListener('input', () => {
    origInput.value = origInput.value.toUpperCase();
    origCodeDisplay.textContent = origInput.value || 'Origin';
  });
  destInput.addEventListener('input', () => {
    destInput.value = destInput.value.toUpperCase();
    destCodeDisplay.textContent = destInput.value || 'Destination';
  });
  origInput.addEventListener('blur', () => tryStartingPrice(leg, 'origin'));
  destInput.addEventListener('blur', () => tryStartingPrice(leg, 'dest'));

  // Auto-density update
  const fuelSel = $('#fuel-type');
  const attach = (tempSel, densSel) => {
    const upd = () => {
      const temp = parseFloat(leg.querySelector(tempSel).value);
      const d = densityAtTemp(fuelSel.value, temp);
      leg.querySelector(densSel).value = d.toFixed(3);
    };
    leg.querySelector(tempSel).addEventListener('input', upd);
    fuelSel.addEventListener('change', upd);
    upd();
  };
  attach('.fuel-temp-origin', '.density-origin');
  attach('.fuel-temp-dest', '.density-dest');

  // Lookup buttons — open 100LL.com + AirNav in new tabs
  leg.querySelector('.lookup-origin').addEventListener('click', () => openPriceLookup(origInput.value));
  leg.querySelector('.lookup-dest').addEventListener('click', () => openPriceLookup(destInput.value));

  // Weather auto-fill
  leg.querySelector('.weather-origin').addEventListener('click', () => autoFillWeather(leg, 'origin'));
  leg.querySelector('.weather-dest').addEventListener('click', () => autoFillWeather(leg, 'dest'));

  $('#legs-container').appendChild(leg);

  // Prefill per-leg max fuel from the trip default so operators aren't forced to re-enter it on every leg.
  const legMaxFuelEl = leg.querySelector('.leg-max-fuel');
  if (legMaxFuelEl && !legMaxFuelEl.value) {
    const def = $('#default-max-fuel');
    if (def && def.value) legMaxFuelEl.value = def.value;
  }

  if (data) hydrateLeg(leg, data);
}

function renumberLegs() {
  const legs = $$('#legs-container .leg');
  LEG_COUNT = legs.length;
  legs.forEach((l, i) => {
    l.dataset.index = i + 1;
    l.querySelector('.leg-num').textContent = i + 1;
  });
}

function openPriceLookup(code) {
  code = (code || '').toUpperCase().trim();
  if (!code) { alert('Enter an ICAO/FAA identifier first.'); return; }
  // AirNav shows all FBOs + prices for that airport
  window.open(`https://www.airnav.com/airport/${encodeURIComponent(code)}`, '_blank', 'noopener');
  // 100LL.com secondary lookup
  window.open(`http://www.100ll.com/searchresults.php?searchfor=${encodeURIComponent(code)}`, '_blank', 'noopener');
}

async function tryStartingPrice(leg, side) {
  const code = leg.querySelector(side === 'origin' ? '.airport-origin' : '.airport-dest').value;
  const priceField = leg.querySelector(side === 'origin' ? '.fuel-price-origin' : '.fuel-price-dest');
  if (!code || priceField.value) return; // don't overwrite user input
  const info = await resolveAirport(code);
  if (!info) return;
  const fuel = $('#fuel-type').value;
  const region = info.region && REGIONAL_PRICES[info.region] ? info.region : 'NATIONAL';
  const key = (fuel === 'JETA1' || fuel === 'SAF' || fuel === 'JETB') ? 'JETA' : (fuel === 'UL94' || fuel === 'MOGAS' ? '100LL' : fuel);
  const p = REGIONAL_PRICES[region][key];
  if (p) {
    priceField.value = p.toFixed(2);
    priceField.title = `Regional average (${region}) — override with actual FBO price`;
    priceField.style.background = '#fff9db';
  }
}

async function autoFillWeather(leg, side) {
  const code = leg.querySelector(side === 'origin' ? '.airport-origin' : '.airport-dest').value;
  const tempField = leg.querySelector(side === 'origin' ? '.fuel-temp-origin' : '.fuel-temp-dest');
  const btn = leg.querySelector(side === 'origin' ? '.weather-origin' : '.weather-dest');
  if (!code) { alert('Enter an airport identifier first.'); return; }
  const oldTxt = btn.textContent;
  btn.textContent = '…';
  btn.disabled = true;
  // AWC METAR is keyed by ICAO identifier — no lat/lon lookup needed. We still resolve the
  // airport so we can show a friendly name in the tooltip, but a missing local record is not fatal.
  const info = await resolveAirport(code);
  const t = await getCurrentTemperature(code.toUpperCase());
  if (t === null) {
    alert(`Weather fetch failed for ${code.toUpperCase()}. AWC METAR may be unreachable (browser CORS). Enter temperature manually.`);
  } else {
    tempField.value = t.toFixed(1);
    tempField.dispatchEvent(new Event('input'));
    tempField.title = `Auto-filled from Aviation Weather Center METAR${info ? ' at ' + info.name : ''}`;
    tempField.style.background = '#e6fffa';
  }
  btn.textContent = oldTxt;
  btn.disabled = false;
}

function hydrateLeg(leg, d) {
  const set = (sel, v) => { const el = leg.querySelector(sel); if (el != null && v != null) el.value = v; };
  const chk = (sel, v) => { const el = leg.querySelector(sel); if (el) el.checked = !!v; };
  set('.airport-origin', d.origin);
  set('.airport-dest', d.dest);
  set('.fuel-required', d.fuelRequired);
  set('.fbo-origin', d.fboOrigin);
  set('.fbo-dest', d.fboDest);
  set('.fuel-price-origin', d.priceOrigin);
  set('.fuel-price-dest', d.priceDest);
  set('.fuel-temp-origin', d.tempOrigin);
  set('.fuel-temp-dest', d.tempDest);
  set('.leg-max-fuel', d.maxFuel);
  set('.leg-min-gal-waive', d.minGalToWaive);
  ['ramp','handling','landing','facility','overnight','other'].forEach(f => {
    set(`.fee-${f}-o`, d[`fee_${f}_o`] || 0);
    set(`.fee-${f}-d`, d[`fee_${f}_d`] || 0);
    chk(`.wv-${f}-o`, d[`wv_${f}_o`]);
    chk(`.wv-${f}-d`, d[`wv_${f}_d`]);
  });
  // Trigger density recompute
  leg.querySelector('.fuel-temp-origin').dispatchEvent(new Event('input'));
  leg.querySelector('.fuel-temp-dest').dispatchEvent(new Event('input'));
  leg.querySelector('.airport-origin').dispatchEvent(new Event('input'));
  leg.querySelector('.airport-dest').dispatchEvent(new Event('input'));
}

function readLeg(legEl) {
  const val = (sel, num = false) => {
    const el = legEl.querySelector(sel);
    if (!el) return num ? 0 : '';
    return num ? (parseFloat(el.value) || 0) : el.value;
  };
  const chk = sel => { const el = legEl.querySelector(sel); return !!(el && el.checked); };
  const fees = ['ramp','handling','landing','facility','overnight','other'];
  const origFees = {}; const destFees = {};
  fees.forEach(f => {
    origFees[f] = { amount: val(`.fee-${f}-o`, true), waivable: chk(`.wv-${f}-o`) };
    destFees[f] = { amount: val(`.fee-${f}-d`, true), waivable: chk(`.wv-${f}-d`) };
  });
  return {
    origin: val('.airport-origin').toUpperCase(),
    dest: val('.airport-dest').toUpperCase(),
    fboOrigin: val('.fbo-origin'),
    fboDest: val('.fbo-dest'),
    fuelRequired: val('.fuel-required', true),
    priceOrigin: val('.fuel-price-origin', true),
    priceDest: val('.fuel-price-dest', true),
    tempOrigin: val('.fuel-temp-origin', true),
    tempDest: val('.fuel-temp-dest', true),
    densityOrigin: val('.density-origin', true),
    densityDest: val('.density-dest', true),
    maxFuel: val('.leg-max-fuel', true),
    minGalToWaive: val('.leg-min-gal-waive', true),
    origFees, destFees
  };
}

function sumFees(feeObj, includeWaivable) {
  return Object.values(feeObj).reduce((s, f) => {
    if (includeWaivable) return s + (f.amount || 0);
    // Waivable fees only count if you did NOT buy fuel here (they are waived by fuel purchase)
    return s + (f.waivable ? 0 : (f.amount || 0));
  }, 0);
}

// ---------- Optimization ----------
/*
Strategy (greedy per-leg):
  For each leg i (from origin_i → dest_i):
    - "Buy at destination" option: buy exactly enough at dest for the NEXT leg's needs
    - "Tanker from origin" option: buy at origin extra fuel to cover this leg + carry to dest, then use at dest for next leg

Per-leg tankering economics:
  extraFuelForNextLeg = fuel_needed_next_leg (or reserve if last leg)
  tankerPenaltyBurn = extraFuelForNextLeg * penalty_pct  (extra fuel burned this leg due to carrying weight)
  gallonsAtOrigin = (extraFuelForNextLeg + tankerPenaltyBurn) / densityAtOrigin
  gallonsAtDest   = extraFuelForNextLeg / densityAtDest
  costTanker = gallonsAtOrigin * priceOrigin
  costBuyThere = gallonsAtDest * priceDest
  Fee delta: buying at origin waives origin waivable fees but not dest; if not tankering, dest waivable fees are waived.
  
We compare per-leg savings and constrain by max fuel load per leg.
*/
function calculate() {
  const legEls = Array.from($$('#legs-container .leg'));
  if (legEls.length === 0) { alert('Add at least one leg.'); return; }

  const defaultMaxFuel = parseFloat($('#default-max-fuel').value) || 14620;
  const minReserve = parseFloat($('#min-reserve').value) || 0;
  const penaltyPct = (parseFloat($('#tanker-penalty').value) || 0) / 100;
  const fuelType = $('#fuel-type').value;
  const fuelTypeLabel = $('#fuel-type').selectedOptions[0].textContent.split(' (')[0];

  const legs = legEls.map(readLeg);
  const legAnalyses = [];
  const warnings = [];

  let totalTankerCost = 0;
  let totalBaselineCost = 0;

  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    const nextLeg = legs[i + 1];
    const isLast = !nextLeg;

    // Per-leg max fuel (fallback to trip default if the leg field is blank).
    const legMaxFuel = leg.maxFuel > 0 ? leg.maxFuel : defaultMaxFuel;
    // Per-leg minimum destination-uplift gallons required for waivable fees to count as savings.
    const minGalToWaive = Math.max(0, leg.minGalToWaive || 0);

    // Validate
    if (!leg.origin || !leg.dest) warnings.push(`Leg ${i+1}: missing airport code.`);
    if (leg.fuelRequired <= 0) warnings.push(`Leg ${i+1}: fuel required for leg is 0.`);
    if (leg.priceOrigin <= 0) warnings.push(`Leg ${i+1}: origin fuel price is 0.`);
    if (leg.priceDest <= 0 && !isLast) warnings.push(`Leg ${i+1}: destination fuel price is 0.`);

    const densO = leg.densityOrigin || densityAtTemp(fuelType, leg.tempOrigin);
    const densD = leg.densityDest || densityAtTemp(fuelType, leg.tempDest);

    // Fuel we need to still have at destination arrival to feed the NEXT leg (or reserve on last leg)
    const fuelNeededAtDest = isLast ? minReserve : nextLeg.fuelRequired;

    // Baseline: buy exactly what you need at origin (no tankering). At destination, buy for next leg.
    // Baseline origin purchase = leg fuel + minReserve (first leg only, else assume you arrived with reserve)
    // For simplicity, we compute the tankering DELTA cost (tanker extra vs buy at dest) - independent of leg burn cost
    // which is common to both options.

    // === Option A: TANKER ===
    // At origin buy: leg fuel + extra fuel for next leg + penalty burn on that extra
    // The penalty applies to the *extra* fuel carried through this leg (delta over what's needed for the leg itself)
    const tankerPenaltyBurn = fuelNeededAtDest * penaltyPct;
    const extraTankeredLbs = fuelNeededAtDest + tankerPenaltyBurn; // extra buy at origin above leg burn
    const totalOriginBuyLbs = leg.fuelRequired + extraTankeredLbs;
    const tankerGallonsExtra = extraTankeredLbs / densO;
    const tankerCostExtra = tankerGallonsExtra * leg.priceOrigin;
    // Fees: if tankering, we purchased at origin (waives origin waivable), did NOT purchase at dest (dest waivable NOT waived)
    const originFeesIfBuy = sumFees(leg.origFees, false); // waivable removed
    const destFeesIfNoBuy = sumFees(leg.destFees, true);   // waivable stays because no fuel purchase

    // === Option B: BUY AT DEST ===
    const destBuyLbs = fuelNeededAtDest;
    const destGallons = destBuyLbs / densD;
    const buyDestCost = destGallons * (leg.priceDest || 0);
    // Waiver gating: waivable dest fees are only credited (removed as cost) when the destination
    // uplift meets the per-leg minimum-gallons threshold. Otherwise the FBO will not honor the
    // waiver so those fees stay as cost.
    const destWaiverMet_full = destGallons >= minGalToWaive;
    const originFeesIfNoBuyExtra = 0; // origin fees are paid same way (we still buy leg fuel there — assume yes for simplicity)
    // Actually origin fees are same in both cases IF you always buy leg fuel at origin. So they cancel.
    // The difference is whether DEST waivable fees are waived (buy at dest) or paid (tanker).
    const destFeesIfBuy = destWaiverMet_full
      ? sumFees(leg.destFees, false)   // threshold met: waivable removed
      : sumFees(leg.destFees, true);   // threshold NOT met: waivable stays
    const destFeeDelta = destFeesIfNoBuy - destFeesIfBuy; // extra fees you PAY if you tanker (didn't buy at dest)

    // Skip destination fee delta on the last leg if there's no next fuel purchase decision
    // Actually last-leg: we're arriving at final dest — no need to buy more fuel, so destination waivable fees will apply anyway.
    // In that case, tankering doesn't help avoid dest fees — set destFeeDelta = 0 and skip tankering analysis (no next leg to feed).

    let totalTankerLegCost, totalBuyLegCost, savings, recommendation, optimalBuyOriginLbs, capped;

    // Post-decision values used in narrative/PDF: what actually gets purchased at destination.
    let destGallonsPurchased = 0;
    let destWaiverApplied = false;

    if (isLast) {
      // No forward fuel needed (aside from reserve). Tankering only relevant if minReserve > 0.
      if (minReserve > 0) {
        totalTankerLegCost = tankerCostExtra;
        totalBuyLegCost = buyDestCost + destFeesIfBuy;
        savings = totalBuyLegCost - totalTankerLegCost;
        optimalBuyOriginLbs = savings > 0 ? extraTankeredLbs : 0;
      } else {
        totalTankerLegCost = 0; totalBuyLegCost = 0; savings = 0; optimalBuyOriginLbs = 0;
      }
      recommendation = savings > 5 ? 'TANKER' : (savings < -5 ? 'BUY' : 'NEUTRAL');
      capped = false;
      if (recommendation !== 'TANKER' && minReserve > 0) {
        destGallonsPurchased = destGallons;
        destWaiverApplied = destWaiverMet_full;
      }
    } else {
      totalTankerLegCost = tankerCostExtra + destFeesIfNoBuy;  // dest fees stay (no fuel bought at dest)
      totalBuyLegCost = buyDestCost + destFeesIfBuy;             // dest waivable removed only if threshold met
      savings = totalBuyLegCost - totalTankerLegCost;
      optimalBuyOriginLbs = savings > 0 ? extraTankeredLbs : 0;
      recommendation = savings > 5 ? 'TANKER' : (savings < -5 ? 'BUY' : 'NEUTRAL');

      // Max fuel load constraint — cannot exceed max on takeoff (origin buy total)
      if (recommendation === 'TANKER' && totalOriginBuyLbs > legMaxFuel) {
        const availableExtra = Math.max(0, legMaxFuel - leg.fuelRequired);
        const tankeredExtraCapped = availableExtra / (1 + penaltyPct);
        const cappedGallonsExtra = availableExtra / densO;
        const cappedCostExtra = cappedGallonsExtra * leg.priceOrigin;
        const remainingToBuyAtDest = Math.max(0, fuelNeededAtDest - tankeredExtraCapped);
        const remainingGal = remainingToBuyAtDest / densD;
        const remainingCost = remainingGal * (leg.priceDest || 0);
        // Waiver applies to the partial dest purchase only if it still meets the threshold.
        const partialWaiverMet = remainingGal >= minGalToWaive;
        const partialDestFees = partialWaiverMet
          ? sumFees(leg.destFees, false)
          : sumFees(leg.destFees, true);
        totalTankerLegCost = cappedCostExtra + remainingCost + partialDestFees;
        savings = totalBuyLegCost - totalTankerLegCost;
        optimalBuyOriginLbs = tankeredExtraCapped;
        capped = true;
        destGallonsPurchased = remainingGal;
        destWaiverApplied = partialWaiverMet;
        warnings.push(`Leg ${i+1}: Max fuel load (${fmt0(legMaxFuel)} lb) capped tankering; partial fuel at dest.`);
      } else {
        capped = false;
        if (recommendation !== 'TANKER') {
          destGallonsPurchased = destGallons;
          destWaiverApplied = destWaiverMet_full;
        }
      }
    }

    // Baseline = always buy at destination (never tanker).
    // Optimized = pick the cheaper of the two per leg.
    totalBaselineCost += totalBuyLegCost;
    totalTankerCost += (recommendation === 'TANKER') ? totalTankerLegCost : totalBuyLegCost;

    legAnalyses.push({
      leg, i, isLast, densO, densD, fuelNeededAtDest,
      tankerPenaltyBurn, extraTankeredLbs, totalOriginBuyLbs,
      tankerGallonsExtra, tankerCostExtra, destBuyLbs, destGallons, buyDestCost,
      destFeesIfNoBuy, destFeesIfBuy, destFeeDelta,
      totalTankerLegCost, totalBuyLegCost, savings, recommendation, optimalBuyOriginLbs, capped,
      legMaxFuel, minGalToWaive, destGallonsPurchased, destWaiverApplied, destWaiverMet_full
    });
  }

  const totalSavings = totalBaselineCost - totalTankerCost;
  const savingsPct = totalBaselineCost > 0 ? (totalSavings / totalBaselineCost * 100) : 0;

  const _resultObj = { legAnalyses, totalTankerCost, totalBaselineCost, totalSavings, savingsPct, warnings, fuelTypeLabel, penaltyPct, defaultMaxFuel };
  window.__lastCalcResult = _resultObj;
  renderResults(_resultObj);
}

function renderResults(r) {
  const el = $('#results');
  const warningsHTML = r.warnings.length
    ? r.warnings.map(w => `<div class="warning">⚠ ${w}</div>`).join('')
    : '';

  const summaryHTML = `
    <div class="summary-grid">
      <div class="metric">
        <div class="metric-label">Optimized Cost</div>
        <div class="metric-value good">${fmt$(r.totalTankerCost)}</div>
        <div class="metric-sub">Cost following recommendations below</div>
      </div>
      <div class="metric">
        <div class="metric-label">Baseline Cost</div>
        <div class="metric-value">${fmt$(r.totalBaselineCost)}</div>
        <div class="metric-sub">Buy fuel as needed at each stop</div>
      </div>
      <div class="metric">
        <div class="metric-label">Total Savings</div>
        <div class="metric-value ${r.totalSavings >= 0 ? 'good' : 'bad'}">${fmt$(r.totalSavings)}</div>
        <div class="metric-sub">${r.totalSavings >= 0 ? 'Follow tankering plan below' : 'Baseline is cheaper'}</div>
      </div>
      <div class="metric">
        <div class="metric-label">Savings %</div>
        <div class="metric-value ${r.savingsPct >= 0 ? 'good' : 'bad'}">${r.savingsPct.toFixed(2)}%</div>
        <div class="metric-sub">Of baseline cost</div>
      </div>
    </div>
  `;

  const tableHTML = `
    <table class="results-table">
      <thead>
        <tr>
          <th>Leg</th>
          <th>Route</th>
          <th class="num">Origin $/gal</th>
          <th class="num">Dest $/gal</th>
          <th class="num">Buy at Origin (lb)</th>
          <th class="num">Buy at Dest (lb)</th>
          <th class="num">Leg Savings</th>
          <th>Recommendation</th>
        </tr>
      </thead>
      <tbody>
        ${r.legAnalyses.map(a => {
          const buyOrigin = a.leg.fuelRequired + (a.recommendation === 'TANKER' ? a.optimalBuyOriginLbs : 0);
          const buyDest = a.recommendation === 'TANKER' ? 0 : (a.isLast ? 0 : a.fuelNeededAtDest);
          const recClass = a.recommendation === 'TANKER' ? 'rec-tanker' : (a.recommendation === 'BUY' ? 'rec-buy' : '');
          return `
          <tr>
            <td>${a.i + 1}</td>
            <td><b>${a.leg.origin}</b> → <b>${a.leg.dest}</b></td>
            <td class="num">$${a.leg.priceOrigin.toFixed(2)}</td>
            <td class="num">${a.leg.priceDest ? '$' + a.leg.priceDest.toFixed(2) : '—'}</td>
            <td class="num">${fmt0(buyOrigin)}</td>
            <td class="num">${fmt0(buyDest)}</td>
            <td class="num ${a.savings >= 0 ? '' : 'bad'}">${fmt$(a.savings)}${a.capped ? ' ⚠' : ''}</td>
            <td class="${recClass}">${a.recommendation}${a.capped ? ' (capped)' : ''}</td>
          </tr>
        `;}).join('')}
      </tbody>
    </table>
  `;

  const explanationsHTML = r.legAnalyses.map(a => {
    const lg = a.leg;
    const buyOrigin = lg.fuelRequired + (a.recommendation === 'TANKER' ? a.optimalBuyOriginLbs : 0);
    const buyDest = a.recommendation === 'TANKER' ? 0 : (a.isLast ? 0 : a.fuelNeededAtDest);
    const recTag = a.recommendation === 'TANKER'
      ? '<span class="rec rec-tanker">TANKER FROM ORIGIN</span>'
      : (a.recommendation === 'BUY'
          ? '<span class="rec rec-buy">BUY AT DESTINATION</span>'
          : '<span class="rec rec-neutral">NEUTRAL — either option is fine</span>');

    let text = '';
    if (a.isLast && a.fuelNeededAtDest === 0) {
      text = `Final leg with no reserve carry-forward requirement — no tankering decision needed. Purchase fuel at ${lg.origin} to cover the leg burn of ${fmt0(lg.fuelRequired)} lb.`;
    } else {
      const fuelForNext = a.fuelNeededAtDest;
      const originDens = a.densO.toFixed(3);
      const destDens = a.densD.toFixed(3);
      text = `
Fuel needed at ${lg.dest} arrival: <b>${fmt0(fuelForNext)} lb</b> ${a.isLast ? '(reserve)' : '(next leg burn)'}.

<div class="calc">Origin fuel temp: ${lg.tempOrigin}°C → density = ${originDens} lb/gal
Dest fuel temp:   ${lg.tempDest}°C → density = ${destDens} lb/gal

OPTION A — TANKER from ${lg.origin}:
  Extra fuel to carry: ${fmt0(fuelForNext)} lb
  Tankering burn penalty (${(r.penaltyPct*100).toFixed(1)}%): +${fmt0(a.tankerPenaltyBurn)} lb
  Total extra to buy at origin: ${fmt0(a.extraTankeredLbs)} lb
  Gallons at ${originDens} lb/gal: ${fmt(a.tankerGallonsExtra)} gal
  Extra fuel cost: ${fmt(a.tankerGallonsExtra)} × $${lg.priceOrigin.toFixed(2)} = ${fmt$(a.tankerCostExtra)}
  Destination fees paid (no fuel purchase there): ${fmt$(a.destFeesIfNoBuy)}
  → Option A total: ${fmt$(a.totalTankerLegCost)}

OPTION B — BUY at ${lg.dest}:
  Fuel to purchase: ${fmt0(a.destBuyLbs)} lb
  Gallons at ${destDens} lb/gal: ${fmt(a.destGallons)} gal
  Fuel cost: ${fmt(a.destGallons)} × $${(lg.priceDest||0).toFixed(2)} = ${fmt$(a.buyDestCost)}
  Waiver threshold: ${fmt0(a.minGalToWaive)} gal — dest uplift ${fmt(a.destGallons)} gal ${a.destWaiverMet_full ? '≥ threshold → waivable fees credited' : '< threshold → waivable fees NOT credited'}
  Destination fees applied to Option B: ${fmt$(a.destFeesIfBuy)}
  → Option B total: ${fmt$(a.totalBuyLegCost)}

DELTA (Option B − Option A) = ${fmt$(a.savings)}</div>

<b>Plan for this leg:</b>
  Max fuel used for this leg: <b>${fmt0(a.legMaxFuel)} lb</b>
  Estimated destination gallons purchased after tankering: <b>${fmt(a.destGallonsPurchased)} gal</b>
  Waiver threshold: <b>${fmt0(a.minGalToWaive)} gal</b>
  Waivable fee savings included: <b>${a.destWaiverApplied ? 'YES' : 'NO'}</b>

<b>Action:</b> ${a.recommendation === 'TANKER'
  ? `Purchase <b>${fmt0(buyOrigin)} lb</b> at ${lg.origin} (leg burn ${fmt0(lg.fuelRequired)} + tanker ${fmt0(a.optimalBuyOriginLbs)}). ${a.capped ? `Also purchase <b>${fmt(a.destGallonsPurchased)} gal</b> at ${lg.dest} to complete the reserve.` : `Do not fuel at ${lg.dest}.`}`
  : a.recommendation === 'BUY'
    ? `Purchase only ${fmt0(lg.fuelRequired)} lb at ${lg.origin} and purchase <b>${fmt0(buyDest)} lb</b> (≈ ${fmt(a.destGallonsPurchased)} gal) at ${lg.dest}.`
    : `Either purchasing at origin or destination yields approximately the same cost.`}
${a.capped ? '<br><b style="color:#b91c1c;">Note: capped by per-leg max fuel load; partial fuel is purchased at destination.</b>' : ''}
`;
    }
    return `
      <div class="leg-explanation">
        <h4>Leg ${a.i + 1}: ${lg.origin} → ${lg.dest}  ${recTag}</h4>
        <div style="white-space: pre-line;">${text}</div>
      </div>
    `;
  }).join('');

  el.innerHTML = warningsHTML + summaryHTML + tableHTML + '<h3 style="margin-top:20px; font-size:14px; text-transform:uppercase; color:var(--ink-2); letter-spacing:0.03em;">Calculations & Explanation</h3>' + explanationsHTML;
}

// ---------- PDF export ----------
// Build printable content with inline styles on every element.
// No <style> block, no CSS class reliance — safer for html2canvas cloning.
function buildPdfHtml(data) {
  const { tripName, tripDate, pilot, copilot, tail, acType, fuelType, r } = data;
  const B = 'border:1px solid #e3e7ed;';
  const MONO = "font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;";

  const summary = `
    <div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px;">
      <div style="flex:1 1 160px; background:#fafbfc; ${B} padding:10px 12px; border-radius:6px;">
        <div style="font-size:9px; text-transform:uppercase; color:#64748b; font-weight:600; letter-spacing:0.04em;">Optimized Cost</div>
        <div style="font-size:16px; font-weight:700; margin-top:4px; color:#047857; ${MONO}">${fmt$(r.totalTankerCost)}</div>
        <div style="font-size:9px; color:#64748b; margin-top:2px;">Following the plan below</div>
      </div>
      <div style="flex:1 1 160px; background:#fafbfc; ${B} padding:10px 12px; border-radius:6px;">
        <div style="font-size:9px; text-transform:uppercase; color:#64748b; font-weight:600; letter-spacing:0.04em;">Baseline Cost</div>
        <div style="font-size:16px; font-weight:700; margin-top:4px; color:#0f172a; ${MONO}">${fmt$(r.totalBaselineCost)}</div>
        <div style="font-size:9px; color:#64748b; margin-top:2px;">Buy fuel as needed at each stop</div>
      </div>
      <div style="flex:1 1 160px; background:#fafbfc; ${B} padding:10px 12px; border-radius:6px;">
        <div style="font-size:9px; text-transform:uppercase; color:#64748b; font-weight:600; letter-spacing:0.04em;">Total Savings</div>
        <div style="font-size:16px; font-weight:700; margin-top:4px; color:${r.totalSavings>=0?'#047857':'#b91c1c'}; ${MONO}">${fmt$(r.totalSavings)}</div>
        <div style="font-size:9px; color:#64748b; margin-top:2px;">${r.totalSavings>=0?'Follow tanker plan below':'Baseline is cheaper'}</div>
      </div>
      <div style="flex:1 1 160px; background:#fafbfc; ${B} padding:10px 12px; border-radius:6px;">
        <div style="font-size:9px; text-transform:uppercase; color:#64748b; font-weight:600; letter-spacing:0.04em;">Savings %</div>
        <div style="font-size:16px; font-weight:700; margin-top:4px; color:${r.savingsPct>=0?'#047857':'#b91c1c'}; ${MONO}">${r.savingsPct.toFixed(2)}%</div>
        <div style="font-size:9px; color:#64748b; margin-top:2px;">Of baseline cost</div>
      </div>
    </div>
  `;

  const warnings = r.warnings.length
    ? r.warnings.map(w => `<div style="background:#fef3c7; border:1px solid #fbbf24; color:#92400e; padding:6px 10px; border-radius:4px; font-size:10.5px; margin:6px 0;">⚠ ${w}</div>`).join('')
    : '';

  const tableRows = r.legAnalyses.map(a => {
    const buyOrigin = a.leg.fuelRequired + (a.recommendation === 'TANKER' ? a.optimalBuyOriginLbs : 0);
    const buyDest = a.recommendation === 'TANKER' ? 0 : (a.isLast ? 0 : a.fuelNeededAtDest);
    const recColor = a.recommendation === 'TANKER' ? '#0b5cd8' : (a.recommendation === 'BUY' ? '#047857' : '#64748b');
    const numTd = `padding:5px 6px; border-bottom:1px solid #e3e7ed; text-align:right; ${MONO} font-size:10px;`;
    const txtTd = `padding:5px 6px; border-bottom:1px solid #e3e7ed; text-align:left; font-size:10px;`;
    return `<tr>
      <td style="${txtTd}">${a.i+1}</td>
      <td style="${txtTd}"><b>${a.leg.origin}</b> → <b>${a.leg.dest}</b></td>
      <td style="${numTd}">$${a.leg.priceOrigin.toFixed(2)}</td>
      <td style="${numTd}">${a.leg.priceDest?'$'+a.leg.priceDest.toFixed(2):'—'}</td>
      <td style="${numTd}">${fmt0(buyOrigin)}</td>
      <td style="${numTd}">${fmt0(buyDest)}</td>
      <td style="${numTd} color:${a.savings>=0?'#0f172a':'#b91c1c'};">${fmt$(a.savings)}${a.capped?' ⚠':''}</td>
      <td style="${txtTd} color:${recColor}; font-weight:700;">${a.recommendation}${a.capped?' (capped)':''}</td>
    </tr>`;
  }).join('');

  const thStyle = 'padding:6px; text-align:left; background:#f1f5f9; font-weight:600; color:#334155; font-size:9px; text-transform:uppercase; letter-spacing:0.04em; border-bottom:2px solid #cbd5e1;';
  const thNum = thStyle + ' text-align:right;';
  const table = `
    <table style="width:100%; border-collapse:collapse; margin:8px 0 14px;">
      <thead><tr>
        <th style="${thStyle}">Leg</th>
        <th style="${thStyle}">Route</th>
        <th style="${thNum}">Origin $/gal</th>
        <th style="${thNum}">Dest $/gal</th>
        <th style="${thNum}">Buy Origin (lb)</th>
        <th style="${thNum}">Buy Dest (lb)</th>
        <th style="${thNum}">Leg Savings</th>
        <th style="${thStyle}">Recommendation</th>
      </tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  `;

  const explanations = r.legAnalyses.map(a => {
    const lg = a.leg;
    const buyOrigin = lg.fuelRequired + (a.recommendation === 'TANKER' ? a.optimalBuyOriginLbs : 0);
    const buyDest = a.recommendation === 'TANKER' ? 0 : (a.isLast ? 0 : a.fuelNeededAtDest);
    const recBg = a.recommendation === 'TANKER' ? '#dbeafe' : (a.recommendation === 'BUY' ? '#d1fae5' : '#f1f5f9');
    const recFg = a.recommendation === 'TANKER' ? '#0b5cd8' : (a.recommendation === 'BUY' ? '#047857' : '#64748b');
    const recLabel = a.recommendation === 'TANKER' ? 'TANKER FROM ORIGIN' : (a.recommendation === 'BUY' ? 'BUY AT DESTINATION' : 'NEUTRAL — either is fine');
    const recTag = `<span style="display:inline-block; padding:2px 8px; border-radius:3px; font-weight:700; font-size:9.5px; background:${recBg}; color:${recFg}; margin-left:6px; vertical-align:middle;">${recLabel}</span>`;

    let body = '';
    if (a.isLast && a.fuelNeededAtDest === 0) {
      body = `<div style="font-size:10.5px; line-height:1.5;">Final leg with no reserve carry-forward requirement — no tankering decision needed. Purchase fuel at <b>${lg.origin}</b> to cover the leg burn of <b>${fmt0(lg.fuelRequired)} lb</b>.</div>`;
    } else {
      const originDens = a.densO.toFixed(3);
      const destDens = a.densD.toFixed(3);
      const calcBlock = `<div style="${MONO} font-size:9.5px; background:#ffffff; padding:8px 10px; border-radius:3px; ${B} margin:6px 0; white-space:pre-wrap; line-height:1.5;">Origin fuel temp: ${lg.tempOrigin}°C → density = ${originDens} lb/gal
Dest fuel temp:   ${lg.tempDest}°C → density = ${destDens} lb/gal

OPTION A — TANKER from ${lg.origin}:
  Extra fuel to carry: ${fmt0(a.fuelNeededAtDest)} lb
  Tankering burn penalty (${(r.penaltyPct*100).toFixed(1)}%): +${fmt0(a.tankerPenaltyBurn)} lb
  Total extra to buy at origin: ${fmt0(a.extraTankeredLbs)} lb
  Gallons at ${originDens} lb/gal: ${fmt(a.tankerGallonsExtra)} gal
  Extra fuel cost: ${fmt(a.tankerGallonsExtra)} × $${lg.priceOrigin.toFixed(2)} = ${fmt$(a.tankerCostExtra)}
  Destination fees paid (no fuel purchase there): ${fmt$(a.destFeesIfNoBuy)}
  → Option A total: ${fmt$(a.totalTankerLegCost)}

OPTION B — BUY at ${lg.dest}:
  Fuel to purchase: ${fmt0(a.destBuyLbs)} lb
  Gallons at ${destDens} lb/gal: ${fmt(a.destGallons)} gal
  Fuel cost: ${fmt(a.destGallons)} × $${(lg.priceDest||0).toFixed(2)} = ${fmt$(a.buyDestCost)}
  Waiver threshold: ${fmt0(a.minGalToWaive)} gal — dest uplift ${fmt(a.destGallons)} gal ${a.destWaiverMet_full ? '≥ threshold → waivable fees credited' : '< threshold → waivable fees NOT credited'}
  Destination fees applied to Option B: ${fmt$(a.destFeesIfBuy)}
  → Option B total: ${fmt$(a.totalBuyLegCost)}

DELTA (Option B − Option A) = ${fmt$(a.savings)}</div>`;

      const action = a.recommendation === 'TANKER'
        ? `Purchase <b>${fmt0(buyOrigin)} lb</b> at ${lg.origin} (leg burn ${fmt0(lg.fuelRequired)} + tanker ${fmt0(a.optimalBuyOriginLbs)}). ${a.capped ? `Also purchase <b>${fmt(a.destGallonsPurchased)} gal</b> at ${lg.dest} to complete the reserve.` : `Do not fuel at ${lg.dest}.`}`
        : a.recommendation === 'BUY'
          ? `Purchase only ${fmt0(lg.fuelRequired)} lb at ${lg.origin} and purchase <b>${fmt0(buyDest)} lb</b> (≈ ${fmt(a.destGallonsPurchased)} gal) at ${lg.dest}.`
          : `Either purchasing at origin or destination yields approximately the same cost.`;

      const planSummary = `<div style="font-size:10.5px; line-height:1.6; margin:6px 0; padding:6px 10px; background:#eff6ff; border:1px solid #bfdbfe; border-radius:3px;"><b>Plan for this leg:</b><br>
                &bull; Max fuel used for this leg: <b>${fmt0(a.legMaxFuel)} lb</b><br>
                &bull; Estimated destination gallons purchased after tankering: <b>${fmt(a.destGallonsPurchased)} gal</b><br>
                &bull; Waiver threshold: <b>${fmt0(a.minGalToWaive)} gal</b><br>
                &bull; Waivable fee savings included: <b>${a.destWaiverApplied ? 'YES' : 'NO'}</b>
              </div>`;
      body = `<div style="font-size:10.5px; line-height:1.5;">Fuel needed at ${lg.dest} arrival: <b>${fmt0(a.fuelNeededAtDest)} lb</b> ${a.isLast ? '(reserve)' : '(next leg burn)'}.</div>
              ${calcBlock}
              ${planSummary}
              <div style="font-size:10.5px; line-height:1.5;"><b>Action:</b> ${action}${a.capped ? '<br><b style="color:#b91c1c;">Note: capped by per-leg max fuel load; partial fuel is purchased at destination.</b>' : ''}</div>`;
    }

    return `<div style="background:#f8fafc; border-left:3px solid #0b5cd8; padding:10px 12px; border-radius:4px; margin:10px 0;">
      <div style="margin:0 0 6px; font-size:12px; color:#0b5cd8; font-weight:700;">Leg ${a.i+1}: ${lg.origin} → ${lg.dest} ${recTag}</div>
      ${body}
    </div>`;
  }).join('');

  return `
    <div style="border-bottom:2px solid #0b5cd8; padding-bottom:14px; margin-bottom:18px;">
      <h1 style="margin:0; font-size:22px; color:#0b5cd8; font-weight:800;">Fuel Cost Optimizer Report</h1>
      <div style="margin:4px 0 0; font-size:11px; color:#64748b;">Generated ${new Date().toLocaleString()}</div>
    </div>
    <table style="width:100%; font-size:11px; margin-bottom:18px; border-collapse:collapse;">
      <tr>
        <td style="padding:5px 8px; ${B}"><b>Trip:</b> ${tripName}</td>
        <td style="padding:5px 8px; ${B}"><b>Date:</b> ${tripDate}</td>
      </tr>
      <tr>
        <td style="padding:5px 8px; ${B}"><b>Pilot in Command:</b> ${pilot}</td>
        <td style="padding:5px 8px; ${B}"><b>Second in Command:</b> ${copilot}</td>
      </tr>
      <tr>
        <td style="padding:5px 8px; ${B}"><b>Aircraft:</b> ${tail} (${acType})</td>
        <td style="padding:5px 8px; ${B}"><b>Fuel Type:</b> ${fuelType}</td>
      </tr>
    </table>
    ${warnings}
    <h2 style="font-size:11px; text-transform:uppercase; color:#334155; letter-spacing:0.05em; margin:0 0 6px; font-weight:600;">Summary</h2>
    ${summary}
    <h2 style="font-size:11px; text-transform:uppercase; color:#334155; letter-spacing:0.05em; margin:6px 0; font-weight:600;">Per-Leg Recommendations</h2>
    ${table}
    <h2 style="font-size:11px; text-transform:uppercase; color:#334155; letter-spacing:0.05em; margin:14px 0 6px; font-weight:600;">Calculations &amp; Explanation</h2>
    ${explanations}
    <div style="margin-top:22px; padding-top:10px; border-top:1px solid #e3e7ed; font-size:9.5px; color:#64748b; line-height:1.5;">
      <p style="margin:0 0 6px;"><b>Disclaimer:</b> This report is a planning aid. Actual fuel loads, prices, fees, and burns must be verified with the pilot's flight plan, POH/AFM, and the FBO of choice at time of departure. Density calculations use ASTM D1655 / CAN 2-3, 25-M82 references at 15°C with a −0.08%/°C temperature correction.</p>
      <p style="margin:8px 0 0;">Report signed by: ______________________ (Pilot in Command) &nbsp;&nbsp; Date: ____________</p>
    </div>
  `;
}

// Trim trailing whitespace rows from a canvas (returns a new canvas cropped in place if possible).
function trimTrailingWhitespace(canvas) {
  try {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    // Sample every 4th row from the bottom for speed. Consider a row "empty" if all pixels are near-white.
    let lastContentRow = h - 1;
    const step = 4;
    for (let y = h - 1; y >= 0; y -= step) {
      const data = ctx.getImageData(0, y, w, 1).data;
      let hasContent = false;
      for (let x = 0; x < data.length; x += 4) {
        const r = data[x], g = data[x+1], b = data[x+2], a = data[x+3];
        // Non-white means at least one channel is below 245 (allow tiny anti-alias tolerance).
        if (a > 10 && (r < 245 || g < 245 || b < 245)) { hasContent = true; break; }
      }
      if (hasContent) { lastContentRow = y; break; }
    }
    const newHeight = Math.min(h, lastContentRow + 16); // +16px padding
    if (newHeight >= h - 4) return canvas;
    const cropped = document.createElement('canvas');
    cropped.width = w;
    cropped.height = newHeight;
    cropped.getContext('2d').drawImage(canvas, 0, 0);
    return cropped;
  } catch (e) {
    return canvas;
  }
}

// Slice a tall canvas into page-sized image chunks and emit a multi-page PDF via jsPDF.
function sliceCanvasToPdf(rawCanvas, jsPDFCtor, opts) {
  const canvas = trimTrailingWhitespace(rawCanvas);
  const { pageWidthIn, pageHeightIn, marginIn, filename } = opts;
  const pdf = new jsPDFCtor({ unit: 'in', format: 'letter', orientation: 'portrait' });

  const contentWidthIn = pageWidthIn - marginIn * 2;
  const contentHeightIn = pageHeightIn - marginIn * 2;
  const pxPerInch = canvas.width / contentWidthIn;
  const pageHeightPx = Math.floor(contentHeightIn * pxPerInch);

  let renderedY = 0;
  let pageIndex = 0;
  // Minimum height in pixels for a slice to be worth its own page (skip tiny trailing whitespace).
  const MIN_SLICE_PX = Math.max(20, Math.floor(pxPerInch * 0.1));
  while (renderedY < canvas.height) {
    const remainingPx = canvas.height - renderedY;
    if (pageIndex > 0 && remainingPx < MIN_SLICE_PX) break; // avoid a blank trailing page
    const sliceHeight = Math.min(pageHeightPx, remainingPx);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeight;
    const ctx = sliceCanvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
    ctx.drawImage(canvas, 0, renderedY, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);
    const imgData = sliceCanvas.toDataURL('image/jpeg', 0.95);
    if (pageIndex > 0) pdf.addPage();
    const sliceHeightIn = sliceHeight / pxPerInch;
    pdf.addImage(imgData, 'JPEG', marginIn, marginIn, contentWidthIn, sliceHeightIn, undefined, 'FAST');
    renderedY += sliceHeight;
    pageIndex++;
  }
  pdf.save(filename);
}

async function exportPDF() {
  const legEls = $$('#legs-container .leg');
  if (legEls.length === 0) { alert('Add legs and calculate first.'); return; }
  if (!$('#results').innerHTML.trim() || $('#results').textContent.includes('Add at least')) {
    calculate();
  }
  const r = window.__lastCalcResult;
  if (!r) { alert('Please click Calculate first.'); return; }

  const btn = $('#btn-pdf');
  const oldLabel = btn.textContent;
  btn.textContent = 'Generating…';
  btn.disabled = true;

  const tripName = $('#trip-name').value || 'Untitled Trip';
  const tripDate = $('#trip-date').value || new Date().toISOString().slice(0,10);
  const pilot = $('#pilot').value || '—';
  const copilot = $('#copilot').value || '—';
  const tail = $('#tail').value || '—';
  const acType = $('#ac-type').value || '—';
  const fuelType = $('#fuel-type').selectedOptions[0].textContent;
  const safeName = tripName.replace(/[^a-z0-9-]+/gi, '_');

  // Offscreen container — visible in the DOM for layout, positioned way off-screen.
  const width = 780;
  const container = document.createElement('div');
  container.style.cssText = `position:absolute; left:-10000px; top:0; width:${width}px; background:#ffffff; color:#0f172a; font-family:Inter,Arial,sans-serif; font-size:11px; padding:24px; box-sizing:border-box;`;
  container.innerHTML = buildPdfHtml({ tripName, tripDate, pilot, copilot, tail, acType, fuelType, r });
  document.body.appendChild(container);

  try {
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch (e) { /* ignore */ }
    }
    await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));

    const canvas = await html2canvas(container, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: width + 48
    });

    if (!canvas || canvas.width === 0 || canvas.height === 0) {
      throw new Error('Rendered canvas is empty.');
    }

    const jsPDFCtor = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
    if (!jsPDFCtor) throw new Error('jsPDF not available.');

    sliceCanvasToPdf(canvas, jsPDFCtor, {
      pageWidthIn: 8.5,
      pageHeightIn: 11,
      marginIn: 0.4,
      filename: `FuelCostReport_${safeName}_${tripDate}.pdf`
    });
  } catch (err) {
    console.error(err);
    alert('PDF export failed: ' + (err && err.message ? err.message : err));
  } finally {
    if (container.parentNode) container.parentNode.removeChild(container);
    btn.textContent = oldLabel;
    btn.disabled = false;
  }
}


// ---------- Save / Load ----------
function saveState() {
  const data = {
    tripName: $('#trip-name').value,
    tripDate: $('#trip-date').value,
    pilot: $('#pilot').value,
    copilot: $('#copilot').value,
    tail: $('#tail').value,
    acType: $('#ac-type').value,
    fuelType: $('#fuel-type').value,
    defaultMaxFuel: $('#default-max-fuel').value,
    minReserve: $('#min-reserve').value,
    tankerPenalty: $('#tanker-penalty').value,
    legs: Array.from($$('#legs-container .leg')).map(readLeg).map(l => ({
      origin: l.origin, dest: l.dest, fboOrigin: l.fboOrigin, fboDest: l.fboDest,
      fuelRequired: l.fuelRequired, priceOrigin: l.priceOrigin, priceDest: l.priceDest,
      tempOrigin: l.tempOrigin, tempDest: l.tempDest,
      maxFuel: l.maxFuel, minGalToWaive: l.minGalToWaive,
      ...['ramp','handling','landing','facility','overnight','other'].reduce((o,f)=>{
        o[`fee_${f}_o`] = l.origFees[f].amount; o[`fee_${f}_d`] = l.destFees[f].amount;
        o[`wv_${f}_o`] = l.origFees[f].waivable; o[`wv_${f}_d`] = l.destFees[f].waivable;
        return o;
      }, {})
    }))
  };
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fuel_optimizer_${(data.tripName || 'trip').replace(/[^a-z0-9-]+/gi,'_')}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function loadState() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json';
  input.onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const data = JSON.parse(ev.target.result);
        $('#trip-name').value = data.tripName || '';
        $('#trip-date').value = data.tripDate || '';
        $('#pilot').value = data.pilot || '';
        $('#copilot').value = data.copilot || '';
        $('#tail').value = data.tail || '';
        $('#ac-type').value = data.acType || '';
        $('#fuel-type').value = data.fuelType || 'JETA';
        // Support both new (defaultMaxFuel) and legacy (maxFuel) save files.
        $('#default-max-fuel').value = data.defaultMaxFuel || data.maxFuel || 14620;
        $('#min-reserve').value = data.minReserve || 0;
        $('#tanker-penalty').value = data.tankerPenalty || 3;
        $('#legs-container').innerHTML = '';
        LEG_COUNT = 0;
        (data.legs || []).forEach(addLeg);
      } catch (err) {
        alert('Invalid file: ' + err.message);
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

function resetAll() {
  if (!confirm('Reset all inputs? This cannot be undone.')) return;
  ['trip-name','pilot','copilot','tail','ac-type'].forEach(id => $('#' + id).value = '');
  $('#trip-date').value = new Date().toISOString().slice(0,10);
  $('#default-max-fuel').value = 14620;
  $('#min-reserve').value = 0;
  $('#tanker-penalty').value = 3;
  $('#fuel-type').value = 'JETA';
  $('#legs-container').innerHTML = '';
  $('#results').innerHTML = '<div class="results-empty">Add legs and click Calculate to see optimization results.</div>';
  LEG_COUNT = 0;
  addLeg();
}

// ---------- Init ----------
document.addEventListener('DOMContentLoaded', () => {
  $('#trip-date').value = new Date().toISOString().slice(0,10);
  $('#btn-add-leg').addEventListener('click', () => addLeg());
  $('#btn-calc').addEventListener('click', calculate);
  $('#btn-pdf').addEventListener('click', exportPDF);
  $('#btn-save').addEventListener('click', saveState);
  $('#btn-load').addEventListener('click', loadState);
  $('#btn-reset').addEventListener('click', resetAll);
  $('#results').innerHTML = '<div class="results-empty">Add legs and click Calculate to see optimization results.</div>';
  addLeg(); // start with one leg
});

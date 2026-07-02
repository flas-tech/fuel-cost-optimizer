// Fuel Cost Optimizer - Multi-step wizard app.
// Global state kept simple: DOM is source of truth, plus a couple counters.

// ---------- Fuel densities (lb/gal @ 15°C) ----------
const FUEL_DENSITIES_15C = {
  JETA:  6.71,
  JETA1: 6.71,
  JETB:  6.53,
  '100LL': 6.01,
  UL94:  6.02,
  MOGAS: 6.15,
  SAF:   6.66
};
// Rough density-temp coefficient (~0.08%/°C decrease as temp rises).
const DENSITY_TEMP_COEF = 0.0008;

function densityAtTemp(fuelType, tempC) {
  const base = FUEL_DENSITIES_15C[fuelType] || 6.71;
  const dT = (typeof tempC === 'number' && !isNaN(tempC)) ? (tempC - 15) : 0;
  return base * (1 - DENSITY_TEMP_COEF * dT);
}

// ---------- Helpers ----------
const $ = sel => document.querySelector(sel);
const $$ = sel => document.querySelectorAll(sel);
const fmt$ = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 });
const fmt0 = n => Math.round(n).toLocaleString('en-US');

// ---------- Toast ----------
function toast(msg, kind) {
  const t = document.createElement('div');
  t.className = 'toast' + (kind ? ' ' + kind : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transform = 'translateY(10px)'; t.style.transition = 'all .3s'; }, 2400);
  setTimeout(() => t.remove(), 2800);
}

// ============================================================
// WIZARD NAVIGATION
// ============================================================
const TOTAL_STEPS = 5;
let currentStep = 1;

function goToStep(n) {
  n = Math.max(1, Math.min(TOTAL_STEPS, n));
  $$('.wizard-step').forEach(s => s.classList.remove('active'));
  const target = document.querySelector(`.wizard-step[data-step="${n}"]`);
  if (target) target.classList.add('active');
  // Progress pills
  $$('.step-pill').forEach(p => {
    const step = parseInt(p.dataset.step, 10);
    p.classList.remove('active', 'done');
    if (step === n) p.classList.add('active');
    else if (step < n) p.classList.add('done');
  });
  currentStep = n;
  // Hydrate step 4 when entering it, calculate when entering step 5.
  if (n === 4) syncLegsFromRoute();
  if (n === 5) calculate();
  // Scroll to top of main content area.
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function validateStep(step) {
  // Clear errors in this step's container.
  const stepEl = document.querySelector(`.wizard-step[data-step="${step}"]`);
  if (!stepEl) return true;
  stepEl.querySelectorAll('input.invalid, select.invalid').forEach(el => el.classList.remove('invalid'));
  stepEl.querySelectorAll('.err-msg').forEach(e => { e.classList.remove('show'); e.textContent = ''; });

  const errors = [];
  const requiredInputs = stepEl.querySelectorAll('input[required], select[required]');
  requiredInputs.forEach(input => {
    const val = (input.value || '').trim();
    const isNum = input.type === 'number';
    const bad = !val || (isNum && (isNaN(parseFloat(val)) || parseFloat(val) < 0));
    if (bad) {
      input.classList.add('invalid');
      const err = stepEl.querySelector(`.err-msg[data-err-for="${input.id}"]`);
      if (err) { err.textContent = 'Required'; err.classList.add('show'); }
      errors.push(input);
    }
  });

  // Step-specific extras
  if (step === 3) {
    // At least one route with origin AND dest
    const routeItems = document.querySelectorAll('#route-container .route-item');
    if (routeItems.length === 0) {
      errors.push('no-legs');
      toast('Add at least one leg to continue.', 'bad');
    } else {
      routeItems.forEach(r => {
        const o = r.querySelector('.route-origin');
        const d = r.querySelector('.route-dest');
        if (!o.value.trim()) { o.classList.add('invalid'); errors.push(o); }
        if (!d.value.trim()) { d.classList.add('invalid'); errors.push(d); }
      });
    }
  }

  if (step === 4) {
    // For each leg require: fuel-required > 0, leg-max-fuel > 0, fuel-price-origin > 0
    document.querySelectorAll('#legs-container .leg').forEach(leg => {
      ['.fuel-required', '.leg-max-fuel', '.fuel-price-origin'].forEach(sel => {
        const el = leg.querySelector(sel);
        if (!el) return;
        const v = parseFloat(el.value);
        if (!v || v <= 0) { el.classList.add('invalid'); errors.push(el); }
      });
    });
  }

  if (errors.length) {
    // Focus first error
    const first = errors.find(x => x instanceof HTMLElement);
    if (first) first.focus();
    toast('Please fix highlighted fields.', 'bad');
    return false;
  }
  return true;
}

// ============================================================
// STEP 3 - ROUTE ITEMS
// ============================================================
let ROUTE_COUNT = 0;

function addRouteItem(data) {
  ROUTE_COUNT++;
  const tpl = $('#route-template').content.cloneNode(true);
  const item = tpl.querySelector('.route-item');
  item.dataset.index = ROUTE_COUNT;
  item.querySelector('.route-num').textContent = ROUTE_COUNT;

  const origInput = item.querySelector('.route-origin');
  const destInput = item.querySelector('.route-dest');

  [origInput, destInput].forEach(inp => {
    inp.addEventListener('input', () => { inp.value = inp.value.toUpperCase(); });
  });

  item.querySelector('.btn-remove-route').addEventListener('click', () => {
    item.remove();
    renumberRouteItems();
  });

  if (data) {
    origInput.value = (data.origin || '').toUpperCase();
    destInput.value = (data.dest || '').toUpperCase();
  }

  $('#route-container').appendChild(item);
}

function renumberRouteItems() {
  const items = document.querySelectorAll('#route-container .route-item');
  ROUTE_COUNT = items.length;
  items.forEach((el, i) => {
    el.dataset.index = i + 1;
    el.querySelector('.route-num').textContent = i + 1;
  });
}

function readRoutes() {
  return Array.from(document.querySelectorAll('#route-container .route-item')).map(el => ({
    origin: el.querySelector('.route-origin').value.trim().toUpperCase(),
    dest: el.querySelector('.route-dest').value.trim().toUpperCase()
  }));
}

// ============================================================
// STEP 4 - LEG CARDS (fuel/fees)
// Reconciled with routes from step 3.
// ============================================================
let LEG_COUNT = 0;

function syncLegsFromRoute() {
  const routes = readRoutes();
  const legsContainer = $('#legs-container');
  const existing = Array.from(legsContainer.querySelectorAll('.leg'));

  // Save existing leg data by index before rebuild.
  const preservedByIndex = existing.map(readLeg);

  legsContainer.innerHTML = '';
  LEG_COUNT = 0;

  routes.forEach((r, i) => {
    const prev = preservedByIndex[i] || {};
    // Merge new origin/dest with preserved fuel & fee data.
    addLegCard({
      origin: r.origin,
      dest: r.dest,
      fuelRequired: prev.fuelRequired,
      priceOrigin: prev.priceOrigin,
      priceDest: prev.priceDest,
      tempOrigin: prev.tempOrigin,
      tempDest: prev.tempDest,
      fboOrigin: prev.fboOrigin,
      fboDest: prev.fboDest,
      maxFuel: prev.maxFuel,
      minGalToWaive: prev.minGalToWaive,
      landingFuelDesired: prev.landingFuelDesired,
      ...['ramp','handling','landing','facility','overnight','other'].reduce((o,f) => {
        if (prev.origFees) { o[`fee_${f}_o`] = prev.origFees[f].amount; o[`wv_${f}_o`] = prev.origFees[f].waivable; }
        if (prev.destFees) { o[`fee_${f}_d`] = prev.destFees[f].amount; o[`wv_${f}_d`] = prev.destFees[f].waivable; }
        return o;
      }, {})
    });
  });
}

function addLegCard(data) {
  LEG_COUNT++;
  const tpl = $('#leg-template').content.cloneNode(true);
  const leg = tpl.querySelector('.leg');
  leg.dataset.index = LEG_COUNT;
  leg.querySelector('.leg-num').textContent = LEG_COUNT;

  // Wire up origin/dest display headers
  const setCode = (o, d) => {
    leg.querySelectorAll('.origin-code').forEach(el => el.textContent = o || 'Origin');
    leg.querySelectorAll('.dest-code').forEach(el => el.textContent = d || 'Destination');
  };
  setCode(data && data.origin, data && data.dest);

  // Density recompute when temp changes or fuel-type changes globally.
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

  // Lookup and weather buttons (use origin/dest codes captured from routes on Step 3)
  const getOrigCode = () => leg._origin || (data && data.origin) || '';
  const getDestCode = () => leg._dest || (data && data.dest) || '';

  leg.querySelector('.lookup-origin').addEventListener('click', () => openPriceLookup(getOrigCode()));
  leg.querySelector('.lookup-dest').addEventListener('click', () => openPriceLookup(getDestCode()));
  leg.querySelector('.weather-origin').addEventListener('click', () => autoFillWeather(leg, 'origin', getOrigCode()));
  leg.querySelector('.weather-dest').addEventListener('click', () => autoFillWeather(leg, 'dest', getDestCode()));

  // Store codes on leg for later reads
  leg._origin = (data && data.origin) || '';
  leg._dest = (data && data.dest) || '';

  // Prefill max-fuel from default if not passed
  const legMaxFuelEl = leg.querySelector('.leg-max-fuel');
  if (!(data && data.maxFuel)) {
    const def = $('#default-max-fuel');
    if (def && def.value) legMaxFuelEl.value = def.value;
  }

  $('#legs-container').appendChild(leg);
  if (data) hydrateLeg(leg, data);
}

function openPriceLookup(code) {
  code = (code || '').toUpperCase().trim();
  if (!code) { toast('Set the airport code first (Step 3).', 'bad'); return; }
  const url = `https://100ll.com/fuelpriceresults.php?asearch=${encodeURIComponent(code)}`;
  window.open(url, '_blank', 'noopener');
}

async function autoFillWeather(leg, side, code) {
  code = (code || '').toUpperCase().trim();
  if (!code) { toast('Set the airport code first (Step 3).', 'bad'); return; }
  const tempField = leg.querySelector(side === 'origin' ? '.fuel-temp-origin' : '.fuel-temp-dest');
  const btn = leg.querySelector(side === 'origin' ? '.weather-origin' : '.weather-dest');
  const oldTxt = btn.textContent;
  btn.textContent = '…';
  btn.disabled = true;

  const t = await getCurrentTemperature(code);
  if (t === null) {
    toast(`Weather unavailable for ${code}. Enter temperature manually.`, 'bad');
  } else {
    tempField.value = t.toFixed(1);
    tempField.dispatchEvent(new Event('input'));
    tempField.title = `Auto-filled from Aviation Weather Center METAR for ${code}`;
    tempField.style.background = '#e6fffa';
    toast(`Weather set for ${code}: ${t.toFixed(1)}°C`, 'good');
  }
  btn.textContent = oldTxt;
  btn.disabled = false;
}

function hydrateLeg(leg, d) {
  const set = (sel, v) => { const el = leg.querySelector(sel); if (el != null && v != null && v !== '') el.value = v; };
  const chk = (sel, v) => { const el = leg.querySelector(sel); if (el && v !== undefined) el.checked = !!v; };
  set('.fuel-required', d.fuelRequired);
  set('.fbo-origin', d.fboOrigin);
  set('.fbo-dest', d.fboDest);
  set('.fuel-price-origin', d.priceOrigin);
  set('.fuel-price-dest', d.priceDest);
  set('.fuel-temp-origin', d.tempOrigin);
  set('.fuel-temp-dest', d.tempDest);
  set('.leg-max-fuel', d.maxFuel);
  set('.leg-min-gal-waive', d.minGalToWaive);
  set('.landing-fuel-desired', d.landingFuelDesired);
  ['ramp','handling','landing','facility','overnight','other'].forEach(f => {
    if (d[`fee_${f}_o`] != null) set(`.fee-${f}-o`, d[`fee_${f}_o`]);
    if (d[`fee_${f}_d`] != null) set(`.fee-${f}-d`, d[`fee_${f}_d`]);
    if (d[`wv_${f}_o`] !== undefined) chk(`.wv-${f}-o`, d[`wv_${f}_o`]);
    if (d[`wv_${f}_d`] !== undefined) chk(`.wv-${f}-d`, d[`wv_${f}_d`]);
  });
  leg.querySelector('.fuel-temp-origin').dispatchEvent(new Event('input'));
  leg.querySelector('.fuel-temp-dest').dispatchEvent(new Event('input'));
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
    origin: (legEl._origin || '').toUpperCase(),
    dest: (legEl._dest || '').toUpperCase(),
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
    landingFuelDesired: val('.landing-fuel-desired', true),
    origFees, destFees
  };
}

function sumFees(feeObj, includeWaivable) {
  return Object.values(feeObj).reduce((s, f) => {
    if (includeWaivable) return s + (f.amount || 0);
    return s + (f.waivable ? 0 : (f.amount || 0));
  }, 0);
}

// ============================================================
// OPTIMIZATION
// ============================================================
function calculate() {
  const legEls = Array.from($$('#legs-container .leg'));
  if (legEls.length === 0) {
    $('#results').innerHTML = '<div class="results-empty">No legs configured. Go back to Step 3 to add legs.</div>';
    return;
  }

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

    const legMaxFuel = leg.maxFuel > 0 ? leg.maxFuel : defaultMaxFuel;
    const minGalToWaive = Math.max(0, leg.minGalToWaive || 0);
    const landingFuelDesired = Math.max(0, leg.landingFuelDesired || 0);

    if (!leg.origin || !leg.dest) warnings.push(`Leg ${i+1}: missing airport code.`);
    if (leg.fuelRequired <= 0) warnings.push(`Leg ${i+1}: fuel required for leg is 0.`);
    if (leg.priceOrigin <= 0) warnings.push(`Leg ${i+1}: origin fuel price is 0.`);
    if (leg.priceDest <= 0 && !isLast) warnings.push(`Leg ${i+1}: destination fuel price is 0.`);

    const densO = leg.densityOrigin || densityAtTemp(fuelType, leg.tempOrigin);
    const densD = leg.densityDest || densityAtTemp(fuelType, leg.tempDest);

    // Fuel needed at destination arrival = next leg burn (or reserve on last leg) + landing fuel desired
    const forwardNeed = isLast ? minReserve : nextLeg.fuelRequired;
    const fuelNeededAtDest = forwardNeed + landingFuelDesired;

    // Departure fuel from origin = leg burn + fuelNeededAtDest (base loadout for the leg)
    // (Baseline departure fuel — before deciding to tanker.)
    const departureFuelBaseline = leg.fuelRequired + fuelNeededAtDest;

    // === Option A: TANKER === (buy extra at origin, don't fuel at dest)
    const tankerPenaltyBurn = fuelNeededAtDest * penaltyPct;
    const extraTankeredLbs = fuelNeededAtDest + tankerPenaltyBurn;
    const totalOriginBuyLbs = leg.fuelRequired + extraTankeredLbs;
    const tankerGallonsExtra = extraTankeredLbs / densO;
    const tankerCostExtra = tankerGallonsExtra * leg.priceOrigin;
    const destFeesIfNoBuy = sumFees(leg.destFees, true);

    // === Option B: BUY AT DEST ===
    const destBuyLbs = fuelNeededAtDest;
    const destGallons = destBuyLbs / densD;
    const buyDestCost = destGallons * (leg.priceDest || 0);
    const destWaiverMet_full = destGallons >= minGalToWaive;
    const destFeesIfBuy = destWaiverMet_full
      ? sumFees(leg.destFees, false)
      : sumFees(leg.destFees, true);
    const destFeeDelta = destFeesIfNoBuy - destFeesIfBuy;

    let totalTankerLegCost, totalBuyLegCost, savings, recommendation, optimalBuyOriginLbs, capped;
    let destGallonsPurchased = 0;
    let destWaiverApplied = false;
    // Actual "departure fuel from this leg's origin" once decision is made.
    let departureFuel;
    // Fuel loaded at destination (post-arrival, for next leg).
    let loadingFuelAtDest = 0;

    if (isLast) {
      if (minReserve > 0 || landingFuelDesired > 0) {
        totalTankerLegCost = tankerCostExtra;
        totalBuyLegCost = buyDestCost + destFeesIfBuy;
        savings = totalBuyLegCost - totalTankerLegCost;
        optimalBuyOriginLbs = savings > 0 ? extraTankeredLbs : 0;
      } else {
        totalTankerLegCost = 0; totalBuyLegCost = 0; savings = 0; optimalBuyOriginLbs = 0;
      }
      recommendation = savings > 5 ? 'TANKER' : (savings < -5 ? 'BUY' : 'NEUTRAL');
      capped = false;
      if (recommendation !== 'TANKER' && fuelNeededAtDest > 0) {
        destGallonsPurchased = destGallons;
        destWaiverApplied = destWaiverMet_full;
        loadingFuelAtDest = fuelNeededAtDest;
      }
      departureFuel = leg.fuelRequired + (recommendation === 'TANKER' ? optimalBuyOriginLbs : 0);
    } else {
      totalTankerLegCost = tankerCostExtra + destFeesIfNoBuy;
      totalBuyLegCost = buyDestCost + destFeesIfBuy;
      savings = totalBuyLegCost - totalTankerLegCost;
      optimalBuyOriginLbs = savings > 0 ? extraTankeredLbs : 0;
      recommendation = savings > 5 ? 'TANKER' : (savings < -5 ? 'BUY' : 'NEUTRAL');

      if (recommendation === 'TANKER' && totalOriginBuyLbs > legMaxFuel) {
        const availableExtra = Math.max(0, legMaxFuel - leg.fuelRequired);
        const tankeredExtraCapped = availableExtra / (1 + penaltyPct);
        const cappedGallonsExtra = availableExtra / densO;
        const cappedCostExtra = cappedGallonsExtra * leg.priceOrigin;
        const remainingToBuyAtDest = Math.max(0, fuelNeededAtDest - tankeredExtraCapped);
        const remainingGal = remainingToBuyAtDest / densD;
        const remainingCost = remainingGal * (leg.priceDest || 0);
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
        loadingFuelAtDest = remainingToBuyAtDest;
        warnings.push(`Leg ${i+1}: Max fuel load (${fmt0(legMaxFuel)} lb) capped tankering; partial fuel at dest.`);
      } else {
        capped = false;
        if (recommendation !== 'TANKER') {
          destGallonsPurchased = destGallons;
          destWaiverApplied = destWaiverMet_full;
          loadingFuelAtDest = fuelNeededAtDest;
        }
      }
      departureFuel = leg.fuelRequired + (recommendation === 'TANKER' ? optimalBuyOriginLbs : 0);
    }

    totalBaselineCost += totalBuyLegCost;
    totalTankerCost += (recommendation === 'TANKER') ? totalTankerLegCost : totalBuyLegCost;

    legAnalyses.push({
      leg, i, isLast, densO, densD, fuelNeededAtDest, landingFuelDesired, forwardNeed,
      tankerPenaltyBurn, extraTankeredLbs, totalOriginBuyLbs,
      tankerGallonsExtra, tankerCostExtra, destBuyLbs, destGallons, buyDestCost,
      destFeesIfNoBuy, destFeesIfBuy, destFeeDelta,
      totalTankerLegCost, totalBuyLegCost, savings, recommendation, optimalBuyOriginLbs, capped,
      legMaxFuel, minGalToWaive, destGallonsPurchased, destWaiverApplied, destWaiverMet_full,
      departureFuel, loadingFuelAtDest, departureFuelBaseline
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
          <th class="num">Departure Fuel (lb)</th>
          <th class="num">Loading Fuel at Dest (lb)</th>
          <th class="num">Origin $/gal</th>
          <th class="num">Dest $/gal</th>
          <th class="num">Leg Savings</th>
          <th>Recommendation</th>
        </tr>
      </thead>
      <tbody>
        ${r.legAnalyses.map(a => {
          const recClass = a.recommendation === 'TANKER' ? 'rec-tanker' : (a.recommendation === 'BUY' ? 'rec-buy' : '');
          return `
          <tr>
            <td>${a.i + 1}</td>
            <td><b>${a.leg.origin}</b> → <b>${a.leg.dest}</b></td>
            <td class="num">${fmt0(a.departureFuel)}</td>
            <td class="num">${fmt0(a.loadingFuelAtDest)}</td>
            <td class="num">$${a.leg.priceOrigin.toFixed(2)}</td>
            <td class="num">${a.leg.priceDest ? '$' + a.leg.priceDest.toFixed(2) : '—'}</td>
            <td class="num ${a.savings >= 0 ? '' : 'bad'}">${fmt$(a.savings)}${a.capped ? ' ⚠' : ''}</td>
            <td class="${recClass}">${a.recommendation}${a.capped ? ' (capped)' : ''}</td>
          </tr>
        `;}).join('')}
      </tbody>
    </table>
  `;

  const explanationsHTML = r.legAnalyses.map(a => {
    const lg = a.leg;
    const recTag = a.recommendation === 'TANKER'
      ? '<span class="rec rec-tanker">TANKER FROM ORIGIN</span>'
      : (a.recommendation === 'BUY'
          ? '<span class="rec rec-buy">BUY AT DESTINATION</span>'
          : '<span class="rec rec-neutral">NEUTRAL — either option is fine</span>');

    let text = '';
    if (a.isLast && a.fuelNeededAtDest === 0) {
      text = `Final leg with no reserve or landing-fuel requirement — no tankering decision needed. Purchase fuel at ${lg.origin} to cover the leg burn of ${fmt0(lg.fuelRequired)} lb.`;
    } else {
      const originDens = a.densO.toFixed(3);
      const destDens = a.densD.toFixed(3);
      text = `
Fuel needed at ${lg.dest} arrival: <b>${fmt0(a.fuelNeededAtDest)} lb</b>${a.landingFuelDesired > 0 ? ` (${fmt0(a.forwardNeed)} for next leg + ${fmt0(a.landingFuelDesired)} landing fuel desired)` : (a.isLast ? ' (reserve)' : ' (next leg burn)')}.

<div class="calc">Origin fuel temp: ${lg.tempOrigin}°C → density = ${originDens} lb/gal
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

DELTA (Option B − Option A) = ${fmt$(a.savings)}</div>

<b>Plan for this leg:</b>
  Departure fuel from ${lg.origin}: <b>${fmt0(a.departureFuel)} lb</b>
  Loading fuel at ${lg.dest}: <b>${fmt0(a.loadingFuelAtDest)} lb</b> (${fmt(a.destGallonsPurchased)} gal)
  Max fuel used for this leg: <b>${fmt0(a.legMaxFuel)} lb</b>
  Waiver threshold: <b>${fmt0(a.minGalToWaive)} gal</b>
  Waivable fee savings included: <b>${a.destWaiverApplied ? 'YES' : 'NO'}</b>
${a.capped ? '\n<b style="color:#b91c1c;">Note: capped by per-leg max fuel load; partial fuel is purchased at destination.</b>' : ''}
`;
    }
    return `
      <div class="leg-explanation">
        <h4>Leg ${a.i + 1}: ${lg.origin} → ${lg.dest}  ${recTag}</h4>
        <div style="white-space: pre-line;">${text}</div>
      </div>
    `;
  }).join('');

  el.innerHTML = warningsHTML + summaryHTML + tableHTML + '<h3 style="margin-top:20px; font-size:14px; text-transform:uppercase; color:var(--ink-2); letter-spacing:0.03em;">Calculations &amp; Explanation</h3>' + explanationsHTML;
}

// ============================================================
// PDF EXPORT — two variants: simplified vs detailed
// ============================================================
function buildPdfHtml(data, variant) {
  const { tripName, tripDate, pilot, copilot, tail, acType, fuelType, r } = data;
  const B = 'border:1px solid #e3e7ed;';
  const MONO = "font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;";
  const isSimple = variant === 'simple';

  const summary = `
    <div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px;">
      <div style="flex:1 1 160px; background:#fafbfc; ${B} padding:10px 12px; border-radius:6px;">
        <div style="font-size:9px; text-transform:uppercase; color:#64748b; font-weight:600; letter-spacing:0.04em;">Optimized Cost</div>
        <div style="font-size:16px; font-weight:700; margin-top:4px; color:#047857; ${MONO}">${fmt$(r.totalTankerCost)}</div>
      </div>
      <div style="flex:1 1 160px; background:#fafbfc; ${B} padding:10px 12px; border-radius:6px;">
        <div style="font-size:9px; text-transform:uppercase; color:#64748b; font-weight:600; letter-spacing:0.04em;">Baseline Cost</div>
        <div style="font-size:16px; font-weight:700; margin-top:4px; color:#0f172a; ${MONO}">${fmt$(r.totalBaselineCost)}</div>
      </div>
      <div style="flex:1 1 160px; background:#fafbfc; ${B} padding:10px 12px; border-radius:6px;">
        <div style="font-size:9px; text-transform:uppercase; color:#64748b; font-weight:600; letter-spacing:0.04em;">Total Savings</div>
        <div style="font-size:16px; font-weight:700; margin-top:4px; color:${r.totalSavings>=0?'#047857':'#b91c1c'}; ${MONO}">${fmt$(r.totalSavings)}</div>
      </div>
      <div style="flex:1 1 160px; background:#fafbfc; ${B} padding:10px 12px; border-radius:6px;">
        <div style="font-size:9px; text-transform:uppercase; color:#64748b; font-weight:600; letter-spacing:0.04em;">Savings %</div>
        <div style="font-size:16px; font-weight:700; margin-top:4px; color:${r.savingsPct>=0?'#047857':'#b91c1c'}; ${MONO}">${r.savingsPct.toFixed(2)}%</div>
      </div>
    </div>
  `;

  const warnings = r.warnings.length
    ? r.warnings.map(w => `<div style="background:#fef3c7; border:1px solid #fbbf24; color:#92400e; padding:6px 10px; border-radius:4px; font-size:10.5px; margin:6px 0;">⚠ ${w}</div>`).join('')
    : '';

  // ===== SIMPLIFIED table: just departure fuel + loading fuel per leg =====
  const simpleRows = r.legAnalyses.map(a => {
    const recColor = a.recommendation === 'TANKER' ? '#0b5cd8' : (a.recommendation === 'BUY' ? '#047857' : '#64748b');
    const numTd = `padding:8px 10px; border-bottom:1px solid #e3e7ed; text-align:right; ${MONO} font-size:11px;`;
    const txtTd = `padding:8px 10px; border-bottom:1px solid #e3e7ed; text-align:left; font-size:11px;`;
    return `<tr>
      <td style="${txtTd}"><b>${a.i+1}</b></td>
      <td style="${txtTd}"><b>${a.leg.origin}</b> → <b>${a.leg.dest}</b></td>
      <td style="${numTd}"><b>${fmt0(a.departureFuel)} lb</b></td>
      <td style="${numTd}">${fmt0(a.loadingFuelAtDest)} lb</td>
      <td style="${txtTd} color:${recColor}; font-weight:700;">${a.recommendation}${a.capped?' (cap)':''}</td>
    </tr>`;
  }).join('');

  const thStyle = 'padding:8px 10px; text-align:left; background:#f1f5f9; font-weight:700; color:#334155; font-size:10px; text-transform:uppercase; letter-spacing:0.04em; border-bottom:2px solid #cbd5e1;';
  const thNum = thStyle + ' text-align:right;';
  const simpleTable = `
    <table style="width:100%; border-collapse:collapse; margin:8px 0 14px;">
      <thead><tr>
        <th style="${thStyle}">Leg</th>
        <th style="${thStyle}">Route</th>
        <th style="${thNum}">Departure Fuel</th>
        <th style="${thNum}">Loading at Dest</th>
        <th style="${thStyle}">Action</th>
      </tr></thead>
      <tbody>${simpleRows}</tbody>
    </table>
  `;

  // ===== DETAILED table (full recommendations with prices) =====
  const detailedRows = r.legAnalyses.map(a => {
    const recColor = a.recommendation === 'TANKER' ? '#0b5cd8' : (a.recommendation === 'BUY' ? '#047857' : '#64748b');
    const numTd = `padding:5px 6px; border-bottom:1px solid #e3e7ed; text-align:right; ${MONO} font-size:10px;`;
    const txtTd = `padding:5px 6px; border-bottom:1px solid #e3e7ed; text-align:left; font-size:10px;`;
    return `<tr>
      <td style="${txtTd}">${a.i+1}</td>
      <td style="${txtTd}"><b>${a.leg.origin}</b> → <b>${a.leg.dest}</b></td>
      <td style="${numTd}">${fmt0(a.departureFuel)}</td>
      <td style="${numTd}">${fmt0(a.loadingFuelAtDest)}</td>
      <td style="${numTd}">$${a.leg.priceOrigin.toFixed(2)}</td>
      <td style="${numTd}">${a.leg.priceDest?'$'+a.leg.priceDest.toFixed(2):'—'}</td>
      <td style="${numTd} color:${a.savings>=0?'#0f172a':'#b91c1c'};">${fmt$(a.savings)}${a.capped?' ⚠':''}</td>
      <td style="${txtTd} color:${recColor}; font-weight:700;">${a.recommendation}${a.capped?' (capped)':''}</td>
    </tr>`;
  }).join('');
  const detailedTable = `
    <table style="width:100%; border-collapse:collapse; margin:8px 0 14px;">
      <thead><tr>
        <th style="${thStyle}">Leg</th>
        <th style="${thStyle}">Route</th>
        <th style="${thNum}">Dep. Fuel (lb)</th>
        <th style="${thNum}">Load @ Dest (lb)</th>
        <th style="${thNum}">Origin $/gal</th>
        <th style="${thNum}">Dest $/gal</th>
        <th style="${thNum}">Leg Savings</th>
        <th style="${thStyle}">Recommendation</th>
      </tr></thead>
      <tbody>${detailedRows}</tbody>
    </table>
  `;

  // ===== DETAILED explanations =====
  const explanations = r.legAnalyses.map(a => {
    const lg = a.leg;
    const recBg = a.recommendation === 'TANKER' ? '#dbeafe' : (a.recommendation === 'BUY' ? '#d1fae5' : '#f1f5f9');
    const recFg = a.recommendation === 'TANKER' ? '#0b5cd8' : (a.recommendation === 'BUY' ? '#047857' : '#64748b');
    const recLabel = a.recommendation === 'TANKER' ? 'TANKER FROM ORIGIN' : (a.recommendation === 'BUY' ? 'BUY AT DESTINATION' : 'NEUTRAL — either is fine');
    const recTag = `<span style="display:inline-block; padding:2px 8px; border-radius:3px; font-weight:700; font-size:9.5px; background:${recBg}; color:${recFg}; margin-left:6px; vertical-align:middle;">${recLabel}</span>`;

    let body = '';
    if (a.isLast && a.fuelNeededAtDest === 0) {
      body = `<div style="font-size:10.5px; line-height:1.5;">Final leg with no forward-fuel requirement. Depart <b>${lg.origin}</b> with <b>${fmt0(a.departureFuel)} lb</b>.</div>`;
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

      const planSummary = `<div style="font-size:10.5px; line-height:1.6; margin:6px 0; padding:6px 10px; background:#eff6ff; border:1px solid #bfdbfe; border-radius:3px;"><b>Plan for this leg:</b><br>
                &bull; Departure fuel from ${lg.origin}: <b>${fmt0(a.departureFuel)} lb</b><br>
                &bull; Loading fuel at ${lg.dest}: <b>${fmt0(a.loadingFuelAtDest)} lb</b> (${fmt(a.destGallonsPurchased)} gal)<br>
                &bull; Max fuel used for this leg: <b>${fmt0(a.legMaxFuel)} lb</b><br>
                &bull; Landing fuel desired: <b>${fmt0(a.landingFuelDesired)} lb</b><br>
                &bull; Waiver threshold: <b>${fmt0(a.minGalToWaive)} gal</b> — Waivable savings applied: <b>${a.destWaiverApplied ? 'YES' : 'NO'}</b>
              </div>`;
      body = `<div style="font-size:10.5px; line-height:1.5;">Fuel needed at ${lg.dest} arrival: <b>${fmt0(a.fuelNeededAtDest)} lb</b>.</div>
              ${calcBlock}
              ${planSummary}
              ${a.capped ? '<div style="font-size:10.5px; color:#b91c1c;"><b>Note: capped by per-leg max fuel load; partial fuel is purchased at destination.</b></div>' : ''}`;
    }
    return `<div style="background:#f8fafc; border-left:3px solid #0b5cd8; padding:10px 12px; border-radius:4px; margin:10px 0; page-break-inside:avoid;">
      <div style="margin:0 0 6px; font-size:12px; color:#0b5cd8; font-weight:700;">Leg ${a.i+1}: ${lg.origin} → ${lg.dest} ${recTag}</div>
      ${body}
    </div>`;
  }).join('');

  // ===== SIMPLIFIED per-leg fuel summary block =====
  const simpleFuelBlocks = r.legAnalyses.map(a => {
    const recColor = a.recommendation === 'TANKER' ? '#0b5cd8' : (a.recommendation === 'BUY' ? '#047857' : '#64748b');
    return `<div style="background:#f8fafc; border-left:4px solid ${recColor}; padding:10px 14px; border-radius:4px; margin:8px 0; page-break-inside:avoid;">
      <div style="font-size:13px; font-weight:700; color:${recColor}; margin-bottom:6px;">Leg ${a.i+1}: ${a.leg.origin} → ${a.leg.dest} · ${a.recommendation}${a.capped?' (capped)':''}</div>
      <table style="width:100%; font-size:11px; border-collapse:collapse;">
        <tr>
          <td style="padding:4px 8px; color:#64748b; width:60%;">Departure fuel (load at ${a.leg.origin})</td>
          <td style="padding:4px 8px; text-align:right; ${MONO} font-weight:700;">${fmt0(a.departureFuel)} lb</td>
        </tr>
        <tr>
          <td style="padding:4px 8px; color:#64748b;">Loading fuel at ${a.leg.dest}</td>
          <td style="padding:4px 8px; text-align:right; ${MONO} font-weight:700;">${fmt0(a.loadingFuelAtDest)} lb${a.loadingFuelAtDest > 0 ? ` (${fmt(a.destGallonsPurchased)} gal)` : ''}</td>
        </tr>
      </table>
    </div>`;
  }).join('');

  // ===== Compose PDF =====
  const header = `
    <div style="border-bottom:2px solid #0b5cd8; padding-bottom:14px; margin-bottom:18px;">
      <h1 style="margin:0; font-size:22px; color:#0b5cd8; font-weight:800;">Fuel Cost Optimizer Report</h1>
      <div style="margin:4px 0 0; font-size:11px; color:#64748b;">${isSimple ? 'Simplified' : 'Detailed'} · Generated ${new Date().toLocaleString()}</div>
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
    <h2 style="font-size:11px; text-transform:uppercase; color:#334155; letter-spacing:0.05em; margin:0 0 6px; font-weight:700;">Summary</h2>
    ${summary}
  `;

  const disclaimer = `
    <div style="margin-top:22px; padding-top:10px; border-top:1px solid #e3e7ed; font-size:9.5px; color:#64748b; line-height:1.5;">
      <p style="margin:0 0 6px;"><b>Disclaimer:</b> This report is a planning aid. Actual fuel loads, prices, fees, and burns must be verified with the pilot's flight plan, POH/AFM, and the FBO of choice at time of departure. Density calculations use ASTM D1655 / CAN 2-3, 25-M82 references at 15°C with a −0.08%/°C temperature correction.</p>
      <p style="margin:8px 0 0;">Report signed by: ______________________ (Pilot in Command) &nbsp;&nbsp; Date: ____________</p>
    </div>
  `;

  if (isSimple) {
    return header
      + `<h2 style="font-size:11px; text-transform:uppercase; color:#334155; letter-spacing:0.05em; margin:6px 0; font-weight:700;">Per-Leg Fuel Plan</h2>`
      + simpleTable
      + `<h2 style="font-size:11px; text-transform:uppercase; color:#334155; letter-spacing:0.05em; margin:14px 0 6px; font-weight:700;">Fuel Loading Summary by Leg</h2>`
      + simpleFuelBlocks
      + disclaimer;
  }

  return header
    + `<h2 style="font-size:11px; text-transform:uppercase; color:#334155; letter-spacing:0.05em; margin:6px 0; font-weight:700;">Per-Leg Recommendations</h2>`
    + detailedTable
    + `<h2 style="font-size:11px; text-transform:uppercase; color:#334155; letter-spacing:0.05em; margin:14px 0 6px; font-weight:700;">Calculations &amp; Explanation</h2>`
    + explanations
    + disclaimer;
}

function trimTrailingWhitespace(canvas) {
  try {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    let lastContentRow = h - 1;
    const step = 4;
    for (let y = h - 1; y >= 0; y -= step) {
      const data = ctx.getImageData(0, y, w, 1).data;
      let hasContent = false;
      for (let x = 0; x < data.length; x += 4) {
        const r = data[x], g = data[x+1], b = data[x+2], a = data[x+3];
        if (a > 10 && (r < 245 || g < 245 || b < 245)) { hasContent = true; break; }
      }
      if (hasContent) { lastContentRow = y; break; }
    }
    const newHeight = Math.min(h, lastContentRow + 16);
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
  const MIN_SLICE_PX = Math.max(20, Math.floor(pxPerInch * 0.1));
  while (renderedY < canvas.height) {
    const remainingPx = canvas.height - renderedY;
    if (pageIndex > 0 && remainingPx < MIN_SLICE_PX) break;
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

async function exportPDF(variant) {
  variant = variant || 'detailed';
  const legEls = $$('#legs-container .leg');
  if (legEls.length === 0) { toast('No legs configured.', 'bad'); return; }
  if (!window.__lastCalcResult) calculate();
  const r = window.__lastCalcResult;
  if (!r) { toast('Please calculate first.', 'bad'); return; }

  const btn = variant === 'simple' ? $('#btn-pdf-simple') : $('#btn-pdf-detailed');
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

  const width = 780;
  const container = document.createElement('div');
  container.style.cssText = `position:absolute; left:-10000px; top:0; width:${width}px; background:#ffffff; color:#0f172a; font-family:Inter,Arial,sans-serif; font-size:11px; padding:24px; box-sizing:border-box;`;
  container.innerHTML = buildPdfHtml({ tripName, tripDate, pilot, copilot, tail, acType, fuelType, r }, variant);
  document.body.appendChild(container);

  try {
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch (e) { /* ignore */ }
    }
    await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
    const canvas = await html2canvas(container, {
      scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false, windowWidth: width + 48
    });
    if (!canvas || canvas.width === 0 || canvas.height === 0) throw new Error('Rendered canvas is empty.');
    const jsPDFCtor = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
    if (!jsPDFCtor) throw new Error('jsPDF not available.');
    sliceCanvasToPdf(canvas, jsPDFCtor, {
      pageWidthIn: 8.5, pageHeightIn: 11, marginIn: 0.4,
      filename: `FuelCostReport_${variant}_${safeName}_${tripDate}.pdf`
    });
    toast(`PDF (${variant}) downloaded.`, 'good');
  } catch (err) {
    console.error(err);
    toast('PDF export failed: ' + (err && err.message ? err.message : err), 'bad');
  } finally {
    if (container.parentNode) container.parentNode.removeChild(container);
    btn.textContent = oldLabel;
    btn.disabled = false;
  }
}

// ============================================================
// SAVE / LOAD (local file download + localStorage)
// ============================================================
function collectStateForSave() {
  return {
    version: 2,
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
    routes: readRoutes(),
    legs: Array.from($$('#legs-container .leg')).map(readLeg).map(l => ({
      origin: l.origin, dest: l.dest, fboOrigin: l.fboOrigin, fboDest: l.fboDest,
      fuelRequired: l.fuelRequired, priceOrigin: l.priceOrigin, priceDest: l.priceDest,
      tempOrigin: l.tempOrigin, tempDest: l.tempDest,
      maxFuel: l.maxFuel, minGalToWaive: l.minGalToWaive,
      landingFuelDesired: l.landingFuelDesired,
      ...['ramp','handling','landing','facility','overnight','other'].reduce((o,f)=>{
        o[`fee_${f}_o`] = l.origFees[f].amount; o[`fee_${f}_d`] = l.destFees[f].amount;
        o[`wv_${f}_o`] = l.origFees[f].waivable; o[`wv_${f}_d`] = l.destFees[f].waivable;
        return o;
      }, {})
    }))
  };
}

function saveTrip() {
  const data = collectStateForSave();
  // Save to localStorage (for later server-sync hook)
  try {
    const key = 'fco:trip:' + (data.tripName || 'untitled').replace(/[^a-z0-9-]+/gi,'_');
    localStorage.setItem(key, JSON.stringify(data));
    localStorage.setItem('fco:last', JSON.stringify(data));
  } catch (e) { /* ignore quota */ }

  // Also offer file download
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fuel_optimizer_${(data.tripName || 'trip').replace(/[^a-z0-9-]+/gi,'_')}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast('Trip saved.', 'good');
}

function loadTripFromFile() {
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
        applyLoadedState(data);
        toast('Trip loaded.', 'good');
      } catch (err) {
        toast('Invalid file: ' + err.message, 'bad');
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

function applyLoadedState(data) {
  $('#trip-name').value = data.tripName || '';
  $('#trip-date').value = data.tripDate || '';
  $('#pilot').value = data.pilot || '';
  $('#copilot').value = data.copilot || '';
  $('#tail').value = data.tail || '';
  $('#ac-type').value = data.acType || '';
  $('#fuel-type').value = data.fuelType || 'JETA';
  $('#default-max-fuel').value = data.defaultMaxFuel || data.maxFuel || 14620;
  $('#min-reserve').value = data.minReserve || 0;
  $('#tanker-penalty').value = data.tankerPenalty || 3;

  // Rebuild routes
  $('#route-container').innerHTML = '';
  ROUTE_COUNT = 0;
  const routes = data.routes || (data.legs || []).map(l => ({ origin: l.origin, dest: l.dest }));
  routes.forEach(r => addRouteItem(r));
  if (routes.length === 0) addRouteItem();

  // Rebuild legs (with full data)
  $('#legs-container').innerHTML = '';
  LEG_COUNT = 0;
  (data.legs || []).forEach(l => addLegCard(l));
}

function resetAll() {
  if (!confirm('Reset all inputs? This cannot be undone.')) return;
  ['trip-name','pilot','copilot','tail','ac-type'].forEach(id => $('#' + id).value = '');
  $('#trip-date').value = new Date().toISOString().slice(0,10);
  $('#default-max-fuel').value = 14620;
  $('#min-reserve').value = 0;
  $('#tanker-penalty').value = 3;
  $('#fuel-type').value = 'JETA';
  $('#route-container').innerHTML = '';
  $('#legs-container').innerHTML = '';
  $('#results').innerHTML = '';
  ROUTE_COUNT = 0;
  LEG_COUNT = 0;
  addRouteItem();
  goToStep(1);
  toast('Reset complete.', 'good');
}

// ============================================================
// INIT
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  $('#trip-date').value = new Date().toISOString().slice(0,10);

  // Wizard navigation
  document.querySelectorAll('.btn-next').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = parseInt(btn.dataset.next, 10);
      if (validateStep(currentStep)) goToStep(target);
    });
  });
  document.querySelectorAll('.btn-prev').forEach(btn => {
    btn.addEventListener('click', () => {
      goToStep(parseInt(btn.dataset.prev, 10));
    });
  });
  // Clickable "done" pills to jump back
  document.querySelectorAll('.step-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      if (pill.classList.contains('done')) {
        goToStep(parseInt(pill.dataset.step, 10));
      }
    });
  });

  // Route buttons
  $('#btn-add-route').addEventListener('click', () => addRouteItem());

  // Results actions
  $('#btn-calc').addEventListener('click', calculate);
  $('#btn-pdf-simple').addEventListener('click', () => exportPDF('simple'));
  $('#btn-pdf-detailed').addEventListener('click', () => exportPDF('detailed'));
  $('#btn-save-trip').addEventListener('click', saveTrip);

  // Header actions
  $('#btn-save-header').addEventListener('click', saveTrip);
  $('#btn-load').addEventListener('click', loadTripFromFile);
  $('#btn-reset').addEventListener('click', resetAll);

  // Fuel type change should re-run density on all existing legs (change handler is attached per-leg)
  // Start with an empty first route entry
  addRouteItem();

  goToStep(1);
});

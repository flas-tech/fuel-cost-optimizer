/* Cached airport lookup for common US airports.
   Coordinates + name + region. Full list served from OurAirports at runtime for unknown codes. */
const AIRPORT_CACHE = {
  // Florida (user's home base)
  "KJUP": { name: "Jupiter (private) — check charts", lat: 26.923, lon: -80.144, region: "SE" },
  "KPBI": { name: "Palm Beach International", lat: 26.6832, lon: -80.0956, region: "SE" },
  "KFLL": { name: "Fort Lauderdale-Hollywood Intl", lat: 26.0725, lon: -80.1527, region: "SE" },
  "KMIA": { name: "Miami International", lat: 25.7959, lon: -80.2870, region: "SE" },
  "KOPF": { name: "Miami-Opa Locka Executive", lat: 25.9070, lon: -80.2784, region: "SE" },
  "KTMB": { name: "Miami Executive (Kendall-Tamiami)", lat: 25.6479, lon: -80.4328, region: "SE" },
  "KFXE": { name: "Fort Lauderdale Executive", lat: 26.1974, lon: -80.1707, region: "SE" },
  "KAPF": { name: "Naples Municipal", lat: 26.1526, lon: -81.7752, region: "SE" },
  "KFMY": { name: "Page Field", lat: 26.5867, lon: -81.8632, region: "SE" },
  "KRSW": { name: "SW Florida International", lat: 26.5362, lon: -81.7552, region: "SE" },
  "KMCO": { name: "Orlando International", lat: 28.4294, lon: -81.3089, region: "SE" },
  "KORL": { name: "Orlando Executive", lat: 28.5455, lon: -81.3329, region: "SE" },
  "KSFB": { name: "Orlando Sanford International", lat: 28.7776, lon: -81.2375, region: "SE" },
  "KTPA": { name: "Tampa International", lat: 27.9755, lon: -82.5332, region: "SE" },
  "KPIE": { name: "St Pete-Clearwater International", lat: 27.9106, lon: -82.6874, region: "SE" },
  "KJAX": { name: "Jacksonville International", lat: 30.4941, lon: -81.6879, region: "SE" },
  "KCRG": { name: "Jacksonville Executive at Craig", lat: 30.3363, lon: -81.5144, region: "SE" },
  "KDAB": { name: "Daytona Beach International", lat: 29.1799, lon: -81.0581, region: "SE" },
  "KVRB": { name: "Vero Beach Regional", lat: 27.6555, lon: -80.4179, region: "SE" },
  "KTLH": { name: "Tallahassee International", lat: 30.3965, lon: -84.3503, region: "SE" },
  "KHWO": { name: "North Perry", lat: 26.0012, lon: -80.2407, region: "SE" },
  "KEYW": { name: "Key West International", lat: 24.5561, lon: -81.7595, region: "SE" },
  // NE
  "KTEB": { name: "Teterboro", lat: 40.8501, lon: -74.0608, region: "EA" },
  "KJFK": { name: "John F Kennedy International", lat: 40.6398, lon: -73.7789, region: "EA" },
  "KLGA": { name: "LaGuardia", lat: 40.7772, lon: -73.8726, region: "EA" },
  "KEWR": { name: "Newark Liberty International", lat: 40.6925, lon: -74.1687, region: "EA" },
  "KHPN": { name: "Westchester County", lat: 41.0670, lon: -73.7076, region: "EA" },
  "KBOS": { name: "Boston Logan International", lat: 42.3656, lon: -71.0096, region: "NE" },
  "KBED": { name: "Hanscom Field", lat: 42.4700, lon: -71.2890, region: "NE" },
  "KDCA": { name: "Ronald Reagan Washington National", lat: 38.8521, lon: -77.0377, region: "EA" },
  "KIAD": { name: "Washington Dulles International", lat: 38.9445, lon: -77.4558, region: "EA" },
  "KBWI": { name: "Baltimore/Washington International", lat: 39.1754, lon: -76.6683, region: "EA" },
  "KPHL": { name: "Philadelphia International", lat: 39.8721, lon: -75.2411, region: "EA" },
  // Central/Midwest
  "KORD": { name: "Chicago O'Hare International", lat: 41.9786, lon: -87.9048, region: "GL" },
  "KMDW": { name: "Chicago Midway International", lat: 41.7860, lon: -87.7524, region: "GL" },
  "KPWK": { name: "Chicago Executive", lat: 42.1142, lon: -87.9015, region: "GL" },
  "KDTW": { name: "Detroit Metropolitan Wayne County", lat: 42.2124, lon: -83.3534, region: "GL" },
  "KMSP": { name: "Minneapolis-St Paul International", lat: 44.8848, lon: -93.2223, region: "GL" },
  "KSTL": { name: "St Louis Lambert International", lat: 38.7487, lon: -90.3700, region: "CE" },
  "KCLE": { name: "Cleveland Hopkins International", lat: 41.4117, lon: -81.8498, region: "GL" },
  // Texas & SW
  "KDAL": { name: "Dallas Love Field", lat: 32.8471, lon: -96.8518, region: "SW" },
  "KDFW": { name: "Dallas/Fort Worth International", lat: 32.8998, lon: -97.0403, region: "SW" },
  "KHOU": { name: "William P Hobby", lat: 29.6454, lon: -95.2789, region: "SW" },
  "KIAH": { name: "Houston Intercontinental", lat: 29.9902, lon: -95.3368, region: "SW" },
  "KAUS": { name: "Austin-Bergstrom International", lat: 30.1975, lon: -97.6664, region: "SW" },
  "KSAT": { name: "San Antonio International", lat: 29.5337, lon: -98.4698, region: "SW" },
  "KELP": { name: "El Paso International", lat: 31.8072, lon: -106.3776, region: "SW" },
  "KPHX": { name: "Phoenix Sky Harbor International", lat: 33.4343, lon: -112.0080, region: "WP" },
  "KSDL": { name: "Scottsdale", lat: 33.6229, lon: -111.9106, region: "WP" },
  "KTUS": { name: "Tucson International", lat: 32.1161, lon: -110.9411, region: "WP" },
  "KABQ": { name: "Albuquerque International Sunport", lat: 35.0402, lon: -106.6091, region: "SW" },
  "KLAS": { name: "Harry Reid International", lat: 36.0800, lon: -115.1522, region: "WP" },
  // West
  "KLAX": { name: "Los Angeles International", lat: 33.9425, lon: -118.4081, region: "WP" },
  "KVNY": { name: "Van Nuys", lat: 34.2098, lon: -118.4900, region: "WP" },
  "KBUR": { name: "Bob Hope (Burbank)", lat: 34.2007, lon: -118.3585, region: "WP" },
  "KSNA": { name: "John Wayne (Santa Ana)", lat: 33.6757, lon: -117.8683, region: "WP" },
  "KLGB": { name: "Long Beach", lat: 33.8177, lon: -118.1516, region: "WP" },
  "KSAN": { name: "San Diego International", lat: 32.7336, lon: -117.1897, region: "WP" },
  "KSJC": { name: "Norman Y Mineta San Jose International", lat: 37.3626, lon: -121.9291, region: "WP" },
  "KSFO": { name: "San Francisco International", lat: 37.6188, lon: -122.3754, region: "WP" },
  "KOAK": { name: "Oakland International", lat: 37.7213, lon: -122.2207, region: "WP" },
  "KSEA": { name: "Seattle-Tacoma International", lat: 47.4502, lon: -122.3088, region: "NM" },
  "KBFI": { name: "Boeing Field / King County International", lat: 47.5300, lon: -122.3020, region: "NM" },
  "KPDX": { name: "Portland International", lat: 45.5887, lon: -122.5975, region: "NM" },
  "KDEN": { name: "Denver International", lat: 39.8617, lon: -104.6731, region: "NM" },
  "KAPA": { name: "Centennial", lat: 39.5701, lon: -104.8492, region: "NM" },
  "KBJC": { name: "Rocky Mountain Metropolitan", lat: 39.9088, lon: -105.1172, region: "NM" },
  "KSLC": { name: "Salt Lake City International", lat: 40.7899, lon: -111.9791, region: "NM" },
  // SE additional
  "KATL": { name: "Hartsfield-Jackson Atlanta International", lat: 33.6407, lon: -84.4277, region: "SO" },
  "KPDK": { name: "DeKalb-Peachtree", lat: 33.8756, lon: -84.3021, region: "SO" },
  "KCLT": { name: "Charlotte Douglas International", lat: 35.2140, lon: -80.9431, region: "SO" },
  "KRDU": { name: "Raleigh-Durham International", lat: 35.8776, lon: -78.7875, region: "SO" },
  "KCHS": { name: "Charleston International", lat: 32.8986, lon: -80.0405, region: "SO" },
  "KBNA": { name: "Nashville International", lat: 36.1245, lon: -86.6782, region: "SO" },
  "KMEM": { name: "Memphis International", lat: 35.0424, lon: -89.9767, region: "SO" }
};

// Regional retail fuel price fallbacks (approximate averages, updated with 2026 AirNav data)
// Used only as "starting numbers" — user always overrides with actual FBO price.
const REGIONAL_PRICES = {
  "SE": { "JETA": 7.52, "100LL": 7.87 },   // Southeast
  "SO": { "JETA": 6.69, "100LL": 6.89 },   // Southern
  "NE": { "JETA": 7.59, "100LL": 7.57 },   // New England
  "EA": { "JETA": 7.32, "100LL": 7.26 },   // Eastern
  "GL": { "JETA": 6.45, "100LL": 6.65 },   // Great Lakes
  "CE": { "JETA": 5.91, "100LL": 6.50 },   // Central
  "SW": { "JETA": 6.33, "100LL": 6.56 },   // Southwest
  "NM": { "JETA": 7.18, "100LL": 7.14 },   // Northwest Mountain
  "WP": { "JETA": 7.64, "100LL": 7.52 },   // Western-Pacific
  "AK": { "JETA": 8.97, "100LL": 10.60 },  // Alaska
  "NATIONAL": { "JETA": 6.83, "100LL": 6.97 }
};

// Resolve airport by ICAO/FAA. Tries cache, then OurAirports on-demand.
async function resolveAirport(code) {
  if (!code) return null;
  code = code.toUpperCase().trim();
  if (AIRPORT_CACHE[code]) return { code, ...AIRPORT_CACHE[code] };
  // Try alternative K-prefix (e.g., "JFK" → "KJFK")
  if (code.length === 3 && AIRPORT_CACHE["K" + code]) {
    return { code: "K" + code, ...AIRPORT_CACHE["K" + code] };
  }
  // Fallback: try OurAirports CSV via jsDelivr (cached). Free, no key.
  try {
    const url = `https://davidmegginson.github.io/ourairports-data/airports.csv`;
    if (!window._ourAirportsPromise) {
      window._ourAirportsPromise = fetch(url).then(r => r.text()).then(csvText => {
        const rows = csvText.split('\n');
        const idx = {};
        // header: id,ident,type,name,latitude_deg,longitude_deg,...
        const header = rows[0].split(',');
        const iIdent = header.indexOf('ident');
        const iName = header.indexOf('name');
        const iLat = header.indexOf('latitude_deg');
        const iLon = header.indexOf('longitude_deg');
        const iIso = header.indexOf('iso_country');
        const iLocal = header.indexOf('local_code');
        for (let i = 1; i < rows.length; i++) {
          const c = rows[i].match(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g);
          if (!c) continue;
          const parse = j => (c[j] || '').replace(/^,?"?|"?$/g, '');
          const ident = parse(iIdent);
          if (!ident) continue;
          idx[ident] = {
            name: parse(iName),
            lat: parseFloat(parse(iLat)),
            lon: parseFloat(parse(iLon)),
            region: parse(iIso) === 'US' ? 'US' : 'INTL'
          };
          const local = parse(iLocal);
          if (local && !idx[local]) idx[local] = idx[ident];
        }
        return idx;
      }).catch(() => ({}));
    }
    const idx = await window._ourAirportsPromise;
    if (idx[code]) return { code, ...idx[code] };
  } catch (e) { /* ignore */ }
  return null;
}

// Fetch current temperature (Celsius) from Aviation Weather Center METAR for the given ICAO code.
// AWC does not send CORS headers, so we try direct first (in case AWC ever enables it), then
// fall through a small list of public CORS proxies. Returns null on any failure — the caller
// alerts the user to enter the temperature manually.
async function getCurrentTemperature(icaoCode) {
  const code = (icaoCode || '').toUpperCase().trim();
  if (!code) return null;
  const awcUrl = `https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(code)}&format=json&taf=false`;

  // Ordered list of attempts. Direct first (works if the user has installed a browser CORS
  // extension or if AWC ever enables CORS). Then a couple of public proxies. Each attempt has
  // a short timeout so a hung proxy doesn't stall the UI.
  const attempts = [
    { url: awcUrl,                                                                     timeout: 5000 },
    { url: `https://api.allorigins.win/raw?url=${encodeURIComponent(awcUrl)}`,           timeout: 8000 },
    { url: `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(awcUrl)}`,     timeout: 8000 }
  ];

  for (const a of attempts) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), a.timeout);
      const r = await fetch(a.url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!r.ok) continue;
      const j = await r.json();
      // AWC returns an array of METAR objects with a `temp` field in Celsius.
      if (Array.isArray(j) && j.length > 0 && typeof j[0].temp === 'number') {
        return j[0].temp;
      }
    } catch (e) {
      // Try next attempt.
    }
  }
  return null;
}

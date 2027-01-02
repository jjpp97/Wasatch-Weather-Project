// Wasatch Weather — starter app
// Data: Open-Meteo (HRRR -> GFS, 16 days) + National Weather Service.
//
// FUTURE: when the Python training pipeline exists, only getForecast() needs to change
// (e.g. fetch("forecast.json") produced by GitHub Actions). Everything else just renders.

const HOURLY_VARS = [
  "temperature_2m", "apparent_temperature",
  "precipitation", "rain", "showers", "snowfall",
  "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high",
  "wind_speed_10m", "wind_gusts_10m", "wind_direction_10m",
  "freezing_level_height",
  "is_day", // 1 while the sun is up; shades day and night on the cloud chart
  // Upper-air temperatures for the Kuchera snow-to-liquid ratio
  "temperature_700hPa", "temperature_650hPa", "temperature_600hPa",
  "temperature_550hPa", "temperature_500hPa",
];
// Fallback set if the API rejects any of the above
const HOURLY_VARS_MIN = [
  "temperature_2m", "precipitation", "rain", "snowfall", "cloud_cover",
  "wind_speed_10m", "wind_gusts_10m", "wind_direction_10m",
];
const CURRENT_VARS = [
  "temperature_2m", "wind_speed_10m", "wind_gusts_10m", "wind_direction_10m",
  "cloud_cover", "weather_code",
];

// Models drawn on the comparison charts: the fine-grid US guidance that resolves the Wasatch,
// plus ECMWF's AI model for the longer-range storm signal (it is coarse, so it runs low at Alta).
// The other coarse global models (ECMWF, ICON, UKMO, JMA, GEM, Météo-France) are left out because
// they smooth the terrain and run low at Alta. Add a line here to bring one back.
// These run out at different lead times (NAM ~2.5 days, NBM ~11 days, ECMWF AI ~15 days, GFS 16 days).
const MODELS = [
  // `dash` is the line pattern each model gets on both comparison charts (and in the keys under them in index.html)
  { id: "gfs_seamless", name: "GFS + HRRR (US)", color: "#ff8a5c", dash: [] },
  { id: "ncep_nbm_conus", name: "NBM (NWS blend)", color: "#ffd166", dash: [6, 3] },
  { id: "ncep_nam_conus", name: "NAM (US)", color: "#6cc3ff", dash: [2, 3] },
  { id: "ecmwf_aifs025_single", name: "ECMWF AI", color: "#b388ff", dash: [8, 3, 2, 3], cloudOnly: true }, // not on the snowfall chart or in its average
  // ECMWF's main model at 9 km. Drawn on the snowfall charts for comparison only: it is in no
  // average and on no other chart (snowOnly, notInAverage). Its snow water goes through the same
  // Kuchera ratio as the other models'.
  { id: "ecmwf_ifs", name: "ECMWF IFS (not in average)", color: "#ff6fae", dash: [], snowOnly: true, notInAverage: true },
];

// The resorts along the top of the page. Each one has its own forecast points (the entries in
// locations.json whose "area" matches `name`; the first is the point the whole page is for), its
// own measured-snow file and its own weather stations. The page shows one at a time, picked by
// "?area=" in the address, and reloads to switch.
//   snow        the study plot behind the measured-snow boxes (file written by scripts/fetch_stations.py)
//   tempExtra   the extra points on the temperature chart and the dash pattern each one gets
//   ridgePoint  the forecast point compared with a ridge-top station in the "Model check" line
//   stations    lat/lon are the stations' own positions; the wind loading rose uses them
const AREAS = {
  alta: {
    name: "Alta",
    snow: { file: "data/alta-collins.json", name: "Alta Collins station", tenths: false },
    tempExtra: { "alta-base": [7, 4], "alta-top-of-collins": [2, 3] },
    ridgePoint: "alta-mt-baldy",
    ridgeStations: ["AMB", "HDP"],
    // On the National Weather Service's public feed, read live. Alta's own four stations are
    // listed even when they are not reporting, so they appear on their own once they do.
    stationFeed: "nws",
    stations: [
      { id: "ATB", name: "Alta Base", elevation_ft: 8560, lat: 40.5890, lon: -111.6370 },
      { id: "AGD", name: "Alta Guard House", elevation_ft: 8799, lat: 40.5905, lon: -111.6380 },
      { id: "PC064", name: "Albion Basin", elevation_ft: 9026, lat: 40.5929, lon: -111.6244 },
      { id: "CLN", name: "Alta Collins", elevation_ft: 9662, lat: 40.5763, lon: -111.6383 },
      { id: "ALT", name: "Top of Collins", elevation_ft: 10443, lat: 40.5710, lon: -111.6310 },
      { id: "HDP", name: "Hidden Peak (Snowbird)", elevation_ft: 11000, lat: 40.5611, lon: -111.6452 },
      { id: "AMB", name: "Mt Baldy", elevation_ft: 11066, lat: 40.5677, lon: -111.6374 },
    ],
    // The resort's own mountain cams, shown on its Cams tab from highest on the mountain to lowest.
    // The addresses are the ones alta.com/weather uses; if Alta moves a camera its picture stops
    // loading and its address needs updating here.
    cams: [
      { name: "Mount Baldy", src: "https://app.prismcam.com/public/helpers/realtime_preview.php?c=88&s=720" },
      { name: "Salt Lake Valley", src: "https://alta-webcams.sfo3.cdn.digitaloceanspaces.com/collins_dtc.jpg" },
      { name: "Sugarloaf Peak", src: "https://alta-webcams.sfo3.cdn.digitaloceanspaces.com/sugar_peak.jpg" },
      { name: "East Greeley", src: "https://alta-webcams.sfo3.cdn.digitaloceanspaces.com/Greeley.jpg" },
      { name: "Mount Superior", src: "https://alta-webcams.sfo3.cdn.digitaloceanspaces.com/Superior.jpg" },
      { name: "Snow Stake", note: "Collins study plot · board cleared daily at 4am and 4pm, conditions permitting",
        src: "https://alta-webcams.sfo3.cdn.digitaloceanspaces.com/Collins_Snow_Stake.jpg" },
      { name: "Albion Basin", src: "https://app.prismcam.com/public/helpers/realtime_preview.php?c=65&s=720" },
      { name: "High Rustler", src: "https://alta-webcams.sfo3.cdn.digitaloceanspaces.com/Highrustler.jpg" },
    ],
    camSource: { name: "Alta Ski Area", url: "https://www.alta.com/weather" },
  },
  solitude: {
    name: "Solitude",
    snow: { file: "data/solitude-summit.json", name: "Solitude Summit station", tenths: true },
    tempExtra: { "solitude-base": [7, 4], "solitude-honeycomb-peak": [2, 3] },
    ridgePoint: "solitude-honeycomb-peak",
    ridgeStations: ["SOLHP"],
    // Not on the public feed: an hourly job saves their readings to this file (see scripts/fetch_stations.py)
    stationFeed: "data/solitude-stations.json",
    stations: [
      { id: "SOLBS", name: "Solitude Base", elevation_ft: 8200, lat: 40.6191, lon: -111.5939 },
      { id: "SOLMB", name: "Moonbeam", elevation_ft: 8750, lat: 40.61653, lon: -111.60297 },
      { id: "SOLAP", name: "Apex", elevation_ft: 9061, lat: 40.61379, lon: -111.60175 },
      { id: "SOLSM", name: "Solitude Summit", elevation_ft: 9641, lat: 40.60081, lon: -111.60364 },
      { id: "SOL", name: "Powderhorn", elevation_ft: 9888, lat: 40.6083, lon: -111.6044 },
      { id: "SOLHP", name: "Honeycomb Peak", elevation_ft: 10488, lat: 40.60167, lon: -111.61417 },
    ],
  },
  deervalley: {
    name: "Deer Valley",
    // Ontario's precipitation gauge reads almost nothing while snow piles up on its board (it
    // looks like a rain gauge that cannot catch snow), so no SWE is worked out from it (swe: false)
    snow: { file: "data/deer-valley-ontario.json", name: "DV Ontario station", tenths: true, swe: false },
    tempExtra: { "deer-valley-base": [7, 4], "deer-valley-empire-peak": [2, 3] },
    ridgePoint: "deer-valley-empire-peak",
    ridgeStations: ["EMPUT", "MBY"],
    // All on the National Weather Service's public feed, read live like Alta's
    stationFeed: "nws",
    stations: [
      { id: "DVE", name: "DV Burns", elevation_ft: 7333, lat: 40.634029, lon: -111.479465 },
      { id: "UTONM", name: "SR-224 Ontario Mine (road)", elevation_ft: 7723, lat: 40.6253, lon: -111.4968 },
      { id: "SNV", name: "DV Ruby", elevation_ft: 8300, lat: 40.6152, lon: -111.5110 },
      { id: "DVB", name: "DV Bald Eagle", elevation_ft: 8400, lat: 40.6236, lon: -111.4809 },
      { id: "DVP", name: "DV Park Peak", elevation_ft: 8868, lat: 40.59296, lon: -111.49270 },
      { id: "DVO", name: "DV Ontario", elevation_ft: 9100, lat: 40.609141, lon: -111.497424 },
      { id: "MBY", name: "DV Mount Baldy", elevation_ft: 9347, lat: 40.6089, lon: -111.4802 },
      { id: "EMPUT", name: "DV Empire Peak", elevation_ft: 9570, lat: 40.6119, lon: -111.5272 },
    ],
  },
};
// Backcountry stations in the canyons, outside any resort's list. They have no page of their own:
// each is one more table on the Weather Stations page (in the Locations menu), after the resorts'.
// All on the National Weather Service's public feed. The SNOTEL sites (ids ending in U1) send
// only temperature to that feed; their snow depth and water are not on it.
const STATION_GROUPS = {
  lcc: {
    name: "Little Cottonwood Canyon",
    stationFeed: "nws",
    stations: [
      { id: "SBDU1", name: "Snowbird SNOTEL (Gad Valley)", elevation_ft: 9177, lat: 40.5640, lon: -111.6550 },
      { id: "ATRU1", name: "Atwater SNOTEL", elevation_ft: 8753, lat: 40.5900, lon: -111.6400 },
      { id: "ATH20", name: "Atwater Study Plot", elevation_ft: 8752, lat: 40.5915, lon: -111.6378 },
      { id: "UTALC", name: "SR-210 Alta (road)", elevation_ft: 8537, lat: 40.5890, lon: -111.6452 },
      { id: "UTWLC", name: "White Pine (road)", elevation_ft: 7680, lat: 40.5760, lon: -111.6819 },
      { id: "ELBUT", name: "Elberts (road)", elevation_ft: 7600, lat: 40.5758, lon: -111.6877 },
      { id: "UTPLC", name: "Powerhouse (road)", elevation_ft: 6049, lat: 40.5710, lon: -111.7437 },
    ],
  },
  bcc: {
    name: "Big Cottonwood Canyon",
    stationFeed: "nws",
    stations: [
      { id: "BRW", name: "Brighton Great Western", elevation_ft: 10565, lat: 40.5923, lon: -111.5616 },
      { id: "BRC", name: "Brighton Crest", elevation_ft: 9577, lat: 40.5872, lon: -111.5773 },
      { id: "REY", name: "Reynolds Peak", elevation_ft: 9400, lat: 40.6621, lon: -111.6468 },
      { id: "MLDU1", name: "Mill-D North SNOTEL", elevation_ft: 8961, lat: 40.6588, lon: -111.6368 },
      { id: "BRIU1", name: "Brighton SNOTEL", elevation_ft: 8765, lat: 40.5994, lon: -111.5817 },
      { id: "UTBTN", name: "SR-190 Brighton (road)", elevation_ft: 8729, lat: 40.6040, lon: -111.5826 },
      { id: "PC056", name: "Brighton", elevation_ft: 8693, lat: 40.6107, lon: -111.5790 },
      { id: "SPC", name: "Spruces", elevation_ft: 7402, lat: 40.6410, lon: -111.6360 },
      { id: "UTCDF", name: "Cardiff (road)", elevation_ft: 7298, lat: 40.6503, lon: -111.6499 },
      { id: "UTSTR", name: "S-Turns (road)", elevation_ft: 6235, lat: 40.6334, lon: -111.7228 },
    ],
  },
};
// A spot picked on the Map: "?lat=40.5763&lon=-111.6383&ft=9662" opens the full forecast for it.
// It is a page like a resort's with one forecast point and no stations, measured snow or cams.
// `ft` is the ground's height there; if it is missing it is looked up when the page opens.
const POINT = (() => {
  const q = new URLSearchParams(location.search);
  const lat = parseFloat(q.get("lat")), lon = parseFloat(q.get("lon")), ft = parseFloat(q.get("ft"));
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, ft: Number.isFinite(ft) ? ft : null } : null;
})();
// A saved ski line's own page: a map spot's page for its main point, opened from the line's Details
// button as "?lat=…&lon=…&ft=…&line=<id>". It adds the line's name and avalanche forecast, shows
// the Snow Summary the way Ski Lines does (14 days back, temperatures and cloud, no rain) and runs
// the wind chart from 14 days back to the end of the forecast. Read straight from localStorage
// ("wasatch-ski-lines-v1", SKI_LINES_KEY below), since this runs before the rest of the file.
// An avalanche zone's page ("…&zone=<id>&zname=<name>", from a zone's marker in the Zone modes of the
// Ski Line Map) is the same page for the spot in the middle of the zone, as a line with `zone` set:
// its forecasts and the zone's avalanche forecast, without a line's notes, photos, links or tracks.
const LINE = POINT ? (() => {
  const q = new URLSearchParams(location.search), id = q.get("line"), zone = q.get("zone");
  if (zone) return { id: `zone-${zone}`, zone, name: q.get("zname") || "Avalanche zone", lat: POINT.lat, lon: POINT.lon, ft: POINT.ft };
  // (one of the person's own, or else a published one, from the copy kept of those: Published section)
  const pub = () => { try { const p = (JSON.parse(localStorage.getItem("wasatch-published-v1"))?.lines || []).find(l => l.id === id); return p ? { ...p, pub: true } : null; } catch { return null; } };
  try { return id ? (JSON.parse(localStorage.getItem("wasatch-ski-lines-v1")) || []).find(l => l.id === id) ?? pub() : null; } catch { return pub(); }
})() : null;
const AREA_KEY = POINT ? "point" : (() => {
  const asked = (new URLSearchParams(location.search).get("area") || "").toLowerCase();
  return asked in AREAS ? asked : "alta";
})();
const AREA = POINT
  ? { name: "Map point", snow: null, tempExtra: {}, ridgePoint: null, ridgeStations: [], stationFeed: null, stations: [] }
  : AREAS[AREA_KEY];

// The forecast point for a spot on the map, in the shape of an entry in locations.json
const pointLoc = (lat, lon, ft) => ({ id: "point", area: "Map point", name: "This spot", lat, lon,
  elevation_ft: Math.round(ft), timezone: "America/Denver", color: "#ffffff" });
// The ground's height at a spot in feet, from Open-Meteo's elevation data (about 90 m resolution)
async function pointElevationFt(lat, lon) {
  const j = await apiJson(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`);
  return j.elevation[0] * 3.28084;
}

// ---------- Downloads, kept for three minutes ----------
// Every weather download goes through apiJson(). The answer is kept in the browser (its Cache
// Storage, which survives closing the page) and reused for API_FRESH_MS, so reopening the page,
// reloading it or switching resort inside three minutes asks the weather services for nothing.
const API_FRESH_MS = 3 * 60 * 1000;
const API_STORE = "wasatch-downloads-v1";
const apiFetchedAt = new Map(); // address -> when its data was actually downloaded (ms)
const apiStore = (async () => {
  try {
    const store = await caches.open(API_STORE);
    // Clear out answers that are too old to be used again
    for (const req of await store.keys()) {
      const hit = await store.match(req);
      if (!hit || Date.now() - Number(hit.headers.get("x-fetched-at")) >= API_FRESH_MS) store.delete(req);
    }
    return store;
  } catch {
    return null; // no Cache Storage (an old browser, or a page opened straight from a file): always download
  }
})();
const apiPending = new Map(); // downloads under way, so two requests for one address share a download

// The JSON at `url`, from the saved copy when it is under three minutes old. Throws if the
// download fails. `options` are passed to fetch().
function apiJson(url, options) {
  const key = new URL(url, location.href).href;
  if (!apiPending.has(key)) {
    apiPending.set(key, (async () => {
      const store = await apiStore;
      if (store) {
        const hit = await store.match(key);
        const at = hit ? Number(hit.headers.get("x-fetched-at")) : 0;
        if (hit && Date.now() - at < API_FRESH_MS) {
          apiFetchedAt.set(key, at);
          return hit.json();
        }
      }
      const res = await fetch(key, options);
      if (!res.ok) throw new Error(`${new URL(key).hostname} returned ${res.status}`);
      const text = await res.text();
      const data = JSON.parse(text);
      const at = Date.now();
      apiFetchedAt.set(key, at);
      if (store) {
        store.put(key, new Response(text, { headers: { "content-type": "application/json", "x-fetched-at": String(at) } }))
          .catch(() => {}); // a full disk only costs the saving
      }
      return data;
    })().finally(() => apiPending.delete(key)));
  }
  return apiPending.get(key);
}

const charts = {};
let locations = [];   // this area's entries in locations.json; the first is the forecast point for the whole page
let locRows = [];     // processed GFS forecast for each location, in the same order
let allRows = [];     // processed GFS forecast for the first location, filled by main()
let currentObs = null; // current conditions from the same response
let modelData = null; // raw multi-model response per location, filled by loadModels()

// ---------- Entry point ----------
// main() is called at the very end of this file, once everything below is defined. (A map spot's
// page reaches pointParams() and the rest without waiting on any download, so starting here
// failed with "cannot access before initialization".)

async function main() {
  const status = document.getElementById("status");
  try {
    locations = POINT
      ? [pointLoc(POINT.lat, POINT.lon, POINT.ft ?? await pointElevationFt(POINT.lat, POINT.lon))]
      : (await fetch("locations.json").then(r => r.json())).filter(l => l.area === AREA.name);
    // The first location drives the whole page; the others only appear on the snowfall chart
    const loc = locations[0];
    showArea();
    if (LINE) setupLinePage();
    else setupSummaryCard();

    // Run the NWS request in parallel; it renders on its own and never blocks the page
    loadNws(loc);
    loadModels(locations); // same idea: the comparison charts fill in when the other models arrive
    loadStations().catch(err => console.warn("Weather stations unavailable", err)); // measured conditions
    loadHistory(loc).catch(err => console.warn("Snow history unavailable", err));    // past days on the snow summary
    loadMeasured().catch(err => console.warn("Measured snow unavailable", err));     // storm totals from the area's study plot

    await loadForecast();
    status.hidden = true;
  } catch (err) {
    console.error(err);
    status.textContent = "Couldn't load the forecast: " + err.message;
    status.classList.add("error");
  }
}

// The GFS + HRRR forecast for every forecast point, and everything on the Forecast tab drawn from it.
// Run by main() and again by the refresh button; a chosen time range is kept unless it was "16 days",
// which follows the new forecast's length.
async function loadForecast() {
  const all = await getForecast(locations);
  if (activeHours === allRows.length) activeHours = null;
  locRows = all.map(processForecast);
  applyModelAverages(); // does nothing yet if the other models have not arrived
  const data = all[0];
  const fc = locRows[0];
  allRows = fc;
  currentObs = data.current;
  renderNow(fc, data.current);
  renderSummary();
  renderWater();
  renderDailyForecast();
  renderCharts(fc.slice(0, activeHours ?? fc.length));
  // The Machine Learning tab corrects this forecast's models
  if (mlShowing()) drawMachineLearning();
  if (dsShowing()) showDownscale(); // the Beta Snow Summary converts snow water with this forecast's ratios
}

// The downloads behind each of a resort's tabs that have data, so the refresh button can tell
// whether the open tab has anything over three minutes old. Filled as the downloads are made.
const tabDownloads = { forecast: new Set(), models: new Set(), stations: new Set(), "machine-learning": new Set(), metrics: new Set() };
const track = (tabs, url) => { tabs.forEach(t => tabDownloads[t].add(new URL(url, location.href).href)); return url; };

// The resort's name and the menu of other resorts, and every piece of wording on the page that names the resort or
// one of its forecast points. In index.html, <span data-fill="main"> is filled with the text
// for "main" below, and an element with data-area="solitude" only shows on the Solitude page.
function showArea() {
  document.title = `${LINE ? LINE.name : AREA.name} · ThickTracks`;
  // A tab for every resort in AREAS beside the refresh button, the one being shown highlighted.
  // They scroll sideways when there is not room for them all.
  const nav = document.getElementById("loc-name");
  // A spot (a forecast point from the Ski Line Map, or a saved line) gets just one tab, in place of
  // the resorts': its position and height, linking back to the Ski Line Map
  nav.innerHTML = LINE
    ? `<a class="area-tab active" href="?#skimap" aria-current="page" title="Back to the Ski Line Map">${escHtml(LINE.name)} · ${locations[0].elevation_ft.toLocaleString()} ft</a>`
    : POINT
    ? `<a class="area-tab active" href="?#skimap" aria-current="page" title="Back to the Ski Line Map">📍 ` +
      `${POINT.lat.toFixed(4)}, ${POINT.lon.toFixed(4)} · ${locations[0].elevation_ft.toLocaleString()} ft</a>`
    : Object.entries(AREAS).map(([key, a]) =>
      `<a class="area-tab${key === AREA_KEY ? " active" : ""}" href="?area=${key}"${key === AREA_KEY ? ' aria-current="page"' : ""}>${a.name}</a>`).join("");
  document.getElementById("resort-forecasts").classList.toggle("active", !POINT && AREA_KEY === "alta"); // ticked on Alta's page only
  nav.querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  // The other resorts under "Alta Forecast" in the three-line menu, each opening on its Forecast
  // tab. The arrow beside "Alta Forecast" shows and hides them.
  const resortList = document.getElementById("resort-list");
  resortList.innerHTML = Object.entries(AREAS).filter(([key]) => key !== "alta").map(([key, a]) =>
    `<a class="tab${key === AREA_KEY ? " active" : ""}" href="?area=${key}">${a.name}</a>`).join("");
  const toggle = document.getElementById("resort-toggle");
  toggle.onclick = () => {
    resortList.hidden = !resortList.hidden;
    toggle.setAttribute("aria-expanded", !resortList.hidden);
  };
  // Switching resort keeps you on the tab you were looking at
  nav.onclick = e => {
    const a = e.target.closest("a");
    if (!a || a.getAttribute("href") === "?#map" || a.getAttribute("href") === "?#skimap") return; // a map spot's or line's own tab goes back to its map
    a.href = a.getAttribute("href").split("#")[0] + (["#favorites", "#storms", "#mountains", "#cameras", "#allstations", "#udot", "#map", "#skimap", "#skilines", "#mapguide"].includes(location.hash) ? "" : location.hash);
  };
  document.querySelector(".tabs[data-area-pages]").setAttribute("aria-label", `${AREA.name} pages`);

  const ft = l => `${l.elevation_ft.toLocaleString()} ft`;
  const list = items => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}` : items.join(""));
  const byHeight = [...locations].sort((a, b) => a.elevation_ft - b.elevation_ft);
  const main = locations[0];
  const extra = byHeight.filter(l => l.id in AREA.tempExtra); // the temperature chart's other points, lowest first
  const ridge = locations.find(l => l.id === AREA.ridgePoint) ?? byHeight[byHeight.length - 1];
  const swatch = l => `<i class="sw" style="background:${l.color}"></i>`;
  const fills = {
    area: AREA.name,
    main: main.name,
    mainFt: ft(main),
    low: extra[0]?.name ?? "",
    high: extra[extra.length - 1]?.name ?? "",
    ridge: ridge.name,
    points: byHeight.map(l => l.name).join(", "),
    pointsFt: list(byHeight.map(l => `${l.name} (${ft(l)})`)),
    pointSwatches: byHeight.map(swatch).join(""),
    tempPoints: list(byHeight.filter(l => l === main || l.id in AREA.tempExtra).map(l => l.name)),
    snowStation: AREA.snow?.name ?? "",
    stationNames: list(AREA.stations.map(s => s.name)),
  };
  document.querySelectorAll("[data-fill]").forEach(el => { el.innerHTML = fills[el.dataset.fill] ?? ""; });
  document.querySelectorAll("[data-area]").forEach(el => { el.hidden = el.dataset.area !== AREA_KEY; });

  // Key under the temperature chart: one line style per point, lowest first
  const line = l => (l === main ? 'stroke-width="3"' : `stroke-width="1.5" stroke-dasharray="${AREA.tempExtra[l.id].join(" ")}"`);
  document.getElementById("temp-key-points").outerHTML = byHeight.filter(l => l === main || l.id in AREA.tempExtra)
    .map(l => `<span><svg viewBox="0 0 34 10" aria-hidden="true"><line x1="0" y1="5" x2="34" y2="5" ${line(l)}/></svg>${l.name} (${ft(l)})</span>`).join("");
}

// Open-Meteo takes several points in one request as comma-separated lists
const pointParams = locs => ({
  latitude: locs.map(l => l.lat).join(","),
  longitude: locs.map(l => l.lon).join(","),
  elevation: locs.map(l => Math.round(l.elevation_ft * 0.3048)).join(","), // meters, for elevation downscaling
  timezone: locs[0].timezone,
});

// ---------- Data fetching (the only part that changes later) ----------
// Returns one forecast per location, in the same order
async function getForecast(locs, quiet = false) {
  const build = (hourly) => {
    const p = new URLSearchParams({
      ...pointParams(locs),
      hourly: hourly.join(","),
      current: CURRENT_VARS.join(","),
      models: "ncep_gfs_seamless",
      forecast_days: 16,
      temperature_unit: "fahrenheit",
      wind_speed_unit: "mph",
      precipitation_unit: "inch",
    });
    return "https://api.open-meteo.com/v1/forecast?" + p;
  };

  // A western spot's snow climate (coastal ratio cap) is settled before its snow is worked out
  await Promise.all(locs.map(l => knowSnowClimate(l.lat, l.lon)));
  let url = build(HOURLY_VARS), data;
  try {
    data = await apiJson(url, { cache: "no-store" });
  } catch (err) {
    console.warn("Full variable set rejected, retrying with minimal set", err);
    url = build(HOURLY_VARS_MIN);
    data = await apiJson(url, { cache: "no-store" });
  }
  if (!quiet) { noteDownload(url); track(["forecast"], url); } // only the page's own forecast sets the "Updated" time
  return [].concat(data); // a single location comes back as one object, several as a list
}
// Shows when the page's forecast (at `url`) was downloaded, which can be up to three minutes
// before the page opened
function noteDownload(url) {
  document.getElementById("updated").textContent =
    "Updated " + new Date(apiFetchedAt.get(new URL(url).href) ?? Date.now()).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
}

// Snowfall and cloud cover from every model in MODELS at every location, for the comparison charts
const modelsUrl = locs => "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
  ...pointParams(locs),
  hourly: "snowfall_water_equivalent,cloud_cover,precipitation_probability,temperature_2m,wind_speed_10m",
  models: MODELS.map(m => m.id).join(","),
  forecast_days: 16,
  precipitation_unit: "inch",
  temperature_unit: "fahrenheit",
  wind_speed_unit: "mph",
});
// ---------- Kept downloads (IndexedDB) ----------
// Downloads worth keeping between visits (older model runs, avalanche forecasts and zones) are kept
// in IndexedDB, which holds far more than localStorage. They used to sit in localStorage, where they
// could fill its ~5 MB and leave no room to save a ski line, so any left there are cleared out on load.
// Every call here is best-effort: if IndexedDB can't be used, nothing is kept and nothing breaks.
const CACHE_DB = "wasatch-cache", CACHE_STORE = "kv";
let cacheDbOpen = null;
function cacheDb() {
  cacheDbOpen ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(CACHE_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(CACHE_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { cacheDbOpen = null; reject(req.error); };
  });
  return cacheDbOpen;
}
async function cacheCall(mode, act) {
  try {
    const db = await cacheDb();
    return await new Promise((resolve, reject) => {
      const req = act(db.transaction(CACHE_STORE, mode).objectStore(CACHE_STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}
const cacheGet = key => cacheCall("readonly", s => s.get(key));
const cacheSet = (key, value) => cacheCall("readwrite", s => s.put(value, key));
const cacheDelete = key => cacheCall("readwrite", s => s.delete(key));
const cacheKeys = async () => (await cacheCall("readonly", s => s.getAllKeys())) || [];
// Downloads kept in localStorage by earlier versions of the page, cleared once
try {
  Object.keys(localStorage).filter(k => k.startsWith("wasatch-run-v1:") || k.startsWith("wasatch-avy-v1:")).forEach(k => localStorage.removeItem(k));
} catch { /* storage blocked */ }

// ---------- Recent runs blended ----------
// A model's new run can swing a forecast a long way from its last one, near and far out. To steady
// it, the GFS's and NBM's snow water at each hour is a weighted average of the latest run (50%), the
// whole run from 00 UTC yesterday (30%) and the one from 00 UTC the day before (20%), counting only
// the runs that reach that hour (older runs end sooner). Older runs come from Open-Meteo's Single
// Runs API and never change, so each is downloaded once per spot and kept in this browser
// (IndexedDB, see cacheGet) until it is too old to use. The models' average and every snow figure use the blend.
const LAG_MODELS = ["gfs_seamless", "ncep_nbm_conus"];
const LAG_WEIGHTS = [0.5, 0.3, 0.2]; // latest run, one day older, two days older
const RUN_STORE = "wasatch-run-v1:", RUN_KEEP_DAYS = 4;
const runsPending = new Map(); // downloads under way, so two asks for one run share a download
// The two older runs, as Open-Meteo names them ("2026-12-11T00:00", UTC)
function lagRuns() {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return [1, 2].map(n => new Date(today.getTime() - n * 86400000).toISOString().slice(0, 16));
}
// Drops kept runs that are too old to be used any more
async function pruneRuns() {
  const oldest = new Date(Date.now() - RUN_KEEP_DAYS * 86400000).toISOString().slice(0, 16);
  for (const k of await cacheKeys()) if (String(k).startsWith(RUN_STORE) && String(k).split("|")[1] < oldest) await cacheDelete(k);
}
pruneRuns();
// One older run's snow water at `loc` for `model`: { t: [local times], v: [inches] }, from the
// browser when it has it, otherwise downloaded once and kept
const olderRunKey = (loc, model, run) => `${RUN_STORE}${model}|${run}|${loc.lat.toFixed(3)},${loc.lon.toFixed(3)},${Math.round(loc.elevation_ft)}`;
async function olderRun(loc, model, run) {
  const key = olderRunKey(loc, model, run);
  const saved = await cacheGet(key);
  if (saved) return saved;
  if (!runsPending.has(key)) {
    runsPending.set(key, (async () => {
      const url = "https://single-runs-api.open-meteo.com/v1/forecast?" + new URLSearchParams({
        ...pointParams([loc]), hourly: "snowfall_water_equivalent", models: model, run, forecast_days: 16, precipitation_unit: "inch",
      });
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const h = (await res.json()).hourly;
      const kept = { t: h.time, v: h.snowfall_water_equivalent.map(x => (x == null ? null : Math.round(x * 1000) / 1000)) };
      await cacheSet(key, kept);
      return kept;
    })().finally(() => runsPending.delete(key)));
  }
  return runsPending.get(key);
}
// Adds the older runs to a model download (`data`, one entry per location in `locs`) as
// data[li].lagged = { model: [older run's Map(time -> inches), …] }. Only the first location is
// blended on a page with several, since its figures are the ones shown everywhere but the
// snowfall-by-model charts. A run that can't be had is left out of the blend.
async function addOlderRuns(data, locs) {
  if (!data?.[0] || !locs[0]) return data;
  const runs = lagRuns();
  const lagged = {};
  await Promise.all(LAG_MODELS.map(async m => {
    const got = await Promise.all(runs.map(run => olderRun(locs[0], m, run).catch(err => { console.warn(`Older ${m} run unavailable`, err); return null; })));
    lagged[m] = got.map(g => (g ? new Map(g.t.map((t, i) => [t, g.v[i]])) : null));
  }));
  data[0].lagged = lagged;
  return data;
}
// One hour's snow water from the latest run blended with the older runs (LAG_WEIGHTS), counting
// only the runs that reach it; none where the latest run doesn't reach it
function blendRuns(latest, older, time) {
  if (latest == null) return null;
  let sum = latest * LAG_WEIGHTS[0], weight = LAG_WEIGHTS[0];
  older.forEach((run, k) => {
    const v = run?.get(time);
    if (v != null) { sum += v * LAG_WEIGHTS[k + 1]; weight += LAG_WEIGHTS[k + 1]; }
  });
  return sum / weight;
}
const modelsWithRuns = (loc, d) => addOlderRuns([].concat(d), [loc]);

async function loadModels(locs) {
  try {
    // The Forecast tab's averages come from these as well as the Spaghettis tab's lines, with the
    // first location's GFS and NBM blended with their older runs
    modelData = await addOlderRuns([].concat(await apiJson(track(["forecast", "models"], modelsUrl(locs)), { cache: "no-store" })), locs);
    applyModelAverages();
    if (allRows.length) {
      renderNow(allRows, currentObs); // snow tiles switch to the model average
      renderSummary();
      renderWater();
      renderDailyForecast();
      renderCharts(allRows.slice(0, activeHours ?? allRows.length));
      if (mlShowing()) drawMachineLearning();
    }
  } catch (err) {
    console.warn("Model comparison unavailable, showing GFS only", err);
  }
}

// Temperature and wind speed on the Forecast tab are the average of the models, the same line
// as "Average of the models" on the Spaghettis tab. Each hour's `temp` and `wind` are
// replaced by that average once both the forecast and the other models have loaded; the GFS's
// own values are kept as `tempGfs` and `windGfs`. An hour that fewer than two models cover
// keeps the GFS value. Everything worked out from temperature inside processForecast (the
// snow-to-water ratio, rain or snow) has already been done with the GFS by then and is not
// touched, and gusts, direction and feels-like stay as the GFS gave them.
function applyModelAverages() {
  if (!modelData || !locRows.length) return;
  locRows.forEach((rows, li) => {
    if (!modelData[li]) return;
    const full = [...(rows.earlier || []), ...rows];
    full.forEach(r => { if (r.tempGfs === undefined) { r.tempGfs = r.temp; r.windGfs = r.wind; r.gustGfs = r.gust; } });
    const series = modelSeries(full, li);
    const temp = averageAcross(series, "temp"), wind = averageAcross(series, "wind");
    full.forEach((r, i) => {
      r.temp = temp[i] ?? r.tempGfs;
      r.wind = wind[i] ?? r.windGfs;
      // A gust is never less than the wind it is a gust of
      r.gust = r.gustGfs == null || r.wind == null ? r.gustGfs : Math.max(r.gustGfs, r.wind);
      r.averaged = temp[i] != null || wind[i] != null;
    });
  });
}

// ---------- Snow math ----------
const fToK = f => (f - 32) * 5 / 9 + 273.15;

// Kuchera snow-to-liquid ratio: based on the warmest temperature in the column. `cap` is the
// highest ratio allowed where the spot is (see snowRatioCap).
function kucheraSLR(tempsF, cap = SLR_MAX) {
  const valid = tempsF.filter(t => t != null && !Number.isNaN(t));
  if (!valid.length) return Math.min(10, cap);
  const tmaxK = fToK(Math.max(...valid));
  const slr = tmaxK > 271.16 ? 12 + 2 * (271.16 - tmaxK) : 12 + (271.16 - tmaxK);
  return Math.min(Math.max(slr, 3), cap); // keep within a realistic range
}

// ---------- Snow climate: a lower ratio cap for the coastal ranges ----------
// Pacific storms bring wet, heavy, rimed snow that stays dense even in cold air, so Kuchera's cold-air
// ratios (up to 30:1) overstate it badly. Spots in a maritime avalanche zone are held to 12:1, and
// the drier side of the coastal ranges to 15:1; everywhere else (Utah, Idaho, Wyoming, Colorado,
// Montana…) keeps the full Kuchera ratio. Which is which comes from the avalanche forecast zone
// the spot is in (the zones' outlines, from avalanche.org, see avyZoneAt); a spot outside every zone,
// or checked before the outlines have loaded, is placed by the Cascade and Sierra crests instead.
const SLR_MAX = 30, SLR_MARITIME = 12, SLR_COASTAL_DRY = 15;
const PACIFIC_LON = -116.5; // spots east of this are never coastal, and are never looked up
let avyZonesData = null;    // the zones' outlines once loaded, for looking spots up without waiting
function snowRatioCap(lat, lon) {
  if (lat == null || lon == null || lon > PACIFIC_LON) return SLR_MAX;
  const zone = avyZonesData && zoneAt(avyZonesData, lat, lon);
  if (zone) {
    const { center_id: c, name } = zone.properties;
    if (c === "NWAC") return /^East Slopes/.test(name) ? SLR_COASTAL_DRY : SLR_MARITIME;
    if (["SAC", "MSAC", "COAA"].includes(c)) return SLR_MARITIME; // Tahoe Sierra, Mt Shasta, Central Oregon
    if (["ESAC", "BAC"].includes(c)) return SLR_COASTAL_DRY;       // the Sierra's east side
    return SLR_MAX;
  }
  // Outside every zone: west of the Cascade crest in Washington and Oregon, or of the Sierra crest
  // (a straight line from Mt Shasta through Tahoe to Mt Whitney) in California, is maritime; the
  // half degree or so east of either crest is the drier side
  if (lat >= 42 && lat <= 49.5) return lon < -121.2 ? SLR_MARITIME : lon < -120.3 ? SLR_COASTAL_DRY : SLR_MAX;
  if (lat >= 35.5 && lat < 42) {
    const crest = -120.2 + (39 - lat) * 0.76;
    return lon < crest ? SLR_MARITIME : lon < crest + 0.6 ? SLR_COASTAL_DRY : SLR_MAX;
  }
  return SLR_MAX;
}
// Makes sure a western spot's avalanche zone is known before its snow is worked out (the zones'
// outlines are kept for a day, so this is usually instant). Never throws: the crest line stands in.
async function knowSnowClimate(lat, lon) {
  if (lat == null || lon == null || lon > PACIFIC_LON) return;
  try { await avyZoneAt(lat, lon); } catch { /* the crest line is used instead */ }
}
// An Open-Meteo answer's hourly rows, after its spot's snow climate is known
async function rowsOf(resp) {
  await knowSnowClimate(resp.latitude, resp.longitude);
  return hourRows(resp.hourly, resp);
}

function processForecast(data) {
  const h = data.hourly;
  // The forecast starts at the current hour
  const nowKey = (data.current?.time || h.time[0]).slice(0, 13);
  let start = h.time.findIndex(t => t.slice(0, 13) >= nowKey);
  if (start < 0) start = 0;
  const rows = hourRows(h, data);
  const forecast = rows.slice(start);
  // The response also covers today's hours before now. They ride along as `.earlier`: the
  // model's record of the day so far, which the daily forecast shows shaded.
  const today = h.time[start].slice(0, 10);
  forecast.earlier = rows.slice(0, start).filter(r => r.time.slice(0, 10) === today);
  return forecast;
}

// One row per hour of an Open-Meteo `hourly` block, with the snow calculation applied.
// Fields the block doesn't include come out as null. `at` is the whole answer, whose latitude and
// longitude set the snow ratio's cap (snowRatioCap); without it there is no coastal cap.
function hourRows(h, at = null) {
  const cap = snowRatioCap(at?.latitude, at?.longitude);
  const get = (k, i) => (h[k] ? h[k][i] : null);
  const rows = [];
  for (let i = 0; i < h.time.length; i++) {
    const precip = get("precipitation", i) ?? 0;
    const rainAll = (get("rain", i) ?? 0) + (get("showers", i) ?? 0);
    const swe = Math.max(0, precip - rainAll); // liquid water falling as snow

    const columnTemps = [
      get("temperature_2m", i),
      get("temperature_700hPa", i), get("temperature_650hPa", i),
      get("temperature_600hPa", i), get("temperature_550hPa", i), get("temperature_500hPa", i),
    ];
    const slr = kucheraSLR(columnTemps, cap);
    const snow = swe * slr;

    rows.push({
      time: h.time[i],
      temp: get("temperature_2m", i),
      feels: get("apparent_temperature", i),
      precip, rain: rainAll, swe, snow,
      kuchera: slr, // ratio for this hour whether or not it snows; used by the model comparison
      slr: swe > 0.001 ? slr : null, // snow-to-water ratio for the hours when it snows
      cloud: get("cloud_cover", i),
      cloudLow: get("cloud_cover_low", i),
      cloudMid: get("cloud_cover_mid", i),
      cloudHigh: get("cloud_cover_high", i),
      wind: get("wind_speed_10m", i),
      gust: get("wind_gusts_10m", i),
      dir: get("wind_direction_10m", i),
      isDay: get("is_day", i),
      // Already in feet above sea level: asking Open-Meteo for inches switches its heights to feet too
      freezeFt: get("freezing_level_height", i),
    });
  }
  return rows;
}

// ---------- Formatting helpers ----------
const DIRS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const compass = d => (d == null ? "–" : DIRS[Math.round(d / 22.5) % 16]);
const r1 = v => (v == null ? "–" : (Math.round(v * 10) / 10).toFixed(1));
const r2 = v => (v == null ? "–" : v.toFixed(2));
const r0 = v => (v == null ? "–" : Math.round(v));

// Axis label for one time: the day at midnight, the hour otherwise. The day goes on its own
// line above the date, spelled out ("Wednesday") when `fullDay` is true and short ("Wed") when
// there is less room.
function hourLabel(t, fullDay = true) {
  const d = new Date(t);
  if (d.getHours() !== 0) return d.toLocaleTimeString([], { hour: "numeric" });
  return [d.toLocaleDateString([], { weekday: fullDay ? "long" : "short" }), `${d.getMonth() + 1}/${d.getDate()}`];
}

// Pixels a time-axis label needs: a full day name, and the least any label can get by on
const FULL_DAY_PX = 57, MIN_LABEL_PX = 36;

// Decides the label for one point on a time axis so that labels never overlap, however narrow
// the chart. `baseStep` is the wanted gap between labels in hours and `pxPerHour` the room there
// is. On a narrow chart (a phone) the gap widens: 3 h → 6 → 12 → daily → every 2nd day and so on.
function axisLabel(t, baseStep, pxPerHour) {
  let step = baseStep;
  while (step * pxPerHour < MIN_LABEL_PX && step < 24 * 16) step = step < 24 ? step * 2 : step + 24;
  const hour = Number(t.slice(11, 13));
  if (step <= 24) {
    if (hour % step !== 0) return null;
  } else {
    // Whole days apart: count days from a fixed date so the same days are picked on every chart
    const dayNumber = Math.floor(Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10)) / 86400000);
    if (hour !== 0 || dayNumber % (step / 24) !== 0) return null;
  }
  return hourLabel(t, step * pxPerHour >= FULL_DAY_PX);
}

// The weather type for one hour, worked out from the page's own numbers the same way as the
// daily forecast's symbols: `snow` and `rain` in inches for the hour, `cloud` in %, and `isDay`
// 0 at night. A single model's "weather code" is not used, because one model can show a
// one-hour gap in a storm that the average of the models smooths over.
// Returns [symbol, words]. A symbol with a sun or moon in it is only used at 50% cloud or less.
function hourWeather({ snow, rain, cloud, isDay }) {
  const night = isDay === 0;
  if (snow >= 0.5) return ["❄️", "Heavy snow"];
  if (snow >= 0.15) return ["🌨️", "Snow"];
  if (snow >= 0.03) return ["🌨️", "Light snow"];
  if (rain >= 0.1) return ["🌧️", "Heavy rain"];
  if (rain >= 0.01) return ["🌧️", "Rain"];
  if (cloud == null) return ["", ""];
  if (cloud < 25) return night ? ["🌙", "Clear"] : ["☀️", "Sunny"];
  if (cloud <= 50) return night ? ["☁️", "Partly cloudy"] : ["⛅", "Partly cloudy"];
  return ["☁️", cloud < 90 ? "Mostly cloudy" : "Overcast"];
}

// ---------- Current conditions ----------
let activeHours = null; // how many hours the charts show; set by clicking a snow tile

function renderNow(rows, current) {
  activeHours ??= rows.length;
  // Snow tiles show the model average once the other models have loaded (the GFS alone until then)
  const avg = averageSnow(rows);
  const sum = (n, key) => avg[key].slice(0, n).reduce((a, v) => a + (v || 0), 0);
  const water = n => `${r2(sum(n, "swe"))}" water`;
  const cur = current || {};
  // The weather type and cloud cover for the current hour come from the average of the models,
  // like the daily forecast (rows[0] is the current hour). Before the other models load, and if
  // they never do, the averages are just the GFS.
  const series = modelSeries(rows);
  const cloudNow = (series.length > 1 ? averageAcross(series, "cloud")[0] : null) ?? rows[0].cloud;
  const [symbol, words] = hourWeather({ snow: avg.snow[0] ?? 0, rain: rows[0].rain ?? 0, cloud: cloudNow, isDay: rows[0].isDay });
  const tiles = [
    // Once the models have loaded, the temperature and wind are their average for the current hour
    { label: "Now", value: `${r0(rows[0].averaged ? rows[0].temp : cur.temperature_2m ?? rows[0].temp)}°F`, sub: words,
      icon: symbol ? `<span class="wx-icon" aria-hidden="true">${symbol}</span>` : "", cls: "now" },
    // The direction the wind comes from sits beside the speed; gusts go underneath
    { label: "Wind", value: `${r0(rows[0].averaged ? rows[0].wind : cur.wind_speed_10m ?? rows[0].wind)} mph <span class="wind-dir">${compass(cur.wind_direction_10m ?? rows[0].dir)}</span>`,
      sub: `Gusts ${r0(cur.wind_gusts_10m ?? rows[0].gust)} mph`, cls: "wind" },
    { label: "Clouds", value: `${r0(cloudNow)}%`,
      sub: cloudNow == null ? "" : cloudNow < 25 ? "Clear" : cloudNow <= 50 ? "Partly cloudy" : cloudNow < 90 ? "Mostly cloudy" : "Overcast" },
    { label: "Next 24 h snow", value: `${r1(sum(24, "snow"))}"`, sub: water(24), cls: "snow", hours: 24 },
    { label: "Next 72 h snow", value: `${r1(sum(72, "snow"))}"`, sub: water(72), cls: "snow", hours: 72 },
    { label: "7-day snow", value: `${r1(sum(168, "snow"))}"`, sub: water(168), cls: "snow", hours: 168 },
    { label: "16-day snow", value: `${r1(sum(rows.length, "snow"))}"`, sub: water(rows.length), cls: "snow", hours: rows.length },
  ];
  // Tiles with an `hours` value are buttons that set the time range of the charts
  const tileHtml = t => {
    const tag = t.hours ? "button" : "div";
    const pick = t.hours ? ` pick${t.hours === activeHours ? " active" : ""}` : "";
    const attrs = t.hours ? ` type="button" data-hours="${t.hours}" aria-pressed="${t.hours === activeHours}"` : "";
    return `
    <${tag} class="tile ${t.cls || ""}${pick}"${attrs}>
      <div class="label">${t.label}</div>
      <div class="value">${t.value}</div>
      <div class="sub">${t.sub}</div>
      ${t.icon || ""}
    </${tag}>`;
  };
  // Current conditions go in the strip above the Snow Summary, the snow totals in the one below it
  const conditions = document.getElementById("conditions");
  // The measured-snow box goes in after these three; `contents` lets it sit in the same row
  conditions.innerHTML = tiles.filter(t => !t.hours).map(tileHtml).join("") +
    '<div id="measured-tiles" style="display: contents"></div>';
  conditions.hidden = false;
  refreshMeasuredTiles();
  const el = document.getElementById("now");
  el.innerHTML = tiles.filter(t => t.hours).map(tileHtml).join("");
  el.onclick = e => {
    const tile = e.target.closest("[data-hours]");
    if (tile) setRange(Number(tile.dataset.hours));
  };
  el.hidden = false;

  // The other tabs have no tiles, so each gets the same choice as a row of buttons
  const buttons = '<span class="muted small">Show the next</span>' + [
    { label: "24 hours", hours: 24 }, { label: "72 hours", hours: 72 },
    { label: "7 days", hours: 168 }, { label: "16 days", hours: rows.length },
  ].map(b => `<button type="button" class="range-btn${b.hours === activeHours ? " active" : ""}" data-hours="${b.hours}"
      aria-pressed="${b.hours === activeHours}">${b.label}</button>`).join("");
  document.querySelectorAll(".js-range-bar").forEach(bar => {
    bar.innerHTML = buttons;
    bar.onclick = e => {
      const btn = e.target.closest("[data-hours]");
      if (btn) setRange(Number(btn.dataset.hours));
    };
  });
}

// Sets how many hours the time-range charts show, from a snow tile or a range button, and
// keeps both sets of controls in step
function setRange(hours) {
  activeHours = hours;
  document.querySelectorAll("[data-hours]").forEach(el => {
    const on = Number(el.dataset.hours) === hours;
    el.classList.toggle("active", on);
    el.setAttribute("aria-pressed", on);
  });
  renderCharts(allRows.slice(0, hours));
}

// ---------- Measured snow (the area's snow study plot) ----------
// The file named in AREA.snow is written by scripts/fetch_stations.py, which a scheduled GitHub
// workflow runs every hour. The page only reads the file; the Synoptic token never comes here.
let measured = null;  // { name, elevation_ft, newSnow: [{ t, inches }], latest } once loaded
let snowStorms = [];  // the Snow Summary's storms as { from, to } day keys, set when it is drawn

async function loadMeasured() {
  if (!AREA.snow) return; // a map point has no study plot
  measured = parseMeasured(await apiJson(track(["forecast"], AREA.snow.file), { cache: "no-store" }), AREA.snow);
  refreshMeasuredTiles();
}

// A study plot's data file turned into its measured new snow (and snow water, where the station
// has a gauge that can be trusted). `snow` is the area's AREAS[...].snow settings.
function parseMeasured(file, snow) {
  const col = name => file.columns.indexOf(name);
  const all = file.rows.map(r => ({ t: Date.parse(r[col("time")]), board: r[col("snow_interval")], temp: r[col("air_temp")],
    precip: col("precip_1h") < 0 ? null : r[col("precip_1h")] })).filter(r => !Number.isNaN(r.t));
  const readings = all.filter(r => r.board != null);

  // Snow water (SWE) from the station's precipitation gauge, where it has one: the water that
  // fell in each hour, counted only while it was SNOW_MAX_F or colder at the station, since the
  // gauge cannot tell snow from rain. Null for a station with no gauge.
  const SNOW_MAX_F = 35;
  const gauge = all.filter(r => r.precip != null);
  const water = gauge.length && snow.swe !== false
    ? gauge.filter(r => r.precip > 0 && (r.temp == null || r.temp <= SNOW_MAX_F)).map(r => ({ t: r.t, inches: r.precip }))
    : null;

  // New snow from the "snow interval" board, which staff clear from time to time. Snow is counted
  // whenever the board rises above its highest reading since it was last cleared. A drop of more
  // than 2" to 1" or less means it was cleared; a drop that leaves more is settling, and smaller
  // dips are settling or sensor noise and are ignored.
  // Readings taken above TOO_WARM_F are skipped altogether: the board cannot be gaining snow then,
  // so a jump is a sensor glitch (one read 9" for a single hour at 55°F).
  const TOO_WARM_F = 40;
  // A one-reading spike is a sensor glitch too: a reading more than 3" above the readings on
  // both sides of it, when those two agree to within 1". (A board cleared straight after a big
  // hour drops far below the reading before, so real snow is not thrown away.)
  const steady = readings.filter((r, i) => {
    const a = readings[i - 1], b = readings[i + 1];
    return !(a && b && r.board - a.board > 3 && r.board - b.board > 3 && Math.abs(b.board - a.board) <= 1);
  });
  const newSnow = [];
  let peak = null;
  for (const r of steady) {
    if (r.temp != null && r.temp > TOO_WARM_F) continue;
    if (peak == null || r.board < peak - 2) {
      // A drop of more than 2" is a clearing only if the board is left near empty (1" or less);
      // otherwise the snow has settled, and counting carries on from the lower level. (Counting a
      // settled board as cleared added up to 75" a season too much against Alta's own totals.)
      if (peak != null && r.board > 1) { peak = r.board; continue; }
      if (peak != null && r.board > 0) newSnow.push({ t: r.t, inches: r.board }); // already some on the cleared board
      peak = r.board;
    } else if (r.board > peak) {
      newSnow.push({ t: r.t, inches: r.board - peak });
      peak = r.board;
    }
  }
  return {
    name: snow.name,
    tenths: snow.tenths,
    elevation_ft: file.station.elevation_ft,
    newSnow,
    water,
    first: readings.length ? readings[0].t : null,
    latest: readings.length ? readings[readings.length - 1].t : null,
  };
}

// The snow box beside Now, Wind and Clouds, as wide as those three together. Four periods side
// by side: the most recent storm (the same storm days as the Snow Summary) and the last 12
// hours, 24 hours and 7 days. Each shows the snow measured at the area's study plot and, smaller
// underneath, the model's estimate of what fell at the forecast point over the same period.
function refreshMeasuredTiles() {
  const box = document.getElementById("measured-tiles");
  const note = document.getElementById("measured-note");
  if (!box || !note) return;
  if (!measured || measured.latest == null) { box.innerHTML = ""; note.textContent = ""; return; }

  // The newest storm on the Snow Summary that has started: one under way, or else the last one
  const today = hourKeyIn(locations[0].timezone)(Date.now()).slice(0, 10);
  const storm = [...snowStorms].reverse().find(s => s.from <= today);
  // The model's record of snow already fallen: every hour before the one under way
  const past = allRows.length ? snowHistory.filter(r => r.time < allRows[0].time) : [];
  const { cols, partial } = snowBoxCols(measured, storm, past, locations[0].timezone);
  box.innerHTML = snowBoxHtml(cols, measured, locations[0].name);
  note.textContent = measuredNote(measured, partial);
}

// The four columns of a snow box: { label, measured, swe, model } for the storm (`storm` is
// { from, to } day keys, or null) and the last 12 hours, 24 hours and 7 days. `past` is the
// model's hourly record before the hour under way; `tz` the forecast point's timezone.
function snowBoxCols(m, storm, past, tz) {
  const now = Date.now();
  const dayOf = hourKeyIn(tz); // "YYYY-MM-DDTHH:00" for a moment in time
  const add = (list, keep) => list.reduce((a, s) => a + (keep(s.t) ? s.inches : 0), 0);
  const total = keep => add(m.newSnow, keep);
  const swe = keep => (m.water ? add(m.water, keep) : null); // null: the station has no usable gauge
  const model = keep => (past.length ? past.reduce((a, r) => a + (keep(r.time) ? r.snow || 0 : 0), 0) : null);
  const lastHours = (label, h) => {
    const since = dayOf(now - h * 3600000);
    const recent = t => t > now - h * 3600000;
    return { label, measured: total(recent), swe: swe(recent), model: model(time => time >= since) };
  };
  const cols = [];
  let partial = false;
  if (storm) {
    const md = k => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`;
    const dates = storm.from === storm.to ? md(storm.from) : `${md(storm.from)}–${md(storm.to)}`;
    const inDays = day => day >= storm.from && day <= storm.to;
    partial = m.first != null && dayOf(m.first).slice(0, 10) > storm.from; // the measured record starts after the storm did
    const inStorm = t => inDays(dayOf(t).slice(0, 10));
    cols.push({ label: `Storm ${dates}`, isStorm: true, measured: total(inStorm), swe: swe(inStorm),
      model: model(time => inDays(time.slice(0, 10))) });
  }
  cols.push(lastHours("Last 12 h", 12), lastHours("Last 24 h", 24), lastHours("Last 7 days", 168));
  return { cols, partial };
}

// The snow box itself, measured snow large with SWE beside it and the model's estimate below.
// `head` is optional HTML for a line across the top of the box (Storm Results uses it).
function snowBoxHtml(cols, m, pointName, head = "") {
  const inches = v => `${m.tenths ? r1(v) : r0(v)}"`;
  return `
    <div class="tile snow-box" style="--cols: ${cols.length}"
         title="Top: snow${m.water ? " and snow water (SWE)" : ""} measured at the ${m.name}, ${m.elevation_ft.toLocaleString()} ft. Below: the model's snow estimate for ${pointName}.">
      ${head ? `<div class="snow-head">${head}</div>` : ""}
      ${cols.map(c => `<div class="snow-col">
        <div class="label">${c.label}</div>
        <div class="snow-line">
          <span class="value">${inches(c.measured)}</span>
          ${c.swe == null ? "" : `<span class="swe">${r2(c.swe)}" SWE</span>`}
        </div>
        <div class="model"><span class="model-word">model</span> ${c.model == null ? "–" : `${r1(c.model)}"`}</div>
      </div>`).join("")}
    </div>`;
}

// The line under a snow box: where the snow was measured and how fresh the reading is
function measuredNote(m, partial) {
  const when = new Date(m.latest).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
  const hoursOld = (Date.now() - m.latest) / 3600000;
  return `Measured at the ${m.name}, latest ${when}` +
    (hoursOld > 3 ? ` (${r0(hoursOld)} hours old)` : "") +
    (partial ? "; its record starts partway through the storm" : "") +
    `. Small numbers: model estimate.`;
}

// ---------- Storm Results (in the Locations menu) ----------
// Every resort's snow box on one page, the resort with the most measured storm snow first.
// Each resort needs only its study plot's file and one download of the GFS model's record and
// forecast for its main forecast point, which also picks out the storm: the run of days with at
// least 0.05" of model snow that is under way, or else the last one (the Snow Summary's rule,
// but from the GFS alone rather than the model average, so a storm's last day can differ by one).
let stormResultsShown = false;
let stormUrls = []; // the downloads behind Storm Results, for its refresh button
async function renderStormResults() {
  const holder = document.getElementById("storm-results");
  if (!holder || stormResultsShown) return;
  stormResultsShown = true;
  holder.innerHTML = '<p class="muted">Loading every resort…</p>';
  const when = ms => new Date(ms).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
  const allLocs = await fetch("locations.json").then(r => r.json());
  stormUrls = [];
  const day = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const results = await Promise.all(Object.entries(AREAS).map(async ([key, area]) => {
    const loc = allLocs.find(l => l.area === area.name);
    try {
      const p = new URLSearchParams({
        ...pointParams([loc]), hourly: HISTORY_VARS.join(","), models: "ncep_gfs_seamless",
        start_date: day(-14), end_date: day(15),
        temperature_unit: "fahrenheit", wind_speed_unit: "mph", precipitation_unit: "inch",
      });
      const histUrl = "https://historical-forecast-api.open-meteo.com/v1/forecast?" + p;
      stormUrls.push(new URL(area.snow.file, location.href).href, new URL(histUrl).href);
      const [file, hist] = await Promise.all([apiJson(area.snow.file, { cache: "no-store" }),
        apiJson(histUrl, { cache: "no-store" })]);
      const m = parseMeasured(file, area.snow);
      const rows = await rowsOf(hist);
      const nowKey = hourKeyIn(loc.timezone)(Date.now());
      const daily = new Map();
      rows.forEach(r => daily.set(r.time.slice(0, 10), (daily.get(r.time.slice(0, 10)) || 0) + (r.snow || 0)));
      const storm = latestStorm(daily, nowKey.slice(0, 10));
      const { cols, partial } = snowBoxCols(m, storm, rows.filter(r => r.time < nowKey), loc.timezone);
      return { key, area, loc, m, cols, partial, stormSnow: cols.find(c => c.isStorm)?.measured ?? 0 };
    } catch (err) {
      console.warn(`Storm results unavailable for ${area.name}`, err);
      return { key, area, failed: true, stormSnow: -1 };
    }
  }));
  results.sort((a, b) => b.stormSnow - a.stormSnow);
  // Each resort is its own card and the whole card links to that resort's forecast. The station
  // and the time of its latest reading sit at the right of the resort's name.
  holder.innerHTML = results.map(r => {
    const ok = !r.failed && r.m.latest != null;
    const hoursOld = ok ? (Date.now() - r.m.latest) / 3600000 : 0;
    const source = ok ? `${r.m.name.replace(/ station$/, "")} · updated ${when(r.m.latest)}` +
      (hoursOld > 3 ? ` (${r0(hoursOld)} h old)` : "") + (r.partial ? " · partial storm record" : "") : "";
    // The resort's name and the station sit inside the snow box, along its top
    const head = `<h3>${r.area.name}</h3><span class="muted small">${source}</span>`;
    return `<a class="storm-card" href="?area=${r.key}" aria-label="${r.area.name} forecast">
      ${ok ? snowBoxHtml(r.cols, r.m, r.loc.name, head)
        : `<div class="tile snow-box"><div class="snow-head">${head}</div><p class="muted small">No data right now.</p></div>`}
    </a>`;
  }).join("");
}

// ---------- Weather Cameras (in the Locations menu) ----------
// First Alta's own mountain cams (the same list as Alta's Cams tab, highest first), then UDOT's
// road cameras in and below the Cottonwood canyons, from its Cottonwood Canyons page. A UDOT cam's
// `view` is a camera view number: the picture is at udottraffic.utah.gov/map/Cctv/<view>, a plain
// image UDOT updates about once a minute, with no key needed. Listed from the top of each canyon
// down. If UDOT replaces a camera its picture stops loading and its number needs updating here.
// A group without `source` is UDOT's; `source` can be one { name, url } or a list of them, and
// `about` is added to the credit line under the pictures.
const UDOT_SOURCE = { name: "UDOT Cottonwood Canyons", url: "https://cottonwoodcanyons.udot.utah.gov/road-information/" };
const SNOWBIRD_SOURCE = { name: "Snowbird", url: "https://www.snowbird.com/the-mountain/webcams/snowstake-webcam/" };
const SOLITUDE_SOURCE = { name: "Solitude Mountain Resort", url: "https://www.solitudemountain.com/mountain-and-village/webcams" };
const SNOWBASIN_SOURCE = { name: "Snowbasin Resort", url: "https://www.snowbasin.com/the-mountain/web-cams/" };
// The line under a resort cam's picture naming the resort it comes from (`s` is { name, url })
const camCredit = s => (s ? `<span class="cam-credit">Courtesy of <a href="${s.url}" target="_blank" rel="noopener">${s.name}</a></span>` : "");
const CAMERA_GROUPS = [
  { key: "alta", name: "Alta", cams: AREAS.alta.cams, source: AREAS.alta.camSource,
    about: "used with permission, highest on the mountain first" },
  // Each resort's snow stake cam, from the address its own website uses. Solitude's is a YouTube
  // live stream, so its picture is the stream's current frame; if Solitude restarts the stream
  // under a new video id, the id here needs updating.
  // Each cam's `credit` is the resort named under its picture.
  { key: "stakes", name: "Snowstakes", source: [AREAS.alta.camSource, SNOWBIRD_SOURCE, SOLITUDE_SOURCE, SNOWBASIN_SOURCE], cams: [
    { name: "Alta", note: "Collins study plot · board cleared daily at 4am and 4pm, conditions permitting",
      src: "https://alta-webcams.sfo3.cdn.digitaloceanspaces.com/Collins_Snow_Stake.jpg", credit: AREAS.alta.camSource },
    { name: "Snowbird", src: "https://img.hdrelay.com/frames/8611e276-7ee5-42c0-b8cd-d9e1890e1cd4/default/last.jpg",
      credit: SNOWBIRD_SOURCE },
    { name: "Solitude", note: "Top of the mountain · unofficial snowfall",
      src: "https://i.ytimg.com/vi/lkEM6EC8NVA/maxresdefault_live.jpg", credit: SOLITUDE_SOURCE },
    // HDRelay camera id from Snowbasin's player settings (manage.hdrelay.com/player/f9e1b19a-...)
    { name: "Snowbasin", note: "8,000 ft · 24-hour board, cleared about 4pm daily",
      src: "https://img.hdrelay.com/frames/09f922af-169d-4949-9bb7-295c6a859daa/default/last.jpg", credit: SNOWBASIN_SOURCE },
  ] },
  { key: "lcc", name: "Little Cottonwood", cams: [
    { view: 165271, name: "Alta", where: "SR-210 · mile 12.16" },
    { view: 165175, name: "Alta Bypass", where: "SR-210 · mile 10.95" },
    { view: 165174, name: "Upper White Pine", where: "SR-210 · mile 9.7" },
    { view: 165998, name: "White Pine parking", where: "SR-210 · mile 9.2" },
    { view: 166033, name: "Seven Turns", where: "SR-210 · mile 7.4" },
    { view: 164767, name: "Upper Vault", where: "SR-210 · mile 5.96" },
    { view: 164559, name: "Canyon mouth", where: "SR-210 at SR-209" },
  ] },
  { key: "bcc", name: "Big Cottonwood", cams: [
    { view: 165825, name: "Brighton", where: "SR-190 · mile 16.07" },
    { view: 165123, name: "Solitude", where: "SR-190 · mile 14.53" },
    { view: 164818, name: "Silver Fork", where: "SR-190 · mile 12.54" },
    { view: 165945, name: "Cardiff Fork", where: "SR-190 · mile 10.74" },
    { view: 164788, name: "S-Curves", where: "SR-190 · mile 6.38" },
    { view: 164416, name: "Dogwood", where: "SR-190 · mile 4.1" },
    { view: 164333, name: "Canyon mouth", where: "Wasatch Blvd at Fort Union Blvd" },
  ] },
  { key: "below", name: "Below the Canyons", cams: [
    { view: 165939, name: "9800 S at Wasatch Blvd", where: "SR-209 · 3400 E" },
    { view: 164567, name: "Old Wasatch Blvd", where: "SR-209 at 9710 S" },
    { view: 164812, name: "9400 S at 2300 E", where: "SR-209 · Quail Hollow Dr" },
  ] },
];
// The canyon tab that opens first: the one the resort being viewed is up
let cameraGroup = AREA_KEY === "solitude" ? "bcc" : "lcc";
let cameraTimer = null;

// Shows or hides the cameras. While shown, the pictures reload every minute.
function showCameras(on) {
  clearInterval(cameraTimer);
  cameraTimer = null;
  if (!on) return;
  drawCameras();
  cameraTimer = setInterval(() => {
    if (document.hidden) return; // nothing to refresh while the page is out of sight
    const stamp = Date.now();
    document.querySelectorAll("#camera-grid img").forEach(img => { img.src = camUrl(img.dataset.src, stamp); });
  }, 60000);
}

function drawCameras() {
  const tabs = document.getElementById("camera-tabs");
  tabs.innerHTML = CAMERA_GROUPS.map(g => `<button type="button" class="tab${g.key === cameraGroup ? " active" : ""}"
    data-group="${g.key}" aria-pressed="${g.key === cameraGroup}">${g.name}</button>`).join("");
  tabs.onclick = e => {
    const btn = e.target.closest("[data-group]");
    if (!btn) return;
    cameraGroup = btn.dataset.group;
    drawCameras();
  };
  const group = CAMERA_GROUPS.find(g => g.key === cameraGroup);
  const stamp = Date.now();
  const sources = [].concat(group.source ?? UDOT_SOURCE);
  document.getElementById("camera-grid").innerHTML = group.cams.map(c => {
    const src = c.src ?? `https://www.udottraffic.utah.gov/map/Cctv/${c.view}`;
    const where = c.where ?? c.note;
    // A resort cam names its resort under the picture; a group with one source credits it for every cam
    const credit = c.credit ?? (group.source && !Array.isArray(group.source) ? group.source : null);
    return `<figure class="camera">
      <a href="${src}" target="_blank" rel="noopener"><img src="${camUrl(src, stamp)}" data-src="${src}" alt="${credit ? credit.name : "UDOT"} camera: ${c.name}" loading="lazy"></a>
      <figcaption>${c.name}${where ? `<span class="muted">${where}</span>` : ""}${camCredit(credit)}</figcaption>
    </figure>`;
  }).join("");
  document.getElementById("camera-source").innerHTML = "Images: " +
    sources.map(s => `<a href="${s.url}">${s.name}</a>`).join(", ") +
    (group.about ? `, ${group.about}` : "") + "; refreshed every minute while this page is open";
}

// ---------- UDOT (in the Locations menu) ----------
// What UDOT reports for the Cottonwoods. Its API needs a key and does not answer web pages, so
// scripts/fetch_udot.py saves everything to one file on the udot-data branch every five minutes or
// so. While this page is open the file is read again every minute, and the signs rotate through
// their messages. GitHub can serve the file a few minutes late.
const UDOT_DATA_URL = "https://raw.githubusercontent.com/jjpp97/Wasatch-Weather-Project/udot-data/udot.json";
const UDOT_OLD_S = 24 * 3600;      // a report older than this is marked as old
const UDOT_LATE_S = 30 * 60;       // the file itself is called late past this
const UDOT_PLOW_OLD_S = 15 * 60;   // a plow not heard from for this long is drawn faded
const SIGN_MESSAGE_MS = 3500;
const CANYON_NAMES = { lcc: "Little Cottonwood", bcc: "Big Cottonwood" };
let udotTimer = null, udotSignTimer = null, udotMap = null, udotRoadLayer = null, udotPlowLayer = null;
let udotCamsDrawn = false;

const udotEsc = text => String(text ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const udotWhen = unix => new Date(unix * 1000).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const udotAgo = unix => {
  const mins = Math.max(0, Math.round(Date.now() / 60000 - unix / 60));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours} hr ago` : `${Math.round(hours / 24)} days ago`;
};
const udotOld = (unix, limit = UDOT_OLD_S) => !unix || Date.now() / 1000 - unix > limit;

// The coordinates in one of UDOT's lines (Google's encoded polyline format)
function udotDecodeLine(text) {
  const points = [];
  let i = 0, lat = 0, lon = 0;
  const next = () => {
    let shift = 0, value = 0, byte;
    do {
      byte = text.charCodeAt(i++) - 63;
      value |= (byte & 31) << shift;
      shift += 5;
    } while (byte >= 32 && i < text.length);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (i < (text ?? "").length) {
    lat += next();
    lon += next();
    points.push([lat / 1e5, lon / 1e5]);
  }
  return points;
}

// Shows or hides the page. While shown, the file is read every minute.
function showUdot(on) {
  clearInterval(udotTimer);
  clearInterval(udotSignTimer);
  udotTimer = udotSignTimer = null;
  if (!on) return;
  drawUdotMap();
  loadUdot().catch(err => console.warn("UDOT data unavailable", err));
  udotTimer = setInterval(() => {
    if (document.hidden) return;
    loadUdot().catch(err => console.warn("UDOT data unavailable", err));
    document.querySelectorAll("#udot-cameras img").forEach(img => { img.src = camUrl(img.dataset.src, Date.now()); });
  }, 60000);
  udotSignTimer = setInterval(rotateUdotSigns, SIGN_MESSAGE_MS);
  drawUdotCameras();
}

async function loadUdot() {
  let data;
  try {
    const res = await fetch(`${UDOT_DATA_URL}?t=${Math.floor(Date.now() / 60000)}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    document.getElementById("udot-status").textContent = "UDOT's data couldn't be loaded right now.";
    throw err;
  }
  const late = udotOld(data.updated, UDOT_LATE_S);
  const missed = data.failed?.length ? ` UDOT didn't send some of this last time, so its last copy is shown: ${data.failed.join(", ")}.` : "";
  const status = document.getElementById("udot-status");
  status.textContent = `Collected from UDOT ${udotAgo(data.updated)}${late ? ", which is later than usual, so this may be out of date" : ""}.${missed}`;
  drawUdotSigns(data.signs);
  drawUdotClosures(data);
  drawUdotConditions(data);
  drawUdotForecast(data.forecasts);
  drawUdotTravel(data.signs);
  drawUdotAlerts(data);
  drawUdotPlows(data);
}

// A sign's lines, in a panel made to look like the amber LED signs over the road
const signFace = message => (message ?? "").split("\n").map(line => `<span>${udotEsc(line.trim()) || "&nbsp;"}</span>`).join("");

function drawUdotSigns(signs) {
  // The ones showing something first
  const sorted = [...signs].sort((a, b) => (b.messages.length > 0) - (a.messages.length > 0));
  const holder = document.getElementById("udot-signs");
  holder.innerHTML = sorted.map(s => `<figure class="vms">
      <div class="vms-board">
        <div class="vms-face${s.messages.length ? "" : " blank"}" data-messages="${udotEsc(JSON.stringify(s.messages))}" data-at="0">${signFace(s.messages[0])}</div>
      </div>
      <div class="vms-posts" aria-hidden="true"></div>
      <figcaption>${udotEsc(s.name)}${s.messages.length ? "" : '<span class="muted">No message showing</span>'}</figcaption>
    </figure>`).join("") || '<p class="muted">UDOT is not reporting these signs right now.</p>';
}

function rotateUdotSigns() {
  if (document.hidden) return;
  document.querySelectorAll(".vms-face[data-messages]").forEach(face => {
    const messages = JSON.parse(face.dataset.messages);
    if (messages.length < 2) return;
    const at = (Number(face.dataset.at) + 1) % messages.length;
    face.dataset.at = at;
    face.innerHTML = signFace(messages[at]);
  });
}

const udotNotice = (title, text, meta, link) => `<article class="udot-notice">
    <h4>${link?.startsWith("https://") ? `<a href="${udotEsc(link)}" target="_blank" rel="noopener">${udotEsc(title)}</a>` : udotEsc(title)}</h4>
    ${text ? `<p>${udotEsc(text)}</p>` : ""}
    ${meta ? `<p class="muted small">${udotEsc(meta)}</p>` : ""}
  </article>`;

const udotEventMeta = e => [
  e.from && e.to ? `${e.from} to ${e.to}` : e.from || e.to,
  e.start ? `From ${udotWhen(e.start)}` : null,
  e.end ? `until ${udotWhen(e.end)}` : null,
].filter(Boolean).join(" · ");
const udotEventNotice = e => udotNotice(`${e.road ?? "Road"}${e.full_closure ? " · full closure" : ""}`, e.text, udotEventMeta(e));
const udotPostNotice = p => udotNotice(p.title, p.text, `Posted ${udotWhen(p.date)}`, p.link);
const udotIsClosure = e => e.full_closure || e.type === "closures";

function drawUdotClosures(d) {
  const road = [
    ...d.events.filter(e => udotIsClosure(e) && !e.avalanche).map(udotEventNotice),
    ...d.posts.filter(p => p.closure && !p.avalanche).map(udotPostNotice),
  ];
  const avy = [
    ...d.events.filter(e => e.avalanche).map(udotEventNotice),
    ...d.posts.filter(p => p.avalanche).map(udotPostNotice),
    ...d.alerts.filter(a => a.avalanche).map(a => udotNotice("UDOT alert", a.text, a.notes)),
  ];
  document.getElementById("udot-road-closures").innerHTML = road.join("") || '<p class="muted">None reported.</p>';
  document.getElementById("udot-avy-closures").innerHTML = avy.join("") || '<p class="muted">None reported.</p>';
}

function drawUdotConditions(d) {
  document.getElementById("udot-roads").innerHTML = d.roads.length ? `<table>
      <thead><tr><th>Road</th><th>Condition</th><th>Weather</th><th>Restriction</th><th>Reported</th></tr></thead>
      <tbody>${d.roads.map(r => {
        const old = udotOld(r.updated);
        return `<tr><td>${udotEsc(r.road)}</td><td>${udotEsc(r.condition)}</td><td>${udotEsc(r.weather)}</td><td>${udotEsc(r.restriction)}</td>
          <td${old ? ' class="muted"' : ""}>${r.updated ? udotWhen(r.updated) : "–"}${old ? " (old)" : ""}</td></tr>`;
      }).join("")}</tbody>
    </table>` : '<p class="muted">UDOT is not reporting these roads right now.</p>';
  document.getElementById("udot-stations").innerHTML = d.stations.length ? `<table>
      <thead><tr><th>Station</th><th>Road surface</th><th>Surface</th><th>Air</th><th>Precip</th><th>Wind</th><th>Gust</th><th>Measured</th></tr></thead>
      <tbody>${d.stations.map(s => {
        const old = udotOld(s.updated, 3 * 3600);
        return `<tr><td>${udotEsc(s.name)}<span class="muted plow-canyon">${CANYON_NAMES[s.canyon]}</span></td><td>${udotEsc(s.surface ?? "–")}</td><td>${r0(s.surface_temp)}°F</td><td>${r0(s.air_temp)}°F</td>
          <td>${udotEsc(s.precip ?? "–")}</td><td>${r0(s.wind)} mph ${udotEsc(s.wind_dir ?? "")}</td><td>${r0(s.gust)} mph</td>
          <td${old ? ' class="muted"' : ""}>${s.updated ? udotAgo(s.updated) : "–"}</td></tr>`;
      }).join("")}</tbody>
    </table>` : '<p class="muted">No road sensors reporting right now.</p>';
}

function drawUdotForecast(forecasts) {
  const holder = document.getElementById("udot-forecast");
  if (!forecasts.length) { holder.innerHTML = '<p class="muted">UDOT has no forecast for these roads right now.</p>'; return; }
  const short = when => String(when ?? "").replace(/^(\d+) to (\d+) hours?$/i, "$1–$2 hr");
  holder.innerHTML = `<table class="udot-forecast">
      <thead><tr><th>Road</th>${forecasts[0].periods.map(p => `<th>${udotEsc(short(p.when))}</th>`).join("")}</tr></thead>
      <tbody>${forecasts.map(f => `<tr><td>${udotEsc(f.road)}</td>${f.periods.map(p =>
        `<td class="fc-${udotEsc(String(p.condition ?? "").toLowerCase())}">${udotEsc(p.reason ?? p.condition ?? "–")}</td>`).join("")}</tr>`).join("")}</tbody>
    </table>`;
}

// UDOT's API has no travel times, so the only ones to show are those its signs are posting
function drawUdotTravel(signs) {
  const posted = signs.flatMap(s => s.messages.filter(m => /\b\d+\s*MIN/i.test(m)).map(m => ({ name: s.name, text: m })));
  document.getElementById("udot-travel").innerHTML = posted.length
    ? posted.map(p => udotNotice(p.text.replace(/\s*\n\s*/g, " "), "", p.name)).join("")
    : '<p class="muted">No sign is posting a travel time right now. UDOT\'s data has no separate travel times, so this only fills in when the signs above show one.</p>';
}

function drawUdotAlerts(d) {
  const canyon = [
    ...d.alerts.filter(a => a.canyons && !a.avalanche).map(a => udotNotice(a.high ? "Important" : "Alert", a.text, a.notes)),
    ...d.events.filter(e => !udotIsClosure(e) && !e.avalanche).map(udotEventNotice),
    ...d.posts.filter(p => !p.closure && !p.avalanche).map(udotPostNotice),
  ];
  const elsewhere = d.alerts.filter(a => !a.canyons && !a.avalanche);
  document.getElementById("udot-alerts").innerHTML = (canyon.join("") || '<p class="muted">Nothing for the canyons right now.</p>') +
    (elsewhere.length ? `<details class="udot-elsewhere"><summary>${elsewhere.length} elsewhere in Utah</summary>
      ${elsewhere.map(a => udotNotice(a.regions.join(", ") || "Utah", a.text, a.notes)).join("")}</details>` : "");
}

function drawUdotMap() {
  if (udotMap) { udotMap.invalidateSize(); return; } // it cannot measure itself while its page is hidden
  udotMap = L.map("udot-map", { scrollWheelZoom: false }).setView([40.61, -111.68], 12);
  L.tileLayer("https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}", {
    maxNativeZoom: 16, maxZoom: 17,
    attribution: 'Topo: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>',
  }).addTo(udotMap);
  udotRoadLayer = L.layerGroup().addTo(udotMap);
  udotPlowLayer = L.layerGroup().addTo(udotMap);
}

function drawUdotPlows(d) {
  document.getElementById("udot-last-plow").innerHTML = Object.entries(CANYON_NAMES).map(([key, name]) => {
    const last = d.last_plow?.[key];
    return `<div class="plow-last-box">
        <span class="muted small">Last plow started up ${name}</span>
        <b>${last?.at ? udotAgo(last.at) : "Not seen yet"}</b>
        ${last?.at ? `<span class="muted small">${udotWhen(last.at)} · first seen ${last.miles} mi up</span>` : ""}
      </div>`;
  }).join("");
  if (!udotMap) return;
  udotRoadLayer.clearLayers();
  d.roads.flatMap(r => r.lines).forEach(line => {
    const points = udotDecodeLine(line);
    if (points.length) L.polyline(points, { color: "#2f7fd1", weight: 3, opacity: 0.8 }).addTo(udotRoadLayer);
  });
  udotPlowLayer.clearLayers();
  d.plows.forEach(p => {
    const old = udotOld(p.updated, UDOT_PLOW_OLD_S);
    const track = udotDecodeLine(p.track);
    if (track.length > 1) L.polyline(track, { color: "#b45cff", weight: 3, opacity: old ? 0.35 : 0.8 }).addTo(udotPlowLayer);
    L.marker([p.lat, p.lon], {
      icon: L.divIcon({ className: "", html: `<div class="plow-dot${old ? " old" : ""}" aria-hidden="true">🚚</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }),
      title: `Plow ${p.name ?? ""}`,
    }).bindPopup(`<b>Plow ${udotEsc(p.name ?? "")}</b><br>${p.bearing ? `Heading ${udotEsc(p.bearing)}<br>` : ""}${p.canyon ? `${CANYON_NAMES[p.canyon]}, ${p.miles} mi up<br>` : ""}${p.updated ? `Heard from ${udotAgo(p.updated)}` : ""}`)
      .addTo(udotPlowLayer);
  });
  document.getElementById("udot-plow-note").textContent = (d.plows.length
    ? `${d.plows.length} plow${d.plows.length === 1 ? "" : "s"} reporting in this area.`
    : "No plows reporting in this area right now.") + " Positions refresh as UDOT's data is collected, every five minutes or so, not second by second.";
}

function drawUdotCameras() {
  if (udotCamsDrawn) return;
  udotCamsDrawn = true;
  const stamp = Date.now();
  document.getElementById("udot-cameras").innerHTML = CAMERA_GROUPS.filter(g => g.key in CANYON_NAMES).map(g => `
    <h3 class="sub-head">${g.name} <span class="muted">(top of the canyon first)</span></h3>
    <div class="camera-grid">${g.cams.map(c => {
      const src = `https://www.udottraffic.utah.gov/map/Cctv/${c.view}`;
      return `<figure class="camera">
        <a href="${src}" target="_blank" rel="noopener"><img src="${camUrl(src, stamp)}" data-src="${src}" alt="UDOT camera: ${c.name}" loading="lazy"></a>
        <figcaption>${c.name}<span class="muted">${c.where}</span></figcaption>
      </figure>`;
    }).join("")}</div>`).join("");
}

// ---------- Cams tab (resorts with AREA.cams) ----------
// The resort's own mountain cams, in the order AREA.cams lists them. While shown, the pictures
// reload every five minutes; the resort's cameras update less often than UDOT's.
let mountainCamTimer = null;
const camUrl = (src, stamp) => src + (src.includes("?") ? "&" : "?") + "t=" + stamp;

function showMountainCams(on) {
  clearInterval(mountainCamTimer);
  mountainCamTimer = null;
  if (!on || !AREA.cams) return;
  drawMountainCams();
  mountainCamTimer = setInterval(() => {
    if (document.hidden) return;
    const stamp = Date.now();
    document.querySelectorAll("#mtn-cam-grid img").forEach(img => { img.src = camUrl(img.dataset.src, stamp); });
  }, 5 * 60000);
}

function drawMountainCams() {
  const stamp = Date.now();
  document.getElementById("mtn-cam-grid").innerHTML = AREA.cams.map(c => `<figure class="camera">
      <a href="${c.src}" target="_blank" rel="noopener"><img src="${camUrl(c.src, stamp)}" data-src="${c.src}" alt="${AREA.name} cam: ${c.name}" loading="lazy"></a>
      <figcaption>${c.name}${c.note ? `<span class="muted">${c.note}</span>` : ""}${camCredit(c.credit ?? AREA.camSource)}</figcaption>
    </figure>`).join("");
  const s = AREA.camSource;
  document.getElementById("mtn-cam-source").innerHTML =
    `Images: <a href="${s.url}">${s.name}</a>, used with permission, highest on the mountain first, refreshed every five minutes while this page is open`;
}

// ---------- Map (in the Locations menu) ----------
// USGS hybrid map: satellite imagery with topo lines and names (Leaflet, from index.html), with
// USGS contour lines over it; plain imagery, a topo map and turning the contours off are in its
// switcher. Clicking a spot opens a small window with the
// Snow Summary for exactly that spot; clicking elsewhere on the map closes it, and clicking the
// window opens the full forecast for the spot (the ?lat=&lon=&ft= page, see POINT). The map
// remembers where it was left, in this browser only.
const MAP_VIEW_KEY = "wasatch-map-view-v2"; // v2: the default map changed to Topo, so earlier saved choices are dropped once
let map = null;
let mapPopupSeq = 0; // each window's chart gets its own id, so a new one never reuses an old one's

// A map page's map, as tall as fits between its top and the bottom of the window, so the page
// itself never scrolls while the map is dragged. Run when the page is shown and when the window changes size.
const MAP_BOTTOM_GAP = 12;
function fitMapHeight(el) {
  if (!el?.offsetParent) return; // hidden
  const top = el.getBoundingClientRect().top + window.scrollY;
  el.style.height = `${Math.max(320, Math.floor(window.innerHeight - top - MAP_BOTTOM_GAP))}px`;
}
window.addEventListener("resize", () => {
  for (const [el, m] of [[document.getElementById("map"), map], [document.getElementById("ski-map"), skiMap]]) {
    if (!el?.offsetParent) continue;
    fitMapHeight(el);
    m?.invalidateSize();
  }
});

function showMap(on) {
  if (!on) { map?.closePopup(); return; }
  window.scrollTo(0, 0);
  fitMapHeight(document.getElementById("map"));
  if (map) { map.invalidateSize(); return; } // it cannot measure itself while its tab is hidden
  map = topoMap("map", MAP_VIEW_KEY);
  let popupOpen = false;
  map.on("popupopen", () => { popupOpen = true; });
  map.on("popupclose", e => {
    popupOpen = false;
    const id = `chart-${e.popup.chartId}`;
    if (charts[id]) { charts[id].destroy(); delete charts[id]; }
  });
  map.on("click", e => {
    if (popupOpen) { map.closePopup(); return; }
    openSpotForecast(e.latlng.wrap());
  });
}

// A map in element `elId` with the base maps, contour lines and switcher described above, opening
// where it was last left (saved under `viewKey`, in this browser only). Used by the Map and the Ski Line Map.
// The slope shading's colour bands (topoMap), and the 3DEP rendering rule that draws them: slope in
// degrees, sorted into the bands (0 below 27°, see-through), then coloured
const SLOPE_BANDS = [
  { from: 27, to: 30, rgb: "255,235,0", label: "27–30°" },
  { from: 30, to: 35, rgb: "255,150,0", label: "30–35°" },
  { from: 35, to: 45, rgb: "230,20,20", label: "35–45°" },
  { from: 45, to: 55, rgb: "140,0,160", label: "45–55°" },
  { from: 55, to: 90, rgb: "40,60,200", label: "55°+" },
];
const SLOPE_RULE = JSON.stringify({ rasterFunction: "Colormap", rasterFunctionArguments: {
  Colormap: SLOPE_BANDS.map((b, i) => [i + 1, ...b.rgb.split(",").map(Number)]),
  Raster: { rasterFunction: "Remap", rasterFunctionArguments: {
    InputRanges: [0, 27, ...SLOPE_BANDS.flatMap(b => [b.from, b.to])],
    OutputValues: [0, ...SLOPE_BANDS.map((b, i) => i + 1)],
    Raster: { rasterFunction: "Slope Degrees" } } } } });
// The aspect shading's colours, FATMAP's: which way each slope faces, in eight 45° sectors from north.
// Flat ground (aspect −1) is left see-through; north spans 337.5–360° and 0–22.5°, so it is remapped twice
const ASPECT_BANDS = [
  { dir: "N", rgb: "0,90,255" }, { dir: "NE", rgb: "130,195,255" }, { dir: "E", rgb: "255,255,255" },
  { dir: "SE", rgb: "255,200,130" }, { dir: "S", rgb: "255,140,0" }, { dir: "SW", rgb: "140,80,30" },
  { dir: "W", rgb: "0,0,0" }, { dir: "NW", rgb: "0,30,130" },
];
const ASPECT_RULE = JSON.stringify({ rasterFunction: "Colormap", rasterFunctionArguments: {
  Colormap: ASPECT_BANDS.map((b, i) => [i + 1, ...b.rgb.split(",").map(Number)]),
  Raster: { rasterFunction: "Remap", rasterFunctionArguments: {
    InputRanges: [-2, 0, ...ASPECT_BANDS.flatMap((b, i) => i ? [i * 45 - 22.5, i * 45 + 22.5] : [0, 22.5]), 337.5, 361],
    OutputValues: [0, ...ASPECT_BANDS.map((b, i) => i + 1), 1],
    Raster: { rasterFunction: "Aspect Degrees" } } } } });
// The slope and aspect colours' key (the 2D map's bottom left corner, and the 3D view's bottom right);
// `far`: zoomed out past where the shading shows
function slopeKeyHtml(slopeOn, aspectOn, far) {
  const swatch = (rgb, label) => `<span><i style="background:rgb(${rgb})"></i>${label}</span>`;
  return (slopeOn ? `<b>Slope</b>${SLOPE_BANDS.map(b => swatch(b.rgb, b.label)).join("")}` : "") +
    (aspectOn ? `<b>Aspect</b><div class="aspect-key">${ASPECT_BANDS.map(b => swatch(b.rgb, b.dir)).join("")}</div>` : "") +
    (far ? '<em class="slope-zoom">Zoom in to see it</em>' : "");
}
// ---------- The Topo base map ----------
// The USGS Topo (The National Map), its colours and lettering kept, with finer relief drawn into the
// mountains from USGS 3DEP elevation (1 m lidar where it has been flown): the shaded sides darkened
// with light from several directions (soft, no black-or-white flips on small cliffs), the sunlit
// sides lifted a little with light from the north-west, and the topo's dark lettering laid back
// over so names stay clear. Only above ~1,760 m (5,775 ft), so the valley and bench neighbourhoods
// keep the topo's plain look. The USGS Topo's pictures end at zoom 16 (past that they'd only be
// enlarged, numbers and all), so from zoom 17 its colours, blurred (TopoTint), carry the same things
// drawn fresh at each zoom, lettering staying one size: streams, contours, roads, Forest Service
// trails, names.
// 2D blends the layers as it draws (the .topo-* classes in style.css); 3D can't, so each square is
// built in the browser the same way (the wttopo:// address, addTopoProtocol).
const TOPO_TILE = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}";

// The Hi-res satellite map's NAIP aerial photos (topoMap), from Microsoft's Planetary Computer: its
// tile address names a saved search (newest summer first), which it hands out on request, so one is
// asked for as the page opens; until it answers, one asked for before stands in
const NAIP_PC = "https://planetarycomputer.microsoft.com/api/data/v1/mosaic/";
const NAIP_CREDIT = 'Imagery: <a href="https://naip-usdaonline.hub.arcgis.com/" target="_blank" rel="noopener">USDA NAIP</a> via <a href="https://planetarycomputer.microsoft.com/" target="_blank" rel="noopener">Microsoft Planetary Computer</a>';
let naipSearch = "pc1.1798481932.64242292a2104faf890ad5aeaa421303";
const NAIP_FROM = 11; // the zoom they're drawn from (further out, the National Map's imagery stands in)
const naipTile = () => `${NAIP_PC}${naipSearch}/tiles/WebMercatorQuad/{z}/{x}/{y}@1x?collection=naip&assets=image&asset_bidx=image%7C1%2C2%2C3&nodata=0&format=jpeg`;
const naipReady = fetch(NAIP_PC + "register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
  collections: ["naip"], "filter-lang": "cql2-json", filter: { op: "=", args: [{ property: "collection" }, "naip"] },
  sortby: [{ field: "datetime", direction: "desc" }] }) })
  .then(r => r.json()).then(j => { if (j?.searchid) naipSearch = j.searchid; }).catch(() => { /* the stand-in */ });
const TOPO_RELIEF_MASK = { rasterFunction: "Mask", rasterFunctionArguments: { IncludedRanges: [1760, 6500], NoDataInterpretation: 0 } };
// The relief's rendering rule: `type` 1 lights from several directions, 0 from the north-west
const topoReliefRule = type => JSON.stringify({ rasterFunction: "Hillshade", rasterFunctionArguments: { Azimuth: 315, Altitude: 45, ZFactor: 1, HillshadeType: type, Raster: TOPO_RELIEF_MASK } });
// A picture of one square, drawn on request by an ArcGIS service, at `px` pixels a side
function exportedSquareUrl(url, c, params, px = 512) {
  const size = 40075016.68557849 / 2 ** c.z, edge = 20037508.342789244, xmin = -edge + c.x * size, ymax = edge - c.y * size;
  return `${url}?` + new URLSearchParams({ bbox: [xmin, ymax - size, xmin + size, ymax].join(","), bboxSR: 3857, imageSR: 3857, size: `${px},${px}`, f: "image", ...params });
}
const exportedLayer = (url, params, opts) => new (L.TileLayer.extend({ getTileUrl(c) { return exportedSquareUrl(url, c, params); } }))("", { maxZoom: 18, ...opts });
// The USGS Topo's green boundary lines (national forest edges and the squares of private land
// inside them) are painted into its pictures, so they're taken out pixel by pixel: their green is
// stronger than the forest's pale green tint, and each such pixel (and the one around it, the
// picture's blur) gets the average of the pixels near it that aren't line. "lines" keeps only those
// pixels instead, on a clear background: the "Forest boundaries" layer, over any base map.
function forestLinesMask(d, w, h) {
  const line = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    if (g - r >= 34 && g - b >= 40 && g >= 150) line[i] = 1;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!line[y * w + x]) continue;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++)
      for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) out[yy * w + xx] = 1;
  }
  return out;
}
function forestLinesFilter(img, mode) { // img: ImageData, changed in place
  const { data: d, width: w, height: h } = img, m = forestLinesMask(d, w, h);
  if (mode === "lines") {
    for (let i = 0; i < w * h; i++) if (!m[i]) d[i * 4 + 3] = 0;
    return img;
  }
  // Sums of the non-line pixels' colours and counts over every rectangle from the corner, so each
  // line pixel's neighbourhood average is four lookups
  const W = w + 1, R = 4, sr = new Int32Array(W * (h + 1)), sg = new Int32Array(W * (h + 1)), sb = new Int32Array(W * (h + 1)), sn = new Int32Array(W * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, k = (y + 1) * W + x + 1, v = m[i] ? 0 : 1;
    sr[k] = d[i * 4] * v + sr[k - 1] + sr[k - W] - sr[k - W - 1];
    sg[k] = d[i * 4 + 1] * v + sg[k - 1] + sg[k - W] - sg[k - W - 1];
    sb[k] = d[i * 4 + 2] * v + sb[k - 1] + sb[k - W] - sb[k - W - 1];
    sn[k] = v + sn[k - 1] + sn[k - W] - sn[k - W - 1];
  }
  const box = (s, x0, y0, x1, y1) => s[y1 * W + x1] - s[y0 * W + x1] - s[y1 * W + x0] + s[y0 * W + x0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!m[i]) continue;
    const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R), x1 = Math.min(w, x + R + 1), y1 = Math.min(h, y + R + 1), n = box(sn, x0, y0, x1, y1);
    if (!n) continue;
    d[i * 4] = box(sr, x0, y0, x1, y1) / n; d[i * 4 + 1] = box(sg, x0, y0, x1, y1) / n; d[i * 4 + 2] = box(sb, x0, y0, x1, y1) / n;
  }
  return img;
}
// A Topo square with the filter applied, as a canvas (null if the picture didn't load)
async function forestLinesTile(url, mode, size = 256) {
  const blob = await fetch(url).then(r => (r.ok ? r.blob() : null)).catch(() => null);
  const pic = blob && await createImageBitmap(blob).catch(() => null);
  if (!pic) return null;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(pic, 0, 0, size, size);
  g.putImageData(forestLinesFilter(g.getImageData(0, 0, size, size), mode), 0, 0);
  return c;
}
// The Leaflet layer for it: `forest: "clean"` (no boundary lines) or "lines" (only them)
const ForestTopo = L.TileLayer.extend({
  createTile(coords, done) {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 256;
    forestLinesTile(this.getTileUrl(coords), this.options.forest).then(c => {
      if (c) tile.getContext("2d").drawImage(c, 0, 0);
      done(c ? null : new Error("tile"), tile);
    });
    return tile;
  },
});
const forestTopo = (url, forest, opts) => new ForestTopo(url, { forest, ...opts });
// Past zoom 16: the USGS Topo's own colours (white open ground, green forest, grey towns) kept under
// what's drawn fresh, from its zoom 16 picture enlarged and blurred so its oversized lettering melts
// away; more blur the further in (the picture is enlarged more)
const TopoTint = ForestTopo.extend({
  options: { forest: "clean" },
  onAdd(map) {
    ForestTopo.prototype.onAdd.call(this, map);
    this._blur = () => { const el = this.getContainer(); if (el) el.style.filter = `blur(${map.getZoom() >= 18 ? 14 : 7}px)`; };
    map.on("zoomend", this._blur);
    this._blur();
  },
  onRemove(map) { map.off("zoomend", this._blur); L.TileLayer.prototype.onRemove.call(this, map); },
});
function detailTopo() {
  const usgsCredit = 'Topo: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>';
  const elevation = USGS_ELEVATION.replace(/identify$/, "exportImage");
  const relief = (className, opacity, type) => exportedLayer(elevation, { format: "png", noData: 0, renderingRule: topoReliefRule(type) },
    { className, opacity, minZoom: 11, attribution: "Relief: USGS 3DEP" });
  const fresh = (url, params, opts = {}) => exportedLayer(url, { format: "png32", transparent: true, dpi: 210, ...params }, { minZoom: 17, ...opts });
  // The colours past 16 first: the map takes its deepest zoom from the first layer it meets, and this one goes to 18
  const group = L.layerGroup([
    new TopoTint(TOPO_TILE, { maxNativeZoom: 16, minZoom: 17, maxZoom: 18 }),
    forestTopo(TOPO_TILE, "clean", { maxNativeZoom: 16, maxZoom: 16, attribution: usgsCredit }), // without its green boundary lines (forestLinesFilter)
    relief("topo-soft", 0.6, 1),
    relief("topo-glow", 0.28, 0),
    forestTopo(TOPO_TILE, "clean", { maxNativeZoom: 16, maxZoom: 16, className: "topo-ink", opacity: 0.75 }),
    // Streams, and lakes drawn crisp in the topo's own soft blue (as zoom 16 shows them, not NHD's
    // strong blue) with a darker shoreline, over the blurred picture's soft-edged ones and their old labels
    fresh("https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/export", { dynamicLayers: JSON.stringify([
      // No labels of their own: the names layer below names lakes once, in the topo's style
      { id: 6, source: { type: "mapLayer", mapLayerId: 6 }, drawingInfo: { showLabels: false } },
      { id: 12, source: { type: "mapLayer", mapLayerId: 12 }, drawingInfo: { showLabels: false, renderer: { type: "simple", symbol: { type: "esriSFS", style: "esriSFSSolid",
        color: [211, 233, 249, 255], outline: { type: "esriSLS", style: "esriSLSSolid", color: [92, 150, 200, 255], width: 1 } } } } },
    ]) }, { attribution: "Streams and lakes: USGS NHD" }),
    fresh("https://carto.nationalmap.gov/arcgis/rest/services/contours/MapServer/export", {}, { opacity: 0.85, attribution: "Contours: USGS" }),
    fresh("https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/export", { layers: "show:13" }, { attribution: "Roads: USGS" }),
    fresh("https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_TrailNFSPublish_01/MapServer/export", {}, { attribution: "Trails: US Forest Service" }),
    fresh("https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/export", { layers: "show:1,4" }, { attribution: "Names: USGS" }), // places, and physical features (peaks, landforms, lakes)
  ]);
  group.url3d = "wttopo://{z}/{x}/{y}";
  return group;
}
// 3D's Topo squares (to zoom 16): the USGS Topo with the two reliefs and its lettering blended in as
// 2D does (multiply, screen, multiply), worked out pixel by pixel
let topoProtocol = false;
function addTopoProtocol() {
  if (topoProtocol) return;
  topoProtocol = true;
  const picture = url => fetch(url).then(r => (r.ok ? r.blob() : null)).then(b => b && createImageBitmap(b)).catch(() => null);
  const pixels = (img, size) => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d", { willReadFrequently: true });
    if (img) g.drawImage(img, 0, 0, size, size);
    return g.getImageData(0, 0, size, size);
  };
  // The plain Topo without its boundary lines, and the lines alone: wtforest://clean/{z}/{x}/{y}, wtforest://lines/...
  maplibregl.addProtocol("wtforest", params => glTileData(params.url));
  maplibregl.addProtocol("wttopo", params => glTileData(params.url));
  glTileMakers.wtforest = async url => {
    const [mode, z, x, y] = url.replace("wtforest://", "").split("/");
    const c = await forestLinesTile(TOPO_TILE.replace("{z}", z).replace("{y}", y).replace("{x}", x), mode);
    if (!c) throw new Error("tile");
    return new Promise(ok => c.toBlob(ok, "image/png"));
  };
  glTileMakers.wttopo = async url => {
    const [z, x, y] = url.replace("wttopo://", "").split("/").map(Number), c = { z, x, y }, size = 256;
    const elevation = USGS_ELEVATION.replace(/identify$/, "exportImage");
    const [topo, soft, glow] = await Promise.all([
      picture(TOPO_TILE.replace("{z}", z).replace("{y}", y).replace("{x}", x)),
      z >= 11 ? picture(exportedSquareUrl(elevation, c, { format: "png", noData: 0, renderingRule: topoReliefRule(1) }, size)) : null,
      z >= 11 ? picture(exportedSquareUrl(elevation, c, { format: "png", noData: 0, renderingRule: topoReliefRule(0) }, size)) : null,
    ]);
    const out = forestLinesFilter(pixels(topo, size), "clean"), s = soft && pixels(soft, size).data, l = glow && pixels(glow, size).data, d = out.data;
    const clamp = v => (v < 0 ? 0 : v > 1 ? 1 : v);
    const TINT = [0.95, 0.99, 1]; // the shading's cool grey
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255;
      const ink = clamp(((0.299 * r + 0.587 * gg + 0.114 * b) * 1.2 - 0.5) * 5 + 0.5); // the lettering, before the shading
      if (s && s[i + 3]) { // shaded sides darkened
        const a = 0.6 * s[i + 3] / 255, v = Math.min(1, s[i] / 255 * 1.3);
        r *= 1 - a + a * v * TINT[0]; gg *= 1 - a + a * v * TINT[1]; b *= 1 - a + a * v * TINT[2];
      }
      if (l && l[i + 3]) { // sunlit sides lifted
        const a = 0.28 * l[i + 3] / 255 * clamp((l[i] / 255 * 0.8 - 0.5) * 1.5 + 0.5);
        r += a * (1 - r); gg += a * (1 - gg); b += a * (1 - b);
      }
      const k = 1 - 0.75 + 0.75 * ink; // the lettering kept dark
      d[i] = r * k * 255; d[i + 1] = gg * k * 255; d[i + 2] = b * k * 255; d[i + 3] = 255;
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    canvas.getContext("2d").putImageData(out, 0, 0);
    return new Promise(ok => canvas.toBlob(ok, "image/png"));
  };
}
// The built squares kept (the last GL_TILE_KEEP), so one fetched ahead (glAheadPlan), or seen again,
// isn't built twice: url -> its PNG, being made or made
const GL_TILE_KEEP = 400, glTiles = new Map(), glTileMakers = {};
function glTileBlob(url) {
  let p = glTiles.get(url);
  if (p) { glTiles.delete(url); glTiles.set(url, p); return p; } // now the newest
  p = glTileMakers[url.split(":")[0]](url).then(b => { if (!b) throw new Error("tile"); return b; });
  p.catch(() => glTiles.delete(url));
  glTiles.set(url, p);
  while (glTiles.size > GL_TILE_KEEP) glTiles.delete(glTiles.keys().next().value);
  return p;
}
const glTileData = async url => ({ data: await (await glTileBlob(url)).arrayBuffer() });
// `between`, if given, adds a control of the caller's between the layer switcher and + / −
// leaflet-rotate gives every map a compass and turning by default; only the Ski Line Map turns (topoMap)
L.Map.mergeOptions({ rotateControl: false, shiftKeyRotate: false, pitchDrag: false, touchRotate: false, touchPitch: false });
function topoMap(elId, viewKey, between = null) {
  let view = { lat: 40.595, lon: -111.62, zoom: 12 }; // the Cottonwoods
  try { Object.assign(view, JSON.parse(localStorage.getItem(viewKey)) || {}); } catch { /* first visit */ }
  // Popups are closed by hand, so a click that closes one does not open another.
  // The Ski Line Map turns (the leaflet-rotate plugin, loaded in index.html): two fingers twisting,
  // Shift + the mouse wheel, dragging with the right mouse button, or dragging the compass (added
  // in showSkiMap), whose tap turns it back to north. It only turns, never tilts (3D does that), and
  // opens turned as it was left (`bearing`). The other maps don't turn.
  const turns = viewKey === SKI_MAP_VIEW_KEY && !!L.Control.Rotate;
  const map = L.map(elId, { closePopupOnClick: false, zoomControl: false, rotateControl: false, touchPitch: false,
    ...(turns ? { rotate: true, bearing: Number(view.bearing) || 0, touchRotate: true, shiftKeyRotate: true, pitchDrag: true }
      : { shiftKeyRotate: false, pitchDrag: false, touchRotate: false }) }).setView([view.lat, view.lon], view.zoom);
  if (turns && map.shiftKeyRotate) { // right-drag: the sideways part turns it, the up-and-down part (tilting) is dropped
    const drag = map.shiftKeyRotate;
    drag._applyBound = () => { drag._pitchDelta = 0; drag._apply(); };
  }
  // The National Map's base maps, picked with the switcher in the top right corner of the map.
  // Topo opens first. Hybrid is the imagery with roads, trails, place names and contour lines drawn over it. All
  // have detail down to zoom 16; one level more just enlarges it.
  const usgs = (service, credit) => L.tileLayer(`https://basemap.nationalmap.gov/arcgis/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`, {
    maxNativeZoom: 16, maxZoom: 17, keepBuffer: 4,
    attribution: `${credit}: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>`,
  });
  // Hybrid: Esri's sharp imagery with Esri's roads and place names over it (the
  // National Map's own imagery-and-topo was retired). The smooth map draws its own roads, trails and
  // names over the imagery instead (glVectorLayers)
  const ESRI_IMAGERY = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
  const esriRef = s => L.tileLayer(`https://server.arcgisonline.com/ArcGIS/rest/services/Reference/${s}/MapServer/tile/{z}/{y}/{x}`, {
    maxNativeZoom: 19, maxZoom: 19, attribution: 'Roads and names: <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>' });
  const hybrid = L.layerGroup([
    L.tileLayer(ESRI_IMAGERY, { maxNativeZoom: 19, maxZoom: 19, keepBuffer: 4, attribution: 'Imagery: <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>, Maxar, Earthstar Geographics' }),
    esriRef("World_Transportation"), esriRef("World_Boundaries_and_Places")]);
  hybrid.url3d = ESRI_IMAGERY;
  hybrid.options.maxNativeZoom = 19; // (its detail, for the smooth map: layers3d's baseMax)
  // Hi-res satellite: the USDA's NAIP aerial photos (about 60 cm, summer; public domain, so free
  // to use commercially) from Microsoft's Planetary Computer, sharp and true-coloured where the
  // National Map's are washed out (the Wasatch). They're only drawn from zoom 11 in; further out the
  // National Map's imagery stands in (and only there: it isn't loaded under them closer in)
  const naip = L.tileLayer(naipTile(), { minZoom: NAIP_FROM, maxNativeZoom: 18, maxZoom: 19, keepBuffer: 4, attribution: NAIP_CREDIT });
  naipReady.then(() => naip.setUrl(naipTile()));
  const naipFar = usgs("USGSImageryOnly", "Imagery");
  naipFar.options.maxZoom = NAIP_FROM - 0.01;
  const hires = L.layerGroup([naipFar, naip]);
  Object.defineProperty(hires, "url3d", { get: naipTile }); // (its address once Planetary Computer has given one: naipReady)
  hires.options.maxNativeZoom = 18;
  const bases = {
    Hybrid: hybrid,
    Satellite: usgs("USGSImageryOnly", "Imagery"),
    "Hi-res satellite": hires,
    // Topo: the National Map's own topo as it comes; Topo high res: that topo with fine relief
    // and labels drawn fresh close in
    // Both without the topo's green forest boundary lines; the "Forest boundaries" layer puts them back
    Topo: forestTopo(TOPO_TILE, "clean", { maxNativeZoom: 16, maxZoom: 17, keepBuffer: 4,
      attribution: 'Topo: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>' }),
    "Topo high res": detailTopo(),
  };
  bases.Topo.url3d = "vector:topo"; // the smooth map's Topo is a vector map (glVectorLayers); this one's the classic map's
  // "Topo" meant the improved topo until the plain one came back under that name; a map left on
  // it then stays on the improved one (`topoHr` marks the views saved since)
  if (!view.topoHr && view.base === "Topo") view.base = "Topo high res";
  // Topo opens first; a map left on another base before then moves to it once (`topoStart` marks
  // the views saved since), then keeps whatever is picked
  if (!view.topoStart) view.base = "Topo";
  (bases[view.base] ?? bases.Topo).addTo(map);
  // Contour lines drawn over whichever map is picked: the National Map's contours (40-foot steps
  // with height labels close in, 50 and 100 feet further out), on a clear background. The
  // service has no ready-made tiles, so each square is drawn on request, which can take a few seconds.
  const contours = new (L.TileLayer.extend({
    getTileUrl(c) {
      const size = 40075016.68557849 / 2 ** c.z, edge = 20037508.342789244; // Web Mercator metres
      const xmin = -edge + c.x * size, ymax = edge - c.y * size;
      return "https://carto.nationalmap.gov/arcgis/rest/services/contours/MapServer/export?" + new URLSearchParams({
        bbox: [xmin, ymax - size, xmin + size, ymax].join(","), bboxSR: 3857, imageSR: 3857,
        size: "256,256", format: "png32", transparent: true, f: "image",
      });
    },
  }))("", { minZoom: 10, maxZoom: 17, opacity: 0.3, attribution: "Contours: USGS 3DEP" }); // faint, so the imagery shows through
  // Slope angle shading, the way avalanche maps show it: see-through below 27°, then yellow, orange,
  // red, purple and blue as it steepens (SLOPE_BANDS). Drawn by the same 3DEP elevation service the
  // ski lines' slope comes from (its "Slope Degrees", about 10 m detail), coloured on the server.
  // Slope is worked out at the size of the picture asked for, so each square is asked for at twice
  // its size, and the layer only shows from zoom 12 in, where that is 19 m or finer.
  const shading = (rule, credit) => new (L.TileLayer.extend({
    getTileUrl(c) {
      const size = 40075016.68557849 / 2 ** c.z, edge = 20037508.342789244;
      const xmin = -edge + c.x * size, ymax = edge - c.y * size;
      return `${USGS_ELEVATION.replace(/identify$/, "exportImage")}?` + new URLSearchParams({
        bbox: [xmin, ymax - size, xmin + size, ymax].join(","), bboxSR: 3857, imageSR: 3857,
        size: "512,512", format: "png32", noData: 0, f: "image", renderingRule: rule,
      });
    },
  }))("", { minZoom: 12, maxZoom: 17, opacity: 0.45, attribution: `${credit}: USGS 3DEP` });
  const slope = shading(SLOPE_RULE, "Slope");
  // Aspect shading, the same way: which way each slope faces, in FATMAP's colours (ASPECT_BANDS)
  const aspect = shading(ASPECT_RULE, "Aspect");
  // A recent Sentinel-2 or Landsat picture, ~30 m detail (satLayer below), listed first so the
  // switcher stacks it under the contours and shading
  const sat = satLayer(map);
  // Each avalanche zone in today's danger colour, for the view from far out (avyDangerLayer)
  const avy = avyDangerLayer(map);
  // Where the sun reaches at a time, with the terrain's own shadows, and the hours of sun in a day (sunLayer)
  const sun = sunLayer(map, "sun"), sunHours = sunLayer(map, "hours");
  // Every SNOTEL station, coloured by today's snow water as a percent of normal (snotelLayer)
  const snotel = snotelLayer(map);
  // The trailheads, park and rides and the reservation lot (accessLayer), on unless turned off
  const access = accessLayer(map);
  // Your own area names (Aa on the Ski Line Map; mapNamesLayer), on unless turned off
  const areaNames = mapNamesLayer(map);
  // The Topo's green national forest boundaries and private land squares, taken from its pictures
  // (forestLinesFilter), so they show over any base map; off unless turned on
  const forest = forestTopo(TOPO_TILE, "lines", { maxNativeZoom: 16, maxZoom: 18, keepBuffer: 4 });
  const overlays = { "Recent satellite": sat, "Forest boundaries": forest, "Contour lines": contours, "Slope angle": slope, "Slope aspect": aspect,
    "Sun and shade": sun, "Sun hours": sunHours, "Avalanche danger": avy, SNOTEL: snotel, "Trailheads & parking": access, "Area names": areaNames };
  if (view.names !== false) areaNames.addTo(map);
  if (view.avy) avy.addTo(map);
  if (view.snotel) snotel.addTo(map);
  if (view.access !== false) access.addTo(map);
  if (view.sun) sun.addTo(map);
  if (view.sunHours) sunHours.addTo(map);
  if (view.sat) sat.addTo(map);
  if (view.forest) forest.addTo(map);
  // (on again once for everyone with the vector contours: the old 3D cleanup could save them off unasked)
  if (view.contours !== false || !view.vecContours) contours.addTo(map);
  if (view.slope) slope.addTo(map);
  if (view.aspect) aspect.addTo(map);
  // The bottom left corner, from the bottom up: the layer switcher, + and − (added after it, so
  // Leaflet stacks them above), and the slope key above those while it shows
  L.control.layers(bases, overlays, { position: "bottomleft" }).addTo(map);
  between?.(map);
  L.control.zoom({ position: "bottomleft" }).addTo(map);
  // The slope and aspect colours' key, above the layer switcher while either shading is on
  const key = L.control({ position: "bottomleft" });
  key.onAdd = () => {
    const div = L.DomUtil.create("div", "slope-key");
    div.innerHTML = slopeKeyHtml(map.hasLayer(slope), map.hasLayer(aspect), map.getZoom() < 12);
    return div;
  };
  // The avalanche danger layer's key, small, in the bottom right corner (above the Ski Line Map's legend)
  const avyKey = L.control({ position: "bottomright" });
  avyKey.onAdd = () => {
    const div = L.DomUtil.create("div", "avy-key");
    div.innerHTML = avyKeyHtml();
    div.title = AVY_KEY_TITLE;
    return div;
  };
  // SNOTEL's colours, small, in the bottom right corner too
  const snotelKey = L.control({ position: "bottomright" });
  snotelKey.onAdd = () => { const div = L.DomUtil.create("div", "avy-key snotel-key"); div.innerHTML = snotelKeyHtml(); return div; };
  const shaded = () => map.hasLayer(slope) || map.hasLayer(aspect);
  const showKey = () => {
    key.remove();
    if (shaded()) key.addTo(map);
    avyKey.remove();
    if (map.hasLayer(avy)) avyKey.addTo(map);
    snotelKey.remove();
    if (map.hasLayer(snotel)) snotelKey.addTo(map);
  };
  map.on("zoomend", () => { if (shaded()) showKey(); });
  let base = bases[view.base] ? view.base : "Topo";
  const save = () => {
    // The smooth map on top of this one saves the view itself (glSaveView); this map, moved along
    // under it, would put back its own base over the one picked there
    try { if (map === skiMap && skiGlMain()) return; } catch { /* (not set up yet) */ }
    const c = map.getCenter();
    try {
      localStorage.setItem(viewKey, JSON.stringify({ lat: c.lat, lon: c.lng, zoom: map.getZoom(), base,
        contours: map.hasLayer(contours), forest: map.hasLayer(forest), slope: map.hasLayer(slope), aspect: map.hasLayer(aspect), sat: map.hasLayer(sat), avy: map.hasLayer(avy),
        sun: map.hasLayer(sun), sunHours: map.hasLayer(sunHours), snotel: map.hasLayer(snotel), access: map.hasLayer(access), names: map.hasLayer(areaNames),
        bearing: Math.round((map.getBearing?.() ?? 0) * 10) / 10, hires: true, topoHr: true, topoStart: true, vecContours: true }));
    } catch { /* not saved */ }
  };
  // Light lettering over imagery, dark over maps (the area names; .on-imagery in style.css)
  const imagery = () => map.getContainer().classList.toggle("on-imagery", /satellite|Hybrid/i.test(base));
  imagery();
  map.on("moveend", save);
  let turnSave = null;
  map.on("rotate", () => { clearTimeout(turnSave); turnSave = setTimeout(save, 400); }); // once turning stops
  map.on("baselayerchange", e => { base = e.name; imagery(); save(); });
  map.on("overlayadd overlayremove", () => { save(); showKey(); });
  showKey();
  // The same base map and layers for the 3D view (showSki3d), as MapLibre tile addresses: the
  // drawn-on-request ones take MapLibre's {bbox-epsg-3857} for the square's corners
  const exportTiles = (url, params) => `${url}?bbox={bbox-epsg-3857}&${new URLSearchParams({ bboxSR: 3857, imageSR: 3857, f: "image", ...params })}`;
  const elevation = USGS_ELEVATION.replace(/identify$/, "exportImage");
  // Every layer, in the 2D order (bottom to top), whether it's on, and how 3D draws it: raster tiles,
  // or "sun" / "hours" / "avy", which the 3D view draws itself. Recent satellite only once a pass is picked.
  const byId = { sat, forest, contours, slope, aspect, sun, hours: sunHours, avy, snotel, access, names: areaNames };
  // (MapLibre's maps have one Topo, the vector one, sharp at every zoom, so Topo high res isn't
  // among them: picked here, they open on Topo; and their contour lines are vector ones too)
  const gl = n => n !== TOPO_HR;
  map.layers3d = () => ({
    base: base === TOPO_HR ? "Topo" : base,
    bases: Object.fromEntries(Object.entries(bases).filter(([name]) => gl(name)).map(([name, l]) => [name, l.url3d ?? l._url])),
    baseMax: Object.fromEntries(Object.entries(bases).filter(([name]) => gl(name)).map(([name, l]) => [name, l.options?.maxNativeZoom ?? 16])), // how far each has detail
    overlays: [
      { id: "sat", name: "Recent satellite", tiles: sat.template3d(), maxzoom: 12, opacity: 1 },
      { id: "forest", name: "Forest boundaries", tiles: "wtforest://lines/{z}/{x}/{y}", maxzoom: 16, opacity: 1 },
      { id: "contours", name: "Contour lines", kind: "contours" }, // vector, worked out from the ground's heights (glVectorLayers)
      ...[[SLOPE_RULE, "slope", "Slope angle"], [ASPECT_RULE, "aspect", "Slope aspect"]].map(([rule, id, name]) => ({
        id, name, opacity: 0.45, minzoom: 12, tiles: exportTiles(elevation, { size: "512,512", format: "png32", noData: 0, renderingRule: rule }) })),
      { id: "sun", name: "Sun and shade", kind: "sun", opacity: 0.6 },
      { id: "hours", name: "Sun hours", kind: "hours", opacity: 0.62 },
      { id: "avy", name: "Avalanche danger", kind: "avy" },
      { id: "snotel", name: "SNOTEL", kind: "snotel" },
      { id: "access", name: "Trailheads & parking", kind: "access" }, // (ski3dAccess)
      { id: "names", name: "Area names", kind: "names" }, // drawn by the smooth Ski Line Map only (glDrawMapNames)
    ].map(o => ({ ...o, on: map.hasLayer(byId[o.id]) })).filter(o => o.kind || o.tiles),
  });
  // Back from 3D: its base map and layers, as they were left there, and the sun layers drawn for
  // the day and time picked there
  map.apply3d = (baseName, on) => {
    const same = baseName === base || (baseName === "Topo" && base === TOPO_HR); // (the smooth maps' Topo stands for both)
    if (!same && bases[baseName]) { map.removeLayer(bases[base]); bases[baseName].addTo(map); base = baseName; imagery(); }
    Object.entries(on).forEach(([id, yes]) => { const l = byId[id]; if (l && yes !== map.hasLayer(l)) (yes ? l.addTo(map) : map.removeLayer(l)); });
    sun.refresh();
    sunHours.refresh();
    save();
    showKey();
  };
  return map;
}

// Recent satellite pictures for topoMap: NASA's Harmonized Landsat Sentinel-2 (HLS) true colour, from
// its GIBS tile service (30 m, so enlarged past zoom 12). Each date only has the strips a satellite
// passed over, so NASA's catalog (CMR) is asked which passes cover the middle of the map, with each
// pass's cloud cover, and the newest clear one is shown. A box above the layer switcher steps
// through the others. Neither needs an account.
const HLS = {
  HLSS30: { layer: "HLS_S30_Nadir_BRDF_Adjusted_Reflectance", name: "Sentinel-2" },
  HLSL30: { layer: "HLS_L30_Nadir_BRDF_Adjusted_Reflectance", name: "Landsat" },
};
const HLS_CLEAR = 30; // % cloud or less counts as clear
const NO_TILE = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
// The passes over a point in the last 90 days, newest first: [{ date: "2026-12-10", prod, cloud }].
// A pass can be several catalog pieces; the least cloudy one counts.
async function satPasses(lat, lon) {
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const lists = await Promise.all(Object.keys(HLS).map(async prod => {
    const res = await fetch("https://cmr.earthdata.nasa.gov/search/granules.json?" + new URLSearchParams({
      short_name: prod, point: `${lon.toFixed(4)},${lat.toFixed(4)}`, temporal: `${since}T00:00:00Z,`,
      sort_key: "-start_date", page_size: 100,
    }));
    if (!res.ok) throw new Error(`CMR ${res.status}`);
    return (await res.json()).feed.entry.map(e => ({ date: e.time_start.slice(0, 10), prod, cloud: Number(e.cloud_cover) }));
  }));
  const best = new Map();
  for (const p of lists.flat()) {
    const k = `${p.date} ${p.prod}`, had = best.get(k);
    if (!had || p.cloud < had.cloud) best.set(k, p);
  }
  return [...best.values()].sort((a, b) => b.date.localeCompare(a.date) || a.prod.localeCompare(b.prod));
}
function satLayer(map) {
  let passes = [], pick = null, asked = null, asking = false, seq = 0;
  const layer = new (L.TileLayer.extend({
    getTileUrl(c) {
      return pick ? `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${HLS[pick.prod].layer}/default/${pick.date}/GoogleMapsCompatible_Level12/${c.z}/${c.y}/${c.x}.png` : NO_TILE;
    },
  }))("", { maxNativeZoom: 12, maxZoom: 17,
    attribution: 'Satellite: <a href="https://www.earthdata.nasa.gov/data/projects/hls" target="_blank" rel="noopener">NASA HLS</a> (Landsat, Copernicus Sentinel-2)' });
  const label = p => `${new Date(p.date + "T12:00").toLocaleDateString([], { month: "short", day: "numeric" })} · ${HLS[p.prod].name} · ${Math.round(p.cloud)}% cloud`;
  // The box: the pass shown, ‹ older and newer ›, and every pass to pick from
  const box = L.control({ position: "bottomleft" });
  let div = null;
  box.onAdd = () => {
    div = L.DomUtil.create("div", "slope-key sat-box");
    L.DomEvent.disableClickPropagation(div);
    L.DomEvent.disableScrollPropagation(div);
    draw();
    return div;
  };
  const show = p => { pick = p; layer.redraw(); draw(); };
  function draw() {
    if (!div) return;
    if (!passes.length) {
      div.innerHTML = `<b>Satellite</b><em class="slope-zoom">${asking ? "Finding recent passes…" : asked ? "No passes found here" : ""}</em>`;
      return;
    }
    const i = passes.indexOf(pick);
    div.innerHTML = `<b>Satellite</b>
      <div class="sat-row">
        <button type="button" class="sat-step" data-step="1" aria-label="Older pass" ${i >= passes.length - 1 ? "disabled" : ""}>‹</button>
        <select aria-label="Satellite pass">${passes.map((p, j) =>
          `<option value="${j}" ${j === i ? "selected" : ""}>${label(p)}${p.cloud <= HLS_CLEAR ? "" : " ☁"}</option>`).join("")}</select>
        <button type="button" class="sat-step" data-step="-1" aria-label="Newer pass" ${i <= 0 ? "disabled" : ""}>›</button>
      </div>
      <em class="slope-zoom">Clouds hide the ground, and look like snow</em>`;
    div.querySelector("select").onchange = e => { e.stopPropagation(); show(passes[Number(e.target.value)]); };
    div.querySelectorAll(".sat-step").forEach(b => b.onclick = e => {
      e.stopPropagation();
      const next = passes[passes.indexOf(pick) + Number(b.dataset.step)];
      if (next) show(next);
    });
  }
  // Asks again when the map has moved far enough to be over other satellite tiles (about 30 km),
  // keeping the pass shown if it covers the new place too
  async function ask() {
    const c = map.getCenter();
    if (asked && map.distance(asked, c) < 30000) return;
    asked = c;
    const n = ++seq;
    asking = true;
    draw();
    let found = [];
    try { found = await satPasses(c.lat, c.lng); } catch { asked = null; }
    if (n !== seq) return;
    asking = false;
    passes = found;
    const same = pick && passes.find(p => p.date === pick.date && p.prod === pick.prod);
    show(same || passes.find(p => p.cloud <= HLS_CLEAR) || passes[0] || null);
  }
  // The pass shown, as a tile address for the 3D view
  layer.template3d = () => pick && `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${HLS[pick.prod].layer}/default/${pick.date}/GoogleMapsCompatible_Level12/{z}/{y}/{x}.png`;
  layer.on("add", () => { box.addTo(map); ask(); map.on("moveend", ask); });
  layer.on("remove", () => { box.remove(); div = null; map.off("moveend", ask); });
  return layer;
}

// ---------- SNOTEL (a topoMap layer) ----------
// Every active NRCS SNOTEL station in the West, coloured by today's snow water equivalent (SWE) as a
// percent of its median for the date (NRCS's "normal"), from NRCS's public data service (AWDB), which
// browsers may read directly. The stations come in one download (kept a week); the readings (the
// last 8 days of SWE with each day's median, and snow depth) come a state at a time, as the server
// only gives them so, slowly: the states in view first, two at a time, each kept for a few hours.
// ---------- Trailheads and parking ----------
// The Wasatch's trailheads (green dots), park and rides (blue P) and Alta's early morning reservation
// lot (light blue), from access.geojson (scripts/fetch_access.py: UGRC's Utah Trailheads, UTA's P+R
// stops and OpenStreetMap). A layer of its own in the layer list ("Trailheads & parking"), on unless
// turned off; clicked, a window with its name, what's known of it, and a forecast and directions.
const ACCESS_URL = "access.geojson?v=2";
const ACCESS_KIND = { trailhead: "Trailhead", parkride: "Park and ride", reserve: "Reservation parking" };
const ACCESS_SRC = { UGRC: "Utah UGRC", UTA: "UTA", OpenStreetMap: "OpenStreetMap contributors" };
const ACCESS_LOT = { fill: "#4cb8ff", edge: "#1e96dc", text: "#0d5a8c" }; // the reservation lot, light blue
const ACCESS_HIT = ["access-th", "access-pr", "access-lot", "access-lot-name"]; // its clickable layers on the smooth map (ski3dAccess)
// The reservation lot (or its name) clicked: straight to where it's booked (its `url`, Alta's
// altaearlyparking.com), in a new tab; a lot without one opens its window as the rest do
const accessBook = p => !!p?.url && !!window.open(p.url, "_blank", "noopener");
const ACCESS_CREDIT = 'Trailheads: <a href="https://gis.utah.gov/products/sgid/recreation/trailheads/" target="_blank" rel="noopener">UGRC</a> · Park and rides: UTA, © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
let accessData = null;
const accessLoad = () => (accessData ??= fetch(new URL(ACCESS_URL, location.href).href)
  .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
  .catch(err => { accessData = null; throw err; }));
// A shape's middle (the average of its corners), [lat, lon]: where an outline's name goes
function accessMiddle(f) {
  const g = f.geometry;
  if (g.type === "Point") return [g.coordinates[1], g.coordinates[0]];
  const pts = g.type === "MultiPolygon" ? g.coordinates.flat(2) : g.coordinates.flat(1);
  return [pts.reduce((a, p) => a + p[1], 0) / pts.length, pts.reduce((a, p) => a + p[0], 0) / pts.length];
}
// Its window: `forecast` on the Ski Line Map, where a spot's forecast opens over the map
function accessPopupHtml(p, lat, lon, forecast) {
  const at = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  return `<div class="access-pop"><b>${escHtml(p.name)}</b>
    <span class="muted small">${ACCESS_KIND[p.kind] ?? ""}${p.info ? ` · ${escHtml(p.info)}` : ""}</span>
    <div class="access-pop-tools">${forecast ? `<button type="button" class="fav-btn" data-access-fc="${at}">Forecast here</button>` : ""}
      <a class="fav-btn" href="https://www.google.com/maps/dir/?api=1&destination=${at}" target="_blank" rel="noopener">Directions</a></div>
    <span class="muted small access-src">From ${escHtml(ACCESS_SRC[p.src] ?? p.src ?? "")}</span></div>`;
}
document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-access-fc]");
  if (!b) return;
  const [lat, lon] = b.dataset.accessFc.split(",").map(Number);
  skiGlPopup?.remove(); // (this window goes; the forecast's opens in its place)
  skiMap.closePopup();
  document.querySelectorAll("#ski-map-3d .access-popup").forEach(el => el.remove());
  openSpotForecast(L.latLng(lat, lon), skiMap, skiMapTop() + 16);
});
// The classic (Leaflet) maps' layer: park and rides from zoom 9, trailheads from 11, names from 13,
// the reservation lot's outline and name from 14 (.access-z* on the map, style.css)
function accessLayer(map) {
  const group = L.layerGroup();
  group.getAttribution = () => ACCESS_CREDIT; // (credited in the corner while shown)
  let drawn = false;
  const zoomed = () => {
    const z = map.getZoom(), div = map.getContainer();
    [9, 11, 13, 14].forEach(n => div.classList.toggle(`access-z${n}`, z >= n));
  };
  const icon = kind => L.divIcon({ className: "", html: `<div class="access-pin access-${kind}">${kind === "parkride" ? "P" : ""}</div>`,
    iconSize: [16, 16], iconAnchor: [8, 8] });
  group.on("add", async () => {
    zoomed();
    map.on("zoomend", zoomed);
    if (drawn) return;
    let d;
    try { d = await accessLoad(); } catch { return; }
    if (drawn) return;
    drawn = true;
    d.features.forEach(f => {
      const p = f.properties;
      if (f.geometry.type === "Point") {
        const [lon, lat] = f.geometry.coordinates;
        L.marker([lat, lon], { icon: icon(p.kind), title: p.name, keyboard: false })
          .bindTooltip(escHtml(p.name), { permanent: true, direction: "right", offset: [8, 0], className: `access-label access-label-${p.kind}` })
          .bindPopup(() => accessPopupHtml(p, lat, lon, map === skiMap), { className: "access-popup", maxWidth: 260 }).addTo(group);
        return;
      }
      const [lat, lon] = accessMiddle(f);
      const book = e => {
        L.DomEvent.stop(e);
        if (skiPointPicker || skiHeld()) return;
        if (!accessBook(p)) L.popup({ className: "access-popup", maxWidth: 260 }).setLatLng([lat, lon]).setContent(accessPopupHtml(p, lat, lon, map === skiMap)).openOn(map);
      };
      L.geoJSON(f, { style: { color: ACCESS_LOT.edge, weight: 1.5, fillColor: ACCESS_LOT.fill, fillOpacity: 0.35, className: "access-lot" } })
        .bindTooltip(p.url ? "Book an early morning reservation" : escHtml(p.name), { sticky: true }).on("click", book).addTo(group);
      L.marker([lat, lon], { keyboard: false, title: p.url ? "Book an early morning reservation" : p.name,
        icon: L.divIcon({ className: "", html: `<div class="access-lot-name">${escHtml(p.name)}</div>`, iconSize: [0, 0] }) }).on("click", book).addTo(group);
    });
  });
  group.on("remove", () => map.off("zoomend", zoomed));
  return group;
}

// Shared by the 2D layer and the 3D view (snotelListen tells both when a state's readings arrive).
const AWDB = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1";
const SNOTEL_BANDS = [ // percent of median: up to `below`, its colour (NRCS's usual steps)
  { below: 50, hex: "#c0392b", label: "<50%" }, { below: 70, hex: "#f39c32", label: "50–69%" },
  { below: 90, hex: "#f7dc4a", label: "70–89%" }, { below: 110, hex: "#4caf50", label: "90–109%" },
  { below: 130, hex: "#5fd3f3", label: "110–129%" }, { below: 150, hex: "#2f7de1", label: "130–149%" },
  { below: Infinity, hex: "#1f3fa6", label: "150%+" },
];
const SNOTEL_NONE = "#8a8c90";
const snotelHex = pct => (pct == null ? SNOTEL_NONE : SNOTEL_BANDS.find(b => pct < b.below).hex);
let snotelStations = null; // promise of [{ triplet, id, name, state, lat, lon, ft }]
const snotelObs = new Map();    // triplet -> reading (snotelReading), or null when there's none
const snotelStates = new Map(); // state -> promise, once asked for
const snotelListeners = new Set();
const snotelListen = fn => { snotelListeners.add(fn); return () => snotelListeners.delete(fn); };
async function snotelCached(key, url, keepMs) {
  const saved = await cacheGet(`snotel:${key}`);
  if (saved && Date.now() < saved.until) return saved.data;
  const data = await apiJson(url, { cache: "no-store" });
  await cacheSet(`snotel:${key}`, { until: Date.now() + keepMs, data });
  return data;
}
function snotelStationList() {
  snotelStations ??= snotelCached("stations", `${AWDB}/stations?` + new URLSearchParams({ stationTriplets: "*:*:SNTL", activeOnly: true,
    returnForecastPointMetadata: false, returnReservoirMetadata: false, returnStationElements: false }), 7 * 24 * HOUR_MS)
    .then(list => list.filter(s => s.latitude != null).map(s => ({ triplet: s.stationTriplet, id: s.stationId, name: s.name, state: s.stateCode,
      lat: s.latitude, lon: s.longitude, ft: s.elevation })))
    .catch(err => { snotelStations = null; throw err; });
  return snotelStations;
}
// One station's reading from its days: the latest SWE with that day's median, the percent of
// median, the change over a day and a week, snow depth, and the season's median peak
function snotelReading(entry) {
  const el = code => entry.data?.find(d => d.stationElement?.elementCode === code);
  const swe = el("WTEQ"), depth = el("SNWD");
  const days = (swe?.values || []).filter(v => v.value != null);
  const now = days.at(-1);
  if (!now) return null;
  const back = n => days.find(v => v.date === dayInput(new Date(new Date(now.date + "T12:00").getTime() - n * 864e5)))?.value;
  const peak = swe.timingCentralTendencies?.medianPeak;
  return {
    date: now.date, swe: now.value, median: now.median ?? null,
    pct: now.median > 0 ? (now.value / now.median) * 100 : null,
    day: back(1) != null ? now.value - back(1) : null, week: back(7) != null ? now.value - back(7) : null,
    depth: (depth?.values || []).filter(v => v.value != null).at(-1)?.value ?? null,
    peak: peak ? { value: peak.value, date: new Date(2001, peak.month - 1, peak.day).toLocaleDateString([], { month: "short", day: "numeric" }) } : null,
  };
}
let snotelBusy = 0;
const snotelQueue = [];
function snotelState(state) {
  if (!snotelStates.has(state)) {
    snotelStates.set(state, new Promise(done => {
      snotelQueue.push(async () => {
        const today = localDay(), begin = new Date(today.getTime() - 8 * 864e5);
        try {
          const data = await snotelCached(`state:${state}:${dayInput(today)}`, `${AWDB}/data?` + new URLSearchParams({
            stationTriplets: `*:${state}:SNTL`, elements: "WTEQ,SNWD", duration: "DAILY", beginDate: dayInput(begin), endDate: dayInput(today),
            centralTendencyType: "MEDIAN", returnFlags: false, returnOriginalValues: false, returnSuspectData: false }), 4 * HOUR_MS);
          data.forEach(entry => snotelObs.set(entry.stationTriplet, snotelReading(entry)));
        } catch (err) { console.warn(`SNOTEL readings unavailable for ${state}`, err); snotelStates.delete(state); }
        snotelListeners.forEach(fn => fn(state));
        done();
      });
      snotelNext();
    }));
  }
  return snotelStates.get(state);
}
function snotelNext() {
  while (snotelBusy < 2 && snotelQueue.length) {
    snotelBusy++;
    snotelQueue.shift()().finally(() => { snotelBusy--; snotelNext(); });
  }
}
// The states with stations near a view (bounds), nearest its middle first, asked for
async function snotelLoadNear(bounds, mid) {
  const near = (await snotelStationList()).filter(s => bounds.contains([s.lat, s.lon]));
  const dist = new Map();
  near.forEach(s => { const d = mid.distanceTo([s.lat, s.lon]); if (!dist.has(s.state) || d < dist.get(s.state)) dist.set(s.state, d); });
  [...dist].sort((a, b) => a[1] - b[1]).forEach(([state]) => snotelState(state));
}
const snotelInches = v => (v == null ? "–" : `${r1(v)}"`);
const snotelChange = v => (v == null ? "–" : `${v > 0 ? "+" : ""}${r1(v)}"`);
function snotelPopupHtml(s) {
  const o = snotelObs.get(s.triplet);
  const pct = o?.pct != null ? `${Math.round(o.pct)}%` : "–";
  return `<div class="snotel-pop"><b>${escHtml(s.name)}</b> <span class="muted">SNOTEL · ${s.ft != null ? `${Math.round(s.ft).toLocaleString()} ft` : ""}</span>
    ${o === undefined ? '<div class="muted">Loading its readings…</div>' : !o ? '<div class="muted">No reading right now.</div>' : `
    <div class="snotel-pct" style="background:${snotelHex(o.pct)}">${pct} of normal</div>
    <table><tr><td>Snow water (SWE)</td><td>${snotelInches(o.swe)}</td></tr>
      <tr><td>Normal for the date</td><td>${snotelInches(o.median)}</td></tr>
      <tr><td>Snow depth</td><td>${o.depth == null ? "–" : `${Math.round(o.depth)}"`}</td></tr>
      <tr><td>SWE change, 1 day / 7 days</td><td>${snotelChange(o.day)} / ${snotelChange(o.week)}</td></tr>
      ${o.peak ? `<tr><td>Normal peak</td><td>${snotelInches(o.peak.value)} around ${o.peak.date}</td></tr>` : ""}</table>
    <div class="muted small">Reading for ${new Date(o.date + "T12:00").toLocaleDateString([], { month: "short", day: "numeric" })}</div>`}
    <a href="https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=${encodeURIComponent(s.id)}" target="_blank" rel="noopener">NRCS station page</a></div>`;
}
// The 2D layer: a dot per station, its percent printed on it close in (zoom 9 and in)
function snotelLayer(map) {
  const group = L.layerGroup();
  const marks = new Map(); // triplet -> marker
  const icon = s => {
    const o = snotelObs.get(s.triplet), close = map.getZoom() >= 9;
    const text = close && o?.pct != null ? `${Math.round(o.pct)}%` : "";
    const size = text ? 0 : map.getZoom() >= 7 ? 11 : 8;
    return L.divIcon({ className: "", iconSize: null, iconAnchor: [0, 0],
      html: `<div class="snotel-dot${text ? " with-pct" : ""}" style="background:${snotelHex(o?.pct)};${size ? `width:${size}px;height:${size}px` : ""}">${text}</div>` });
  };
  const restyle = () => marks.forEach((m, triplet) => m.setIcon(icon(m.snotel)));
  const load = () => { if (map.hasLayer(group)) snotelLoadNear(map.getBounds().pad(0.2), map.getCenter()).catch(() => {}); };
  let unlisten = null;
  group.on("add", async () => {
    let list;
    try { list = await snotelStationList(); } catch { return; }
    if (!map.hasLayer(group)) return;
    if (!marks.size) {
      list.forEach(s => {
        const m = L.marker([s.lat, s.lon], { icon: icon(s), keyboard: false, bubblingMouseEvents: false, zIndexOffset: -100 })
          .bindPopup(() => snotelPopupHtml(s), { className: "snotel-popup", maxWidth: 260 })
          .bindTooltip(escHtml(s.name), { direction: "top", offset: [0, -8] });
        m.snotel = s;
        m.addTo(group);
        marks.set(s.triplet, m);
      });
    }
    unlisten = snotelListen(restyle);
    restyle();
    load();
  });
  group.on("remove", () => { unlisten?.(); unlisten = null; });
  map.on("zoomend", () => { if (map.hasLayer(group)) restyle(); });
  map.on("moveend", load);
  return group;
}
const snotelKeyHtml = () => `<b>SNOTEL snow water</b><span class="muted">% of normal for the date</span>
  <div class="snotel-key-row">${SNOTEL_BANDS.map(b => `<span><i style="background:${b.hex}"></i>${b.label}</span>`).join("")}
  <span><i style="background:${SNOTEL_NONE}"></i>No reading</span></div>`;

// ---------- Sun and shade, and sun hours (topoMap layers) ----------
// Where the sun reaches, with the shadows the terrain itself casts: a spot is in sun when it faces
// the sun and nothing between it and the sun stands higher than the line to the sun. Worked out
// in this browser from AWS's free elevation tiles (Mapzen's "terrarium" set, the 3D view's), at
// most zoom 12 (about 30 m here), with the tiles all around each square so shadows from ridges up
// to a tile away (7 km and more) are seen. Clear sky only, and bare ground: no clouds, no trees.
// "Sun and shade" shows one moment (a date and a time slider); "Sun hours" the hours of direct sun
// over a whole day (a date, stepped day by day), worked out every 15 minutes. The work runs in a
// few background threads (sunWorker), so the page stays smooth.
const TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
const SUN_DEM_Z = 12;
const demTiles = new Map(); // "z/x/y" -> promise of 256×256 heights (m), or null
function demTile(z, x, y) {
  const n = 2 ** z;
  if (y < 0 || y >= n) return Promise.resolve(null);
  const k = `${z}/${((x % n) + n) % n}/${y}`;
  if (!demTiles.has(k)) {
    if (demTiles.size > 300) demTiles.delete(demTiles.keys().next().value); // the oldest
    demTiles.set(k, fetch(`${TERRARIUM}/${k}.png`).then(r => (r.ok ? r.blob() : null)).then(b => b && createImageBitmap(b)).then(img => {
      if (!img) return null;
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) h[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
      return h;
    }).catch(() => { demTiles.delete(k); return null; }));
  }
  return demTiles.get(k);
}
// The 3×3 tiles around one, as one 768×768 grid
async function demMosaic(z, cx, cy) {
  const tiles = await Promise.all([-1, 0, 1].flatMap(dy => [-1, 0, 1].map(dx => demTile(z, cx + dx, cy + dy))));
  const W = 768, out = new Float32Array(W * W);
  tiles.forEach((t, i) => {
    if (!t) return;
    const ox = (i % 3) * 256, oy = Math.floor(i / 3) * 256;
    for (let r = 0; r < 256; r++) out.set(t.subarray(r * 256, r * 256 + 256), (oy + r) * W + ox);
  });
  return out;
}
// Where the sun is: azimuth (degrees clockwise from north) and height above the horizon (degrees),
// at a time (ms) and place (the usual low-precision solar formulas, good to a fraction of a degree)
function sunAt(ms, lat, lon) {
  const rad = Math.PI / 180, d = ms / 864e5 - 0.5 + 2440588 - 2451545;
  const M = rad * (357.5291 + 0.98560028 * d);
  const L = M + rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + rad * 102.9372 + Math.PI;
  const e = rad * 23.4397, dec = Math.asin(Math.sin(e) * Math.sin(L)), ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
  const H = rad * (280.16 + 360.9856235 * d) + rad * lon - ra, phi = rad * lat;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) + Math.PI;
  return { az: az / rad, alt: alt / rad };
}
// The sun every `step` minutes of a day (from local midnight `day`) while it's up, each worth `step` minutes
function daySuns(day, lat, lon, step = 15) {
  const out = [];
  for (let m = step / 2; m < 1440; m += step) {
    const s = sunAt(day.getTime() + m * 60000, lat, lon);
    if (s.alt > 0.3) out.push({ ...s, m, w: step / 60 });
  }
  return out;
}
// The background thread: for each spot of a square, whether the sun reaches it (one sun, "sun":
// how squarely it faces the sun, 0–1, or −1 for shade) or for how many hours ("hours")
function sunWorker() {
  self.onmessage = ({ data: j }) => {
    const { dem, W, N, ox, oy, scale, mpp, suns, mode, id } = j;
    let top = -1e9;
    for (let k = 0; k < dem.length; k++) if (dem[k] > top) top = dem[k];
    const at = (x, y) => {
      x = Math.max(0, Math.min(W - 1.001, x)); y = Math.max(0, Math.min(W - 1.001, y));
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * W + x0;
      return (dem[i] * (1 - fx) + dem[i + 1] * fx) * (1 - fy) + (dem[i + W] * (1 - fx) + dem[i + W + 1] * fx) * fy;
    };
    const rays = suns.map(s => {
      const az = s.az * Math.PI / 180, alt = s.alt * Math.PI / 180;
      return { dx: Math.sin(az), dy: -Math.cos(az), rise: Math.tan(alt) * mpp, w: s.w ?? 1,
        e: Math.sin(az) * Math.cos(alt), n: Math.cos(az) * Math.cos(alt), u: Math.sin(alt) };
    });
    const vals = new Float32Array(N * N);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const x = ox + (c + 0.5) * scale, y = oy + (r + 0.5) * scale, h0 = at(x, y);
        // The ground's tilt, from the heights a grid step either side
        const ge = (at(x + 1, y) - at(x - 1, y)) / (2 * mpp), gs = (at(x, y + 1) - at(x, y - 1)) / (2 * mpp);
        const len = Math.sqrt(ge * ge + gs * gs + 1);
        let sum = 0, one = -1;
        for (const ray of rays) {
          const facing = (-ge * ray.e + gs * ray.n + ray.u) / len;
          if (facing <= 0) continue; // facing away
          // Toward the sun, a step at a time (longer steps further out), until the line to the sun
          // is higher than anything in the grid, or it leaves the grid
          let lit = true;
          for (let d = 1; ; d += d < 16 ? 1 : d * 0.06) {
            const above = h0 + d * ray.rise;
            if (above > top) break;
            const px = x + ray.dx * d, py = y + ray.dy * d;
            if (px < 0 || py < 0 || px > W - 1 || py > W - 1) break;
            if (at(px, py) > above + 1) { lit = false; break; }
          }
          if (lit) { sum += ray.w; one = facing; }
        }
        vals[r * N + c] = mode === "sun" ? one : sum;
      }
    }
    self.postMessage({ id, vals }, [vals.buffer]);
  };
}
let sunWorkers = null, sunJobId = 0;
function sunJob(msg) {
  sunWorkers ??= Array.from({ length: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)) }, () => {
    const w = new Worker(URL.createObjectURL(new Blob([`(${sunWorker})()`], { type: "text/javascript" })));
    w.pending = new Map();
    w.onmessage = e => { w.pending.get(e.data.id)?.(e.data.vals); w.pending.delete(e.data.id); };
    return w;
  });
  const id = ++sunJobId, w = sunWorkers.reduce((a, b) => (a.pending.size <= b.pending.size ? a : b));
  return new Promise(ok => { w.pending.set(id, ok); w.postMessage({ ...msg, id }, [msg.dem.buffer]); });
}
// The sun hours' colours, from none to the most the day allows
const SUN_RAMP = [[0, [27, 42, 107]], [0.25, [106, 61, 154]], [0.5, [217, 95, 95]], [0.75, [243, 156, 50]], [1, [255, 225, 77]]];
const sunRamp = t => {
  t = Math.max(0, Math.min(1, t));
  const i = SUN_RAMP.findIndex(([k]) => k >= t), [k1, c1] = SUN_RAMP[Math.max(1, i)], [k0, c0] = SUN_RAMP[Math.max(1, i) - 1];
  const f = (t - k0) / (k1 - k0 || 1);
  return c0.map((v, j) => Math.round(v + (c1[j] - v) * f));
};
const localDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dayInput = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const clockText = m => new Date(2000, 0, 1, 0, m).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// One of the two layers, mode "sun" or "hours", with its box above the layer switcher
// What the two sun layers show, shared by the 2D map and the 3D view: each one's day, and the
// time of day (minutes from midnight) for Sun and shade, starting now (to the nearest 15 minutes;
// kept within the day's sunlight by sunBox)
const nowMinute = () => Math.round((Date.now() - localDay().getTime()) / 60000 / 15) * 15;
const sunState = { sun: { day: localDay(), minute: nowMinute() }, hours: { day: localDay() } };
const SUN_N = { sun: 192, hours: 128 }; // spots across each square (sun hours is 40-odd suns a spot, so coarser)
const sunKept = new Map(); // sun hours already worked out, "date|z/x/y" -> values
const sunTileCentre = c => {
  const n = 2 ** c.z;
  return { lat: Math.atan(Math.sinh(Math.PI * (1 - (2 * (c.y + 0.5)) / n))) * 180 / Math.PI, lon: ((c.x + 0.5) / n) * 360 - 180 };
};
// The longest the sun can be up that day at a place, in whole hours: the top of the sun hours' colours
const sunDayHours = (day, lat, lon) => Math.max(1, Math.ceil(daySuns(day, lat, lon).length / 4));
// One square's values (see sunWorker) for a mode, day and time, or null if `wanted()` turned
// false before the work began (the time or date changed meanwhile)
async function sunTileValues(mode, day, minute, c, wanted = () => true) {
  const N = SUN_N[mode], k = mode === "hours" ? `${dayInput(day)}|${c.z}/${c.x}/${c.y}` : null;
  if (k && sunKept.has(k)) return sunKept.get(k);
  const { lat, lon } = sunTileCentre(c);
  const suns = mode === "sun" ? [sunAt(day.getTime() + minute * 60000, lat, lon)].filter(s => s.alt > 0) : daySuns(day, lat, lon);
  let vals;
  if (!suns.length) vals = new Float32Array(N * N).fill(mode === "sun" ? -1 : 0); // night
  else {
    const dz = Math.min(c.z, SUN_DEM_Z), f = 2 ** (c.z - dz), cx = Math.floor(c.x / f), cy = Math.floor(c.y / f);
    const dem = await demMosaic(dz, cx, cy);
    if (!wanted()) return null;
    vals = await sunJob({ dem, W: 768, N, mode, suns, ox: (c.x * 256) / f - (cx - 1) * 256, oy: (c.y * 256) / f - (cy - 1) * 256,
      scale: 256 / N / f, mpp: (40075016.686 * Math.cos(lat * Math.PI / 180)) / (256 * 2 ** dz) });
  }
  if (k) { sunKept.set(k, vals); if (sunKept.size > 400) sunKept.delete(sunKept.keys().next().value); }
  return vals;
}
// A square's values as colours on a canvas: Sun and shade yellow (brighter facing the sun more) or
// dark blue; sun hours along SUN_RAMP up to `most` hours
function sunPaint(canvas, mode, vals, most) {
  const N = SUN_N[mode], g = canvas.getContext("2d"), img = g.createImageData(N, N), px = img.data;
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i];
    if (mode === "sun") {
      if (v < 0) px.set([20, 30, 90, 190], i * 4);
      else px.set([255, 200, 40, Math.round(255 * (0.2 + 0.45 * v))], i * 4);
    } else px.set([...sunRamp(v / most), 255], i * 4);
  }
  g.putImageData(img, 0, 0);
}
// A sun layer's box, in `div`, for the place `centre` ({ lat, lng }): ‹ day ›, and the time slider
// (Sun and shade) or the colour scale (Sun hours). `changed("day" | "time")` follows each change;
// the caller fills .sun-here and .sun-busy.
function sunBox(div, mode, centre, changed) {
  const st = sunState[mode], suns = daySuns(st.day, centre.lat, centre.lng);
  // The slider runs from the first to the last quarter hour with the sun up; a time outside that
  // (opening the layer at night) moves to the nearest end of the day's sunlight
  const first = suns.length ? Math.ceil(suns[0].m / 15) * 15 : 0, last = suns.length ? Math.floor(suns.at(-1).m / 15) * 15 : 0;
  let note = "";
  if (mode === "sun" && suns.length) {
    if (st.minute < first || st.minute > last) note = st.day.getTime() === localDay().getTime() && st.minute === nowMinute() ? " (the sun's down now)" : "";
    st.minute = Math.max(first, Math.min(last, st.minute));
  }
  const sunText = () => {
    const s = sunAt(st.day.getTime() + st.minute * 60000, centre.lat, centre.lng);
    return `${clockText(st.minute)} · ${s.alt > 0 ? `sun ${Math.round(s.alt)}° up, from the ${COMPASS8[Math.round(s.az / 45) % 8]}` : "sun down"}`;
  };
  const most = sunDayHours(st.day, centre.lat, centre.lng);
  div.innerHTML = `<b>${mode === "sun" ? "Sun and shade" : "Sun hours"}</b>
    <div class="sat-row">
      <button type="button" class="sat-step" data-day="-1" aria-label="Day before">‹</button>
      <input type="date" class="sun-day" value="${dayInput(st.day)}" aria-label="Day">
      <button type="button" class="sat-step" data-day="1" aria-label="Day after">›</button>
    </div>
    ${mode === "sun" ? (suns.length ? `<input type="range" class="sun-time" min="${first}" max="${last}" step="15" value="${st.minute}" aria-label="Time of day">
      <div class="sun-now">${sunText()}${note}</div>` : '<div class="sun-now">No sun this day</div>')
      : `<div class="sun-ramp" style="background:linear-gradient(90deg,${SUN_RAMP.map(([k, rgb]) => `rgb(${rgb}) ${k * 100}%`).join(",")})"></div>
      <div class="sun-ramp-labels"><span>0 h</span><span>${most / 2} h</span><span>${most} h</span></div>`}
    <em class="slope-zoom sun-here"></em><em class="slope-zoom sun-busy"></em>`;
  div.querySelectorAll("[data-day]").forEach(b => b.onclick = e => {
    e.stopPropagation();
    st.day = new Date(st.day.getFullYear(), st.day.getMonth(), st.day.getDate() + Number(b.dataset.day));
    changed("day");
  });
  div.querySelector(".sun-day").onchange = e => {
    const [y, m, d] = e.target.value.split("-").map(Number);
    if (y) { st.day = new Date(y, m - 1, d); changed("day"); }
  };
  const slider = div.querySelector(".sun-time");
  if (slider) slider.oninput = () => {
    st.minute = Number(slider.value);
    div.querySelector(".sun-now").textContent = sunText();
    changed("time");
  };
}

function sunLayer(map, mode) {
  const N = SUN_N[mode], st = sunState[mode];
  let gen = 0, busy = 0;
  const values = new Map(); // "z/x/y" -> the square's values, for "here"
  const key = c => `${c.z}/${c.x}/${c.y}`;
  async function render(canvas, c) {
    const g = gen;
    busy++; drawBusy();
    const vals = await sunTileValues(mode, st.day, st.minute, c, () => g === gen);
    busy--; drawBusy();
    if (g !== gen || !vals) return; // the time or date changed meanwhile
    values.set(key(c), vals);
    sunPaint(canvas, mode, vals, dayHours());
    drawHere();
  }
  const layer = new (L.GridLayer.extend({
    createTile(c, done) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = N;
      render(canvas, c).finally(() => done(null, canvas));
      return canvas;
    },
  }))({ minZoom: 9, maxZoom: 17, opacity: mode === "sun" ? 0.6 : 0.62, attribution: "Terrain: Mapzen, AWS Open Data" });
  layer.on("tileunload", e => values.delete(key(e.coords)));
  // Everything showing worked out again, in place, for a new time or date; the box first (it keeps
  // the time within the day's sunlight), except while the time slider is being dragged
  const renderAll = () => {
    gen++;
    Object.values(layer._tiles || {}).forEach(t => render(t.el, t.coords));
  };
  const again = () => { drawBox(); renderAll(); };
  let soon = null;
  const renderSoon = () => { clearTimeout(soon); soon = setTimeout(renderAll, 120); };

  // The most hours of sun the day allows at the middle of the map (the top of the colours)
  const dayHours = () => { const c = map.getCenter(); return sunDayHours(st.day, c.lat, c.lng); };
  // The value under the pointer, or at the middle of the map
  let pointer = null;
  function valueAt(ll) {
    const z = Math.round(map.getZoom()), p = map.project(ll, z), tx = Math.floor(p.x / 256), ty = Math.floor(p.y / 256);
    const vals = values.get(`${z}/${tx}/${ty}`);
    if (!vals) return null;
    const c = Math.min(N - 1, Math.floor(((p.x - tx * 256) / 256) * N)), r = Math.min(N - 1, Math.floor(((p.y - ty * 256) / 256) * N));
    return vals[r * N + c];
  }
  function drawHere() {
    const el = div?.querySelector(".sun-here");
    if (!el) return;
    const v = map.getZoom() >= 9 ? valueAt(pointer ?? map.getCenter()) : null;
    const where = pointer ? "Here" : "Map centre";
    el.textContent = v == null ? (map.getZoom() < 9 ? "Zoom in to see it" : "") : mode === "sun"
      ? `${where}: ${v < 0 ? "shade" : "sun"}` : `${where}: ${v.toFixed(v < 10 ? 1 : 0)} h of sun`;
  }
  const drawBusy = () => { const el = div?.querySelector(".sun-busy"); if (el) el.textContent = busy ? "Working it out…" : ""; };

  const box = L.control({ position: "bottomleft" });
  let div = null;
  box.onAdd = () => {
    div = L.DomUtil.create("div", "slope-key sat-box sun-box");
    L.DomEvent.disableClickPropagation(div);
    L.DomEvent.disableScrollPropagation(div);
    drawBox();
    return div;
  };
  function drawBox() {
    if (!div) return;
    sunBox(div, mode, map.getCenter(), kind => (kind === "time" ? renderSoon() : again()));
    drawHere();
    drawBusy();
  }
  // Drawn again for a day or time picked elsewhere (the 3D view)
  layer.refresh = () => { if (map.hasLayer(layer)) again(); };
  const moved = () => { drawHere(); };
  const hover = e => { pointer = e.latlng; drawHere(); };
  const out = () => { pointer = null; drawHere(); };
  // The box decides the starting time (now, within the day's sunlight), then the squares are drawn for it
  layer.on("add", () => { box.addTo(map); renderAll(); map.on("moveend zoomend", moved); map.on("mousemove", hover); map.on("mouseout", out); });
  layer.on("remove", () => { gen++; box.remove(); div = null; map.off("moveend zoomend", moved); map.off("mousemove", hover); map.off("mouseout", out); });
  return layer;
}

// The small window for one spot: its position and height, then its Snow Summary
// On the Map tab's map, or another (`onMap`: the Ski Line Map's "Just forecast point"), kept clear
// of `topGap` pixels at the top (the Ski Line Map's logo)
async function openSpotForecast(latlng, onMap = map, topGap = 16) {
  const map = onMap;
  const id = `mapspot-${++mapPopupSeq}`;
  const lat = Number(latlng.lat.toFixed(4)), lon = Number(latlng.lng.toFixed(4));
  const gl = map === skiMap && skiGlMain(); // on the smooth Ski Line Map, its own window
  const width = Math.min(560, (gl ? ski3d.getContainer().clientWidth : map.getSize().x) - 70);
  const box = document.createElement("div");
  box.className = "map-spot";
  box.style.width = `${width}px`;
  box.innerHTML = `<div class="map-spot-head"><b>📍 ${lat.toFixed(4)}, ${lon.toFixed(4)}</b> <span class="muted small"></span></div>
    <div id="${id}-scroll" class="summary-scroll" tabindex="0" aria-label="Snow summary for this spot, scrolls sideways">
      <div id="${id}-inner" class="chart-wrap summary"><canvas id="chart-${id}"></canvas></div>
    </div>
    <p class="muted small map-spot-note">Loading the snow forecast for this spot…</p>
    <div class="map-spot-save"></div>`;
  let isOpen;
  if (gl) {
    skiGlPopup?.remove();
    const popup = skiGlPopup = new maplibregl.Popup({ maxWidth: `${width + 30}px`, className: "map-popup", focusAfterOpen: false })
      .setLngLat([latlng.lng, latlng.lat]).setDOMContent(box).addTo(ski3d);
    skiPopupOpen = true;
    popup.on("close", () => {
      if (skiGlPopup === popup) { skiGlPopup = null; skiPopupOpen = false; }
      if (charts[`chart-${id}`]) { charts[`chart-${id}`].destroy(); delete charts[`chart-${id}`]; } // its chart goes with it
    });
    isOpen = () => popup.isOpen();
    // The spot moved down, so the window above it has room under the page title
    ski3d.easeTo({ center: [latlng.lng, latlng.lat], offset: [0, ski3d.getContainer().clientHeight * 0.25], duration: 400 });
  } else {
    const popup = L.popup({ minWidth: width, maxWidth: width, autoPanPadding: [16, 16], autoPanPaddingTopLeft: [16, topGap], className: "map-popup" })
      .setLatLng(latlng).setContent(box);
    popup.chartId = id;
    popup.openOn(map);
    isOpen = () => map.hasLayer(popup);
  }
  const note = box.querySelector(".map-spot-note");
  try {
    const ft = await pointElevationFt(lat, lon);
    box.querySelector(".map-spot-head .muted").textContent = `${Math.round(ft).toLocaleString()} ft`;
    // The same three downloads Forecast Summaries makes for a resort, for this one spot
    const loc = pointLoc(lat, lon, ft);
    const [[fc], md, hist] = await Promise.all([
      getForecast([loc], true),
      apiJson(modelsUrl([loc]), { cache: "no-store" }).then(d => modelsWithRuns(loc, d)).catch(() => null), // GFS alone if it fails
      apiJson(historyUrl(loc), { cache: "no-store" }).then(rowsOf).catch(() => []),
    ]);
    if (!isOpen()) return; // closed while it loaded
    const rows = processForecast(fc);
    const series = modelSeries(rows, 0, md);
    summaryChart({ id, rows, history: hist, series });
    const ahead = averageSnow(rows, series).snow.reduce((a, v) => a + (v || 0), 0);
    note.innerHTML = `Next 16 days: <b class="snow-total">${r1(ahead)}"</b> · click here for the full forecast at this spot`;
    // No popup.update() here: it takes the window's contents out and puts them back, which resets
    // the chart's sideways scroll to four months ago. The window's width is fixed, so none is needed.
    // Clicking the window opens the full forecast; dragging the chart sideways does not count
    let scrolled = false;
    box.querySelector(".summary-scroll").addEventListener("scroll", () => { scrolled = true; });
    box.addEventListener("pointerdown", () => { scrolled = false; });
    box.addEventListener("click", () => {
      if (!scrolled) location.href = `?lat=${lat}&lon=${lon}&ft=${Math.round(ft)}`;
    });
    // No "Save to a list" while the saved-spot lists are off the menu (spotSaveButton puts it back);
    // from the Ski Line Map, saving to Forecast Points
    if (map === skiMap) forecastPointSave(box.querySelector(".map-spot-save"), lat, lon, ft);
    box.classList.add("ready");
  } catch (err) {
    console.warn("Spot forecast unavailable", err);
    note.textContent = "Couldn't load the forecast for this spot right now.";
  }
}

// ---------- Ski lines (in the Locations menu) ----------
// Named spots on their own map (the Ski Line Map), kept in this browser only (localStorage):
// [{ id, name, lat, lon, ft, aspect, slope, route, mainAt, extraAspects, extraBands, points }].
// The line's own lat/lon is its main point: where its marker sits and what its forecast is for.
// `route` is the rest of the line drawn on the map, in order along it, with the main point at
// position `mainAt` among them (0, the start, if missing; see skiPath). `points` are extra avalanche spots
// clicked on their own ({ lat, lon, ft, aspect, slope } each); the extras are other aspects
// ("north" …) and elevation bands ("upper" …) picked as chips. All of them count with the main
// spot's own aspect and band for the line's avalanche danger and PWL. When a spot is clicked, its height, the way its
// slope faces (aspect, degrees from north) and its steepness come from USGS 3DEP elevation data
// (about 10 m detail, US only). The Ski Lines page shows each line's Snow Summary, like a list
// page, and the avalanche forecast for the zone it is in, with the line's own aspect and
// elevation band outlined on the forecast.
const SKI_LINES_KEY = "wasatch-ski-lines-v1", SKI_MAP_VIEW_KEY = "wasatch-ski-map-view-v1";
const SKI_PAST_DAYS = 14; // how far back each line's Snow Summary scrolls
const USGS_ELEVATION = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/identify";
const COMPASS8 = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
let skiMap = null, skiMarkers = null, skiPopupOpen = false;
let routesLayer = null, routeEditingId = null; // the classic map's routes, and the route being changed (Routes section)
let skiPointPicker = null; // while a new line is collecting extra points, map clicks go here
let skiDraft = null, skiDraftChoose = null; // a new line's shape so far, and its main-point choosing, for the 3D view (newSkiLine)
let skiStopPicking = null; // ends that, for leaving the page mid-way
const skiData = new Map(); // line id -> forecast (see spotForecast) or { failed: true }
let skiUrls = []; // the downloads behind the page, for the refresh button

// Saved lines (with their links and tracks) live in localStorage under SKI_LINES_KEY, with the time
// of the last save under SKI_SAVED_AT_KEY. Every save is also copied into IndexedDB (SKI_LINES_COPY),
// and on load that copy puts the lines back if localStorage lost them or missed a later save. If
// localStorage refuses a save even after clearing room, the lines are kept in memory for this visit
// (skiLinesUnsaved), the copy still holds them, and a warning says so. Lines only go when removed.
const SKI_SAVED_AT_KEY = "wasatch-ski-lines-saved-v1", SKI_LINES_COPY = "keep:ski-lines";
let skiLinesUnsaved = null;
function loadSkiLines() {
  if (skiLinesUnsaved) return structuredClone(skiLinesUnsaved);
  try {
    const lines = JSON.parse(localStorage.getItem(SKI_LINES_KEY));
    return Array.isArray(lines) ? lines : [];
  } catch {
    return [];
  }
}
// Removed lines and photos (id -> when), so syncing removes them on the other devices too
const SKI_GONE_KEY = "wasatch-ski-gone-v1";
const loadGone = () => { try { return JSON.parse(localStorage.getItem(SKI_GONE_KEY)) || {}; } catch { return {}; } };
const saveGone = gone => { try { localStorage.setItem(SKI_GONE_KEY, JSON.stringify(gone)); } catch { /* not saved */ } };
function noteGone(ids) {
  const gone = loadGone(), now = Date.now();
  ids.forEach(id => { gone[id] = now; });
  saveGone(gone);
}
// Saves the lines; true when localStorage kept them. An edit (the default) stamps each changed or
// new line with `updated` and notes removed ones, which is how syncing decides between two devices'
// copies, then syncs; lines put back from a copy or from syncing itself are saved as they are.
function saveSkiLines(lines, edited = true) {
  if (edited) {
    const now = Date.now(), before = new Map(loadSkiLines().map(l => [l.id, l]));
    const plain = l => JSON.stringify({ ...l, updated: 0 });
    lines.forEach(l => {
      const was = before.get(l.id);
      if (was ? plain(was) !== plain(l) : !l.updated) l.updated = now; // a line from a backup keeps its time
    });
    noteGone([...before.keys()].filter(id => !lines.some(l => l.id === id)));
    skiSyncSoon();
  }
  const at = Date.now(), text = JSON.stringify(lines);
  cacheSet(SKI_LINES_COPY, { at, lines: JSON.parse(text) });
  const write = () => {
    localStorage.setItem(SKI_LINES_KEY, text);
    localStorage.setItem(SKI_SAVED_AT_KEY, String(at));
  };
  try {
    write();
  } catch {
    // Full: clear out what can be rebuilt (map views, downloads left by old versions) and try once
    // more. Only this site's own keys: other github.io pages of the same account share this storage.
    try {
      Object.keys(localStorage).filter(k => [MAP_VIEW_KEY, SKI_MAP_VIEW_KEY, LIST_OPEN_KEY].includes(k) ||
        k.startsWith("wasatch-run-v1:") || k.startsWith("wasatch-avy-v1:")).forEach(k => localStorage.removeItem(k));
      write();
    } catch {
      skiLinesUnsaved = JSON.parse(text);
      skiSaveWarning(true);
      return false;
    }
  }
  skiLinesUnsaved = null;
  skiSaveWarning(false);
  return true;
}
// A bar across the top of the page while saves are failing
function skiSaveWarning(show) {
  let bar = document.getElementById("save-warning");
  if (!show) { bar?.remove(); return; }
  if (bar) return;
  bar = document.createElement("p");
  bar.id = "save-warning";
  bar.className = "ml-banner save-warning";
  bar.innerHTML = `This browser wouldn't save your ski lines, so changes are only kept until this tab closes.
    Use <b>Back up</b> on the Ski Lines page to download a copy now.`;
  document.querySelector("main")?.prepend(bar) ?? document.body.prepend(bar);
}
// On load: puts the lines back from the IndexedDB copy when it is newer than localStorage's, then syncs
(async () => {
  const copy = await cacheGet(SKI_LINES_COPY);
  let savedAt = 0, hasLines = false;
  try {
    savedAt = Number(localStorage.getItem(SKI_SAVED_AT_KEY)) || 0;
    hasLines = localStorage.getItem(SKI_LINES_KEY) != null;
  } catch { /* storage blocked */ }
  if (!copy || !Array.isArray(copy.lines)) {
    if (hasLines) cacheSet(SKI_LINES_COPY, { at: savedAt, lines: loadSkiLines() }); // first visit with the copy
  } else if (!hasLines || copy.at > savedAt) {
    saveSkiLines(copy.lines, false);
    restoredSkiLines();
  }
})().finally(() => { drawSyncState(); skiSync(); });
// Redraws whatever shows the lines, after they were put back or synced. `photos` also redraws the
// line page's photos.
function restoredSkiLines(photos = false) {
  const lineId = new URLSearchParams(location.search).get("line");
  if (POINT && lineId && !LINE && loadSkiLines().some(l => l.id === lineId) && !skiLinesUnsaved) { location.reload(); return; }
  if (skiMap) drawSkiMarkers();
  if (!document.getElementById("view-skilines")?.hidden) renderSkiLines();
  if (LINE) {
    const links = document.getElementById("line-links-sec"), tracks = document.getElementById("line-tracks-sec");
    const notes = document.getElementById("line-notes-sec");
    if (notes && !notes.contains(document.activeElement)) drawLineNotes(notes); // not while typing in it
    if (links) drawLineLinks(links);
    if (tracks) drawLineTracks(tracks);
    const pics = document.getElementById("line-photos-sec");
    if (photos && pics) drawLinePhotos(pics);
  }
}

// ---------- Syncing between devices (a private GitHub repo) ----------
// With a repo and a token connected (on the Ski Lines page; kept in this browser only), the lines,
// with their links and tracks, go in SYNC_FILE in that repo, and photos in its photos/ folder as
// <photo id>.jpg. Each sync reads the file, merges it with this browser's lines (for a line on both,
// the later `updated` wins; anything in `gone` later than its last change is removed), saves the
// result here and writes it back if it changed. Every write is a commit, so the repo's history
// holds every version. It runs on load, a couple of seconds after each change, and on coming back
// to the tab. The token should be a fine-grained one for that repo only, with Contents read/write.
const SYNC_KEY = "wasatch-sync-v1", SYNC_FILE = "ski-lines.json", SYNC_DEFAULT_REPO = "jjpp97/Wasatch-Ski-Lines-Data";
const syncConfig = () => { try { const c = JSON.parse(localStorage.getItem(SYNC_KEY)); return c?.repo && c?.token ? c : null; } catch { return null; } };
let syncTimer = null, syncRunning = null, syncAgain = false, syncedAt = 0, syncProblem = "";

function skiSyncSoon(ms = 2000) {
  sbSyncSoon(ms); // the account too, when signed in (Accounts section)
  if (!syncConfig()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncTimer = null; skiSync(); }, ms);
}
// A change still waiting its couple of seconds goes now, when the page is left (switching apps,
// closing the tab, or opening another page of the site); whatever doesn't finish goes on the next visit
function skiSyncNow() {
  if (sbSyncTimer) { clearTimeout(sbSyncTimer); sbSyncTimer = null; sbSync(); }
  if (!syncTimer) return;
  clearTimeout(syncTimer);
  syncTimer = null;
  skiSync();
}
window.addEventListener("pagehide", skiSyncNow);
function skiSync() {
  if (!syncConfig()) return Promise.resolve();
  if (syncRunning) { syncAgain = true; return syncRunning; }
  syncRunning = (async () => {
    syncProblem = "";
    drawSyncState("Syncing…");
    try {
      let done = false;
      for (let tries = 0; tries < 4 && !done; tries++) done = await syncOnce(); // false: changed elsewhere meanwhile
      if (!done) throw new Error("Another device kept saving at the same time. It will try again shortly.");
      syncedAt = Date.now();
    } catch (err) {
      syncProblem = err.message || String(err);
      console.warn("Sync failed", err);
    } finally {
      syncRunning = null;
      drawSyncState();
      if (syncAgain) { syncAgain = false; skiSync(); }
    }
  })();
  return syncRunning;
}
// Syncs once; false when the file changed on GitHub between reading and writing it
async function syncOnce() {
  const file = await ghRead(SYNC_FILE);
  const remote = file ? JSON.parse(new TextDecoder().decode(file.bytes)) : {};
  const remoteLines = Array.isArray(remote.lines) ? remote.lines : [], remotePhotos = Array.isArray(remote.photos) ? remote.photos : [];
  const gone = loadGone();
  for (const [id, at] of Object.entries(remote.gone || {})) gone[id] = Math.max(gone[id] || 0, at);
  saveGone(gone);

  // Lines: the file's order, then any only here; the later version of each; none that were removed since
  const local = loadSkiLines(), localById = new Map(local.map(l => [l.id, l]));
  const lines = [...remoteLines.map(r => {
    const l = localById.get(r.id);
    return l && (l.updated || 0) > (r.updated || 0) ? l : r; // a tie goes to the file, so devices agree
  }), ...local.filter(l => !remoteLines.some(r => r.id === l.id))].filter(l => !(gone[l.id] != null && gone[l.id] >= (l.updated || 0)));
  const linesChanged = JSON.stringify(lines) !== JSON.stringify(local);
  if (linesChanged) {
    lines.forEach(l => { if (JSON.stringify(l) !== JSON.stringify(localById.get(l.id))) skiData.delete(l.id); }); // its forecast again
    saveSkiLines(lines, false);
  }
  // Area names (Aa): merged the same way as the lines
  const remoteNames = Array.isArray(remote.names) ? remote.names : [], localNames = loadMapNames();
  const localNameById = new Map(localNames.map(n => [n.id, n]));
  const names = [...remoteNames.map(r => {
    const n = localNameById.get(r.id);
    return n && (n.updated || 0) > (r.updated || 0) ? n : r;
  }), ...localNames.filter(n => !remoteNames.some(r => r.id === n.id))].filter(n => !(gone[n.id] != null && gone[n.id] >= (n.updated || 0)));
  if (JSON.stringify(names) !== JSON.stringify(localNames)) saveMapNames(names, false);
  // Routes: merged the same way
  const remoteRoutes = Array.isArray(remote.routes) ? remote.routes : [], localRoutes = loadRoutes();
  const localRouteById = new Map(localRoutes.map(r => [r.id, r]));
  const routes = [...remoteRoutes.map(r => {
    const mine = localRouteById.get(r.id);
    return mine && (mine.updated || 0) > (r.updated || 0) ? mine : r;
  }), ...localRoutes.filter(r => !remoteRoutes.some(x => x.id === r.id))].filter(r => !(gone[r.id] != null && gone[r.id] >= (r.updated || 0)));
  if (JSON.stringify(routes) !== JSON.stringify(localRoutes)) saveRoutes(routes, false);

  // Photos: upload new ones from here, download new ones from elsewhere, remove removed ones on both
  let localPhotos = [];
  try { localPhotos = await photoStore("readonly", s => s.getAll()); } catch { /* photos unavailable here */ }
  const lineIds = new Set(lines.map(l => l.id)), keep = p => lineIds.has(p.lineId) && !gone[p.id];
  let photosChanged = false;
  for (const p of localPhotos.filter(p => !keep(p))) { await photoStore("readwrite", s => s.delete(p.id)); photosChanged = true; }
  const listing = await gh("/contents/photos");
  if (!listing.ok && listing.status !== 404) throw await syncError(listing);
  const there = new Map(listing.ok ? (await listing.json()).map(f => [f.name, f.sha]) : []);
  const index = new Map();
  for (const p of localPhotos.filter(keep)) {
    if (!there.has(`${p.id}.jpg`)) await ghWrite(`photos/${p.id}.jpg`, new Uint8Array(await p.blob.arrayBuffer()), null, `Photo ${p.name}`);
    index.set(p.id, { id: p.id, lineId: p.lineId, name: p.name, added: p.added });
  }
  for (const p of remotePhotos.filter(p => keep(p) && !index.has(p.id))) {
    const f = await ghRead(`photos/${p.id}.jpg`);
    if (!f) continue; // its file is missing, so it drops off the list
    await photoStore("readwrite", s => s.put({ id: p.id, lineId: p.lineId, name: p.name, added: p.added, blob: new Blob([f.bytes], { type: "image/jpeg" }) }));
    index.set(p.id, p);
    photosChanged = true;
  }
  for (const [name, sha] of there) {
    if (gone[name.replace(/\.jpg$/, "")]) await gh(`/contents/photos/${name}`, { method: "DELETE", body: JSON.stringify({ message: "Remove photo", sha }) });
  }
  if (linesChanged || photosChanged) restoredSkiLines(photosChanged);

  // The file, written back when it differs
  const sorted = obj => Object.fromEntries(Object.entries(obj).sort(([a], [b]) => (a < b ? -1 : 1)));
  const doc = { version: 1, lines, names, routes, photos: [...index.values()].sort((a, b) => a.added - b.added || (a.id < b.id ? -1 : 1)), gone: sorted(gone) };
  const was = { version: 1, lines: remoteLines, names: remoteNames, routes: remoteRoutes, photos: remotePhotos, gone: sorted(remote.gone || {}) };
  if (file && JSON.stringify(doc) === JSON.stringify(was)) return true;
  return (await ghWrite(SYNC_FILE, new TextEncoder().encode(JSON.stringify(doc, null, 1)), file?.sha, "Ski lines updated")) != null;
}

// GitHub's API for the connected repo
function gh(path, opts = {}) {
  const { repo, token } = syncConfig();
  return fetch(`https://api.github.com/repos/${repo}${path}`, { cache: "no-store", ...opts,
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, ...(opts.body ? { "Content-Type": "application/json" } : {}) } });
}
async function syncError(res) {
  if (res.status === 401) return new Error("GitHub didn't accept the token. It may have expired: make a new one and connect again.");
  if (res.status === 404) return new Error("Couldn't find the repo. Check its name, and that the token was given access to it.");
  if (res.status === 403) return new Error("GitHub refused. The token needs Contents: Read and write on this repo (or GitHub is limiting requests; it will try again).");
  return new Error(`GitHub answered ${res.status}.`);
}
const toBase64 = bytes => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromBase64 = text => Uint8Array.from(atob((text || "").replace(/\s/g, "")), c => c.charCodeAt(0));
// A file in the repo as { sha, bytes }, or null if there isn't one. Files over 1 MB come by their blob.
async function ghRead(path) {
  const res = await gh(`/contents/${path}`);
  if (res.status === 404) return null;
  if (!res.ok) throw await syncError(res);
  const f = await res.json();
  let content = f.content;
  if (!content && f.size > 0) {
    const blob = await gh(`/git/blobs/${f.sha}`);
    if (!blob.ok) throw await syncError(blob);
    content = (await blob.json()).content;
  }
  return { sha: f.sha, bytes: fromBase64(content) };
}
// Writes a file (`sha`: the version being replaced, null for a new one). Returns its new sha, or null
// when GitHub has a different version (or, for a new file, already has one).
async function ghWrite(path, bytes, sha, message) {
  const res = await gh(`/contents/${path}`, { method: "PUT", body: JSON.stringify({ message, content: toBase64(bytes), ...(sha ? { sha } : {}) }) });
  if (res.status === 409 || res.status === 422) return null;
  if (!res.ok) throw await syncError(res);
  return (await res.json()).content.sha;
}

// The sync box on the Ski Lines page: connect (repo and token), or its state with Sync now and Disconnect
function drawSyncState(doing = "") {
  const state = document.getElementById("ski-sync-state"), body = document.getElementById("ski-sync-body");
  if (!state || !body) return;
  const c = syncConfig();
  const ago = syncedAt ? `synced ${new Date(syncedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "not synced yet";
  state.textContent = !c ? "Off: lines are in this browser only" : doing || (syncProblem ? "Not syncing, see below" : `On · ${ago}`);
  state.classList.toggle("sync-bad", !!(c && syncProblem && !doing));
  // The header's own Sync now, usable without opening the card
  const now = document.getElementById("ski-sync-now");
  if (now) {
    now.hidden = !c;
    now.disabled = !!doing;
    now.onclick = e => { e.preventDefault(); skiSync(); };
  }
  if (c) {
    if (body.dataset.mode === "on") { body.querySelector(".sync-problem").textContent = syncProblem; return; }
    body.dataset.mode = "on";
    body.innerHTML = `<p class="small">Lines, links, tracks and photos sync with <b>${escHtml(c.repo)}</b> on GitHub.
      Every change is kept in its history, so anything removed by mistake can be got back there.</p>
      <p class="small sync-problem sync-bad"></p>
      <button type="button" class="fav-btn" data-act="now">⟳ Sync now</button>
      <button type="button" class="fav-btn" data-act="off">Disconnect this browser</button>`;
    body.querySelector(".sync-problem").textContent = syncProblem;
    body.querySelector('[data-act="now"]').onclick = () => skiSync();
    body.querySelector('[data-act="off"]').onclick = () => {
      if (!confirm("Stop syncing in this browser? Your lines stay here and on GitHub.")) return;
      try { localStorage.removeItem(SYNC_KEY); } catch { /* storage blocked */ }
      syncedAt = 0; syncProblem = "";
      drawSyncState();
    };
    return;
  }
  if (body.dataset.mode === "off") return;
  body.dataset.mode = "off";
  body.innerHTML = `<ol class="small sync-steps">
      <li>On GitHub, make a new <b>private</b> repository (tick "Add a README").</li>
      <li>Settings → Developer settings → Personal access tokens → <b>Fine-grained tokens</b> → Generate new token.
        Repository access: <b>only that repository</b>. Permissions → <b>Contents: Read and write</b>.</li>
      <li>Paste the repo and the token here, on each device. The token is kept in this browser only.</li></ol>
    <form class="line-link-form sync-form">
      <input class="fav-name" name="repo" type="text" value="${SYNC_DEFAULT_REPO}" aria-label="Repository (owner/name)" autocomplete="off">
      <input class="fav-name" name="token" type="password" placeholder="github_pat_…" aria-label="Token" autocomplete="off">
      <button type="submit" class="fav-btn">Connect</button>
    </form>
    <p class="small sync-problem sync-bad"></p>`;
  const form = body.querySelector("form"), problem = body.querySelector(".sync-problem");
  form.onsubmit = async e => {
    e.preventDefault();
    const repo = form.repo.value.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\/+$/, ""), token = form.token.value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !token) { problem.textContent = "Enter the repo as owner/name, and the token."; return; }
    problem.textContent = "Checking…";
    try { localStorage.setItem(SYNC_KEY, JSON.stringify({ repo, token })); } catch { problem.textContent = "This browser wouldn't save the token."; return; }
    let msg = "";
    try {
      const res = await gh("");
      if (!res.ok) msg = (await syncError(res)).message;
      else if (!(await res.json()).private) msg = "That repo is public, so anyone could read your lines. Make it private (its Settings → Change visibility), then connect.";
    } catch {
      msg = "Couldn't reach GitHub. Check the connection and try again.";
    }
    if (msg) {
      try { localStorage.removeItem(SYNC_KEY); } catch { /* storage blocked */ }
      problem.textContent = msg;
      return;
    }
    drawSyncState();
    skiSync();
  };
}
// Picks up changes from the other devices on coming back to the tab, and sends any waiting on leaving it
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { skiSyncNow(); return; }
  if (syncConfig() && Date.now() - syncedAt > 30000) skiSync();
  if (sbUser && Date.now() - sbSyncedAt > 30000) sbSync();
});
// Asks the browser not to clear this site's storage on its own (to make room, or after a week
// unvisited in Safari). Browsers decide; most say yes for a site that's used often or installed.
navigator.storage?.persist?.().catch(() => {});

// ---------- Accounts (Supabase) ----------
// Signed in (the Your account card on the Ski Lines page, or Sign in in the menu), each person's ski
// lines (with their links and tracks), routes, area names and zones, and saved-spot lists (Forecast
// Points) are kept in their account, one row each in Supabase's user_items table (its rules let
// each person see only their own: scripts/supabase-setup.sql), and the same on every device they
// sign in on. Each sync fetches the rows changed since the last one, merges them as the GitHub sync
// does (the later `updated` wins; a removal later than the last change removes it), then sends
// what changed here. It runs on signing in, a couple of seconds after each change, on coming back
// to the tab and on leaving it. Photos stay on the device (and in the GitHub sync) for now.
// The sign-in code (supabase-js) is only downloaded for someone signing in, or signed in already.
// The key is Supabase's publishable one, made to be in a web page; the rules do the guarding.
const SB_URL = "https://xqzftwcyesyyzhqaswst.supabase.co", SB_KEY = "sb_publishable_1Dl5Z9V5rwjd0rBqpi-pRg_H9_plAT4";
const SB_LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js";
const SB_LIB_HASH = "sha384-8iyj9fdzaHyaEbnrpV+/XO7DfQDpyCLUCXjvf8ZUSCdo2V6Tl2aFEkgp+PKsaN+p"; // (pinned, checked against its hash)
const SB_SESSION_KEY = "sb-xqzftwcyesyyzhqaswst-auth-token"; // where supabase-js keeps the sign-in
const SB_STATE_KEY = "wasatch-account-v1"; // { owner: whose things are in this browser, pulled, sent: { id: its `updated` in the account } }
const SB_PAGE = 500, SB_BATCH = 40, SB_OVERLAP_MS = 60000; // rows per fetch and per send; a minute's overlap between fetches
// (var: skiSyncSoon may ask for a sync before this part of the file has run)
var sbFormMode = "in", sbFormEmail = "", sbRecovering = false; // the signed-out form showing, its email, and a reset link's new-password form
var sbClient = null, sbLoading = null, sbUser = null, sbSyncTimer = null, sbRunning = null, sbAgain = false, sbSyncedAt = 0, sbProblem = "";
const sbHasSession = () => { try { return !!localStorage.getItem(SB_SESSION_KEY); } catch { return false; } };
const sbState = () => { try { return JSON.parse(localStorage.getItem(SB_STATE_KEY)) || {}; } catch { return {}; } };
const sbSaveState = s => { try { localStorage.setItem(SB_STATE_KEY, JSON.stringify(s)); } catch { /* not saved */ } };
// What's kept, by the `kind` of its rows: how to read and save each (a save from the account doesn't re-stamp it)
const sbSavedLists = () => { try { const l = JSON.parse(localStorage.getItem(LISTS_KEY)); return Array.isArray(l) ? l : []; } catch { return []; } };
const SB_KINDS = {
  line: { load: () => loadSkiLines(), save: x => saveSkiLines(x, false) },
  route: { load: () => loadRoutes(), save: x => saveRoutes(x, false) },
  name: { load: () => loadMapNames(), save: x => saveMapNames(x, false) },
  list: { load: () => sbSavedLists(), save: x => saveLists(x, false) },
};

// Downloads supabase-js (once) and starts it; it then reports the sign-in it finds (onAuthStateChange)
function sbLoad() {
  return (sbLoading ??= new Promise((ok, fail) => {
    if (window.supabase?.createClient) { ok(); return; }
    const s = document.createElement("script");
    Object.assign(s, { src: SB_LIB, integrity: SB_LIB_HASH, crossOrigin: "anonymous", async: true });
    s.onload = ok;
    s.onerror = () => { s.remove(); fail(new Error("Couldn't load the sign-in. Check the connection and try again.")); };
    document.head.append(s);
  }).then(() => {
    sbClient = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    // (its own calls can't be made inside this listener, so the rest waits a moment)
    sbClient.auth.onAuthStateChange((event, session) => setTimeout(() => {
      if (event === "PASSWORD_RECOVERY") sbRecovering = true; // (from a reset email's link: its form, open)
      sbSignedIn(session?.user ?? null);
      if (event === "PASSWORD_RECOVERY") document.getElementById("account-open")?.click();
    }, 0));
    return sbClient;
  }).catch(err => { sbLoading = null; throw err; }));
}
// What's in this browser, in words ("3 ski lines and 1 route"), for the question on first signing in
function sbLocalText() {
  const n = { "ski line": loadSkiLines().length, route: loadRoutes().length, "area name": loadMapNames().length,
    "saved spot": sbSavedLists().reduce((s, l) => s + (l.spots?.length || 0), 0) };
  const parts = Object.entries(n).filter(([, c]) => c).map(([w, c]) => `${c} ${w}${c === 1 ? "" : "s"}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";
}
// Takes this browser's lines, routes, names and lists off it (signing out, or another account's left here)
function sbClearLocal() {
  saveSkiLines([], false);
  saveRoutes([], false);
  saveMapNames([], false);
  try { localStorage.removeItem(LISTS_KEY); localStorage.removeItem(OLD_FAV_KEY); } catch { /* storage blocked */ }
  saveGone({});
  skiData.clear();
  sbRedraw();
}
// Redraws what shows them after a sync changed them
function sbRedraw() {
  restoredSkiLines();
  renderListMenu();
  if (!document.getElementById("view-favorites")?.hidden) renderFavorites();
  if (!document.getElementById("view-routes")?.hidden) renderRoutes();
}
// Signed in (or out, or the page opened signed in). The first sign-in in a browser asks before
// adding what's already in it to the account; another account's things left in it are taken off first.
async function sbSignedIn(user) {
  const was = sbUser?.id;
  sbUser = user;
  if (!user) { sbAdmin = false; sbRecovering = false; }
  if (!user || was === user.id) { drawAccount(); return; } // signed out, or only the sign-in renewed
  const st = sbState();
  if (st.owner && st.owner !== user.id) sbClearLocal();
  else if (!st.owner) {
    const here = sbLocalText();
    if (here && !confirm(`Add the ${here} in this browser to your account (${user.email})?\n\nCancel signs you out again, leaving them here as they are.`)) {
      sbUser = null;
      await sbClient.auth.signOut({ scope: "local" }).catch(() => {});
      drawAccount();
      return;
    }
  }
  sbSaveState(st.owner === user.id ? st : { owner: user.id });
  sbAdmin = false;
  sbAddPending(); // a line waiting from "+ Add to my lines"
  drawAccount();
  sbSync();
  sbCheckAdmin().catch(err => console.warn("Admin check failed", err)); // (an admin's card gets Publish)
}
function sbSyncSoon(ms = 2000) {
  if (!sbUser) return;
  clearTimeout(sbSyncTimer);
  sbSyncTimer = setTimeout(() => { sbSyncTimer = null; sbSync(); }, ms);
}
function sbSync() {
  if (!sbUser || !sbClient) return Promise.resolve();
  if (sbRunning) { sbAgain = true; return sbRunning; }
  sbRunning = (async () => {
    sbProblem = "";
    drawAccount("Saving…");
    try {
      await sbSyncOnce();
      sbSyncedAt = Date.now();
    } catch (err) {
      const msg = err?.message || String(err);
      sbProblem = /fetch|network|load failed/i.test(msg) ? "Couldn't reach your account. It will try again." : msg;
      console.warn("Account sync failed", err);
    } finally {
      sbRunning = null;
      drawAccount();
      if (sbAgain) { sbAgain = false; sbSync(); }
    }
  })();
  return sbRunning;
}
async function sbSyncOnce() {
  const uid = sbUser.id, st = sbState();
  if (st.owner !== uid) return;
  const sent = st.sent || {};
  // 1. The rows changed in the account since the last look (all of them the first time)
  const since = st.pulled ? new Date(Date.parse(st.pulled) - SB_OVERLAP_MS).toISOString() : null;
  const rows = [];
  for (let from = 0; ; from += SB_PAGE) {
    let q = sbClient.from("user_items").select("id,kind,data,deleted,updated_ms,updated_at").order("updated_at").order("id").range(from, from + SB_PAGE - 1);
    if (since) q = q.gt("updated_at", since);
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...data);
    if (data.length < SB_PAGE) break;
  }
  // 2. Merged with what's here
  const gone = loadGone();
  rows.filter(r => r.deleted).forEach(r => {
    const at = Number(r.updated_ms) || 0;
    if ((gone[r.id] || 0) <= at) { gone[r.id] = at; sent[r.id] = `gone ${at}`; }
  });
  saveGone(gone);
  const isGone = x => gone[x.id] != null && gone[x.id] >= (x.updated || 0);
  let changed = false;
  for (const [kind, k] of Object.entries(SB_KINDS)) {
    const local = k.load(), byId = new Map(local.map(x => [x.id, x])), out = local.slice();
    let did = false;
    rows.filter(r => !r.deleted && r.kind === kind).forEach(({ data: r }) => {
      const mine = byId.get(r.id);
      if (!mine) { out.push(r); did = true; }
      else if ((r.updated || 0) > (mine.updated || 0)) { out[out.indexOf(mine)] = r; did = true; }
      if (!mine || (r.updated || 0) >= (mine.updated || 0)) sent[r.id] = r.updated || 0;
    });
    const kept = out.filter(x => !isGone(x));
    if (!did && kept.length === local.length) continue;
    if (kind === "line") kept.forEach(l => { if (JSON.stringify(l) !== JSON.stringify(byId.get(l.id))) skiData.delete(l.id); }); // its forecast again
    k.save(kept);
    changed = true;
  }
  if (changed) sbRedraw();
  // 3. What changed here goes to the account: changed or new things, and removals
  const up = [];
  for (const [kind, k] of Object.entries(SB_KINDS)) k.load().forEach(x => {
    if (!isGone(x) && (!(x.id in sent) || sent[x.id] !== (x.updated || 0))) up.push({ mark: x.updated || 0, row: { owner: uid, id: x.id, kind, data: x, deleted: false, updated_ms: x.updated || 0 } });
  });
  Object.entries(gone).forEach(([id, at]) => {
    if (sent[id] !== `gone ${at}`) up.push({ mark: `gone ${at}`, row: { owner: uid, id, kind: "gone", data: {}, deleted: true, updated_ms: at } });
  });
  for (let i = 0; i < up.length; i += SB_BATCH) {
    const batch = up.slice(i, i + SB_BATCH);
    const { error } = await sbClient.from("user_items").upsert(batch.map(b => b.row), { onConflict: "owner,id" });
    if (error) throw error;
    batch.forEach(b => { sent[b.row.id] = b.mark; });
    if (sbState().owner === uid) sbSaveState({ ...sbState(), sent }); // (kept as it goes, in case it's cut short)
  }
  if (sbState().owner !== uid) return; // signed out meanwhile
  const pulled = rows.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), st.pulled || "");
  sbSaveState({ owner: uid, pulled: pulled || null, sent });
}
async function sbSignOut() {
  if (!confirm("Sign out? Your ski lines, routes and forecast points stay in your account, and come off this browser until you sign in again.")) return;
  clearTimeout(sbSyncTimer);
  sbSyncTimer = null;
  await sbSync();
  if (sbProblem && !confirm(`Your latest changes couldn't be saved to your account (${sbProblem}).\n\nSign out anyway and lose them?`)) return;
  sbClearLocal();
  sbSaveState({});
  sbUser = null;
  sbAdmin = false;
  await sbClient?.auth.signOut({ scope: "local" }).catch(() => {});
  drawAccount();
}

// The Your account card on the Ski Lines page (signing in, creating an account, or the account's
// state with Save now and Sign out), and the menu's Sign in / Account button
function drawAccount(doing = "") {
  const menu = document.getElementById("account-open");
  if (menu) menu.textContent = sbUser ? "Account" : "Sign in";
  const state = document.getElementById("account-state"), body = document.getElementById("account-body");
  if (!state || !body) return;
  const at = sbSyncedAt ? `saved ${new Date(sbSyncedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "";
  state.textContent = !sbUser ? "Not signed in" : doing || (sbProblem ? "Not saving, see below" : `${sbUser.email}${at ? ` · ${at}` : ""}`);
  state.classList.toggle("sync-bad", !!(sbUser && sbProblem && !doing));
  // Back from a reset email's link (signed in by it): a new password, twice
  if (sbUser && sbRecovering) {
    if (body.dataset.mode === "reset") return;
    body.dataset.mode = "reset";
    body.innerHTML = `<p class="small">Set a new password for <b>${escHtml(sbUser.email)}</b>.</p>
      <form class="line-link-form account-form" novalidate>
        <input class="fav-name" name="password" type="password" placeholder="New password" aria-label="New password" autocomplete="new-password" minlength="6" required>
        <input class="fav-name" name="password2" type="password" placeholder="New password again" aria-label="New password again" autocomplete="new-password" minlength="6" required>
        <button type="submit" class="fav-btn ski-save">Save new password</button>
      </form>
      <p class="small account-note"></p>`;
    const form = body.querySelector("form"), note = body.querySelector(".account-note");
    form.onsubmit = async e => {
      e.preventDefault();
      note.classList.add("sync-bad");
      if (form.password.value.length < 6) { note.textContent = "The password needs at least 6 characters."; return; }
      if (form.password.value !== form.password2.value) { note.textContent = "The two passwords don't match. Type them again."; form.password2.value = ""; form.password2.focus(); return; }
      note.classList.remove("sync-bad");
      note.textContent = "Saving…";
      const { error } = await sbClient.auth.updateUser({ password: form.password.value });
      if (error) { note.classList.add("sync-bad"); note.textContent = error.message; return; }
      sbRecovering = false;
      drawAccount();
      body.insertAdjacentHTML("afterbegin", '<p class="small"><b>Your new password is saved.</b></p>');
    };
    return;
  }  if (sbUser) {
    if (body.dataset.mode !== `in ${sbUser.id} ${sbAdmin}`) {
      body.dataset.mode = `in ${sbUser.id} ${sbAdmin}`;
      body.innerHTML = `<p class="small">Signed in as <b>${escHtml(sbUser.email)}</b>. Your ski lines, routes, area names and
        forecast points are saved to your account, and show on any device you sign in on.</p>
        <p class="small sync-problem sync-bad"></p>
        <button type="button" class="fav-btn" data-act="now">⟳ Save now</button>
        <button type="button" class="fav-btn" data-act="out">Sign out</button>
        ${sbAdmin ? `<div class="account-admin"><p class="small"><b>Admin:</b> publish your ski lines and zones, so everyone sees them on the
          Ski Line Map, signed in or not. Only each line's drawn line, name, height, aspect and avalanche spots go: never its photos,
          links, notes or GPS tracks. Press it again after changes to update what's published.</p>
          <button type="button" class="fav-btn ski-save" data-act="pub">Publish my lines and zones</button>
          <p class="small pub-note"></p></div>` : ""}`;
      body.querySelector('[data-act="now"]').onclick = () => sbSync();
      const pub = body.querySelector('[data-act="pub"]');
      if (pub) pub.onclick = async () => { pub.disabled = true; try { await pubPublishAll(body.querySelector(".pub-note")); } finally { pub.disabled = false; } };
      body.querySelector('[data-act="out"]').onclick = () => sbSignOut();
    }
    body.querySelector(".sync-problem").textContent = sbProblem;
    return;
  }
  sbAuthForm(body);
}
// The signed-out form, in the Your account card or the pop-up window (sbAskToJoin): signing in, creating
// an account (the password twice, matching), or a reset link for a forgotten password
function sbAuthForm(body) {
  if (body.dataset.mode === `out ${sbFormMode}`) return;
  body.dataset.mode = `out ${sbFormMode}`;
  const creating = sbFormMode === "new", forgot = sbFormMode === "forgot";
  body.innerHTML = `<p class="small">${creating ? "Create an account to keep your ski lines, routes, area names and forecast points on every device you use."
      : forgot ? "Enter your account's email, and a link to set a new password is sent to it."
      : "Sign in to keep your ski lines, routes, area names and forecast points in your account, on every device you use."}</p>
    <form class="line-link-form account-form" novalidate>
      <input class="fav-name" name="email" type="email" placeholder="Email" aria-label="Email" autocomplete="email" required>
      ${forgot ? "" : `<input class="fav-name" name="password" type="password" placeholder="Password" aria-label="Password"
        autocomplete="${creating ? "new-password" : "current-password"}" minlength="6" required>`}
      ${creating ? `<input class="fav-name" name="password2" type="password" placeholder="Password again" aria-label="Password again" autocomplete="new-password" minlength="6" required>` : ""}
      <button type="submit" class="fav-btn ski-save">${creating ? "Create account" : forgot ? "Send the link" : "Sign in"}</button>
    </form>
    <p class="small account-links">${creating || forgot ? '<a href="#" data-to="in">Back to sign in</a>'
      : '<a href="#" data-to="new">Create an account</a> · <a href="#" data-to="forgot">Forgot password?</a>'}</p>
    <p class="small account-note"></p>`;
  const form = body.querySelector("form"), note = body.querySelector(".account-note");
  form.email.value = sbFormEmail;
  body.querySelectorAll("[data-to]").forEach(a => a.onclick = e => {
    e.preventDefault();
    sbFormEmail = form.email.value.trim(); // (kept for the other form)
    sbFormMode = a.dataset.to;
    sbAuthRedraw();
    body.querySelector("input")?.focus();
  });
  const bad = text => { note.classList.add("sync-bad"); note.textContent = text; };
  form.onsubmit = async e => {
    e.preventDefault();
    const email = form.email.value.trim(), password = form.password?.value ?? "";
    sbFormEmail = email;
    note.classList.remove("sync-bad");
    if (!/^\S+@\S+\.\S+$/.test(email)) { bad("Enter your email address."); form.email.focus(); return; }
    if (!forgot && password.length < 6) { bad("The password needs at least 6 characters."); form.password.focus(); return; }
    if (creating && password !== form.password2.value) { bad("The two passwords don't match. Type them again."); form.password2.value = ""; form.password2.focus(); return; }
    note.textContent = creating ? "Creating your account…" : forgot ? "Sending…" : "Signing in…";
    form.querySelectorAll("button").forEach(b => { b.disabled = true; });
    try {
      await sbLoad();
      const back = location.origin + location.pathname;
      if (creating) {
        const { data, error } = await sbClient.auth.signUp({ email, password, options: { emailRedirectTo: back } });
        if (error) throw error;
        sbPendingKeep = true; // (a line waiting to be added is added once they're in: sbAddPending)
        if (!data.session) note.textContent = `Almost done: open the email sent to ${email} (check its spam folder too) and press its link.`;
      } else if (forgot) {
        const { error } = await sbClient.auth.resetPasswordForEmail(email, { redirectTo: back });
        if (error) throw error;
        note.textContent = `If ${email} has an account, a link to set a new password is on its way (check the spam folder too).`;
      } else {
        const { error } = await sbClient.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      const msg = err?.message || String(err);
      bad(/invalid login/i.test(msg) ? "That email and password don't match an account."
        : /not confirmed/i.test(msg) ? "That account's email isn't confirmed yet: press the link in the email it was sent."
        : /rate limit|too many|seconds/i.test(msg) ? "Too many tries just now. Wait a minute and try again."
        : /fetch|network/i.test(msg) ? "Couldn't reach the sign-in. Check the connection and try again." : msg);
    } finally {
      form.querySelectorAll("button").forEach(b => { b.disabled = false; });
    }
  };
}
// The signed-out form again wherever it shows (after switching between signing in, creating an account and a reset link)
function sbAuthRedraw() {
  drawAccount();
  const dlg = document.getElementById("account-dialog");
  if (dlg?.open) sbAuthForm(dlg.querySelector(".account-dialog-body"));
}
// "+ Add to my lines" on a published line, pressed by someone not signed in: a window in the middle
// of the screen asking them to make an account (or sign in), which they fill in or close. The line
// waits (SB_PENDING_KEY) and is added once they're signed in, even after confirming their email
// from its link in another tab; closed without signing in or signing up, it's forgotten.
const SB_PENDING_KEY = "wasatch-pending-add-v1";
var sbPendingKeep = false;
function sbAskToJoin(line) {
  try { localStorage.setItem(SB_PENDING_KEY, line.id); } catch { /* not kept */ }
  sbPendingKeep = false;
  let dlg = document.getElementById("account-dialog");
  if (!dlg) {
    dlg = document.createElement("dialog");
    dlg.id = "account-dialog";
    dlg.className = "account-dialog";
    dlg.setAttribute("aria-labelledby", "account-dialog-title");
    dlg.innerHTML = `<button type="button" class="account-dialog-close" aria-label="Close" title="Close">×</button>
      <h2 id="account-dialog-title"></h2><p class="small muted account-dialog-why"></p><div class="account-dialog-body"></div>`;
    dlg.querySelector(".account-dialog-close").onclick = () => dlg.close();
    dlg.addEventListener("close", () => {
      if (!sbUser && !sbPendingKeep) { try { localStorage.removeItem(SB_PENDING_KEY); } catch { /* storage blocked */ } }
    });
    document.body.append(dlg);
  }
  dlg.querySelector("h2").textContent = "Make a free account";
  dlg.querySelector(".account-dialog-why").textContent = `To add "${line.name}" to your own ski lines, make an account (or sign in). Your lines are then kept on every device you use.`;
  sbFormMode = "new";
  const body = dlg.querySelector(".account-dialog-body");
  body.dataset.mode = "";
  sbAuthForm(body);
  dlg.showModal();
  body.querySelector("input")?.focus();
}
// Signed in: the line that was waiting goes into their lines, and the window closes
function sbAddPending() {
  document.getElementById("account-dialog")?.close();
  let id = null;
  try { id = localStorage.getItem(SB_PENDING_KEY); localStorage.removeItem(SB_PENDING_KEY); } catch { /* storage blocked */ }
  const line = id && pubData().lines.find(l => l.id === id);
  if (!line || loadSkiLines().some(l => l.id === id)) return;
  saveSkiLines([...loadSkiLines(), pubLine(line)]);
  if (skiMap) { drawSkiMarkers(); skiOpeners.get(id)?.(); }
}// The menu's Sign in / Account: the Ski Lines page, with the card open
document.getElementById("account-open")?.addEventListener("click", () => {
  document.querySelector('.tab[data-view="skilines"]')?.click();
  const card = document.getElementById("ski-account");
  if (card) { card.open = true; card.scrollIntoView({ block: "start" }); card.querySelector("input")?.focus({ preventScroll: true }); }
});
// On load: starts supabase-js for someone already signed in, or coming back from an email's link
(() => {
  let signedIn = false;
  try { signedIn = !!localStorage.getItem(SB_SESSION_KEY); } catch { /* storage blocked */ }
  if (signedIn || /access_token=|error_description=/.test(location.hash) || /[?&]code=/.test(location.search)) sbLoad().catch(err => console.warn(err));
  drawAccount();
})();

// ---------- Published lines and zones ----------
// Ski lines and zones an admin has published (the Publish button in their Your account card),
// shown on everyone's Ski Line Map, signed in or not, alongside their own: in Supabase's
// published_lines and published_zones tables, which anyone may read and only admins change
// (scripts/supabase-setup.sql). A published line keeps only how it's drawn, its name, its terrain
// and its avalanche spots (pubLine): never its photos, links, notes, GPS tracks or marks. It can't
// be changed or removed from the map; "+ Add to my lines" copies it into the person's own (same
// id, so their copy shows in its place, as an admin's own lines do over their published copies).
// They're read with plain requests (no sign-in code) and kept in localStorage (PUB_KEY), so they
// show at once on the next visit, with Supabase away, and on a published line's own page.
const PUB_KEY = "wasatch-published-v1", PUB_PAGE = 1000, PUB_EVERY_MS = 10 * 60000;
const PUB_LINE_KEEP = ["id", "name", "lat", "lon", "ft", "aspect", "slope", "route", "mainAt", "points", "updated"];
const pubLine = l => Object.fromEntries(PUB_LINE_KEEP.filter(k => l[k] !== undefined).map(k => [k, l[k]]));
const pubZone = ({ drawing, pub, ...z }) => z;
var pubNow = null, pubAt = 0; // (var: the map may ask before this part of the file has run)
function pubData() {
  if (pubNow) return pubNow;
  try { const c = JSON.parse(localStorage.getItem(PUB_KEY)); if (Array.isArray(c?.lines) && Array.isArray(c?.zones)) return (pubNow = c); } catch { /* none kept */ }
  return (pubNow = { lines: [], zones: [] });
}
// The lines to draw: the person's own, then the published ones they don't have themselves (`pub`)
function skiLinesShown() {
  const own = loadSkiLines(), ids = new Set(own.map(l => l.id));
  return [...own, ...pubData().lines.filter(l => !ids.has(l.id)).map(l => ({ ...l, pub: true }))];
}
async function pubFetch(table) {
  const out = [];
  for (let from = 0; ; from += PUB_PAGE) {
    const res = await fetch(`${SB_URL}/rest/v1/${table}?select=id,data&deleted=eq.false&order=id&limit=${PUB_PAGE}&offset=${from}`,
      { headers: { apikey: SB_KEY }, cache: "no-store" });
    if (!res.ok) throw new Error(`${table}: HTTP ${res.status}`);
    const rows = await res.json();
    out.push(...rows.map(r => r.data).filter(d => d?.id));
    if (rows.length < PUB_PAGE) return out;
  }
}
// Fetches them again, and redraws the maps if they changed
async function pubRefresh() {
  pubAt = Date.now();
  let lines, zones;
  try { [lines, zones] = await Promise.all([pubFetch("published_lines"), pubFetch("published_zones")]); }
  catch (err) { console.warn("Published lines unavailable", err); return; }
  const was = pubData();
  if (JSON.stringify({ lines, zones }) === JSON.stringify({ lines: was.lines, zones: was.zones })) return;
  pubNow = { lines, zones };
  try { localStorage.setItem(PUB_KEY, JSON.stringify({ at: Date.now(), lines, zones })); } catch { /* shown this visit only */ }
  if (skiMap) drawSkiMarkers();
  redrawMapNames();
}
setTimeout(pubRefresh, 0);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - pubAt > PUB_EVERY_MS) pubRefresh(); });
// Whether the signed-in person is an admin (their profile's is_admin, which only they can read)
async function sbCheckAdmin() {
  const uid = sbUser?.id;
  const { data, error } = await sbClient.from("profiles").select("is_admin").eq("id", uid).maybeSingle();
  if (error) throw error;
  if (sbUser?.id === uid) { sbAdmin = !!data?.is_admin; drawAccount(); }
}
var sbAdmin = false;
// Publish (admins): everything published becomes the admin's lines and zones as they are now:
// each one added or brought up to date, and any published before that they no longer have taken off
async function pubPublishAll(note) {
  note.classList.remove("sync-bad");
  await sbSync();
  if (sbProblem) { note.classList.add("sync-bad"); note.textContent = `Your account isn't saving (${sbProblem}), so nothing was published.`; return; }
  const lines = loadSkiLines().map(pubLine), zones = loadMapNames().filter(isZone).map(pubZone);
  if (!confirm(`Publish your ${lines.length} ski line${lines.length === 1 ? "" : "s"} and ${zones.length} zone${zones.length === 1 ? "" : "s"} so anyone can see them, signed in or not?\n\n` +
    "Only each line's drawn line, name, height, aspect and avalanche spots are published: not its photos, links, notes or GPS tracks.\n\n" +
    "Anything published before that's no longer in your lines and zones comes off.")) return;
  note.textContent = "Publishing…";
  try {
    for (const [table, items] of [["published_lines", lines], ["published_zones", zones]]) {
      const had = [];
      for (let from = 0; ; from += PUB_PAGE) {
        const { data, error } = await sbClient.from(table).select("id").eq("deleted", false).order("id").range(from, from + PUB_PAGE - 1);
        if (error) throw error;
        had.push(...data.map(r => r.id));
        if (data.length < PUB_PAGE) break;
      }
      for (let i = 0; i < items.length; i += SB_BATCH) {
        const { error } = await sbClient.from(table).upsert(items.slice(i, i + SB_BATCH).map(x => ({ id: x.id, data: x, deleted: false })), { onConflict: "id" });
        if (error) throw error;
      }
      const keep = new Set(items.map(x => x.id)), off = had.filter(id => !keep.has(id));
      for (let i = 0; i < off.length; i += SB_BATCH) {
        const { error } = await sbClient.from(table).update({ deleted: true }).in("id", off.slice(i, i + SB_BATCH));
        if (error) throw error;
      }
    }
    note.textContent = `Published ${lines.length} ski line${lines.length === 1 ? "" : "s"} and ${zones.length} zone${zones.length === 1 ? "" : "s"}. ` +
      "After changing your lines or zones, press Publish again to update what everyone sees.";
    pubRefresh();
  } catch (err) {
    note.classList.add("sync-bad");
    const msg = err?.message || String(err);
    note.textContent = /row-level security|permission/i.test(msg) ? "Supabase refused: this account isn't an admin." : `Publishing failed: ${msg}`;
  }
}
const aspect8 = deg => (deg == null ? null : COMPASS8[Math.round(deg / 45) % 8]);
const skiTerrainText = l => [
  l.ft ? `${Math.round(l.ft).toLocaleString()} ft` : null,
  l.aspect != null ? `${aspect8(l.aspect)}-facing (${Math.round(l.aspect)}°)` : "flat or unknown aspect",
  l.slope != null ? `${Math.round(l.slope)}° slope` : null,
].filter(Boolean).join(" · ");

// The line's height, aspect and steepness for its page: where a line was drawn, its height runs
// from the lowest to the highest of its points (the main point and the drawn line's, not the
// avalanche spots), with the main point's own height after it
function lineHeightText(l) {
  const heights = [l.ft, ...(l.route || []).map(p => p.ft)].filter(h => h != null);
  if (!l.route?.length || heights.length < 2) return skiTerrainText(l);
  const lo = Math.min(...heights), hi = Math.max(...heights);
  return [`${lo.toLocaleString()}–${hi.toLocaleString()} ft${l.ft != null ? ` (main point ${Math.round(l.ft).toLocaleString()} ft)` : ""}`,
    skiTerrainText({ ...l, ft: null })].filter(Boolean).join(" · ");
}

// Height (ft), aspect and steepness (degrees) at one spot. Aspect is null on flat ground.
async function terrainAt(lat, lon) {
  const ask = rule => {
    const q = new URLSearchParams({ geometry: JSON.stringify({ x: lon, y: lat, spatialReference: { wkid: 4326 } }),
      geometryType: "esriGeometryPoint", returnGeometry: "false", f: "json" });
    if (rule) q.set("renderingRule", JSON.stringify({ rasterFunction: rule }));
    return fetch(`${USGS_ELEVATION}?${q}`).then(r => r.json()).then(j => parseFloat(j.value)).catch(() => NaN);
  };
  const [metres, aspect, slope] = await Promise.all([ask(null), ask("Aspect Degrees"), ask("Slope Degrees")]);
  const ft = Number.isFinite(metres) ? metres * 3.28084 : await pointElevationFt(lat, lon).catch(() => null);
  return { ft, aspect: Number.isFinite(aspect) && aspect >= 0 ? aspect : null, slope: Number.isFinite(slope) ? slope : null };
}

// The Ski Line Map fills the window (body.skimap-full in style.css), under the page title and menu:
// --map-top is where the title ends, so the map's controls start below it, and the back and
// refresh buttons sit beside the menu while it shows (back in the header row otherwise)
const skiMapTop = () => Math.round(document.querySelector(".masthead").getBoundingClientRect().bottom);
function skiMapFull(on) {
  document.body.classList.toggle("skimap-full", on);
  const row = document.querySelector(".global-row"), tools = document.getElementById("corner-tools");
  const buttons = [row.querySelector(".back") ?? tools.querySelector(".back"), document.getElementById("global-refresh")];
  if (on) tools.append(...buttons, document.getElementById("map-search")); // back, refresh, then search, just left of the menu
  else { row.prepend(...buttons); closeMapSearch(); }
  if (on) document.documentElement.style.setProperty("--map-top", `${skiMapTop() + 8}px`);
}
window.addEventListener("resize", () => {
  if (document.body.classList.contains("skimap-full")) document.documentElement.style.setProperty("--map-top", `${skiMapTop() + 8}px`);
});

function showSkiMap(on) {
  skiMapFull(on);
  if (!on) { setSkiAdding(false); showSki3d(false); skiStopPicking?.(); skiMap?.closePopup(); closeSkiSheet(); closeSkiPanel(); skiStopLocating?.(); return; }
  window.scrollTo(0, 0);
  if (skiMap) { skiMap.invalidateSize(); drawSkiMarkers(); openSkiGl(); return; }
  skiMap = topoMap("ski-map", SKI_MAP_VIEW_KEY, map => skiDotsControl().addTo(map));
  // A "Just forecast point" window on the smooth map closes with the 2D map's windows
  const closeLeafletPopup = skiMap.closePopup.bind(skiMap);
  skiMap.closePopup = (...args) => { skiGlPopup?.remove(); return closeLeafletPopup(...args); };
  skiClassicControl().addTo(skiMap);
  skiLocateControl().addTo(skiMap); // added last, so it sits above + and −
  skiImportControl().addTo(skiMap); // Import GPX files above that
  ski3dButton().addTo(skiMap); // and 3D above that
  skiAddControl().addTo(skiMap); // + (new line) above 3D
  skiNameControl().addTo(skiMap); // Aa (area name) above +
  // The compass on top (turning the map: see topoMap): drag it to turn, tap it for north up. Its
  // needle points north as the map turns. (The weekend dates go just above it.)
  if (skiMap._rotate && L.control.rotate) L.control.rotate({ position: "bottomleft", closeOnZeroBearing: false, visualizePitch: false }).addTo(skiMap);
  drawSkiLegend();
  skiMap.on("zoomend", fitSkiLabels);
  // Zone sunny days and Zone weekend: zones coming into view, and the markers' size for the zoom
  skiMap.on("moveend", drawZoneMarkers);
  skiMap.on("move moveend", skiOneDangerMoving); // one danger at the top, when every line in view shares it (every frame of a move)
  skiMap.on("zoomend", () => skiZoneMarks.forEach(redrawZoneMark));
  routesLayer = L.layerGroup().addTo(skiMap); // the saved routes, under the lines (drawRoutes)
  skiMarkers = L.layerGroup().addTo(skiMap);
  drawRoutes();
  skiMap.on("popupopen", () => { skiPopupOpen = true; });
  skiMap.on("popupclose", e => {
    skiPopupOpen = false;
    // A "Just forecast point" window's chart goes with it, as on the Map tab
    const id = `chart-${e.popup.chartId}`;
    if (e.popup.chartId && charts[id]) { charts[id].destroy(); delete charts[id]; }
  });
  // Held down on the map itself (not a marker, line, window or button): that spot's forecast (skiLongPress)
  skiLongPress(skiMap.getContainer(), e => (e.target.closest(".leaflet-marker-icon, .leaflet-popup, .leaflet-control, .leaflet-tooltip, .ski-panel, .ski-sheet, path.leaflet-interactive")
    ? null : skiMap.mouseEventToLatLng(e).wrap()));
  skiMap.on("click", e => {
    if (skiHeld()) return; // the click after a hold (skiLongPress)
    if (skiPointPicker) { skiPointPicker(e.latlng.wrap()); return; }
    if (skiPopupOpen) { closeSkiSheet(); skiMap.closePopup(); return; }
    if (skiPanelLine) { closeSkiPanel(); return; }
    // A new line only after + was pressed, so taps (and double-taps to zoom) just move about
    if (skiAdding) {
      const kind = skiAdding;
      setSkiAdding(false);
      skiAddAt(kind, e.latlng.wrap());
    }
  });
  drawSkiMarkers();
  openSkiGl();
}

// A saved line's details, in a panel down the right side of the map instead of a window over it.
// Opened from the Ski Lines page it moves the map so the line and its avalanche spots sit in the part
// left uncovered; clicked on the map, the map stays put.
const SKI_PANEL_W = 340;
let skiPanel = null, skiPanelLine = null, skiPanelExtras = null, skiPanelGl = [];
// The map moves onto the line (and stays there when the panel closes)
function openSkiPanel(l, box, extras) {
  if (!skiPanel) {
    skiPanel = document.createElement("div");
    skiPanel.className = "ski-panel";
    L.DomEvent.disableClickPropagation(skiPanel); // clicks and scrolling in the panel don't reach the map
    L.DomEvent.disableScrollPropagation(skiPanel);
    skiMap.getContainer().appendChild(skiPanel);
  }
  closeSkiPanel();
  skiPanelLine = l.id;
  skiPanelExtras = extras.addTo(skiMap);
  if (skiGlMain()) extras.eachLayer(m => skiPanelGl.push(glMarkerFromIcon(m.options.icon, m.getLatLng()))); // on the smooth map too
  skiPanel.replaceChildren(box);
  if (!box.querySelector(".ski-panel-close")) {
    box.insertAdjacentHTML("afterbegin", '<button type="button" class="ski-panel-close" aria-label="Close" title="Close">×</button>');
    box.querySelector(".ski-panel-close").onclick = closeSkiPanel;
  }
  skiPanel.hidden = false;
  // Everything of the line, kept clear of the panel on the right (and of the controls in the corners).
  // In 3D, the panel goes over the 3D view and the 3D view moves, keeping its tilt and turn.
  const where = L.latLngBounds([...skiPath(l), ...(l.points || []).map(p => [p.lat, p.lon])]);
  const host = skiOverlayHost();
  if (host !== skiMap.getContainer()) {
    host.appendChild(skiPanel);
    const w = host.clientWidth, panelW = Math.min(SKI_PANEL_W, w - 120), b = where.pad(0.15);
    ski3d.fitBounds([[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]], { padding: { top: 60 + skiMapTop(), left: 60, right: panelW + 40, bottom: 40 },
      maxZoom: 15, bearing: ski3d.getBearing(), pitch: ski3d.getPitch(), duration: 700 });
  } else {
    if (skiPanel.parentElement !== skiMap.getContainer()) skiMap.getContainer().appendChild(skiPanel);
    const panelW = Math.min(SKI_PANEL_W, skiMap.getSize().x - 120);
    skiMap.fitBounds(where.pad(0.15), { paddingTopLeft: [60, 60 + skiMapTop()], paddingBottomRight: [panelW + 40, 40], maxZoom: 16 });
  }
  fillSkiPopup(l, box);
}
function closeSkiPanel() {
  if (skiPanel) { skiPanel.hidden = true; skiPanel.replaceChildren(); }
  skiPanelExtras?.remove();
  skiPanelGl.forEach(m => m.remove());
  skiPanelGl = [];
  skiPanelLine = skiPanelExtras = null;
}

// A circle for a spot on the map, filled with the danger color, with a red slash where a
// persistent slab covers it; grey until the forecast has loaded
// The line markers' size on the Ski Line Map, a little smaller as the map zooms out. Markers with
// weather over the dot (`weather`: the line weather modes' lines, and the zone modes' zones) keep
// the smaller sizes; plain dots stay a bit bigger zoomed out.
const skiPinSize = (weather = LINE_STRIP_MODES.includes(skiDotMode)) => {
  const z = skiGlMain() ? ski3d.getZoom() + 1 : skiMap?.getZoom() ?? 14; // the smooth map's zoom is one less for the same view
  return weather ? (z >= 13 ? 16 : z >= 11 ? 15 : z >= 8 ? 13 : 11) : (z >= 13 ? 16 : z >= 11 ? 16 : z >= 8 ? 15 : 13);
};
const skiPinIcon = (size, level = null, pwl = false, color = null) => L.divIcon({
  className: "",
  html: `<div class="ski-pin${pwl ? " pwl" : ""}" style="width:${size}px;height:${size}px;background:${color ?? (level == null ? "#a3a5aa" : avyFill(level))}" aria-hidden="true"></div>`,
  iconSize: [size, size], iconAnchor: [size / 2, size / 2],
});

// What the line markers (and drawn lines) are coloured by, picked in the box above the map's layer
// switcher and kept in this browser: "avy", the line's avalanche danger with the red slash for a
// persistent weak layer; "skied", blue for lines marked skied and pink for the rest; or "weekend",
// the coming weekend's weather at the line (a symbol for each day, Saturday then Sunday) above its
// avalanche danger dot, the dot still on the line and the drawn line in its danger colour; or
// "nextsun", the next day (any day, from today on) that's sunny or partly cloudy at the line, its
// day and symbol over the danger dot (today's danger: avalanche forecasts only go a day ahead)
const SKI_DOTS_KEY = "wasatch-ski-dots-v1", SKIED_HEX = "#3b82f6", UNSKIED_HEX = "#ff5c9a";
const SKI_WX_MODES = ["weekend", "nextsun"]; // the line modes showing forecast days (skiLineDays)
// Line modes with something over the dot: those, and "laststorm", each line's last storm (its dates
// and snow at its main point, skiLineStorm)
const LINE_STRIP_MODES = [...SKI_WX_MODES, "laststorm"];
const ZONE_MODES = ["zone", "zoneweekend"]; // markers for the avalanche zones themselves (drawZoneMarkers)
// "lines": every line in one light blue (as FATMAP drew its routes), drawn lines thicker with the
// line's name along them and no dot; lines without a drawn line keep a dot, in the same blue
const SKI_LINE_BLUE = "#4cb8ff";
let skiDotMode = (() => { try { const m = localStorage.getItem(SKI_DOTS_KEY); return ["skied", "lines", ...ZONE_MODES, ...LINE_STRIP_MODES].includes(m) ? m : "avy"; } catch { return "avy"; } })();
// Whether a line's dot is left off in the mode in use (Ski lines: a drawn line carries its name instead)
const skiDotHidden = l => skiDotMode === "lines" && !!l.route?.length;
// A storm's dates as "12/15-12/16" (one day: "12/15")
const stormDates = s => { const md = k => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`; return s.from === s.to ? md(s.from) : `${md(s.from)}-${md(s.to)}`; };
const stormHtml = (text, inches, title) => `<span class="ski-storm" title="${escHtml(title)}"><b>${text}</b> ${inches}"</span>`;
const skiStorms = new Map(); // line id -> promise of its last storm (lineLastStorm), null for none
function skiLineStorm(l) {
  if (!skiStorms.has(l.id)) {
    skiStorms.set(l.id, new Promise(done => {
      skiWxQueue.push(async () => { try { done(lineLastStorm(await skiLineForecast(l))); } catch { done(null); } });
      skiWxNext();
    }));
  }
  return skiStorms.get(l.id);
}
const skiedHex = m => (m.skiSkied ? SKIED_HEX : UNSKIED_HEX);
// The days a weather mode shows for a line, from its forecast's days (lineDays): the weekend, or
// every sunny or partly cloudy day in the next 7 (today and the 6 after), or failing those the
// first one later in the forecast
const SUNNY = ["Sunny", "Partly cloudy"];
function skiWxPick(days, mode = skiDotMode) {
  if (mode === "nextsun" || mode === "zone") {
    const good = days.filter(x => SUNNY.includes(x.words)), week = good.filter(x => days.indexOf(x) < 7);
    return week.length ? week : good.slice(0, 1);
  }
  return days.filter(d => d.weekend);
}
// The weather over the danger dot; anchored at the dot's middle, as the plain dot is
function skiWxIcon(m, size) {
  const dot = skiPinIcon(size, m.skiLevel ?? null, m.skiPwl).options.html;
  if (skiDotMode === "laststorm") {
    const s = m.skiStorm, text = s ? stormDates(s) : "";
    const w = Math.max(size, s ? 30 + 6 * text.length : 24), h = size + 19;
    const strip = s === undefined ? '<span class="ski-wx-wait">…</span>' : !s ? `<span class="ski-wx-wait" title="No storm in the last ${SKI_PAST_DAYS} days">–</span>`
      : stormHtml(text, r1(s.inches), `Last storm: ${r1(s.inches)}" of snow${s.going ? ", still going" : ""} (model estimate)`);
    return L.divIcon({ className: "", html: `<div class="ski-wx" style="width:${w}px"><span class="ski-wx-days">${strip}</span>${dot}</div>`,
      iconSize: [w, h], iconAnchor: [w / 2, h - size / 2] });
  }
  const picked = m.skiDays ? skiWxPick(m.skiDays) : null, sun = skiDotMode === "nextsun";
  const w = Math.max(size, sun ? 8 + (picked?.length ? picked.reduce((a, d) => a + 22 + 6 * d.abbr.length, 0) : 20) : 34), h = size + 19;
  const syms = picked == null ? '<span class="ski-wx-wait">…</span>' : skiWxStrip(picked, sun);
  const area = m.skiWxArea > 1 ? ` title="${escHtml(`The forecast for the ${m.skiWxArea} lines within ${SKI_WX_AREA_MI} miles of each other here`)}"` : "";
  return L.divIcon({ className: "", html: `<div class="ski-wx" style="width:${w}px"><span class="ski-wx-days"${area}>${syms}</span>${dot}</div>`,
    iconSize: [w, h], iconAnchor: [w / 2, h - size / 2] });
}
// A line marker's icon, its drawn line's colour, and its condition for grouping, in the mode picked
// (skiOneHide: no dot, the danger shown once at the top instead; skiOneDanger)
const skiMarkIcon = (m, size) => (m.skiOneHide ? L.divIcon({ className: "", html: "", iconSize: [0, 0] })
  : skiDotMode === "skied" ? skiPinIcon(size, null, false, skiedHex(m))
  : skiDotMode === "lines" ? skiPinIcon(size, null, false, SKI_LINE_BLUE)
  : LINE_STRIP_MODES.includes(skiDotMode) && m.skiWxArea !== false ? skiWxIcon(m, size) : skiPinIcon(size, m.skiLevel ?? null, m.skiPwl));
// Line weekend and Line sunny days: lines within SKI_WX_AREA_MI of each other share one forecast,
// the one at the line in the middle of them (the least total distance to the rest), whose dot
// carries it; the others show plain danger dots and download nothing. Only lines on the map count.
// Each line joins the first area whose lines are all within reach of it, else starts its own.
// Returns line id -> the number of lines sharing its forecast (it shows it), or false (it doesn't).
const SKI_WX_AREA_MI = 3;
function skiWxAreas(lines) {
  const out = new Map();
  if (!SKI_WX_MODES.includes(skiDotMode)) return out;
  const reach = SKI_WX_AREA_MI * 1609.34, at = l => L.latLng(l.lat, l.lon), areas = [];
  lines.filter(l => skiPinShown(l) && !skiDotHidden(l)).sort((a, b) => b.lat - a.lat || a.lon - b.lon).forEach(l => {
    const area = areas.find(a => a.every(m => at(m).distanceTo(at(l)) <= reach));
    if (area) area.push(l); else areas.push([l]);
  });
  areas.forEach(a => {
    const total = l => a.reduce((s, m) => s + at(l).distanceTo(at(m)), 0);
    const mid = a.reduce((best, l) => (total(l) < total(best) ? l : best), a[0]);
    a.forEach(l => out.set(l.id, l === mid ? a.length : false));
  });
  return out;
}
const skiMarkHex = m => (skiDotMode === "skied" ? skiedHex(m) : skiDotMode === "lines" ? SKI_LINE_BLUE : avyHex(m.skiLevel));
// (In the weather modes the dots group by danger alone: the weather is shared out separately, see skiWxShare)
const skiCondOf = m => (skiDotMode === "skied" ? `skied|${!!m.skiSkied}` : skiDotMode === "lines" ? "lines" : m.skiCond ?? "");
// The weather shown for several lines at once: in Next sunny days, the days sunny or partly cloudy
// at half of them or more (failing any, the first line's); for the weekend, each day's most common symbol
function skiWxCombined(members) {
  const lists = members.map(m => (m.skiDays ? skiWxPick(m.skiDays) : [])).filter(l => l.length);
  if (!lists.length) return [];
  const byKey = new Map();
  lists.flat().forEach(d => { const e = byKey.get(d.key) ?? { d, n: 0, syms: new Map() }; e.n++; e.syms.set(d.sym, (e.syms.get(d.sym) ?? 0) + 1); byKey.set(d.key, e); });
  const entries = [...byKey.values()].sort((a, b) => a.d.key.localeCompare(b.d.key));
  if (skiDotMode === "nextsun") {
    const most = entries.filter(e => e.n * 2 >= lists.length).map(e => e.d); // of the lines carrying a forecast (skiWxAreas)
    return most.length ? most : lists[0];
  }
  return entries.map(e => ({ ...e.d, sym: [...e.syms].sort((a, b) => b[1] - a[1])[0][0] }));
}
// Zone sunny days: each avalanche zone's next sunny days (as Next sunny days picks them), for a spot
// well inside the zone (zoneInside) at its own height, over the zone's danger dot (today's overall
// danger, with the red slash for a persistent weak layer); Zone weekend: the same, with the
// weekend's weather (as Weekend weather shows it) instead. The lines show as plain danger dots.
// Only zones near the map's view are drawn and their forecasts asked for (a few at a time, kept).
let skiZoneLayer = null;
const skiZoneMarks = new Map(); // zone id -> { zone, marker, days, pwl }
const skiZoneDays = new Map();  // zone id -> promise of its days (lineDays)
const skiZoneFt = new Map();    // zone id -> the height (ft) its weather is for, once worked out
// Every zone's weather is for the same kind of place, near treeline: the middle of its center's
// "near treeline" (middle) band where the center gives the band's heights (avyBandHeights), else
// treeline's usual height in its state. The forecast is asked for at that height (Open-Meteo
// adjusts it from the ground's own), at the spot in the middle of the zone.
const TREELINE_FT = { UT: 9300, CO: 11500, WY: 9800, MT: 7500, ID: 8000, WA: 5500, OR: 6000, CA: 9500, NV: 9500,
  NM: 11500, AZ: 11000, AK: 2500, NH: 4500, ME: 3500, VT: 3500, NY: 4000, SD: 6500 };
// Zones whose center gives no band heights but whose ranges' treeline differs a lot from the
// state's: the Utah Avalanche Center's (approximate treeline in each range, by avalanche.org zone id)
const ZONE_TREELINE_FT = { 1736: 8800, 1737: 8800, 1738: 9300, 1739: 9300, 1740: 10500, 1741: 10000, 1742: 11000, 1743: 10000, 1744: 10500 };
async function zoneTreelineFt(zone) {
  if (skiZoneFt.has(zone.id)) return skiZoneFt.get(zone.id);
  const p = zone.properties, bands = await avyBandHeights(p.center_id, zone.id).catch(() => null);
  const ft = bands ? Math.round((bands.middleFrom + bands.upperFrom) / 2) : ZONE_TREELINE_FT[zone.id] ?? TREELINE_FT[p.state] ?? 9000;
  skiZoneFt.set(zone.id, ft);
  return ft;
}
// A zone's own page (see LINE): its forecasts near treeline and the zone's avalanche forecast. Zones
// that avalanche.org names only "CAIC zone" and the like are named by their center instead.
async function openZonePage(zone) {
  const [lat, lon] = zoneInside(zone), p = zone.properties;
  const ft = await zoneTreelineFt(zone);
  const name = /^\S+ zone$/i.test(p.name) && p.center ? `${p.center} zone` : p.name;
  location.href = `?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}${ft ? `&ft=${Math.round(ft)}` : ""}&zone=${encodeURIComponent(zone.id)}&zname=${encodeURIComponent(name)}`;
}
function zoneSpotDays(zone) {
  if (!skiZoneDays.has(zone.id)) {
    skiZoneDays.set(zone.id, new Promise(done => {
      (async () => {
        try {
          const [lat, lon] = zoneInside(zone);
          const ft = await zoneTreelineFt(zone);
          done(await mapSymbolDays({ lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)), ft })); // the light download, shared (mapSymbolDays)
        } catch { done([]); }
      })();
    }));
  }
  return skiZoneDays.get(zone.id);
}
function skiZoneIcon(z) {
  const size = skiPinSize(true), lvl = z.zone.properties.danger_level;
  const dot = skiPinIcon(size, lvl >= 1 ? lvl : null, !!z.pwl).options.html;
  // Zone sunny days: each day a column, its two-letter name over its symbol; Zone weekend: the symbols in a row
  const sun = skiDotMode === "zone", picked = z.days ? skiWxPick(z.days, skiDotMode) : null;
  const w = Math.max(size, sun ? 8 + 21 * Math.max(1, picked?.length ?? 1) : 34), h = size + (sun && picked?.length ? 27 : 19);
  const strip = picked == null ? '<span class="ski-wx-wait">…</span>' : !sun || !picked.length ? skiWxStrip(picked, false)
    : picked.map(d => `<span class="ski-wx-col" title="${escHtml(`${d.long}: ${d.words}`)}"><b>${d.short}</b>${d.sym}</span>`).join("");
  return L.divIcon({ className: "", iconSize: [w, h], iconAnchor: [w / 2, h - size / 2],
    html: `<div class="ski-wx ski-zone-mark" style="width:${w}px"><span class="ski-wx-days">${strip}</span>${dot}</div>` });
}
// A zone's marker drawn again (its days or slash came in, or the zoom changed its size), on both maps
function redrawZoneMark(z) {
  const icon = skiZoneIcon(z);
  z.marker.setIcon(icon);
  if (z.gl) glSetIcon(z.gl, icon);
}
async function drawZoneMarkers() {
  if (!skiMap) return;
  skiZoneLayer ??= L.layerGroup().addTo(skiMap);
  if (!ZONE_MODES.includes(skiDotMode)) { skiZoneLayer.clearLayers(); skiZoneMarks.forEach(z => z.gl?.remove()); skiZoneMarks.clear(); return; }
  skiZoneMarks.forEach(redrawZoneMark); // from one zone mode to the other
  let zones;
  try { zones = (await avyAllZones()).features.filter(z => z.geometry); } catch { return; }
  if (!ZONE_MODES.includes(skiDotMode)) return;
  // The part of the map in view: the smooth map's while it shows
  const gl = skiGlMain();
  const view = (gl ? skiGlBounds() : skiMap.getBounds()).pad(0.3), mid = gl ? L.latLng(ski3d.getCenter().lat, ski3d.getCenter().lng) : skiMap.getCenter();
  zones.map(zone => ({ zone, at: L.latLng(...zoneInside(zone)) })).filter(({ zone, at }) => view.contains(at) && !skiZoneMarks.has(zone.id))
    .sort((a, b) => mid.distanceTo(a.at) - mid.distanceTo(b.at))
    .forEach(({ zone, at }) => {
      const z = { zone, days: null, pwl: false };
      const title = `${zone.properties.name} · ${zone.properties.center}`;
      z.marker = L.marker(at, { icon: skiZoneIcon(z), keyboard: false, bubblingMouseEvents: false, zIndexOffset: 500 })
        .bindTooltip(escHtml(title), { direction: "top", offset: [0, -24] })
        .on("click", () => openZonePage(zone)) // the zone's own page
        .addTo(skiZoneLayer);
      if (gl) z.gl = glMarkerFromIcon(skiZoneIcon(z), at, () => openZonePage(zone), title);
      skiZoneMarks.set(zone.id, z);
      const redraw = () => { if (skiZoneMarks.get(zone.id) === z) redrawZoneMark(z); };
      zoneSpotDays(zone).then(days => { z.days = days; redraw(); });
      if (zone.properties.danger_level >= 1) zonePwl(zone).then(pwl => { z.pwl = !!pwl; redraw(); });
    });
}
// Line last storm, for several lines at once: the storm dates most of them share, with the snow
// as the range across those lines ("6.5-9"" or one number when they agree)
function skiStormCombined(members) {
  const storms = members.map(m => m.skiStorm).filter(Boolean);
  if (!storms.length) return '<span class="ski-wx-wait">–</span>';
  const byDates = new Map();
  storms.forEach(s => byDates.set(stormDates(s), [...(byDates.get(stormDates(s)) || []), s]));
  const [text, same] = [...byDates].sort((a, b) => b[1].length - a[1].length || b[0].localeCompare(a[0]))[0];
  const lo = r1(Math.min(...same.map(s => s.inches))), hi = r1(Math.max(...same.map(s => s.inches)));
  return stormHtml(text, lo === hi ? lo : `${lo}-${hi}`, `Last storm at ${same.length} of these lines (model estimate)`);
}
// The weather strips' HTML for a set of days, as on a marker
const skiWxStrip = (picked, sun) => (!picked.length ? '<span class="ski-wx-wait">–</span>'
  : picked.map(d => `<span title="${escHtml(`${d.long}: ${d.words}`)}">${sun ? `<b class="ski-wx-day">${d.abbr}</b>` : ""}${d.sym || "–"}</span>`).join(""));
// Zoomed out in a weather mode: lines in the same avalanche zone whose weather strips run into each
// other share one strip, a little above the highest of their dots, and their own strips hide. Their
// dots stay, each on its own line (grouped by danger as in Avalanche risk). Laid out with the markers.
let skiWxLabels = null;
function skiWxShare(pins) {
  skiWxLabels ??= L.layerGroup().addTo(skiMap);
  skiWxLabels.clearLayers();
  pins.forEach(m => m.getElement()?.classList.remove("ski-wx-off"));
  if (!LINE_STRIP_MODES.includes(skiDotMode)) return;
  const rects = pins.map(m => m.getElement()?.querySelector(".ski-wx-days")?.getBoundingClientRect());
  const hit = (a, b) => a && b && a.left < b.right + 2 && b.left < a.right + 2 && a.top < b.bottom + 2 && b.top < a.bottom + 2;
  // Groups of lines joined by strips that touch, zone by zone
  const parent = pins.map((_, i) => i), find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  pins.forEach((m, i) => pins.forEach((n, j) => { if (j > i && m.skiZone === n.skiZone && hit(rects[i], rects[j])) parent[find(i)] = find(j); }));
  const groups = new Map();
  pins.forEach((m, i) => { const r = find(i); groups.set(r, [...(groups.get(r) || []), m]); });
  const sun = skiDotMode === "nextsun", size = skiPinSize();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    members.forEach(m => m.getElement()?.classList.add("ski-wx-off"));
    const pts = members.map(m => skiMap.latLngToLayerPoint(m.skiHome));
    const x = pts.reduce((a, p) => a + p.x, 0) / pts.length, top = Math.min(...pts.map(p => p.y));
    const html = `<div class="ski-wx-group"><span class="ski-wx-days">${skiDotMode === "laststorm" ? skiStormCombined(members) : skiWxStrip(skiWxCombined(members), sun)}</span></div>`;
    L.marker(skiMap.layerPointToLatLng(L.point(x, top - size / 2 - 6)), {
      icon: L.divIcon({ className: "ski-wx-group-icon", html, iconSize: null, iconAnchor: [0, 0] }), interactive: false, keyboard: false, zIndexOffset: 1000,
    }).addTo(skiWxLabels);
  }
}

// Each forecast day's weather at a line, from its forecast (spotForecast): the daily forecast's
// symbol (dayWeather) from the day's snow and rain and its cloud in the daylight hours (8 am to
// 4 pm), the models' averages. `weekend` marks the coming Saturday and Sunday (only Sunday on a
// Sunday). Kept per line for the visit; a few lines are asked for at a time.
const skiWx = new Map(); // line id -> promise of [{ key, day, long, sym, words, weekend }]
let skiWxActive = 0;
const skiWxQueue = [];
function lineDays(rows, series) {
  const today = new Date(rows[0].time.slice(0, 10) + "T12:00"), dow = today.getDay();
  const sat = new Date(today);
  sat.setDate(today.getDate() + (dow === 0 ? -1 : 6 - dow));
  const sun = new Date(sat);
  sun.setDate(sat.getDate() + 1);
  const weekend = new Set((dow === 0 ? [sun] : [sat, sun]).map(dayInput));
  const avg = averageSnow(rows, series), drawn = series.filter(s => !s.snowOnly);
  const cloud = drawn.length > 1 ? averageAcross(drawn, "cloud") : rows.map(r => r.cloud);
  const days = new Map();
  rows.forEach((r, i) => {
    const k = r.time.slice(0, 10);
    if (!days.has(k)) days.set(k, { snow: 0, rain: 0, cloudSum: 0, n: 0 });
    const d = days.get(k);
    d.snow += avg.snow[i] || 0;
    d.rain += r.rain || 0;
    const hour = Number(r.time.slice(11, 13));
    if (hour >= 8 && hour <= 16 && cloud[i] != null) { d.cloudSum += cloud[i]; d.n++; }
  });
  const todayKey = dayInput(today);
  return [...days].filter(([, d]) => d.n).map(([k, d]) => {
    const date = new Date(k + "T12:00"), [sym, words] = dayWeather(d.snow, d.rain, d.cloudSum / d.n);
    return { key: k, day: k === todayKey ? "Today" : date.toLocaleDateString([], { weekday: "short" }),
      abbr: k === todayKey ? "Today" : ["Sun", "Mon", "Tues", "Wed", "Thurs", "Fri", "Sat"][date.getDay()],
      short: k === todayKey ? "Tdy" : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"][date.getDay()], // Zone sunny days
      long: k === todayKey ? "Today" : date.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }), sym, words, weekend: weekend.has(k) };
  });
}
function skiLineDays(l) {
  if (!skiWx.has(l.id)) {
    skiWx.set(l.id, new Promise(done => {
      const known = skiData.get(l.id); // already downloaded for Ski Lines
      if (known && !known.failed && known.rows) { done(lineDays(known.rows, known.series)); return; }
      (async () => {
        try { done(await mapSymbolDays({ ...l, ft: l.ft ?? await pointElevationFt(l.lat, l.lon) })); } catch { done([]); }
      })();
    }));
  }
  return skiWx.get(l.id);
}
function skiWxNext() {
  while (skiWxActive < 3 && skiWxQueue.length) {
    skiWxActive++;
    skiWxQueue.shift()().finally(() => { skiWxActive--; skiWxNext(); });
  }
}
// The map's weather symbols (Line weekend, Line sunny days, Zone sunny days, Zone weekend) need only
// what a day's symbol is made of (lineDays, dayWeather): the snow, rain and daylight cloud. So instead
// of a spot's full forecast (spotForecast: every variable, every model, the past months), each spot
// gets just those, and spots asked for close together share one download of each kind (Open-Meteo
// takes many spots in one request): the GFS + HRRR's precipitation, rain and the temperatures for
// the snow ratio (Kuchera), and the averaged models' snow water and cloud, with the GFS's and NBM's
// older runs blended in as everywhere (addOlderRuns; shared downloads too, keepOlderRuns), so a day's
// symbol is the same as on the line's own page. Clicking a line still loads its full forecast (skiLineForecast).
const SYMBOL_MAIN_VARS = ["precipitation", "rain", "showers", "cloud_cover", "temperature_2m",
  "temperature_700hPa", "temperature_650hPa", "temperature_600hPa", "temperature_550hPa", "temperature_500hPa"];
const SYMBOL_MODELS = MODELS.filter(m => !m.snowOnly).map(m => m.id); // the ones in the snow or cloud average
const SYMBOL_BATCH = 20, SYMBOL_WAIT_MS = 120;
let symbolBatch = null;
function mapSymbolDays(f) {
  return new Promise((ok, fail) => {
    if (!symbolBatch) { symbolBatch = []; setTimeout(runSymbolBatch, SYMBOL_WAIT_MS); }
    symbolBatch.push({ loc: pointLoc(f.lat, f.lon, f.ft), ok, fail });
    if (symbolBatch.length >= SYMBOL_BATCH) runSymbolBatch();
  });
}
async function runSymbolBatch() {
  const batch = symbolBatch;
  symbolBatch = null;
  if (!batch?.length) return;
  const locs = batch.map(b => b.loc);
  const url = more => "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({ ...pointParams(locs), forecast_days: 16,
    temperature_unit: "fahrenheit", precipitation_unit: "inch", ...more });
  try {
    await Promise.all(locs.map(l => knowSnowClimate(l.lat, l.lon)));
    const [, main, models] = await Promise.all([
      keepOlderRuns(locs), // the GFS's and NBM's older runs, shared too, for spots this browser doesn't keep them for yet
      // `current` only for the hour it is, where the forecast starts (processForecast)
      apiJson(url({ hourly: SYMBOL_MAIN_VARS.join(","), current: "temperature_2m", models: "ncep_gfs_seamless" }), { cache: "no-store" }),
      apiJson(url({ hourly: "snowfall_water_equivalent,cloud_cover", models: SYMBOL_MODELS.join(",") }), { cache: "no-store" }).catch(() => null), // GFS alone if it fails
    ]);
    const mains = [].concat(main), mds = models ? [].concat(models) : [];
    await Promise.all(batch.map(async (b, i) => {
      try {
        const rows = processForecast(mains[i]), md = mds[i] ? await withKeptRuns(b.loc, mds[i]) : null;
        b.ok(lineDays(rows, modelSeries(rows, 0, md ? [md] : null)));
      } catch (err) { b.fail(err); }
    }));
  } catch (err) { batch.forEach(b => b.fail(err)); }
}
// The older runs (olderRun) for several spots: one download per model and run for all the spots
// not kept yet, each spot's part kept as olderRun keeps it. A run that fails is left out of the blend.
async function keepOlderRuns(locs) {
  const runs = lagRuns();
  await Promise.all(LAG_MODELS.flatMap(model => runs.map(async run => {
    const kept = await Promise.all(locs.map(l => cacheGet(olderRunKey(l, model, run)).catch(() => null)));
    const need = locs.filter((_, i) => !kept[i]);
    if (!need.length) return;
    try {
      const res = await fetch("https://single-runs-api.open-meteo.com/v1/forecast?" + new URLSearchParams({
        ...pointParams(need), hourly: "snowfall_water_equivalent", models: model, run, forecast_days: 16, precipitation_unit: "inch" }));
      if (!res.ok) return;
      const all = [].concat(await res.json());
      await Promise.all(need.map((l, i) => {
        const h = all[i]?.hourly;
        return h ? cacheSet(olderRunKey(l, model, run), { t: h.time, v: h.snowfall_water_equivalent.map(x => (x == null ? null : Math.round(x * 1000) / 1000)) }) : null;
      }));
    } catch { /* left out of the blend */ }
  })));
}
// A model download with the older runs this browser keeps (olderRun, keepOlderRuns)
async function withKeptRuns(loc, d) {
  const runs = lagRuns(), lagged = {};
  let any = false;
  for (const m of LAG_MODELS) {
    const got = await Promise.all(runs.map(run => cacheGet(olderRunKey(loc, m, run)).catch(() => null)));
    if (got.some(Boolean)) any = true;
    lagged[m] = got.map(g => (g ? new Map(g.t.map((t, i) => [t, g.v[i]])) : null));
  }
  if (any) d.lagged = lagged;
  return d;
}
function setSkiDotMode(mode) {
  skiDotMode = mode;
  try { localStorage.setItem(SKI_DOTS_KEY, mode); } catch { /* this visit only */ }
  drawSkiLegend();
  drawSkiMarkers();
}
// The box (added between the layer switcher and + / −): the mode in use on two short lines;
// clicked, it lists both, and picking one switches to it and folds the list away
const SKI_DOT_MODES = { avy: "Avalanche<br>risk", lines: "Ski<br>lines", skied: "Skied /<br>not skied", weekend: "Line<br>weekend", nextsun: "Line<br>sunny days", laststorm: "Line<br>last storm", zone: "Zone<br>sunny days", zoneweekend: "Zone<br>weekend" };
function skiDotsControl() {
  const box = L.control({ position: "bottomleft" });
  box.onAdd = () => {
    const div = L.DomUtil.create("div", "ski-dots-box");
    const draw = (open = false) => {
      div.innerHTML = `<button type="button" class="ski-dots-now" aria-expanded="${open}" title="What the dots show">${SKI_DOT_MODES[skiDotMode]}<span class="caret" aria-hidden="true">▾</span></button>
        ${open ? `<div class="ski-dots-list">${Object.entries(SKI_DOT_MODES).map(([mode, label]) =>
          `<button type="button" data-mode="${mode}"${mode === skiDotMode ? ' class="on"' : ""}>${label}</button>`).join("")}</div>` : ""}`;
    };
    draw();
    div.addEventListener("click", e => {
      e.stopPropagation(); // redrawn below, so Leaflet would no longer see the click as inside the box
      const mode = e.target.closest("[data-mode]")?.dataset.mode;
      if (mode) { if (mode !== skiDotMode) setSkiDotMode(mode); draw(); return; }
      if (e.target.closest(".ski-dots-now")) draw(!div.querySelector(".ski-dots-list"));
    });
    L.DomEvent.disableClickPropagation(div);
    return div;
  };
  return box;
}
// The "where am I" button, above + and −: the first press follows the phone's GPS, a blue dot with a
// ring as wide as its accuracy, and moves the map there. Pressed again it brings the dot back into
// view if the map has been moved away, or stops. Leaving the map stops it too, to save battery.
let skiStopLocating = null;
const LOCATE_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/></svg>`;
function skiLocateControl() {
  const ctl = L.control({ position: "bottomleft" });
  ctl.onAdd = map => {
    const div = L.DomUtil.create("div", "leaflet-bar ski-locate");
    div.innerHTML = `<a href="#" role="button" title="Show where I am" aria-label="Show where I am" aria-pressed="false">${LOCATE_ICON}</a>`;
    const btn = div.firstChild;
    let watch = null, here = null, dot = null, ring = null;
    const state = s => { btn.className = s; btn.setAttribute("aria-pressed", String(s !== "")); };
    skiStopLocating = () => {
      if (watch != null) navigator.geolocation.clearWatch(watch);
      watch = null; here = null;
      dot?.remove(); ring?.remove(); dot = ring = null;
      state("");
    };
    const found = pos => {
      const first = !here;
      here = L.latLng(pos.coords.latitude, pos.coords.longitude);
      const acc = pos.coords.accuracy || 0;
      if (!dot) {
        ring = L.circle(here, { radius: acc, color: "#1a73e8", weight: 1, fillColor: "#1a73e8", fillOpacity: 0.12, interactive: false }).addTo(map);
        dot = L.circleMarker(here, { radius: 7, color: "#fff", weight: 2, fillColor: "#1a73e8", fillOpacity: 1, interactive: false }).addTo(map);
      } else { ring.setLatLng(here).setRadius(acc); dot.setLatLng(here); }
      state("on");
      if (first) map.setView(here, Math.max(map.getZoom(), 14));
    };
    const failed = err => {
      if (here && err.code !== 1) return; // a slow update once it's found; the dot stays where it last was
      skiStopLocating();
      alert(err.code === 1 ? "Location is blocked for this site. Allow it in your browser's or phone's settings, then try again."
        : "Couldn't get your location. Check that location (GPS) is on, and try again.");
    };
    btn.addEventListener("click", e => {
      e.preventDefault();
      e.stopPropagation(); // not a map click
      if (!navigator.geolocation) { alert("This browser can't share its location."); return; }
      if (watch == null) {
        state("finding");
        watch = navigator.geolocation.watchPosition(found, failed, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
      } else if (here && !map.getBounds().pad(-0.1).contains(here)) map.setView(here, Math.max(map.getZoom(), 14));
      else skiStopLocating();
    });
    L.DomEvent.disableClickPropagation(div);
    return div;
  };
  return ctl;
}
// The Ski Line Map in 3D: the 3D button (above the "where am I" one) lays a MapLibre map over the
// Leaflet one, at the same place, tilted, with the ground raised from AWS's free terrain tiles (the
// Mapzen "terrarium" set). It shows the same base map and layers as the 2D map, the lines draped
// on the ground and their markers and names, in the same colours. Drag to move, right-drag or two
// fingers to tilt and turn. Clicking a line or marker shows its name, with Details and "Open in 2D"
// (the 2D map there, with the line's panel open). Drawing and changing lines stay in 2D.
// MapLibre is only downloaded the first time 3D is opened.
const MAPLIBRE = "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl";
let ski3d = null, ski3dMarkers = [], ski3dTimer = null, maplibreLoading = null;
// (then maplibre-contour, for the vector Topo's contour lines: without it the map goes on without them)
const MAPLIBRE_CONTOUR = "https://unpkg.com/maplibre-contour@0.1.0/dist/index.min.js";
const loadMapLibre = () => maplibreLoading ??= new Promise((ok, fail) => {
  const css = Object.assign(document.createElement("link"), { rel: "stylesheet", href: `${MAPLIBRE}.css` });
  const contour = () => document.head.append(Object.assign(document.createElement("script"), { src: MAPLIBRE_CONTOUR, onload: ok, onerror: ok }));
  const js = Object.assign(document.createElement("script"), { src: `${MAPLIBRE}.js`, onload: contour,
    onerror: () => { maplibreLoading = null; js.remove(); fail(new Error("MapLibre didn't load")); } });
  document.head.append(css, js);
});
const CUBE_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/></svg>`;
// + above the 3D button: pressed, the next tap on the map starts a new line there (a hint says so,
// and pressing + again calls it off). Without it a tap only closes what's open, so double-tapping
// to zoom on a phone doesn't start lines.
const PLUS_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`;
let skiAdding = false; // false, or what the next tap adds: "line", "forecast" (a forecast point), "route", or "name" (an area name, Aa)
const SKI_ADD_KINDS = { line: ["Ski line", "the line starts"], forecast: ["Forecast point", "you want the forecast"], route: ["Route", "the route starts"] };
// What a tap on the map does once + and one of its choices were picked
// Pressed and held on the Ski Line Map (a finger or the mouse, kept still): the forecast for that
// exact spot, as + then Forecast point gives. `el` gets the presses; `at(e)` turns one into a latlng
// (or null where a press doesn't count: on a marker, a button, a window). The click that follows the
// hold is ignored (skiHeld), so it doesn't also close or open something. Not while drawing a line or route.
const SKI_HOLD_MS = 550, SKI_HOLD_SLOP_PX = 8;
let skiHeldAt = 0, skiHoldEat = false;
const skiHeld = () => skiHoldEat || Date.now() - skiHeldAt < 800; // (the click after a hold)
// The one click the browser sends on letting go after a hold is eaten before the maps see it, so the
// forecast window (which closes on a map click) stays open however long it was held
window.addEventListener("click", e => {
  if (!skiHoldEat) return;
  skiHoldEat = false;
  if (e.target.closest?.("#ski-map, #ski-map-3d")) { e.stopPropagation(); e.preventDefault(); }
}, true);
function skiLongPress(el, at) {
  let press = null;
  const cancel = () => { if (press) clearTimeout(press.timer); press = null; };
  el.addEventListener("pointerdown", e => {
    if (!press) skiHoldEat = false; // (a new press: no click came after the last hold)
    if (press) { cancel(); return; } // a second finger: a pinch, not a hold
    if (e.button !== 0 || !e.isPrimary || skiPointPicker) return;
    const ll = at(e);
    if (!ll) return;
    press = { x: e.clientX, y: e.clientY, ll, timer: setTimeout(() => {
      const { ll: here } = press;
      press = null;
      skiHeldAt = Date.now();
      skiHoldEat = true;
      if (skiAdding) setSkiAdding(false);
      navigator.vibrate?.(15); // (a little buzz on phones that have it)
      openSpotForecast(here, skiMap, skiMapTop() + 16);
    }, SKI_HOLD_MS) };
  });
  el.addEventListener("pointermove", e => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SKI_HOLD_SLOP_PX) cancel(); // dragging the map
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach(t => el.addEventListener(t, cancel));
  el.addEventListener("contextmenu", e => { if (press || skiHeld()) e.preventDefault(); }); // a phone's own long-press menu
}
// ---------- Map search ----------
// The magnifier by the menu on the Ski Line Map: type a name, and the map goes to it. It finds the
// person's own things first (ski lines, routes, zones and area names, at once, from this browser),
// then what's named on the map: USGS's place names (GNIS, the same service the peaks' names come
// from: summits, basins, canyons, ridges, passes, streams and forks, lakes, towns) around where the
// map is, and the names in the Topo's squares already loaded (trails, roads, ski areas and the like).
// A place is marked with a pin; pressed, the pin gives that spot's forecast.
const SEARCH_GNIS = "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer";
const SEARCH_GNIS_LAYERS = [5, 6, 7, 3]; // landforms, streams (at the mouth), other water, populated places
const SEARCH_REACH_DEG = 1.5; // how far around the middle of the map USGS's names are looked for
const SEARCH_MAX = 30;
// Each kind's dot: the + menu's blue for lines and the routes' purple (ROUTE_INK, set further down the file), greys for
// zones and names; the map's own names green
const SEARCH_KIND_INK = { "Ski line": "#2f7de1", Route: "#7b3fa0", Zone: "#7a7d85", "Area name": "#4a4d55" };
const GNIS_KIND = { Summit: "Peak", Valley: "Canyon", Gap: "Pass", Stream: "Stream", Lake: "Lake", Reservoir: "Lake", Basin: "Basin", Ridge: "Ridge",
  Flat: "Flat", Cliff: "Cliff", Spring: "Spring", Arch: "Arch", Bench: "Bench", Slope: "Slope", Populated: "Town", "Populated Place": "Town", Falls: "Falls" };
const OSM_SEARCH = [["mountain_peak", "Peak"], ["place", "Place"], ["water_name", "Water"], ["park", "Park"], ["transportation_name", "Trail or road"], ["poi", "Place"]];
var searchPanel = null, searchPin = null, searchSeq = 0; // (var: closeMapSearch may run before this line, as the map page is set up)
const searchMiddle = () => { const c = skiGlMain() ? ski3d.getCenter() : skiMap.getCenter(); return L.latLng(c.lat, c.lng); };
const searchNorm = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
// How well a name answers the words typed: 3 the whole name (or with "The" before it), 2 the start
// of any of its words ("pfeif": The Pfeifferhorn as much as Pfeiffer Canyon, then the nearer first),
// 1 anywhere, 0 not
function searchScore(name, q) {
  const n = searchNorm(name);
  if (!q || !n.includes(q)) return 0;
  return n === q || n === `the ${q}` ? 3 : n.split(/[\s\-/(]+/).some(w => w.startsWith(q)) || n.startsWith(q) ? 2 : 1;
}
// The person's own: ski lines, routes, zones and area names
function searchMine(q) {
  const out = [];
  skiLinesShown().forEach(l => out.push({ kind: "Ski line", name: l.name, lat: l.lat, lon: l.lon, mine: !l.pub, go: () => showSkiLineOnMap(l.id) })); // (published ones too)
  loadRoutes().filter(r => r.pts?.length > 1).forEach(r => out.push({ kind: "Route", name: r.name, lat: r.pts[0][0], lon: r.pts[0][1], mine: true,
    go: () => { if (r.shown === false) showRouteOnMap(r.id); else openRoutePanel(r.id); } }));
  [...loadMapNames(), ...allZones().filter(z => z.pub)].forEach(n => {
    if (isZone(n)) {
      const [lat, lon] = zoneCentre(n.ring), b = L.latLngBounds(n.ring);
      out.push({ kind: "Zone", name: (n.text || "").replace(/\n/g, " "), lat, lon, mine: true, go: () => searchFly(lat, lon, b) });
    } else out.push({ kind: "Area name", name: (n.text || "").replace(/\n/g, " "), lat: n.lat, lon: n.lon, mine: true, go: () => searchFly(n.lat, n.lon, null, n.text) });
  });
  return out.map(r => ({ ...r, score: searchScore(r.name, q) })).filter(r => r.score > 0);
}
// Names in the Topo's squares already loaded (the smooth map only)
function searchLoaded(q) {
  if (!skiGlMain() || !ski3d.getSource("osm")) return [];
  const out = [], seen = new Set();
  OSM_SEARCH.forEach(([layer, kind]) => {
    let feats = [];
    try { feats = ski3d.querySourceFeatures("osm", { sourceLayer: layer }); } catch { return; }
    feats.forEach(f => {
      const name = f.properties?.name_en || f.properties?.name, score = searchScore(name, q);
      if (!score) return;
      const g = f.geometry, c = g.type === "Point" ? g.coordinates : g.type === "LineString" ? g.coordinates[Math.floor(g.coordinates.length / 2)]
        : g.type === "MultiLineString" ? g.coordinates[0][Math.floor(g.coordinates[0].length / 2)] : g.type === "Polygon" ? g.coordinates[0][0] : null;
      if (!c) return;
      const key = `${searchNorm(name)}|${c[1].toFixed(2)}|${c[0].toFixed(2)}`; // (a name in several squares, once)
      if (seen.has(key)) return;
      seen.add(key);
      const k = layer === "transportation_name" ? (["path", "track"].includes(f.properties.class) ? "Trail" : "Road") : layer === "poi" && /ski|aerialway/.test(f.properties.class ?? "") ? "Ski area" : kind;
      out.push({ kind: k, name, lat: c[1], lon: c[0], score, go: () => searchFly(c[1], c[0], null, name) });
    });
  });
  // A road or trail in several squares comes once: the same name and kind within 3 km, the nearest kept
  const mid = searchMiddle(), kept = [];
  out.sort((a, b) => mid.distanceTo([a.lat, a.lon]) - mid.distanceTo([b.lat, b.lon])).forEach(r => {
    if (!kept.some(k => k.kind === r.kind && searchNorm(k.name) === searchNorm(r.name) && L.latLng(k.lat, k.lon).distanceTo([r.lat, r.lon]) < 3000)) kept.push(r);
  });
  return kept;
}
// USGS's names around the middle of the map, from the four GNIS layers at once
async function searchGnis(q) {
  const mid = searchMiddle(), r = SEARCH_REACH_DEG, like = q.replace(/'/g, "''").toUpperCase();
  const lists = await Promise.all(SEARCH_GNIS_LAYERS.map(id => {
    const p = new URLSearchParams({ where: `UPPER(gaz_name) LIKE '%${like}%'`, geometry: `${mid.lng - r * 1.3},${mid.lat - r},${mid.lng + r * 1.3},${mid.lat + r}`,
      geometryType: "esriGeometryEnvelope", inSR: 4326, outSR: 4326, outFields: "gaz_name,gaz_featureclass", returnGeometry: true, resultRecordCount: 25, f: "json" });
    return fetch(`${SEARCH_GNIS}/${id}/query?${p}`).then(res => res.json()).then(j => (j.features ?? []).map(f => {
      const pt = f.geometry?.points?.[0] ?? (f.geometry?.x != null ? [f.geometry.x, f.geometry.y] : null);
      if (!pt) return null;
      const name = f.attributes.gaz_name, cls = f.attributes.gaz_featureclass ?? "";
      return { kind: GNIS_KIND[cls] ?? cls, name, lat: pt[1], lon: pt[0], score: searchScore(name, searchNorm(q)), go: () => searchFly(pt[1], pt[0], null, name) };
    }).filter(Boolean)).catch(() => []);
  }));
  const seen = new Set(); // (a peak on a county line is listed once for each county)
  return lists.flat().filter(x => { const k = `${searchNorm(x.name)}|${x.lat.toFixed(3)}|${x.lon.toFixed(3)}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
// The map moved onto a result: a spot (with a pin there) or an outline's bounds
function searchFly(lat, lon, bounds = null, pinName = null) {
  searchPin?.remove();
  searchPin = null;
  const top = skiMapTop() + 50;
  if (skiGlMain()) {
    if (bounds) ski3d.fitBounds([[bounds.getWest(), bounds.getSouth()], [bounds.getEast(), bounds.getNorth()]], { padding: { top, left: 60, right: 60, bottom: 60 }, maxZoom: 15, duration: 900 });
    else ski3d.flyTo({ center: [lon, lat], zoom: Math.max(ski3d.getZoom(), 13), duration: 900 });
  } else if (bounds) skiMap.fitBounds(bounds.pad(0.2), { paddingTopLeft: [40, top], maxZoom: 16 });
  else skiMap.setView([lat, lon], Math.max(skiMap.getZoom(), 14));
  if (!pinName) return;
  const el = document.createElement("div");
  el.className = "search-pin";
  el.title = `${pinName}: press for the forecast here`;
  el.innerHTML = `<span>${escHtml(pinName)}</span><i></i>`;
  el.addEventListener("click", e => { e.stopPropagation(); openSpotForecast(L.latLng(lat, lon), skiMap, skiMapTop() + 16); });
  searchPin = skiGlMain()
    ? new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([lon, lat]).addTo(ski3d)
    : L.marker([lat, lon], { icon: L.divIcon({ className: "", html: el.outerHTML, iconSize: [0, 0], iconAnchor: [0, 0] }) })
      .on("click", () => openSpotForecast(L.latLng(lat, lon), skiMap, skiMapTop() + 16)).addTo(skiMap);
}
function closeMapSearch() {
  if (!searchPanel || searchPanel.hidden) return;
  searchPanel.hidden = true;
  document.getElementById("map-search")?.setAttribute("aria-expanded", "false");
}
function openMapSearch() {
  if (!searchPanel) {
    searchPanel = document.createElement("div");
    searchPanel.className = "map-search";
    searchPanel.hidden = true;
    searchPanel.innerHTML = `<input type="search" class="map-search-input" placeholder="Search the map" aria-label="Search the map" autocomplete="off" spellcheck="false">
      <div class="map-search-list" role="listbox" aria-label="Results"></div>`;
    document.body.appendChild(searchPanel);
    const input = searchPanel.querySelector("input"), list = searchPanel.querySelector(".map-search-list");
    let results = [], active = 0, timer = null;
    const pick = r => { if (!r) return; closeMapSearch(); r.go(); };
    const draw = (waiting = false) => {
      const q = searchNorm(input.value);
      if (q.length < 2) {
        list.innerHTML = '<p class="map-search-note">Your ski lines, routes, zones and area names, and peaks, canyons, lakes, trails and places on the map.</p>';
        return;
      }
      const mid = searchMiddle();
      const away = r => mid.distanceTo([r.lat, r.lon]);
      results.sort((a, b) => (b.mine - a.mine) || (b.score - a.score) || (away(a) - away(b)));
      results = results.slice(0, SEARCH_MAX);
      active = Math.min(active, Math.max(0, results.length - 1));
      const mi = m => (m < 1609 ? "here" : `${(m / 1609.34).toFixed(m < 16093 ? 1 : 0)} mi`);
      list.innerHTML = results.map((r, i) => `<button type="button" role="option" class="map-search-item${i === active ? " on" : ""}" data-i="${i}" aria-selected="${i === active}">
          <span class="map-search-dot" style="background:${SEARCH_KIND_INK[r.kind] ?? "#5e8a63"}"></span>
          <span class="map-search-name">${escHtml(r.name)}</span><span class="map-search-kind">${escHtml(r.kind)} · ${mi(away(r))}</span></button>`).join("") +
        (waiting ? '<p class="map-search-note">Searching the map…</p>' : results.length ? "" : '<p class="map-search-note">Nothing by that name near here.</p>');
    };
    list.addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) pick(results[Number(b.dataset.i)]); });
    input.addEventListener("input", () => {
      const q = searchNorm(input.value), seq = ++searchSeq;
      clearTimeout(timer);
      active = 0;
      if (q.length < 2) { results = []; draw(); return; }
      const near = [...searchMine(q), ...searchLoaded(q)];
      results = near;
      draw(true);
      timer = setTimeout(async () => {
        const far = await searchGnis(input.value.trim());
        if (seq !== searchSeq) return; // typed more meanwhile
        // A USGS name and a loaded square's for the same place (within 1 km): USGS's kept
        const loaded = near.filter(r => !r.mine && !far.some(g => searchNorm(g.name) === searchNorm(r.name) && L.latLng(g.lat, g.lon).distanceTo([r.lat, r.lon]) < 1000));
        results = [...near.filter(r => r.mine), ...far, ...loaded];
        draw();
      }, 250);
    });
    input.addEventListener("keydown", e => {
      if (e.key === "Escape") { closeMapSearch(); document.getElementById("map-search")?.focus(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, Math.min(results.length - 1, active + (e.key === "ArrowDown" ? 1 : -1))); draw(); }
      else if (e.key === "Enter") { e.preventDefault(); pick(results[active]); }
    });
    // A press anywhere else closes it
    document.addEventListener("pointerdown", e => { if (!searchPanel.hidden && !searchPanel.contains(e.target) && !e.target.closest("#map-search")) closeMapSearch(); }, true);
  }
  searchPanel.hidden = false;
  document.getElementById("map-search")?.setAttribute("aria-expanded", "true");
  const input = searchPanel.querySelector("input");
  input.focus();
  input.select();
  input.dispatchEvent(new Event("input")); // (the list for what's there already)
}
document.getElementById("map-search")?.addEventListener("click", () => (searchPanel && !searchPanel.hidden ? closeMapSearch() : openMapSearch()));
function skiAddAt(kind, ll) {
  if (kind === "name") editMapName(ll);
  else if (kind === "forecast") openSpotForecast(ll, skiMap, skiMapTop() + 16);
  else if (kind === "route") newRoute(ll); // the first point; then each tap adds the next (newRoute)
  else newSkiLine(ll);
}
// + opens a little menu beside it: Ski line, Forecast point or Route. Picking one, the next tap on the
// map is where it goes (a hint says so). Pressed while one's waiting, + calls it off.
function skiAddPress(holder) {
  document.querySelectorAll(".ski-add-menu").forEach(m => m.remove());
  if (skiAdding && skiAdding !== "name") { setSkiAdding(false); return; }
  skiStopPicking?.(); skiMap?.closePopup(); closeSkiSheet(); closeSkiPanel();
  setSkiAdding(false);
  const menu = document.createElement("div");
  menu.className = "ski-add-menu";
  menu.setAttribute("role", "menu");
  menu.innerHTML = `<span class="ski-add-menu-title">Add</span>` + Object.entries(SKI_ADD_KINDS).map(([kind, [label]]) =>
    `<button type="button" role="menuitem" data-kind="${kind}"><i class="ski-add-dot ski-add-${kind}"></i>${label}</button>`).join("");
  ["click", "dblclick", "mousedown", "touchstart", "pointerdown", "wheel"].forEach(t => menu.addEventListener(t, e => e.stopPropagation()));
  menu.onclick = e => {
    const kind = e.target.closest("[data-kind]")?.dataset.kind;
    if (!kind) return;
    menu.remove();
    setSkiAdding(true, kind);
  };
  holder.append(menu);
  // Closed by a tap anywhere else (or Escape)
  const away = e => { if (!menu.contains(e.target) && !holder.contains(e.target)) close(); };
  const esc = e => { if (e.key === "Escape") close(); };
  const close = () => { menu.remove(); document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc); };
  setTimeout(() => { document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", esc); });
}
function setSkiAdding(on, kind = "line") {
  skiAdding = on ? kind : false;
  document.querySelectorAll(".ski-add-btn a, .ski-add-3d button").forEach(b => b.setAttribute("aria-pressed", !!skiAdding && skiAdding !== "name"));
  document.querySelectorAll(".ski-name-btn a").forEach(b => b.setAttribute("aria-pressed", skiAdding === "name"));
  document.querySelectorAll(".ski-add-hint").forEach(h => h.remove());
  skiMap?.getContainer().classList.toggle("ski-adding", !!skiAdding);
  document.getElementById("ski-map-3d")?.classList.toggle("ski-adding", !!skiAdding);
  if (!skiAdding || !skiMap) return;
  const hint = document.createElement("div");
  hint.className = "ski-add-hint";
  hint.innerHTML = `Tap the map where ${skiAdding === "name" ? "the name goes" : SKI_ADD_KINDS[skiAdding]?.[1] ?? "the line starts"} <button type="button">Cancel</button>`;
  hint.querySelector("button").onclick = e => { e.stopPropagation(); setSkiAdding(false); };
  ["click", "dblclick", "mousedown", "touchstart", "pointerdown", "wheel"].forEach(t => hint.addEventListener(t, e => e.stopPropagation()));
  skiOverlayHost().append(hint);
}
function skiAddControl() {
  const ctl = L.control({ position: "bottomleft" });
  ctl.onAdd = () => {
    const div = L.DomUtil.create("div", "leaflet-bar ski-add-btn");
    div.innerHTML = `<a href="#" role="button" title="Add a ski line, forecast point or route" aria-label="Add a ski line, forecast point or route" aria-haspopup="menu" aria-pressed="false">${PLUS_ICON}</a>`;
    div.firstChild.addEventListener("click", e => {
      e.preventDefault(); e.stopPropagation();
      skiAddPress(div);
    });
    L.DomEvent.disableClickPropagation(div);
    return div;
  };
  return ctl;
}
// Aa above +: pressed, outlines a named area zone on the map (startZoneDraw); pressed again, calls it off
function skiNameControl() {
  const ctl = L.control({ position: "bottomleft" });
  ctl.onAdd = () => {
    const div = L.DomUtil.create("div", "leaflet-bar ski-name-btn");
    div.innerHTML = `<a href="#" role="button" title="Outline an area and name it" aria-label="Outline an area and name it" aria-pressed="false"><b>Aa</b></a>`;
    div.firstChild.addEventListener("click", e => {
      e.preventDefault(); e.stopPropagation();
      if (zonePreview?.drawing) skiStopPicking?.(); else startZoneDraw();
    });
    L.DomEvent.disableClickPropagation(div);
    return div;
  };
  return ctl;
}

// ---------- Area names: your own names written on the map (Aa) ----------
// Each name sits at a spot, turned to an angle, in the "zone caps" style (wide-spaced capitals, dark
// on maps and white on imagery), and is pinned to the ground like a printed map's: written `size` px
// tall at the zoom it was placed at (`zoom`), growing and shrinking with the map from there (up to
// MAP_NAME_MAX_PX; zoomed out, never smaller than MAP_NAME_MIN_PX, so always shown). A new name starts facing uphill there (the tops of
// its letters up the slope, so it reads looking up it: mapNameUphill), and is moved and turned on the
// map while it's edited: drag it to move it, drag the round handle at its end to turn it (any way
// round), or nudge it with the arrow buttons. On the turning Ski Line Map the names turn with the
// map, staying as they were set on the ground. The
// names are the "Area names" layer on the maps (mapNamesLayer), kept in this browser and synced with
// the lines (syncOnce), and changed on the Ski Line Map: click one to edit or remove it.
const MAP_NAMES_KEY = "wasatch-map-names-v1", MAP_NAME_MIN_PX = 7, MAP_NAME_MAX_PX = 36;
const MAP_NAME_SLIDER = [6, 80]; // the size slider's ends (px); the box beside it takes any size
const MAP_NAME_NUDGE_PX = 4, MAP_NAME_NUDGE_DEG = 3; // one press of a move or turn button
const loadMapNames = () => { try { const n = JSON.parse(localStorage.getItem(MAP_NAMES_KEY)); return Array.isArray(n) ? n : []; } catch { return []; } };
// Saves the names; an edit stamps changed ones with `updated`, notes removed ones, and syncs (as saveSkiLines)
function saveMapNames(names, edited = true) {
  if (edited) {
    const now = Date.now(), before = new Map(loadMapNames().map(n => [n.id, n]));
    names.forEach(n => { const was = before.get(n.id); if (!was || JSON.stringify({ ...was, updated: 0 }) !== JSON.stringify({ ...n, updated: 0 })) n.updated = now; });
    noteGone([...before.keys()].filter(id => !names.some(n => n.id === id)));
    skiSyncSoon();
  }
  try { localStorage.setItem(MAP_NAMES_KEY, JSON.stringify(names)); } catch { alert("This browser wouldn't save the area name."); }
  redrawMapNames();
}
// An angle (degrees clockwise, 0 the words level and upright with north up) between -180 (exclusive) and 180
const wrapAngle = a => { const r = ((((a + 180) % 360) + 360) % 360) - 180; return Math.round(r === -180 ? 180 : r); };
// Facing uphill on a slope facing `aspect` (compass degrees, the way it drops): the words run across
// the slope with their tops pointing up it (the opposite way to the aspect), so someone below looking
// up it reads them. Level on flat ground or with no aspect known.
const mapNameUphill = t => (t?.aspect == null || (t.slope ?? 0) < 8 ? 0 : wrapAngle(t.aspect + 180));
// Zoomed in past where it was set, a name grows no bigger than MAP_NAME_MAX_PX, or its own size if bigger
const mapNamePx = (n, zoom) => Math.max(MAP_NAME_MIN_PX, Math.min(Math.max(MAP_NAME_MAX_PX, n.size), n.size * 2 ** (zoom - n.zoom))); // and no smaller than MAP_NAME_MIN_PX, so it always shows
const mapNameIcon = n => L.divIcon({ className: "map-name", iconSize: [0, 0], iconAnchor: [0, 0],
  html: `<span style="transform:translate(-50%,-50%) rotate(${Number(n.angle) || 0}deg)">${escHtml(n.text || "Name")}</span>` });
// `animate`: eased into its new size over Leaflet's zoom animation (zoomanim), else at once
const sizeMapName = (marker, n, zoom, animate = false) => {
  const span = marker.getElement()?.firstElementChild;
  if (!span) return;
  const px = mapNamePx(n, zoom);
  span.style.transition = animate ? ZOOM_EASE : "none";
  span.style.fontSize = `${px.toFixed(1)}px`;
};
const mapNameLayers = new Set();
const redrawMapNames = () => { mapNameLayers.forEach(g => g.draw()); glDrawMapNames(); };
function mapNamesLayer(map) {
  const group = L.layerGroup();
  group.editingId = null; // the name being edited, drawn by its editor instead
  const fit = () => { group.eachLayer(m => { if (m.nameData) sizeMapName(m, m.nameData, map.getZoom()); }); sizeLeafletZones(map, group); };
  group.draw = () => {
    group.clearLayers();
    leafletZones(map, group); // the area zones (outlined areas), under the names placed before them
    loadMapNames().filter(n => n.id !== group.editingId && !isZone(n)).forEach(n => {
      const m = L.marker([n.lat, n.lon], { icon: mapNameIcon(n), keyboard: false, zIndexOffset: -1000, rotateWithView: true }); // under the lines' markers; turning with the map, so pinned to the ground
      m.nameData = n;
      m.on("click", e => {
        if (map !== skiMap) return; // changed on the Ski Line Map only
        if (skiPointPicker) { skiPointPicker(e.latlng.wrap()); return; } // drawing a line: the tap is its point
        if (skiAdding || skiPopupOpen || skiPanelLine) return;
        editMapName(L.latLng(n.lat, n.lon), n);
      });
      m.addTo(group);
      sizeMapName(m, n, map.getZoom());
    });
  };
  // Sized smoothly while zooming: eased to the new zoom's size as an animated zoom starts, and
  // with the map as fingers pinch (fractional zooms), then exactly once it ends
  const ease = e => { group.eachLayer(m => { if (m.nameData) sizeMapName(m, m.nameData, e.zoom, true); }); sizeLeafletZones(map, group, e.zoom, true); };
  const pinch = () => { if (!map._animatingZoom) fit(); };
  const based = () => setTimeout(group.draw); // zones go white over imagery (once the map's .on-imagery is set)
  group.on("add", () => { mapNameLayers.add(group); group.draw(); map.on("zoomend", fit); map.on("zoomanim", ease); map.on("zoom", pinch); map.on("baselayerchange", based); });
  group.on("remove", () => { mapNameLayers.delete(group); map.off("zoomend", fit); map.off("zoomanim", ease); map.off("zoom", pinch); map.off("baselayerchange", based); });
  return group;
}
// The name being edited, on the 2D (Leaflet) map: the name as it will look, dragged to move it, and
// the round handle at its end, dragged to turn it. `moved(latlng)` and `turned(angle)` report them.
// Returns { zoom(), show(), turn(angle) while the handle is dragged, nudge(dx, dy) in px, close() }.
function leafletNameEditor(n, moved, turned) {
  const map = skiMap;
  const names = [...mapNameLayers].filter(g => g._map === map);
  names.forEach(g => { g.editingId = n.id; g.draw(); });
  const preview = L.marker([n.lat, n.lon], { icon: mapNameIcon(n), draggable: true, keyboard: false, zIndexOffset: 1000, rotateWithView: true }).addTo(map);
  const handle = L.marker([n.lat, n.lon], { draggable: true, keyboard: false, zIndexOffset: 1100,
    icon: L.divIcon({ className: "map-name-handle", iconSize: [26, 26], iconAnchor: [13, 13], html: '<span title="Drag to turn">⟳</span>' }) }).addTo(map);
  const placeHandle = () => { // just past the name's right-hand end, along it
    const span = preview.getElement()?.firstElementChild, half = (span?.offsetWidth ?? 40) / 2;
    const c = map.latLngToLayerPoint(preview.getLatLng()), r = (n.angle * Math.PI) / 180, d = half + 18;
    handle.setLatLng(map.layerPointToLatLng(c.add(L.point(Math.cos(r) * d, Math.sin(r) * d))));
  };
  preview.on("drag", placeHandle);
  preview.on("dragend", () => { moved(preview.getLatLng()); placeHandle(); });
  handle.on("drag", () => {
    const c = map.latLngToLayerPoint(preview.getLatLng()), p = map.latLngToLayerPoint(handle.getLatLng());
    turned(wrapAngle((Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI)); // any way round, upside down too
  });
  handle.on("dragend", placeHandle);
  const onZoom = () => { sizeMapName(preview, n, map.getZoom()); placeHandle(); };
  map.on("zoomend", onZoom);
  return {
    zoom: () => map.getZoom(),
    show() {
      preview.setIcon(mapNameIcon(n));
      preview.getElement()?.classList.add("map-name-editing");
      sizeMapName(preview, n, map.getZoom());
      placeHandle();
    },
    turn: a => preview.getElement()?.firstElementChild?.style.setProperty("transform", `translate(-50%,-50%) rotate(${a}deg)`),
    nudge(dx, dy) {
      const ll = map.containerPointToLatLng(map.latLngToContainerPoint(preview.getLatLng()).add(L.point(dx, dy)));
      preview.setLatLng(ll);
      moved(ll);
      placeHandle();
    },
    close() {
      preview.remove();
      handle.remove();
      map.off("zoomend", onZoom);
      names.forEach(g => { g.editingId = null; g.draw(); });
    },
  };
}
// The window for a new area name (at `latlng`) or a saved one: its words (two lines with Enter),
// moving and turning, and size, shown on the map as they're changed: the smooth map's (glNameEditor)
// while it shows, else the 2D map's (leafletNameEditor)
function editMapName(latlng, existing = null) {
  const n = existing ? { ...existing }
    : { id: newId(), text: "", lat: Number(latlng.lat.toFixed(6)), lon: Number(latlng.lng.toFixed(6)), zoom: skiZoomNow(), size: 13, angle: 0 };
  const moveTo = ll => { ll = L.latLng(ll.lat, ll.lng).wrap(); n.lat = Number(ll.lat.toFixed(6)); n.lon = Number(ll.lng.toFixed(6)); };
  let turned = !!existing; // a new name's angle is set from the slope until it's turned by hand
  const ed = (skiGlMain() ? glNameEditor : leafletNameEditor)(n, moveTo, a => { turned = true; setAngle(a, false); });
  const show = () => ed.show();

  const box = document.createElement("div");
  box.className = "ski-pop ski-sheet-body";
  const shownSize = () => Math.round(mapNamePx(n, ed.zoom()));
  box.innerHTML = `<section class="ski-sheet-part">
      <b>${existing ? "Area name" : "New area name"}</b>
      <textarea class="fav-name map-name-text" rows="2" placeholder="Name (Enter for a new line)" aria-label="Area name"></textarea>
      <div class="ski-pop-tools"><button type="button" class="fav-btn ski-save" data-go="save">Save</button>${existing ? '<button type="button" class="fav-btn" data-go="remove">Remove</button>' : ""}</div>
      <span class="muted small map-name-note">${existing ? "Drag the name to move it, and its round handle to turn it." : "Turning it to face uphill here…"}</span>
    </section>
    <section class="ski-sheet-part">
      <span class="muted small">Move and turn <b class="map-name-angle">${n.angle}°</b></span>
      <div class="map-name-pad">
        <button type="button" class="fav-btn" data-turn="-1" aria-label="Turn left" title="Turn left">⟲</button>
        <button type="button" class="fav-btn" data-move="0,-1" aria-label="Move up" title="Move up">↑</button>
        <button type="button" class="fav-btn" data-turn="1" aria-label="Turn right" title="Turn right">⟳</button>
        <button type="button" class="fav-btn" data-move="-1,0" aria-label="Move left" title="Move left">←</button>
        <button type="button" class="fav-btn" data-move="0,1" aria-label="Move down" title="Move down">↓</button>
        <button type="button" class="fav-btn" data-move="1,0" aria-label="Move right" title="Move right">→</button>
      </div>
      <div class="ski-pop-tools"><button type="button" class="fav-btn" data-go="across">Face uphill</button><button type="button" class="fav-btn" data-go="flat">Level</button></div>
    </section>
    <section class="ski-sheet-part">
      <span class="muted small">Size <i>(at this zoom; it grows and shrinks with the map)</i></span>
      <input type="range" class="map-name-grow" min="${MAP_NAME_SLIDER[0]}" max="${Math.max(MAP_NAME_SLIDER[1], shownSize())}" step="1" value="${shownSize()}" aria-label="Size">
      <label class="small map-name-px-label"><input type="number" class="map-name-px" min="${MAP_NAME_MIN_PX}" step="1" inputmode="numeric" value="${shownSize()}" aria-label="Size in pixels"> px <span class="muted">(type any size)</span></label>
    </section>`;
  const text = box.querySelector("textarea"), angleLabel = box.querySelector(".map-name-angle"), note = box.querySelector(".map-name-note");
  text.value = n.text;
  text.addEventListener("input", () => { n.text = text.value.trim() ? text.value : ""; show(); });
  function setAngle(a, redraw = true) {
    n.angle = a;
    angleLabel.textContent = `${a}°`;
    if (redraw) show();
    else ed.turn(a); // while the handle is dragged
  }
  // Facing uphill at the name's spot (its aspect and steepness looked up)
  const across = () => terrainAt(n.lat, n.lon).catch(() => null).then(t => {
    if (t?.aspect == null) { note.textContent = "Couldn't find the slope here. Drag the round handle to turn it."; return null; }
    note.textContent = "Drag the name to move it, and its round handle to turn it.";
    return mapNameUphill(t);
  });
  if (!existing) across().then(a => { if (a != null && !turned) setAngle(a); });
  // Size: the slider, or any number typed in the box (the slider stretches to take a bigger one)
  const grow = box.querySelector(".map-name-grow"), px = box.querySelector(".map-name-px");
  const setSize = v => {
    if (!Number.isFinite(v) || v < MAP_NAME_MIN_PX) return;
    n.size = v;
    n.zoom = ed.zoom(); // that size as the map is now
    grow.max = Math.max(MAP_NAME_SLIDER[1], Math.ceil(v));
    if (document.activeElement !== grow) grow.value = v;
    if (document.activeElement !== px) px.value = Math.round(v);
    show();
  };
  grow.addEventListener("input", () => setSize(Number(grow.value)));
  px.addEventListener("input", () => setSize(Number(px.value)));
  const sheet = skiSheet(box, () => ed.close());
  box.addEventListener("click", e => {
    const move = e.target.closest("[data-move]")?.dataset.move, turn = e.target.closest("[data-turn]")?.dataset.turn;
    if (move) {
      const [dx, dy] = move.split(",").map(Number);
      ed.nudge(dx * MAP_NAME_NUDGE_PX, dy * MAP_NAME_NUDGE_PX);
    }
    if (turn) { turned = true; setAngle(wrapAngle(n.angle + Number(turn) * MAP_NAME_NUDGE_DEG)); }
    const go = e.target.closest("[data-go]")?.dataset.go;
    if (go === "flat") { turned = true; setAngle(0); }
    if (go === "across") across().then(a => { if (a != null) setAngle(a); });
    if (go === "save") {
      const words = text.value.split("\n").map(s => s.trim()).filter(Boolean).join("\n"); // any length, any number of lines
      if (!words) { text.focus(); text.placeholder = "Type a name first"; return; }
      n.text = words;
      sheet.close();
      saveMapNames([...loadMapNames().filter(x => x.id !== n.id), n]);
    }
    if (go === "remove" && confirm(`Remove "${n.text.replace(/\n/g, " ")}" from the map?`)) {
      sheet.close();
      saveMapNames(loadMapNames().filter(x => x.id !== n.id));
    }
  });
  sheet.open();
  show();
  if (!existing) setTimeout(() => text.focus(), 50);
}
// ---------- Area zones: an outlined area with its name in the middle (Aa) ----------
// Aa outlines an area: tap round it on the map (Undo takes the last point back), Done, then name it.
// A zone is drawn barely there so the ski lines stay clear: a faint dashed grey edge, a faint grey
// wash, faint lines across it running along the slope (like contours), and its name in wide-spaced
// capitals at its middle, turned to face uphill (the tops of the letters up the slope, so it reads
// looking up it; mapNameUphill), all white on imagery. Zones are kept with the area names (the same
// list, `kind: "zone"` with `ring` [[lat, lon], …] and `angle`), so they sync the same way and the
// "Area names" layer shows or hides them. Click a zone's name to rename, turn or remove it. Names
// placed before zones (a spot and an angle, no outline) still show and edit as before (editMapName).
const ZONE_GREY = "#5a5f66", ZONE_INK = "#4a4f55", ZONE_HATCH_M = 45, ZONE_TURN_DEG = 15;
const ZONE_ZOOMS = Array.from({ length: 21 }, (_, g) => g); // the whole zooms a zone name's size is worked out at
const isZone = n => Array.isArray(n?.ring) && n.ring.length >= 3;
let zonePreview = null; // the zone being drawn or edited, shown in place of its saved self
const zoneOnImagery = map => (map === ski3d ? /satellite|Hybrid/i.test(ski3dCtx?.layers?.base ?? "") : map.getContainer().classList.contains("on-imagery"));
// The zones to draw: the saved ones, with the one being drawn or edited in place of its saved self
// (and the published ones, `pub`, except any the person has themselves: Published section)
function allZones() {
  const own = loadMapNames(), ids = new Set(own.map(n => n.id));
  const list = [...own, ...pubData().zones.filter(z => !ids.has(z.id)).map(z => ({ ...z, pub: true }))].filter(n => isZone(n) && n.id !== zonePreview?.id);
  return zonePreview ? [...list, zonePreview] : list;
}
// A zone's middle: the centre of its area (the corners' average for a sliver)
function zoneCentre(ring) {
  let a = 0, x = 0, y = 0;
  ring.forEach(([lat1, lon1], i) => {
    const [lat2, lon2] = ring[(i + 1) % ring.length], f = lon1 * lat2 - lon2 * lat1;
    a += f; x += (lon1 + lon2) * f; y += (lat1 + lat2) * f;
  });
  if (Math.abs(a) < 1e-12) return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  return [y / (3 * a), x / (3 * a)];
}
// The faint lines across a zone: at compass `bearing`, every `gap` metres, cut to its outline
function zoneHatch(ring, bearing, gap = ZONE_HATCH_M) {
  const kx = 111320 * Math.cos((ring[0][0] * Math.PI) / 180), ky = 110540;
  const P = ring.map(([lat, lon]) => [lon * kx, lat * ky]);
  const r = (bearing * Math.PI) / 180, d = [Math.sin(r), Math.cos(r)], n = [Math.cos(r), -Math.sin(r)];
  const dot = (p, v) => p[0] * v[0] + p[1] * v[1], cs = P.map(p => dot(p, n));
  const lo = Math.min(...cs), hi = Math.max(...cs), out = [];
  if ((hi - lo) / gap > 400) gap = (hi - lo) / 400; // a huge zone: no more than 400 lines
  for (let c = lo + gap / 2; c < hi; c += gap) {
    const hits = [];
    P.forEach((A, i) => {
      const B = P[(i + 1) % P.length], da = dot(A, n) - c, db = dot(B, n) - c;
      if ((da < 0) !== (db < 0)) { const t = da / (da - db); hits.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
    });
    hits.sort((p, q) => dot(p, d) - dot(q, d));
    for (let k = 0; k + 1 < hits.length; k += 2) out.push([hits[k], hits[k + 1]].map(([px, py]) => [py / ky, px / kx]));
  }
  return out;
}
const zoneAngle = z => Number(z.angle) || 0;
const zoneHatchBearing = z => zoneAngle(z) + 90; // along the slope: the way the name runs
const zoneText = z => (z.text || "Name").toUpperCase();
// A zone name's size: 9 px at the smooth map's zoom 12, 13 px from 15, 7 px from 10 out, but never
// bigger than fits inside the zone (zoneFitK), so zoomed out it keeps shrinking rather than spilling out
const zoneNamePx = glZoom => Math.max(7, Math.min(13, glZoom < 12 ? 7 + (glZoom - 10) : 9 + (glZoom - 12) * (4 / 3)));
const zoneSizeAt = (k, glZoom) => Math.min(zoneNamePx(glZoom), k * 2 ** glZoom);
// How big the name can be to stay inside the zone: px = k × 2^zoom (the smooth map's zoom). From its
// middle, the room to the outline both ways along the name (on three lines across its height) and
// across it, against the letters' size: wide-spaced bold capitals about 0.86 of their height wide,
// lines 1.2 high, with a margin
function zoneFitK(z) {
  const ring = z.ring, [clat, clon] = zoneCentre(ring), cos = Math.cos((clat * Math.PI) / 180);
  const kx = 111320 * cos, ky = 110540, P = ring.map(([lat, lon]) => [(lon - clon) * kx, (lat - clat) * ky]);
  // From point o, the distance to the outline going in direction v (Infinity if it never meets it)
  const reach = (o, v) => {
    let best = Infinity;
    P.forEach((A, i) => {
      const B = P[(i + 1) % P.length], e = [B[0] - A[0], B[1] - A[1]], den = v[0] * e[1] - v[1] * e[0];
      if (Math.abs(den) < 1e-12) return;
      const w = [A[0] - o[0], A[1] - o[1]], t = (w[0] * e[1] - w[1] * e[0]) / den, s = (w[0] * v[1] - w[1] * v[0]) / den;
      if (t > 0 && s >= 0 && s <= 1) best = Math.min(best, t);
    });
    return best;
  };
  const r = ((zoneAngle(z) + 90) * Math.PI) / 180, along = [Math.sin(r), Math.cos(r)], across = [along[1], -along[0]];
  const halfAcross = Math.min(reach([0, 0], across), reach([0, 0], across.map(x => -x)));
  const halfAlong = Math.min(...[0, 0.35, -0.35].map(f => {
    const o = [across[0] * halfAcross * f, across[1] * halfAcross * f];
    return Math.min(reach(o, along), reach(o, along.map(x => -x)));
  }));
  if (!Number.isFinite(halfAlong) || !Number.isFinite(halfAcross)) return 0;
  const lines = zoneText(z).split("\n"), chars = Math.max(...lines.map(l => l.length), 1);
  const metresPx = 40075016.686 * cos / 512; // at zoom 0; halves with each zoom in
  return Math.min((2 * halfAlong * 0.85) / (chars * 0.86), (2 * halfAcross * 0.8) / (lines.length * 1.2)) / metresPx;
}
// The zones as GeoJSON for the smooth map: outlines, faint lines, names, and the outline being drawn
function zoneGeo(on = true) {
  const fc = features => ({ type: "FeatureCollection", features }), flip = ([lat, lon]) => [lon, lat];
  const polys = [], hatch = [], names = [], draft = [];
  allZones().forEach(z => {
    if (z.drawing) {
      const pts = z.ring.map(flip);
      if (pts.length > 1) draft.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts.length > 2 ? [...pts, pts[0]] : pts } });
      pts.forEach(p => draft.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
      return;
    }
    if (!on || !isZone(z)) return;
    polys.push({ type: "Feature", properties: { id: z.id }, geometry: { type: "Polygon", coordinates: [[...z.ring.map(flip), flip(z.ring[0])]] } });
    hatch.push({ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: zoneHatch(z.ring, zoneHatchBearing(z)).map(s => s.map(flip)) } });
    // Its size at each whole zoom (s0 … s20, zoneSizeAt), for the map to go between
    const k = zoneFitK(z), sizes = Object.fromEntries(ZONE_ZOOMS.map(g => [`s${g}`, Number(zoneSizeAt(k, g).toFixed(2))]));
    names.push({ type: "Feature", properties: { id: z.id, name: zoneText(z), rot: zoneAngle(z), ...sizes }, geometry: { type: "Point", coordinates: flip(zoneCentre(z.ring)) } });
  });
  return { "zone-polys": fc(polys), "zone-hatch": fc(hatch), "zone-names": fc(names), "zone-draft": fc(draft) };
}
const zoneGlSources = () => Object.fromEntries(Object.entries(zoneGeo()).map(([id, data]) => [id, { type: "geojson", data }]));
// Under the ski lines, so they stay on top; the outline being drawn in the new line's pink
const zoneGlLayers = () => [
  { id: "zone-fill", type: "fill", source: "zone-polys", paint: { "fill-color": ZONE_GREY, "fill-opacity": 0.03 } },
  // (fading out zoomed out, where they'd crowd into a smudge)
  { id: "zone-hatch", type: "line", source: "zone-hatch", minzoom: 11, paint: { "line-color": ZONE_GREY,
    "line-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0, 12.5, 0.06, 13.5, 0.14], "line-width": 0.8 } },
  { id: "zone-edge", type: "line", source: "zone-polys", layout: { "line-join": "round" },
    paint: { "line-color": ZONE_GREY, "line-opacity": 0.5, "line-width": 1.2, "line-dasharray": [3, 2] } },
  // (the names aren't drawn by the map: a map-drawn name's size is worked out a zoom step at a time, so
  // zooming out fast it'd stay big, past the zone's edge, for a moment; they're markers, glZoneNames)
  { id: "zone-draft-line", type: "line", source: "zone-draft", filter: ["==", ["geometry-type"], "LineString"],
    paint: { "line-color": "#e64980", "line-width": 2, "line-dasharray": [2, 1.5] } },
  { id: "zone-draft-pts", type: "circle", source: "zone-draft", filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-radius": 4, "circle-color": "#e64980", "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } },
];
// The smooth map's zones drawn again (shown with the "Area names" layer), grey on maps, white on imagery
function glDrawZones() {
  if (!ski3d) return;
  if (!ski3d.getSource("zone-polys")) { // the map still loading (opened again): once it has
    const map = ski3d;
    if (ski3dCtx?.from === skiMap) map.once("load", () => { if (map === ski3d) glDrawZones(); });
    return;
  }
  Object.entries(zoneGeo(ski3dCtx.layers.on.names !== false)).forEach(([id, data]) => ski3d.getSource(id).setData(data));
  const img = zoneOnImagery(ski3d), col = img ? "#ffffff" : ZONE_GREY;
  ["zone-hatch", "zone-edge"].forEach(id => ski3d.setPaintProperty(id, "line-color", col));
  ski3d.setPaintProperty("zone-fill", "fill-color", col);
  glZoneNames(ski3dCtx.layers.on.names !== false);
}
// The zones' names on the smooth map: each a marker lying on the ground (turning and tilting with it),
// resized on every frame of a zoom (glSizeZoneNames, with the area names), so it never lags past the
// zone's edge; white on imagery (style.css). Clicked, the zone's window (editZone); while outlining
// a zone the click goes through to the map, as a corner.
let skiGlZoneNames = [];
function glZoneNames(on) {
  skiGlZoneNames.forEach(({ m }) => m.remove());
  skiGlZoneNames = [];
  if (!on || !skiGlMain()) return;
  allZones().filter(z => !z.drawing && isZone(z)).forEach(z => {
    const el = document.createElement("div");
    el.className = "zone-name";
    el.innerHTML = `<span style="transform:translate(-50%,-50%) rotate(${zoneAngle(z)}deg)">${escHtml(zoneText(z))}</span>`;
    el.addEventListener("click", e => {
      if (skiPointPicker || skiAdding || skiPopupOpen || skiPanelLine) return; // a corner of a new zone, or a line's point
      e.stopPropagation();
      const saved = loadMapNames().find(n => n.id === z.id);
      if (saved) editZone(saved);
    });
    const [lat, lon] = zoneCentre(z.ring);
    const m = new maplibregl.Marker({ element: el, rotationAlignment: "map", pitchAlignment: "map" }).setLngLat([lon, lat]).addTo(ski3d);
    skiGlZoneNames.push({ m, k: zoneFitK(z) });
  });
  glSizeZoneNames();
}
function glSizeZoneNames() {
  if (!ski3d) return;
  const zoom = ski3d.getZoom();
  skiGlZoneNames.forEach(({ m, k }) => {
    const span = m.getElement().firstElementChild, px = zoneSizeAt(k, zoom);
    span.style.fontSize = `${px.toFixed(2)}px`;
    span.style.visibility = px < 1.5 ? "hidden" : ""; // too small to be anything but a smudge
  });
}
// The 2D (Leaflet) map's zones, into an area names layer's group (mapNamesLayer)
function leafletZones(map, group) {
  const img = zoneOnImagery(map), col = img ? "#ffffff" : ZONE_GREY;
  allZones().forEach(z => {
    if (z.drawing) {
      if (map !== skiMap) return;
      const ring = z.ring.length > 2 ? [...z.ring, z.ring[0]] : z.ring;
      if (ring.length > 1) L.polyline(ring, { color: "#e64980", weight: 2, dashArray: "4 3", interactive: false }).addTo(group);
      z.ring.forEach(p => L.circleMarker(p, { radius: 4, color: "#fff", weight: 1.5, fillColor: "#e64980", fillOpacity: 1, interactive: false }).addTo(group));
      return;
    }
    if (!isZone(z)) return;
    L.polygon(z.ring, { color: col, weight: 1.2, opacity: 0.5, dashArray: "4 3", fillColor: col, fillOpacity: 0.03, interactive: false }).addTo(group);
    L.polyline(zoneHatch(z.ring, zoneHatchBearing(z)), { color: col, weight: 0.8, opacity: 0.14, interactive: false }).addTo(group);
    const m = L.marker(zoneCentre(z.ring), { keyboard: false, zIndexOffset: -1000, rotateWithView: true,
      icon: L.divIcon({ className: `zone-name${img ? " zone-name-img" : ""}`, iconSize: [0, 0], iconAnchor: [0, 0],
        html: `<span style="transform:translate(-50%,-50%) rotate(${zoneAngle(z)}deg)">${escHtml(zoneText(z))}</span>` }) });
    m.zoneK = zoneFitK(z); // how big its name can be and still fit inside it
    m.on("click", () => {
      if (map !== skiMap || skiPointPicker || skiAdding || skiPopupOpen || skiPanelLine) return;
      const saved = loadMapNames().find(n => n.id === z.id);
      if (saved) editZone(saved);
    });
    m.addTo(group);
  });
  sizeLeafletZones(map, group);
}
// `animate`: eased into the new size over Leaflet's zoom animation (zoomanim), as the area names are
const sizeLeafletZones = (map, group, zoom = map.getZoom(), animate = false) => group.eachLayer(m => {
  const span = m.zoneK != null && m.getElement()?.firstElementChild;
  if (!span) return;
  const px = zoneSizeAt(m.zoneK, zoom - 1); // Leaflet's zoom is the smooth map's + 1
  span.style.transition = animate ? ZOOM_EASE : "none";
  span.style.fontSize = `${px.toFixed(2)}px`;
  span.style.visibility = px < 1.5 ? "hidden" : "";
});
const zoneDrawn = () => redrawMapNames();
// Aa: outlining a new zone. Each tap on either map is a corner (skiPointPicker); the box at the top
// says how many, with Undo, Done (from three corners) and Cancel
function startZoneDraw() {
  skiStopPicking?.(); skiMap.closePopup(); closeSkiSheet(); closeSkiPanel(); setSkiAdding(false);
  const ring = [];
  zonePreview = { id: newId(), kind: "zone", text: "", ring, angle: 0, drawing: true };
  const hint = document.createElement("div");
  hint.className = "ski-add-hint zone-draw-hint";
  hint.innerHTML = `<span class="zone-draw-say"></span> <button type="button" data-z="undo">Undo</button>
    <button type="button" class="ski-save" data-z="done">Done</button> <button type="button" data-z="cancel">Cancel</button>`;
  ["click", "dblclick", "mousedown", "touchstart", "pointerdown", "wheel"].forEach(t => hint.addEventListener(t, e => e.stopPropagation()));
  skiOverlayHost().append(hint);
  const picking = on => {
    skiMap.getContainer().classList.toggle("ski-picking", on);
    document.getElementById("ski-map-3d")?.classList.toggle("ski-picking", on);
    document.querySelectorAll(".ski-name-btn a").forEach(b => b.setAttribute("aria-pressed", on));
  };
  const end = () => { hint.remove(); skiPointPicker = skiStopPicking = null; picking(false); };
  const update = () => {
    hint.querySelector(".zone-draw-say").textContent = ring.length < 3
      ? `Tap round the area to outline it${ring.length ? ` (${ring.length} point${ring.length === 1 ? "" : "s"})` : ""}` : `${ring.length} points. Tap more, or Done`;
    hint.querySelector('[data-z="done"]').disabled = ring.length < 3;
    hint.querySelector('[data-z="undo"]').disabled = !ring.length;
    zoneDrawn();
  };
  skiPointPicker = ll => { ring.push([Number(ll.lat.toFixed(6)), Number(ll.lng.toFixed(6))]); update(); };
  skiStopPicking = () => { end(); zonePreview = null; zoneDrawn(); };
  hint.addEventListener("click", e => {
    const z = e.target.closest("[data-z]")?.dataset.z;
    if (z === "undo") { ring.pop(); update(); }
    if (z === "cancel") skiStopPicking();
    if (z === "done" && ring.length >= 3) { end(); editZone({ ...zonePreview, drawing: false }, true); }
  });
  picking(true);
  update();
}
// The window for a zone (new, just outlined, or saved): its name (two lines with Enter), and turning
// it (it starts facing uphill at the zone's middle), shown on the map as they're changed
function editZone(zone, isNew = false) {
  const z = { id: zone.id, kind: "zone", text: zone.text || "", ring: zone.ring.map(p => [...p]), angle: zoneAngle(zone) };
  zonePreview = z;
  zoneDrawn();
  let turned = !isNew; // a new zone's name faces uphill until it's turned by hand
  const box = document.createElement("div");
  box.className = "ski-pop ski-sheet-body";
  box.innerHTML = `<section class="ski-sheet-part">
      <b>${isNew ? "New area zone" : "Area zone"}</b>
      <textarea class="fav-name map-name-text" rows="2" placeholder="Name (Enter for a new line)" aria-label="Zone name"></textarea>
      <div class="ski-pop-tools"><button type="button" class="fav-btn ski-save" data-go="save">Save</button>${isNew ? "" : '<button type="button" class="fav-btn" data-go="remove">Remove</button>'}</div>
      <span class="muted small map-name-note">${isNew ? "Turning the name to face uphill here…" : "The name faces uphill, to read looking up the slope."}</span>
    </section>
    <section class="ski-sheet-part">
      <span class="muted small">Turn the name <b class="map-name-angle">${z.angle}°</b></span>
      <div class="ski-pop-tools"><button type="button" class="fav-btn" data-turn="-1" aria-label="Turn left" title="Turn left">⟲</button>
        <button type="button" class="fav-btn" data-turn="1" aria-label="Turn right" title="Turn right">⟳</button></div>
      <div class="ski-pop-tools"><button type="button" class="fav-btn" data-go="across">Face uphill</button><button type="button" class="fav-btn" data-go="flat">Level</button></div>
    </section>`;
  const text = box.querySelector("textarea"), angleLabel = box.querySelector(".map-name-angle"), note = box.querySelector(".map-name-note");
  text.value = z.text;
  text.addEventListener("input", () => { z.text = text.value.trim() ? text.value : ""; zoneDrawn(); });
  const setAngle = a => { z.angle = a; angleLabel.textContent = `${a}°`; zoneDrawn(); };
  const [clat, clon] = zoneCentre(z.ring);
  const across = () => terrainAt(clat, clon).catch(() => null).then(t => {
    if (t?.aspect == null) { note.textContent = "Couldn't find the slope here. Turn the name with ⟲ and ⟳."; return null; }
    note.textContent = "The name faces uphill, to read looking up the slope.";
    return mapNameUphill(t);
  });
  // A new zone's name turns to face uphill once the slope is found (Save waits for it, up to a few seconds)
  const facing = isNew ? across().then(a => { if (a != null && !turned) setAngle(a); }) : Promise.resolve();
  const sheet = skiSheet(box, () => { zonePreview = null; zoneDrawn(); });
  box.addEventListener("click", e => {
    const turn = e.target.closest("[data-turn]")?.dataset.turn, go = e.target.closest("[data-go]")?.dataset.go;
    if (turn) { turned = true; setAngle(wrapAngle(z.angle + Number(turn) * ZONE_TURN_DEG)); }
    if (go === "flat") { turned = true; setAngle(0); }
    if (go === "across") across().then(a => { if (a != null) { turned = true; setAngle(a); } });
    if (go === "save") {
      const words = text.value.split("\n").map(s => s.trim()).filter(Boolean).join("\n");
      if (!words) { text.focus(); text.placeholder = "Type a name first"; return; }
      const btn = e.target.closest("[data-go]");
      if (btn.disabled) return;
      btn.disabled = true;
      if (!turned) btn.textContent = "Facing it uphill…";
      Promise.race([facing, new Promise(ok => setTimeout(ok, 8000))]).then(() => {
        const kept = { id: z.id, kind: "zone", text: words, ring: z.ring, angle: z.angle };
        sheet.close();
        saveMapNames([...loadMapNames().filter(x => x.id !== z.id), kept]);
      });
    }
    if (go === "remove" && confirm(`Remove the zone "${z.text.replace(/\n/g, " ")}" from the map?`)) {
      sheet.close();
      saveMapNames(loadMapNames().filter(x => x.id !== z.id));
    }
  });
  sheet.open();
  if (isNew) setTimeout(() => text.focus(), 50);
}
function ski3dButton() {
  const ctl = L.control({ position: "bottomleft" });
  ctl.onAdd = () => {
    const div = L.DomUtil.create("div", "leaflet-bar ski-3d-btn");
    div.innerHTML = `<a href="#" role="button" title="See the map in 3D" aria-label="See the map in 3D"><b>3D</b></a>`;
    div.firstChild.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); showSki3d(true); });
    L.DomEvent.disableClickPropagation(div);
    return div;
  };
  return ctl;
}
// Import GPX files from the Ski Line Map: a button (above 3D) to pick files, or files and folders
// dropped on the map. They're imported as on the Ski Lines page (importGpsLines), each file's row
// in a box at the top of the map, and the map then moves to show the lines made or added to.
const UPLOAD_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4M7 9l5-5 5 5"/><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/></svg>`;
function skiImportControl() {
  const ctl = L.control({ position: "bottomleft" });
  ctl.onAdd = map => {
    const div = L.DomUtil.create("div", "leaflet-bar ski-import-btn");
    // The button opens a small menu beside it: Ski line or Route, "Always make a new line", and Choose files
    div.innerHTML = `<a href="#" role="button" title="Import GPX files as ski lines or routes (or drop them on the map)" aria-label="Import GPX files as ski lines or routes" aria-expanded="false">${UPLOAD_ICON}</a>
      <input type="file" class="ski-import-pick" multiple hidden>
      <div class="ski-import-menu" hidden>${importKindBox()}${importNewBox()}<button type="button" class="fav-btn ski-save">Choose files</button></div>`; // no file-type filter: iPhones grey out GPX files with one; what's picked is checked when read
    const input = div.querySelector(".ski-import-pick"), menu = div.querySelector(".ski-import-menu"), btn = div.firstElementChild;
    setImportKind(importKind); // (its Ski line / Route as last picked)
    const showMenu = on => { menu.hidden = !on; btn.setAttribute("aria-expanded", on); };
    btn.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); showMenu(menu.hidden); });
    menu.querySelector("button").addEventListener("click", () => { showMenu(false); input.click(); });
    map.on("click movestart", () => showMenu(false));
    input.addEventListener("change", () => {
      const files = [...input.files];
      input.value = "";
      if (files.length) skiMapImport(map, files, false);
    });
    L.DomEvent.disableClickPropagation(div);
    skiDropTarget(map.getContainer(), map);
    return div;
  };
  return ctl;
}
// Files dropped on a map (`box`, the 2D map's or the smooth map's): an outline while they're dragged over it
function skiDropTarget(box, map) {
  box.addEventListener("dragover", e => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); box.classList.add("ski-import-over"); } });
  box.addEventListener("dragleave", e => { if (!box.contains(e.relatedTarget)) box.classList.remove("ski-import-over"); });
  box.addEventListener("drop", async e => {
    if (![...e.dataTransfer.types].includes("Files")) return;
    e.preventDefault();
    box.classList.remove("ski-import-over");
    const items = e.dataTransfer.items;
    skiMapImport(map, items?.length && items[0].webkitGetAsEntry ? await droppedFiles(items) : [...e.dataTransfer.files]);
  });
}
async function skiMapImport(map, files, onlyGps = true) {
  const gl = map === skiMap && skiGlMain(); // the progress box, and the lines shown afterwards, on the smooth map while it shows
  const holder = gl ? ski3d.getContainer() : map.getContainer();
  let box = holder.querySelector(".ski-import-float");
  if (!box) {
    box = document.createElement("div");
    box.className = "ski-import-float";
    box.innerHTML = `<div class="ski-import-float-head"><b>Importing GPX files</b><button type="button" class="link-remove" aria-label="Close">×</button></div>
      <ul class="small ski-import-list"></ul>`;
    box.querySelector("button").onclick = () => box.remove();
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);
    holder.append(box);
  }
  const head = box.querySelector("b");
  head.textContent = "Importing GPX files…";
  const lines = await importPicked(files, box.querySelector("ul"), onlyGps);
  const tried = onlyGps ? files.filter(isGpsFile).length : files.length;
  head.textContent = lines.length ? `Imported ${tried} file${tried === 1 ? "" : "s"}` : "GPX import";
  const corners = lines.flatMap(l => (l.pts ? l.pts : skiPath(loadSkiLines().find(x => x.id === l.id) ?? l))); // (a route's points, or a line's)
  if (!corners.length) return;
  const b = L.latLngBounds(corners).pad(0.3);
  if (gl && ski3d) ski3d.fitBounds([[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]], { maxZoom: 14, duration: 800 });
  else map.fitBounds(b, { maxZoom: 15 });
}
// The lines as GeoJSON, coloured as on the 2D map, bold in Ski lines mode
const skiDrawnLines = () => [...skiMains.values()].filter(({ line }) => line.route?.length);
function ski3dLines() {
  const linesMode = skiDotMode === "lines";
  return { type: "FeatureCollection", features: skiDrawnLines().map(({ line, main }) => ({
    type: "Feature", properties: { id: line.id, color: skiMarkHex(main), bold: linesMode },
    geometry: { type: "LineString", coordinates: skiPath(line).map(([lat, lon]) => [lon, lat]) },
  })) };
}
// Their names: for each line a smoothed copy for its name to follow (kind "label", skiLabelPath); a
// name that doesn't fit along its line isn't shown (skiGlNamesDraw). In every dot mode (the lines' own name boxes are left off; ski3dDraw), each in its line's colour,
// a pale colour darkened so it reads (skiNameInk)
function skiGlLabels() {
  const features = [];
  skiDrawnLines().filter(({ line }) => line.name).forEach(({ line, main }) => { // every drawn line, its marker shown or not
    const smooth = skiLabelPath(skiPath(line).map(([lat, lon]) => [lon, lat])), color = skiNameInk(skiDotMode === "lines" ? SKI_LINE_BLUE : skiMarkHex(main));
    features.push({ type: "Feature", properties: { kind: "label", name: line.name, color }, geometry: { type: "LineString", coordinates: smooth } });
  });
  return { type: "FeatureCollection", features };
}
// A line's colour for its name's letters: as it is, or darkened where it's too light to read on the
// pale edge round the letters (the yellow of Moderate danger, a light grey)
function skiNameInk(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex ?? "")) return "#1f4e8c";
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const light = 0.299 * r + 0.587 * g + 0.114 * b;
  return light > 0.55 ? mixHex(hex, "#000000", Math.min(0.6, (light - 0.4) * 1.2)) : hex;
}
// A line's [lon, lat] corners every ~8 m, each averaged with its neighbours within ~40 m, twice (the
// ends stay put): a zig-zag line's name then keeps in a steady row along it, as on the 2D map
function skiLabelPath(coords) {
  if (coords.length < 2) return coords;
  const kx = 111320 * Math.cos((coords[0][1] * Math.PI) / 180), ky = 110540;
  const even = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const [ax, ay] = coords[i - 1], [bx, by] = coords[i];
    const n = Math.max(1, Math.min(200, Math.ceil(Math.hypot((bx - ax) * kx, (by - ay) * ky) / 8)));
    for (let k = 1; k <= n; k++) even.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  let pts = even;
  for (let pass = 0; pass < 2; pass++) {
    pts = pts.map((p, i) => {
      const w = Math.min(5, i, pts.length - 1 - i);
      let x = 0, y = 0;
      for (let k = -w; k <= w; k++) { x += pts[i + k][0]; y += pts[i + k][1]; }
      return [x / (2 * w + 1), y / (2 * w + 1)];
    });
  }
  return pts;
}
// A line clicked in 3D: its panel, as in 2D (openSkiPanel puts it over the 3D view)
const ski3dOpenLine = id => skiOpeners.get(id)?.();
function ski3dDraw() {
  if (!ski3d) return;
  ski3d.getSource("ski-lines")?.setData((ski3dCtx?.lines ?? ski3dLines)()); // made with the lines, so only changes need this
  if (ski3dCtx?.from === skiMap) skiGlNamesSet(skiGlLabels()); // their names, locked along them
  ski3dMarkers.forEach(m => m.remove());
  ski3dMarkers = [...skiMains.values()].filter(({ line, main }) => skiPinShown(line) && !skiDotHidden(line) && !main.skiOneHide).flatMap(({ line, main }) => {
    const el = document.createElement("div");
    el.className = "ski3d-pin";
    const icon = skiMarkIcon(main, 16).options;
    // A line with a drawn route has its name written on it (skiGlLabels) on the smooth map, so no box
    const boxed = !(ski3dCtx?.main && line.route?.length && line.name);
    el.innerHTML = `${icon.html}${boxed ? `<span class="ski3d-label">${escHtml(line.name)}</span>` : ""}`;
    const open = e => { e.stopPropagation(); if (!skiPointPicker) ski3dOpenLine(line.id); };
    el.addEventListener("click", open);
    // Anchored at the dot's middle (below the weekend symbols, in that mode), the name hanging off to its right
    const at = { anchor: "left", offset: [-icon.iconAnchor[0], icon.iconSize[1] / 2 - icon.iconAnchor[1]] };
    const pin = new maplibregl.Marker({ element: el, ...at }).setLngLat([line.lon, line.lat]).addTo(ski3d);
    if (!icon.html.includes("ski-wx-days")) return [pin];
    // Line sunny days, Line weekend and Line last storm: the weather strip on a marker of its own, in
    // the same place, over every dot, name and area name (style.css); its place in the pin kept empty
    el.classList.add("ski3d-wx-under");
    const top = document.createElement("div");
    top.className = "ski3d-wx-top";
    top.innerHTML = icon.html;
    top.addEventListener("click", open);
    return [pin, new maplibregl.Marker({ element: top, ...at }).setLngLat([line.lon, line.lat]).addTo(ski3d)];
  });
}
// Moving around in 3D the way Google Earth does. MapLibre already matches it for most of this:
// drag to move, scroll or pinch to zoom, double-click to zoom in, right- or Ctrl-drag to tilt and
// turn, two fingers twisted to turn or slid up and down to tilt, and the arrow keys (with Shift,
// tilting and turning). Google Earth's Shift-drag to tilt and turn is added here. The buttons, above
// 2D: a compass that points north (clicked, it turns north back up), turn left and right, tilt up
// and down, and zoom in and out. Held down, turning and tilting keep going.
let ski3dUnhook = null;
const ROTATE_ICON = flip => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${flip ? ' style="transform:scaleX(-1)"' : ""}><path d="M4 12a8 8 0 1 0 2.5-5.8"/><path d="M4 3v4h4"/></svg>`;
const TILT_ICON = up => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${up
  ? '<path d="M7 15h10l3 6H4z"/><path d="M12 11V3M9 6l3-3 3 3"/>' : '<path d="M5 16h14v5H5z"/><path d="M12 3v9M9 9l3 3 3-3"/>'}</svg>`;
function ski3dMoveControl() {
  let map = null, el = null, held = null;
  // A tap turns 15° or tilts 10°; held, it turns about 45° and tilts about 30° a second
  const moves = {
    left: (m, k) => ({ bearing: m.getBearing() - 15 * k }),
    right: (m, k) => ({ bearing: m.getBearing() + 15 * k }),
    up: (m, k) => ({ pitch: Math.min(m.getMaxPitch(), m.getPitch() + 10 * k) }),
    down: (m, k) => ({ pitch: Math.max(0, m.getPitch() - 10 * k) }),
  };
  const step = (name, ms = 250) => map.easeTo({ ...moves[name](map, ms < 250 ? 0.3 : 1), duration: ms, easing: t => t });
  const stop = () => { clearTimeout(held?.wait); clearInterval(held?.every); held = null; };
  return {
    onAdd(m) {
      map = m;
      el = document.createElement("div");
      el.className = "maplibregl-ctrl maplibregl-ctrl-group ski-3d-move";
      el.innerHTML = `<button type="button" class="ski-3d-compass" title="North up (shows which way is north)" aria-label="Turn north back up">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 2l4 10h-8z" fill="#e0342c"/><path d="M12 22l-4-10h8z" fill="#888"/></svg></button>
        <button type="button" data-move="left" title="Turn left (hold to keep turning)" aria-label="Turn left">${ROTATE_ICON(false)}</button>
        <button type="button" data-move="right" title="Turn right (hold to keep turning)" aria-label="Turn right">${ROTATE_ICON(true)}</button>
        <button type="button" data-move="up" title="Tilt up, toward the horizon (hold to keep tilting)" aria-label="Tilt up">${TILT_ICON(true)}</button>
        <button type="button" data-move="down" title="Tilt down, toward straight down (hold to keep tilting)" aria-label="Tilt down">${TILT_ICON(false)}</button>
        <button type="button" data-zoom="1" title="Zoom in" aria-label="Zoom in"><b>+</b></button>
        <button type="button" data-zoom="-1" title="Zoom out" aria-label="Zoom out"><b>−</b></button>`;
      const compass = el.querySelector(".ski-3d-compass");
      compass.onclick = () => map.easeTo({ bearing: 0, duration: 500 });
      const turn = () => { compass.firstElementChild.style.transform = `rotate(${-map.getBearing()}deg)`; };
      map.on("rotate", turn);
      turn();
      el.querySelectorAll("[data-zoom]").forEach(b => b.onclick = () => (b.dataset.zoom > 0 ? map.zoomIn() : map.zoomOut()));
      el.querySelectorAll("[data-move]").forEach(b => {
        const name = b.dataset.move;
        // One step on pressing; held, steady steps after a moment, until let go
        b.addEventListener("pointerdown", e => {
          if (e.button !== 0) return;
          stop();
          step(name);
          const h = held = {};
          h.wait = setTimeout(() => { if (held === h) h.every = setInterval(() => step(name, 100), 100); }, 400);
        });
        ["pointerup", "pointerleave", "pointercancel"].forEach(t => b.addEventListener(t, stop));
        b.addEventListener("click", e => { if (e.detail === 0) step(name); }); // the keyboard's Enter or Space
        b.addEventListener("contextmenu", e => e.preventDefault()); // a long press on a phone
      });
      return el;
    },
    onRemove() { stop(); el.remove(); },
  };
}
// Shift-drag tilts (up and down) and turns (left and right). Caught before MapLibre sees the press,
// so it doesn't move the map as well.
function ski3dShiftDrag(holder) {
  let from = null;
  const down = e => {
    if (!e.shiftKey || e.button !== 0 || !ski3d || !e.target.closest?.(".maplibregl-canvas-container")) return;
    if (!holder.contains(e.target)) return;
    e.stopPropagation();
    e.preventDefault();
    from = { x: e.clientX, y: e.clientY, bearing: ski3d.getBearing(), pitch: ski3d.getPitch() };
  };
  const move = e => {
    if (!from) return;
    e.preventDefault();
    ski3d.jumpTo({ bearing: from.bearing + (e.clientX - from.x) * 0.5,
      pitch: Math.max(0, Math.min(ski3d.getMaxPitch(), from.pitch - (e.clientY - from.y) * 0.4)) });
  };
  const up = () => { from = null; };
  window.addEventListener("mousedown", down, true);
  window.addEventListener("mousemove", move, true);
  window.addEventListener("mouseup", up, true);
  ski3dUnhook = () => {
    window.removeEventListener("mousedown", down, true);
    window.removeEventListener("mousemove", move, true);
    window.removeEventListener("mouseup", up, true);
    ski3dUnhook = null;
  };
}
// A new line being made (newSkiLine's skiDraft), in 3D: the line so far in pink, its main point,
// its extra spots, and while the main point is being chosen, rings on the corners to choose from
function ski3dDraftGeo() {
  const d = skiDraft?.(), ll = ([la, lo]) => [lo, la];
  if (!d) return { type: "FeatureCollection", features: [] };
  const pt = (c, kind) => ({ type: "Feature", properties: { kind }, geometry: { type: "Point", coordinates: ll(c) } });
  return { type: "FeatureCollection", features: [
    ...(d.line.length > 1 ? [{ type: "Feature", properties: { kind: "line" }, geometry: { type: "LineString", coordinates: d.line.map(ll) } }] : []),
    ...d.choices.map(c => pt(c, "choice")), ...d.spots.map(c => pt(c, "spot")), pt(d.start, "start"),
  ] };
}
function ski3dDraftDraw() {
  if (ski3d && ski3dCtx?.from === skiMap) ski3d.getSource("ski-draft")?.setData(ski3dDraftGeo());
}
// Redrawn as the lines' dangers come in, or they change, while 3D shows the Ski Line Map
function ski3dSoon() {
  if (!ski3d || ski3dCtx?.from !== skiMap) return;
  clearTimeout(ski3dTimer);
  ski3dTimer = setTimeout(ski3dDraw, 300);
}

// ---------- The smooth Ski Line Map ----------
// The Ski Line Map is drawn by MapLibre, the same map as 3D, so it zooms, pans and turns smoothly
// like a phone's map app: the lines, their names and the map are drawn together every frame. It
// opens flat (no tilting, no raised ground); its 3D button tilts it and raises the ground, and 2D
// lays it flat again (glSetTilted). The Leaflet map stays underneath, out of sight: it still holds
// the lines' markers, opens their panels and keeps the layers, and its buttons and boxes (the dots
// box, the legend, the weekend's dates, import, Aa and +) are moved over onto this map while it
// shows (glAdoptControls). "Use the classic map" at the bottom of the Layers list goes back to the
// Leaflet map for good (kept in this browser), and its "Smooth map" button comes back here.
const SKI_GL_KEY = "wasatch-ski-smooth-v1"; // "classic" once the classic map is picked
const skiGlWanted = () => { try { return localStorage.getItem(SKI_GL_KEY) !== "classic"; } catch { return true; } };
const skiGlMain = () => !!(ski3d && ski3dCtx?.main);
const skiZoomNow = () => (skiGlMain() ? ski3d.getZoom() + 1 : skiMap.getZoom()); // in Leaflet's zoom levels
const skiGlBounds = () => { const b = ski3d.getBounds(); return L.latLngBounds([b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]); };
let skiGlPopup = null; // a "Just forecast point" window on it
async function openSkiGl() {
  if (!skiMap || !skiGlWanted() || ski3d) return;
  const box = skiMap.getContainer();
  box.classList.add("ski-gl-under"); // the Leaflet map out of sight meanwhile, so it doesn't flash up first
  await showSki3d(true, { main: true, keepPanel: true });
  if (!skiGlMain()) box.classList.remove("ski-gl-under"); // MapLibre didn't load: the classic map it is, for now
}
function setSkiClassic(classic) {
  try { localStorage.setItem(SKI_GL_KEY, classic ? "classic" : "smooth"); } catch { /* this visit only */ }
  document.querySelectorAll(".ski-classic-btn").forEach(b => { b.hidden = !classic; });
  if (classic) { showSki3d(false); drawSkiMarkers(); } else openSkiGl();
}
// On the classic map, a button in the bottom right corner back to the smooth one
function skiClassicControl() {
  const ctl = L.control({ position: "bottomright" });
  ctl.onAdd = () => {
    const div = L.DomUtil.create("div", "ski-classic-btn");
    div.hidden = skiGlWanted();
    div.innerHTML = '<button type="button" title="Back to the smooth map">Smooth map</button>';
    div.firstChild.onclick = e => { e.stopPropagation(); setSkiClassic(false); };
    L.DomEvent.disableClickPropagation(div);
    return div;
  };
  return ctl;
}
// Its place, zoom, turn, base map and layers kept for next time, where the Leaflet map keeps them
function glSaveView() {
  if (!skiGlMain()) return;
  let v = {};
  try { v = JSON.parse(localStorage.getItem(SKI_MAP_VIEW_KEY)) || {}; } catch { /* a fresh one */ }
  const c = ski3d.getCenter(), { base, on } = ski3dCtx.layers;
  Object.assign(v, { lat: c.lat, lon: c.lng, zoom: ski3d.getZoom() + 1, bearing: Math.round(-ski3d.getBearing() * 10) / 10, base, hires: true, topoHr: true, topoStart: true });
  const keys = { contours: "contours", forest: "forest", slope: "slope", aspect: "aspect", sat: "sat", avy: "avy", sun: "sun", hours: "sunHours", snotel: "snotel", access: "access", names: "names" };
  Object.entries(keys).forEach(([id, key]) => { if (id in on) v[key] = !!on[id]; });
  try { localStorage.setItem(SKI_MAP_VIEW_KEY, JSON.stringify(v)); } catch { /* not saved */ }
}
// A Leaflet marker's picture (a divIcon) as a marker on the smooth map, at the same anchor; `onClick`
// makes it clickable (else clicks go through to the map), `title` its hover text
function glMarkerFromIcon(icon, ll, onClick = null, title = "") {
  const el = document.createElement("div");
  if (title) el.title = title;
  if (onClick) el.addEventListener("click", e => { e.stopPropagation(); onClick(); });
  else el.style.pointerEvents = "none";
  const m = new maplibregl.Marker({ element: el, anchor: "top-left" }).setLngLat([ll.lng, ll.lat]);
  glSetIcon(m, icon);
  return m.addTo(ski3d);
}
function glSetIcon(m, icon) {
  const o = icon.options, size = L.point(o.iconSize ?? [12, 12]), at = L.point(o.iconAnchor ?? [size.x / 2, size.y / 2]);
  m.getElement().innerHTML = `<div class="${o.className ?? ""}" style="position:relative;width:${size.x}px;height:${size.y}px">${o.html ?? ""}</div>`;
  m.setOffset([-at.x, -at.y]);
}
// The Leaflet map's buttons and boxes moved onto the smooth map, each into the same corner, a place
// left where it was so it goes back there when the smooth map closes (glRestoreControls). Ones the
// Leaflet map draws again meanwhile (the legend, the weekend's dates) are moved over as they come.
const SKI_GL_ADOPT = ".ski-dots-box, .ski-legend, .ski-weekend-dates, .ski-import-btn, .ski-name-btn, .ski-add-btn";
let skiGlAdopted = [], skiGlWatch = null;
function glAdopt(el) {
  if (!skiGlMain() || !(el instanceof Element) || !el.matches(SKI_GL_ADOPT)) return;
  const corner = ski3d.getContainer().querySelector(`.maplibregl-ctrl-bottom-${el.closest(".leaflet-right") ? "right" : "left"}`);
  if (!corner) return;
  const spot = document.createComment("on the smooth map");
  el.before(spot);
  const wrap = document.createElement("div");
  wrap.className = "maplibregl-ctrl ski-gl-adopted";
  wrap.append(el);
  corner.append(wrap);
  skiGlAdopted.push({ el, spot, wrap });
  glArrange();
}
function glAdoptControls() {
  const box = skiMap.getContainer().querySelector(".leaflet-control-container");
  if (!box) return;
  box.querySelectorAll(SKI_GL_ADOPT).forEach(glAdopt);
  skiGlWatch = new MutationObserver(list => list.forEach(r => r.addedNodes.forEach(glAdopt)));
  skiGlWatch.observe(box, { childList: true, subtree: true });
}
function glRestoreControls() {
  skiGlWatch?.disconnect();
  skiGlWatch = null;
  skiGlAdopted.forEach(({ el, spot, wrap }) => { if (el.parentElement === wrap) spot.replaceWith(el); else spot.remove(); wrap.remove(); });
  skiGlAdopted = [];
}
// The corners in the 2D map's order, top to bottom: the weekend's dates, the compass and zoom, Aa, +,
// 3D, import, "where am I", the dots box and Layers; on the right, the layers' boxes over the legend
const SKI_GL_ORDER = {
  "bottom-left": [".ski-weekend-dates", ".ski-3d-move", ".ski-name-btn", ".ski-add-btn", ".ski-3d-back", ".ski-import-btn", ".maplibregl-ctrl-geolocate", ".ski-dots-box", ".ski-3d-layers"],
  "bottom-right": [".ski-3d-boxes", ".ski-legend", ".maplibregl-ctrl-attrib"],
};
function glArrange() {
  Object.entries(SKI_GL_ORDER).forEach(([where, order]) => {
    const corner = ski3d?.getContainer().querySelector(`.maplibregl-ctrl-${where}`);
    if (!corner) return;
    [...corner.children].filter(c => c.classList.contains("ski-gl-adopted") && !c.firstElementChild).forEach(c => c.remove()); // a box drawn again elsewhere
    const rank = c => { const i = order.findIndex(s => c.matches(s) || c.querySelector(s)); return i < 0 ? order.length : i; };
    [...corner.children].sort((a, b) => rank(a) - rank(b)).forEach(c => corner.append(c));
  });
}
// The camera kept at the height of the ground under the map's middle while the ground is raised.
// MapLibre does this itself only for raised ground the map opened with; for ground raised later
// (the smooth map's 3D button) the camera stays at sea level and ends up inside the mountain (all
// ground up close, or only sky). So before tilting the camera's ground height is set from the heights
// under the middle, the zoom kept. After that it's held still while the map moves (changed mid-zoom,
// the view lurched by the ground's rise and fall under the middle, up to ~180 m a frame) and worked
// out again once a move ends, keeping the camera where it is (as MapLibre does itself)
function glKeepGround() {
  if (!ski3d?.getTerrain() || !ski3d.terrain || ski3d.isMoving()) return;
  const t = ski3d.transform, ground = ski3d.terrain.getElevationForLngLatZoom(ski3d.getCenter(), t.tileZoom);
  if (!Number.isFinite(ground) || Math.abs(ground - t.elevation) < 1) return;
  if (!t.elevation || ski3d.getPitch() < 1) { t.elevation = ground; ski3d.triggerRepaint(); return; } // not tilted yet: unseen
  const was = { zoom: t.zoom, center: t.center, elevation: t.elevation };
  t.recalculateZoom(ski3d.terrain);
  if (!Number.isFinite(t.zoom) || Math.abs(t.zoom - was.zoom) > 1.5) { t.zoom = was.zoom; t.center = was.center; t.elevation = ground; } // (never a jump)
  ski3d.triggerRepaint();
}
// ---------- Squares fetched ahead ----------
// A few at a time, and only while the map is still and what's on screen has loaded, so they never
// hold back what's being looked at. While the smooth map is flat: the ground heights 3D will want for
// the view (so pressing 3D finds them ready). In 3D: the heights and the Topo squares around the view,
// nearest first, out to GL_AHEAD_RINGS squares past what's showing, so moving about shows less
// loading. Heights and plain squares go into the browser's cache, built Topo squares are kept
// (glTileBlob). Imagery isn't fetched ahead (its terms of use).
const DEM_TILE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const GL_AHEAD_AT_ONCE = 2, GL_AHEAD_RINGS = 4;
const glAhead = { queue: [], done: new Set(), busy: 0, timer: 0 };
function glAheadPlan() {
  const map = ski3d;
  if (!map || !ski3dCtx) return;
  const c = map.getCenter(), z = map.getZoom(), jobs = [];
  // The squares at zoom zz in the rings r0..r1 squares out from the one in the middle
  const ring = (tpl, zz, r0, r1, step = 0) => {
    if (zz < 0) return;
    const n = 2 ** zz, s = Math.sin((c.lat * Math.PI) / 180);
    const cx = Math.floor(((c.lng + 180) / 360) * n), cy = Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n);
    for (let r = r0; r <= r1; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || cy + dy < 0 || cy + dy >= n) continue;
      jobs.push({ r: r + step, url: tpl.replace("{z}", zz).replace("{x}", (cx + dx + n) % n).replace("{y}", cy + dy) });
    }
  };
  const dz = Math.min(15, Math.floor(z - 1)); // the heights' finest zoom 3D asks for at this zoom
  if (!ski3dCtx.tilted) { // flat: what tilting here will need, whichever way it faces
    ring(DEM_TILE, dz, 0, 2); ring(DEM_TILE, dz - 1, 0, 1); ring(DEM_TILE, dz - 2, 0, 1); ring(DEM_TILE, 5, 0, 0);
  } else {
    ring(DEM_TILE, dz, 3, 2 + GL_AHEAD_RINGS); ring(DEM_TILE, dz - 1, 2, 1 + (GL_AHEAD_RINGS >> 1));
    const { info, layers } = ski3dCtx;
    Object.keys(info.bases).filter(n => glBaseShown(n, layers.base) && !/arcgisonline|planetarycomputer|^vector:/.test(info.bases[n])).forEach(n => {
      const bz = Math.min(info.baseMax?.[n] ?? 16, Math.floor(z)); // a zoom under the view's own: twice the ground for each square
      ring(info.bases[n], bz, 2, 1 + GL_AHEAD_RINGS);
    });
  }
  glAhead.queue = jobs.filter(j => !glAhead.done.has(j.url)).sort((a, b) => a.r - b.r);
  if (glAhead.done.size > 20000) glAhead.done.clear();
  clearTimeout(glAhead.timer);
  glAhead.timer = setTimeout(glAheadRun, 800); // once it's settled
}
function glAheadRun() {
  const map = ski3d;
  if (!map || !glAhead.queue.length) return;
  if (map.isMoving() || !map.areTilesLoaded()) { clearTimeout(glAhead.timer); glAhead.timer = setTimeout(glAheadRun, 500); return; }
  while (glAhead.busy < GL_AHEAD_AT_ONCE && glAhead.queue.length) {
    const { url } = glAhead.queue.shift();
    if (glAhead.done.has(url)) continue;
    glAhead.done.add(url);
    glAhead.busy++;
    const go = /^https?:/.test(url) ? fetch(url).then(r => r.blob()) : glTileBlob(url);
    go.catch(() => glAhead.done.delete(url)).finally(() => { glAhead.busy--; glAheadRun(); });
  }
}
// ---------- Peaks' names in 3D ----------
// Tilted, the Topo's own printed names lie smeared over the slopes, so the peaks in view are named in
// the air above them: a label on a thin stem standing on the summit (from the USGS place names,
// fetched by PEAK_CELL° squares and kept), higher peaks first, none closer than PEAK_GAP_PX on screen,
// and hidden while a ridge is in front of the summit. Redone when the map stops moving.
const PEAK_URL = "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/5/query";
const PEAK_CELL = 0.2, PEAK_MAX = 30, PEAK_GAP_PX = 80, PEAK_CELLS_MAX = 40;
const glPeakCells = new Map(); // "i,j" -> its summits, [{ key, name, lon, lat }]
const glPeakMarks = new Map(); // a summit's key -> its marker
function peakCell(i, j) {
  const key = `${i},${j}`;
  if (!glPeakCells.has(key)) {
    const w = i * PEAK_CELL, s = j * PEAK_CELL;
    const q = new URLSearchParams({ where: "gaz_featureclass='Summit'", geometry: `${w},${s},${w + PEAK_CELL},${s + PEAK_CELL}`, geometryType: "esriGeometryEnvelope",
      inSR: 4326, outSR: 4326, outFields: "gaz_name", returnGeometry: true, f: "json" });
    glPeakCells.set(key, fetch(`${PEAK_URL}?${q}`).then(r => r.json()).then(j => {
      const seen = new Set(); // (a peak on a county line is listed once for each county)
      return (j.features ?? []).flatMap(f => {
        const p = f.geometry?.points?.[0], name = f.attributes?.gaz_name;
        const k = p && name && `${name}|${p[0].toFixed(5)}|${p[1].toFixed(5)}`;
        if (!k || seen.has(k)) return [];
        seen.add(k);
        return [{ key: k, name, lon: p[0], lat: p[1] }];
      });
    }).catch(() => { glPeakCells.delete(key); return []; }));
  }
  return glPeakCells.get(key);
}
async function glPeaks() {
  const map = ski3d;
  const clear = () => { glPeakMarks.forEach(m => m.remove()); glPeakMarks.clear(); };
  if (!map || !ski3dCtx?.tilted || map.getPitch() < 15 || map.getZoom() < 10) return clear();
  const b = map.getBounds(), c = map.getCenter(), cells = [];
  for (let i = Math.floor(b.getWest() / PEAK_CELL); i <= Math.floor(b.getEast() / PEAK_CELL); i++)
    for (let j = Math.floor(b.getSouth() / PEAK_CELL); j <= Math.floor(b.getNorth() / PEAK_CELL); j++) cells.push([i, j]);
  const near = ([i, j]) => Math.hypot((i + 0.5) * PEAK_CELL - c.lng, (j + 0.5) * PEAK_CELL - c.lat);
  const lists = await Promise.all(cells.sort((p, q) => near(p) - near(q)).slice(0, PEAK_CELLS_MAX).map(([i, j]) => peakCell(i, j)));
  if (map !== ski3d || !ski3dCtx?.tilted || map.isMoving()) return;
  const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
  const shown = lists.flat().map(p => ({ ...p, at: map.project([p.lon, p.lat]), high: map.queryTerrainElevation([p.lon, p.lat]) ?? 0 }))
    .filter(p => p.at.x > 20 && p.at.x < W - 20 && p.at.y > 40 && p.at.y < H)
    .sort((p, q) => q.high - p.high)
    .reduce((kept, p) => (kept.length < PEAK_MAX && kept.every(k => Math.hypot(k.at.x - p.at.x, k.at.y - p.at.y) >= PEAK_GAP_PX) ? [...kept, p] : kept), []);
  const keys = new Set(shown.map(p => p.key));
  glPeakMarks.forEach((m, k) => { if (!keys.has(k)) { m.remove(); glPeakMarks.delete(k); } });
  shown.filter(p => !glPeakMarks.has(p.key)).forEach(p => {
    const el = document.createElement("div");
    el.className = "ski3d-peak";
    el.innerHTML = `<span>${escHtml(p.name)}</span><i></i>`;
    glPeakMarks.set(p.key, new maplibregl.Marker({ element: el, anchor: "bottom", opacityWhenCovered: "0" }).setLngLat([p.lon, p.lat]).addTo(map));
  });
}
// ---------- The vector Topo ----------
// The smooth maps' Topo is a vector map, drawn fresh at every zoom, so it's sharp however close, and
// its lettering stands upright in 3D instead of lying smeared over the slopes. All free, no key:
// roads, trails, streams, lakes, woods, lifts and named peaks from OpenStreetMap (OpenFreeMap's
// squares); the shading from the ground's heights (the same squares 3D stands on); contour lines in
// feet worked out from those heights in the browser (maplibre-contour). Hybrid uses the roads,
// trails and names over the imagery. Layer ids: "vt-" Topo's, "vh-" Hybrid's, "vb-" the borders (every base map), "vc-" the contour
// lines (the Contour lines layer, over any base map). On satellite the contours go white.
const VT_FONTS = { reg: ["Noto Sans Regular"], bold: ["Noto Sans Bold"], ital: ["Noto Sans Italic"] };
const VT_CREDIT = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
let glDemSrc = null;
function glContourTiles() { // the contour squares' address, or null if maplibre-contour didn't load
  if (!window.mlcontour) return null;
  if (!glDemSrc) {
    glDemSrc = new mlcontour.DemSource({ url: DEM_TILE, encoding: "terrarium", maxzoom: 13, worker: true });
    glDemSrc.setupMaplibre(maplibregl);
  }
  // Thin every 40 ft close in, a heavier labelled line every 200 ft; wider apart further out
  return glDemSrc.contourProtocolUrl({ multiplier: 3.28084, overzoom: 1, elevationKey: "ele", levelKey: "level", contourLayer: "contours",
    thresholds: { 9: [1000, 5000], 10: [500, 2500], 11: [200, 1000], 12: [200, 1000], 13: [100, 500], 14: [40, 200], 15: [40, 200] } });
}
function glVectorSources() {
  const contours = glContourTiles();
  return {
    osm: { type: "vector", url: "https://tiles.openfreemap.org/planet", attribution: VT_CREDIT },
    shade: { type: "raster-dem", tiles: [DEM_TILE], encoding: "terrarium", tileSize: 256, maxzoom: 15 },
    ...(contours ? { contours: { type: "vector", tiles: [contours], maxzoom: 15 } } : {}),
    drainages: { type: "geojson", data: new URL(DRAINAGES_URL, location.href).href, attribution: "Drainage names: USGS GNIS" },
  };
}
// The named drainages of Millcreek, Big and Little Cottonwood (drainages.geojson): official names
// from USGS GNIS (public domain), each line traced down its valley floor on the ground's heights
// and smoothed; basins as points. A faint line with its name in the middle, reading up it, from
// zoom 11.5; names hidden rather than crossing other names. Slate blue on maps, white over imagery.
const DRAINAGES_URL = "drainages.geojson?v=1";
const DR_INK = "#3f6584";
// The borders: admin level, name, colour on the Topo, colour over imagery, width at zoom 4 and 12
const BORDER_INK = [[4, "state", "#8a7d9c", "#e4dcf2", 0.8, 1.8], [2, "country", "#6e5a85", "#f1ebfb", 1.4, 3]];
// Its layers in two parts: what lies under the overlays (ground, shading, water, roads, trails), and
// its lettering, over them
function glVectorLayers() {
  const F = VT_FONTS, osm = (id, layer, more) => ({ id, source: "osm", "source-layer": layer, ...more });
  const zw = (a, b) => ["interpolate", ["linear"], ["zoom"], 10, a, 16, b];
  const cls = list => ["in", ["get", "class"], ["literal", list]];
  const road = (p, list, color, edge, w) => [
    osm(`${p}-road-${list[0]}-edge`, "transportation", { type: "line", filter: cls(list), layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": edge, "line-width": zw(w * 0.6 + 1, w * 2.2 + 2) } }),
    osm(`${p}-road-${list[0]}`, "transportation", { type: "line", filter: cls(list), layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": color, "line-width": zw(w * 0.6, w * 2.2) } }),
  ];
  const minor = ["minor", "service", "tertiary"], major = ["primary", "secondary", "trunk", "motorway"];
  const under = [
    { id: "vt-ground", type: "background", paint: { "background-color": "#f4f2ea" } },
    osm("vt-wood", "landcover", { type: "fill", filter: ["==", ["get", "class"], "wood"], paint: { "fill-color": "#c9ddb8", "fill-opacity": 0.85 } }),
    osm("vt-grass", "landcover", { type: "fill", filter: cls(["grass", "scrub"]), paint: { "fill-color": "#e4ebd3", "fill-opacity": 0.7 } }),
    osm("vt-rock", "landcover", { type: "fill", filter: cls(["rock", "bare_rock", "scree", "sand"]), paint: { "fill-color": "#e3dfd8" } }),
    osm("vt-ice", "landcover", { type: "fill", filter: cls(["ice", "glacier"]), paint: { "fill-color": "#ffffff" } }),
    osm("vt-town", "landuse", { type: "fill", filter: cls(["residential", "commercial", "industrial"]), paint: { "fill-color": "#e6e2dc" } }),
    { id: "vt-shade", type: "hillshade", source: "shade", paint: { "hillshade-exaggeration": 0.45, "hillshade-shadow-color": "#4d4a52",
      "hillshade-highlight-color": "#ffffff", "hillshade-accent-color": "#6b6670" } },
    osm("vt-water", "water", { type: "fill", paint: { "fill-color": "#a9cbe6" } }),
    osm("vt-stream", "waterway", { type: "line", paint: { "line-color": "#6fa8d6", "line-width": zw(0.6, 1.8) } }),
    ...(glDemSrc ? [{ id: "vc-line", type: "line", source: "contours", "source-layer": "contours",
      paint: { "line-color": "#6e6e6e", "line-opacity": ["match", ["get", "level"], 1, 0.4, 0.25], "line-width": ["match", ["get", "level"], 1, 1, 0.7] } }] : []),
    osm("vt-building", "building", { type: "fill", minzoom: 14, paint: { "fill-color": "#cfc8bf" } }),
    ...road("vt", minor, "#ffffff", "#b5ada2", 1.2),
    ...road("vt", major, "#f6cf8c", "#c4955a", 2),
    osm("vt-track", "transportation", { type: "line", filter: ["==", ["get", "class"], "track"], paint: { "line-color": "#8a6a4a", "line-width": 1.2, "line-dasharray": [3, 2] } }),
    osm("vt-path", "transportation", { type: "line", filter: ["==", ["get", "class"], "path"], paint: { "line-color": "#b0412e", "line-width": zw(0.8, 1.6), "line-dasharray": [2, 1.5] } }),
    osm("vt-lift", "transportation", { type: "line", filter: ["==", ["get", "class"], "aerialway"], paint: { "line-color": "#333333", "line-width": 1 } }),
    // State and country borders (on land only), purple-grey dash-dot, the country ones heavier; on
    // every base map ("vb-"), light lilac over the imagery (BORDER_INK, glVectorShow)
    ...BORDER_INK.map(([lvl, name, color, , a, b]) =>
      osm(`vb-border-${name}`, "boundary", { type: "line", filter: ["all", ["==", ["get", "admin_level"], lvl], ["!=", ["get", "maritime"], 1]],
        layout: { "line-join": "round" }, paint: { "line-color": color, "line-opacity": 0.8, "line-width": ["interpolate", ["linear"], ["zoom"], 4, a, 12, b], "line-dasharray": [4, 2, 1, 2] } })),
    // Hybrid: over the imagery, light lines with dark edges
    osm("vh-stream", "waterway", { type: "line", minzoom: 11, paint: { "line-color": "#8fc3ee", "line-opacity": 0.8, "line-width": zw(0.6, 1.6) } }),
    ...road("vh", minor, "rgba(255,255,255,0.75)", "rgba(20,21,23,0.35)", 0.9),
    ...road("vh", major, "#f6d58f", "rgba(20,21,23,0.45)", 1.6),
    osm("vh-path", "transportation", { type: "line", filter: cls(["path", "track"]), paint: { "line-color": "#ffb38a", "line-width": zw(0.8, 1.6), "line-dasharray": [2, 1.5] } }),
    osm("vh-lift", "transportation", { type: "line", filter: ["==", ["get", "class"], "aerialway"], paint: { "line-color": "#ffffff", "line-width": 1 } }),
    // The named drainages' lines, over any base map (DRAINAGES_URL)
    { id: "vd-line", type: "line", source: "drainages", minzoom: 11.5, filter: ["==", ["geometry-type"], "LineString"], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": DR_INK, "line-opacity": 0.55, "line-width": 1.1 } },
  ];
  const label = (p, dark) => {
    const ink = dark ? "#ffffff" : "#3b3530", halo = dark ? "rgba(20,21,23,0.85)" : "#ffffff";
    return [
      osm(`${p}-road-name`, "transportation_name", { type: "symbol", minzoom: 13, layout: { "symbol-placement": "line", "text-field": ["get", "name"], "text-font": F.reg, "text-size": 10.5 },
        paint: { "text-color": dark ? "#ffffff" : "#555555", "text-halo-color": halo, "text-halo-width": 1.5 } }),
      osm(`${p}-water-name`, "waterway", { type: "symbol", minzoom: 13, layout: { "symbol-placement": "line", "text-field": ["get", "name"], "text-font": F.ital, "text-size": 10.5 },
        paint: { "text-color": dark ? "#cfe6ff" : "#3d78ad", "text-halo-color": dark ? halo : "#f4f2ea", "text-halo-width": 1.5 } }),
      // Named peaks with their height (in 3D they're named in the air instead: glPeaks)
      osm(`${p}-peak`, "mountain_peak", { type: "symbol", filter: ["all", ["has", "name"], ["!=", ["get", "name"], ""]],
        layout: { "text-field": ["concat", "▲ ", ["get", "name"], ["case", [">", ["coalesce", ["get", "ele_ft"], 0], 0], ["concat", "\n", ["number-format", ["get", "ele_ft"], {}], " ft"], ""]],
          "text-font": F.bold, "text-size": 11, "text-anchor": "bottom", "text-offset": [0, -0.2] },
        paint: { "text-color": ink, "text-halo-color": halo, "text-halo-width": 1.6 } }),
      osm(`${p}-place`, "place", { type: "symbol", layout: { "text-field": ["get", "name"], "text-font": F.bold, "text-size": 12.5 },
        paint: { "text-color": dark ? "#ffffff" : "#222222", "text-halo-color": halo, "text-halo-width": 1.8 } }),
    ];
  };
  const over = [
    // The heights sit in the line itself, close in only: the line's own grey, a wide halo of the
    // ground's colour cutting the line where the number sits
    ...(glDemSrc ? [{ id: "vc-label", type: "symbol", source: "contours", "source-layer": "contours", filter: ["==", ["get", "level"], 1], minzoom: 13,
      layout: { "symbol-placement": "line", "text-field": ["number-format", ["get", "ele"], {}], "text-font": F.reg, "text-size": 9.5,
        "text-letter-spacing": 0.05, "symbol-spacing": 350, "text-padding": 4, "text-max-angle": 25 },
      paint: { "text-color": "#5f5f5f", "text-opacity": 0.8, "text-halo-color": "#f4f2ea", "text-halo-width": 2.5 } }] : []),
    // The drainages' names: small, reading up each one from its mouth, never over other names
    ...[["vd-name", "LineString", { "symbol-placement": "line-center", "text-keep-upright": false, "text-max-angle": 40 }], ["vd-basin", "Point", {}]].map(([id, type, more]) => ({
      id, type: "symbol", source: "drainages", minzoom: 11.5, filter: ["==", ["geometry-type"], type],
      layout: { "text-field": ["get", "name"], "text-font": F.reg, "text-size": ["interpolate", ["linear"], ["zoom"], 11.5, 9, 15, 11.5], "text-letter-spacing": 0.04, "text-padding": 4, ...more },
      paint: { "text-color": DR_INK, "text-opacity": 0.85, "text-halo-color": "rgba(255,255,255,0.85)", "text-halo-width": 1.4 } })),
    ...label("vt", false), ...label("vh", true),
  ];
  return { under, over };
}
// Whether one of its layers shows, for the base map picked, the layers on, and tilted or flat
function glVectorShown(id, ctx = ski3dCtx) {
  const { layers: { base, on }, tilted } = ctx;
  if (/-peak$/.test(id) && tilted) return false; // in the air instead (glPeaks)
  if (id.startsWith("vt-")) return base === "Topo";
  if (id.startsWith("vh-")) return base === "Hybrid";
  if (id.startsWith("vc-")) return !!on.contours;
  return true;
}
function glVectorShow() {
  if (!ski3d?.getStyle()) return;
  const img = ski3dCtx.layers.base !== "Topo";
  ski3d.getStyle().layers.filter(l => /^v[thc]-/.test(l.id)).forEach(l => ski3d.setLayoutProperty(l.id, "visibility", glVectorShown(l.id) ? "visible" : "none"));
  // The borders on every base map: purple-grey on the Topo, light lilac over imagery
  BORDER_INK.forEach(([, name, topo, light]) => {
    if (ski3d.getLayer(`vb-border-${name}`)) ski3d.setPaintProperty(`vb-border-${name}`, "line-color", img ? light : topo);
  });
  // The drainages slate blue on the Topo, white over imagery
  if (ski3d.getLayer("vd-line")) ski3d.setPaintProperty("vd-line", "line-color", img ? "#ffffff" : DR_INK);
  ["vd-name", "vd-basin"].filter(id => ski3d.getLayer(id)).forEach(id => {
    ski3d.setPaintProperty(id, "text-color", img ? "#ffffff" : DR_INK);
    ski3d.setPaintProperty(id, "text-halo-color", img ? "rgba(20,21,23,0.75)" : "rgba(255,255,255,0.85)");
  });
  // The contour lines grey on the Topo, white over imagery
  if (ski3d.getLayer("vc-line")) ski3d.setPaintProperty("vc-line", "line-color", img ? "#ffffff" : "#6e6e6e");
  if (ski3d.getLayer("vc-label")) {
    ski3d.setPaintProperty("vc-label", "text-color", img ? "#ffffff" : "#5f5f5f");
    ski3d.setPaintProperty("vc-label", "text-halo-color", img ? "rgba(20,21,23,0.75)" : "#f4f2ea");
  }
}
// While flat, an invisible hillshade over the "dem" source makes MapLibre load the ground's heights
// for the view, so 3D has them at once. Taken off before the ground is raised (the terrain then
// uses the same loaded squares, and MapLibre wants no hillshade on its terrain's source), put back flat.
const DEM_WARM = { id: "dem-warm", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0,
  "hillshade-shadow-color": "rgba(0,0,0,0)", "hillshade-highlight-color": "rgba(0,0,0,0)", "hillshade-accent-color": "rgba(0,0,0,0)" } };
const GL_COVER_MS = 3500; // the longest the flat picture waits over the map for the raised ground
// Going 3D: until the raised ground is drawn, MapLibre shows the sky colour where it isn't yet, so
// a still of the flat map stays over it (glCoverFlat), fading off once the ground is in, then it tilts
function glCoverFlat(map) {
  const canvas = map.getCanvas();
  let url = null;
  // (drawn again right now, so the picture can still be read back before the browser shows it)
  try { map.redraw(); url = canvas.toDataURL("image/jpeg", 0.85); } catch { /* none: no cover */ }
  if (!url || url.length < 2000) return null; // (a blank canvas reads back as next to nothing)
  const img = document.createElement("img");
  img.className = "ski-gl-cover";
  img.alt = "";
  img.src = url;
  canvas.after(img); // over the map, under the markers and buttons
  let gone = false;
  const off = (fade = true) => {
    if (gone) return;
    gone = true;
    map.off("movestart", moved);
    if (!fade) { img.remove(); return; }
    img.classList.add("off");
    setTimeout(() => img.remove(), 350);
  };
  const moved = e => { if (e.originalEvent) off(false); }; // dragged meanwhile: the still would be out of place
  map.on("movestart", moved);
  return off;
}
// 3D on (tilted, the ground raised) or off (flat, no tilting: two fingers or the right mouse button
// only turn it)
function glSetTilted(on, animate = true) {
  if (!skiGlMain()) return;
  ski3dCtx.tilted = on;
  const div = ski3d.getContainer();
  div.classList.toggle("ski-gl-flat", !on);
  div.querySelectorAll(".ski-3d-back button").forEach(b => {
    b.innerHTML = `<b>${on ? "2D" : "3D"}</b>`;
    b.title = on ? "Lay the map flat" : "See the map in 3D";
    b.setAttribute("aria-label", b.title);
  });
  glVectorShow(); // (peaks named in the air instead, tilted)
  if (on) {
    const map = ski3d, t0 = Date.now();
    const uncover = animate ? glCoverFlat(map) : null; // the flat map stays in sight meanwhile
    const btns = div.querySelectorAll(".ski-3d-back button");
    if (uncover) btns.forEach(b => b.classList.add("ski-3d-wait"));
    const done = () => { btns.forEach(b => b.classList.remove("ski-3d-wait")); uncover?.(); };
    if (map.getLayer("dem-warm")) map.removeLayer("dem-warm");
    map.setMaxPitch(80);
    map.setTerrain({ source: "dem", exaggeration: 1.2 });
    // The camera has to be up at the ground's height before tilting (glKeepGround), so once the
    // heights under the middle are in (up to 3 s), it goes up, keeping the zoom; once the raised
    // ground is drawn (the map idle, at most GL_COVER_MS in all), the flat still fades and it tilts
    const ready = () => map.queryTerrainElevation(map.getCenter()) != null || Date.now() - t0 > 3000;
    const raise = () => {
      if (map !== ski3d || !ski3dCtx.tilted) { done(); return; }
      if (!ready()) { setTimeout(raise, 80); return; }
      glKeepGround();
      if (!uncover) { done(); if (animate) map.easeTo({ pitch: 60, duration: 1000 }); return; }
      let went = false;
      const go = () => {
        if (went) return;
        went = true;
        clearTimeout(limit);
        done();
        if (map === ski3d && ski3dCtx.tilted) map.easeTo({ pitch: 60, duration: 1000 });
      };
      const limit = setTimeout(go, Math.max(300, GL_COVER_MS - (Date.now() - t0)));
      map.once("idle", () => requestAnimationFrame(go)); // (a frame more, so the ground is on screen)
      map.triggerRepaint();
    };
    raise();
    return;
  }
  ski3dCtx.lines = ski3dLines; // a previewed line's GPS tracks go
  ski3d.getSource("ski-lines")?.setData(ski3dLines());
  // Flat again: no raised ground, and the camera back at sea level, as the flat map has it
  const flat = () => {
    if (!skiGlMain() || ski3dCtx.tilted) return;
    ski3d.setTerrain(null);
    ski3d.transform.elevation = 0;
    ski3d.setMaxPitch(0);
    if (!ski3d.getLayer("dem-warm")) ski3d.addLayer(DEM_WARM, ski3d.getStyle().layers[1]?.id); // heights loading again for next time (just over the sky)
    ski3d.triggerRepaint();
  };
  if (animate && ski3d.getPitch() > 0) { ski3d.easeTo({ pitch: 0, duration: 600 }); ski3d.once("moveend", flat); } else flat();
}
// Area names on the smooth map: each a marker lying on the ground (turning and tilting with it),
// sized for the zoom as it changes (mapNamePx), under the lines' markers; clicked, edited (editMapName)
let skiGlNames = [], skiGlNamesEditing = null;
function glNameMarker(n, draggable = false) {
  const el = document.createElement("div");
  el.className = "map-name";
  el.innerHTML = mapNameIcon(n).options.html;
  return new maplibregl.Marker({ element: el, draggable, rotationAlignment: "map", pitchAlignment: "map" }).setLngLat([n.lon, n.lat]).addTo(ski3d);
}
const glSizeName = (m, n) => { const span = m.getElement().firstElementChild; if (span) span.style.fontSize = `${mapNamePx(n, ski3d.getZoom() + 1).toFixed(1)}px`; };
const glSizeMapNames = () => { skiGlNames.forEach(({ m, n }) => glSizeName(m, n)); glSizeZoneNames(); }; // every frame of a zoom
function glDrawMapNames() {
  skiGlNames.forEach(({ m }) => m.remove());
  skiGlNames = [];
  glDrawZones(); // the area zones, drawn by the map itself
  if (!skiGlMain() || ski3dCtx.layers.on.names === false) return;
  loadMapNames().filter(n => n.id !== skiGlNamesEditing && !isZone(n)).forEach(n => {
    const m = glNameMarker(n);
    m.getElement().addEventListener("click", e => {
      e.stopPropagation();
      if (skiPointPicker) { skiPointPicker(L.latLng(n.lat, n.lon)); return; } // drawing a line: the tap is its point
      if (skiAdding || skiPopupOpen || skiPanelLine) return;
      editMapName(L.latLng(n.lat, n.lon), n);
    });
    glSizeName(m, n);
    skiGlNames.push({ m, n });
  });
}
// The name being edited, on the smooth map (as leafletNameEditor does on the 2D map). Angles are as
// on a north-up map, so the map's turn is taken off on screen and added back from the handle.
function glNameEditor(n, moved, turned) {
  const map = ski3d;
  skiGlNamesEditing = n.id;
  glDrawMapNames();
  const preview = glNameMarker(n, true);
  const el = document.createElement("div");
  el.className = "map-name-handle";
  el.innerHTML = '<span title="Drag to turn">⟳</span>';
  const handle = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([n.lon, n.lat]).addTo(map);
  [preview.getElement(), el].forEach(x => x.addEventListener("click", e => e.stopPropagation())); // not a map click, which would close the window
  const placeHandle = () => { // just past the name's right-hand end, along it
    const span = preview.getElement().firstElementChild, half = (span?.offsetWidth ?? 40) / 2;
    const c = map.project(preview.getLngLat()), r = ((n.angle - map.getBearing()) * Math.PI) / 180, d = half + 18;
    handle.setLngLat(map.unproject([c.x + Math.cos(r) * d, c.y + Math.sin(r) * d]));
  };
  preview.on("drag", placeHandle);
  preview.on("dragend", () => { moved(preview.getLngLat()); placeHandle(); });
  handle.on("drag", () => {
    const c = map.project(preview.getLngLat()), p = map.project(handle.getLngLat());
    turned(wrapAngle((Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI + map.getBearing())); // any way round, upside down too
  });
  handle.on("dragend", placeHandle);
  const onZoom = () => { glSizeName(preview, n); placeHandle(); };
  map.on("zoom", onZoom);
  map.on("rotate", placeHandle);
  return {
    zoom: () => map.getZoom() + 1,
    show() {
      const e = preview.getElement();
      e.innerHTML = mapNameIcon(n).options.html;
      e.classList.add("map-name-editing");
      glSizeName(preview, n);
      placeHandle();
    },
    turn: a => preview.getElement().firstElementChild?.style.setProperty("transform", `translate(-50%,-50%) rotate(${a}deg)`),
    nudge(dx, dy) {
      const c = map.project(preview.getLngLat()), ll = map.unproject([c.x + dx, c.y + dy]);
      preview.setLngLat(ll);
      moved(ll);
      placeHandle();
    },
    close() {
      preview.remove();
      handle.remove();
      map.off("zoom", onZoom);
      map.off("rotate", placeHandle);
      if (skiGlNamesEditing === n.id) skiGlNamesEditing = null;
      glDrawMapNames();
    },
  };
}
// The lines' widths as on the 2D map (skiRouteWidth: full width from Leaflet's zoom 15, the smooth
// map's 14, three quarters as wide each level out, down to a hairline), bold in Ski lines mode;
// lines with no `bold` (a line's GPS tracks in Preview line) as 3D always drew them
const skiGlWidth = edge => ["interpolate", ["linear"], ["zoom"], ...[10, 11, 12, 13, 14].flatMap(g => {
  const f = Math.min(1, 0.75 ** (14 - g)), w = base => { const line = Math.max(1, base * f); return edge ? line + Math.max(1, 1.5 * f) : line; };
  return [g, ["case", ["==", ["get", "bold"], true], w(1.9), ["==", ["get", "bold"], false], w(1.4), edge ? 5 : 2.5]]; // (thin and sharp, no edge: ski-edge)
})];
// The lines' names written on the lines themselves, like a trail's name on a paper map: in the line's
// colour (skiNameInk) with a thin white edge, so the line looks broken around the letters, small
// (skiGlNamePx). Each copy is locked to one spot on its line, so a name never slides or jumps as the
// map moves: the line's middle, then, zoomed in further, its quarters, then its eighths, and so on,
// each set shown once its copies are far enough apart on screen (SKI_NAME_GAP_PX, and more than a
// name's length). A copy is shown only where the whole name fits along the line. All drawn into one
// SVG over the map, under the markers, and redrawn on every frame (skiGlNamesDraw), so never lagging.
const SKI_GL_FONTS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf"; // (VT_FONTS)
const SKI_NAME_GAP_PX = 170, SKI_NAME_LEVELS = 7, SVG_NS = "http://www.w3.org/2000/svg";
const SKI_NAME_HIDE = 0.006; // how much further than the ground a name's spot may be and still show (MapLibre's markers' allowance)
const SKI_NAME_SIZES = [[9, 6.5], [11, 7], [12, 7.6], [13, 8.3], [14, 9], [16, 9.5]]; // map zoom, letter px
function skiGlNamePx(z) {
  const s = SKI_NAME_SIZES, i = s.findIndex(([g]) => g > z);
  if (i < 0) return s.at(-1)[1];
  if (i === 0) return s[0][1];
  const [g0, p0] = s[i - 1], [g1, p1] = s[i];
  return p0 + ((p1 - p0) * (z - g0)) / (g1 - g0);
}
let skiGlLineNames = null; // { map, svg, measure, widths, pool, lines }
// The names for the lines drawn (skiGlLabels), each with its ground distance along it
function skiGlNamesSet(fc) {
  const map = ski3d;
  if (!map) return;
  let st = skiGlLineNames;
  if (!st || st.map !== map) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "ski-gl-names");
    map.getCanvas().after(svg); // under the markers (pins, weather strips, zone names)
    const measure = document.createElementNS(SVG_NS, "text");
    measure.setAttribute("class", "ski-gl-measure");
    svg.append(measure);
    st = skiGlLineNames = { map, svg, measure, widths: new Map(), pool: [], lines: [] };
    document.fonts?.ready.then(() => { st.widths.clear(); skiGlNamesDraw(); }); // measured again in the page's font
  }
  st.lines = fc.features.map(f => {
    const c = f.geometry.coordinates, cum = [0];
    const kx = 111320 * Math.cos(((c[0]?.[1] ?? 40) * Math.PI) / 180), ky = 110540;
    for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot((c[i][0] - c[i - 1][0]) * kx, (c[i][1] - c[i - 1][1]) * ky));
    const lons = c.map(p => p[0]), lats = c.map(p => p[1]);
    return { name: f.properties.name, color: f.properties.color, c, cum,
      box: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)] };
  }).filter(l => l.c.length > 1 && l.cum.at(-1) > 0);
  skiGlNamesDraw();
}
function skiGlNamesDraw() {
  const st = skiGlLineNames, map = ski3d;
  if (!st || st.map !== map) return;
  const z = map.getZoom(), px = skiGlNamePx(z), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
  const b = map.getBounds(), padX = (b.getEast() - b.getWest()) * 0.3, padY = (b.getNorth() - b.getSouth()) * 0.3;
  const mpp = (40075016.7 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / 2 ** (z + 9); // metres a pixel
  const width = name => {
    if (!st.widths.has(name)) { st.measure.textContent = name; st.widths.set(name, st.measure.getComputedTextLength() + 4); }
    return (st.widths.get(name) * px) / 10; // measured at 10 px
  };
  const tr = map.getTerrain() && map.getPitch() > 1 ? map.terrain : null; // (flat: nothing hides them)
  let used = 0;
  for (const l of st.lines) {
    const [w0, s0, e0, n0] = l.box;
    if (e0 < b.getWest() - padX || w0 > b.getEast() + padX || n0 < b.getSouth() - padY || s0 > b.getNorth() + padY) continue;
    // Its corners about every 5 px on screen, projected
    const n = l.c.length, ground = l.cum.at(-1), step = Math.max(1, Math.floor((5 * mpp) / (ground / (n - 1))));
    const idx = [];
    for (let i = 0; i < n - 1; i += step) idx.push(i);
    idx.push(n - 1);
    const pts = idx.map(i => map.project(l.c[i])), scum = [0];
    for (let j = 1; j < pts.length; j++) scum.push(scum[j - 1] + Math.hypot(pts[j].x - pts[j - 1].x, pts[j].y - pts[j - 1].y));
    const total = scum.at(-1), w = width(l.name);
    if (!(total > w + 8)) continue;
    const at = s => { // the screen point s px along it
      let lo = 0, hi = scum.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (scum[m] <= s) lo = m; else hi = m; }
      const f = (s - scum[lo]) / (scum[hi] - scum[lo] || 1);
      return { j: lo, f, x: pts[lo].x + f * (pts[hi].x - pts[lo].x), y: pts[lo].y + f * (pts[hi].y - pts[lo].y) };
    };
    // In 3D, whether the ground hides that screen point's spot on the line (a ridge in front of it):
    // its depth from the camera against the ground's drawn there, as MapLibre's markers do
    const hidden = p => {
      if (!tr || p.x < 0 || p.y < 0 || p.x >= W || p.y >= H) return false;
      const A = l.c[idx[p.j]], B = l.c[idx[Math.min(p.j + 1, idx.length - 1)]];
      const ll = new maplibregl.LngLat(A[0] + p.f * (B[0] - A[0]), A[1] + p.f * (B[1] - A[1]));
      const ground = tr.depthAtPoint({ x: Math.round(p.x), y: Math.round(p.y) });
      return map.transform.lngLatToCameraDepth(ll, tr.getElevationForLngLatZoom(ll, map.transform.tileZoom)) - ground > SKI_NAME_HIDE;
    };
    const need = Math.max(SKI_NAME_GAP_PX, w + 60);
    for (let lv = 0; lv < SKI_NAME_LEVELS; lv++) {
      const parts = 2 ** (lv + 1);
      if (lv && total / parts < need) break;
      for (let k = 1; k < parts; k += 2) {
        // The spot, fixed on the ground, and where it is along the line on screen
        const d = (k / parts) * ground;
        let lo = 0, hi = idx.length - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (l.cum[idx[m]] <= d) lo = m; else hi = m; }
        const g0 = l.cum[idx[lo]], g1 = l.cum[idx[hi]];
        const s = scum[lo] + ((d - g0) / (g1 - g0 || 1)) * (scum[hi] - scum[lo]);
        if (s - w / 2 < 3 || s + w / 2 > total - 3) continue; // the whole name doesn't fit there
        const a = at(s - w / 2 - 6), c = at(s + w / 2 + 6), mid = at(s);
        if (mid.x < -w || mid.x > W + w || mid.y < -w || mid.y > H + w) continue;
        if (hidden(mid) || hidden(a) || hidden(c)) continue; // any of it behind a ridge
        let sub = [a, ...pts.slice(a.j + 1, c.j + 1), c];
        if (c.x < a.x) sub = sub.reverse(); // read upright
        let el = st.pool[used];
        if (!el) {
          const path = document.createElementNS(SVG_NS, "path"), text = document.createElementNS(SVG_NS, "text"), tp = document.createElementNS(SVG_NS, "textPath");
          path.id = `ski-name-path-${used}`;
          tp.setAttribute("href", `#${path.id}`);
          tp.setAttribute("startOffset", "50%");
          tp.setAttribute("text-anchor", "middle");
          text.append(tp);
          st.svg.append(path, text);
          el = st.pool[used] = { path, text, tp };
        }
        used++;
        el.path.setAttribute("d", `M${sub.map(p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}`);
        if (el.tp.textContent !== l.name) el.tp.textContent = l.name;
        el.text.setAttribute("fill", l.color || "#1f4e8c");
        el.text.style.fontSize = `${px.toFixed(2)}px`;
        el.text.style.strokeWidth = `${(px * 0.2).toFixed(2)}px`; // a thin white halo (.ski-gl-names text)
        el.text.style.display = "";
      }
    }
  }
  for (let i = used; i < st.pool.length; i++) st.pool[i].text.style.display = "none";
}

// ---------- The 3D view's layers ----------
// The same layers as the 2D map it came from (topoMap's layers3d), each switched on and off in 3D
// with the Layers button at the bottom of the left corner, and handed back to 2D on leaving
// (apply3d). The base maps and the tile layers are all there from the start, shown or hidden; Sun
// and shade, Sun hours and Avalanche danger are drawn in 3D the first time they're switched on:
// the sun layers from the same work as in 2D (sunTileValues), handed to MapLibre as pictures
// through a made-up "wtsun://" address, and the avalanche zones as shapes. Their boxes (day,
// time, colours) and the avalanche key sit in the bottom right corner.
let ski3dCtx = null; // { from: the Leaflet map, info: its layers3d(), layers: { base, on }, ... }
const SKI3D_ORDER = ["sat", "contours", "slope", "aspect", "sun", "hours", "avy-fill", "avy-line", "avy-x", "snotel", "access"];
// The first layer drawn above `id` that's there, to add `id` under it (the drawn lines above all)
const ski3dBefore = id => SKI3D_ORDER.slice(SKI3D_ORDER.indexOf(id) + 1).find(l => ski3d.getLayer(l)) ?? (ski3d.getLayer("route-edge") ? "route-edge" : "ski-edge"); // (under the routes too)
let sunProtocol = false, ski3dSunBusy = 0;
function addSunProtocol() {
  if (sunProtocol) return;
  sunProtocol = true;
  // wtsun://mode/day/minute/most/z/x/y: one square of a sun layer as a picture
  maplibregl.addProtocol("wtsun", async params => {
    const [mode, d, minute, most, z, x, y] = params.url.replace("wtsun://", "").split("/");
    const [Y, M, D] = d.split("-").map(Number);
    ski3dSunBusy++; ski3dDrawBusy();
    try {
      const vals = await sunTileValues(mode, new Date(Y, M - 1, D), Number(minute), { z: +z, x: +x, y: +y });
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = SUN_N[mode];
      sunPaint(canvas, mode, vals, Number(most));
      const blob = await new Promise(ok => canvas.toBlob(ok, "image/png"));
      return { data: await blob.arrayBuffer() };
    } finally { ski3dSunBusy--; ski3dDrawBusy(); }
  });
}
const ski3dDrawBusy = () => document.querySelectorAll("#ski-map-3d .sun-busy").forEach(el => { el.textContent = ski3dSunBusy ? "Working it out…" : ""; });
function ski3dSunTiles(mode) {
  const st = sunState[mode], c = ski3d.getCenter();
  return `wtsun://${mode}/${dayInput(st.day)}/${mode === "sun" ? st.minute : 0}/${sunDayHours(st.day, c.lat, c.lng)}/{z}/{x}/{y}`;
}
// A sun layer on or off, or drawn again for a new day or time
function ski3dSun(mode, yes) {
  const src = ski3d.getSource(mode);
  if (!yes) { if (ski3d.getLayer(mode)) ski3d.removeLayer(mode); if (src) ski3d.removeSource(mode); return; }
  if (src?.setTiles) { src.setTiles([ski3dSunTiles(mode)]); return; }
  if (src) { ski3d.removeLayer(mode); ski3d.removeSource(mode); }
  addSunProtocol();
  ski3d.addSource(mode, { type: "raster", tiles: [ski3dSunTiles(mode)], tileSize: 256, minzoom: 9, maxzoom: 17 });
  ski3d.addLayer({ id: mode, type: "raster", source: mode, paint: { "raster-opacity": mode === "sun" ? 0.6 : 0.62, "raster-fade-duration": 0 } }, ski3dBefore(mode));
}
// Avalanche danger: the zones filled (fading as it zooms in, as in 2D), the ✕ over zones with a
// persistent weak layer and the "?" where it can't be told, asked for nearest the middle first
let ski3dAvyMarks = [];
const ski3dAvyFill = ["interpolate", ["linear"], ["zoom"], 6, ["case", ["get", "rated"], 0.55, 0.27], 8, ["case", ["get", "rated"], 0.45, 0.22],
  9, ["case", ["get", "rated"], 0.32, 0.16], 10, ["case", ["get", "rated"], 0.2, 0.1], 11, ["case", ["get", "rated"], 0.06, 0.03]];
const ski3dAvyQSize = () => { const z = ski3d.getZoom() + 1; return z <= 5 ? 18 : z <= 7 ? 28 : z <= 9 ? 44 : 64; };
function ski3dAvyQs() {
  const size = ski3dAvyQSize(), hide = ski3d.getZoom() >= 11 || !ski3dCtx.layers.on.avy;
  ski3dAvyMarks.forEach(m => { const s = m.getElement().firstChild; s.style.fontSize = `${size}px`; m.getElement().style.display = hide ? "none" : ""; });
}
async function ski3dAvy(yes) {
  if (ski3d.getLayer("avy-fill")) {
    ["avy-fill", "avy-line", "avy-x"].forEach(l => ski3d.setLayoutProperty(l, "visibility", yes ? "visible" : "none"));
    ski3dAvyQs();
    return;
  }
  if (!yes) return;
  let zones;
  try { zones = (await avyAllZones()).features.filter(z => z.geometry); } catch { return; }
  const map = ski3d;
  if (!map || map !== ski3d || !ski3dCtx.layers.on.avy || map.getLayer("avy-fill")) return;
  map.addSource("avy-zones", { type: "geojson", data: { type: "FeatureCollection", features: zones.map(z => ({ type: "Feature", geometry: z.geometry,
    properties: { fill: z.properties.danger_level >= 1 ? avyHex(z.properties.danger_level) : "#8a8c90", rated: z.properties.danger_level >= 1 } })) } });
  const xs = { type: "FeatureCollection", features: [] };
  map.addSource("avy-x", { type: "geojson", data: xs });
  map.addLayer({ id: "avy-fill", type: "fill", source: "avy-zones", paint: { "fill-color": ["get", "fill"], "fill-opacity": ski3dAvyFill } }, ski3dBefore("avy-fill"));
  map.addLayer({ id: "avy-line", type: "line", source: "avy-zones", paint: { "line-color": ["get", "fill"], "line-width": 1, "line-opacity": 0.7 } }, ski3dBefore("avy-line"));
  map.addLayer({ id: "avy-x", type: "line", source: "avy-x", layout: { "line-cap": "round" },
    paint: { "line-color": "#e0001b", "line-opacity": 0.9, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 3, 8, 4, 10, 5] } }, ski3dBefore("avy-x"));
  map.on("zoom", ski3dAvyQs);
  const mid = map.getCenter();
  const centre = z => { const b = zoneBox(zoneRings(z)); return new maplibregl.LngLat((b.w + b.e) / 2, (b.s + b.n) / 2); };
  const waiting = zones.filter(z => z.properties.danger_level >= 1 && !z.properties.off_season)
    .map(z => ({ z, d: mid.distanceTo(centre(z)) })).filter(w => w.d < 1500e3).sort((a, b) => a.d - b.d).map(w => w.z);
  const next = () => {
    const zone = waiting.shift();
    if (!zone) return;
    zonePwl(zone).then(pwl => {
      if (map !== ski3d) return; // 3D closed meanwhile
      if (pwl) {
        xs.features.push({ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: zoneX(zone).map(seg => seg.map(([la, lo]) => [lo, la])) } });
        map.getSource("avy-x").setData(xs);
      } else if (pwl === null) {
        const el = document.createElement("div");
        el.className = "avy-unknown";
        el.innerHTML = "<span>?</span>";
        const [la, lo] = zoneInside(zone);
        ski3dAvyMarks.push(new maplibregl.Marker({ element: el }).setLngLat([lo, la]).addTo(map));
        ski3dAvyQs();
      }
      next();
    });
  };
  for (let i = 0; i < 4; i++) next();
}
// SNOTEL in 3D: each station a circle in its colour, its window when clicked, readings asked for
// the states in view as the view moves
async function ski3dSnotel(yes) {
  if (ski3d.getLayer("snotel")) { ski3d.setLayoutProperty("snotel", "visibility", yes ? "visible" : "none"); return; }
  if (!yes) return;
  let list;
  try { list = await snotelStationList(); } catch { return; }
  const map = ski3d;
  if (!map || !ski3dCtx.layers.on.snotel || map.getLayer("snotel")) return;
  const data = () => ({ type: "FeatureCollection", features: list.map(s => ({ type: "Feature",
    properties: { t: s.triplet, color: snotelHex(snotelObs.get(s.triplet)?.pct) }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } })) });
  map.addSource("snotel", { type: "geojson", data: data() });
  map.addLayer({ id: "snotel", type: "circle", source: "snotel", paint: { "circle-color": ["get", "color"],
    "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 3, 9, 6, 12, 8], "circle-stroke-color": "#141517", "circle-stroke-width": 1 } }, ski3dBefore("snotel"));
  const off = snotelListen(() => { if (map === ski3d) map.getSource("snotel")?.setData(data()); });
  map.on("remove", off);
  map.on("click", "snotel", e => {
    const s = list.find(x => x.triplet === e.features[0].properties.t);
    if (s) new maplibregl.Popup({ maxWidth: "260px" }).setLngLat(e.lngLat).setHTML(snotelPopupHtml(s)).addTo(map);
  });
  const load = () => {
    if (map !== ski3d || !ski3dCtx.layers.on.snotel) return;
    const b = map.getBounds(), c = map.getCenter();
    snotelLoadNear(L.latLngBounds([b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]), L.latLng(c.lat, c.lng)).catch(() => {});
  };
  map.on("moveend", load);
  load();
}
// Trailheads & parking on the smooth map (accessLayer's, drawn by MapLibre): the reservation lot
// light blue with its name on it (from zoom 13), park and rides as blue circles with a P (from 9),
// trailheads as green dots (from 10.5), their names from 12.5; each opens its window when clicked
const ACCESS_GL_IDS = ["access-lot", "access-lot-edge", "access-pr", "access-pr-p", "access-th", "access-name", "access-lot-name"];
async function ski3dAccess(yes) {
  if (ski3d.getLayer("access-th")) { ACCESS_GL_IDS.forEach(id => ski3d.getLayer(id) && ski3d.setLayoutProperty(id, "visibility", yes ? "visible" : "none")); return; }
  if (!yes) return;
  let d;
  try { d = await accessLoad(); } catch { return; }
  const map = ski3d;
  if (!map || !ski3dCtx.layers.on.access || map.getLayer("access-th")) return;
  const kind = k => ["==", ["get", "kind"], k];
  const lotNames = { type: "FeatureCollection", features: d.features.filter(f => f.geometry.type !== "Point")
    .map(f => ({ type: "Feature", properties: f.properties, geometry: { type: "Point", coordinates: accessMiddle(f).reverse() } })) };
  map.addSource("access", { type: "geojson", data: d, attribution: ACCESS_CREDIT });
  map.addSource("access-lot-names", { type: "geojson", data: lotNames });
  const before = ski3dBefore("access"); // (under the routes and lines)
  const halo = { "text-halo-color": "rgba(255,255,255,0.92)", "text-halo-width": 1.4 };
  map.addLayer({ id: "access-lot", type: "fill", source: "access", filter: kind("reserve"), minzoom: 13, paint: { "fill-color": ACCESS_LOT.fill, "fill-opacity": 0.35 } }, before);
  map.addLayer({ id: "access-lot-edge", type: "line", source: "access", filter: kind("reserve"), minzoom: 13, paint: { "line-color": ACCESS_LOT.edge, "line-width": 1.5 } }, before);
  map.addLayer({ id: "access-pr", type: "circle", source: "access", filter: kind("parkride"), minzoom: 9, paint: { "circle-color": "#1f6fd1",
    "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 4, 12, 7, 15, 9], "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5 } }, before);
  map.addLayer({ id: "access-pr-p", type: "symbol", source: "access", filter: kind("parkride"), minzoom: 11, layout: { "text-field": "P", "text-font": VT_FONTS.bold,
    "text-size": ["interpolate", ["linear"], ["zoom"], 11, 9, 15, 12], "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": "#ffffff" } }, before);
  map.addLayer({ id: "access-th", type: "circle", source: "access", filter: kind("trailhead"), minzoom: 10.5, paint: { "circle-color": "#2f8a4e",
    "circle-radius": ["interpolate", ["linear"], ["zoom"], 10.5, 3, 13, 5, 16, 7], "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5 } }, before);
  map.addLayer({ id: "access-name", type: "symbol", source: "access", filter: ["==", ["geometry-type"], "Point"], minzoom: 12.5,
    layout: { "text-field": ["get", "name"], "text-font": VT_FONTS.bold, "text-size": 11, "text-anchor": "left", "text-offset": [0.9, 0], "text-max-width": 9, "text-optional": true },
    paint: { "text-color": ["match", ["get", "kind"], "parkride", "#1a5cb0", "#22663a"], ...halo } });
  map.addLayer({ id: "access-lot-name", type: "symbol", source: "access-lot-names", minzoom: 14,
    layout: { "text-field": ["get", "name"], "text-font": VT_FONTS.bold, "text-size": 11, "text-max-width": 8, "text-allow-overlap": true },
    paint: { "text-color": ACCESS_LOT.text, ...halo } });
  ACCESS_HIT.forEach(id => {
    map.on("click", id, e => {
      if (skiPointPicker || skiHeld()) return;
      const f = e.features[0], p = f.properties;
      if (p.kind === "reserve" && accessBook(p)) return; // (the lot: its booking page)
      const [lat, lon] = f.geometry.type === "Point" ? [f.geometry.coordinates[1], f.geometry.coordinates[0]] : [e.lngLat.lat, e.lngLat.lng];
      new maplibregl.Popup({ maxWidth: "260px", className: "access-popup" }).setLngLat([lon, lat])
        .setHTML(accessPopupHtml(p, lat, lon, ski3dCtx?.from === skiMap)).addTo(map);
    });
    map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
  });
}
// One layer on or off in 3D
function ski3dSet(id, yes) {
  ski3dCtx.layers.on[id] = yes;
  const o = ski3dCtx.info.overlays.find(l => l.id === id);
  if (o.kind === "names") glDrawMapNames();
  else if (o.kind === "contours") glVectorShow();
  else if (o.tiles) ski3d.setLayoutProperty(id, "visibility", yes ? "visible" : "none");
  else if (o.kind === "snotel") ski3dSnotel(yes);
  else if (o.kind === "access") ski3dAccess(yes);
  else if (o.kind === "avy") ski3dAvy(yes);
  else ski3dSun(o.kind, yes);
  ski3dDrawBoxes();
  glSaveView();
}
// Whether a base map shows: the one picked, and the plain Topo under Topo high res while its slow
// squares come in
const TOPO_HR = "Topo high res";
// (Hi-res satellite's NAIP photos aren't drawn further out than zoom 11: the National Map's imagery
// stands in for them there only, never loaded under them closer in)
const glBaseShown = (n, picked, zoom = ski3d?.getZoom() ?? 0) => n === picked || (picked === TOPO_HR && n === "Topo")
  || (picked === "Hi-res satellite" && n === "Satellite" && zoom < NAIP_FROM);
function glBaseVisibility(name = ski3dCtx.layers.base) {
  Object.keys(ski3dCtx.info.bases).forEach(n => { if (ski3d.getLayer(`base-${n}`)) ski3d.setLayoutProperty(`base-${n}`, "visibility", glBaseShown(n, name) ? "visible" : "none"); });
}
function ski3dBase(name) {
  ski3dCtx.layers.base = name;
  glBaseVisibility(name);
  glVectorShow(); // the vector Topo, or Hybrid's roads and names, and the contour lines' colour
  ski3d.getContainer().classList.toggle("on-imagery", /satellite|Hybrid/i.test(name)); // light area names over imagery, as in 2D
  glDrawZones(); // the zones white over imagery, grey over maps
  glSaveView();
}
// The Layers button, and its list once pressed: the base maps, then each layer
const LAYERS_ICON = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3 2 8l10 5 10-5z"/><path d="m2 12 10 5 10-5M2 16l10 5 10-5"/></svg>`;
function ski3dLayersControl() {
  let el = null;
  return {
    onAdd() {
      el = document.createElement("div");
      el.className = "maplibregl-ctrl maplibregl-ctrl-group ski-3d-layers";
      const draw = (open = false) => {
        const { info, layers } = ski3dCtx;
        el.innerHTML = `<button type="button" class="ski-3d-layers-btn" title="Map layers" aria-label="Map layers" aria-expanded="${open}">${LAYERS_ICON}</button>
          ${open ? `<div class="ski-3d-layers-list">
            ${Object.keys(info.bases).map(n => `<label><input type="radio" name="ski3d-base" value="${n}"${n === layers.base ? " checked" : ""}> ${n}</label>`).join("")}
            <hr>
            ${info.overlays.filter(o => o.kind !== "names" || ski3dCtx.main).map(o => `<label><input type="checkbox" value="${o.id}"${layers.on[o.id] ? " checked" : ""}> ${o.name}</label>`).join("")}
            ${ski3dCtx.main ? '<hr><button type="button" class="ski-3d-classic" title="The older, Leaflet map (it zooms in steps)">Use the classic map</button>' : ""}
          </div>` : ""}`;
        el.firstElementChild.onclick = () => draw(!open);
        el.querySelector(".ski-3d-classic")?.addEventListener("click", () => setSkiClassic(true));
        el.querySelectorAll('input[type="radio"]').forEach(i => i.onchange = () => ski3dBase(i.value));
        el.querySelectorAll('input[type="checkbox"]').forEach(i => i.onchange = () => ski3dSet(i.value, i.checked));
      };
      draw();
      return el;
    },
    onRemove() { el.remove(); },
  };
}
// The bottom right corner's boxes: Sun and shade's and Sun hours' (as in 2D), and the avalanche key
let ski3dBoxEl = null;
function ski3dBoxesControl() {
  return {
    onAdd() { ski3dBoxEl = document.createElement("div"); ski3dBoxEl.className = "maplibregl-ctrl ski-3d-boxes"; ski3dDrawBoxes(); return ski3dBoxEl; },
    onRemove() { ski3dBoxEl.remove(); ski3dBoxEl = null; },
  };
}
let ski3dSunTimer = null;
function ski3dDrawBoxes() {
  if (!ski3dBoxEl || !ski3d) return;
  const on = ski3dCtx.layers.on;
  ski3dBoxEl.innerHTML = "";
  ["sun", "hours"].filter(m => on[m]).forEach(mode => {
    const div = document.createElement("div");
    div.className = "slope-key sat-box sun-box";
    ski3dBoxEl.append(div);
    const c = ski3d.getCenter();
    sunBox(div, mode, { lat: c.lat, lng: c.lng }, kind => {
      if (kind === "time") { clearTimeout(ski3dSunTimer); ski3dSunTimer = setTimeout(() => ski3dSun(mode, true), 250); return; }
      ski3dSun(mode, true);
      ski3dDrawBoxes();
    });
    if (ski3d.getZoom() < 8) div.querySelector(".sun-here").textContent = "Zoom in to see it";
  });
  if (on.avy) {
    const key = document.createElement("div");
    key.className = "avy-key";
    key.innerHTML = avyKeyHtml();
    key.title = AVY_KEY_TITLE;
    ski3dBoxEl.append(key);
  }
  if (on.snotel) {
    const key = document.createElement("div");
    key.className = "avy-key snotel-key";
    key.innerHTML = snotelKeyHtml();
    ski3dBoxEl.append(key);
  }
  // Slope angle's and slope aspect's colours, as in 2D (they show from 2D's zoom 12, 3D's 11)
  if (on.slope || on.aspect) {
    const key = document.createElement("div");
    key.className = "slope-key";
    key.innerHTML = slopeKeyHtml(on.slope, on.aspect, ski3d.getZoom() < 11);
    ski3dBoxEl.append(key);
  }
  ski3dDrawBusy();
}

// Opens the 3D view over a Leaflet map (`on`), or closes it, back to that map where 3D was looking.
// By default over the Ski Line Map, with its lines and markers. `opts` for another map (a line's
// big map): { from, lines() GeoJSON, camera { center, zoom, bearing, pitch }, base, button, open(),
// info(element): fills a box for the bottom right corner }.
async function showSki3d(on, opts = {}) {
  const holder = document.getElementById("ski-map-3d");
  if (skiAdding && (on || ski3d)) setSkiAdding(false); // switching 2D/3D calls off a pending +
  if (!on) {
    if (!ski3d) return;
    // Back to 2D where 3D was looking (MapLibre's zoom is one less than Leaflet's for the same view),
    // with the layers as they were left in 3D; from Preview line, back just as it was before, the
    // line's panel (moved over the 3D view) put back on the 2D map
    const { from, layers, preview } = ski3dCtx;
    // A new line's window open over 3D goes back onto the 2D map, still open
    const sheetEl = holder?.querySelector(".ski-sheet");
    if (sheetEl) from.getContainer().appendChild(sheetEl);
    if (skiPanel && holder?.contains(skiPanel)) from.getContainer().appendChild(skiPanel); // a line's panel too
    if (preview) {
      from.setView(preview.center, preview.zoom, { animate: false });
    } else {
      const c = ski3d.getCenter();
      from.setView([c.lat, c.lng], ski3d.getZoom() + 1, { animate: false });
      if (from._rotate) from.setBearing(-ski3d.getBearing()); // turned as 3D was (leaflet-rotate counts its turn the other way to MapLibre)
      from.apply3d?.(layers.base, layers.on);
    }
    // The smooth Ski Line Map: the Leaflet map's buttons and boxes back on it, and its own markers gone
    if (ski3dCtx.main) {
      glRestoreControls();
      skiZoneMarks.forEach(z => { z.gl?.remove(); delete z.gl; });
      skiGlNames.forEach(({ m }) => m.remove());
      skiGlNames = [];
      skiGlZoneNames.forEach(({ m }) => m.remove());
      skiGlZoneNames = [];
      skiPanelGl.forEach(m => m.remove());
      skiPanelGl = [];
      skiGlPopup?.remove();
      from.getContainer().classList.remove("ski-gl-under");
    }
    ski3dMarkers.forEach(m => m.remove());
    ski3dMarkers = [];
    ski3dAvyMarks = [];
    skiGlLineNames = null;
    glAhead.queue = [];
    glPeakMarks.clear();
    ski3dUnhook?.();
    ski3d.remove();
    ski3d = null;
    ski3dCtx = null;
    holder?.remove();
    return;
  }
  const from = opts.from ?? skiMap, ofSkiMap = from === skiMap;
  // `main`: the smooth Ski Line Map itself, opened flat in place of the 2D map (openSkiGl)
  const main = !!opts.main && ofSkiMap;
  if (ski3d || !from) return;
  if (ofSkiMap) { skiStopPicking?.(); skiMap.closePopup(); closeSkiSheet(); if (!opts.keepPanel) closeSkiPanel(); }
  const btn = main ? null : opts.button ?? document.querySelector(".ski-3d-btn a");
  btn?.classList.add("finding");
  try { await loadMapLibre(); } catch {
    btn?.classList.remove("finding");
    if (!main) alert("Couldn't load the 3D map. Check the connection and try again.");
    return;
  }
  btn?.classList.remove("finding");
  // Pressed twice, or left the map meanwhile
  if (ski3d || !(opts.open ?? (() => document.body.classList.contains("skimap-full")))()) return;
  const div = document.createElement("div");
  div.id = "ski-map-3d";
  from.getContainer().after(div);
  const info = from.layers3d();
  const layers = { base: opts.base && info.bases[opts.base] ? opts.base : info.base, on: Object.fromEntries(info.overlays.map(o => [o.id, o.on])) };
  ski3dCtx = { from, info, layers, lines: opts.lines ?? ski3dLines, preview: opts.preview ?? null, main, tilted: !main };
  const raster = (tiles, more = {}) => ({ type: "raster", tiles: [tiles], tileSize: 256, ...more });
  const shown = yes => ({ visibility: yes ? "visible" : "none" });
  const tiled = info.overlays.filter(o => o.tiles);
  const c = from.getCenter();
  const cam = opts.camera ?? { center: [c.lng, c.lat], zoom: from.getZoom() - 1, bearing: from._rotate ? -from.getBearing() : 0 }; // turned as 2D is (leaflet-rotate counts the other way)
  addTopoProtocol(); // the Forest boundaries layer's squares (forestLinesFilter)
  const vecSources = glVectorSources(), vec = glVectorLayers(), vecShown = l => ({ ...l, layout: { ...l.layout, ...shown(glVectorShown(l.id)) } }); // the vector Topo
  const rasterBases = Object.entries(info.bases).filter(([, url]) => !url.startsWith("vector:"));
  ski3d = new maplibregl.Map({
    container: div,
    center: cam.center, zoom: cam.zoom, bearing: cam.bearing ?? 0, pitch: 0, maxPitch: main ? 0 : 80, maxZoom: 18, // the smooth map opens flat
    boxZoom: false, // Shift-drag tilts and turns instead, as in Google Earth (ski3dShiftDrag)
    attributionControl: { compact: true },
    style: {
      version: 8,
      glyphs: SKI_GL_FONTS, // the vector Topo's lettering
      // Tilted, the ground drawn stops some way off (MapLibre 4's limit): a pale haze thickening into
      // the distance meets a matching horizon, so it fades off softly instead of ending against blue
      sky: { "sky-color": "#a9c8e2", "sky-horizon-blend": 0.6, "horizon-color": "#e3e9ee", "horizon-fog-blend": 0.7,
        "fog-color": "#e3e9ee", "fog-ground-blend": 0.35, "atmosphere-blend": 0 },
      sources: {
        ...Object.fromEntries(rasterBases.map(([n, url]) => [`base-${n}`, raster(url, { maxzoom: info.baseMax?.[n] ?? 16,
          ...(url.startsWith(NAIP_PC) ? { minzoom: 11, attribution: NAIP_CREDIT } // (none drawn further out)
            : { attribution: /arcgisonline/.test(url) ? "Imagery: Esri, Maxar, Earthstar Geographics" : "USGS The National Map" }) })])),
        ...vecSources,
        dem: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
          encoding: "terrarium", tileSize: 256, maxzoom: 15, attribution: "Terrain: Mapzen, AWS Open Data" },
        ...Object.fromEntries(tiled.map(o => [o.id, raster(o.tiles, { minzoom: o.minzoom ?? 0, maxzoom: o.maxzoom ?? 17 })])),
        "ski-lines": { type: "geojson", data: ski3dCtx.lines() },
        routes: { type: "geojson", data: routesGeo() }, // the saved routes shown (routeGlLayers)
        "ski-draft": { type: "geojson", data: { type: "FeatureCollection", features: [] } }, // a new line being made
        ...(ofSkiMap ? zoneGlSources() : {}), // the area zones (zoneGlLayers)
      },
      layers: [
        { id: "sky", type: "background", paint: { "background-color": "#c9dcec" } },
        ...(ski3dCtx.main && !ski3dCtx.tilted ? [DEM_WARM] : []), // the ground's heights loaded while flat (glSetTilted)
        ...rasterBases.map(([n]) => ({ id: `base-${n}`, type: "raster", source: `base-${n}`, layout: shown(glBaseShown(n, layers.base, cam.zoom)) })),
        ...vec.under.map(vecShown), // the vector Topo's ground, shading, water, roads and trails, and the contour lines (glVectorLayers)
        ...tiled.map(o => ({ id: o.id, type: "raster", source: o.id, layout: shown(o.on), paint: { "raster-opacity": o.opacity } })),
        ...(ofSkiMap ? zoneGlLayers() : []), // the area zones, under the lines
        ...vec.over.map(vecShown), // its lettering
        ...routeGlLayers(), // the routes, under the lines
        { id: "ski-edge", type: "line", source: "ski-lines", layout: { "line-join": "round", "line-cap": "round" },
          // (saved lines have no dark edge, for a thin, sharp look; GPS tracks keep theirs)
          paint: { "line-color": "#141517", "line-width": skiGlWidth(true), "line-opacity": ["case", ["has", "bold"], 0, 0.45] } },
        { id: "ski-line", type: "line", source: "ski-lines", layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": ["get", "color"], "line-width": skiGlWidth(false) } },
        // Wide and see-through, so a line is easy to click
        { id: "ski-hit", type: "line", source: "ski-lines", paint: { "line-color": "#000", "line-width": 16, "line-opacity": 0 } },
        // A new line being made, as in 2D: pink line and main point, pink spots, rings to choose the main point from
        { id: "draft-line", type: "line", source: "ski-draft", filter: ["==", ["get", "kind"], "line"], layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#ff5c8a", "line-width": 3 } },
        { id: "draft-choice", type: "circle", source: "ski-draft", filter: ["==", ["get", "kind"], "choice"],
          paint: { "circle-radius": 11, "circle-color": "rgba(255,92,138,0.25)", "circle-stroke-color": "#ff5c8a", "circle-stroke-width": 3 } },
        { id: "draft-points", type: "circle", source: "ski-draft", filter: ["!=", ["get", "kind"], "line"],
          paint: { "circle-radius": ["match", ["get", "kind"], "start", 8, "spot", 6, 0], "circle-color": "#ff5c8a",
            "circle-stroke-color": ["match", ["get", "kind"], "spot", "#ffffff", "#141517"], "circle-stroke-width": 2 } },
      ],
      ...(main ? {} : { terrain: { source: "dem", exaggeration: 1.2 } }), // the smooth map raises the ground only in 3D (glSetTilted)
    },
  });
  // The bottom left, as in 2D: back to 2D (on the smooth map, 3D and 2D in turn), then turning and
  // tilting, then "where am I"
  const back = {
    onAdd() {
      this.el = document.createElement("div");
      this.el.className = "maplibregl-ctrl maplibregl-ctrl-group ski-3d-back";
      this.el.innerHTML = main ? `<button type="button" title="See the map in 3D" aria-label="See the map in 3D"><b>3D</b></button>`
        : `<button type="button" title="Back to the flat map" aria-label="Back to the flat map"><b>2D</b></button>`;
      this.el.firstChild.onclick = () => (main ? glSetTilted(!ski3dCtx.tilted) : showSki3d(false));
      return this.el;
    },
    onRemove() { this.el.remove(); },
  };
  // MapLibre stacks bottom corner controls upwards, so from the bottom: Layers, "where am I", 2D, then moving
  ski3d.addControl(ski3dLayersControl(), "bottom-left");
  ski3d.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), "bottom-left");
  ski3d.addControl(back, "bottom-left");
  if (ofSkiMap && !opts.preview && !main) ski3d.addControl({ // + (new line) just above 2D, as above 3D on the flat map (the smooth map has the 2D map's own +)
    onAdd() {
      this.el = document.createElement("div");
      this.el.className = "maplibregl-ctrl maplibregl-ctrl-group ski-add-3d";
      this.el.innerHTML = `<button type="button" title="Add a ski line, forecast point or route" aria-label="Add a ski line, forecast point or route" aria-haspopup="menu" aria-pressed="${!!skiAdding && skiAdding !== "name"}">${PLUS_ICON}</button>`;
      this.el.firstChild.onclick = e => { e.stopPropagation(); skiAddPress(this.el); };
      return this.el;
    },
    onRemove() { this.el.remove(); },
  }, "bottom-left");
  ski3d.addControl(ski3dMoveControl(), "bottom-left");
  // The bottom right: the caller's box (a line's name and buttons) at the bottom, the layers' boxes above it
  if (opts.info) {
    ski3d.addControl({
      onAdd() {
        this.el = document.createElement("div");
        this.el.className = "maplibregl-ctrl line-big-info";
        opts.info(this.el);
        return this.el;
      },
      onRemove() { this.el.remove(); },
    }, "bottom-right");
  }
  ski3d.addControl(ski3dBoxesControl(), "bottom-right");
  ski3dShiftDrag(div);
  // Preview line: the line's panel over the 3D view, the line centred in the part left of it, and a
  // click anywhere on the map going back
  if (opts.preview) {
    if (opts.panelOver !== false && skiPanel && skiPanelLine) {
      div.appendChild(skiPanel);
      ski3d.setPadding({ top: 0, bottom: 0, left: 0, right: Math.min(skiPanel.offsetWidth + 20, div.clientWidth / 2) });
    }
    ski3d.on("click", () => showSki3d(false));
  } else if (ofSkiMap) {
    // Clicking in 3D works as in 2D: while a new line is picking points, the click is its point (or,
    // choosing the main point, the corner nearest it); a click on a line opens it; with a new line's
    // window open, a click elsewhere closes it; after + was pressed, anywhere else starts a new line there
    // Held down on the map (the ground itself, not a marker, a window or a button): that spot's forecast
    {
      const map = ski3d, canvas = map.getCanvas();
      skiLongPress(map.getCanvasContainer(), e => {
        if (e.target !== canvas || map !== ski3d) return null;
        const r = canvas.getBoundingClientRect(), ll = map.unproject([e.clientX - r.left, e.clientY - r.top]);
        return L.latLng(ll.lat, ll.lng).wrap();
      });
    }
    ski3d.on("click", e => {
      if (skiHeld()) return; // the click after a hold (skiLongPress)
      const ll = L.latLng(e.lngLat.lat, e.lngLat.lng).wrap();
      if (skiPointPicker) { if (!skiDraftChoose?.(e.point)) skiPointPicker(ll); return; }
      // A line or a SNOTEL station opens its own window; an open window just closes (by itself)
      const clickable = ["ski-hit", "route-hit", "snotel", ...ACCESS_HIT].filter(id => ski3d.getLayer(id));
      if (ski3d.queryRenderedFeatures(e.point, { layers: clickable }).length) return;
      if (ski3d.getContainer().querySelector(".maplibregl-popup")) return;
      if (skiSheetNow?.shown) { closeSkiSheet(); return; }
      if (skiPanelLine) { closeSkiPanel(); return; } // a line's panel open: the click closes it, as in 2D
      if (skiAdding) { // only after + (or Aa) was pressed, as in 2D
        const kind = skiAdding;
        setSkiAdding(false);
        skiAddAt(kind, ll);
      }
    });
    ski3d.on("click", "ski-hit", e => { if (!skiPointPicker && !skiHeld()) ski3dOpenLine(e.features[0].properties.id); });
    ski3d.on("mouseenter", "ski-hit", () => { ski3d.getCanvas().style.cursor = "pointer"; });
    ski3d.on("mouseleave", "ski-hit", () => { ski3d.getCanvas().style.cursor = ""; });
    // A route opens its preview (openRoutePanel), unless a line is under the click too (the line wins)
    ski3d.on("click", "route-hit", e => {
      if (skiPointPicker || skiHeld() || ski3d.queryRenderedFeatures(e.point, { layers: ["ski-hit"] }).length) return;
      if (skiSheetNow?.shown) closeSkiSheet();
      openRoutePanel(e.features[0].properties.id);
    });
    ski3d.on("mouseenter", "route-hit", () => { ski3d.getCanvas().style.cursor = "pointer"; });
    ski3d.on("mouseleave", "route-hit", () => { ski3d.getCanvas().style.cursor = ""; });
  }
  const names = () => div.classList.toggle("ski3d-labels-off", ski3d.getZoom() < 10);
  ski3d.on("zoom", names);
  ski3d.on("moveend", glKeepGround); // the camera up with the raised ground (glKeepGround)
  { // Hi-res satellite's NAIP photos at the address Planetary Computer gives this visit (naipReady)
    const map = ski3d, url = info.bases["Hi-res satellite"];
    if (url?.startsWith(NAIP_PC)) naipReady.then(() => { if (map === ski3d && naipTile() !== url) map.getSource("base-Hi-res satellite")?.setTiles([naipTile()]); });
    // The National Map's imagery in for them further out than they're drawn, and out again closer in (glBaseShown)
    let far = cam.zoom < NAIP_FROM;
    map.on("zoom", () => { const now = map.getZoom() < NAIP_FROM; if (now !== far && map === ski3d) { far = now; if (ski3dCtx.layers.base === "Hi-res satellite") glBaseVisibility(); } });
  }
  ski3d.on("idle", glKeepGround);
  ski3d.on("moveend", glAheadPlan); // squares fetched ahead (glAheadPlan)
  ski3d.on("idle", glAheadRun);
  ski3d.on("moveend", glPeaks); // the peaks' names in the air, tilted (glPeaks)
  ski3d.on("move", skiGlNamesDraw); // the lines' names kept on their spots, every frame
  ski3d.on("resize", skiGlNamesDraw);
  ski3d.on("idle", skiGlNamesDraw); // (the ground's heights in, in 3D)
  names();
  if (ofSkiMap) ski3dDraw();
  // The drawn-in-3D layers that were on in 2D
  const map = ski3d;
  map.once("style.load", () => {
    if (map !== ski3d) return;
    ["sun", "hours", "avy", "snotel", "access"].filter(id => layers.on[id]).forEach(id => ski3dSet(id, true));
  });
  // The day's sunlight where it's looking, and the slope key's "Zoom in to see it"
  map.on("moveend", () => { if (map === ski3d && ["sun", "hours", "slope", "aspect"].some(id => layers.on[id])) ski3dDrawBoxes(); });
  if (main) {
    // The smooth Ski Line Map: flat, the 2D map's buttons and boxes moved over, files dropped on it
    // imported, the zones' markers and the area names drawn on it, and its view kept for next time
    div.classList.add("ski-gl-main", "ski-gl-flat");
    div.classList.toggle("on-imagery", /satellite|Hybrid/i.test(layers.base));
    glAdoptControls();
    glArrange();
    skiDropTarget(div, skiMap);
    const foldImport = () => div.querySelectorAll(".ski-import-menu").forEach(m => { m.hidden = true; m.parentElement.querySelector("a")?.setAttribute("aria-expanded", "false"); });
    map.on("click", foldImport);
    map.on("movestart", foldImport);
    skiZoneLayer?.clearLayers();
    skiZoneMarks.clear();
    drawZoneMarkers();
    glDrawMapNames();
    map.on("zoom", glSizeMapNames);
    map.on("zoomend", () => skiZoneMarks.forEach(redrawZoneMark));
    map.on("moveend", () => { if (map !== ski3d) return; drawZoneMarkers(); glSaveView(); skiOneDangerMoving(); });
    map.on("move", () => { if (map === ski3d) skiOneDangerMoving(); }); // dots or the one danger, decided as it zooms
    map.on("rotateend", glSaveView);
    if (skiPanelLine) skiOpeners.get(skiPanelLine)?.(); // a line's panel already open moves onto it in the 3D view
    return;
  }
  map.on("load", () => {
    map.easeTo({ pitch: cam.pitch ?? 60, duration: 1200 }); // tilts over once it's there
  });
}
// The key in the bottom right corner, for whichever mode is picked: folded to "Legend" when the
// page opens, opened and folded again by clicking it (kept as it is while the mode changes)
let skiLegend = null, skiLegendOpen = false;
function drawSkiLegend() {
  if (!skiMap) return;
  skiLegend?.remove();
  skiLegend = L.control({ position: "bottomright" });
  skiLegend.onAdd = () => {
    const div = L.DomUtil.create("div", "ski-legend");
    const dot = (bg, pwl = false) => `<i class="ski-pin${pwl ? " pwl" : ""}" style="background:${bg}"></i>`;
    const draw = () => {
      div.innerHTML = `<button type="button" class="ski-legend-head" aria-expanded="${skiLegendOpen}">Legend<span class="caret" aria-hidden="true">▾</span></button>
        ${!skiLegendOpen ? "" : skiDotMode === "skied"
          ? `<b>Ski lines</b><span>${dot(SKIED_HEX)}Skied</span><span>${dot(UNSKIED_HEX)}Not skied yet</span>`
          : skiDotMode === "lines"
          ? `<b>Ski lines</b><span><i class="ski-line-key" style="background:${SKI_LINE_BLUE}"></i>A drawn line, named along it</span>
            <span>${dot(SKI_LINE_BLUE)}A line with no drawn line</span><span class="muted">Click one for its forecast and avalanche danger</span>`
          : `${skiDotMode === "weekend" ? `<b>Line weekend</b><span class="muted">Sat, then Sun; one forecast for lines within ${SKI_WX_AREA_MI} mi of each other</span>
            <span class="ski-wx-key">☀️ Sunny · ⛅ Partly cloudy · ☁️ Cloudy</span><span class="ski-wx-key">🌨️ Snow · ❄️ Heavy snow · 🌧️ Rain</span>`
            : skiDotMode === "nextsun" ? `<b>Line sunny days</b><span class="muted">Each one in the next 7 days; one forecast for lines within ${SKI_WX_AREA_MI} mi of each other</span>
            <span class="ski-wx-key">☀️ Sunny · ⛅ Partly cloudy · – none in the forecast</span>`
            : skiDotMode === "laststorm" ? `<b>Line last storm</b><span class="muted">Each line's last storm: its dates and snow (inches) at its main point, over its danger dot</span>
            <span class="muted">– no storm in the last ${SKI_PAST_DAYS} days · model estimate</span>`
            : skiDotMode === "zone" ? `<b>Zone sunny days</b><span class="muted">Each avalanche zone's next sunny days (next 7), near treeline in the middle of the zone, over the zone's danger</span>
            <span class="ski-wx-key">☀️ Sunny · ⛅ Partly cloudy · – none in the forecast</span><span class="muted">Your lines: plain danger dots</span>`
            : skiDotMode === "zoneweekend" ? `<b>Zone weekend</b><span class="muted">Each avalanche zone's Sat, then Sun, near treeline in the middle of the zone, over the zone's danger</span>
            <span class="ski-wx-key">☀️ Sunny · ⛅ Partly cloudy · ☁️ Cloudy</span><span class="ski-wx-key">🌨️ Snow · ❄️ Heavy snow · 🌧️ Rain</span>
            <span class="muted">Your lines: plain danger dots</span>` : ""}
            <b>Avalanche danger${["nextsun", ...ZONE_MODES].includes(skiDotMode) ? " (today)" : ""}</b>${[1, 2, 3, 4, 5].map(n => `<span>${dot(avyFill(n))}${n} · ${AVY_LEVELS[n]}</span>`).join("")}
            <span>${dot("#a3a5aa")}Not rated / loading</span><span>${dot("#a3a5aa", true)}Persistent weak layer</span>`}`;
    };
    draw();
    div.addEventListener("click", e => { e.stopPropagation(); skiLegendOpen = !skiLegendOpen; draw(); }); // not a map click
    L.DomEvent.disableClickPropagation(div);
    return div;
  };
  skiLegend.addTo(skiMap);
}

// The address of a saved line's own page (see LINE)
const skiLineHref = l => `?lat=${l.lat}&lon=${l.lon}${l.ft ? `&ft=${l.ft}` : ""}&line=${encodeURIComponent(l.id)}`;

// A saved line's whole drawn line in order, as [lat, lon] corners, with its main point in its place
const skiPath = l => {
  const at = Math.min(l.mainAt ?? 0, (l.route || []).length);
  const corners = (l.route || []).map(p => [p.lat, p.lon]);
  return [...corners.slice(0, at), [l.lat, l.lon], ...corners.slice(at)];
};

// The danger colors as plain hex, for map lines (an SVG line can't take the page's CSS variables)
const AVY_HEX = { 1: "#50b848", 2: "#fff200", 3: "#f7941e", 4: "#ed1c24", 5: "#231f20" };
const avyHex = lvl => AVY_HEX[lvl] ?? "#a3a5aa";

// A drawn ski line on the map: a thin line in its danger color (grey until known) over a faint dark
// edge, so it shows on imagery and topo alike. With `open`, a wider see-through line over it takes
// clicks (opening the line; or, while points are being picked, adding one there) and shows `name` on
// hover. Returns { move(corners), color(hex) }.
// Its width (skiRouteWidth) is thin, and thinner still as the map zooms out, so a line never looks
// fatter against the ground from further away: full width from SKI_ROUTE_FULL_ZOOM in, three
// quarters as wide for each zoom level out from there, down to a hairline.
const SKI_ROUTE_FULL_ZOOM = 15;
const skiRouteWidth = (zoom, bold) => {
  const f = Math.min(1, 0.75 ** (SKI_ROUTE_FULL_ZOOM - zoom));
  const line = Math.max(1, (bold ? 2.5 : 1.75) * f);
  return { line, edge: line + Math.max(1, 1.5 * f) }; // the dark edge a little wider than the line
};
const skiRoute = (latlngs, layer, color = "#a3a5aa", open = null, name = "", bold = false) => {
  const edge = L.polyline(latlngs, { color: "#141517", weight: 1, opacity: 0.45, interactive: false }).addTo(layer);
  const line = L.polyline(latlngs, { color, weight: 1, opacity: 1, interactive: false });
  let map = null;
  const widths = () => {
    const w = skiRouteWidth(map.getZoom(), bold);
    edge.setStyle({ weight: w.edge });
    line.setStyle({ weight: w.line });
  };
  line.on("add", () => { map = line._map; widths(); map.on("zoomend", widths); });
  line.on("remove", () => { map?.off("zoomend", widths); });
  line.addTo(layer);
  const hit = open && L.polyline(latlngs, { color: "#000", weight: 16, opacity: 0, bubblingMouseEvents: false })
    .on("click", e => (skiPointPicker ? skiPointPicker(e.latlng.wrap()) : open()))
    .bindTooltip(name, { sticky: true, direction: "right", offset: [12, 0], className: "ski-label" })
    .addTo(layer);
  return {
    move: next => { edge.setLatLngs(next); line.setLatLngs(next); hit?.setLatLngs(next); },
    color: hex => line.setStyle({ color: hex }),
  };
};
// A line's name written along it (Ski lines), reading left to right, all names the same size and
// repeated down long lines (fit): an unseen copy of the line, run west to east, carries the words
// (SVG textPaths); they never take clicks (the line under them does).
// The words follow a smoothed copy of the line (skiSmoothPts), so on a zig-zag line the letters
// keep in a steady row along it instead of each tilting with every little bend.
const SKI_NAME_SMOOTH_PX = 24; // how far each way, on screen, a point is averaged with its neighbours
const SKI_NAME_EVERY_PX = 320; // on a long line, about how far apart on screen the name repeats
// The names' size: SKI_NAME_MAX_PX from SKI_ROUTE_FULL_ZOOM in (never bigger), a tenth smaller for
// each zoom level out from there, down to SKI_NAME_MIN_PX, like the lines' width (skiRouteWidth)
const SKI_NAME_MAX_PX = 11, SKI_NAME_MIN_PX = 7;
// Leaflet's own zoom animation (a quarter second, eased), for words sized along with it
const ZOOM_EASE = "font-size 0.25s cubic-bezier(0,0,0.25,1), stroke-width 0.25s cubic-bezier(0,0,0.25,1)";
const skiNamePx = zoom => Math.max(SKI_NAME_MIN_PX, SKI_NAME_MAX_PX * Math.min(1, 0.9 ** (SKI_ROUTE_FULL_ZOOM - zoom)));
// A path's points every 3 px, each averaged with its neighbours within SKI_NAME_SMOOTH_PX (fewer near
// the ends, which stay put), twice
function skiSmoothPts(ring) {
  if (!ring || ring.length < 2) return ring?.slice() ?? [];
  const even = [ring[0]];
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i], len = a.distanceTo(b), n = Math.max(1, Math.ceil(len / 3));
    for (let k = 1; k <= n; k++) even.push(L.point(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n));
  }
  const reach = Math.round(SKI_NAME_SMOOTH_PX / 3);
  let pts = even;
  for (let pass = 0; pass < 2; pass++) {
    pts = pts.map((p, i) => {
      const w = Math.min(reach, i, pts.length - 1 - i);
      let x = 0, y = 0;
      for (let k = i - w; k <= i + w; k++) { x += pts[k].x; y += pts[k].y; }
      return L.point(x / (2 * w + 1), y / (2 * w + 1));
    });
  }
  return pts;
}
const skiPathD = pts => pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("");

// ---- Where each name goes (layoutSkiNames) ----
// Every line keeps its name, and the names are laid out together after each move of the map:
// - Each name goes on the part of its line that's its own, away from where other lines run
//   alongside or cross it (within SKI_NAME_SHARED_PX on screen), and off any name already placed.
// - Shorter lines are placed first, as they have the fewest places to choose from.
// - Long lines repeat their name about every SKI_NAME_EVERY_PX (each copy placed the same way, in
//   its own stretch of the line).
// - A line too short on screen for its name has the path its words follow carried on past its ends,
//   straight on, so the name stays centred on the line however far the map is zoomed out.
const SKI_NAME_SHARED_PX = 20, SKI_NAME_STEP_PX = 6; // (a little wider than the lines, so names keep clear of crossings)
const skiNameEntries = new Set();
const skiNameQueued = new Set();
function queueSkiNameLayout(map) {
  if (skiNameQueued.has(map)) return;
  skiNameQueued.add(map);
  requestAnimationFrame(() => { skiNameQueued.delete(map); layoutSkiNames(map); });
}
// The words' length at a size, measured once (the same in any SVG on the page)
const skiNameWidths = new Map();
function skiNameWidth(svgEl, name, size) {
  const key = `${size.toFixed(1)}|${name}`;
  if (!skiNameWidths.has(key)) {
    const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
    t.setAttribute("class", "ski-line-name");
    t.style.fontSize = `${size.toFixed(1)}px`;
    t.textContent = name;
    svgEl.append(t);
    skiNameWidths.set(key, t.getComputedTextLength());
    t.remove();
  }
  return skiNameWidths.get(key);
}
function layoutSkiNames(map) {
  const size = skiNamePx(map.getZoom());
  const view = map.getBounds().pad(0.5);
  const lines = [...skiNameEntries].filter(e => e.map === map).map(e => e.shape(size)).filter(Boolean);
  // A grid of every line's points, to find where lines run near each other
  const CELL = 16, cellOf = p => `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
  const nearby = (grid, p) => {
    const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL), out = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const c = grid.get(`${cx + dx},${cy + dy}`); if (c) out.push(...c); }
    return out;
  };
  const lineGrid = new Map();
  lines.forEach((g, i) => g.pts.forEach((p, k) => {
    if (k % 2) return; // every other point is plenty
    const key = cellOf(p);
    if (!lineGrid.has(key)) lineGrid.set(key, []);
    lineGrid.get(key).push({ i, p });
  }));
  // For each line: which of its points lie on another line, as running totals for quick sums
  lines.forEach((g, i) => {
    g.sharedSum = [0];
    g.pts.forEach(p => {
      const shared = nearby(lineGrid, p).some(o => o.i !== i && o.p.distanceTo(p) <= SKI_NAME_SHARED_PX);
      g.sharedSum.push(g.sharedSum[g.sharedSum.length - 1] + (shared ? 1 : 0));
    });
  });
  // Names placed so far, as points along each, to keep the next ones off them
  const nameGrid = new Map(), room = size * 1.1;
  const nameHits = (pts, i) => pts.reduce((hits, p) => hits + (nearby(nameGrid, p).some(o => o.i !== i && o.p.distanceTo(p) <= room) ? 1 : 0), 0);
  const claim = (pts, i) => pts.forEach(p => { const key = cellOf(p); if (!nameGrid.has(key)) nameGrid.set(key, []); nameGrid.get(key).push({ i, p }); });
  // The points of a stretch of a line (its words, `need` px long, centred `at` px along it), every 4 px
  const stretch = (g, at, need) => {
    const out = [];
    for (let d = at - need / 2; d <= at + need / 2; d += 4) out.push(g.pointAt(d));
    return out;
  };
  [...lines.keys()].sort((a, b) => lines[a].length - lines[b].length).forEach(i => {
    const g = lines[i];
    if (!g.inView(view)) { g.entry.draw(g, [], size); return; }
    const need = g.need, len = g.length;
    if (len < need + 10) { // too short: once, in the middle (its path carried on past its ends)
      const at = len / 2 + g.lead;
      claim(stretch(g, at, need), i);
      g.entry.draw(g, [at], size);
      return;
    }
    const n = Math.max(1, Math.floor(len / Math.max(SKI_NAME_EVERY_PX, need + 60)));
    const picks = [];
    for (let k = 0; k < n; k++) {
      // Within this copy's stretch of the line, the place with least shared line and fewest names
      // in the way, nearest the stretch's middle when it's a tie
      const lo = Math.max(need / 2 + 5, (k * len) / n + need / 2), hi = Math.min(len - need / 2 - 5, ((k + 1) * len) / n - need / 2);
      const mid = ((k + 0.5) * len) / n;
      let best = null;
      for (let at = Math.min(lo, mid); at <= Math.max(hi, mid); at += SKI_NAME_STEP_PX) {
        const a = Math.round((at - need / 2) / 3), b = Math.round((at + need / 2) / 3);
        const sharedShare = (g.sharedSum[Math.min(b, g.pts.length)] - g.sharedSum[Math.max(0, a)]) / Math.max(1, b - a);
        const hits = nameHits(stretch(g, at + g.lead, need), i);
        const score = hits * 100 + sharedShare * 20 + Math.abs(at - mid) / len;
        if (!best || score < best.score) best = { at, score };
      }
      const at = (best?.at ?? mid) + g.lead;
      claim(stretch(g, at, need), i);
      picks.push(at);
    }
    g.entry.draw(g, picks, size);
  });
}

// A line's name written along it (Ski lines), reading left to right, all names the same size at a
// zoom (skiNamePx) and placed together (layoutSkiNames): an unseen copy of the line carries the words
// (SVG textPaths); they never take clicks (the line under them does). The words follow a smoothed copy
// of the line (skiSmoothPts), so on a zig-zag line the letters keep in a steady row along it instead
// of each tilting with every little bend.
function skiNameAlong(latlngs, name, layer) {
  const pts = latlngs[0][1] <= latlngs[latlngs.length - 1][1] ? latlngs : [...latlngs].reverse();
  const guide = L.polyline(pts, { opacity: 0, weight: 1, interactive: false });
  const svg = "http://www.w3.org/2000/svg";
  let texts = [], map = null, smooth = null, id = "", flipped = false, drawnZoom = null;
  // Whether the line's west end shows right of its east end (the map turned past sideways), when the
  // words are run the other way along it so they still read left to right
  const backwards = () => {
    const ll = guide.getLatLngs();
    return map.latLngToContainerPoint(ll[0]).x > map.latLngToContainerPoint(ll[ll.length - 1]).x;
  };
  const entry = {
    get map() { return map; },
    // The line as now drawn on screen, smoothed and run left to right, for layoutSkiNames: its points,
    // length, the words' length at `size`, and a point any distance along it (past its ends, straight on)
    shape(size) {
      if (!smooth || !guide._path || !guide._rings?.[0]?.length) return null;
      flipped = backwards();
      const ring = guide._rings[0];
      const line = skiSmoothPts(flipped ? [...ring].reverse() : ring);
      const cum = [0];
      for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + line[i - 1].distanceTo(line[i]));
      const length = cum[cum.length - 1], need = skiNameWidth(smooth.ownerSVGElement, name, size);
      // Too short for the words: the path carried on straight past both ends, `lead` px before its start
      let path = line, lead = 0;
      if (length < need + 10) {
        lead = (need + 10 - length) / 2 + 6;
        const a = line[0], b = line[line.length - 1];
        const dirOf = (p, q) => { const d = p.distanceTo(q) || 1; return L.point((q.x - p.x) / d, (q.y - p.y) / d); };
        const start = line.length > 1 ? dirOf(line[Math.min(3, line.length - 1)], a) : L.point(-1, 0);
        const end = line.length > 1 ? dirOf(line[Math.max(0, line.length - 4)], b) : L.point(1, 0);
        path = [a.add(start.multiplyBy(lead)), ...line, b.add(end.multiplyBy(lead))];
      }
      const pointAt = d => { // on the line itself, `d` px along it (clamped to its ends)
        d = Math.max(0, Math.min(length, d - lead));
        let i = 1;
        while (i < cum.length - 1 && cum[i] < d) i++;
        const span = cum[i] - cum[i - 1] || 1, t = (d - cum[i - 1]) / span;
        return line.length > 1 ? L.point(line[i - 1].x + (line[i].x - line[i - 1].x) * t, line[i - 1].y + (line[i].y - line[i - 1].y) * t) : line[0];
      };
      const inView = view => guide.getBounds().intersects(view);
      return { entry, pts: line, length, need, lead, path, pointAt, inView };
    },
    // The words at these distances along the path (from layoutSkiNames)
    draw(g, offsets, size) {
      if (!smooth) return;
      smooth.setAttribute("d", skiPathD(g.path));
      texts.forEach(t => t.remove());
      texts = offsets.map(at => {
        const text = document.createElementNS(svg, "text");
        text.setAttribute("class", "ski-line-name");
        text.style.fontSize = `${size.toFixed(1)}px`;
        text.style.strokeWidth = `${Math.max(1.5, size / 3.7).toFixed(1)}px`; // the dark edge thinner with the letters
        text.setAttribute("dy", "0.35em");
        const along = document.createElementNS(svg, "textPath");
        along.setAttribute("href", `#${id}`);
        along.setAttribute("startOffset", at.toFixed(1));
        along.setAttribute("text-anchor", "middle");
        along.textContent = name;
        text.append(along);
        return text;
      });
      if (texts.length) smooth.after(...texts);
      drawnZoom = map.getZoom();
    },
  };
  // While zooming, the words go smoothly to their new size instead of jumping once it's done. Leaflet
  // stretches the drawn lines (and these words with them) to the new zoom, by 2 ** (zoom change), so
  // the letters are set to the new size divided by that stretch, which shows them at the new size:
  // eased over the zoom's quarter second when it's animated (buttons, double-tap, the wheel), or
  // straight away as fingers pinch. They're laid out afresh once the zoom ends.
  const live = (zoom, animate) => {
    if (drawnZoom == null || !texts.length) return;
    const stretch = 2 ** (zoom - drawnZoom), size = skiNamePx(zoom);
    texts.forEach(t => {
      t.style.transition = animate ? ZOOM_EASE : "none";
      t.style.fontSize = `${(size / stretch).toFixed(2)}px`;
      t.style.strokeWidth = `${(Math.max(1.5, size / 3.7) / stretch).toFixed(2)}px`;
    });
  };
  const relayout = () => queueSkiNameLayout(map); // after a move or zoom, once Leaflet has drawn the lines anew
  const onZoomAnim = e => live(e.zoom, true);
  const onPinch = () => { if (!map._animatingZoom) live(map.getZoom(), false); };
  const onTurn = () => { if (backwards() !== flipped) relayout(); }; // the map turned: the words turned round if they'd read upside down
  guide.on("add", () => {
    map = guide._map;
    id = `ski-name-${L.stamp(guide)}`;
    smooth = document.createElementNS(svg, "path"); // unseen: only carries the words
    smooth.id = id;
    smooth.setAttribute("fill", "none");
    smooth.setAttribute("stroke", "none");
    guide._path.after(smooth);
    skiNameEntries.add(entry);
    relayout();
    map.on("moveend", relayout);
    map.on("zoomanim", onZoomAnim);
    map.on("zoom", onPinch);
    map.on("rotate", onTurn);
  });
  guide.on("remove", () => {
    skiNameEntries.delete(entry);
    texts.forEach(t => t.remove()); texts = []; smooth?.remove(); smooth = null;
    map?.off("moveend", relayout); map?.off("zoomanim", onZoomAnim); map?.off("zoom", onPinch); map?.off("rotate", onTurn);
    if (map) queueSkiNameLayout(map); // the others may move into the room it leaves
  });
  return guide.addTo(layer);
}
// Each saved line's opener (its side panel), whether or not its marker is on the map
const skiOpeners = new Map();
const skiMains = new Map(); // line id -> { line, main marker }, for the 3D view's colours
// Whether a line's marker shows on the Ski Line Map (`hidePin` set: only its drawn line shows, still
// in its danger color and clickable). Only a line with a drawn line can hide its marker.
const skiPinShown = l => !(l.hidePin && l.route?.length);
const pinSwitch = l => `<label class="pin-switch" title="${l.route?.length ? "Show this line's marker on the Ski Line Map. Off: only its drawn line shows, still clickable."
    : "Draw the rest of the line (Modify) to be able to hide its marker"}">
    <input type="checkbox" data-pin="${l.id}"${skiPinShown(l) ? " checked" : ""}${l.route?.length ? "" : " disabled"}><span class="pin-track" aria-hidden="true"></span>Show on map</label>`;
function setPinShown(id, show) {
  saveSkiLines(loadSkiLines().map(l => (l.id === id ? { ...l, hidePin: show ? undefined : true } : l)));
  drawSkiMarkers();
}
// "Skied": a little skier heading downhill (head, crouched body, bent legs, a pole, skis with a
// turned-up tip) left of the switch, dark until clicked, then light with a green ✓ Skied beside it.
// Marking a line skied also takes its marker off the map (as the switch does), where it can be.
// The two always sit together (skiLineMarks).
const SKIS_ICON = `<svg class="skis-icon" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="13.3" cy="3.2" r="1.8" fill="currentColor" stroke="none"/>
    <path d="M12 5.9 9.1 9.8" stroke-width="2.4"/><path d="M11.8 6.6 14.6 8.5" stroke-width="1.5"/>
    <path d="M14.6 8.5 17.2 15.4" stroke-width="0.9"/>
    <path d="M9.1 9.8 12.4 11.5 10.7 15.4" stroke-width="1.8"/><path d="M9.1 9.8 8.5 12.7 7.1 14.8" stroke-width="1.7"/>
    <path d="M2.4 13.4 16.4 17.2q1.6.45 2-.9" stroke-width="1.2"/></svg>`;
const skiedToggle = l => `<button type="button" class="skied-toggle${l.skied ? " on" : ""}" data-skied="${l.id}" aria-pressed="${!!l.skied}"
    title="${l.skied ? "Skied. Click to unmark it" : "Mark this line as skied"}" aria-label="Skied">${SKIS_ICON}${l.skied ? "<span>✓ Skied</span>" : ""}</button>`;
const skiLineMarks = l => `<span class="line-marks">${skiedToggle(l)}${pinSwitch(l)}</span>`;
function setSkied(id, skied) {
  saveSkiLines(loadSkiLines().map(l => (l.id !== id ? l : { ...l, skied: skied || undefined,
    hidePin: skied && l.route?.length ? true : l.hidePin })));
  drawSkiMarkers();
}

// A marker with its name beside it for each saved line, colored by the line's avalanche danger
// (all its aspects and bands, as on its Ski Lines card), with its drawn line in the same color.
// Clicking the marker opens its details in the side panel and shows the line's extra avalanche
// spots, each colored by the danger for its own aspect and band; they hide again when it closes.
// The classic map's pane for the lines' names: tooltips go over the markers by default (650 over
// 600), which would cover the weather strips; this one sits just under the markers
function skiNamePane() {
  if (!skiMap.getPane("skiNames")) skiMap.createPane("skiNames").style.zIndex = 590;
  return "skiNames";
}
function drawSkiMarkers() {
  if (!skiMarkers) return;
  skiMarkers.clearLayers();
  closeSkiPanel();
  skiOpeners.clear();
  skiMains.clear();
  ski3dSoon();
  const lines = skiLinesShown().filter(l => l.id !== skiEditingId); // the person's own and the published ones
  const wxAreas = skiWxAreas(lines); // one forecast per area in Line weekend and Line sunny days
  lines.forEach(l => {
    const linesMode = skiDotMode === "lines";
    const route = l.route?.length ? skiRoute(skiPath(l), skiMarkers, linesMode ? SKI_LINE_BLUE : undefined, () => main.skiOpen(), escHtml(l.name), linesMode) : null;
    if (route && linesMode && !skiGlMain()) skiNameAlong(skiPath(l), l.name, skiMarkers); // the smooth map writes its own (skiGlNameLayers)
    const extras = L.layerGroup(); // shown only while the line's window is open
    const dots = (l.points || []).map(pt => L.marker([pt.lat, pt.lon], { icon: skiPinIcon(13), interactive: false, keyboard: false }).addTo(extras));
    const box = document.createElement("div");
    box.className = "ski-pop ski-pop-wide";
    box.innerHTML = `<div class="ski-pop-head"><b>${escHtml(l.name)}</b><span class="ski-avy-tags"></span></div>
      <div class="muted small">${skiFilling.has(l.id) ? "Checking height and aspect…"
        : [l.ft ? `${Math.round(l.ft).toLocaleString()} ft` : null, l.aspect != null ? `${aspect8(l.aspect)}-facing` : null].filter(Boolean).join(" · ")}
        <button type="button" class="fav-btn ski-expand-3d" title="See this line on satellite pictures in 3D, facing it, with its GPS tracks. Click the map to come back.">Preview line</button></div>
      <div class="ski-pop-days"><span class="muted small">Loading the forecast…</span></div>
      <div class="small ski-pop-storm"></div>
      <div class="ski-pop-avy"></div>
      <div class="ski-pop-tools"><a class="fav-btn" href="${skiLineHref(l)}">Details</a>
      ${l.pub ? `<button type="button" class="fav-btn" data-go="copy" title="Copy this line into your own ski lines, to change it, mark it skied, or add notes, photos and GPS tracks">+ Add to my lines</button>`
        : `<button type="button" class="fav-btn" data-go="edit">Modify</button>
      <button type="button" class="fav-btn" data-go="remove">Remove</button>${skiLineMarks(l)}`}</div>`;
    // Preview line: the line on satellite pictures in 3D, facing it, with its GPS tracks (skiLine3d),
    // ready before the forecast loads
    box.querySelector(".ski-expand-3d").onclick = e => { e.stopPropagation(); skiLine3d(l, e.currentTarget); };
    if (!l.pub) { // (a published line can't be changed; copied into the person's own, it can)
      box.querySelector("[data-pin]").onchange = e => { setPinShown(l.id, e.target.checked); skiOpeners.get(l.id)?.(); };
      box.querySelector("[data-skied]").onclick = () => { setSkied(l.id, !l.skied); skiOpeners.get(l.id)?.(); };
    }
    box.onclick = e => {
      // Never a click on the map: a button here may redraw the panel, and Leaflet, no longer finding
      // the clicked button inside the panel, would take it for a map click and close what just opened
      e.stopPropagation();
      const go = e.target.closest("[data-go]")?.dataset.go;
      if (go && ski3dCtx?.preview) showSki3d(false); // Modify or Remove from Preview line: back on the 2D map first
      if (go === "lines") openSkiLines(l.id);
      if (go === "edit") { closeSkiPanel(); newSkiLine(L.latLng(l.lat, l.lon), l); }
      if (go === "remove" && confirm(`Remove the ski line "${l.name}"?`)) removeSkiLine(l.id);
      if (go === "copy" && l.pub && !sbUser && !sbHasSession()) { sbAskToJoin(l); return; } // not signed in: an account first
      if (go === "copy" && l.pub) { // the same id, so the person's copy shows in its place
        saveSkiLines([...loadSkiLines().filter(x => x.id !== l.id), pubLine(l)]);
        drawSkiMarkers();
        skiOpeners.get(l.id)?.();
      }
    };
    const look = { skiSkied: !!l.skied, skiWxArea: wxAreas.get(l.id) }; // until its danger comes in
    const main = L.marker([l.lat, l.lon], { icon: skiMarkIcon(look, skiPinSize()), title: l.name })
      // (the names just under the markers, so the weather strips and dots are over every name; skiNamePane)
      .bindTooltip(escHtml(l.name), { permanent: true, direction: "right", offset: [10, 0], className: "ski-label", pane: skiNamePane() })
      .on("click", () => {
        // In a group of markers (zoomed out), zoom in on the group; otherwise open the line
        if (main.skiGroup && skiMap.getZoom() < skiMap.getMaxZoom()) {
          skiMap.fitBounds(L.latLngBounds(main.skiGroup.map(m => m.skiHome)).pad(0.6), { maxZoom: 16 });
        } else main.skiOpen();
      });
    if (skiPinShown(l) && !skiDotHidden(l)) main.addTo(skiMarkers); // otherwise kept off the map, for its danger and opener
    Object.assign(main, look);
    main.skiSize = skiPinSize();
    if (skiDotMode === "skied") route?.color(skiMarkHex(main));
    main.skiLineId = l.id;
    main.skiOpen = () => openSkiPanel(l, box, extras);
    skiOpeners.set(l.id, main.skiOpen);
    skiMains.set(l.id, { line: l, main });
    // Weekend weather and Next sunny day: the line's days, once its forecast is in; only for the
    // line carrying its area's forecast (skiWxAreas), and none for lines off the map
    if (SKI_WX_MODES.includes(skiDotMode) && wxAreas.get(l.id)) skiLineDays(l).then(days => {
      if (skiMains.get(l.id)?.main !== main) return; // the markers were drawn again meanwhile
      main.skiDays = days;
      main.setIcon(skiMarkIcon(main, skiPinSize()));
      main.skiSize = skiPinSize();
      fitSkiLabels();
      ski3dSoon();
    });
    // Line last storm: the line's last storm, once its record is in
    if (skiDotMode === "laststorm") skiLineStorm(l).then(storm => {
      if (skiMains.get(l.id)?.main !== main) return;
      main.skiStorm = storm;
      main.setIcon(skiMarkIcon(main, skiPinSize()));
      main.skiSize = skiPinSize();
      fitSkiLabels();
      ski3dSoon();
    });
    lineRisk(l).then(r => {
      main.skiZone = r ? r.zone.id : "none"; // markers are only grouped with others in the same forecast zone
      if (!r) { fitSkiLabels(); return; }
      const line = r.risk(l);
      Object.assign(main, { skiLevel: line.level, skiPwl: !!line.pwl, skiCond: `${line.level}|${!!line.pwl}`, // for grouping
        skiZoneName: r.fc?.forecast_zone?.[0]?.name || r.p?.name || "" });
      skiOneDangerSoon();
      main.setIcon(skiMarkIcon(main, skiPinSize()));
      main.skiSize = skiPinSize();
      fitSkiLabels();
      route?.color(skiMarkHex(main));
      ski3dSoon();
      (l.points || []).forEach((pt, i) => { const one = r.risk(pt); dots[i].setIcon(skiPinIcon(13, one.level, one.pwl)); });
    }).catch(err => {
      main.skiZone ??= "error"; // (known, as no danger: its dot doesn't wait for one)
      skiOneDangerSoon();
      console.warn(`Avalanche forecast unavailable for ${l.name}`, err);
    });
  });
  fitSkiLabels();
  drawZoneMarkers(); // the zone modes' markers, or none in the other modes
  drawWeekendDates();
  skiOneDanger(); // before the new dots are ever drawn (the same turn), so none shows only to go
}
// Avalanche danger, zoomed in: when every line in view is in the same forecast zone with the same
// danger (and the same persistent-slab flag), that danger shows once at the top, right of the logo
// (#ski-danger-now), and the drawn lines carry its colour without a dot each. A line with no drawn
// line keeps its dot, as it has nothing else on the map.
// It's decided before any dot shows, so the dots never come and then go: while the lines in view
// agree so far but some dangers are still coming in, their dots wait (hidden) for the answer; and
// it's worked out again every frame of a zoom or pan, not after the map stops.
const SKI_ONE_DANGER_ZOOM = 12; // (Leaflet's zoom levels; further out, the dots are how lines are found)
let skiOneTimer = null, skiOneFrame = 0;
function skiOneDangerSoon() { clearTimeout(skiOneTimer); skiOneTimer = setTimeout(skiOneDanger, 30); }
function skiOneDangerMoving() { if (!skiOneFrame) skiOneFrame = requestAnimationFrame(() => { skiOneFrame = 0; skiOneDanger(); }); }
const skiLineBox = new WeakMap(); // line -> its drawn line's bounds, worked out once
function skiOneDanger() {
  const tag = document.getElementById("ski-danger-now");
  if (!skiMap || !tag) return;
  let one = null, wait = false, here = [];
  if (skiDotMode === "avy" && skiZoomNow() >= SKI_ONE_DANGER_ZOOM) {
    const view = skiGlMain() ? skiGlBounds() : skiMap.getBounds();
    const box = l => { if (!skiLineBox.has(l)) skiLineBox.set(l, L.latLngBounds(skiPath(l))); return skiLineBox.get(l); };
    here = [...skiMains.values()].filter(({ line }) => skiPinShown(line) && (line.route?.length > 1
      ? view.intersects(box(line)) : view.contains([line.lat, line.lon]))).map(x => x.main);
    if (here.length >= 2) {
      const known = here.filter(m => m.skiZone !== undefined); // (skiZone comes in with the danger)
      const agree = known.every(m => m.skiLevel >= 1 && m.skiZone === known[0].skiZone && m.skiCond === known[0].skiCond);
      if (agree && known.length === here.length) one = here[0];
      else if (agree) wait = true; // not all in yet, and none disagree: no dots until it's known
    }
  }
  const inView = new Set(here);
  let changed = false;
  skiMains.forEach(({ line, main }) => {
    const hide = line.route?.length > 1 && (one ? main.skiZone === one.skiZone && main.skiCond === one.skiCond : wait && inView.has(main));
    if (!!main.skiOneHide === hide) return;
    main.skiOneHide = hide;
    main.setIcon(skiMarkIcon(main, skiPinSize()));
    main.skiSize = skiPinSize();
    changed = true;
  });
  if (changed) {
    fitSkiLabels();
    if (ski3d && ski3dCtx?.from === skiMap) { clearTimeout(ski3dTimer); ski3dDraw(); } // the smooth map's dots at once too
  }
  tag.hidden = !one;
  tag.innerHTML = one ? `<span class="avy-pill${one.skiLevel === 5 ? " dark" : ""}" style="background:${avyFill(one.skiLevel)}">${one.skiLevel} · ${avyWord(one.skiLevel)}</span>` +
    (one.skiPwl ? '<span class="pwl-tag">PWL</span>' : "") + (one.skiZoneName ? `<span class="ski-danger-zone">${escHtml(one.skiZoneName)}</span>` : "") : "";
  tag.title = one ? `Avalanche danger for every line in view${one.skiZoneName ? ` (${one.skiZoneName})` : ""}. Click for the avalanche center's forecast.` : "";
  // Clicked (or Enter / Space): the avalanche center's own forecast for the zone, where the rating
  // comes from (avalanche.org's link for it), in a new tab
  tag.dataset.zone = one ? String(one.skiZone) : "";
  if (!tag.dataset.wired) {
    tag.dataset.wired = "1";
    tag.setAttribute("role", "button");
    tag.tabIndex = 0;
    const open = () => {
      const p = avyZonesData?.features.find(f => String(f.id) === tag.dataset.zone)?.properties;
      const link = p?.link || p?.center_link;
      if (link) window.open(link, "_blank", "noopener");
    };
    tag.addEventListener("click", open);
    tag.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  }
}
// Line weekend and Zone weekend: the weekend's dates, just above the 3D button (added after it, so
// Leaflet stacks it above): the coming Saturday and Sunday, or only Sunday on a Sunday, as lineDays takes them
let skiWeekendCtl = null;
function drawWeekendDates() {
  skiWeekendCtl?.remove();
  skiWeekendCtl = null;
  if (!skiMap || !["weekend", "zoneweekend"].includes(skiDotMode)) return;
  const today = localDay(), dow = today.getDay();
  const sat = new Date(today.getFullYear(), today.getMonth(), today.getDate() + (dow === 0 ? -1 : 6 - dow));
  const sun = new Date(sat.getFullYear(), sat.getMonth(), sat.getDate() + 1);
  const fmt = d => d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  skiWeekendCtl = L.control({ position: "bottomleft" });
  skiWeekendCtl.onAdd = () => {
    const div = L.DomUtil.create("div", "ski-weekend-dates");
    div.innerHTML = `<b>Weekend</b> ${dow === 0 ? `${fmt(sun)} (today)` : `${fmt(sat)} – ${fmt(sun)}`}`;
    return div;
  };
  skiWeekendCtl.addTo(skiMap);
  // Right above the 3D button, under any boxes stacked over it (the slope key, Satellite's…)
  const three = skiMap.getContainer().querySelector(".leaflet-bottom.leaflet-left .leaflet-control-rotate, .ski-name-btn, .ski-add-btn, .ski-3d-btn"); // above the compass (itself above Aa, + and 3D)
  if (three) three.before(skiWeekendCtl.getContainer());
}
// Zoomed out, the line markers are laid out again after each zoom (and as their danger comes in),
// a frame later once Leaflet has moved them:
// - Markers shrink a little as the map zooms out (skiPinSize). They never move: each always sits on
//   its own line's main point.
// - Once names would overlap, every name hides and only the markers show (the map gets
//   .ski-labels-off; hidden names keep their place, visibility not display, so they can still be
//   measured). Only then are markers combined, and only markers that overlap: a marker and the
//   others less than a marker's width from it, in the same avalanche forecast zone (skiZone, from lineRisk), form a group;
//   markers of different zones never do. A group keeps one marker for each different condition in
//   it (danger level, and with or without the red persistent-weak-layer slash): the line nearest
//   the middle of that condition's lines. The rest hide. Clicking a grouped marker zooms in on its group.
let skiLayoutPending = false;
function fitSkiLabels() {
  if (skiLayoutPending) return;
  skiLayoutPending = true;
  requestAnimationFrame(() => { skiLayoutPending = false; layoutSkiPins(); });
}
function layoutSkiPins() {
  if (!skiMap || !skiMarkers) return;
  const size = skiPinSize(), gap = size; // closer than one marker's width: they overlap
  const pins = [];
  skiMarkers.eachLayer(m => {
    if (!m.skiLineId) return;
    m.skiHome ??= m.getLatLng();
    if (m.skiSize !== size) { m.setIcon(skiMarkIcon(m, size)); m.skiSize = size; }
    m.skiGroup = null;
    m.getElement()?.classList.remove("ski-pin-hidden");
    pins.push(m);
  });
  skiWxShare(pins.filter(m => skiMarkers.hasLayer(m))); // weather shared over lines that run into each other
  // Names first, every marker showing
  const boxes = [];
  skiMarkers.eachLayer(m => { const el = m.getTooltip?.()?.getElement(); if (el) boxes.push(el.getBoundingClientRect()); });
  const overlap = boxes.some((a, i) => boxes.slice(i + 1).some(b =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
  skiMap.getContainer().classList.toggle("ski-labels-off", overlap);
  if (!overlap) return;
  // Groups: each marker not yet in one, with the markers of its forecast zone within the gap of it
  const at = pins.map(m => skiMap.latLngToContainerPoint(m.skiHome));
  const taken = new Array(pins.length).fill(false), groups = [];
  pins.forEach((m, i) => {
    if (taken[i]) return;
    const group = pins.map((_, j) => j).filter(j => !taken[j] && pins[j].skiZone === m.skiZone && at[i].distanceTo(at[j]) < gap);
    group.forEach(j => { taken[j] = true; });
    groups.push(group);
  });
  for (const group of groups.filter(g => g.length > 1)) {
    const members = group.map(i => pins[i]);
    // For each condition, the line nearest the middle of that condition's lines stays; the rest hide
    const byCond = new Map();
    members.forEach(m => { const c = skiCondOf(m); byCond.set(c, [...(byCond.get(c) || []), m]); });
    for (const same of byCond.values()) {
      const pts = same.map(m => at[pins.indexOf(m)]);
      const mid = pts.reduce((p, q) => p.add(q), L.point(0, 0)).divideBy(pts.length);
      const keep = same[pts.reduce((best, p, k) => (p.distanceTo(mid) < pts[best].distanceTo(mid) ? k : best), 0)];
      same.forEach(m => { if (m !== keep) m.getElement()?.classList.add("ski-pin-hidden"); });
      keep.skiGroup = members;
    }
  }
}

// A line's last storm, from the record of what fell at its main point before now (its forecast
// from skiLineForecast): the storm's first and last days ("YYYY-MM-DD"), its snow in inches, and
// whether it's still going. Storms as stormRuns finds them; null if none in the record.
function lineLastStorm(d) {
  const fallen = new Map();
  d.hist.filter(r => r.time < d.rows[0].time).forEach(r => fallen.set(r.time.slice(0, 10), (fallen.get(r.time.slice(0, 10)) || 0) + (r.snow || 0)));
  const keys = [...fallen.keys()].sort();
  const last = stormRuns(keys.map(k => fallen.get(k)), 0.05, SNOW_LULL_IN).at(-1);
  if (!last) return null;
  return { from: keys[last[0]], to: keys[last[1]], inches: keys.slice(last[0], last[1] + 1).reduce((a, k) => a + fallen.get(k), 0), going: last[1] === keys.length - 1 };
}
// A saved line's forecast, the same downloads as its Ski Lines card, shared with it through skiData
async function skiLineForecast(l) {
  if (skiData.has(l.id) && !skiData.get(l.id).failed) return skiData.get(l.id);
  const d = await spotForecast({ ...l, ft: l.ft ?? await pointElevationFt(l.lat, l.lon) },
    { days: SKI_PAST_DAYS + 1, vars: [...HISTORY_VARS, "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "is_day"] });
  skiUrls.push(...d.urls);
  skiData.set(l.id, d);
  return d;
}

// Fills a saved line's side panel: the next five days as weather symbols, the last storm's snow,
// and the avalanche forecast (danger by elevation and each problem's rose, with the line's bands
// and aspects outlined, as on its card)
async function fillSkiPopup(l, box) {
  const update = () => {}; // the panel grows with its contents; nothing to reposition
  skiLineForecast(l).then(d => {
    // Each day's snow (the models' average), rain and daylight cloud, as in the daily forecast
    const avg = averageSnow(d.rows, d.series);
    const drawn = d.series.filter(s => !s.snowOnly);
    const cloud = drawn.length > 1 ? averageAcross(drawn, "cloud") : d.rows.map(r => r.cloud);
    const days = new Map();
    d.rows.forEach((r, i) => {
      const key = r.time.slice(0, 10);
      if (!days.has(key)) days.set(key, { snow: 0, rain: 0, cloud: 0, light: 0, cloudAll: 0, hours: 0 });
      const b = days.get(key);
      b.snow += avg.snow[i] || 0;
      b.rain += r.rain || 0;
      if (cloud[i] != null) { b.cloudAll += cloud[i]; b.hours++; }
      if (r.isDay !== 0 && cloud[i] != null) { b.cloud += cloud[i]; b.light++; }
    });
    box.querySelector(".ski-pop-days").innerHTML = [...days].slice(0, 5).map(([key, b], i) => {
      // Daylight cloud, or (late in the day, with no daylight left) the cloud over its remaining hours
      const [icon, words] = dayWeather(b.snow, b.rain, b.light ? b.cloud / b.light : b.hours ? b.cloudAll / b.hours : null);
      const date = new Date(`${key}T12:00`);
      return `<span class="ski-pop-day" title="${words}${b.snow >= 0.1 ? `, ${r1(b.snow)}" of snow` : ""}">
        <span class="muted">${i === 0 ? "Today" : date.toLocaleDateString([], { weekday: "short" })}</span>
        <span class="ski-pop-date">${date.getMonth() + 1}/${date.getDate()}</span><span class="wx">${icon || "–"}</span>
        <span class="snow-total">${b.snow >= 0.1 ? `${r1(b.snow)}"` : ""}</span></span>`;
    }).join("");
    // The last storm in the record of what fell (lineLastStorm), with its days
    const last = lineLastStorm(d);
    const md = k => new Date(`${k}T12:00`).toLocaleDateString([], { month: "short", day: "numeric" });
    box.querySelector(".ski-pop-storm").innerHTML = last
      ? `Last storm: <b class="snow-total">${r1(last.inches)}"</b> · ${last.from === last.to ? md(last.from) : `${md(last.from)}–${md(last.to)}`}${
        last.going ? " (still going)" : ""} <span class="muted">(model estimate)</span>`
      : `<span class="muted">No storm in the last ${SKI_PAST_DAYS} days.</span>`;
    update();
  }).catch(err => {
    console.warn(`Forecast unavailable for ${l.name}`, err);
    box.querySelector(".ski-pop-days").innerHTML = '<span class="muted small">No forecast right now.</span>';
    update();
  });

  try {
    const r = await lineRisk(l);
    const holder = box.querySelector(".ski-pop-avy");
    if (!r) { holder.innerHTML = '<span class="muted small">No avalanche center forecasts this spot.</span>'; update(); return; }
    const { watch, level, byBand, pwl } = r.risk(l);
    box.querySelector(".ski-avy-tags").innerHTML =
      (level >= 1 ? `<span class="avy-pill${level === 5 ? " dark" : ""}" style="background:${avyFill(level)}">${level} · ${avyWord(level)}${byBand ? "" : " · zone"}</span>` : "") +
      (pwl ? '<span class="pwl-tag">PWL</span>' : "");
    holder.innerHTML = r.cur
      ? `<div class="ski-pop-avy-row">${avyPyramid({ upper: r.cur.upper, middle: r.cur.middle, lower: r.cur.lower }, watch.bands)}
          ${r.problems.map(pr => `<span class="ski-pop-problem" title="${escHtml(pr.name)}: ${escHtml(pr.likelihood ?? "")}">${avyRose(pr.location || [], watch, 70)}
            <span>${escHtml(pr.name)}</span></span>`).join("")}</div>
         <span class="muted small">${escHtml(r.p.center)} · ${escHtml(r.fc?.forecast_zone?.[0]?.name || r.p.name)}${r.near ? " (nearest zone)" : ""}</span>`
      : `<span class="muted small">${escHtml(r.p.center)} shares only the overall danger here.</span>`;
  } catch (err) {
    console.warn(`Avalanche forecast unavailable for ${l.name}`, err);
  }
  update();
}

// The window for a newly clicked spot, or for changing a saved line (`existing`, opened from its
// map window with Modify): its height, aspect and steepness, a name, and optionally: the rest of
// the line drawn on the map (more clicks along it), other aspects and elevation bands it crosses
// (chips, each kind without the other), extra avalanche spots (single clicks, not joined to the
// line), and a new start point. Then Save, which replaces a saved line in place. The start
// point's own aspect is marked on its chip once it is known.
let skiEditingId = null; // the saved line being changed, hidden on the map meanwhile

// The window for a new or changed line is a strip along the bottom of the map, no taller than a
// third of it, with its sections side by side; ‹ and › (and a sideways swipe or scroll) move along
// them, and × closes it. Only one is open at a time (skiSheetNow). `onClose` runs when it is closed
// for good, not when it is only put away (hide) while points are picked on the map.
let skiSheetNow = null;
const closeSkiSheet = () => skiSheetNow?.close();
// Where a new line's window goes: over the 3D view while it shows the Ski Line Map, else on the 2D map
const skiOverlayHost = () => (ski3d && ski3dCtx?.from === skiMap && !ski3dCtx.preview ? document.getElementById("ski-map-3d") : skiMap.getContainer());
function skiSheet(content, onClose) {
  closeSkiSheet();
  const el = document.createElement("div");
  el.className = "ski-sheet";
  el.innerHTML = `<button type="button" class="ski-sheet-scroll" data-dir="-1" aria-label="Scroll left" title="Scroll left">‹</button>
    <div class="ski-sheet-strip"></div>
    <button type="button" class="ski-sheet-scroll" data-dir="1" aria-label="Scroll right" title="Scroll right">›</button>
    <button type="button" class="ski-sheet-close" aria-label="Close" title="Close">×</button>`;
  const strip = el.querySelector(".ski-sheet-strip");
  strip.append(content);
  L.DomEvent.disableClickPropagation(el); // clicks and scrolling in it don't reach the map
  L.DomEvent.disableScrollPropagation(el);
  // ...even from a button its own click redraws, which Leaflet would no longer find inside it
  el.addEventListener("click", e => e.stopPropagation());
  // The arrows show only where there is more to see that way
  const arrows = () => {
    const end = strip.scrollWidth - strip.clientWidth;
    el.querySelector('[data-dir="-1"]').hidden = strip.scrollLeft <= 2;
    el.querySelector('[data-dir="1"]').hidden = strip.scrollLeft >= end - 2;
  };
  strip.addEventListener("scroll", arrows);
  el.querySelectorAll(".ski-sheet-scroll").forEach(b => {
    b.onclick = () => strip.scrollBy({ left: Number(b.dataset.dir) * strip.clientWidth * 0.8, behavior: "smooth" });
  });
  let closed = false, host = null;
  // While it's open the map's corner buttons stay, lifted just above it (--ski-sheet-h, style.css), with
  // a red × at the top of the left-hand ones (over the compass and zoom) that stops without saving
  const lift = new ResizeObserver(() => host?.style.setProperty("--ski-sheet-h", `${el.offsetHeight}px`));
  const cancel = document.createElement("div");
  cancel.innerHTML = '<button type="button" title="Stop, without saving" aria-label="Stop, without saving">×</button>';
  ["click", "dblclick", "mousedown", "touchstart", "pointerdown", "wheel"].forEach(t => cancel.addEventListener(t, e => e.stopPropagation()));
  cancel.querySelector("button").onclick = () => sheet.close();
  const sheet = {
    shown: false,
    open() {
      host = skiOverlayHost();
      host.appendChild(el);
      host.style.setProperty("--ski-sheet-h", `${el.offsetHeight}px`);
      lift.observe(el);
      const gl = host.id === "ski-map-3d";
      cancel.className = `ski-sheet-cancel ${gl ? "maplibregl-ctrl" : "leaflet-control"}`;
      host.querySelector(gl ? ".maplibregl-ctrl-bottom-left" : ".leaflet-bottom.leaflet-left")?.prepend(cancel); // (the corner's first is its top)
      sheet.shown = skiPopupOpen = true;
      skiSheetNow = sheet;
      requestAnimationFrame(arrows);
      window.addEventListener("resize", arrows);
    },
    hide() {
      el.remove();
      cancel.remove();
      lift.disconnect();
      host?.style.removeProperty("--ski-sheet-h");
      sheet.shown = skiPopupOpen = false;
      window.removeEventListener("resize", arrows);
    },
    close() {
      if (closed) return;
      closed = true;
      if (skiSheetNow === sheet) skiSheetNow = null;
      sheet.hide();
      onClose();
    },
  };
  el.querySelector(".ski-sheet-close").onclick = () => sheet.close();
  return sheet;
}
// Moves the map so a spot sits in the middle of its top third (below the title over the map),
// leaving the open map under it and the window along the bottom
function skiSpotToTop(latlng) {
  // In 3D, the spot eased to the upper part of the view
  if (skiOverlayHost() !== skiMap.getContainer()) {
    ski3d.easeTo({ center: [latlng.lng, latlng.lat], offset: [0, -ski3d.getContainer().clientHeight * 0.2], duration: 500 });
    return;
  }
  const size = skiMap.getSize(), top = document.body.classList.contains("skimap-full") ? skiMapTop() : 0;
  const y = Math.max(top + 24, (top + size.y / 3) / 2);
  skiMap.panBy(skiMap.latLngToContainerPoint(latlng).subtract(L.point(size.x / 2, y)));
}

function newSkiLine(latlng, existing = null) {
  let lat = Number(latlng.lat.toFixed(5)), lon = Number(latlng.lng.toFixed(5));
  if (existing) { skiEditingId = existing.id; drawSkiMarkers(); }
  const box = document.createElement("div");
  box.className = "ski-pop ski-sheet-body";
  const chips = (kind, items) => `<div class="ski-chips" data-kind="${kind}">${items.map(([value, label]) =>
    `<button type="button" class="fav-btn ski-chip" data-value="${value}" aria-pressed="false">${label}</button>`).join("")}</div>`;
  box.innerHTML = `<section class="ski-sheet-part">
      <b>${existing ? "Modify ski line" : "New ski line"}</b><div class="muted small ski-terrain">Checking the slope here…</div>
      <div class="small ski-draw-tip">Tap the map for each point down the line, then <b>Save</b>.</div>
      <input class="fav-name" type="text" placeholder="Name this line" aria-label="Name this line">
      <div class="ski-pop-tools"><button type="button" class="fav-btn ski-save" data-go="save">Save</button><span class="ski-pick-tools" hidden></span></div>
    </section>
    <section class="ski-sheet-part ski-extra">
      <span class="muted small">Main point <i>(the marker, and what the forecast is for)</i></span>
      <div class="ski-pop-tools"><button type="button" class="fav-btn" data-go="move">⤧ Move main point</button></div>
      <span class="muted small">The rest of the line <i>(optional)</i></span>
      <div class="ski-pop-tools"><button type="button" class="fav-btn" data-go="route">✎ Draw more of the line</button></div>
      <span class="muted small ski-note" data-note="route" hidden></span>
    </section>
    <section class="ski-sheet-part ski-extra">
      <span class="muted small">Other aspects on this line <i>(optional)</i></span>
      ${chips("aspects", AVY_ASPECTS.map((a, i) => [a, COMPASS8[i]]))}
    </section>
    <section class="ski-sheet-part ski-extra">
      <span class="muted small">Other elevation bands <i>(optional)</i></span>
      ${chips("bands", AVY_BANDS.map(b => [b, b[0].toUpperCase() + b.slice(1)]))}
    </section>
    <section class="ski-sheet-part ski-extra">
      <span class="muted small">Extra avalanche spots <i>(optional)</i></span>
      <div class="ski-pop-tools"><button type="button" class="fav-btn" data-go="spots">+ Avy risk spots</button></div>
      <span class="muted small ski-note" data-note="spots" hidden></span>
    </section>`;
  const popup = skiSheet(box, () => { // saved or closed for good
    skiPointPicker = skiStopPicking = null;
    skiDraft = skiDraftChoose = null;
    ski3dDraftDraw();
    document.getElementById("ski-map-3d")?.classList.remove("ski-picking");
    skiMap.getContainer().classList.remove("ski-picking");
    pointLayer.remove();
    choiceLayer.remove();
    if (skiEditingId) { skiEditingId = null; drawSkiMarkers(); } // the saved line shows again (changed, if saved)
  });
  popup.open();
  if (existing) skiSpotToTop(latlng); // a new line leaves the map where it is

  // Clicking on the map for this line, in one of two ways: drawing the rest of the line (each click
  // adds a point joined to the last, Undo takes the last off), or adding extra avalanche spots
  // (single dots, not joined; clicking a dot takes it off). The window stays open meanwhile, with
  // pink buttons beside Save for the step in hand (Undo, Done; Cancel while moving the main point;
  // "Choose Forecast Point" and Keep this one after drawing), shown only while picking.
  // Every point gets its own aspect and height looked up.
  const route = [], spots = [], pointLayer = L.layerGroup().addTo(skiMap);
  let mainAt = existing?.mainAt ?? 0; // where the main point sits along the drawn line (see skiPath)
  const drawnLine = skiRoute([latlng], pointLayer, "#ff5c8a"); // pink while being drawn
  const redrawRoute = () => {
    mainAt = Math.min(mainAt, route.length);
    const corners = route.map(q => [q.lat, q.lon]);
    drawnLine.move([...corners.slice(0, mainAt), latlng, ...corners.slice(mainAt)]);
  };
  // The line's start point, marked so it stays in sight while the window is put away
  const startMarker = L.marker(latlng, { icon: L.divIcon({ className: "", html: '<div class="ski-pin" aria-hidden="true"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }),
    interactive: false }).addTo(pointLayer); // solid pink, unlike the hollow rings offered when choosing a main point
  const pickTools = box.querySelector(".ski-pick-tools");
  const describe = list => list.map(p => (p.ready ? `${aspect8(p.aspect) ?? "flat"} ${p.ft ? `${Math.round(p.ft).toLocaleString()} ft` : ""}`.trim() : "checking…")).join(" · ");
  let mode = null; // "route", "spots", "move" or "main" while picking
  const drawNotes = () => {
    const routeNote = box.querySelector('[data-note="route"]'), spotsNote = box.querySelector('[data-note="spots"]');
    routeNote.hidden = !route.length;
    routeNote.textContent = route.length ? `Line drawn with ${route.length + 1} points: ${describe(route)}.` : "";
    spotsNote.hidden = !spots.length;
    spotsNote.textContent = spots.length ? `${spots.length} spot${spots.length === 1 ? "" : "s"}: ${describe(spots)}.` : "";
    pickTools.hidden = !mode;
    box.querySelector(".ski-draw-tip").hidden = mode !== "route"; // the tip only while drawing
    pickTools.innerHTML = !mode ? "" : (mode === "main" ? '<span class="ski-pick-label">Choose Forecast Point</span>' : "") +
      (mode === "route" && route.length ? '<button type="button" class="fav-btn ski-pick-btn" data-pick="undo">Undo</button>' : "") +
      `<button type="button" class="fav-btn ski-pick-btn" data-pick="done">${mode === "move" ? "Cancel" : mode === "main" ? "Keep this one" : "Done"}</button>`;
    drawJustForecast();
    ski3dDraftDraw(); // the line so far, in 3D too
  };
  // For the 3D view: the line so far (its corners with the main point in its place, the extra
  // spots, the main point, and while choosing the main point the corners to choose from), and
  // choosing the main point by clicking near a corner (3D has no rings to click)
  skiDraft = () => {
    const corners = route.map(q => [q.lat, q.lon]), at = Math.min(mainAt, route.length);
    return { line: [...corners.slice(0, at), [lat, lon], ...corners.slice(at)], spots: spots.map(p => [p.lat, p.lon]),
      start: [lat, lon], choices: mode === "main" ? route.map(q => [q.lat, q.lon]) : [] };
  };
  skiDraftChoose = point => {
    if (mode !== "main") return false;
    const corners = [...route.slice(0, mainAt), null, ...route.slice(mainAt)];
    let best = null, bestPx = 24;
    corners.forEach((p, k) => {
      if (!p) return;
      const px = ski3d.project([p.lon, p.lat]), d = Math.hypot(px.x - point.x, px.y - point.y);
      if (d < bestPx) { best = [p, k]; bestPx = d; }
    });
    if (best) chooseMain(...best);
    return true;
  };
  ski3dDraftDraw(); // the start point shows in 3D at once
  // (a forecast point or a route is picked from +'s menu instead: skiAddPress)
  const drawJustForecast = () => {};
  // A point clicked now (its aspect and height looked up), or one already saved (`saved`)
  const point = (ll, saved = null) => {
    const p = { lat: Number(ll.lat.toFixed(5)), lon: Number(ll.lng.toFixed(5)), ready: false };
    if (saved) {
      Object.assign(p, { ft: saved.ft, aspect: saved.aspect, slope: saved.slope, ready: true });
      p.terrain = Promise.resolve();
      return p;
    }
    p.terrain = terrainAt(p.lat, p.lon).catch(() => ({ ft: null, aspect: null, slope: null })).then(t => {
      Object.assign(p, t, { ready: true });
      drawNotes();
    });
    return p;
  };
  const addRoute = (ll, saved = null) => {
    const p = point(ll, saved);
    p.dot = L.circleMarker(ll, { radius: 4, color: "#141517", weight: 1.5, fillColor: "#ececed", fillOpacity: 1, interactive: false }).addTo(pointLayer);
    route.push(p);
    redrawRoute();
    drawNotes();
  };
  const addSpot = (ll, saved = null) => {
    const p = point(ll, saved);
    // bubblingMouseEvents: false, so clicking the dot to remove it doesn't also add a spot there
    p.dot = L.circleMarker(ll, { radius: 6, color: "#fff", weight: 2, fillColor: "#ff5c8a", fillOpacity: 1, bubblingMouseEvents: false }).addTo(pointLayer);
    p.dot.on("click", () => {
      spots.splice(spots.indexOf(p), 1);
      pointLayer.removeLayer(p.dot);
      drawNotes();
    });
    spots.push(p);
    drawNotes();
  };
  // A new start point: the marker and the line's first corner move there, and its slope is looked up again
  const moveStart = ll => {
    latlng = ll;
    lat = Number(ll.lat.toFixed(5)); lon = Number(ll.lng.toFixed(5));
    startMarker.setLatLng(ll);
    redrawRoute();
    terrain = lookUpStart(terrainAt(lat, lon));
    picking(null);
  };
  // After drawing, choosing the main point: every corner of the line gets a ring to click, and the
  // clicked one swaps places with the current main point, which becomes an ordinary corner
  const choiceLayer = L.layerGroup();
  const showChoices = () => {
    choiceLayer.clearLayers().addTo(skiMap);
    const corners = [...route.slice(0, mainAt), null, ...route.slice(mainAt)]; // null: the main point itself
    corners.forEach((p, k) => {
      if (!p) return;
      L.circleMarker([p.lat, p.lon], { radius: 11, color: "#ff5c8a", weight: 3, fillColor: "#ff5c8a", fillOpacity: 0.25, bubblingMouseEvents: false })
        .on("click", () => chooseMain(p, k)).addTo(choiceLayer);
    });
  };
  const chooseMain = async (p, k) => {
    const t = await terrain; // the current main point's slope, which it keeps as a corner
    await p.terrain;
    const old = point(latlng, { ft: t.ft, aspect: t.aspect, slope: t.slope });
    old.dot = L.circleMarker(latlng, { radius: 4, color: "#141517", weight: 1.5, fillColor: "#ececed", fillOpacity: 1, interactive: false }).addTo(pointLayer);
    const corners = [...route.slice(0, mainAt), old, ...route.slice(mainAt)];
    corners.splice(k, 1); // the chosen corner leaves the list and becomes the main point
    pointLayer.removeLayer(p.dot);
    route.splice(0, route.length, ...corners);
    mainAt = k;
    latlng = L.latLng(p.lat, p.lon);
    lat = p.lat; lon = p.lon;
    startMarker.setLatLng(latlng);
    terrain = lookUpStart(Promise.resolve({ ft: p.ft, aspect: p.aspect, slope: p.slope }));
    redrawRoute();
    picking(null);
  };
  const picking = next => {
    if (mode === "route" && next === null && route.length) next = "main"; // drawing done: choose the main point next
    mode = next;
    if (next === "main") showChoices(); else choiceLayer.remove();
    skiPointPicker = next === "route" ? addRoute : next === "spots" ? addSpot : next === "move" ? moveStart : next === "main" ? () => {} : null;
    skiStopPicking = next ? () => { mode = null; picking(null); popup.close(); } : null; // leaving the page: stop without choosing
    skiMap.getContainer().classList.toggle("ski-picking", !!next); // crosshair over the map
    document.getElementById("ski-map-3d")?.classList.toggle("ski-picking", !!next); // and over 3D
    if (next) box.closest(".ski-sheet-strip")?.scrollTo({ left: 0, behavior: "smooth" }); // the pink buttons, beside Save, in view
    drawNotes();
  };
  box.querySelector('[data-go="move"]').onclick = () => picking("move");
  box.querySelector('[data-go="route"]').onclick = () => picking("route");
  box.querySelector('[data-go="spots"]').onclick = () => picking("spots");
  pickTools.onclick = e => {
    const go = e.target.closest("[data-pick]")?.dataset.pick;
    if (go === "done") picking(null);
    if (go === "undo") {
      const p = route.pop();
      if (!p) return;
      pointLayer.removeLayer(p.dot);
      redrawRoute();
      drawNotes();
    }
  };
  box.querySelectorAll(".ski-chip").forEach(chip => {
    chip.onclick = () => { if (!chip.disabled) chip.setAttribute("aria-pressed", chip.getAttribute("aria-pressed") !== "true"); drawJustForecast(); };
  });
  box.querySelector("input").addEventListener("input", drawJustForecast);
  // The start point's height, aspect and steepness, shown at the top; its own aspect is always
  // counted, so its chip is shown on and can't be turned off (a chip it took over earlier is freed)
  const lookUpStart = lookup => lookup.then(t => {
    box.querySelector(".ski-terrain").textContent = skiTerrainText(t);
    box.querySelectorAll(".ski-chip.own").forEach(c => { c.disabled = false; c.classList.remove("own"); c.title = ""; c.setAttribute("aria-pressed", "false"); });
    const own = t.aspect == null ? null : box.querySelector(`.ski-chips[data-kind="aspects"] [data-value="${AVY_ASPECTS[Math.round(t.aspect / 45) % 8]}"]`);
    if (own) { own.setAttribute("aria-pressed", "true"); own.disabled = true; own.title = "The start point's own aspect"; own.classList.add("own"); }
    return t;
  }).catch(() => ({ ft: null, aspect: null, slope: null }));
  const picked = kind => [...box.querySelectorAll(`.ski-chips[data-kind="${kind}"] .ski-chip[aria-pressed="true"]:not(:disabled)`)].map(c => c.dataset.value);
  const input = box.querySelector("input");
  // A saved line: its name, chips, drawn line and spots filled in, and its start point's slope as saved
  if (existing) {
    input.value = existing.name;
    for (const [kind, values] of [["aspects", existing.extraAspects], ["bands", existing.extraBands]]) {
      (values || []).forEach(v => box.querySelector(`.ski-chips[data-kind="${kind}"] [data-value="${v}"]`)?.setAttribute("aria-pressed", "true"));
    }
    (existing.route || []).forEach(p => addRoute(L.latLng(p.lat, p.lon), p));
    (existing.points || []).forEach(p => addSpot(L.latLng(p.lat, p.lon), p));
  }
  let terrain = lookUpStart(existing ? Promise.resolve({ ft: existing.ft, aspect: existing.aspect, slope: existing.slope }) : terrainAt(lat, lon));
  // Drawing from the start, as a route is: each tap on the map adds the line's next point (Undo and
  // Done beside Save; Done goes on to choosing the main point), with no "Draw the line" to press first
  picking("route");
  if (matchMedia("(pointer: fine)").matches) input.focus(); // with a mouse; on a touch screen it would raise the keyboard over the map
  // Save: the line is saved and the window closed at once, with whatever heights and aspects are
  // known; any still being looked up are filled into the saved line when they come
  // (fillSkiTerrain), so the next line can be started meanwhile
  let saving = false;
  const save = async () => {
    if (saving) return;
    saving = true;
    // The start point's lookup if it's done (a settled promise wins the race), else nothing yet
    const t = await Promise.race([terrain, Promise.resolve(null)]);
    const keep = list => list.map(p => (p.ready ? skiTerrainPoint(p) : { lat: p.lat, lon: p.lon, ft: null, aspect: null, slope: null }));
    const lines = loadSkiLines();
    const line = { id: existing?.id ?? newId(), name: input.value.trim() || existing?.name || `Line ${lines.length + 1}`, lat, lon,
      ...(t ? skiTerrainPoint(t, false) : { ft: null, aspect: null, slope: null }),
      extraAspects: picked("aspects"), extraBands: picked("bands"),
      route: keep(route), mainAt: Math.min(mainAt, route.length), points: keep(spots),
      links: existing?.links || [], tracks: existing?.tracks || [] }; // added on the line's own page, and kept through Modify
    const at = lines.findIndex(l => l.id === line.id);
    if (at >= 0) lines[at] = line; // a saved line, changed in place
    else lines.push(line);
    saveSkiLines(lines);
    skiData.delete(line.id); // its forecast is fetched again, in case the start point moved
    popup.close();
    drawSkiMarkers();
    const waiting = [...route, ...spots].filter(p => !p.ready);
    if (!t || waiting.length) fillSkiTerrain(line.id, t ? null : { lat, lon, terrain }, waiting);
  };
  box.querySelector('[data-go="save"]').onclick = save;
  input.addEventListener("keydown", e => { if (e.key === "Enter") save(); });
}

// A point's height, aspect and slope as a line keeps them (whole numbers); with `where`, its place too
const skiTerrainPoint = (p, where = true) => {
  const round = v => (v == null ? null : Math.round(v));
  return { ...(where ? { lat: p.lat, lon: p.lon } : {}), ft: round(p.ft), aspect: round(p.aspect), slope: round(p.slope) };
};
// The heights and aspects still being looked up when a line was saved, put into the saved line as
// they come: its main point (`start`: { lat, lon, terrain }, or null if it was known) and the
// corners and spots in `waiting`, each matched by its place. A point moved or taken off in the
// meantime (with Modify) is left alone, and nothing happens if the line was removed.
const skiFilling = new Set(); // ids of lines still being filled in
function fillSkiTerrain(id, start, waiting) {
  skiFilling.add(id);
  Promise.all([start?.terrain ?? null, ...waiting.map(p => p.terrain)]).then(([t]) => {
    skiFilling.delete(id); // before redrawing, so its panel shows what's known
    const lines = loadSkiLines(), l = lines.find(x => x.id === id);
    if (!l) return;
    let changed = false;
    if (start && t && l.lat === start.lat && l.lon === start.lon && l.ft == null && l.aspect == null) {
      Object.assign(l, skiTerrainPoint(t, false));
      changed = true;
    }
    for (const p of waiting) {
      const saved = [...(l.route || []), ...(l.points || [])].find(q => q.lat === p.lat && q.lon === p.lon && q.ft == null && q.aspect == null);
      if (saved && p.ready) { Object.assign(saved, skiTerrainPoint(p)); changed = true; }
    }
    if (!changed) { if (skiMap) drawSkiMarkers(); return; }
    saveSkiLines(lines);
    skiData.delete(id); // its forecast again, now at the start point's height
    if (skiMap) drawSkiMarkers();
    if (skiPanelLine === id) skiOpeners.get(id)?.(); // its open panel, with the aspects now known
    if (!document.getElementById("view-skilines").hidden) renderSkiLines();
  }).catch(err => console.warn("Line's heights and aspects not filled in", err))
    .finally(() => skiFilling.delete(id));
}

function removeSkiLine(id) {
  saveSkiLines(loadSkiLines().filter(l => l.id !== id));
  deletePhotosFor(id).catch(err => console.warn("Line's photos not removed", err)); // its photos go too
  skiData.delete(id);
  skiMap?.closePopup();
  closeSkiSheet();
  drawSkiMarkers();
  if (!document.getElementById("view-skilines").hidden) drawSkiLines();
}

// Back up: one JSON file with every line (links and tracks included) and every line's photos.
// Restore adds the backup's lines that aren't here and leaves the ones that are as they are, so
// restoring never removes or overwrites anything.
const SKI_BACKUP_KIND = "wasatch-ski-lines-backup";
const skiBackupNote = text => { document.getElementById("ski-backup-note").textContent = text; };
document.getElementById("ski-backup").addEventListener("click", async () => {
  const lines = loadSkiLines();
  let photos = [];
  try {
    const asText = blob => new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
    photos = await Promise.all((await photoStore("readonly", s => s.getAll())).filter(p => lines.some(l => l.id === p.lineId))
      .map(async p => ({ id: p.id, lineId: p.lineId, name: p.name, added: p.added, data: await asText(p.blob) })));
  } catch (err) {
    console.warn("Photos left out of the backup", err);
  }
  const file = new Blob([JSON.stringify({ kind: SKI_BACKUP_KIND, version: 1, saved: new Date().toISOString(), lines, photos })], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: `ski-lines-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  skiBackupNote(`Backed up ${lines.length} line${lines.length === 1 ? "" : "s"} and ${photos.length} photo${photos.length === 1 ? "" : "s"}.`);
});
document.getElementById("ski-restore").addEventListener("change", async e => {
  const input = e.currentTarget, file = input.files[0];
  input.value = "";
  if (!file) return;
  let backup;
  try { backup = JSON.parse(await file.text()); } catch { backup = null; }
  if (backup?.kind !== SKI_BACKUP_KIND || !Array.isArray(backup.lines)) { skiBackupNote("That file isn't a ski lines backup."); return; }
  const lines = loadSkiLines(), have = new Set(lines.map(l => l.id));
  const added = backup.lines.filter(l => l?.id && Number.isFinite(l.lat) && Number.isFinite(l.lon) && !have.has(l.id));
  const kept = saveSkiLines([...lines, ...added]);
  let photos = 0;
  for (const p of backup.photos || []) {
    if (!added.some(l => l.id === p.lineId) || typeof p.data !== "string") continue; // lines already here keep their own photos
    try {
      const blob = await (await fetch(p.data)).blob();
      await photoStore("readwrite", s => s.put({ id: p.id, lineId: p.lineId, blob, name: p.name, added: p.added }));
      photos++;
    } catch (err) {
      console.warn("Photo not restored", err);
    }
  }
  const skipped = backup.lines.length - added.length;
  skiBackupNote(`Restored ${added.length} line${added.length === 1 ? "" : "s"} and ${photos} photo${photos === 1 ? "" : "s"}${
    skipped ? ` (${skipped} already here, left as they are)` : ""}.${kept ? "" : " The browser wouldn't save them, so they're only kept until this tab closes."}`);
  added.forEach(l => skiData.delete(l.id));
  if (skiMap) drawSkiMarkers();
  renderSkiLines();
  if (photos) skiSyncSoon();
});

// ---------- Duplicate lines ----------
// "Find duplicate lines" (by Back up): lines with the same name (plainName) in the same place (main
// points within DUP_NEAR_M, or one's drawn line along the other's) are one line saved more than once.
// Each set becomes one line: the copy with the most on it (GPS tracks, links, photos, notes, drawn
// line) is kept, the others' links, tracks, notes and photos go onto it, and they're removed (from
// the account and synced devices too). A backup file is downloaded first, in case.
const DUP_NEAR_M = 300, DUP_ALONG_M = 100;
function skiDuplicateGroups(lines = loadSkiLines()) {
  const groups = [], used = new Set();
  const spots = l => { const path = skiPath(l); return path.length > 1 ? sampleTrack(path, 50, 60) : path; };
  lines.forEach((l, i) => {
    const key = plainName(l.name || "");
    if (used.has(l.id) || !key) return;
    const same = lines.filter((m, j) => j > i && !used.has(m.id) && plainName(m.name || "") === key &&
      (metresBetween([l.lat, l.lon], [m.lat, m.lon]) <= DUP_NEAR_M || nearestTo(spots(m), l) <= DUP_ALONG_M));
    if (!same.length) return;
    [l, ...same].forEach(x => used.add(x.id));
    groups.push([l, ...same]);
  });
  return groups;
}
async function mergeSkiDuplicates() {
  const note = skiBackupNote, groups = skiDuplicateGroups();
  if (!groups.length) { note("No duplicate lines found: no two of your lines have the same name in the same place."); return; }
  let photos = [];
  try { photos = await photoStore("readonly", s => s.getAll()); } catch { /* photos unavailable here */ }
  const richness = l => (l.tracks?.length || 0) * 3 + (l.links?.length || 0) * 2 + photos.filter(p => p.lineId === l.id).length * 3 +
    (l.notes ? 2 : 0) + (l.route?.length ? 1 : 0) + (l.points?.length ? 1 : 0);
  const extra = groups.reduce((s, g) => s + g.length - 1, 0);
  const list = groups.slice(0, 15).map(g => `• ${g[0].name} (${g.length} copies)`).join("\n") + (groups.length > 15 ? `\n…and ${groups.length - 15} more` : "");
  if (!confirm(`Found ${groups.length} line${groups.length === 1 ? "" : "s"} saved more than once (${extra} extra cop${extra === 1 ? "y" : "ies"}):\n\n${list}\n\n` +
    "Merge each into one line? Every copy's links, GPS tracks, notes and photos are kept on the merged line. A backup file is downloaded first.")) return;
  const noteEl = document.getElementById("ski-backup-note"), before = noteEl.textContent;
  document.getElementById("ski-backup").click(); // (reads the lines straight away, before anything changes)
  const lines = loadSkiLines(), byId = new Map(lines.map(l => [l.id, l])), drop = new Set();
  const uniq = (list, key) => { const seen = new Set(); return list.filter(x => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; }); };
  for (const g of groups) {
    const [keep, ...rest] = g.map(l => byId.get(l.id)).sort((a, b) => richness(b) - richness(a) || (a.updated || 0) - (b.updated || 0));
    for (const x of rest) {
      keep.links = uniq([...(keep.links || []), ...(x.links || [])], k => k.url || JSON.stringify(k));
      keep.tracks = uniq([...(keep.tracks || []), ...(x.tracks || [])], t => t.url || `${t.name}|${t.coords?.length ?? ""}|${t.gain ?? ""}`);
      if (x.notes && x.notes !== keep.notes) keep.notes = keep.notes ? `${keep.notes}\n\n${x.notes}` : x.notes;
      if (x.skied && !keep.skied) keep.skied = x.skied;
      if (!keep.route?.length && x.route?.length) { keep.route = x.route; keep.mainAt = x.mainAt; }
      if (!keep.points?.length && x.points?.length) keep.points = x.points;
      for (const ph of photos.filter(ph => ph.lineId === x.id)) {
        try { await photoStore("readwrite", s => s.put({ ...ph, lineId: keep.id })); } catch (err) { console.warn("Photo not moved", err); }
      }
      drop.add(x.id);
    }
    skiData.delete(keep.id);
  }
  saveSkiLines(lines.filter(l => !drop.has(l.id))); // (the removed copies noted as gone, so they go from the account and other devices too)
  drop.forEach(id => skiData.delete(id));
  if (skiMap) drawSkiMarkers();
  renderSkiLines();
  for (let i = 0; i < 50 && noteEl.textContent === before; i++) await new Promise(ok => setTimeout(ok, 100)); // the backup's own note first, then this after it
  note(`Merged ${extra} extra cop${extra === 1 ? "y" : "ies"} into ${groups.length} line${groups.length === 1 ? "" : "s"}. The backup file (${noteEl.textContent.replace(/\.$/, "").toLowerCase()}) has them as they were.` +
    (sbAdmin ? " Press Publish in Your account to take the duplicates off the public map too." : ""));
  if (sbAdmin && confirm("Publish again now, so the duplicates come off the map everyone sees too?")) {
    const holder = document.createElement("p");
    await pubPublishAll(holder);
    note(`${document.getElementById("ski-backup-note").textContent} ${holder.textContent}`);
  }
}
document.getElementById("ski-dupes")?.addEventListener("click", e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  mergeSkiDuplicates().catch(err => { console.warn(err); skiBackupNote(`Couldn't merge them: ${err.message || err}`); }).finally(() => { btn.disabled = false; });
});
// ---------- GPS files into ski lines ----------
// Import GPX files on the Ski Lines page: each file (GPX, KML or GeoJSON) becomes a line, saved and
// synced like one made on the map. Heights along the track (Open-Meteo, about 90 m detail, at the
// points trackVert uses) find its biggest descent: the track's turning points, wherever it turns
// after rising or falling IMPORT_TURN_M, and the biggest drop from a top to the next bottom. That
// descent, simplified to at most IMPORT_MAX_CORNERS corners, is the drawn line, from its top (the
// main point) down, each corner with its height, aspect and slope (terrainAt, as when clicked). The
// whole file is the line's GPS track. A file that skis lines already saved (or made earlier in the
// same import) adds its track to them instead, one line per place (see importGpsFile): matched by
// name nearby, or by each descent's top within IMPORT_SAME_M of a line's main point, or the run
// mostly along a drawn line (or that line mostly along it: IMPORT_SAME_SHARE within IMPORT_NEAR_M).
const IMPORT_AREA_M = 400; // lines closer than this are one place: a track goes to only one of them
const IMPORT_SAME_M = 150, IMPORT_NEAR_M = 80, IMPORT_SAME_SHARE = 0.7, IMPORT_TURN_M = 60, IMPORT_MIN_DROP_M = 60, IMPORT_MAX_CORNERS = 14;
// The share of points (each [lat, lon]) within IMPORT_NEAR_M of a path, measured to its segments in ground metres
function alongShare(points, path) {
  const kx = 111320 * Math.cos(path[0][0] * Math.PI / 180), ky = 110540, xy = ([la, lo]) => [lo * kx, la * ky];
  const segs = path.slice(1).map((p, i) => [xy(path[i]), xy(p)]);
  const near = p => {
    const [px, py] = xy(p);
    return segs.some(([[ax, ay], [bx, by]]) => {
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
      return Math.hypot(px - ax - t * dx, py - ay - t * dy) <= IMPORT_NEAR_M;
    });
  };
  return points.filter(near).length / points.length;
}
// Names compared loosely: lower case, accents, punctuation, "the" and file-ish bits (dates, "gpx",
// "track") left out. Two names are alike (0–1) by the better of: how few letters must change to
// turn one into the other (typos: "Amore Vida" and "Amora Vida" 0.9), and their words, 0.9 when
// every word of the shorter one (two words or more, each allowing a typo) is in the longer ("Baldy
// Chute" and "Baldy Main Chute"), or when a single longer word is ("Superior" and "Mount Superior").
const IMPORT_NAME_M = 1500, IMPORT_NAME_ALIKE = 0.75;
const plainName = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/\.(gpx|kml|geojson|json)$/, "").replace(/\b(\d{4}[-_]?\d{2}[-_]?\d{2}|gpx|track|activity|the)\b/g, " ")
  .replace(/[^a-z0-9]+/g, " ").trim();
function nameAlike(a, b) {
  a = plainName(a); b = plainName(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const [few, many] = [a.split(" "), b.split(" ")].sort((x, y) => x.length - y.length);
  const wordIn = w => many.some(m => m === w || (w.length >= 5 && m.length >= 5 && letterAlike(w, m) >= 0.8));
  if ((few.length >= 2 || few[0].length >= 6) && few.every(wordIn)) return 0.9;
  return letterAlike(a, b);
}
// 1 − (letters changed, added or taken away to turn one into the other) / the longer's length
function letterAlike(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return 1 - d[b.length] / Math.max(a.length, b.length);
}
// The nearest any of `points` comes to a line (its drawn line, or its main point), in metres
function nearestTo(points, l) {
  const path = skiPath(l), along = path.length > 1 ? sampleTrack(path, 50, 120) : path;
  let best = Infinity;
  for (const p of points) for (const q of along) best = Math.min(best, metresBetween(p, q));
  return best;
}
async function elevationsM(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i += 100) {
    const part = pts.slice(i, i + 100);
    const j = await apiJson(`https://api.open-meteo.com/v1/elevation?latitude=${part.map(p => p[0].toFixed(5)).join(",")}&longitude=${part.map(p => p[1].toFixed(5)).join(",")}`);
    out.push(...j.elevation);
  }
  return out;
}
// [top, bottom] indices of the biggest descent in a list of heights, or null if none drops IMPORT_MIN_DROP_M
const biggestDescent = elev => allDescents(elev)[0] ?? null;
// Every descent (a top to the next bottom, dropping IMPORT_MIN_DROP_M or more), biggest first
function allDescents(elev) {
  const peaks = [], troughs = [];
  let mode = 0, hi = 0, lo = 0; // mode: 1 rising, -1 falling, 0 not known yet
  for (let i = 1; i < elev.length; i++) {
    if (mode !== -1) {
      if (elev[i] > elev[hi]) hi = i;
      if (elev[hi] - elev[i] >= IMPORT_TURN_M) { peaks.push(hi); mode = -1; lo = i; continue; }
    }
    if (mode !== 1) {
      if (elev[i] < elev[lo]) lo = i;
      if (elev[i] - elev[lo] >= IMPORT_TURN_M) { if (mode === -1) troughs.push(lo); mode = 1; hi = i; }
    }
  }
  if (mode === -1) troughs.push(lo);
  return peaks.map(p => [p, troughs.find(k => k > p)])
    .filter(([p, t]) => t != null && elev[p] - elev[t] >= IMPORT_MIN_DROP_M)
    .sort((a, b) => (elev[b[0]] - elev[b[1]]) - (elev[a[0]] - elev[a[1]]));
}
// A path's corners (Douglas-Peucker, in ground metres), the tolerance doubled until there are at most `max`
function simplifyPath(pts, max) {
  const kx = 111320 * Math.cos(pts[0][0] * Math.PI / 180), ky = 110540;
  const xy = pts.map(([la, lo]) => [lo * kx, la * ky]);
  const off = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    return len ? Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len : Math.hypot(p[0] - a[0], p[1] - a[1]);
  };
  for (let tol = 15; ; tol *= 2) {
    const keep = new Set([0, pts.length - 1]);
    const split = (i, j) => {
      let far = -1, at = -1;
      for (let k = i + 1; k < j; k++) { const d = off(xy[k], xy[i], xy[j]); if (d > far) { far = d; at = k; } }
      if (far > tol) { keep.add(at); split(i, at); split(at, j); }
    };
    split(0, pts.length - 1);
    if (keep.size <= max) return [...keep].sort((a, b) => a - b).map(k => pts[k]);
  }
}
// "Always make a new line": a checkbox by the import buttons (Ski Lines page, and the map's upload
// menu), kept between visits. Ticked, every file becomes a new line, even one that matches a line
// you already have by name or place (which otherwise gets the file's track instead).
const IMPORT_NEW_KEY = "wasatch-ski-import-new-v1";
let importAlwaysNew = (() => { try { return localStorage.getItem(IMPORT_NEW_KEY) === "1"; } catch { return false; } })();
function setImportAlwaysNew(on) {
  importAlwaysNew = on;
  try { localStorage.setItem(IMPORT_NEW_KEY, on ? "1" : "0"); } catch {}
  document.querySelectorAll(".import-always-new").forEach(box => { box.checked = on; });
}
const importNewBox = () => `<label class="small import-new-label"><input type="checkbox" class="import-always-new"${importAlwaysNew ? " checked" : ""}> Always make a new line</label>`;
document.addEventListener("change", e => { if (e.target.classList?.contains("import-always-new")) setImportAlwaysNew(e.target.checked); });
// "Import as": Ski line or Route, above that checkbox in both import places, kept between visits. A
// route is the file's whole track (importRouteFile); "Always make a new line" is for ski lines only,
// so it's out of sight while Route is picked, still taking its room so the box keeps its size.
const IMPORT_KIND_KEY = "wasatch-import-kind-v1", IMPORT_ROUTE_CORNERS = 400;
let importKind = (() => { try { return localStorage.getItem(IMPORT_KIND_KEY) === "route" ? "route" : "line"; } catch { return "line"; } })();
let importKindN = 0; // (each box its own radio group)
function setImportKind(kind) {
  importKind = kind === "route" ? "route" : "line";
  try { localStorage.setItem(IMPORT_KIND_KEY, importKind); } catch { /* not kept */ }
  document.querySelectorAll(".import-kind input").forEach(r => { r.checked = r.value === importKind; });
  // (kept in its place, only out of sight and off, so nothing around it moves)
  document.querySelectorAll(".import-new-label").forEach(l => { l.classList.toggle("import-new-off", importKind === "route"); l.querySelector("input").disabled = importKind === "route"; });
}
const importKindBox = () => {
  const n = `import-kind-${++importKindN}`;
  return `<div class="import-kind" role="radiogroup" aria-label="Import each file as">
    <label><input type="radio" name="${n}" value="line"${importKind === "line" ? " checked" : ""}><span>Ski line</span></label>
    <label><input type="radio" name="${n}" value="route"${importKind === "route" ? " checked" : ""}><span>Route</span></label></div>`;
};
document.addEventListener("change", e => { if (e.target.closest?.(".import-kind")) setImportKind(e.target.value); });
// A file made into a route: its whole track, down to its corners (simplifyPath), with its distance,
// climb, descent and height graph worked out as for a drawn route (routeProfile). The same file
// imported again (the same name and points) isn't added twice.
async function importRouteFile(file, say) {
  const { coords, name } = readTrackFile(await file.text(), file.name);
  say("working out its climb and distance…");
  const pts = simplifyPath(coords, IMPORT_ROUTE_CORNERS).map(([la, lo]) => [Number(la.toFixed(5)), Number(lo.toFixed(5))]);
  const same = loadRoutes().find(x => x.name === name && x.pts?.length === pts.length && x.pts[0]?.[0] === pts[0][0] && x.pts[0]?.[1] === pts[0][1]);
  if (same) return { route: same, already: true };
  const s = await routeProfile(pts).catch(() => ({ dist: Math.round(routeLength(pts)), up: 0, down: 0, top: null, low: null, prof: [] }));
  const route = { id: newId(), name: name || "Imported route", pts, ...s, shown: true, created: Date.now() };
  saveRoutes([...loadRoutes(), route]);
  return { route };
}
setImportAlwaysNew(importAlwaysNew); // the Ski Lines page's box, as last left
async function importGpsFile(file, say) {
  const { coords, name } = readTrackFile(await file.text(), file.name);
  say("finding the descent…");
  const pts = sampleTrack(coords), elev = await elevationsM(pts);
  // The track's climbing and descending, as trackVert works it out (the same points)
  let gain = 0, loss = 0, ref = elev[0];
  for (const e of elev.slice(1)) {
    if (e - ref >= 2) { gain += e - ref; ref = e; } else if (ref - e >= 2) { loss += ref - e; ref = e; }
  }
  const track = { id: newId(), name, kind: "file", coords: thinTrack(coords), gain: Math.round(gain * 3.28084), loss: Math.round(loss * 3.28084) };
  const runs = allDescents(elev), run = runs[0] ?? null;
  // No descent big enough (a short or flat file): the whole file is the line, from its higher end
  const whole = elev[0] >= elev[elev.length - 1] ? pts : [...pts].reverse();
  const top = run ? pts[run[0]] : whole[0];
  // The lines of yours this file skis, whose track then goes with each. By name: of your lines the
  // file passes within IMPORT_NAME_M of, the one whose name is most like the file's (its track's
  // name or its file name). By place, for each of its descents (a long day can ski several): the
  // line whose main point is near that descent's top, or with most of either run along the other.
  // Lines within IMPORT_AREA_M of each other count as one place (the same gully or face), where
  // only the best-matched one gets the track: the named line, then the most of the run along it.
  const lines = loadSkiLines();
  const alike = l => Math.max(nameAlike(name, l.name), nameAlike(file.name, l.name));
  const named = lines.map(l => ({ l, a: alike(l) })).filter(x => x.a >= IMPORT_NAME_ALIKE)
    .map(x => ({ ...x, d: nearestTo(pts, x.l) })).filter(x => x.d <= IMPORT_NAME_M)
    .sort((x, y) => y.a - x.a || x.d - y.d)[0]?.l;
  const runAlong = (seg, l) => { // how well a descent matches a line (0: not at all)
    const path = skiPath(l);
    let s = metresBetween([l.lat, l.lon], seg[0]) <= IMPORT_SAME_M ? IMPORT_SAME_SHARE : 0;
    if (path.length > 1) s = Math.max(s, alongShare(seg, path), alongShare(sampleTrack(path, 30, 200), seg));
    return s >= IMPORT_SAME_SHARE ? s : 0;
  };
  const found = named ? [{ l: named, score: 2 }] : [];
  for (const seg of runs.length ? runs.map(([p, t]) => pts.slice(p, t + 1)) : [whole]) {
    const best = lines.map(l => ({ l, score: runAlong(seg, l) })).filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score || alike(b.l) - alike(a.l))[0];
    if (best) found.push(best);
  }
  const ends = l => { const path = skiPath(l); return path.length > 1 ? sampleTrack(path, 50, 120) : path; };
  const keep = [];
  found.sort((a, b) => b.score - a.score).forEach(f => {
    if (!keep.some(k => k.l.id === f.l.id || nearestTo(ends(f.l), k.l) <= IMPORT_AREA_M)) keep.push(f);
  });
  if (keep.length && !importAlwaysNew) { // "Always make a new line" ticked: no matching, a new line each time
    const added = [], already = [];
    keep.forEach(({ l }) => {
      l.tracks ||= [];
      if (l.tracks.some(t => t.name === track.name && t.coords?.length === track.coords.length)) { already.push(l); return; }
      l.tracks.push({ ...track, id: newId() }); // each line its own copy
      added.push(l);
    });
    // A matched line that's only a dot (no drawn line yet) gets this file's path as its line, from
    // its main point (or the path's top, if the main point isn't at either end of it)
    const dots = keep.map(k => k.l).filter(l => !l.route?.length);
    let drawn = 0;
    if (dots.length) {
      say("drawing the line…");
      const corners = simplifyPath(run ? pts.slice(run[0], run[1] + 1) : whole, IMPORT_MAX_CORNERS);
      const terr = await Promise.all(corners.map(([la, lo]) => terrainAt(la, lo).catch(() => ({ ft: null, aspect: null, slope: null }))));
      const round = v => (v == null ? null : Math.round(v));
      const route = corners.map(([la, lo], k) => ({ lat: Number(la.toFixed(5)), lon: Number(lo.toFixed(5)), ft: round(terr[k].ft), aspect: round(terr[k].aspect), slope: round(terr[k].slope) }));
      dots.forEach(l => {
        const near = p => metresBetween([l.lat, l.lon], [p.lat, p.lon]) <= IMPORT_NEAR_M;
        l.route = near(route[0]) ? route.slice(1) : near(route[route.length - 1]) ? route.slice(0, -1).reverse() : route;
        l.mainAt = 0;
        drawn++;
      });
    }
    if (added.length || drawn) saveSkiLines(lines);
    return { lines: added, already, dotted: dots, attached: true, byName: !!named, named };
  }
  say("reading the terrain…");
  const corners = simplifyPath(run ? pts.slice(run[0], run[1] + 1) : whole, IMPORT_MAX_CORNERS); // always a drawn line
  const terr = await Promise.all(corners.map(([la, lo]) => terrainAt(la, lo)));
  const round = v => (v == null ? null : Math.round(v));
  const at = (k, [la, lo]) => ({ lat: Number(la.toFixed(5)), lon: Number(lo.toFixed(5)), ft: round(terr[k].ft), aspect: round(terr[k].aspect), slope: round(terr[k].slope) });
  const main = at(0, corners[0]);
  const line = { id: newId(), name, lat: main.lat, lon: main.lon, ft: main.ft, aspect: main.aspect, slope: main.slope,
    extraAspects: [], extraBands: [], route: corners.slice(1).map((p, k) => at(k + 1, p)), mainAt: 0, points: [], links: [], tracks: [track] };
  const fresh = loadSkiLines(); // read again: the terrain took a moment
  fresh.push(line);
  saveSkiLines(fresh);
  return { line, made: true, dropFt: run ? Math.round((elev[run[0]] - elev[run[1]]) * 3.28084) : null };
}
// Imports the files one by one, a row for each in `list` (the Ski Lines page's, or the map's box);
// returns the lines made or added to
async function importGpsLines(files, list = document.getElementById("ski-import-list")) {
  list.hidden = false;
  list.innerHTML = "";
  const touched = [];
  for (const file of files) {
    const li = document.createElement("li");
    li.innerHTML = `<b>${escHtml(file.name)}</b> <span class="muted">reading…</span>`;
    list.append(li);
    const say = (html, cls = "muted") => { li.querySelector("span").className = cls; li.querySelector("span").innerHTML = html; };
    try {
      if (importKind === "route") { // as a route
        const { route, already } = await importRouteFile(file, text => say(escHtml(text)));
        say(already ? `already imported as the route <b>${escHtml(route.name)}</b>`
          : `✓ new route <b>${escHtml(route.name)}</b> · ${routeMiles(route.dist)}${route.up ? ` · ${routeFt(route.up)} up` : ""}`, already ? "muted" : "ski-import-ok");
        touched.push(route);
        continue;
      }
      const r = await importGpsFile(file, text => say(escHtml(text)));
      const link = l => `<a href="${skiLineHref(l)}">${escHtml(l.name)}</a>`;
      if (r.attached) {
        // Added to one line or several (a long day), and any it was already on
        const why = l => (l.id === r.named?.id ? " (its name matches, and it's nearby)" : " (it skis the same run)");
        const parts = [r.lines.length ? `✓ track added to ${r.lines.map(l => link(l) + why(l)).join(", ")}` : "",
          r.already.length ? `track already on ${r.already.map(link).join(", ")}` : "",
          r.dotted.length ? `line drawn from the file for ${r.dotted.map(link).join(", ")} (it was just a dot)` : ""].filter(Boolean);
        say(parts.join(" · "), r.lines.length || r.dotted.length ? "ski-import-ok" : "muted");
        [...r.lines, ...r.dotted].forEach(l => skiData.delete(l.id));
        touched.push(...r.lines, ...r.already);
      } else {
        say(`✓ new line ${link(r.line)}${r.dropFt ? ` · ${r.dropFt.toLocaleString()} ft descent` : " · no big descent, so the whole file is the line"}${
          r.line.aspect != null ? `, ${aspect8(r.line.aspect)}-facing at the top` : ""}`, "ski-import-ok");
        skiData.delete(r.line.id);
        touched.push(r.line);
      }
    } catch (err) {
      console.warn(`Couldn't import ${file.name}`, err);
      say(`couldn't import it: ${escHtml(err.message || String(err))}`, "sync-bad");
    }
  }
  if (!syncConfig() && !sbUser && !sbHasSession()) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = `You're not signed in, so these ${importKind === "route" ? "routes" : "lines"} are in this browser only. Sign in (☰ → Sign in) to keep them in your account.`;
    list.append(li);
  }
  if (skiMap) drawSkiMarkers();
  if (!document.getElementById("view-skilines").hidden) renderSkiLines();
  if (!document.getElementById("view-routes")?.hidden) renderRoutes();
  return touched;
}
// Files picked (several at once), a whole folder (its GPS files, subfolders too), or either dropped
// on the import card or the map. In folders and drops, anything that isn't a GPS file by its name
// is left out; files picked one by one are all tried (a phone may name them oddly), and any that
// can't be read say so in the list.
const isGpsFile = f => /\.(gpx|kml|geojson|json)$/i.test(f.name);
let importing = false;
async function importPicked(files, list = document.getElementById("ski-import-list"), onlyGps = true) {
  const gps = (onlyGps ? files.filter(isGpsFile) : files).sort((a, b) => a.name.localeCompare(b.name));
  if (!gps.length) { list.hidden = false; list.innerHTML = '<li class="muted">No GPX, KML or GeoJSON files in that.</li>'; return []; }
  if (importing) return [];
  importing = true;
  try { return await importGpsLines(gps, list); } finally { importing = false; }
}
["ski-import", "ski-import-folder"].forEach(id => document.getElementById(id).addEventListener("change", e => {
  const files = [...e.currentTarget.files];
  e.currentTarget.value = "";
  if (files.length) importPicked(files, undefined, e.currentTarget.id === "ski-import-folder");
}));
// Dropped items: files as they are, folders opened (and their folders) for the files inside
async function droppedFiles(items) {
  const out = [];
  const walk = async entry => {
    if (!entry) return;
    if (entry.isFile) { out.push(await new Promise((ok, no) => entry.file(ok, no))); return; }
    const reader = entry.createReader();
    for (let batch; (batch = await new Promise((ok, no) => reader.readEntries(ok, no))).length;) for (const e of batch) await walk(e);
  };
  for (const entry of [...items].map(i => i.webkitGetAsEntry?.())) await walk(entry);
  return out;
}
document.getElementById("import-kind-page")?.insertAdjacentHTML("afterbegin", importKindBox().replace(/^<div class="import-kind"/, "<div class=\"import-kind\" id=\"import-kind-inner\""));
setImportKind(importKind);
const importCard = document.querySelector(".ski-import");
importCard.addEventListener("dragover", e => { e.preventDefault(); importCard.classList.add("ski-import-over"); });
importCard.addEventListener("dragleave", e => { if (!importCard.contains(e.relatedTarget)) importCard.classList.remove("ski-import-over"); });
importCard.addEventListener("drop", async e => {
  e.preventDefault();
  importCard.classList.remove("ski-import-over");
  const items = e.dataTransfer.items;
  const files = items?.length && items[0].webkitGetAsEntry ? await droppedFiles(items) : [...e.dataTransfer.files];
  importPicked(files);
});

document.getElementById("ski-jump").addEventListener("click", e =>
  document.querySelector(`.tab[data-view="${e.currentTarget.dataset.to}"]`)?.click());

// Opens the Ski Lines page, scrolled to one line (its zone opened)
function openSkiLines(id) {
  const line = loadSkiLines().find(l => l.id === id);
  if (line && avyZonesData) { skiGroupsOpen.add(skiGroupKey(line)); saveGroupsOpen(); }
  document.querySelector('.tab[data-view="skilines"]').click();
  setTimeout(() => document.querySelector(`.ski-card[data-id="${id}"]`)?.scrollIntoView({ block: "start" }), 50);
}

// Opens the Ski Line Map on one line, with its side panel open
function showSkiLineOnMap(id) {
  document.querySelector('.tab[data-view="skimap"]').click();
  if (!skiMap) return;
  skiOpeners.get(id)?.(); // the map moves onto it
}

// ---------- Routes ----------
// A route is a way through the mountains drawn on the Ski Line Map: usually up a skin track, down a
// line, maybe on to more lines or areas, wherever someone means to go. Made from the + window's
// "Route" button (newRoute): each click on the map adds a point. Saved in this browser under
// ROUTES_KEY, and synced with the lines (syncOnce) and stamped and removed the same way. Each keeps
// its distance, its climb and descent, and its height profile, worked out from AWS's elevation tiles
// (the 3D view's, demTile) every ROUTE_STEP_M along it. Drawn on both maps in ROUTE_INK with a white
// edge and its name along it, under the lines; "Show on map" (on the Routes page) hides or shows each.
const ROUTES_KEY = "wasatch-routes-v1", ROUTE_INK = "#7b3fa0", ROUTE_INK_LIGHT = "#c49be0", ROUTE_DEM_Z = 14, ROUTE_STEP_M = 25;
const loadRoutes = () => { try { const r = JSON.parse(localStorage.getItem(ROUTES_KEY)); return Array.isArray(r) ? r : []; } catch { return []; } };
// Saves the routes; an edit stamps changed ones with `updated`, notes removed ones, and syncs (as saveSkiLines)
function saveRoutes(routes, edited = true) {
  if (edited) {
    const now = Date.now(), before = new Map(loadRoutes().map(r => [r.id, r]));
    routes.forEach(r => { const was = before.get(r.id); if (!was || JSON.stringify({ ...was, updated: 0 }) !== JSON.stringify({ ...r, updated: 0 })) r.updated = now; });
    noteGone([...before.keys()].filter(id => !routes.some(r => r.id === id)));
    skiSyncSoon();
  }
  try { localStorage.setItem(ROUTES_KEY, JSON.stringify(routes)); } catch { alert("This browser wouldn't save the route."); }
  drawRoutes();
}
const routeMetres = ([la1, lo1], [la2, lo2]) => Math.hypot((lo2 - lo1) * 111320 * Math.cos(((la1 + la2) / 2) * Math.PI / 180), (la2 - la1) * 110540);
const routeLength = pts => pts.reduce((s, p, i) => (i ? s + routeMetres(pts[i - 1], p) : 0), 0);
const routeMiles = m => `${(m / 1609.344).toFixed(m < 16093 ? 1 : 0)} mi`;
const routeFt = ft => `${Math.round(ft).toLocaleString()} ft`;
// The ground's height (m) at a spot: the tiles' heights between their four nearest points
async function routeHeight(lat, lon) {
  const n = 2 ** ROUTE_DEM_Z;
  const x = ((lon + 180) / 360) * n * 256 - 0.5, y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n * 256 - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const at = async (X, Y) => { const t = await demTile(ROUTE_DEM_Z, Math.floor(X / 256), Math.floor(Y / 256)); return t ? t[(Y & 255) * 256 + (X & 255)] : null; };
  const [a, b, c, d] = await Promise.all([at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)]);
  if ([a, b, c, d].some(v => v == null)) return a ?? b ?? c ?? d;
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
// Along a route every ROUTE_STEP_M: its length (m), the climb and descent (ft; the heights evened out
// over five steps first, so the tiles' small bumps don't add up), its highest and lowest points (ft),
// and the profile, at most 120 points of [metres along, ft]
async function routeProfile(pts) {
  const samples = [{ d: 0, p: pts[0] }];
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = routeMetres(pts[i - 1], pts[i]), k = Math.max(1, Math.ceil(seg / ROUTE_STEP_M));
    for (let j = 1; j <= k; j++) samples.push({ d: run + (seg * j) / k, p: [pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * j) / k, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * j) / k] });
    run += seg;
  }
  const raw = await Promise.all(samples.map(s => routeHeight(s.p[0], s.p[1])));
  const m = raw.map((v, i) => v ?? raw.slice(0, i).reverse().find(x => x != null) ?? raw.find(x => x != null) ?? 0);
  const even = m.map((_, i) => { const w = m.slice(Math.max(0, i - 2), i + 3); return w.reduce((s, v) => s + v, 0) / w.length; });
  let up = 0, down = 0;
  for (let i = 1; i < even.length; i++) { const dz = even[i] - even[i - 1]; if (dz > 0) up += dz; else down -= dz; }
  const FT = 3.28084, every = Math.max(1, Math.ceil(samples.length / 120));
  const prof = samples.filter((_, i) => i % every === 0 || i === samples.length - 1).map((s, j, kept) => [Math.round(s.d), Math.round(m[samples.indexOf(kept[j])] * FT)]);
  return { dist: Math.round(run), up: Math.round(up * FT), down: Math.round(down * FT), top: Math.round(Math.max(...m) * FT), low: Math.round(Math.min(...m) * FT), prof };
}
// The little height-over-distance graph: the ground filled under the line, the top and bottom heights at the left
function routeProfileSvg(prof, w = 260, h = 64) {
  if (!prof?.length) return "";
  const D = prof.at(-1)[0] || 1, fts = prof.map(p => p[1]), lo = Math.min(...fts), hi = Math.max(...fts), span = Math.max(hi - lo, 300);
  const X = d => ((d / D) * w).toFixed(1), Y = f => (14 + (1 - (f - lo) / span) * (h - 18)).toFixed(1);
  const line = prof.map(([d, f]) => `${X(d)},${Y(f)}`).join(" ");
  return `<svg class="route-profile-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Height along the route, from ${routeFt(lo)} to ${routeFt(hi)}">
    <polygon points="0,${h} ${line} ${w},${h}" fill="${ROUTE_INK}" fill-opacity="0.35"/>
    <polyline points="${line}" fill="none" stroke="${ROUTE_INK_LIGHT}" stroke-width="1.6" stroke-linejoin="round"/>
    <text x="2" y="10">${routeFt(hi)}</text><text x="2" y="${h - 3}">${routeFt(lo)}</text></svg>`;
}
const routeNumbers = r => `<b>↑ ${routeFt(r.up ?? 0)}</b> up · ${routeMiles(r.dist ?? routeLength(r.pts))} · ↓ ${routeFt(r.down ?? 0)} down`;
// The routes shown, as GeoJSON for the smooth map (the one being changed is drawn by its window instead)
function routesGeo() {
  return { type: "FeatureCollection", features: loadRoutes().filter(r => r.shown !== false && r.id !== routeEditingId && r.pts?.length > 1)
    .map(r => ({ type: "Feature", properties: { id: r.id, name: r.name }, geometry: { type: "LineString", coordinates: r.pts.map(([la, lo]) => [lo, la]) } })) };
}
// On the smooth map: a white edge, the purple line, its name along it (zoomed in), and a wide clear band to click
const routeGlLayers = () => {
  const round = { "line-join": "round", "line-cap": "round" }, w = (a, b) => ["interpolate", ["linear"], ["zoom"], 10, a, 15, b];
  return [
    { id: "route-edge", type: "line", source: "routes", layout: round, paint: { "line-color": "#ffffff", "line-width": w(3.4, 6), "line-opacity": 0.85 } },
    { id: "route-line", type: "line", source: "routes", layout: round, paint: { "line-color": ROUTE_INK, "line-width": w(1.6, 3) } },
    { id: "route-name", type: "symbol", source: "routes", minzoom: 11.5, layout: { "symbol-placement": "line", "text-field": ["get", "name"],
      "text-font": VT_FONTS.bold, "text-size": 10.5, "text-letter-spacing": 0.03, "symbol-spacing": 420, "text-max-angle": 35 },
      paint: { "text-color": ROUTE_INK, "text-halo-color": "#ffffff", "text-halo-width": 1.6 } },
    { id: "route-hit", type: "line", source: "routes", paint: { "line-color": "#000", "line-width": 14, "line-opacity": 0 } },
  ];
};
// Redraws the routes wherever they show: both maps, and the Routes page
function drawRoutes() {
  if (ski3d) ski3d.getSource("routes")?.setData(routesGeo());
  if (routesLayer) {
    routesLayer.clearLayers();
    loadRoutes().filter(r => r.shown !== false && r.id !== routeEditingId && r.pts?.length > 1).forEach(r => {
      L.polyline(r.pts, { color: "#ffffff", weight: 5.5, opacity: 0.85, interactive: false }).addTo(routesLayer);
      L.polyline(r.pts, { color: ROUTE_INK, weight: 2.6, bubblingMouseEvents: false }).bindTooltip(escHtml(r.name), { sticky: true })
        .on("click", () => { if (!skiPointPicker) openRoutePanel(r.id); }).addTo(routesLayer);
    });
  }
  if (!document.getElementById("view-routes")?.hidden) renderRoutes();
}
function editRoute(id) {
  const r = loadRoutes().find(x => x.id === id);
  if (r) newRoute(null, r);
}
// A route as a GPX file (its points, in order), for a GPS watch or phone app (downloadGpx)
function downloadRouteGpx(id) {
  const r = loadRoutes().find(x => x.id === id);
  if (r?.pts?.length) downloadGpx({ name: r.name, coords: r.pts });
}
// A route clicked on the map: a short preview in the lines' panel down the right side (openSkiPanel's),
// with just its name, climb, distance and descent and its height graph (GPX, Modify and Remove under
// them); the map moves onto the route
function openRoutePanel(id) {
  const r = loadRoutes().find(x => x.id === id);
  if (!r) return;
  if (!skiPanel) {
    skiPanel = document.createElement("div");
    skiPanel.className = "ski-panel";
    L.DomEvent.disableClickPropagation(skiPanel);
    L.DomEvent.disableScrollPropagation(skiPanel);
    skiMap.getContainer().appendChild(skiPanel);
  }
  closeSkiPanel();
  skiPanelLine = `route:${id}`; // (a click on the map closes it, as a line's)
  const box = document.createElement("div");
  box.className = "ski-pop ski-pop-wide route-pop";
  box.innerHTML = `<button type="button" class="ski-panel-close" aria-label="Close" title="Close">×</button>
    <div class="ski-pop-head"><b>${escHtml(r.name)}</b></div>
    <p class="small route-nums">${routeNumbers(r)}</p>
    ${routeProfileSvg(r.prof)}
    <div class="ski-pop-tools"><button type="button" class="fav-btn" data-go="gpx" title="Download this route as a GPX file, for a GPS watch or app">⬇ GPX</button>
      <button type="button" class="fav-btn" data-go="edit">Modify</button>
      <button type="button" class="fav-btn" data-go="remove">Remove</button></div>`;
  box.onclick = e => {
    e.stopPropagation(); // never a map click
    const go = e.target.closest("[data-go]")?.dataset.go;
    if (e.target.closest(".ski-panel-close")) closeSkiPanel();
    if (go === "gpx") downloadRouteGpx(id);
    if (go === "edit") { closeSkiPanel(); editRoute(id); }
    if (go === "remove" && confirm(`Remove the route "${r.name}"?`)) { closeSkiPanel(); saveRoutes(loadRoutes().filter(x => x.id !== id)); }
  };
  skiPanel.replaceChildren(box);
  skiPanel.hidden = false;
  const host = skiOverlayHost();
  if (skiPanel.parentElement !== host) host.appendChild(skiPanel);
  // The map moves onto the route, clear of the panel (and stays there when the panel closes)
  if (r.pts?.length < 2) return;
  const b = L.latLngBounds(r.pts.map(p => [p[0], p[1]])).pad(0.15);
  if (host !== skiMap.getContainer()) {
    const panelW = Math.min(SKI_PANEL_W, host.clientWidth - 120);
    ski3d.fitBounds([[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]], { padding: { top: 60 + skiMapTop(), left: 60, right: panelW + 40, bottom: 40 },
      maxZoom: 15, bearing: ski3d.getBearing(), pitch: ski3d.getPitch(), duration: 700 });
  } else {
    const panelW = Math.min(SKI_PANEL_W, skiMap.getSize().x - 120);
    skiMap.fitBounds(b, { paddingTopLeft: [60, 60 + skiMapTop()], paddingBottomRight: [panelW + 40, 40], maxZoom: 16 });
  }
}
// The window for a new route (from `start`) or a saved one: its name, distance, climb and profile as
// it's drawn; every click on the map adds a point (Undo takes the last off); Save, and Remove for a saved one
function newRoute(start, existing = null) {
  if (existing) { routeEditingId = existing.id; drawRoutes(); }
  const pts = existing ? existing.pts.map(p => [...p]) : [[Number(start.lat.toFixed(5)), Number(start.lng.toFixed(5))]];
  const box = document.createElement("div");
  box.className = "ski-pop ski-sheet-body";
  box.innerHTML = `<section class="ski-sheet-part">
      <b>${existing ? "Modify route" : "New route"}</b><div class="small route-sheet-nums"></div>
      <input class="fav-name" type="text" placeholder="Name this route" aria-label="Name this route">
      <div class="ski-pop-tools"><button type="button" class="fav-btn ski-save" data-go="save">Save</button>
        <button type="button" class="fav-btn ski-pick-btn" data-go="undo">Undo</button>
        ${existing ? '<button type="button" class="fav-btn" data-go="remove">Remove</button>' : ""}</div>
    </section>
    <section class="ski-sheet-part">
      <span class="muted small">Click the map for each point along the way: up the skin track, down a line, on to the next one. <b>Undo</b> takes the last point off.</span>
      <div class="route-sheet-profile"></div>
    </section>`;
  const name = box.querySelector("input");
  name.value = existing?.name ?? "";
  const drawn = L.layerGroup().addTo(skiMap); // the classic map's view of it (the smooth map's: skiDraft)
  const sheet = skiSheet(box, () => { // saved or closed for good
    skiPointPicker = skiStopPicking = null;
    skiDraft = skiDraftChoose = null;
    ski3dDraftDraw();
    document.getElementById("ski-map-3d")?.classList.remove("ski-picking");
    skiMap.getContainer().classList.remove("ski-picking");
    drawn.remove();
    if (routeEditingId) { routeEditingId = null; drawRoutes(); }
  });
  sheet.open();
  let stats = existing?.prof ? existing : null, asked = 0;
  // The numbers and graph: the distance at once, the climb and profile once the heights are in
  const update = () => {
    drawn.clearLayers();
    L.polyline(pts, { color: "#ff5c8a", weight: 3, interactive: false }).addTo(drawn);
    pts.forEach((p, i) => L.circleMarker(p, { radius: i ? 4 : 7, color: "#141517", weight: 1.5, fillColor: i ? "#ececed" : "#ff5c8a", fillOpacity: 1, interactive: false }).addTo(drawn));
    ski3dDraftDraw();
    box.querySelector('[data-go="undo"]').disabled = pts.length < 2;
    const dist = routeLength(pts);
    box.querySelector(".route-sheet-nums").innerHTML = pts.length < 2 ? '<span class="muted">Click the map for the next point.</span>'
      : stats ? routeNumbers({ ...stats, dist }) : `${routeMiles(dist)} · <span class="muted">working out the climb…</span>`;
    box.querySelector(".route-sheet-profile").innerHTML = pts.length > 1 && stats ? routeProfileSvg(stats.prof, 240, 56) : "";
    const ask = ++asked;
    if (pts.length > 1) routeProfile(pts).then(s => { if (ask !== asked) return; stats = s; update.nums(); }).catch(() => {});
  };
  update.nums = () => {
    if (pts.length < 2 || !stats) return;
    box.querySelector(".route-sheet-nums").innerHTML = routeNumbers(stats);
    box.querySelector(".route-sheet-profile").innerHTML = routeProfileSvg(stats.prof, 240, 56);
  };
  skiDraft = () => ({ line: pts, spots: [], start: pts[0], choices: [] }); // drawn pink on the smooth map too
  skiDraftChoose = null;
  skiPointPicker = ll => { stats = null; pts.push([Number(ll.lat.toFixed(5)), Number(ll.lng.toFixed(5))]); update(); };
  skiStopPicking = () => sheet.close(); // leaving the page
  skiMap.getContainer().classList.add("ski-picking"); // crosshair over the map
  document.getElementById("ski-map-3d")?.classList.add("ski-picking");
  update();
  box.onclick = async e => {
    const go = e.target.closest("[data-go]")?.dataset.go;
    if (go === "undo" && pts.length > 1) { pts.pop(); stats = null; update(); }
    if (go === "remove" && confirm(`Remove the route "${existing.name}"?`)) {
      saveRoutes(loadRoutes().filter(r => r.id !== existing.id));
      sheet.close();
    }
    if (go === "save") {
      if (pts.length < 2) { alert("Click the map for at least one more point first."); return; }
      const btn = e.target.closest("button");
      btn.disabled = true;
      btn.textContent = "Saving…";
      const s = await routeProfile(pts).catch(() => ({ dist: Math.round(routeLength(pts)), up: 0, down: 0, top: null, low: null, prof: [] }));
      const route = { ...(existing || {}), id: existing?.id ?? newId(), name: name.value.trim() || "Untitled route", pts, ...s,
        shown: existing?.shown ?? true, created: existing?.created ?? Date.now() };
      const all = loadRoutes(), at = all.findIndex(r => r.id === route.id);
      if (at >= 0) all[at] = route; else all.push(route);
      saveRoutes(all);
      sheet.close();
    }
  };
}
// Opens the Ski Line Map on a route, the whole of it in view (shown on the map, if it was hidden)
function showRouteOnMap(id) {
  const all = loadRoutes(), r = all.find(x => x.id === id);
  if (!r?.pts?.length) return;
  if (r.shown === false) { r.shown = true; saveRoutes(all); }
  document.querySelector('.tab[data-view="skimap"]').click();
  const lats = r.pts.map(p => p[0]), lons = r.pts.map(p => p[1]);
  const s = Math.min(...lats), n = Math.max(...lats), w = Math.min(...lons), e = Math.max(...lons);
  let tries = 0;
  const go = () => {
    if (skiGlMain() && ski3d.loaded()) { ski3d.fitBounds([[w, s], [e, n]], { padding: 90, maxZoom: 15.5, duration: 900 }); return true; }
    if (skiMap && (!skiGlWanted() || tries > 40)) { skiMap.fitBounds([[s, w], [n, e]], { padding: [60, 60], maxZoom: 16 }); return true; }
    return false;
  };
  const timer = setInterval(() => { if (go() || ++tries > 60) clearInterval(timer); }, 150);
}
// The Routes page: each route's name, climb, distance and descent, its height graph, and Show on map.
// Clicking a route opens it on the Ski Line Map.
function renderRoutes() {
  const holder = document.getElementById("routes-list");
  if (!holder) return;
  const routes = loadRoutes();
  if (!routes.length) {
    holder.innerHTML = `<section class="card"><p class="muted">No routes yet. On the <b>Ski Line Map</b>, press <b>+</b>, pick <b>Route</b>, click where it starts,
      then click the map along the way: up, down and on to wherever you're going. Name it and press <b>Save</b>.</p></section>`;
    return;
  }
  holder.innerHTML = routes.map(r => `<section class="card route-card" data-id="${escHtml(r.id)}">
      <div class="route-main" role="button" tabindex="0" title="Show this route on the Ski Line Map">
        <div class="route-text"><h3>${escHtml(r.name)}</h3><p class="route-nums">${routeNumbers(r)}</p></div>
        ${routeProfileSvg(r.prof)}
      </div>
      <div class="route-foot"><label class="small route-show"><input type="checkbox" data-show${r.shown !== false ? " checked" : ""}> Show on map</label>
        <button type="button" class="fav-btn" data-gpx title="Download this route as a GPX file, for a GPS watch or app">⬇ GPX</button></div>
    </section>`).join("");
  holder.querySelectorAll(".route-card").forEach(card => {
    const id = card.dataset.id, main = card.querySelector(".route-main");
    main.onclick = () => showRouteOnMap(id);
    main.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showRouteOnMap(id); } };
    card.querySelector("[data-gpx]").onclick = () => downloadRouteGpx(id);
    card.querySelector("[data-show]").onchange = e => {
      const all = loadRoutes(), r = all.find(x => x.id === id);
      if (!r) return;
      r.shown = e.target.checked;
      saveRoutes(all);
    };
  });
}

// The Ski Lines page lists the lines by avalanche forecast zone: a row for each zone (its name,
// center, today's danger and how many lines), opened with a click to show its lines' cards (and
// closed again the same way). Which zones are open is kept in this browser. Only open zones' lines
// have their forecasts downloaded. Lines no avalanche center forecasts go together at the end.
const SKI_GROUPS_KEY = "wasatch-ski-groups-open-v1";
const skiGroupsOpen = new Set((() => { try { return JSON.parse(localStorage.getItem(SKI_GROUPS_KEY)) || []; } catch { return []; } })());
const saveGroupsOpen = () => { try { localStorage.setItem(SKI_GROUPS_KEY, JSON.stringify([...skiGroupsOpen])); } catch { /* this visit only */ } };
// A line's zone (null for none), from the zones' outlines once they're in (avyZonesData)
const skiZoneOf = l => (avyZonesData ? zoneAt(avyZonesData, l.lat, l.lon) : null);
const skiGroupKey = l => String(skiZoneOf(l)?.id ?? "none");
// The lines in groups: [{ key, zone, lines }], by center and then zone name, "none" last
function skiGroups(lines) {
  const groups = new Map();
  lines.forEach(l => {
    const key = skiGroupKey(l);
    if (!groups.has(key)) groups.set(key, { key, zone: skiZoneOf(l), lines: [] });
    groups.get(key).lines.push(l);
  });
  const label = g => (g.zone ? `${g.zone.properties.center} ${g.zone.properties.name}` : "￿");
  return [...groups.values()].sort((a, b) => label(a).localeCompare(label(b)));
}
async function renderSkiLines(refresh = false) {
  const holder = document.getElementById("ski-lines");
  if (!holder) return;
  if (refresh) { skiData.clear(); skiUrls = []; avyForecasts.clear(); avyZones = null; await avyForget(); }
  if (!avyZonesData) {
    holder.innerHTML = '<p class="muted">Loading your ski lines…</p>';
    await avyAllZones().catch(err => console.warn("Avalanche zones unavailable", err)); // without them, one group
  }
  drawSkiLines();
  // The open zones' lines' forecasts, then the page again with them
  const missing = loadSkiLines().filter(l => skiGroupsOpen.has(skiGroupKey(l)) && !skiData.has(l.id));
  if (!missing.length) return;
  await Promise.all(missing.map(async l => {
    try {
      await skiLineForecast(l);
    } catch (err) {
      console.warn(`Forecast unavailable for ${l.name}`, err);
      skiData.set(l.id, { failed: true });
    }
  }));
  drawSkiLines();
}

function drawSkiLines() {
  const holder = document.getElementById("ski-lines");
  const all = loadSkiLines(), groups = skiGroups(all);
  const lines = groups.filter(g => skiGroupsOpen.has(g.key)).flatMap(g => g.lines); // the ones with cards
  const card = l => {
      const d = skiData.get(l.id), full = skiLineHref(l);
      return `<section class="card mtn-card ski-card" data-id="${l.id}">
        <div class="storm-head fav-head">
          <h3><a href="${full}">${escHtml(l.name)}</a></h3>
          <span class="ski-avy-tags" id="avy-tags-${l.id}"></span>
          <span class="fav-tools">
            <button type="button" class="fav-btn" data-act="map">Map</button>
            <button type="button" class="fav-btn" data-act="rename">Rename</button>
            <button type="button" class="fav-btn" data-act="delete">Remove</button>
            ${skiLineMarks(l)}
          </span>
        </div>
        <p class="muted small ski-terrain-line">${skiTerrainText(l)} · ${l.lat.toFixed(4)}, ${l.lon.toFixed(4)}${d?.ahead != null ? ` · next 16 days <b class="snow-total">${r1(d.ahead)}"</b>` : ""}${
          l.route?.length || l.extraAspects?.length || l.extraBands?.length || l.points?.length ? `<br>Also on this line: ${[
            l.route?.length ? `drawn line of ${l.route.length + 1} points (${[...new Set(l.route.map(p => aspect8(p.aspect) ?? "flat"))].join(", ")}; ${
              Math.min(l.ft ?? Infinity, ...l.route.map(p => p.ft ?? Infinity)).toLocaleString()}–${Math.max(l.ft ?? 0, ...l.route.map(p => p.ft ?? 0)).toLocaleString()} ft)` : null,
            l.extraAspects?.length ? l.extraAspects.map(a => COMPASS8[AVY_ASPECTS.indexOf(a)]).join(", ") : null,
            l.extraBands?.length ? `${l.extraBands.join(", ")} band${l.extraBands.length > 1 ? "s" : ""}` : null,
            l.points?.length ? `${l.points.length} avy spot${l.points.length > 1 ? "s" : ""} (${l.points.map(p =>
              `${aspect8(p.aspect) ?? "flat"}${p.ft ? ` ${p.ft.toLocaleString()} ft` : ""}`).join(", ")})` : null].filter(Boolean).join(" · ")}` : ""}</p>
        ${!d ? '<p class="muted small">Loading the forecast…</p>' : d.failed ? '<p class="muted small">No forecast right now.</p>' : `
        <div class="temp-axis-wrap">
          <div id="ski-${l.id}-taxis" class="temp-axis" aria-hidden="true"></div>
          <div id="ski-${l.id}-scroll" class="summary-scroll" tabindex="0" aria-label="${escHtml(l.name)} snow summary, scrolls sideways">
            <div id="ski-${l.id}-inner" class="chart-wrap summary"><canvas id="chart-ski-${l.id}"></canvas></div>
          </div>
        </div>`}
        <div class="avy" id="avy-${l.id}"><p class="muted small">Loading the avalanche forecast…</p></div>
      </section>`;
  };
  // A zone's row: its name and center, today's overall danger, and how many lines; its lines' cards under it when open
  const group = g => {
    const open = skiGroupsOpen.has(g.key), p = g.zone?.properties, n = g.lines.length;
    const pill = p && p.danger_level >= 1 ? `<span class="avy-pill${p.danger_level === 5 ? " dark" : ""}" style="background:${avyFill(p.danger_level)}">${p.danger_level} · ${avyWord(p.danger_level)}</span>` : "";
    return `<section class="ski-group${open ? " open" : ""}" data-group="${escHtml(g.key)}">
        <button type="button" class="card ski-group-head" aria-expanded="${open}">
          <span class="caret" aria-hidden="true">▸</span>
          <span class="ski-group-name"><b>${escHtml(p ? p.name : "No avalanche forecast")}</b>
            <span class="muted small">${p ? `${escHtml(p.center)} · ` : ""}${n} line${n === 1 ? "" : "s"}</span></span>
          ${pill}
        </button>
        ${open ? g.lines.map(card).join("") : ""}
      </section>`;
  };
  holder.innerHTML = (!all.length ? `<section class="card"><p class="muted">No ski lines yet. Open the <b>Ski Line Map</b> from this menu,
      click a spot, name it and press <b>Save</b>.</p></section>` : "") +
    groups.map(group).join("") +
    (lines.length ? skiLineKey() : "") +
    `<p class="source">Saved in this browser only. Slope from USGS 3DEP elevation data · avalanche forecasts from the avalanche centers through avalanche.org · models: forecast is the average of ${SNOW_MODELS}</p>`;

  // A zone's row opens or closes it; opening loads its lines' forecasts (renderSkiLines)
  holder.querySelectorAll(".ski-group-head").forEach(head => head.addEventListener("click", () => {
    const key = head.closest(".ski-group").dataset.group;
    if (skiGroupsOpen.has(key)) skiGroupsOpen.delete(key); else skiGroupsOpen.add(key);
    saveGroupsOpen();
    renderSkiLines();
  }));
  holder.querySelectorAll(".ski-card").forEach(card => {
    const id = card.dataset.id;
    // A click anywhere on the card opens the line's own page, as on Forecast Summaries; its buttons,
    // links and a sideways drag of the chart don't count
    let scrolled = false;
    card.querySelector(".summary-scroll")?.addEventListener("scroll", () => { scrolled = true; });
    card.addEventListener("pointerdown", () => { scrolled = false; });
    card.addEventListener("click", e => {
      if (scrolled || e.target.closest("a, button, input, label")) return;
      const line = loadSkiLines().find(l => l.id === id);
      if (line) location.href = skiLineHref(line);
    });
    card.querySelector(".fav-tools").onclick = e => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      const line = loadSkiLines().find(l => l.id === id);
      if (!line) return;
      if (act === "map") showSkiLineOnMap(id);
      if (act === "rename") {
        renameInPlace(card.querySelector("h3"), line.name, name => {
          saveSkiLines(loadSkiLines().map(l => (l.id === id ? { ...l, name } : l)));
          drawSkiMarkers();
          drawSkiLines();
        }, drawSkiLines);
      }
      if (act === "delete" && confirm(`Remove the ski line "${line.name}"?`)) removeSkiLine(id);
    };
    card.querySelector("[data-pin]").onchange = e => setPinShown(id, e.target.checked);
    card.querySelector("[data-skied]").onclick = () => {
      setSkied(id, !loadSkiLines().find(l => l.id === id)?.skied);
      drawSkiLines(); // the dot, ✓ and the switch, as now saved
    };
  });
  lines.forEach(l => {
    const d = skiData.get(l.id);
    if (d && !d.failed) {
      dailyScrolled.delete(`ski-${l.id}`); // a fresh chart opens on today again
      dailyLeft.delete(`ski-${l.id}`);
      summaryChart({ id: `ski-${l.id}`, rows: d.rows, history: d.hist, series: d.series, pastDays: SKI_PAST_DAYS, noRain: true, temps: true, cloud: true });
    }
    drawLineAvalanche(l).catch(err => {
      console.warn(`Avalanche forecast unavailable for ${l.name}`, err);
      const box = document.getElementById(`avy-${l.id}`);
      if (box) box.innerHTML = '<p class="muted small">Couldn\'t load the avalanche forecast right now.</p>';
    });
  });
}

// The Snow Summary's key under the page, without rain (not shown on ski lines) and with the
// high and low temperature lines
// (made once, from index.html's key, before setupSummaryCard puts this one in its place)
let skiLineKeyHtml = null;
function skiLineKey() {
  if (skiLineKeyHtml) return skiLineKeyHtml;
  const key = document.querySelector("#summary-scroll")?.closest(".card")?.querySelector(".line-key")?.cloneNode(true);
  if (!key) return "";
  key.querySelectorAll("span").forEach(s => { if (/^Rain$/.test(s.textContent.trim())) s.remove(); });
  key.insertAdjacentHTML("beforeend",
    '<span><svg viewBox="0 0 34 10" aria-hidden="true"><line class="warm" x1="0" y1="5" x2="34" y2="5" stroke-width="2"/></svg>High temperature</span>' +
    '<span><svg viewBox="0 0 34 10" aria-hidden="true"><line class="cold" x1="0" y1="5" x2="34" y2="5" stroke-width="2"/></svg>Low temperature</span>' +
    `<span><svg viewBox="0 0 34 10" aria-hidden="true"><line x1="0" y1="5" x2="34" y2="5" stroke="${CLOUD_ALL_LINE}" stroke-width="1.5" stroke-dasharray="1.5 3"/></svg>All cloud, daytime</span>` +
    `<span><svg viewBox="0 0 34 10" aria-hidden="true"><line x1="0" y1="5" x2="34" y2="5" stroke="${CLOUD_LINE}" stroke-width="1.5" stroke-dasharray="4 3"/></svg>Low and mid cloud only (cloud lines: bottom clear, top overcast)</span>`);
  return (skiLineKeyHtml = key.outerHTML);
}

// ---------- Avalanche forecasts for ski lines ----------
// From avalanche.org's public data, which every US avalanche center publishes to: the zones' outlines
// with today's overall danger (one download for all of them), each zone's full forecast (danger by
// elevation band, today and tomorrow, and each avalanche problem with the aspects and elevation
// bands it covers), and each center's settings, which give the heights of its elevation bands for
// many zones. Some centers share only the overall danger (the Utah Avalanche Center does).
const AVY_API = "https://api.avalanche.org/v2/public";
const AVY_LEVELS = { 1: "Low", 2: "Moderate", 3: "Considerable", 4: "High", 5: "Extreme" };
const AVY_ASPECTS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
const AVY_BANDS = ["upper", "middle", "lower"]; // the rose's centre outward, as avalanche centers draw it
let avyZones = null;            // promise of the zones' outlines
const avyCenters = new Map();   // center id -> promise of its settings
const avyForecasts = new Map(); // zone id -> promise of its forecast
const avyJson = url => fetch(url).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });

// Avalanche centers issue one forecast a day, so each download is kept in this browser
// (IndexedDB, see cacheGet) until it goes out of date, and reopening the page asks avalanche.org for nothing:
// a zone's forecast until it expires (an hour at a time once it has, until the new one is out),
// the zones' outlines and overall danger until the first of them expires (at most a day), and each
// center's settings for a week. The refresh button on Ski Lines throws the forecasts away.
const AVY_STORE = "wasatch-avy-v1:";
const HOUR_MS = 3600 * 1000;
async function avyCached(key, url, keepUntil) {
  const saved = await cacheGet(AVY_STORE + key);
  if (saved && Date.now() < saved.until) return saved.data;
  const data = await avyJson(url);
  await cacheSet(AVY_STORE + key, { until: keepUntil(data), data });
  return data;
}
// Removes kept downloads: with `onlyOld`, those out of date; without it, every forecast and the
// zones' outlines (the refresh button), but not the centers' settings
async function avyForget(onlyOld = false) {
  for (const k of (await cacheKeys()).map(String).filter(k => k.startsWith(AVY_STORE))) {
    if (!onlyOld && k.startsWith(`${AVY_STORE}center:`)) continue; // settings barely change; kept on refresh
    const until = (await cacheGet(k))?.until ?? 0;
    if (!onlyOld || !(Date.now() < until)) await cacheDelete(k);
  }
}
avyForget(true); // tidy up once per visit
// Keep until `iso`, but at least `min` and at most `max` milliseconds from now
const keepTill = (iso, min, max) => {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Date.now() + Math.min(max, Math.max(min, Number.isFinite(t) ? t - Date.now() : min));
};

// Whether [lon, lat] is inside a ring of [lon, lat] corners
function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inPolygon = (pt, rings) => inRing(pt, rings[0]) && !rings.slice(1).some(hole => inRing(pt, hole));

// Every zone's outline with today's overall danger (properties.danger_level, −1 where not rated)
function avyAllZones() {
  // Kept until the first zone's forecast ends (each zone's end is in its own local time, without an offset)
  avyZones ??= avyCached("zones", `${AVY_API}/products/map-layer`, d => {
    const ends = d.features.map(f => new Date(f.properties.end_date).getTime()).filter(t => t > Date.now());
    return keepTill(ends.length ? new Date(Math.min(...ends)).toISOString() : null, 15 * 60 * 1000, 24 * HOUR_MS);
  }).then(d => { avyZonesData = d; return d; }) // also kept for looking spots up without waiting (snowRatioCap)
    .catch(err => { avyZones = null; throw err; });
  return avyZones;
}
async function avyZoneAt(lat, lon) {
  return zoneAt(await avyAllZones(), lat, lon);
}
// A zone's full forecast (null if it couldn't be had), downloaded once and kept until it expires
function zoneForecast(zone) {
  if (!avyForecasts.has(zone.id)) {
    avyForecasts.set(zone.id, avyCached(`forecast:${zone.id}`, `${AVY_API}/product?type=forecast&center_id=${zone.properties.center_id}&zone_id=${zone.id}`,
      fc => keepTill(fc?.expires_time, HOUR_MS, 24 * HOUR_MS)).catch(() => null));
  }
  return avyForecasts.get(zone.id);
}
// Whether a zone's forecast today has a persistent slab problem (persistent or deep persistent):
// true / false, or null when it can't be told. A forecast that comes through in full (danger by
// elevation band or a written bottom line or discussion) but lists no problems has none, so false
// (Colorado's at Low danger, often). Null only when nothing past the overall rating comes through
// (the Utah Avalanche Center's) or the forecast couldn't be had.
async function zonePwl(zone) {
  const fc = await zoneForecast(zone);
  const problems = fc?.forecast_avalanche_problems;
  if (problems?.length) return problems.some(pr => /persistent/i.test(pr.name));
  const day = fc?.danger?.find(d => d.valid_day === "current");
  const full = [day?.upper, day?.middle, day?.lower].some(v => v >= 1) || avyText(fc?.bottom_line) || avyText(fc?.hazard_discussion);
  return full ? false : null;
}

// The map's "Avalanche danger" layer (topoMap), for looking at whole ranges zoomed out: each avalanche
// center's zones filled with today's overall danger, the highest it gives anywhere in the zone,
// grey where not rated. Zones whose forecast has a persistent weak layer get a big red X across them
// (corner to corner of the zone, kept inside its outline). The fill fades as the map zooms in, to an
// outline close in, so it doesn't hide the terrain. Drawn under the ski lines, and never in the way
// of clicks. Forecasts (for the X) are fetched only for rated zones in view, a few at a time, and kept.
const AVY_FILL_BY_ZOOM = z => (z <= 7 ? 0.55 : z <= 9 ? 0.45 : z <= 10 ? 0.32 : z <= 11 ? 0.2 : 0.06);
// The parts of the segment a→b ([lon, lat]) inside a set of rings (even-odd, so holes stay out)
function segmentInside(a, b, rings) {
  const ts = [0, 1];
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const p = ring[j], q = ring[i];
      const d = (b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0]);
      if (!d) continue;
      const t = ((p[0] - a[0]) * (q[1] - p[1]) - (p[1] - a[1]) * (q[0] - p[0])) / d;
      const u = ((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / d;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
    }
  }
  ts.sort((x, y) => x - y);
  const at = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const inside = pt => rings.reduce((n, r) => n ^ inRing(pt, r), false);
  const out = [];
  for (let i = 1; i < ts.length; i++) {
    if (ts[i] - ts[i - 1] < 1e-9 || !inside(at((ts[i] + ts[i - 1]) / 2))) continue;
    out.push([at(ts[i - 1]), at(ts[i])].map(([x, y]) => [y, x])); // as Leaflet's [lat, lon]
  }
  return out;
}
// A zone's outline rings ([lon, lat]) and their bounds
const zoneRings = zone => (zone.geometry.type === "Polygon" ? zone.geometry.coordinates : zone.geometry.coordinates.flat());
function zoneBox(rings) {
  let w = 180, s = 90, e = -180, n = -90;
  for (const r of rings) for (const [x, y] of r) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return { w, s, e, n };
}
// The zone's X, corner to corner of its bounds, kept inside its outline, as [lat, lon] pieces
function zoneX(zone) {
  const rings = zoneRings(zone), b = zoneBox(rings);
  return [...segmentInside([b.w, b.s], [b.e, b.n], rings), ...segmentInside([b.w, b.n], [b.e, b.s], rings)];
}
// A point well inside a zone, [lat, lon], for its "?": the middle of the longest stretch inside it
// along the line across the middle of its bounds
function zoneInside(zone) {
  const rings = zoneRings(zone), b = zoneBox(rings), y = (b.s + b.n) / 2;
  const parts = segmentInside([b.w, y], [b.e, y], rings);
  const best = parts.sort((p, r) => Math.abs(r[1][1] - r[0][1]) - Math.abs(p[1][1] - p[0][1]))[0];
  return best ? [(best[0][0] + best[1][0]) / 2, (best[0][1] + best[1][1]) / 2] : [y, (b.w + b.e) / 2];
}
// The avalanche danger key's contents (the 2D map's bottom right corner, and the 3D view's)
const avyKeyHtml = () => `<b>Avalanche danger</b>
  <div class="avy-key-row">${[1, 2, 3, 4, 5].map(n => `<i style="background:${AVY_HEX[n]}" title="${n} · ${AVY_LEVELS[n]}">${n}</i>`).join("")}<i class="nr" title="Not rated">–</i></div>
  <div class="avy-key-row"><span><i class="x">✕</i>Weak layer</span><span><i class="q">?</i>Unknown</span></div>`;
const AVY_KEY_TITLE = "Today's overall danger in each zone. ✕: a persistent weak layer in the forecast. ?: the center doesn't share its forecast's details (Utah's doesn't), so it isn't known.";
function avyDangerLayer(map) {
  if (!map.getPane("avyZones")) map.createPane("avyZones").style.zIndex = 350; // over the tiles, under lines and markers
  const group = L.layerGroup();
  const drawn = new Map(); // zone id -> { zone, fill, x }
  const asking = new Set();
  // A light grey "?" over a zone whose center doesn't share its problems: whether it has a persistent
  // weak layer isn't known. Gone close in, where the zone is only an outline.
  const unknownIcon = () => {
    const z = map.getZoom(), size = z <= 5 ? 18 : z <= 7 ? 28 : z <= 9 ? 44 : 64;
    return L.divIcon({ className: "avy-unknown", html: `<span style="font-size:${size}px">?</span>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
  };
  const style = () => {
    const op = AVY_FILL_BY_ZOOM(map.getZoom()), close = map.getZoom() >= 12;
    drawn.forEach(({ zone, fill, x, q }) => {
      const rated = zone.properties.danger_level >= 1;
      fill.setStyle({ fillOpacity: rated ? op : op * 0.5, weight: close ? 2 : 1, opacity: close ? 0.8 : 0.6 });
      x?.setStyle({ weight: map.getZoom() <= 6 ? 3 : map.getZoom() <= 9 ? 4 : 5 });
      if (q) { q.setIcon(unknownIcon()); q.setOpacity(close ? 0 : 1); }
    });
  };
  // The X for zones in view whose forecasts are in, asking for the rest
  const crosses = () => {
    if (!map.hasLayer(group)) return;
    const view = map.getBounds().pad(0.2);
    const waiting = [...drawn.values()].filter(d => d.pwl === undefined && d.zone.properties.danger_level >= 1 &&
      !d.zone.properties.off_season && view.intersects(d.fill.getBounds()) && !asking.has(d.zone.id));
    // Nearest the middle of the map first, a few at a time, so a whole country in view doesn't ask
    // avalanche.org for everything at once
    const mid = map.getCenter();
    waiting.sort((a, b) => mid.distanceTo(a.fill.getBounds().getCenter()) - mid.distanceTo(b.fill.getBounds().getCenter()));
    const next = () => {
      const d = waiting.shift();
      if (!d) return;
      asking.add(d.zone.id);
      zonePwl(d.zone).then(pwl => {
        asking.delete(d.zone.id);
        d.pwl = pwl;
        if (pwl) {
          d.x = L.polyline(zoneX(d.zone), { pane: "avyZones", color: "#e0001b", opacity: 0.9, lineCap: "round", interactive: false }).addTo(group);
        } else if (pwl === null) {
          d.q = L.marker(zoneInside(d.zone), { pane: "avyZones", icon: unknownIcon(), interactive: false, keyboard: false }).addTo(group);
        }
        style();
        next();
      });
    };
    for (let i = 0; i < 4; i++) next();
  };
  group.on("add", async () => {
    let zones;
    try { zones = await avyAllZones(); } catch { return; }
    if (!map.hasLayer(group) || drawn.size) { crosses(); return; }
    zones.features.filter(z => z.geometry).forEach(zone => {
      const lvl = zone.properties.danger_level, hex = lvl >= 1 ? avyHex(lvl) : "#8a8c90";
      const fill = L.geoJSON(zone, { pane: "avyZones", interactive: false,
        style: { color: lvl === 5 ? "#000" : hex, fillColor: hex } }).addTo(group);
      drawn.set(zone.id, { zone, fill, x: null, q: null, pwl: undefined });
    });
    style();
    crosses();
  });
  map.on("zoomend", () => { if (map.hasLayer(group)) style(); });
  map.on("moveend", crosses);
  return group;
}
// The zone (a feature of the zones' outlines) a spot is in, or null
function zoneContaining(zones, lat, lon) {
  return zones.features.find(f => {
    const g = f.geometry;
    if (!g) return false;
    return g.type === "Polygon" ? inPolygon([lon, lat], g.coordinates) : g.coordinates.some(p => inPolygon([lon, lat], p));
  }) ?? null;
}
// avalanche.org's outlines are simplified, so neighbouring zones don't always meet: between Salt
// Lake and Provo, along the Little Cottonwood / American Fork ridge, a strip up to ~10 km wide is in
// neither. A spot in no zone takes the nearest one whose edge is within ZONE_NEAR_M of it.
const ZONE_NEAR_M = 6000;
function zoneNearest(zones, lat, lon, limit = ZONE_NEAR_M) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 110540;
  const segDist = (a, b) => { // metres from the spot to the edge a-b ([lon, lat] each)
    const ax = (a[0] - lon) * kx, ay = (a[1] - lat) * ky, bx = (b[0] - lon) * kx, by = (b[1] - lat) * ky;
    const dx = bx - ax, dy = by - ay, t = dx || dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
    return Math.hypot(ax + t * dx, ay + t * dy);
  };
  let best = null, bestD = limit;
  zones.features.forEach(f => {
    const g = f.geometry;
    if (!g) return;
    (g.type === "Polygon" ? [g.coordinates] : g.coordinates).forEach(poly => poly.forEach(ring => {
      for (let i = 1; i < ring.length; i++) {
        if (Math.abs(ring[i][1] - lat) * ky > bestD + 50000) continue; // (far corners skipped quickly)
        const d = segDist(ring[i - 1], ring[i]);
        if (d < bestD) { bestD = d; best = f; }
      }
    }));
  });
  return best;
}
function zoneAt(zones, lat, lon) { return zoneContaining(zones, lat, lon) ?? zoneNearest(zones, lat, lon); }

// The heights where a zone's middle and upper bands begin, from its center's band names (like
// "Above 9,000'" or "7500-9500'"), or null where the center names them by treeline only
async function avyBandHeights(centerId, zoneId) {
  if (!avyCenters.has(centerId)) {
    avyCenters.set(centerId, avyCached(`center:${centerId}`, `${AVY_API}/avalanche-center/${centerId}`, () => Date.now() + 7 * 24 * HOUR_MS).catch(() => null));
  }
  const names = (await avyCenters.get(centerId))?.zones?.find(z => z.id === zoneId)?.config?.elevation_band_names;
  const nums = text => (String(text ?? "").replace(/<[^>]+>/g, " ").match(/\d{1,2},?\d{3}/g) || []).map(n => Number(n.replace(",", "")));
  const u = nums(names?.upper), m = nums(names?.middle), l = nums(names?.lower);
  const upperFrom = u.length ? Math.min(...u) : m.length === 2 ? Math.max(...m) : null;
  const middleFrom = m.length === 2 ? Math.min(...m) : l.length ? Math.max(...l) : null;
  return upperFrom && middleFrom && middleFrom < upperFrom ? { upperFrom, middleFrom } : null;
}

const avyFill = lvl => (lvl >= 1 && lvl <= 5 ? `var(--d${lvl})` : "var(--avy-nr)");
// A forecaster's write-up as plain text: the centers send HTML, read here without running any of it
const avyText = html => (html ? new DOMParser().parseFromString(html, "text/html").body.textContent.replace(/\s+/g, " ").trim() : "");
const avyWord = lvl => AVY_LEVELS[lvl] ?? "Not rated";

// One segment of the rose: aspect 0-7 (N clockwise), band 0-2 (upper in the centre)
function avyCell(c, a, band, radii) {
  const r0 = radii[band], r1 = radii[band + 1];
  const t0 = (a * 45 - 22.5 - 90) * Math.PI / 180, t1 = (a * 45 + 22.5 - 90) * Math.PI / 180;
  const p = (r, t) => `${(c + r * Math.cos(t)).toFixed(2)},${(c + r * Math.sin(t)).toFixed(2)}`;
  return r0 === 0
    ? `M${c},${c} L${p(r1, t0)} A${r1},${r1} 0 0 1 ${p(r1, t1)} Z`
    : `M${p(r0, t0)} L${p(r1, t0)} A${r1},${r1} 0 0 1 ${p(r1, t1)} L${p(r0, t1)} A${r0},${r0} 0 0 0 ${p(r0, t0)} Z`;
}

// A problem's rose, with the line's cells outlined: each of its aspects in each of its elevation
// bands, or in every band where its bands are unknown (`watch`, see lineWatch)
function avyRose(cells, watch, size = 92) {
  const c = size / 2, R = c - 11, radii = [0, R * 0.36, R * 0.68, R], on = new Set(cells);
  let out = "";
  AVY_ASPECTS.forEach((asp, a) => AVY_BANDS.forEach((band, b) => {
    out += `<path d="${avyCell(c, a, b, radii)}" fill="${on.has(`${asp} ${band}`) ? "var(--avy-on)" : "var(--avy-off)"}" stroke="var(--card)" stroke-width="1"/>`;
  }));
  watch.aspects.forEach(asp => (watch.bands ?? AVY_BANDS).forEach(band => {
    out += `<path d="${avyCell(c, AVY_ASPECTS.indexOf(asp), AVY_BANDS.indexOf(band), radii)}" fill="none" stroke="var(--avy-spot)" stroke-width="2.6" stroke-linejoin="round"/>`;
  }));
  const lab = (t, x, y) => `<text x="${x}" y="${y}" font-size="9" text-anchor="middle" dominant-baseline="middle" fill="var(--muted)">${t}</text>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Aspects and elevations this problem covers">${out}
    ${lab("N", c, 5)}${lab("S", c, size - 4)}${lab("E", size - 4, c)}${lab("W", 4, c)}</svg>`;
}

// Danger by elevation drawn as a mountain, upper band on top, with the line's bands outlined
function avyPyramid(day, bands) {
  const w = 86, h = 64, x = t => [w / 2 - (w / 2) * t, w / 2 + (w / 2) * t];
  return `<svg width="${w}" height="${h}" viewBox="-2 -2 ${w + 4} ${h + 4}" role="img" aria-label="Danger by elevation">${
    [["upper", 0, 1 / 3], ["middle", 1 / 3, 2 / 3], ["lower", 2 / 3, 1]].map(([k, t0, t1]) => {
      const [a0, b0] = x(t0), [a1, b1] = x(t1), y0 = h * t0, y1 = h * t1;
      const pts = t0 === 0 ? `${w / 2},0 ${b1},${y1} ${a1},${y1}` : `${a0},${y0} ${b0},${y0} ${b1},${y1} ${a1},${y1}`;
      return `<polygon points="${pts}" fill="${avyFill(day?.[k])}" stroke="var(--card)" stroke-width="2"/>` +
        (bands?.includes(k) ? `<polygon points="${pts}" fill="none" stroke="var(--avy-spot)" stroke-width="2.6" stroke-linejoin="round"/>` : "");
    }).join("")}</svg>`;
}

// The aspects and elevation bands a line covers: the aspect and band (where its center gives band
// heights) of the main spot, of each point of its drawn line and of each extra avalanche spot,
// plus any aspects and bands picked for the line.
// `bands` is null when none is known, and then each aspect counts at every elevation. `covers`
// tells whether a problem's cells touch the line.
function lineWatch(l, heights) {
  const bandOf = ft => (heights && ft ? (ft >= heights.upperFrom ? "upper" : ft >= heights.middleFrom ? "middle" : "lower") : null);
  const aspectOf = deg => (deg == null ? null : AVY_ASPECTS[Math.round(deg / 45) % 8]);
  const spots = [l, ...(l.route || []), ...(l.points || [])];
  const aspects = AVY_ASPECTS.filter(a => spots.some(s => aspectOf(s.aspect) === a) || l.extraAspects?.includes(a));
  const bandList = AVY_BANDS.filter(b => spots.some(s => bandOf(s.ft) === b) || l.extraBands?.includes(b));
  const bands = bandList.length ? bandList : null;
  return {
    aspects, bands,
    covers: cells => (cells || []).some(cell => {
      const [a, b] = cell.split(" ");
      return aspects.includes(a) && (!bands || bands.includes(b));
    }),
  };
}

// A ski line's avalanche picture: its zone and forecast, and for any set of spots (the whole line,
// or one point on it) the highest danger in their bands today and whether a persistent slab covers
// them. `risk(spot)` takes { aspect, ft, route?, extraAspects?, extraBands?, points? } like a saved line;
// its `level` falls back to the zone's overall danger where the bands aren't known (`byBand` false).
// Null if no avalanche center forecasts the line's main spot.
async function lineRisk(l) {
  const zone = await avyZoneAt(l.lat, l.lon);
  if (!zone) return null;
  const p = zone.properties;
  const [fc, heights] = await Promise.all([zoneForecast(zone), avyBandHeights(p.center_id, zone.id)]);
  const cur = fc?.danger?.find(d => d.valid_day === "current");
  const problems = fc?.forecast_avalanche_problems || [];
  const risk = spot => {
    const watch = lineWatch(spot, heights);
    const bandLevel = watch.bands && cur ? Math.max(0, ...watch.bands.map(b => cur[b] ?? 0)) || null : null;
    return { watch, bandLevel, byBand: !!bandLevel, level: bandLevel ?? p.danger_level,
      pwl: problems.some(pr => /persistent/i.test(pr.name) && watch.covers(pr.location)) };
  };
  const near = !zoneContaining(await avyAllZones(), l.lat, l.lon); // in a gap between the outlines: the nearest zone (zoneNearest)
  return { zone, p, fc, heights, cur, tom: fc?.danger?.find(d => d.valid_day === "tomorrow"), problems, risk, near };
}

async function drawLineAvalanche(l) {
  const box = () => document.getElementById(`avy-${l.id}`);
  const r = await lineRisk(l);
  if (!box()) return;
  if (!r) { box().innerHTML = '<p class="muted small">No avalanche center forecasts for this spot.</p>'; return; }
  const { p, fc, cur, tom, problems } = r;
  const day = d => (d ? { upper: d.upper, middle: d.middle, lower: d.lower } : null);
  const risk = r.risk(l), { watch, bandLevel: lineLevel } = risk;
  // A zone's page: the zone as a whole, PWL wherever a persistent slab problem is listed
  const pwl = l.zone ? problems.some(pr => /persistent/i.test(pr.name)) : risk.pwl;
  const aspectText = watch.aspects.map(a => COMPASS8[AVY_ASPECTS.indexOf(a)]).join(", ");
  const expired = fc?.expires_time && new Date(fc.expires_time) < new Date();
  const link = p.link || p.center_link;
  const head = `<div class="avy-head"><div><b>Avalanche forecast · ${escHtml(fc?.forecast_zone?.[0]?.name || p.name)}</b>${r.near ? ' <span class="muted small" title="This spot is just outside avalanche.org&#39;s zone outlines, which don&#39;t quite meet here">(nearest zone)</span>' : ""}
      <span class="muted small">${escHtml(p.center)}${fc?.published_time ? ` · issued ${new Date(fc.published_time).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : ""}${expired ? " · <b>expired</b>" : ""}</span></div>
      <span class="avy-pill${p.danger_level === 5 ? " dark" : ""}" style="background:${avyFill(p.danger_level)}">${p.danger_level >= 1 ? `${p.danger_level} · ${avyWord(p.danger_level)}` : "No rating"}</span></div>`;
  // Every avalanche center on avalanche.org keeps its observations at /observations/ on its own site
  const obs = p.center_link ? `${p.center_link.replace(/\/+$/, "")}/observations/` : null;
  const foot = `<p class="muted small avy-foot">${link ? `<a href="${escHtml(link)}" target="_blank" rel="noopener">Read the full forecast</a> · ` : ""}${
    obs ? `<a href="${escHtml(obs)}" target="_blank" rel="noopener">Observations</a> (${escHtml(p.center)}) · ` : ""}A regional forecast for the zone, not an assessment of this slope.</p>`;
  // Every problem the center lists, in its order
  const ranked = [...(fc?.forecast_avalanche_problems || [])].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  // The forecaster's bottom line, in their words
  const bottom = avyText(fc?.bottom_line);
  const bottomHtml = bottom ? `<div class="avy-bottom"><span class="avy-label">Bottom line</span><p>${escHtml(bottom)}</p></div>` : "";
  // Beside the line's name: the highest danger in its elevation bands (the zone's overall danger
  // where they aren't known), and PWL where a persistent slab problem covers any of its aspects in
  // any of its bands
  const tags = document.getElementById(`avy-tags-${l.id}`);
  if (tags) {
    const level = lineLevel ?? p.danger_level;
    const where = lineLevel ? `${watch.bands.join(", ")} band${watch.bands.length > 1 ? "s" : ""}` : "zone";
    tags.innerHTML = (level >= 1 ? `<span class="avy-pill${level === 5 ? " dark" : ""}" style="background:${avyFill(level)}"
        title="Avalanche danger today, ${where}${expired ? " (forecast expired)" : ""}">${level} · ${avyWord(level)}${lineLevel ? "" : " · zone"}</span>` : "") +
      (pwl ? `<span class="pwl-tag" title="${l.zone ? "A persistent slab problem is in today's forecast for the zone"
        : `A persistent slab problem covers ${aspectText}${watch.bands ? ` in the ${watch.bands.join(", ")} band${watch.bands.length > 1 ? "s" : ""}` : " (elevation band not known)"}`}">PWL</span>` : "");
  }
  if (!cur) {
    box().innerHTML = head + `<p class="muted small">${p.danger_level >= 1 ? `${escHtml(p.center)} shares only the overall danger here, not danger by elevation or aspect.` : "No daily rating for this zone right now."}</p>` + bottomHtml + foot;
    return;
  }
  const hits = problems.filter(pr => watch.covers(pr.location));
  const bandText = watch.bands ? watch.bands.join(", ") : "";
  const summary = l.zone ? "Today's forecast for the whole zone: danger by elevation, and each problem's aspects and elevations."
    : !watch.aspects.length ? "This spot's aspect is unknown and no other aspects were picked, so no problem is matched to it."
    : `${!lineLevel ? "Elevation band not known for this center, so whole aspects are outlined"
      : watch.bands.length > 1 ? `Up to <b>${avyWord(lineLevel)}</b> across this line's elevations (${bandText} bands)`
      : `<b>${avyWord(lineLevel)}</b> at this line's elevation (${bandText} band)`} · ${
      hits.length ? `${aspectText} inside the ${hits.map(h => escHtml(h.name)).join(" and ")} problem${hits.length > 1 ? "s" : ""}`
        : `${aspectText} outside today's listed problems`}.`;
  const row = (label, k) => `<div class="band"><span class="lbl">${label}</span>
    <span class="val"><i class="sw" style="background:${avyFill(cur[k])}"></i>${avyWord(cur[k])}</span>
    <span class="val"><i class="sw" style="background:${avyFill(tom?.[k])}"></i>${avyWord(tom?.[k])}</span></div>`;
  box().innerHTML = head + `<p class="small avy-here">${summary}</p>
    <div class="avy-body">
      <div class="avy-danger">${avyPyramid(day(cur), watch.bands)}<div class="bands">
        <div class="band head"><span></span><span>Today</span><span>Tomorrow</span></div>
        ${row("Upper", "upper")}${row("Middle", "middle")}${row("Lower", "lower")}</div></div>
      <div class="avy-roses">${ranked.map(pr => `<div class="avy-rose-cell">${avyRose(pr.location || [], watch, 80)}
        <b>${escHtml(pr.name)}</b><span class="muted">${escHtml(pr.likelihood ?? "")}${pr.size?.length ? ` · D${pr.size.join("–")}` : ""}</span></div>`).join("")
        || '<p class="muted small">No avalanche problems listed.</p>'}</div>
    </div>${bottomHtml}
    ${ranked.length ? `<button type="button" class="fav-btn avy-expand" aria-expanded="false">Expand</button>
    <div class="avy-problems" hidden>${ranked.map(pr => {
      // Every problem the center lists, in its order, with its rose beside the forecaster's write-up
      const text = avyText(pr.discussion);
      return `<div class="avy-problem">${avyRose(pr.location || [], watch, 80)}<div class="avy-problem-text"><b>${escHtml(pr.name)}</b>
        <span class="muted small">${escHtml(pr.likelihood ?? "")}${pr.size?.length ? ` · size D${pr.size.join("–D")}` : ""}${watch.covers(pr.location) ? ' · <strong class="on-line">on this line</strong>' : ""}</span>
        <p class="avy-disc">${text ? escHtml(text) : '<span class="muted">No write-up for this problem.</span>'}</p></div></div>`;
    }).join("")}</div>` : ""}` + foot;
  // Expand shows each problem's write-up under the bottom line; Collapse hides them again
  const expand = box().querySelector(".avy-expand");
  if (expand) {
    expand.onclick = e => {
      e.stopPropagation(); // not a click on the card, which would open the line's page
      const list = expand.nextElementSibling, open = list.hidden;
      list.hidden = !open;
      expand.textContent = open ? "Collapse" : "Expand";
      expand.setAttribute("aria-expanded", open);
    };
  }
}

// ---------- Machine Learning tab (Alta only) ----------
// A self-correcting snow forecast for Mid Collins, built step by step. Each morning
// ml_forecast/run.py (see ml_forecast/README.md) measures each model's usual mistake at Collins,
// lead day by lead day, and writes data/ml-forecast.json: today's corrections, and a walk-forward
// test of every step over past winters. This tab applies those corrections to the live models the
// Forecast tab already loads, so Step 0's plain average here is the Forecast tab's.
//   Step 0a  the plain average of GFS + HRRR, NBM and NAM; Step 0b  the NBM alone
//   Step 1   each model's precipitation times its correction for that lead day, then averaged
// Days 8–11 of Step 1 are the uncorrected average; Days 12–16 the GFS ensemble (ML_ENSEMBLES), marked "outlook".
const ML_STEPS = {
  "0a": { name: "Plain average", line: "#d2d3d6" },
  "0b": { name: "NBM alone", line: "#ffd166" },
  "1": { name: "Corrected average", line: "#5fd3a3" },
};
const ML_MODEL_KEYS = { gfs_seamless: "gfs", ncep_nbm_conus: "nbm", ncep_nam_conus: "nam" };
const ML_GHOST = "rgba(201, 212, 226, 0.22)"; // Step 0a drawn faintly behind the other steps
let mlData = null;  // data/ml-forecast.json once loaded
let mlLead = 1;     // lead day shown in the track records

// Days 12–16 of the corrected Snow Summary: the GFS ensemble's outlook. Days 8–11 stay the average
// of the models (uncorrected; the NBM ends about Day 10, leaving the GFS). The ensemble's snow water
// is the mean of its 31 runs' own snow water, as for the models above; snow uses the same Kuchera
// ratio. Not bias-corrected: there is no history of past ensemble forecasts to
// measure it against yet (ml_forecast/outlook.py saves them each day so they can be scored later).
const ML_OUTLOOK_FROM = 12;
const ML_ENSEMBLES = [
  { api: "gfs_seamless", ending: "ncep_gefs_seamless", name: "GFS ensemble", weight: 1 },
];
const ML_OUTLOOK_COLOR = "#b39dff"; // the outline on the outlook's bars, so they never pass for corrected days
let mlEnsemble = null; // Map(ending -> Map(time -> mean snow water of its runs))

async function loadMlEnsemble() {
  const j = await apiJson(track(["machine-learning"], "https://ensemble-api.open-meteo.com/v1/ensemble?" + new URLSearchParams({
    ...pointParams([locations[0]]), hourly: "snowfall_water_equivalent", models: ML_ENSEMBLES.map(e => e.api).join(","),
    forecast_days: 16, precipitation_unit: "inch",
  })), { cache: "no-store" });
  const h = j.hourly;
  mlEnsemble = new Map(ML_ENSEMBLES.map(e => {
    const runs = Object.keys(h).filter(k => k.startsWith("snowfall_water_equivalent") && k.endsWith(e.ending));
    const mean = new Map();
    h.time.forEach((t, i) => {
      const w = runs.map(k => h[k][i]).filter(v => v != null);
      if (w.length) mean.set(t, w.reduce((a, b) => a + b, 0) / w.length);
    });
    return [e.ending, mean];
  }));
}

const mlShowing = () => !document.getElementById("view-machine-learning").hidden;
const mlDayName = lead => (lead === 0 ? "Day 0 (today)" : lead === 1 ? "Day 1 (tomorrow)" : `Day ${lead}`);

async function showMachineLearning() {
  const status = document.getElementById("ml-status");
  if (!mlData) {
    try {
      mlData = await apiJson(track(["machine-learning"], "data/ml-forecast.json"), { cache: "no-store" });
    } catch {
      status.textContent = "The daily Machine Learning job has not written its results yet (data/ml-forecast.json).";
      return;
    }
  }
  drawMachineLearning();
}

let mlEnsembleLoading = null;
function drawMachineLearning() {
  if (!mlData) return;
  // The page's forecast point is known once main() has read locations.json; this draws again when it arrives
  if (!mlEnsemble && !mlEnsembleLoading && locations.length) {
    mlEnsembleLoading = loadMlEnsemble().then(drawMachineLearning)
      .catch(err => console.warn("Ensembles unavailable", err)).finally(() => { mlEnsembleLoading = null; });
  }
  const status = document.getElementById("ml-status");
  const updated = new Date(mlData.updated).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  status.textContent = `Last updated ${updated}.` + (modelData ? "" : " Waiting for the models to load…");
  drawMlLeads();
  if (allRows.length && modelData) drawMlUpcoming();
  drawMlTracks();
  drawMlCorrections();
  drawMlCompare();
  drawMlNotes();
}

// Today's precipitation factor for one model at one lead day, or null when it is uncorrected
function mlFactor(key, lead) {
  const c = mlData.corrections[key]?.[lead]?.precip;
  return c?.status === "ok" ? c.value : null;
}

// Upcoming: today and the next fifteen days, for each step, from the live models
function drawMlUpcoming() {
  const rows = allRows;
  const today = rows[0].time.slice(0, 10);
  const leadOf = t => Math.round((new Date(t.slice(0, 10) + "T12:00") - new Date(today + "T12:00")) / 86400000);
  const series = modelSeries(rows);
  const corrected = series.map(s => {
    const key = ML_MODEL_KEYS[s.id];
    if (!key) return s;
    const f = rows.map(r => mlFactor(key, leadOf(r.time)));
    const scale = arr => arr.map((v, i) => (v == null || f[i] == null ? v : v * f[i]));
    return { ...s, snow: scale(s.snow), swe: scale(s.swe) };
  });
  const nbm = series.find(s => s.id === "ncep_nbm_conus");
  const hourly = { "0a": averageSnow(rows, series), "0b": nbm && { snow: nbm.snow, swe: nbm.swe }, "1": averageSnow(rows, corrected) };

  // Days 12–16: the ensemble outlook takes the place of Step 1 (see ML_ENSEMBLES), hour by hour
  const outlook = rows.map(r => {
    if (!mlEnsemble || leadOf(r.time) < ML_OUTLOOK_FROM) return null;
    let sum = 0, weight = 0;
    for (const e of ML_ENSEMBLES) {
      const v = mlEnsemble.get(e.ending)?.get(r.time);
      if (v != null) { sum += v * e.weight; weight += e.weight; }
    }
    return weight ? sum / weight : null;
  });
  hourly["1"] = {
    swe: hourly["1"].swe.map((v, i) => outlook[i] ?? v),
    snow: hourly["1"].snow.map((v, i) => (outlook[i] == null ? v : outlook[i] * rows[i].kuchera)),
  };

  // Day totals; for Step 1, whether every model in that day's average was corrected, or the day is the outlook
  const days = new Map();
  rows.forEach((r, i) => {
    const k = r.time.slice(0, 10);
    if (!days.has(k)) days.set(k, { lead: leadOf(r.time), models: new Set(), outlook: false,
      "0a": 0, "0b": 0, "1": 0, swe: { "0a": 0, "0b": 0, "1": 0 } });
    const d = days.get(k);
    for (const step in hourly) {
      d[step] += hourly[step]?.snow[i] || 0;
      d.swe[step] += hourly[step]?.swe[i] || 0;
    }
    if (outlook[i] != null) d.outlook = true;
    series.forEach(s => { if (ML_MODEL_KEYS[s.id] && s.swe[i] != null) d.models.add(ML_MODEL_KEYS[s.id]); });
  });
  const keys = [...days.keys()].slice(0, 16);
  const state = keys.map(k => {
    const d = days.get(k);
    if (d.outlook) return "ensemble outlook";
    const fixed = [...d.models].filter(m => mlFactor(m, d.lead) != null).length;
    return fixed === 0 ? "uncorrected" : fixed < d.models.size ? "partly corrected" : "corrected";
  });
  const stateMark = { "uncorrected": "uncorr.", "partly corrected": "partly", "ensemble outlook": "outlook" };
  const top = Math.max(1, ...keys.flatMap(k => ["0a", "0b", "1"].map(s => days.get(k)[s])));
  const yMax = Math.ceil(top * 1.25);

  // Where each day's snow comes from, as [long, short] labels for the brackets above the bars
  const NAMES = { gfs: ["GFS + HRRR", "GFS"], nbm: ["NBM", "NBM"], nam: ["NAM", "NAM"] };
  const sourceOf = (step, i) => {
    const d = days.get(keys[i]);
    const models = ["gfs", "nbm", "nam"].filter(m => d.models.has(m));
    const list = n => models.map(m => NAMES[m][n]).join(", ");
    if (step === "0b") return d.models.has("nbm") ? ["NBM alone", "NBM"] : null;
    if (step === "1" && state[i] === "ensemble outlook") return ["GFS ensemble (31 runs) · not bias-corrected", "GFS ens."];
    if (!models.length) return null;
    const kind = step === "0a" ? "Plain average" : d.lead <= 7 ? "Corrected average" : "Uncorrected average";
    const one = models.length === 1;
    const alone = step === "0a" ? `${list(0)} alone` : `${kind.split(" ")[0]} ${list(0)} alone`;
    return [one ? alone : `${kind} of ${list(0)}`,
      step === "0a" ? list(1) : `${d.lead <= 7 ? "Corr." : "Uncorr."} ${list(1)}`];
  };

  for (const step of ["0a", "0b", "1"]) {
    const vals = keys.map(k => days.get(k)[step]);
    const colour = keys.map((k, i) => {
      const d = days.get(k), ratio = d.swe[step] > 0.001 ? d[step] / d.swe[step] : null;
      const c = ratioColor(ratio ?? 12);
      if (step !== "1") return c;
      // The Snow Summary's blues throughout: a little see-through on the outlook, more where not fully corrected
      return state[i] === "ensemble outlook" ? c + "aa" : state[i] !== "corrected" ? c + "66" : c;
    });
    // The outlook days also get a thin outline in their own colour, so they never pass for corrected days
    const outlined = state.map(s => step === "1" && s === "ensemble outlook");
    const label = step === "1" ? i => (state[i] === "ensemble outlook" ? "GFS ensemble outlook" : ML_STEPS[step].name) : () => ML_STEPS[step].name;
    const datasets = [{ label: ML_STEPS[step].name, data: vals, backgroundColor: colour, order: 1, grouped: false, labelAt: label,
      borderColor: outlined.map(o => (o ? ML_OUTLOOK_COLOR : "transparent")), borderWidth: outlined.map(o => (o ? 1.5 : 0)), borderSkipped: false }];
    if (step !== "0a") datasets.push({ label: "Plain average", data: keys.map(k => days.get(k)["0a"]), backgroundColor: ML_GHOST,
      order: 2, grouped: false, barPercentage: 1, categoryPercentage: 0.95 });
    const labels = keys.map((k, i) => {
      const date = new Date(k + "T12:00");
      const lines = [i === 0 ? "Today" : date.toLocaleDateString([], { weekday: "short" }), `${date.getMonth() + 1}/${date.getDate()}`];
      if (step === "1" && state[i] !== "corrected") lines.push(stateMark[state[i]]);
      return lines;
    });
    // Runs of back-to-back days with the same source, each bracketed and named above its bars
    const sources = keys.map((_, i) => sourceOf(step, i));
    const sections = [];
    sources.forEach((s, i) => {
      const last = sections[sections.length - 1];
      if (last && s && last.labels[0] === s[0]) last.to = i;
      else if (s) sections.push({ from: i, to: i, labels: s });
    });
    // Storm totals, found the same way as on every Snow Summary (stormRuns)
    const md = k => { const d = new Date(k + "T12:00"); return `${d.getMonth() + 1}/${d.getDate()}`; };
    const storms = stormRuns(vals, 0.05, SNOW_LULL_IN).map(([from, to]) => {
      const total = r1(vals.slice(from, to + 1).reduce((a, b) => a + b, 0));
      const range = from === to ? md(keys[from]) : `${md(keys[from])}–${md(keys[to])}`;
      return { from, to, labels: [`Storm ${range}: ${total}"`, `${total}"`] };
    });
    makeChart(`chart-ml-up-${step}`, {
      type: "bar",
      data: { labels, datasets },
      options: {
        responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        layout: { padding: { top: 56 } }, // room for the source brackets and storm totals
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: {
            title: items => new Date(keys[items[0].dataIndex] + "T12:00").toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }),
            label: ctx => `${ctx.dataset.labelAt ? ctx.dataset.labelAt(ctx.dataIndex) : ctx.dataset.label}: ${r1(ctx.parsed.y)}"`,
            footer: items => {
              const i = items[0].dataIndex, from = sources[i] ? `From: ${sources[i][0]}` : "";
              return step === "1" && state[i] !== "ensemble outlook" ? [from, `Step 1 on this day: ${state[i]}`] : from;
            },
          } },
        },
        scales: {
          x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0, font: { size: 11 } } },
          y: { beginAtZero: true, max: yMax, position: "right", title: { display: true, text: "inches of snow" } },
        },
      },
      plugins: [valueLabels(v => r1(v), 0.05), mlBrackets("mlSources", sections, 38),
        mlBrackets("mlStorms", storms, 10, { font: "700 11px", text: "#ececed", line: "rgba(159, 216, 255, 0.6)" })],
    });
    const week = vals.slice(0, 7).reduce((a, b) => a + b, 0);
    const later = vals.reduce((a, v, i) => a + (state[i] === "ensemble outlook" ? v : 0), 0);
    document.getElementById(`ml-total-${step}`).textContent = `· next 7 days ${r1(week)}"` +
      (step === "1" && state.includes("ensemble outlook") ? ` · Days 12–16 GFS ensemble ${r1(later)}"` : "");
  }
}

// Brackets across the top of an upcoming chart, `rise` px above the plot: one row names where
// each run of days' snow comes from, a lower row gives each storm's total. Each bracket gets the
// longest of its labels that fits (none if even the shortest doesn't; the tooltip still says).
// `sections` are { from, to, labels: [long, short] } with from/to as bar positions.
const mlBrackets = (id, sections, rise, { font = "600 10px", text = "#d2d3d6", line = "rgba(201, 212, 226, 0.45)" } = {}) => ({
  id,
  afterDatasetsDraw(chart) {
    const { ctx: g, chartArea: area, scales: { x } } = chart;
    const half = chart.data.labels.length > 1 ? (x.getPixelForValue(1) - x.getPixelForValue(0)) / 2 : 20;
    const y = area.top - rise;
    g.save();
    g.font = `${font} ${Chart.defaults.font.family}`;
    g.textAlign = "center";
    g.textBaseline = "bottom";
    g.strokeStyle = line;
    g.lineWidth = 1;
    for (const s of sections) {
      const left = x.getPixelForValue(s.from) - half + 3, right = x.getPixelForValue(s.to) + half - 3;
      g.beginPath();
      g.moveTo(left, y + 5); g.lineTo(left, y); g.lineTo(right, y); g.lineTo(right, y + 5);
      g.stroke();
      const label = s.labels.find(t => g.measureText(t).width <= right - left);
      if (label) { g.fillStyle = text; g.fillText(label, (left + right) / 2, y - 2); }
    }
    g.restore();
  },
});

// The lead day picker above the track records
function drawMlLeads() {
  const bar = document.getElementById("ml-leads");
  bar.innerHTML = mlData.leads.map(l => `<button type="button" class="range-btn${l === mlLead ? " active" : ""}" ` +
    `data-lead="${l}" aria-pressed="${l === mlLead}">${l === 0 ? "the same day" : l === 1 ? "1 day ahead" : `${l} days ahead`}</button>`).join("");
  bar.onclick = e => {
    const btn = e.target.closest("[data-lead]");
    if (!btn) return;
    mlLead = Number(btn.dataset.lead);
    drawMlLeads();
    drawMlTracks();
  };
}

// Track record: each step's forecast against the snow measured on the Collins board, over the
// most recent winter the test covers, at the chosen lead day. All three share one scale.
function drawMlTracks() {
  const t = mlData.track;
  const lead = t.leads?.[mlLead];
  if (!lead) return;
  const n = t.dates.length;
  const ok = i => t.observed[i] != null && ["0a", "0b", "1"].every(s => lead[s][i] != null); // the days every step is scored on
  const top = Math.max(1, ...t.observed.filter(v => v != null), ...["0a", "0b", "1"].flatMap(s => lead[s].filter(v => v != null)));
  const mae = s => {
    const idx = [...Array(n).keys()].filter(ok);
    return idx.length ? idx.reduce((a, i) => a + Math.abs(lead[s][i] - t.observed[i]), 0) / idx.length : null;
  };
  const base = mae("0a");
  for (const step of ["0a", "0b", "1"]) {
    const scroller = document.getElementById(`ml-track-${step}-scroll`);
    if (scroller.clientWidth) document.getElementById(`ml-track-${step}-inner`).style.width = `${Math.max(scroller.clientWidth, n * 6)}px`;
    makeChart(`chart-ml-track-${step}`, {
      type: "bar",
      data: {
        labels: t.dates,
        datasets: [
          { type: "line", label: `${ML_STEPS[step].name}, forecast ${mlLead} day${mlLead === 1 ? "" : "s"} ahead`, data: lead[step],
            borderColor: ML_STEPS[step].line, backgroundColor: ML_STEPS[step].line, borderWidth: 1.5, pointRadius: 0, spanGaps: false, order: 1 },
          { label: "Measured at Mid Collins", data: t.observed, backgroundColor: "#9a9ca1", order: 2, barPercentage: 1, categoryPercentage: 0.9 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "top", align: "start", labels: { boxWidth: 12 } },
          tooltip: { callbacks: {
            title: items => new Date(t.dates[items[0].dataIndex] + "T12:00").toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" }),
            label: ctx => `${ctx.dataset.label}: ${r1(ctx.parsed.y)}"`,
          } },
        },
        scales: {
          x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0, font: { size: 11 },
            callback(v) { const d = t.dates[v]; return d?.endsWith("-01") ? new Date(d + "T12:00").toLocaleDateString([], { month: "short" }) : ""; } } },
          y: { beginAtZero: true, max: Math.ceil(top * 1.1), position: "right", title: { display: true, text: "inches of snow" } },
        },
      },
    });
    const m = mae(step);
    const days = [...Array(n).keys()].filter(ok);
    const total = arr => days.reduce((a, i) => a + arr[i], 0);
    const skill = step === "0a" || !base ? "the yardstick for the other steps" : `skill ${m <= base ? "+" : ""}${Math.round((1 - m / base) * 100)}% against the plain average`;
    document.getElementById(`ml-score-${step}`).textContent = days.length
      ? `Winter ${t.winter}, forecasts made ${mlLead === 0 ? "the same day" : `${mlLead} day${mlLead === 1 ? "" : "s"} ahead`}, ${days.length} days: ` +
        `average miss (MAE) ${r2(m)}" a day, ${skill}. Winter total ${r0(total(lead[step]))}" forecast, ${r0(total(t.observed))}" measured.`
      : "No days to score at this lead day yet.";
  }
}

// Today's corrections, in words
function drawMlCorrections() {
  const table = document.getElementById("ml-corrections");
  const flag = text => `<span class="ml-flag">Not corrected</span> <span class="muted">${text}</span>`;
  const why = (c, unit) => (c.status === "no_history" ? "no forecast history at this lead day"
    : `only ${c.n} ${unit} of the ${c.needs} it needs`);
  const ratioWords = (c, more, less, unit) => {
    if (c.status !== "ok") return flag(why(c, unit));
    const f = c.value;
    const limit = f <= mlData.settings.RATIO_CLIP[0] || f >= mlData.settings.RATIO_CLIP[1] ? " (the limit)" : "";
    if (Math.abs(f - 1) < 0.03) return `about right → leaving it (×${f.toFixed(2)})`;
    const pct = f > 1 ? Math.round((1 - 1 / f) * 100) : Math.round((1 / f - 1) * 100);
    return `forecasting ${pct}% ${f > 1 ? less : more} → multiplying by ${f.toFixed(2)}${limit}`;
  };
  const tempWords = c => {
    if (c.status !== "ok") return flag(why(c, "days"));
    const v = c.value;
    if (Math.abs(v) < 0.3) return `about right → leaving it (${v >= 0 ? "+" : ""}${v.toFixed(1)} °F)`;
    return `${Math.abs(v).toFixed(1)} °F too ${v > 0 ? "cold" : "warm"} → ${v > 0 ? "adding" : "subtracting"} ${Math.abs(v).toFixed(1)} °F`;
  };
  table.querySelector("thead").innerHTML = "<tr><th>Model</th><th>Lead day</th><th>Precipitation (snow)</th><th>Temperature</th><th>Wind</th></tr>";
  const rows = [];
  for (const [key, model] of Object.entries(mlData.models)) {
    // The NAM's live forecast reaches Day 2, so it is listed to there; the others to Day 7
    const shown = mlData.leads.filter(l => key !== "nam" || l <= 2);
    shown.forEach(l => {
      const e = mlData.corrections[key][l];
      rows.push(`<tr><td>${model.name}</td><td>${mlDayName(l)}</td>
        <td>${ratioWords(e.precip, "too much precipitation", "too little precipitation", "wet days")}</td>
        <td>${tempWords(e.temp)}</td>
        <td>${ratioWords(e.wind, "too much wind", "too little wind", "days")}</td></tr>`);
    });
  }
  table.querySelector("tbody").innerHTML = rows.join("");
}

// The walk-forward test, lead day by lead day, the smallest snow miss highlighted
function drawMlCompare() {
  const table = document.getElementById("ml-compare");
  const pct = v => (v == null ? "–" : `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`);
  const hmf = s => `${s.hits} / ${s.misses} / ${s.false_alarms}`;
  table.querySelector("thead").innerHTML = `<tr><th rowspan="2">Lead day</th><th rowspan="2">Days</th>
    <th colspan="3">Snow MAE (inches a day)</th><th colspan="2">Skill</th><th colspan="3">1" days: hits / misses / false alarms</th>
    <th colspan="2">Temperature MAE (°F)</th><th colspan="2">Wind MAE (mph)</th></tr>
    <tr><th>Plain avg</th><th>NBM</th><th>Corrected</th><th>NBM</th><th>Corrected</th><th>Plain avg</th><th>NBM</th><th>Corrected</th>
    <th>Plain avg</th><th>Corrected</th><th>Plain avg</th><th>Corrected</th></tr>`;
  table.querySelector("tbody").innerHTML = mlData.leads.map(l => {
    const m = mlData.metrics[l];
    const s = m.snow;
    if (!s["0a"].days) return `<tr><td>${mlDayName(l)}</td><td>0</td><td colspan="12" class="muted">No days to score yet</td></tr>`;
    const best = Math.min(s["0a"].mae, s["0b"].mae, s["1"].mae);
    const cell = k => `<td${s[k].mae === best ? ' class="ml-best"' : ""}>${r2(s[k].mae)}</td>`;
    const num = v => (v == null ? "–" : r2(v));
    return `<tr><td>${mlDayName(l)}</td><td>${s["0a"].days}</td>${cell("0a")}${cell("0b")}${cell("1")}
      <td>${pct(s["0b"].skill)}</td><td>${pct(s["1"].skill)}</td>
      <td>${hmf(s["0a"])}</td><td>${hmf(s["0b"])}</td><td>${hmf(s["1"])}</td>
      <td>${num(m.temp["0a"].mae)}</td><td>${num(m.temp["1"].mae)}</td><td>${num(m.wind["0a"].mae)}</td><td>${num(m.wind["1"].mae)}</td></tr>`;
  }).join("");
  const seasons = mlData.metrics[1]?.seasons ?? {};
  document.getElementById("ml-compare-note").textContent = "Season totals, Day 1 forecasts on the scored days: " +
    Object.entries(seasons).map(([w, s]) => `${w}: measured ${r0(s.observed)}", plain average ${r0(s["0a"])}", NBM ${r0(s["0b"])}", corrected ${r0(s["1"])}" (${s.days} days)`).join(" · ") +
    `. Highlighted: the smallest snow miss for that lead day. Temperature and wind are scored only where Collins measured them (wind from ${mlData.data_used.station.wind_first ?? "–"}).`;
}

// "Data used" and "How it works", from the settings the job ran with
function drawMlNotes() {
  const u = mlData.data_used, st = mlData.settings;
  const models = Object.entries(mlData.models).map(([key, m]) => {
    const leads = u.models[key] ?? {};
    const d1 = leads[1] ?? leads[0];
    if (!d1) return `<li><b>${m.name}</b>: no overlap with the station yet.</li>`;
    const days = Object.entries(leads).map(([l, v]) => `Day ${l} ${v.winter_days}`).join(", ");
    return `<li><b>${m.name}</b> (<code>${m.api}</code>): forecasts from ${d1.first} to ${d1.last}. Winter days with both a forecast and a measurement: ${days}.` +
      (key === "nam" ? " Open-Meteo's archive keeps the NAM for Day 0 and Day 1 only, and is missing about 6 days of every 2 weeks." : "") + "</li>";
  }).join("");
  document.getElementById("ml-data-used").innerHTML = `<ul>
    <li><b>Measured:</b> the Alta – Collins station (CLN, 9,662 ft), hourly, ${u.station.first} to ${u.station.last}: the liquid gauge, the new-snow board, temperature, and wind (from ${u.station.wind_first ?? "–"}).
      Two years of it are a CSV download from the Synoptic Data Viewer; newer hours come from the site's hourly station job.</li>
    ${models}
    <li><b>Only real overlap is used:</b> a model counts on the days it has a forecast and Collins has a measurement. Nothing missing is filled in.</li>
  </ul>`;
  document.getElementById("ml-how").innerHTML = `
    <li><b>Snow water:</b> every model's own snow water (its precipitation minus its rain, as Open-Meteo gives it), turned into snow with the Kuchera ratio. The site used to take the NBM's and NAM's snowfall ÷ 7, but the NBM makes its snowfall at about 12 to 1, so that roughly doubled its snow. Open-Meteo's archive only has the NBM's snow water from October 2025, so the test scores snow from then on.</li>
    <li><b>Days</b> run midnight to midnight Mountain time, the same as the Snow Summary bars. "Day 1" is a forecast made the day before; "Day 0" is the same day.</li>
    <li><b>Precipitation:</b> for each model and lead day, the water Collins's gauge caught on the last ${st.PRECIP_WET_DAYS} wet days (at least ${st.WET_DAY_IN}" measured or forecast, within ${st.PRECIP_LOOKBACK_DAYS} days), divided by what the model forecast for them. The model's snow water is multiplied by that, held between ×${st.RATIO_CLIP[0]} and ×${st.RATIO_CLIP[1]}, then turned into snow with the Forecast tab's Kuchera ratio. Fewer than ${st.MIN_WET_DAYS} wet days: left uncorrected.</li>
    <li><b>Temperature:</b> the model's average error over the last ${st.TEMP_WINDOW_DAYS} days is added. <b>Wind:</b> scaled by measured ÷ forecast over the last ${st.WIND_WINDOW_DAYS} days. Each needs at least ${st.MIN_DAYS} days.</li>
    <li><b>Measured snow</b> is the new snow on the Collins board, counted as on the Forecast tab, with sensor spikes (a jump of 6" or more that falls back within 3 hours) skipped.</li>
    <li><b>Fair test:</b> every past winter day (November–April) is forecast using only what was known when the forecast was made, and every step is scored on the same days. Past runs keep no upper-air temperatures, so in the test snow comes from the 2 m temperature's Kuchera ratio, the same for every step.</li>
    <li><b>Where a model has no correction</b> in Days 0–7, its own forecast is used, and the day is marked under the Step 1 chart.</li>
    <li><b>Days 8–11</b> of the Step 1 chart are the average of the models, uncorrected (the NBM ends about Day 10, leaving the GFS). <b>Days 12–16</b> are the GFS ensemble's outlook: the average of its 31 runs. There is no history of past ensemble forecasts to correct it with, so the job now saves it (and the ECMWF ensemble) every day; after a winter they can be scored and corrected like Days 0–7.</li>`;
}

// ---------- Forecast Summaries (in the Locations menu) ----------
// Every resort's Snow Summary on one page, the resort with the most forecast snow over the next
// 16 days first. Each needs its own GFS forecast, model comparison and model record for its main
// forecast point: the same three downloads its own page makes, for that one point.
let mountainsShown = false;
let mountainUrls = []; // the downloads behind it, for the refresh button
async function renderMountainForecasts() {
  const holder = document.getElementById("mountain-forecasts");
  if (!holder || mountainsShown) return;
  mountainsShown = true;
  holder.innerHTML = '<p class="muted">Loading every resort…</p>';
  const allLocs = await fetch("locations.json").then(r => r.json());
  mountainUrls = [];
  const results = await Promise.all(Object.entries(AREAS).map(async ([key, area]) => {
    const loc = allLocs.find(l => l.area === area.name);
    try {
      const [[fc], md, hist] = await Promise.all([
        getForecast([loc], true),
        apiJson(modelsUrl([loc]), { cache: "no-store" }).then(d => modelsWithRuns(loc, d)).catch(() => null), // GFS alone if it fails
        apiJson(historyUrl(loc), { cache: "no-store" }).then(rowsOf).catch(() => []),
      ]);
      mountainUrls.push(...[modelsUrl([loc]), historyUrl(loc)].map(u => new URL(u).href));
      const rows = processForecast(fc);
      const series = modelSeries(rows, 0, md);
      const ahead = averageSnow(rows, series).snow.reduce((a, v) => a + (v || 0), 0);
      return { key, area, loc, rows, series, hist, ahead };
    } catch (err) {
      console.warn(`Mountain forecast unavailable for ${area.name}`, err);
      return { key, area, failed: true, ahead: -1 };
    }
  }));
  results.sort((a, b) => b.ahead - a.ahead);
  // Each resort's card holds the same chart elements as the Snow Summary, with its own ids
  holder.innerHTML = results.map(r => `<section class="card mtn-card" data-href="?area=${r.key}">
      <div class="storm-head"><h3><a href="?area=${r.key}">${r.area.name}</a></h3>
        <span class="muted small">${r.failed ? "" : `${r.loc.name} · ${r.loc.elevation_ft.toLocaleString()} ft · next 16 days: <b class="snow-total">${r1(r.ahead)}"</b>`}</span></div>
      ${r.failed ? '<p class="muted small">No forecast right now.</p>' : `
      <div id="mtn-${r.key}-scroll" class="summary-scroll" tabindex="0" aria-label="${r.area.name} snow summary, scrolls sideways">
        <div id="mtn-${r.key}-inner" class="chart-wrap summary"><canvas id="chart-mtn-${r.key}"></canvas></div>
      </div>`}
    </section>`).join("") +
    // One key for all of them, copied from the Snow Summary's own
    (document.querySelector("#summary-scroll")?.closest(".card")?.querySelector(".line-key")?.outerHTML ?? "") +
    `<p class="source">Models: forecast is the average of ${SNOW_MODELS} · already fallen is the GFS + HRRR record</p>`;
  // Like Storm Results, clicking anywhere on a resort's card opens its forecast. (The name at the
  // top is also a real link, for the keyboard.) Dragging the chart sideways does not count.
  holder.querySelectorAll(".mtn-card").forEach(card => {
    let scrolled = false;
    card.querySelector(".summary-scroll")?.addEventListener("scroll", () => { scrolled = true; });
    card.addEventListener("pointerdown", () => { scrolled = false; });
    card.addEventListener("click", e => {
      if (scrolled || e.target.closest("a")) return;
      location.href = card.dataset.href;
    });
  });
  results.filter(r => !r.failed).forEach(r => {
    dailyScrolled.delete(`mtn-${r.key}`); // a fresh chart opens on today again
    dailyLeft.delete(`mtn-${r.key}`);
    summaryChart({ id: `mtn-${r.key}`, rows: r.rows, history: r.hist, series: r.series });
  });
}

// ---------- Lists of saved spots (in the Locations menu) ----------
// Spots saved from the Map, grouped into named lists, kept in this browser only (localStorage):
// [{ id, name, sort, spots: [{ id, name, lat, lon, ft }] }]. The first list starts as "Favorites"
// (earlier favorites are moved into it). Each list has a page in the Locations menu showing every
// spot's Snow Summary, in the list's own order ("Default") or most forecast snow first
// ("Snowfall"). The arrows change the order at any time; using them switches back to Default.
const LISTS_KEY = "wasatch-lists-v1", LIST_OPEN_KEY = "wasatch-list-open-v1";
const OLD_FAV_KEY = "wasatch-favorites-v1"; // favorites from before there were lists
function loadLists() {
  try {
    const lists = JSON.parse(localStorage.getItem(LISTS_KEY));
    if (Array.isArray(lists) && lists.length) return lists;
    const old = JSON.parse(localStorage.getItem(OLD_FAV_KEY)) || [];
    return [{ id: "favorites", name: "Favorites", sort: "default", spots: old }];
  } catch {
    return [{ id: "favorites", name: "Favorites", sort: "default", spots: [] }];
  }
}
// Saves the lists; an edit stamps changed ones with `updated`, notes removed ones, and saves to the
// account (as saveSkiLines); lists from the account itself are saved as they are
function saveLists(lists, edited = true) {
  if (edited) {
    const now = Date.now(), before = new Map(loadLists().map(l => [l.id, l]));
    lists.forEach(l => { const was = before.get(l.id); if (!was || JSON.stringify({ ...was, updated: 0 }) !== JSON.stringify({ ...l, updated: 0 })) l.updated = now; });
    noteGone([...before.keys()].filter(id => !lists.some(l => l.id === id)));
    skiSyncSoon();
  }
  try { localStorage.setItem(LISTS_KEY, JSON.stringify(lists)); } catch { /* not saved */ }
}
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const escHtml = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
let openListId = (() => { try { return localStorage.getItem(LIST_OPEN_KEY); } catch { return null; } })();
const favData = new Map(); // spot id -> { rows, series, hist, ahead } or { failed: true }, so redraws don't download again
let favUrls = []; // the downloads behind the open list, for the refresh button

// The list whose page is open: the one picked last, or the first
function openList(lists = loadLists()) {
  return lists.find(l => l.id === openListId) ?? lists[0];
}

// The lists in the Locations menu, above Storm Results, then "+ New list". Picking one opens the
// shared list page through its hidden menu button (data-view="favorites"), so it switches like any page.
function renderListMenu() {
  const holder = document.getElementById("list-menu");
  if (!holder) return;
  const lists = loadLists(), showing = !document.getElementById("view-favorites").hidden, open = openList(lists);
  holder.innerHTML = lists.map(l => `<button type="button" class="tab${showing && l.id === open.id ? " active" : ""}" data-list="${l.id}">${escHtml(l.name)}</button>`).join("") +
    '<button type="button" class="tab muted" data-new-list>+ New list</button>';
  holder.onclick = e => {
    const btn = e.target.closest("[data-list], [data-new-list]");
    if (!btn) return;
    if (btn.dataset.list) showList(btn.dataset.list);
    else {
      const all = loadLists(), list = { id: newId(), name: `List ${all.length + 1}`, sort: "default", spots: [] };
      all.push(list);
      saveLists(all);
      showList(list.id, true);
    }
  };
}
function showList(id, renaming = false) {
  openListId = id;
  try { localStorage.setItem(LIST_OPEN_KEY, id); } catch { /* not saved */ }
  listRenaming = renaming;
  document.getElementById("lists-open").click(); // switches to the list page, which calls renderFavorites
}
let listRenaming = false; // a new list opens with its name ready to type

// One spot's forecast: the same three downloads as a map spot's window. `urls` are the downloads,
// for a page's refresh button. `history` is the past record's days and variables (see historyUrl).
async function spotForecast(f, history = {}) {
  const loc = pointLoc(f.lat, f.lon, f.ft);
  const histUrl = historyUrl(loc, history.days, history.vars);
  const [[fc], md, hist] = await Promise.all([
    getForecast([loc], true),
    apiJson(modelsUrl([loc]), { cache: "no-store" }).then(d => modelsWithRuns(loc, d)).catch(() => null), // GFS alone if it fails
    apiJson(histUrl, { cache: "no-store" }).then(rowsOf).catch(() => []),
  ]);
  const rows = processForecast(fc), series = modelSeries(rows, 0, md);
  return { rows, series, hist, ahead: averageSnow(rows, series).snow.reduce((a, v) => a + (v || 0), 0),
    weekend: weekendOutlook(rows, series), urls: [modelsUrl([loc]), histUrl].map(u => new URL(u).href) };
}

async function loadFavForecast(f) {
  try {
    const d = await spotForecast(f);
    favUrls.push(...d.urls);
    favData.set(f.id, d);
  } catch (err) {
    console.warn(`Forecast unavailable for ${f.name}`, err);
    favData.set(f.id, { failed: true });
  }
}

// The coming weekend at one spot, for sorting a list: the next Saturday and Sunday (only the rest
// of today when it is Sunday). Sun is 100% less the models' average cloud cover in the daylight
// hours, as in the daily forecast; precipitation is the models' average snow water plus the GFS
// rain, as on the water chart. Null if the forecast doesn't reach the weekend.
function weekendOutlook(rows, series) {
  const today = new Date(rows[0].time.slice(0, 10) + "T12:00");
  const dow = today.getDay(); // 0 Sunday … 6 Saturday
  const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const sat = new Date(today); sat.setDate(today.getDate() + (dow === 0 ? 0 : 6 - dow));
  const days = dow === 0 ? [key(today)] : [key(sat), key(new Date(sat.getTime() + 86400000))];
  const avg = averageSnow(rows, series);
  const drawn = series.filter(s => !s.snowOnly);
  const cloud = drawn.length > 1 ? averageAcross(drawn, "cloud") : rows.map(r => r.cloud);
  let precip = 0, hours = 0, cloudSum = 0, light = 0;
  rows.forEach((r, i) => {
    if (!days.includes(r.time.slice(0, 10))) return;
    hours++;
    precip += (avg.swe[i] || 0) + (r.rain || 0);
    const c = cloud[i] ?? r.cloud;
    if (r.isDay !== 0 && c != null) { cloudSum += c; light++; }
  });
  if (!hours) return null;
  const md = k => { const d = new Date(k + "T12:00"); return `${d.toLocaleDateString([], { weekday: "short" })} ${d.getMonth() + 1}/${d.getDate()}`; };
  return { sun: light ? 100 - cloudSum / light : null, precip, label: days.map(md).join("–") };
}

async function renderFavorites(refresh = false) {
  const holder = document.getElementById("favorites");
  if (!holder) return;
  renderListMenu();
  const list = openList();
  document.getElementById("global-title").textContent = list.name;
  if (refresh) { favData.clear(); favUrls = []; }
  const missing = list.spots.filter(f => !favData.has(f.id));
  if (missing.length) {
    holder.innerHTML = `<p class="muted">Loading ${escHtml(list.name)}…</p>`;
    await Promise.all(missing.map(loadFavForecast));
  }
  drawFavorites();
}

function drawFavorites() {
  const holder = document.getElementById("favorites");
  const lists = loadLists(), list = openList(lists), spots = list.spots;
  document.getElementById("global-title").textContent = list.name;
  // Each sort's number for a spot, highest first; spots with no forecast go last
  const SORTS = [
    ["default", "Default", null],
    ["snow", "Snowfall", d => d.ahead],
    ["sun", "Most sun this weekend", d => d.weekend?.sun],
    ["dry", "Least precip this weekend", d => (d.weekend ? -d.weekend.precip : null)],
  ];
  const score = SORTS.find(s => s[0] === list.sort)?.[2];
  // The number the list is sorted by, in each card's top right corner (nothing when sorted by Default)
  const metric = d => {
    if (!d || d.failed || list.sort === "default") return "";
    const w = d.weekend, text =
      list.sort === "snow" ? `${r1(d.ahead)}" <span>next 16 days</span>` :
      !w ? "–" :
      list.sort === "sun" ? `${w.sun == null ? "–" : `${r0(w.sun)}%`} <span>sun · ${w.label}</span>` :
      `${r2(w.precip)}" <span>precip · ${w.label}</span>`;
    return `<span class="fav-metric">${text}</span>`;
  };
  const shown = score
    ? [...spots].sort((a, b) => (score(favData.get(b.id) ?? {}) ?? -Infinity) - (score(favData.get(a.id) ?? {}) ?? -Infinity))
    : spots;
  holder.innerHTML = `<div class="fav-bar">
      <h2 class="fav-title">${escHtml(list.name)}</h2>
      <button type="button" class="fav-btn" data-list-act="rename">Rename list</button>
      ${lists.length > 1 ? '<button type="button" class="fav-btn" data-list-act="delete">Delete list</button>' : ""}
      ${spots.length > 1 ? `<span class="muted small fav-sort-label">Sort by</span>
      <div class="range-bar" id="fav-sort">${SORTS.map(([v, label]) =>
        `<button type="button" class="range-btn${list.sort === v ? " active" : ""}" data-sort="${v}" aria-pressed="${list.sort === v}">${label}</button>`).join("")}</div>` : ""}
    </div>` +
    (!spots.length ? `<section class="card"><p class="muted">${list.id === FORECAST_POINTS
      ? "No forecast points yet. On the <b>Ski Line Map</b>, press <b>+</b>, pick <b>Forecast point</b>, click a spot, name it and press <b>Save</b>."
      : `Nothing in this list yet. Open the <b>Map</b> from this menu, click a spot,
      pick <b>${escHtml(list.name)}</b> in its window, name the spot and press <b>Save</b>.`}</p></section>` : "") +
    shown.map(f => {
      const d = favData.get(f.id), i = spots.indexOf(f);
      return `<section class="card mtn-card fav-card" data-id="${f.id}" data-href="?lat=${f.lat}&lon=${f.lon}&ft=${f.ft}">
        <div class="storm-head fav-head">
          <h3><a href="?lat=${f.lat}&lon=${f.lon}&ft=${f.ft}">${escHtml(f.name)}</a></h3>
          <span class="fav-tools">
            <button type="button" class="fav-btn" data-act="up" title="Move up" aria-label="Move ${escHtml(f.name)} up"${i === 0 ? " disabled" : ""}>↑</button>
            <button type="button" class="fav-btn" data-act="down" title="Move down" aria-label="Move ${escHtml(f.name)} down"${i === spots.length - 1 ? " disabled" : ""}>↓</button>
            <button type="button" class="fav-btn" data-act="rename" title="Rename">Rename</button>
            <button type="button" class="fav-btn" data-act="delete" title="Remove from this list">Remove</button>
          </span>
          ${metric(d)}
        </div>
        ${!d || d.failed ? '<p class="muted small">No forecast right now.</p>' : `
        <div id="fav-${f.id}-scroll" class="summary-scroll" tabindex="0" aria-label="${escHtml(f.name)} snow summary, scrolls sideways">
          <div id="fav-${f.id}-inner" class="chart-wrap summary"><canvas id="chart-fav-${f.id}"></canvas></div>
        </div>`}
      </section>`;
    }).join("") +
    (spots.length ? (document.querySelector("#summary-scroll")?.closest(".card")?.querySelector(".line-key")?.outerHTML ?? "") : "") +
    `<p class="source">Saved in this browser only. Models: forecast is the average of ${SNOW_MODELS} · already fallen is the GFS + HRRR record</p>`;

  holder.querySelector(".fav-bar").onclick = e => {
    const sort = e.target.closest("[data-sort]"), act = e.target.closest("[data-list-act]");
    if (sort) {
      updateList(l => { l.sort = sort.dataset.sort; });
      drawFavorites();
    } else if (act?.dataset.listAct === "rename") {
      renameInPlace(holder.querySelector(".fav-title"), list.name, name => { updateList(l => { l.name = name; }); renderListMenu(); drawFavorites(); });
    } else if (act?.dataset.listAct === "delete") {
      if (!confirm(`Delete the list "${list.name}" and the ${spots.length} spot${spots.length === 1 ? "" : "s"} in it?`)) return;
      saveLists(loadLists().filter(l => l.id !== list.id));
      openListId = null;
      renderFavorites();
    }
  };
  holder.querySelectorAll(".fav-card").forEach(card => {
    const id = card.dataset.id;
    // Like Forecast Summaries, a click on the card opens that spot's full forecast; dragging the
    // chart sideways and the buttons don't count
    let scrolled = false;
    card.querySelector(".summary-scroll")?.addEventListener("scroll", () => { scrolled = true; });
    card.addEventListener("pointerdown", () => { scrolled = false; });
    card.addEventListener("click", e => {
      const btn = e.target.closest("[data-act]");
      if (btn) { spotAction(id, btn.dataset.act); return; }
      if (scrolled || e.target.closest("a, input")) return;
      location.href = card.dataset.href;
    });
  });
  shown.forEach(f => {
    const d = favData.get(f.id);
    if (!d || d.failed) return;
    dailyScrolled.delete(`fav-${f.id}`); // a fresh chart opens on today again
    dailyLeft.delete(`fav-${f.id}`);
    summaryChart({ id: `fav-${f.id}`, rows: d.rows, history: d.hist, series: d.series });
  });
  if (listRenaming) { listRenaming = false; holder.querySelector('[data-list-act="rename"]').click(); }
}

// Changes the open list with `change(list)` and saves
function updateList(change) {
  const lists = loadLists(), list = openList(lists);
  change(list);
  saveLists(lists);
}

// Swaps `el`'s contents for a text box holding `value`; Enter or clicking away saves, Escape
// doesn't and redraws the page with `cancel`
function renameInPlace(el, value, save, cancel = drawFavorites) {
  el.innerHTML = '<input class="fav-name" type="text" maxlength="60" aria-label="Name">';
  const input = el.querySelector("input");
  input.value = value;
  input.focus();
  input.select();
  let finished = false; // saving redraws the page, which would blur the box and finish twice
  const done = keep => {
    if (finished) return;
    finished = true;
    if (keep && input.value.trim()) save(input.value.trim());
    else cancel();
  };
  input.addEventListener("keydown", e => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); });
  input.addEventListener("blur", () => done(true));
}

function spotAction(id, act) {
  const spots = openList().spots, i = spots.findIndex(f => f.id === id);
  if (i < 0) return;
  if (act === "up" || act === "down") {
    const j = act === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= spots.length) return;
    updateList(l => { [l.spots[i], l.spots[j]] = [l.spots[j], l.spots[i]]; l.sort = "default"; }); // the new order shows straight away
    drawFavorites();
  } else if (act === "rename") {
    renameInPlace(document.querySelector(`.fav-card[data-id="${id}"] h3`), spots[i].name,
      name => { updateList(l => { l.spots[i].name = name; }); drawFavorites(); });
  } else if (act === "delete") {
    if (!confirm(`Remove "${spots[i].name}" from this list?`)) return;
    updateList(l => { l.spots.splice(i, 1); });
    favData.delete(id);
    drawFavorites();
  }
}

// Under a map spot's Snow Summary: which lists already hold the spot, then a choice of list (or a
// new one), a name, and Save. A click in here never reaches the window, which would open the full
// forecast instead (each control replaces itself as it is clicked, so the window can't tell).
// Forecast Points: the list for spots saved from the Ski Line Map's "Just forecast point" window,
// opened from the Locations menu (under Ski Lines) on the same page as any list
const FORECAST_POINTS = "forecast-points";
function forecastPointsList() {
  const all = loadLists();
  if (!all.some(l => l.id === FORECAST_POINTS)) {
    all.push({ id: FORECAST_POINTS, name: "Forecast Points", sort: "default", spots: [] });
    saveLists(all);
  }
  return all;
}
document.getElementById("forecast-points-open")?.addEventListener("click", () => {
  forecastPointsList();
  document.getElementById("area-menu")?.removeAttribute("open");
  showList(FORECAST_POINTS);
});
// The window's "save it" row: a name and Save, then where it's saved
function forecastPointSave(holder, lat, lon, ft) {
  holder.onclick = e => e.stopPropagation(); // not a click through to the full forecast
  const saved = loadLists().find(l => l.id === FORECAST_POINTS)?.spots.find(s => s.lat === lat && s.lon === lon);
  if (saved) {
    holder.innerHTML = `<span class="muted small">★ Saved as <b>${escHtml(saved.name)}</b> in <a href="?#favorites" data-open>Forecast Points</a></span>`;
    holder.querySelector("[data-open]").onclick = e => { e.preventDefault(); skiMap?.closePopup(); forecastPointsList(); showList(FORECAST_POINTS); };
    return;
  }
  holder.innerHTML = `<input class="fav-name fav-spot-name" type="text" maxlength="60" placeholder="Name this forecast point" aria-label="Name this forecast point">
    <button type="button" class="fav-btn ski-save" data-go>Save</button>`;
  const name = holder.querySelector("input");
  const save = () => {
    const all = forecastPointsList(), list = all.find(l => l.id === FORECAST_POINTS);
    list.spots.push({ id: newId(), name: name.value.trim() || `${lat.toFixed(4)}, ${lon.toFixed(4)}`, lat, lon, ft: Math.round(ft) });
    saveLists(all);
    forecastPointSave(holder, lat, lon, ft);
  };
  holder.querySelector("[data-go]").onclick = save;
  name.addEventListener("keydown", e => { if (e.key === "Enter") save(); });
}
function spotSaveButton(holder, lat, lon, ft) {
  holder.onclick = e => e.stopPropagation();
  const lists = loadLists();
  const inLists = lists.filter(l => l.spots.some(s => s.lat === lat && s.lon === lon));
  const savedLine = inLists.length ? `<span class="muted small">★ Saved in ${inLists.map(l => `<b>${escHtml(l.name)}</b>`).join(", ")}</span>` : "";
  holder.innerHTML = `${savedLine}<button type="button" class="fav-btn">★ Save to a list</button>`;
  holder.querySelector("button").onclick = () => {
    const open = openList(lists);
    holder.innerHTML = `${savedLine}
      <select class="fav-name fav-pick" aria-label="List">${lists.map(l => `<option value="${l.id}"${l.id === open.id ? " selected" : ""}>${escHtml(l.name)}</option>`).join("")}
        <option value="new">+ New list…</option></select>
      <input class="fav-name fav-new-list" type="text" maxlength="60" placeholder="New list's name" aria-label="New list's name" hidden>
      <input class="fav-name fav-spot-name" type="text" maxlength="60" placeholder="Name this spot" aria-label="Name this spot">
      <button type="button" class="fav-btn" data-go>Save</button>`;
    const pick = holder.querySelector(".fav-pick"), newList = holder.querySelector(".fav-new-list"), name = holder.querySelector(".fav-spot-name");
    pick.onchange = () => { newList.hidden = pick.value !== "new"; (pick.value === "new" ? newList : name).focus(); };
    name.focus();
    const save = () => {
      const all = loadLists();
      let list = all.find(l => l.id === pick.value);
      if (!list) {
        list = { id: newId(), name: newList.value.trim() || `List ${all.length + 1}`, sort: "default", spots: [] };
        all.push(list);
      }
      list.spots.push({ id: newId(), name: name.value.trim() || `${lat.toFixed(4)}, ${lon.toFixed(4)}`, lat, lon, ft: Math.round(ft) });
      saveLists(all);
      renderListMenu();
      spotSaveButton(holder, lat, lon, ft);
    };
    holder.querySelector("[data-go]").onclick = save;
    name.addEventListener("keydown", e => { if (e.key === "Enter") save(); });
  };
}

// The storm a snow box reports, from day-by-day model snow (Map of "YYYY-MM-DD" -> inches): the
// storm (as the Snow Summary finds them, see stormRuns) that includes `today`, or else the last
// one before it. Null if there is none.
function latestStorm(daily, today) {
  const days = [...daily.keys()].sort();
  let storm = null;
  for (const [from, to] of stormRuns(days.map(d => daily.get(d)), 0.05, SNOW_LULL_IN)) {
    if (days[from] <= today) storm = { from: days[from], to: days[to] };
  }
  return storm;
}

// ---------- Snow summary ----------
// Writes the day's total above each stack of bars. `fmt` turns the number into text and
// totals under `min` get no label.
const barTotals = (fmt = r1, min = 0.05) => ({
  id: "barTotals",
  afterDatasetsDraw(chart) {
    const g = chart.ctx;
    g.save();
    g.font = "600 11px " + Chart.defaults.font.family;
    g.textAlign = "center";
    g.textBaseline = "bottom";
    g.fillStyle = "#ececed";
    chart.data.labels.forEach((_, i) => {
      // Datasets marked `isRain` (rain on the snow summary) are totalled apart from the rest and
      // get their own green label, one line below the main one
      const add = rain => chart.data.datasets.reduce((a, d, di) =>
        a + (chart.isDatasetVisible(di) && !d.isLine && !!d.isRain === rain ? d.data[i] || 0 : 0), 0);
      const total = add(false), rain = add(true);
      const showTotal = total >= min, showRain = rain >= 0.01;
      if (!showTotal && !showRain) return;
      const bar = chart.getDatasetMeta(0).data[i];
      const y = chart.scales.y.getPixelForValue(total + rain) - 3;
      // The main total on top, with the rain under it, nearest the bar
      if (showTotal) g.fillText(`${fmt(total)}"`, bar.x, y - (showRain ? 13 : 0));
      if (showRain) {
        g.fillStyle = PRECIP_COLORS.rain;
        g.fillText(`${r2(rain)}"`, bar.x, y);
        g.fillStyle = "#ececed";
      }
    });
    g.restore();
  },
});

// Snow density is given as a snow-to-water ratio: inches of snow per inch of water. A higher
// ratio is lighter snow (20 to 1 is very light powder, 10 to 1 is average, 6 to 1 is heavy and wet).
// Bar colour for a ratio: light at 14 to 1 or more, average from 9 to 14, heavy below 9.
// Shared by the snow summary and the snow ratio chart.
const RATIO_LIGHT = 14, RATIO_HEAVY = 9;
const ratioColor = ratio =>
  (ratio == null ? "transparent" : ratio >= RATIO_LIGHT ? "#9fd8ff" : ratio >= RATIO_HEAVY ? "#6cc3ff" : "#3f8cff");
const ratioText = ratio => `${r1(ratio)} to 1`;

// Line colour for cloud cover on a 0–100% axis: bright blue at 0% (clear sky) fading to dark
// grey at 100%. The axis is fixed, so a top-to-bottom gradient colours the line by its own value.
const SKY_CLEAR = "#38b6ff", SKY_OVERCAST = "#66707f";
const skyLineColor = ctx => {
  const area = ctx.chart.chartArea;
  if (!area) return SKY_CLEAR; // first pass, before the chart has been laid out
  const g = ctx.chart.ctx.createLinearGradient(0, area.bottom, 0, area.top);
  g.addColorStop(0, SKY_CLEAR);
  g.addColorStop(1, SKY_OVERCAST);
  return g;
};

// Covers the night part of each bar with a pattern of small see-through crescent moons
const nightMoons = {
  id: "nightMoons",
  afterDatasetsDraw(chart) {
    const di = chart.data.datasets.findIndex(d => d.isNight);
    if (di < 0 || !chart.isDatasetVisible(di)) return;
    const g = chart.ctx;
    const R = 3.2, STEP = 11; // moon radius and spacing in pixels
    const moon = (cx, cy) => {
      g.save();
      // Clipped to the moon's disc, then filled except for a second, offset disc that bites
      // the crescent out of it
      g.beginPath();
      g.arc(cx, cy, R, 0, Math.PI * 2);
      g.clip();
      g.beginPath();
      g.rect(cx - R, cy - R, R * 2, R * 2);
      g.arc(cx + R * 0.45, cy - R * 0.2, R * 0.85, 0, Math.PI * 2, true);
      g.fill("evenodd");
      g.restore();
    };
    g.save();
    g.fillStyle = "rgba(20, 21, 23, 0.4)";
    for (const bar of chart.getDatasetMeta(di).data) {
      const top = Math.min(bar.y, bar.base), height = Math.abs(bar.base - bar.y);
      if (height < R * 2 + 1) continue; // too thin to hold even one row
      const rows = Math.max(1, Math.floor(height / STEP)), cols = Math.max(1, Math.floor(bar.width / STEP));
      // Rows and columns are centred in the bar, with every other row shifted half a step
      const rowGap = height / rows, colGap = bar.width / cols, left = bar.x - bar.width / 2;
      for (let row = 0; row < rows; row++) {
        const shift = row % 2 && cols > 1 ? colGap / 2 : 0;
        for (let col = 0; col < cols - (shift ? 1 : 0); col++) {
          moon(left + colGap * (col + 0.5) + shift, top + rowGap * (row + 0.5));
        }
      }
    }
    g.restore();
  },
};

// Height in pixels of the strip above the bars that holds the storm totals
const PERIOD_BAND = 60;

// Draws each storm's name and total in that strip, with a bracket spanning exactly the bars
// it adds up. `sections` are { labels, value, from, to, past, split } with from/to as bar
// positions; `split` is the "already fallen" line for a storm that is under way.
// `scroller` is the box the chart scrolls inside: a storm that is partly scrolled out of view
// keeps its text centred over the part that can be seen, so its totals are always readable.
function periodTotals(sections, fmt = r1, scroller = null) {
  return {
    id: "periodTotals",
    afterDraw(chart) {
      const { ctx: g, chartArea: area, scales: { x } } = chart;
      const half = (x.getPixelForValue(1) - x.getPixelForValue(0)) / 2;
      const family = Chart.defaults.font.family;
      g.save();
      g.textAlign = "center";
      for (const s of sections) {
        const left = x.getPixelForValue(s.from) - half + 4, right = x.getPixelForValue(s.to) + half - 4;
        const y = area.top - 8;
        // Centre of the visible part of the bracket (the whole bracket if nothing is cut off)
        const viewLeft = scroller ? scroller.scrollLeft : -Infinity;
        const viewRight = scroller ? Math.min(scroller.scrollLeft + scroller.clientWidth, area.right) : Infinity;
        const seenLeft = Math.max(left, viewLeft), seenRight = Math.min(right, viewRight);
        let mid = seenRight > seenLeft ? (seenLeft + seenRight) / 2 : (left + right) / 2;
        // Bracket: a line over the bars with a short tick down at each end
        g.strokeStyle = "rgba(154, 156, 161, 0.7)";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(left, y + 5); g.lineTo(left, y); g.lineTo(right, y); g.lineTo(right, y + 5);
        g.stroke();
        g.textBaseline = "bottom";

        // Work out every line's text and width first, so the block can be kept in view
        const big = "600 15px " + family, small = "600 10.5px " + family, splitFont = "600 11.5px " + family;
        const total = `${fmt(s.value)}"`;
        g.font = big;
        const totalWidth = g.measureText(total).width;
        // The total, with the storm's snow water (SWE) small and in a darker blue beside it where
        // the caller gave one, then the storm's rain in the rain green when there is any. Under a
        // narrow bracket the words "SWE" and "rain" are dropped so neighbouring storms do not run
        // into each other.
        let sweText = s.swe == null ? "" : `${r2(s.swe)}" SWE`, sweWidth = 0;
        let rainText = s.rain != null && s.rain >= 0.005 ? `${r2(s.rain)}" rain` : "", rainWidth = 0;
        if (sweText || rainText) {
          g.font = small;
          const extra = t => (t ? 5 + g.measureText(t).width : 0);
          if (totalWidth + extra(sweText) + extra(rainText) > right - left + 24) {
            if (sweText) sweText = `${r2(s.swe)}"`;
            if (rainText) rainText = `${r2(s.rain)}"`;
          }
          sweWidth = extra(sweText);
          rainWidth = extra(rainText);
        }
        const lineWidth = totalWidth + sweWidth + rainWidth;
        g.font = splitFont;
        const splitWidth = s.split ? g.measureText(s.split).width : 0;
        // The name: the longest version that fits within the bracket
        g.font = "10px " + family;
        const name = s.labels.map(l => l.toUpperCase()).find(l => g.measureText(l).width <= right - left);
        const nameWidth = name ? g.measureText(name).width : 0;

        // When only the end of a storm is in view at the left edge (a storm that started before
        // today, with today at the left), the block shifts right as far as it needs to rather
        // than being cut off. Only for a storm that is partly in view, and only at the left edge,
        // so labels of storms out of sight or at the right edge never slide over their neighbours.
        const widest = Math.max(lineWidth, splitWidth, nameWidth);
        const lo = (Number.isFinite(viewLeft) ? viewLeft : 0) + 4;
        if (seenRight > seenLeft && left < lo) mid = Math.max(mid, lo + widest / 2);

        // Bottom line, only for a storm under way: how much has already fallen
        let up = 0;
        if (s.split) {
          g.textAlign = "center";
          g.font = splitFont;
          g.fillStyle = "#ececed";
          g.fillText(s.split, mid, y - 3);
          up = 15;
        }
        // Above that the storm's name and dates, and on top the total with its SWE and rain
        g.textAlign = "center";
        if (name) {
          g.font = "10px " + family;
          g.fillStyle = "#9a9ca1";
          g.fillText(name, mid, y - 3 - up);
          up += 13;
        }
        const start = mid - lineWidth / 2;
        g.textAlign = "left";
        g.font = big;
        // Green (the page's rain colour) when more than half of the water is rain
        g.fillStyle = s.rainy ? PRECIP_COLORS.rain : s.past ? "#9a9ca1" : "#9fd8ff";
        g.fillText(total, start, y - 3 - up);
        if (sweText) {
          g.font = small;
          g.fillStyle = "#4f9dff";
          g.fillText(sweText, start + totalWidth + 5, y - 5 - up);
        }
        if (rainText) {
          g.font = small;
          g.fillStyle = PRECIP_COLORS.rain;
          g.fillText(rainText, start + totalWidth + sweWidth + 5, y - 5 - up);
        }
        g.textAlign = "center";
      }
      g.restore();
    },
  };
}

// How far back the snow summary reaches, and how many bars fit across the card at once
const HISTORY_DAYS = 120;
const SUMMARY_VISIBLE_BARS = 16; // today and the fifteen forecast days after it
const SUMMARY_MIN_BAR_PX = 44;
const SUMMARY_AXIS_PX = 50; // width given to the inches scale on the right of the chart
const TEMP_AXIS_PX = 34;    // width of the temperature scale over the left edge, where a chart has one
const CLOUD_LINE = "#d2d3d6", CLOUD_ALL_LINE = "#9a9ca1"; // the low and mid cloud and all cloud lines, where a chart has them
let snowHistory = [];       // hourly rows for the last HISTORY_DAYS days, filled by loadHistory()
const dailyScrolled = new Set(); // charts already moved to "now"; after that they stay where the viewer puts them
// A chart whose card is hidden (another tab is open) cannot measure how wide to be or where today
// is, so it waits here and is drawn the moment its card is shown
// A hidden card also loses its sideways scroll (the browser resets it to the far left, four months
// back), so each chart's position is remembered and put back when its card is shown again.
const dailyPending = new Map(); // id -> the dailyChart() settings it is waiting with
const dailyLeft = new Map();    // id -> how far the chart was scrolled
const dailyWatch = new ResizeObserver(entries => entries.forEach(e => {
  if (!(e.contentRect.width > 0)) return;
  const id = e.target.id.replace(/-scroll$/, "");
  if (dailyPending.has(id)) {
    const o = dailyPending.get(id);
    dailyPending.delete(id);
    dailyChart(o);
  } else if (dailyLeft.has(id)) {
    e.target.scrollLeft = dailyLeft.get(id);
  }
}));

// What is asked of the archive of past forecasts: enough for the snow calculation, plus wind
// speed for the drifting potential, which tracks how past wind used up loose snow
const HISTORY_VARS = ["precipitation", "rain", "showers", "temperature_2m", "wind_speed_10m", "temperature_700hPa",
  "temperature_650hPa", "temperature_600hPa", "temperature_550hPa", "temperature_500hPa"];

// The model's own record of the last few months at the page's forecast point, from Open-Meteo's
// archive of past forecasts. It is what the model estimated fell, not a measurement.
async function loadHistory(loc) {
  // A ski line's page needs only its 14 days, with cloud for the past days' symbols and gusts and
  // direction for the wind chart's past days
  const url = LINE ? historyUrl(loc, SKI_PAST_DAYS + 1, [...HISTORY_VARS, "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "is_day",
    "wind_gusts_10m", "wind_direction_10m"]) : historyUrl(loc, HISTORY_DAYS, [...HISTORY_VARS, "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "is_day"]);
  // (the other pages keep their months, for the rain and water chart, with cloud for the Snow Summary's past days)
  snowHistory = await rowsOf(await apiJson(track(["forecast"], url), { cache: "no-store" }));
  renderSummary();
  renderWater();
  if (allRows.length) renderCharts(allRows.slice(0, activeHours ?? allRows.length)); // the drifting roses use the history
}
// `days` back from today, asking for `vars` (Ski Lines asks for fewer days and adds cloud cover
// for the past days' weather symbols)
function historyUrl(loc, days = HISTORY_DAYS, vars = HISTORY_VARS) {
  const day = offset => { const d = new Date(Date.now() + offset * 86400000); return d.toISOString().slice(0, 10); };
  const p = new URLSearchParams({
    ...pointParams([loc]),
    hourly: vars.join(","),
    models: "ncep_gfs_seamless",
    start_date: day(-days),
    end_date: day(1), // a day past today so the viewer's timezone can't cut today short
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
    precipitation_unit: "inch",
  });
  return "https://historical-forecast-api.open-meteo.com/v1/forecast?" + p;
}

// A scrolling day-by-day bar chart with storm totals above the bars. Shared by the snow summary
// and the rain & water chart. `o` holds:
//   id        "summary" or "water": the chart is #chart-<id> inside #<id>-scroll > #<id>-inner
//   days      Map of "YYYY-MM-DD" -> that day's numbers, in whatever shape the caller likes
//   today     the key of the current day; hasPast: whether the past days have loaded yet
//   datasets  keys => the Chart.js datasets (stacked bars, one value per key)
//   fallen, toCome   day => how much has already fallen / is still forecast, for the storm totals
//   fallenSwe, toComeSwe   optional: the same for snow water, written small beside each storm total
//   fallenRain, toComeRain optional: the rain on those days, already fallen / still forecast
//   greenWhenRainy         the total is drawn green when more than half of it is rain (water chart)
//   showRain               the storm's rain is written in green after its snow water (snow chart)
//   fmt       number => text without the inch mark; min: the least a day needs to count or be labelled
//   splitBelow optional: a lighter day than this between two snowier stretches splits a storm (stormRuns)
//   dayIcon   optional: key => a weather symbol written under that day's date ("" for none)
//   yTitle, tooltipLabel, plugins (extra chart plugins), grace (headroom above the bars, default "15%")
//   pastDays  optional: how many days back the chart reaches (default HISTORY_DAYS)
//   temps     optional: { high, low }, key => that day's high and low (°F), drawn as two lines on a
//             scale of their own, which stays in view on the left as the chart scrolls (in
//             #<id>-taxis, beside #<id>-scroll)
//   cloud     optional: { all, lowMid }, key => that day's daytime cloud (%), all of it and low and
//             mid cloud only, as two lines from the bottom of the chart (clear) to the top (overcast)
// Storms in a list of day totals, as [from, to] positions. A storm is a run of back-to-back days
// with at least `min` each; one drier day ends it. With `splitBelow`, a day under that amount with
// a day of at least that much on both sides, inside the same run, is a lull between two storms: it
// ends the one before and is counted in neither (its own bar still shows what it has).
const SNOW_LULL_IN = 0.4; // the snow charts' `splitBelow`
function stormRuns(values, min, splitBelow = null) {
  const runs = [];
  for (let i = 0; i < values.length;) {
    if (!(values[i] >= min)) { i++; continue; }
    let j = i;
    while (j + 1 < values.length && values[j + 1] >= min) j++;
    let start = null;
    for (let k = i; k <= j; k++) {
      const lull = splitBelow != null && values[k] < splitBelow &&
        values.slice(i, k).some(v => v >= splitBelow) && values.slice(k + 1, j + 1).some(v => v >= splitBelow);
      if (!lull && start == null) start = k;
      if (lull && start != null) { runs.push([start, k - 1]); start = null; }
    }
    if (start != null) runs.push([start, j]);
    i = j + 1;
  }
  return runs;
}

// A chart's hover box drawn over the page instead of inside the chart, so a long one (the ski
// lines' Snow Summary lists snow, high, low and two cloud lines) is never cut off by the chart's
// edges or its scrolling box. It sits beside the hovered day, kept inside the window.
function htmlTooltip({ chart, tooltip }) {
  let el = document.getElementById("chart-tip");
  if (!el) {
    el = document.createElement("div");
    el.id = "chart-tip";
    el.className = "chart-tip";
    el.setAttribute("role", "tooltip");
    document.body.appendChild(el);
    window.addEventListener("scroll", () => { el.style.opacity = 0; }, { passive: true }); // it would stay put while the chart moved
  }
  if (tooltip.opacity === 0) { el.style.opacity = 0; return; }
  const swatch = i => {
    const c = tooltip.labelColors[i] || {};
    const fill = typeof c.backgroundColor === "string" ? c.backgroundColor : typeof c.borderColor === "string" ? c.borderColor : "#a3a5aa";
    return `<i style="background:${fill}"></i>`;
  };
  el.innerHTML = `<b>${(tooltip.title || []).map(escHtml).join("<br>")}</b>` +
    tooltip.body.map((b, i) => `<div class="tip-row">${swatch(i)}<span>${b.lines.map(escHtml).join(" ")}</span></div>`).join("");
  el.style.opacity = 1;
  const box = chart.canvas.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  let x = box.left + tooltip.caretX + 14;
  if (x + w > window.innerWidth - 8) x = box.left + tooltip.caretX - w - 14; // flip to the left near the right edge
  const y = Math.min(Math.max(8, box.top + tooltip.caretY - h / 2), window.innerHeight - h - 8);
  el.style.left = `${Math.max(8, x)}px`;
  el.style.top = `${y}px`;
}

function dailyChart(o) {
  const sum = vals => vals.reduce((a, v) => a + (v || 0), 0);
  const all = [...o.days.keys()].sort();
  // Every past day on record (up to `pastDays`), then today and the fifteen days after it
  const keys = all.slice(Math.max(0, all.indexOf(o.today) - (o.pastDays ?? HISTORY_DAYS)), all.indexOf(o.today) + 16);
  const dateOf = key => new Date(key + "T12:00");

  // The chart is as wide as it needs to be for `visible` bars to fill the card, and scrolls
  // sideways inside it. A desktop card shows SUMMARY_VISIBLE_BARS; a phone shows fewer, wider
  // bars (at least SUMMARY_MIN_BAR_PX each) so the day labels stay readable.
  const scroller = document.getElementById(`${o.id}-scroll`);
  if (!scroller) return;
  dailyWatch.observe(scroller); // watched for being hidden and shown again (once per element)
  if (!scroller.clientWidth) { // hidden: drawn when shown, so it can open on today
    dailyPending.set(o.id, o);
    return;
  }
  dailyPending.delete(o.id);
  // The scale on the right has a fixed width (SUMMARY_AXIS_PX) so the bars can be sized to
  // leave exactly enough room for it beside the last day.
  const room = scroller.clientWidth - SUMMARY_AXIS_PX;
  const visible = Math.min(SUMMARY_VISIBLE_BARS, Math.max(5, Math.floor(room / SUMMARY_MIN_BAR_PX)));
  document.getElementById(`${o.id}-inner`).style.width =
    keys.length <= visible ? "100%" : `${(room / visible) * keys.length + SUMMARY_AXIS_PX}px`;

  // Storm totals, each drawn directly above the bars it adds up (see stormRuns)
  const totalOf = k => o.fallen(o.days.get(k)) + o.toCome(o.days.get(k));
  const md = k => `${dateOf(k).getMonth() + 1}/${dateOf(k).getDate()}`;
  const ti = keys.indexOf(o.today);
  const sections = [];
  for (const [from, to] of stormRuns(keys.map(totalOf), o.min, o.splitBelow)) {
    const range = from === to ? md(keys[from]) : `${md(keys[from])}–${md(keys[to])}`;
    const stormDays = keys.slice(from, to + 1).map(k => o.days.get(k));
    const fallen = sum(stormDays.map(o.fallen)), toCome = sum(stormDays.map(o.toCome));
    // Snow water for the same days, when the caller can supply it (the snow summary does)
    const fallenSwe = o.fallenSwe ? sum(stormDays.map(o.fallenSwe)) : null;
    const toComeSwe = o.toComeSwe ? sum(stormDays.map(o.toComeSwe)) : null;
    // The rain within the same totals, when the caller can supply it (the water chart does)
    const fallenRain = o.fallenRain ? sum(stormDays.map(o.fallenRain)) : 0;
    const toComeRain = o.toComeRain ? sum(stormDays.map(o.toComeRain)) : 0;
    const stormRain = underWay => (underWay ? toComeRain : fallenRain + toComeRain); // matches the number shown
    // A storm that has started but not finished: the big number is only what is still to
    // come, and the line under it gives what has already fallen
    const underWay = fallen >= o.min && toCome >= o.min;
    sections.push({
      from, to,
      labels: [`Storm ${range}`, range], // the longest that fits is used
      value: underWay ? toCome : fallen + toCome,
      swe: toComeSwe == null ? null : underWay ? toComeSwe : fallenSwe + toComeSwe, // matches `value`
      // Water chart: more than half of the number shown is rain
      rainy: !!o.greenWhenRainy && stormRain(underWay) > (underWay ? toCome : fallen + toCome) / 2,
      // Snow chart: the storm's rain, written after its snow water
      rain: o.showRain ? stormRain(underWay) : null,
      past: to < ti, // entirely before today: a model estimate of what fell
      split: underWay ? `${o.fmt(fallen)}" already fallen` : null,
    });
  }

  // The measured storm total beside the Now box uses the Snow Summary's storm days
  if (o.id === "summary") {
    snowStorms = sections.map(s => ({ from: keys[s.from], to: keys[s.to] }));
    refreshMeasuredTiles();
  }

  // The day's high and low as two lines over the bars, on a scale of their own
  const tempLine = (label, pick, color) => ({
    type: "line", label, isLine: true, isTemp: true, yAxisID: "t", order: -1,
    data: keys.map(k => pick(k) ?? null),
    borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 2.5, tension: 0.3, spanGaps: true,
  });
  const temps = o.temps ? [tempLine("High", o.temps.high, TEMP_WARM), tempLine("Low", o.temps.low, TEMP_COLD)] : [];
  // Daytime cloud on a 0-100% scale of its own: clear at the bottom, overcast at the top. All cloud
  // is the fainter dotted line; low and mid cloud (what blocks the sun) the brighter dashed one.
  const cloudLine = (label, pick, color, dash) => ({
    type: "line", label, isLine: true, isCloud: true, yAxisID: "c", order: -1,
    data: keys.map(k => pick(k) ?? null),
    borderColor: color, backgroundColor: color, borderWidth: 1.5, borderDash: dash, pointRadius: 0, tension: 0.3, spanGaps: true,
  });
  const clouds = o.cloud ? [cloudLine("All cloud (daytime)", o.cloud.all, CLOUD_ALL_LINE, [1.5, 3]),
    cloudLine("Low and mid cloud (daytime)", o.cloud.lowMid, CLOUD_LINE, [4, 3])] : [];

  makeChart(`chart-${o.id}`, {
    type: "bar",
    data: {
      // Day, date, and (snow summary) the day's weather symbol under the date
      labels: keys.map(k => [k === o.today ? "Today" : dateOf(k).toLocaleDateString([], { weekday: "short" }), md(k),
        ...(o.dayIcon?.(k) ? [o.dayIcon(k)] : [])]),
      datasets: [...o.datasets(keys), ...temps, ...clouds],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      // Room for the storm totals above the bars, and for the temperature scale laid over the left edge
      layout: { padding: { top: PERIOD_BAND, left: o.temps ? TEMP_AXIS_PX : 0 } },
      plugins: {
        legend: { display: false }, // the chart scrolls sideways, so its key sits under it in index.html
        tooltip: {
          enabled: false, external: htmlTooltip, // drawn over the page, see htmlTooltip
          filter: item => item.dataset.isLine ? item.parsed.y != null : item.parsed.y >= o.min,
          callbacks: {
            title: items => (items.length ? dateOf(keys[items[0].dataIndex]).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }) : ""),
            label: ctx => (ctx.dataset.isTemp ? `${ctx.dataset.label}: ${r0(ctx.parsed.y)}°F`
              : ctx.dataset.isCloud ? `${ctx.dataset.label}: ${r0(ctx.parsed.y)}%` : o.tooltipLabel(ctx)),
          },
        },
      },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0, font: { size: 11 } } },
        // `grace` leaves headroom for the totals written above the bars.
        // On the right, so the scale is in view at the end of the chart the page opens on.
        y: { stacked: true, beginAtZero: true, grace: o.grace || "15%", position: "right", title: { display: true, text: o.yTitle },
          afterFit: scale => { scale.width = SUMMARY_AXIS_PX; } },
        // Not drawn on the chart, which scrolls: its numbers are written beside it (see below)
        ...(o.temps ? { t: { position: "left", display: false, grace: "12%", ticks: { maxTicksLimit: 6 } } } : {}),
        ...(o.cloud ? { c: { display: false, min: 0, max: 100 } } : {}),
      },
    },
    plugins: [barTotals(o.fmt, o.min), ...(o.plugins || []), periodTotals(sections, o.fmt, scroller)],
  });

  // The temperature scale, written in a strip over the chart's left edge that does not scroll
  const tAxis = o.temps && document.getElementById(`${o.id}-taxis`);
  if (tAxis) {
    const t = charts[`chart-${o.id}`].scales.t;
    tAxis.innerHTML = '<span class="temp-axis-title">°F</span>' +
      t.ticks.map(tk => `<span class="temp-tick" style="top:${t.getPixelForValue(tk.value).toFixed(1)}px">${r0(tk.value)}°</span>`).join("");
  }

  // Open with today as the first day in view, like every other chart; older days are a scroll to the left
  if (!dailyScrolled.has(o.id) && o.hasPast) {
    const x = charts[`chart-${o.id}`].scales.x;
    const first = Math.max(0, ti);
    scroller.scrollLeft = x.getPixelForValue(first) - (x.getPixelForValue(1) - x.getPixelForValue(0)) / 2;
    dailyScrolled.add(o.id);
    dailyLeft.set(o.id, scroller.scrollLeft);
    charts[`chart-${o.id}`].draw();
    // The storm totals re-centre themselves in the part of each bracket that is in view,
    // so the chart is redrawn as it scrolls
    let queued = false;
    scroller.addEventListener("scroll", () => {
      if (scroller.clientWidth) dailyLeft.set(o.id, scroller.scrollLeft); // not while hidden
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; charts[`chart-${o.id}`]?.draw(); });
    });
  }
}

// Day-by-day snow at the page's forecast point: the last HISTORY_DAYS days (the model's estimate
// of what fell), today and the next fifteen (the model average), with storm totals above the bars.
// Every page's Snow Summary is drawn as a ski line's is: 14 days back, the highs and lows and the
// cloud lines over the bars, no rain bars (setupSummaryCard gives it the temperature scale and key)
function renderSummary() {
  summaryChart({ id: "summary", rows: allRows, history: snowHistory, pastDays: SKI_PAST_DAYS, noRain: true, temps: true, cloud: true });
}
// The Snow Summary's card on the resorts' and map points' pages: the temperature scale beside the
// chart and the Ski Lines key under it, as on a ski line's page (setupLinePage moves it into the line's card)
function setupSummaryCard() {
  const summary = document.getElementById("summary-scroll"), key = summary?.closest(".card")?.querySelector(".line-key");
  if (!summary || !key) return;
  const keyHtml = skiLineKey();
  const wrap = document.createElement("div");
  wrap.className = "temp-axis-wrap";
  wrap.innerHTML = '<div id="summary-taxis" class="temp-axis" aria-hidden="true"></div>';
  summary.before(wrap);
  wrap.appendChild(summary);
  key.outerHTML = keyHtml;
}

// A ski line's page (see LINE), laid out like its card on Ski Lines: one card with its name,
// danger and slope, its Snow Summary (with the Ski Lines key and a temperature scale beside it),
// its avalanche forecast, then the Daily Forecast and the wind chart, which is put in a box that
// scrolls sideways since it reaches 14 days back. Everything else on the Forecast tab,
// and the other tabs, are hidden (style.css, .line-page).
// A ski line's temperature chart: the main point (thick), and the highest and lowest points of
// its drawn line (dashed; only those that aren't the main point), each from its own forecast at
// its own height. The switch above it shows the temperature or what it feels like (wind chill).
const LINE_TEMP_DASH = { "Highest point": [8, 5], "Lowest point": [2, 4] };
let lineTempShown = [], lineTempMode = "temp", lineTempRedraw = null, lineTempPromise = null;
function lineTempExtras() {
  return lineTempPromise ??= (async () => {
    const pts = [LINE, ...(LINE.route || [])].filter(p => p.ft != null);
    if (pts.length < 2) return [];
    const hi = pts.reduce((a, b) => (b.ft > a.ft ? b : a)), lo = pts.reduce((a, b) => (b.ft < a.ft ? b : a));
    const wanted = [["Highest point", hi], ["Lowest point", lo]].filter(([, p]) => p !== LINE && Math.abs(p.ft - LINE.ft) >= 30);
    const got = await Promise.all(wanted.map(async ([name, p]) => {
      try {
        // The average of the models, as the main point's temperature is (applyModelAverages); feels
        // like stays the GFS's, as it does there too
        const loc = pointLoc(p.lat, p.lon, p.ft);
        const [[fc], md] = await Promise.all([getForecast([loc], true),
          apiJson(modelsUrl([loc]), { cache: "no-store" }).then(d => modelsWithRuns(loc, d)).catch(() => null)]);
        const rows = processForecast(fc), avg = averageAcross(modelSeries(rows, 0, md), "temp");
        rows.forEach((r, i) => { r.temp = avg[i] ?? r.temp; });
        return { name, ft: p.ft, rows };
      } catch (err) { console.warn(`Forecast unavailable for the line's ${name.toLowerCase()}`, err); return null; }
    }));
    return got.filter(Boolean);
  })();
}
// One point's line, lined up with the main point's hours
function lineTempLine(p, rows, warm, cold) {
  const key = lineTempMode === "feels" ? "feels" : "temp";
  const byTime = new Map(p.rows.map(r => [r.time, r[key] ?? r.temp]));
  return {
    label: `${p.name} (${Math.round(p.ft).toLocaleString()} ft)${lineTempMode === "feels" ? ", feels like" : ""}`,
    data: rows.map(r => byTime.get(r.time) ?? null),
    borderColor: warm, borderWidth: p.name === "Main point" ? 2.5 : 1.5, borderDash: LINE_TEMP_DASH[p.name] ?? [],
    pointRadius: 0, spanGaps: true,
    segment: { borderColor: ctx => (ctx.p1.parsed.y <= 32 ? cold : warm) },
  };
}
function redrawLineTemps(rows, warm, cold, freezing) {
  const chart = charts["chart-temp"];
  if (!chart) return;
  chart.data.datasets = [...lineTempShown.map(p => lineTempLine(p, rows, warm, cold)), freezing];
  chart.update("none");
}
function drawLineTempKey() {
  const key = document.getElementById("line-temp-key");
  if (!key) return;
  key.innerHTML = lineTempShown.map(p => `<span><svg viewBox="0 0 34 10" aria-hidden="true"><line x1="0" y1="5" x2="34" y2="5" ${p.name === "Main point"
      ? 'stroke-width="3"' : `stroke-width="1.5" stroke-dasharray="${LINE_TEMP_DASH[p.name].join(" ")}"`}/></svg>${p.name} (${Math.round(p.ft).toLocaleString()} ft)</span>`).join("") +
    '<span><svg viewBox="0 0 34 10" aria-hidden="true"><line class="warm" x1="0" y1="5" x2="15" y2="5" stroke-width="3"/><line class="cold" x1="19" y1="5" x2="34" y2="5" stroke-width="3"/></svg>Above / below freezing</span>';
}

function setupLinePage() {
  const l = LINE;
  document.body.classList.add("line-page");
  const card = document.createElement("section");
  card.className = "card";
  card.innerHTML = `<div class="storm-head fav-head"><h3>${escHtml(l.name)}</h3><span class="ski-avy-tags" id="avy-tags-${l.id}"></span>
      <span class="fav-tools"><a class="fav-btn" href="?#skimap">Ski Line Map</a></span></div>
    <p class="muted small ski-terrain-line">${l.zone ? `Avalanche zone · weather near treeline${l.ft ? ` (${Math.round(l.ft).toLocaleString()} ft)` : ""}, at a spot in the middle of the zone`
      : lineHeightText(l)} · ${l.lat.toFixed(4)}, ${l.lon.toFixed(4)}${l.route?.length ? ` · drawn line of ${l.route.length + 1} points` : ""}${l.points?.length ? ` · ${l.points.length} avy spot${l.points.length > 1 ? "s" : ""}` : ""}</p>
    <div class="ski-line-chart"></div>
    <div class="avy" id="avy-${l.id}"><p class="muted small">Loading the avalanche forecast…</p></div>`;
  document.getElementById("status").after(card);
  drawLineAvalanche(l).catch(err => console.warn("Avalanche forecast unavailable", err));

  // The Snow Summary moves into the line's card, and its own card goes
  const summary = document.getElementById("summary-scroll");
  const summaryCard = summary.closest(".card");
  const keyHtml = skiLineKey(); // copied from the Snow Summary's card before the chart leaves it
  const wrap = document.createElement("div");
  wrap.className = "temp-axis-wrap";
  wrap.innerHTML = '<div id="summary-taxis" class="temp-axis" aria-hidden="true"></div>';
  wrap.appendChild(summary);
  const chart = card.querySelector(".ski-line-chart");
  chart.append(wrap);
  chart.insertAdjacentHTML("beforeend", keyHtml);
  summaryCard.remove();

  // The wind chart goes in a box that scrolls sideways
  const windWrap = document.getElementById("chart-wind").parentElement;
  const windScroll = document.createElement("div");
  windScroll.id = "wind-scroll";
  windScroll.className = "summary-scroll";
  windScroll.tabIndex = 0;
  windScroll.setAttribute("aria-label", "Wind chart, scrolls sideways");
  windWrap.id = "wind-inner";
  windWrap.before(windScroll);
  windScroll.appendChild(windWrap);
  windScroll.closest(".card").querySelector("h2").insertAdjacentHTML("beforeend",
    ' <span class="muted small">(14 days back, scroll left · forecast to the end)</span>');

  // A line's own sections (not on a zone's page): notes, photos, links and GPS tracks
  if (!l.zone && !l.pub) {
    // Notes about the line, after the avalanche forecast
    const notes = document.createElement("div");
    notes.className = "line-section";
    notes.id = "line-notes-sec"; // these ids: redrawn after a sync brings changes (restoredSkiLines)
    card.querySelector(".avy").after(notes);
    drawLineNotes(notes);
    // Photos of the line, after the notes
    const photos = document.createElement("div");
    photos.className = "line-section";
    photos.id = "line-photos-sec";
    notes.after(photos);
    drawLinePhotos(photos);
    // Links about the line (blogs, trip reports…), after the photos
    const links = document.createElement("div");
    links.className = "line-section";
    links.id = "line-links-sec";
    photos.after(links);
    drawLineLinks(links);
    // GPS tracks for the line (links, uploaded files, or drawn on a map), after the links
    const tracks = document.createElement("div");
    tracks.className = "line-section";
    tracks.id = "line-tracks-sec";
    links.after(tracks);
    drawLineTracks(tracks);
  }

  // The temperature chart, for the line's highest, main and lowest points (lineTempExtras), its own
  // key, and above it a switch between the temperature and what it feels like (wind chill)
  const tempCard = document.getElementById("chart-temp").closest(".card");
  tempCard.querySelector(".line-key").outerHTML = '<div class="line-key" id="line-temp-key"></div>';
  tempCard.querySelector("h2").insertAdjacentHTML("afterend", `<label class="pin-switch temp-feels-switch" title="Show what the temperature feels like, with wind chill">
      <span>Temperature</span><input type="checkbox" aria-label="Feels like (wind chill)"><span class="pin-track" aria-hidden="true"></span><span>Feels like (wind chill)</span></label>`);
  tempCard.querySelector(".temp-feels-switch input").onchange = e => { lineTempMode = e.target.checked ? "feels" : "temp"; lineTempRedraw?.(); };

  // One card rather than several: the Daily Forecast, the wind chart and the temperature chart move
  // into the line's card, each under its own heading, after the Snow Summary and the avalanche forecast
  for (const from of [document.getElementById("daily-days").closest(".card"), windScroll.closest(".card"), tempCard]) {
    const part = document.createElement("div");
    part.className = "line-section";
    part.append(...from.childNodes);
    card.append(part);
    from.remove();
  }
  // Nothing else on the Forecast tab
  [...document.getElementById("view-forecast").children].forEach(el => {
    if (el !== card && el.id !== "status") el.classList.add("line-hidden");
  });
}
// A ski line's own links, kept with the line (its `links`: [{ name, url }]): each saved one as a
// link with its site beside it and × to remove it; then a name box and an address box with Add,
// which after the first link sits behind "+ Add link"
function drawLineLinks(holder) {
  const saved = () => loadSkiLines().find(l => l.id === LINE.id);
  const list = saved()?.links || [];
  const site = url => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
  holder.innerHTML = `<h2>Links <span class="muted small">(blogs, trip reports, anything about this line)</span></h2>
    ${list.length ? `<ul class="line-links">${list.map((k, i) => `<li><a href="${escHtml(k.url)}" target="_blank" rel="noopener">${escHtml(k.name)}</a>
      <span class="muted small">${escHtml(site(k.url))}</span>
      <button type="button" class="link-remove" data-i="${i}" title="Remove this link" aria-label="Remove ${escHtml(k.name)}">×</button></li>`).join("")}</ul>` : ""}
    <form class="line-link-form"${list.length ? " hidden" : ""}>
      <input class="fav-name" name="name" type="text" maxlength="80" placeholder="Name it" aria-label="Link name">
      <input class="fav-name" name="url" type="text" maxlength="500" placeholder="https://…" aria-label="Web address">
      <button type="submit" class="fav-btn">Add</button>
    </form>
    <p class="muted small line-link-note" hidden></p>
    ${list.length ? '<button type="button" class="fav-btn line-link-more">+ Add link</button>' : ""}`;
  const form = holder.querySelector("form"), note = holder.querySelector(".line-link-note");
  const save = change => {
    const lines = loadSkiLines(), line = lines.find(l => l.id === LINE.id);
    if (!line) { note.hidden = false; note.textContent = "This line isn't saved in this browser any more."; return; }
    line.links = change(line.links || []);
    const kept = saveSkiLines(lines);
    drawLineLinks(holder);
    if (!kept) { const n = holder.querySelector(".line-link-note"); n.hidden = false; n.textContent = "The browser wouldn't save that, so it's only kept until this tab closes. Back up from the Ski Lines page."; }
  };
  form.onsubmit = e => {
    e.preventDefault();
    let url = form.url.value.trim();
    if (url && !/^[a-z]+:\/\//i.test(url)) url = `https://${url}`; // "example.com/post" works too
    let ok = false;
    try {
      const u = new URL(url);
      ok = ["http:", "https:"].includes(u.protocol) && !/\s/.test(url) && /\.[a-z]{2,}$/i.test(u.hostname); // a real site name, no spaces
    } catch { /* not an address */ }
    if (!ok) { note.hidden = false; note.textContent = "Enter a web address, like https://example.com/trip-report."; form.url.focus(); return; }
    save(links => [...links, { name: form.name.value.trim() || site(url), url }]);
  };
  holder.querySelector(".line-link-more")?.addEventListener("click", e => {
    form.hidden = false;
    e.currentTarget.remove();
    form.name.focus();
  });
  holder.querySelectorAll(".link-remove").forEach(btn => btn.addEventListener("click", () => {
    const k = list[Number(btn.dataset.i)];
    if (confirm(`Remove the link "${k.name}"?`)) save(links => links.filter((_, i) => i !== Number(btn.dataset.i)));
  }));
}

// ---------- Notes on a ski line's page ----------
// Free text kept with the line (its `notes`), saved a moment after typing stops, on leaving the box,
// and on leaving the page (lineNotesFlush, which then syncs at once rather than in a couple of seconds).
let lineNotesFlush = null;
function drawLineNotes(holder) {
  const line = loadSkiLines().find(l => l.id === LINE.id);
  holder.innerHTML = `<h2>Notes <span class="muted small">(saved as you type)</span></h2>
    <textarea class="line-notes" rows="4" maxlength="5000" aria-label="Notes about this line"
      placeholder="Conditions, approach, hazards, when you skied it…"></textarea>
    <p class="muted small line-link-note" hidden></p>`;
  const box = holder.querySelector("textarea"), note = holder.querySelector(".line-link-note");
  const say = text => { note.hidden = !text; note.textContent = text || ""; };
  box.value = line?.notes || "";
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = null;
    const lines = loadSkiLines(), l = lines.find(x => x.id === LINE.id);
    if (!l) { say("This line isn't saved in this browser any more."); return; }
    if ((l.notes || "") === box.value) return;
    l.notes = box.value || undefined;
    say(saveSkiLines(lines) ? "Saved." : "The browser wouldn't save that, so it's only kept until this tab closes. Back up from the Ski Lines page.");
  };
  box.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(save, 800); say("Saving…"); });
  box.addEventListener("blur", save);
  lineNotesFlush = () => { if (timer) { save(); skiSyncNow(); } };
}
window.addEventListener("pagehide", () => lineNotesFlush?.());
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") lineNotesFlush?.(); });

// ---------- Photos on a ski line's page ----------
// Pictures uploaded for a line, kept in this browser's IndexedDB (photos are too big for
// localStorage): { id, lineId, blob, name, added }. Each is shrunk to PHOTO_MAX_PX on its longest
// side as a JPEG before it is stored, which keeps a phone photo to a few hundred KB.
const PHOTO_DB = "wasatch-line-photos", PHOTO_STORE = "photos", PHOTO_MAX_PX = 1600;
let photoDbOpen = null;
function photoDb() {
  photoDbOpen ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(PHOTO_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(PHOTO_STORE, { keyPath: "id" }).createIndex("line", "lineId");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { photoDbOpen = null; reject(req.error); };
  });
  return photoDbOpen;
}
// One IndexedDB request on the photo store, as a promise
async function photoStore(mode, act) {
  const db = await photoDb();
  return new Promise((resolve, reject) => {
    const req = act(db.transaction(PHOTO_STORE, mode).objectStore(PHOTO_STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const photosFor = async lineId => (await photoStore("readonly", s => s.index("line").getAll(lineId))).sort((a, b) => a.added - b.added);
async function deletePhotosFor(lineId) {
  const list = await photosFor(lineId);
  noteGone(list.map(p => p.id)); // removed on the other devices too
  for (const p of list) await photoStore("readwrite", s => s.delete(p.id));
}
// A picture file as a JPEG no bigger than PHOTO_MAX_PX on its longest side
async function shrinkPhoto(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, PHOTO_MAX_PX / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error("couldn't convert it"))), "image/jpeg", 0.85));
}

let photoUrls = []; // picture addresses made for the section, let go when it is redrawn
async function drawLinePhotos(holder) {
  photoUrls.forEach(u => URL.revokeObjectURL(u));
  photoUrls = [];
  let list = [];
  try { list = await photosFor(LINE.id); } catch (err) { console.warn("Photos unavailable", err); }
  const urls = list.map(p => URL.createObjectURL(p.blob));
  photoUrls = urls;
  holder.innerHTML = `<h2>Photos <span class="muted small">(saved in this browser${syncConfig() ? " and synced" : ""})</span></h2>
    ${list.length ? `<div class="photo-grid">${list.map((p, i) => `<figure class="photo">
      <button type="button" class="photo-open" data-i="${i}" aria-label="Open ${escHtml(p.name)}"><img src="${urls[i]}" alt="${escHtml(p.name)}" loading="lazy"></button>
      <button type="button" class="photo-remove" data-i="${i}" title="Remove this photo" aria-label="Remove ${escHtml(p.name)}">×</button>
      <figcaption class="muted small">${new Date(p.added).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}</figcaption></figure>`).join("")}</div>` : ""}
    <label class="fav-btn track-upload">⇪ Add photos<input type="file" accept="image/*" multiple hidden></label>
    <p class="muted small line-link-note" hidden></p>`;
  const note = holder.querySelector(".line-link-note");
  holder.querySelector('input[type="file"]').onchange = async e => {
    const files = [...e.target.files];
    note.hidden = false;
    note.textContent = `Adding ${files.length} photo${files.length === 1 ? "" : "s"}…`;
    const failed = [];
    for (const file of files) {
      try {
        const blob = await shrinkPhoto(file);
        await photoStore("readwrite", s => s.put({ id: newId(), lineId: LINE.id, blob, name: file.name, added: Date.now() }));
      } catch (err) {
        console.warn(`Photo not added: ${file.name}`, err);
        failed.push(file.name);
      }
    }
    await drawLinePhotos(holder);
    skiSyncSoon();
    if (failed.length) {
      const n = holder.querySelector(".line-link-note");
      n.hidden = false;
      n.textContent = `Couldn't add ${failed.join(", ")}. Use a JPEG, PNG or WebP picture (an iPhone HEIC photo may need saving as JPEG first), or the browser's storage may be full.`;
    }
  };
  holder.querySelectorAll(".photo-open").forEach(b => b.addEventListener("click", () => openPhotoViewer(list, urls, Number(b.dataset.i))));
  holder.querySelectorAll(".photo-remove").forEach(b => b.addEventListener("click", async () => {
    if (!confirm("Remove this photo?")) return;
    const id = list[Number(b.dataset.i)].id;
    noteGone([id]);
    await photoStore("readwrite", s => s.delete(id));
    drawLinePhotos(holder);
    skiSyncSoon();
  }));
}

// A photo full size over the page, with arrows to the others; a click outside it, × or Escape closes it
function openPhotoViewer(list, urls, at) {
  const view = document.createElement("div");
  view.className = "photo-viewer";
  view.setAttribute("role", "dialog");
  view.setAttribute("aria-label", "Photo");
  view.innerHTML = `<img alt=""><button type="button" class="pv-close" aria-label="Close">×</button>
    ${list.length > 1 ? '<button type="button" class="pv-prev" aria-label="Previous photo">‹</button><button type="button" class="pv-next" aria-label="Next photo">›</button>' : ""}
    <p class="pv-count muted small"></p>`;
  const show = i => {
    at = (i + list.length) % list.length;
    view.querySelector("img").src = urls[at];
    view.querySelector("img").alt = list[at].name;
    view.querySelector(".pv-count").textContent = list.length > 1 ? `${at + 1} of ${list.length}` : "";
  };
  const close = () => { view.remove(); document.removeEventListener("keydown", keys); };
  const keys = e => {
    if (e.key === "Escape") close();
    if (e.key === "ArrowLeft" && list.length > 1) show(at - 1);
    if (e.key === "ArrowRight" && list.length > 1) show(at + 1);
  };
  view.onclick = e => {
    if (e.target.closest(".pv-prev")) show(at - 1);
    else if (e.target.closest(".pv-next")) show(at + 1);
    else if (e.target === view || e.target.closest(".pv-close")) close();
  };
  document.addEventListener("keydown", keys);
  document.body.appendChild(view);
  show(at);
  view.querySelector(".pv-close").focus();
}

// ---------- GPS tracks on a ski line's page ----------
// Kept with the line (its `tracks`: [{ id, name, kind, url?, coords? }]): "link" is a web address
// (Strava, CalTopo, Gaia…), "file" is a track read from an uploaded GPX, KML or GeoJSON file, and
// "drawn" is one clicked out on the section's map. Tracks with points are drawn on that map, each
// in its own colour, with the line itself, and can be downloaded again as GPX. Points closer than
// TRACK_STEP_M to the last one kept are dropped, so long tracks fit in the browser's storage.
const TRACK_COLORS = ["#ff5c8a", "#6cc3ff", "#ffd166", "#5fd3a3", "#c792ea", "#ff9f43"];
const TRACK_STEP_M = 10, TRACK_MAX_POINTS = 3000;
const metresBetween = ([la1, lo1], [la2, lo2]) => {
  const r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(a));
};
const trackMiles = coords => coords.slice(1).reduce((sum, p, i) => sum + metresBetween(coords[i], p), 0) / 1609.34;
// [lat, lon] points thinned to one every TRACK_STEP_M (fewer still if it would pass TRACK_MAX_POINTS), rounded to ~1 m
function thinTrack(coords) {
  let step = TRACK_STEP_M, kept;
  do {
    kept = [coords[0]];
    for (const p of coords.slice(1)) if (metresBetween(kept[kept.length - 1], p) >= step) kept.push(p);
    if (coords.length > 1 && kept[kept.length - 1] !== coords[coords.length - 1]) kept.push(coords[coords.length - 1]);
    step *= 2;
  } while (kept.length > TRACK_MAX_POINTS);
  return kept.map(([la, lo]) => [Number(la.toFixed(5)), Number(lo.toFixed(5))]);
}
// The points of a GPX, KML or GeoJSON file, as [lat, lon], with the file's own name for the track if it has one
function readTrackFile(text, fileName) {
  const coords = [];
  let name = "";
  if (/^\s*[{[]/.test(text)) { // GeoJSON
    const add = g => {
      if (!g) return;
      if (g.type === "LineString") g.coordinates.forEach(([lo, la]) => coords.push([la, lo]));
      else if (g.type === "MultiLineString") g.coordinates.flat().forEach(([lo, la]) => coords.push([la, lo]));
      else if (g.type === "GeometryCollection") g.geometries.forEach(add);
    };
    const j = JSON.parse(text);
    (j.type === "FeatureCollection" ? j.features : [j.type === "Feature" ? j : { geometry: j }]).forEach(f => {
      add(f.geometry);
      name ||= f.properties?.name ?? "";
    });
  } else {
    const xml = new DOMParser().parseFromString(text, "application/xml");
    if (xml.querySelector("parsererror")) throw new Error("not a GPX or KML file");
    name = xml.querySelector("trk > name, metadata > name, Document > name, Placemark > name")?.textContent.trim() ?? "";
    const pts = [...xml.querySelectorAll("trkpt")].length ? xml.querySelectorAll("trkpt") : xml.querySelectorAll("rtept");
    pts.forEach(p => coords.push([parseFloat(p.getAttribute("lat")), parseFloat(p.getAttribute("lon"))]));
    if (!coords.length) { // KML: "lon,lat[,alt]" tuples in <coordinates>, and Google's <gx:coord> "lon lat alt"
      xml.querySelectorAll("LineString > coordinates").forEach(c => c.textContent.trim().split(/\s+/).forEach(t => {
        const [lo, la] = t.split(",").map(Number);
        coords.push([la, lo]);
      }));
      [...xml.getElementsByTagName("gx:coord")].forEach(c => { const [lo, la] = c.textContent.trim().split(/\s+/).map(Number); coords.push([la, lo]); });
    }
  }
  const ok = coords.filter(([la, lo]) => Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180);
  if (ok.length < 2) throw new Error("no track found in it");
  return { coords: ok, name: name || fileName.replace(/\.[^.]+$/, "") };
}
// Points spaced evenly along a track, about every `stepM` metres (at most `max`), so the ground
// between a drawn track's clicks is counted too
function sampleTrack(coords, stepM = 40, max = 300) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + metresBetween(coords[i - 1], coords[i]));
  const total = cum[cum.length - 1], n = Math.min(max, Math.max(2, Math.ceil(total / stepM) + 1));
  const out = [];
  for (let k = 0, j = 1; k < n; k++) {
    const d = (total * k) / (n - 1);
    while (j < coords.length - 1 && cum[j] < d) j++;
    const span = cum[j] - cum[j - 1] || 1, t = Math.min(1, Math.max(0, (d - cum[j - 1]) / span));
    out.push([coords[j - 1][0] + (coords[j][0] - coords[j - 1][0]) * t, coords[j - 1][1] + (coords[j][1] - coords[j - 1][1]) * t]);
  }
  return out;
}
// A track's climbing and descending in feet, from Open-Meteo's elevation data (about 90 m detail)
// at points along it, 100 to a request. Rises and drops under 2 m are left out as noise.
async function trackVert(coords) {
  const pts = sampleTrack(coords), elev = [];
  for (let i = 0; i < pts.length; i += 100) {
    const part = pts.slice(i, i + 100);
    const j = await apiJson(`https://api.open-meteo.com/v1/elevation?latitude=${part.map(p => p[0].toFixed(5)).join(",")}&longitude=${part.map(p => p[1].toFixed(5)).join(",")}`);
    elev.push(...j.elevation);
  }
  let gain = 0, loss = 0, ref = elev[0];
  for (const e of elev.slice(1)) {
    if (e - ref >= 2) { gain += e - ref; ref = e; } else if (ref - e >= 2) { loss += ref - e; ref = e; }
  }
  return { gain: Math.round(gain * 3.28084), loss: Math.round(loss * 3.28084) };
}
const vertTried = new Set(); // tracks whose vertical has been asked for on this visit

// A track as a GPX file to save
function downloadGpx(track) {
  const esc = s => String(s).replace(/[<&>"]/g, c => ({ "<": "&lt;", "&": "&amp;", ">": "&gt;", '"': "&quot;" })[c]);
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="ThickTracks" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `<trk><name>${esc(track.name)}</name><trkseg>\n${track.coords.map(([la, lo]) => `<trkpt lat="${la}" lon="${lo}"/>`).join("\n")}\n</trkseg></trk>\n</gpx>\n`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([gpx], { type: "application/gpx+xml" }));
  a.download = `${track.name.replace(/[^\w\- ]+/g, "").trim() || "track"}.gpx`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

let trackMap = null, trackLayer = null;
function drawLineTracks(holder) {
  const saved = () => loadSkiLines().find(l => l.id === LINE.id);
  const list = saved()?.tracks || [];
  const withPoints = list.filter(t => t.coords?.length > 1);
  const colorOf = t => TRACK_COLORS[list.indexOf(t) % TRACK_COLORS.length];
  const site = url => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
  holder.innerHTML = `<h2>GPS Tracks <span class="muted small">(links, GPX / KML / GeoJSON files, or drawn on the map)</span></h2>
    ${list.length ? `<ul class="line-links line-tracks">${list.map((t, i) => `<li data-track="${t.id}">
      <i class="track-swatch" style="background:${t.coords ? colorOf(t) : "transparent"}"></i>
      ${t.kind === "link" ? `<a href="${escHtml(t.url)}" target="_blank" rel="noopener">${escHtml(t.name)}</a>` : `<b>${escHtml(t.name)}</b>`}
      <span class="muted small">${t.kind === "link" ? escHtml(site(t.url)) : `${t.kind === "drawn" ? "drawn" : "file"} · ${r1(trackMiles(t.coords))} mi · ${
        t.gain != null ? `<span class="track-vert">↑ ${t.gain.toLocaleString()} ft · ↓ ${t.loss.toLocaleString()} ft</span>` : "working out vert…"}`}</span>
      ${t.coords ? `<button type="button" class="link-remove" data-act="zoom" data-i="${i}" title="Show it on the map">⌖</button>
        <button type="button" class="fav-btn track-download" data-act="gpx" data-i="${i}" title="Download ${escHtml(t.name)} as a GPX file">⬇ Download</button>` : ""}
      <button type="button" class="link-remove" data-act="remove" data-i="${i}" title="Remove this track" aria-label="Remove ${escHtml(t.name)}">×</button></li>`).join("")}</ul>` : ""}
    <div class="track-map" aria-label="Map of this line's GPS tracks"></div>
    <div class="track-tools">
      <button type="button" class="fav-btn" data-act="draw">✎ Draw a track</button>
      <label class="fav-btn track-upload">⇪ Upload a file<input type="file" hidden></label>
      <button type="button" class="fav-btn" data-act="link">+ Add a link</button>
    </div>
    <div class="track-draw" hidden>
      <span class="muted small track-draw-note">Click along the route on the map above.</span>
      <input class="fav-name" type="text" maxlength="80" placeholder="Name the track" aria-label="Track name">
      <button type="button" class="fav-btn" data-act="undo">Undo</button>
      <button type="button" class="fav-btn" data-act="save">Save track</button>
      <button type="button" class="fav-btn" data-act="cancel">Cancel</button>
    </div>
    <form class="line-link-form" hidden>
      <input class="fav-name" name="name" type="text" maxlength="80" placeholder="Name it" aria-label="Track name">
      <input class="fav-name" name="url" type="text" maxlength="500" placeholder="https://… (Strava, CalTopo, Gaia…)" aria-label="Track web address">
      <button type="submit" class="fav-btn">Add</button>
    </form>
    <p class="muted small line-link-note" hidden></p>`;
  const note = holder.querySelector(".line-link-note");
  const say = text => { note.hidden = !text; note.textContent = text || ""; };
  const save = change => {
    const lines = loadSkiLines(), line = lines.find(l => l.id === LINE.id);
    if (!line) { say("This line isn't saved in this browser any more."); return; }
    line.tracks = change(line.tracks || []);
    const kept = saveSkiLines(lines);
    drawLineTracks(holder);
    if (!kept) { const n = holder.querySelector(".line-link-note"); n.hidden = false; n.textContent = "The browser wouldn't save that, so it's only kept until this tab closes. Back up from the Ski Lines page."; }
  };

  // The map: the line itself (its drawn line, or its main point) faint, and every track with points
  const mapEl = holder.querySelector(".track-map");
  trackMap?.remove();
  trackMap = L.map(mapEl, { scrollWheelZoom: false });
  L.tileLayer("https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}", {
    maxNativeZoom: 16, maxZoom: 17, attribution: 'Topo: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>',
  }).addTo(trackMap);
  trackLayer = L.layerGroup().addTo(trackMap);
  const linePath = skiPath(LINE);
  if (linePath.length > 1) L.polyline(linePath, { color: "#ececed", weight: 3, opacity: 0.6, dashArray: "6 6", interactive: false }).addTo(trackLayer);
  L.circleMarker([LINE.lat, LINE.lon], { radius: 6, color: "#fff", weight: 2, fillColor: "#a3a5aa", fillOpacity: 1, interactive: false }).addTo(trackLayer);
  withPoints.forEach(t => L.polyline(t.coords, { color: colorOf(t), weight: 3, opacity: 0.95 }).bindTooltip(escHtml(t.name)).addTo(trackLayer));
  const fitAll = () => {
    const all = [...linePath, ...withPoints.flatMap(t => t.coords)];
    trackMap.fitBounds(L.latLngBounds(all).pad(0.15), { maxZoom: 16 });
  };
  fitAll();
  // In the top right corner, Expand: the same tracks on a map filling the window (openLineBigMap),
  // and Expand in 3D beside it: that map, straight into 3D facing the line (lineBig3d)
  const expand = L.control({ position: "topright" });
  expand.onAdd = () => {
    const div = L.DomUtil.create("div", "track-expands");
    div.innerHTML = `<button type="button" class="fav-btn track-expand" data-act="3d" title="Show these tracks in 3D">Expand in 3D</button>
      <button type="button" class="fav-btn track-expand" data-act="2d" title="Show these tracks on a big map">⤢ Expand</button>`;
    L.DomEvent.disableClickPropagation(div);
    div.addEventListener("click", e => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      e.stopPropagation();
      openLineBigMap();
      if (act === "3d" && lineBig) lineBig3d(loadSkiLines().find(x => x.id === LINE.id) ?? LINE, lineBig.el.querySelector('.line-big-info [data-act="3d"]'));
    });
    return div;
  };
  expand.addTo(trackMap);

  // Drawing: each click adds a point, joined to the last
  const drawRow = holder.querySelector(".track-draw");
  let drawing = null; // the points so far, while drawing
  const sketch = L.polyline([], { color: "#ff5c8a", weight: 3, dashArray: "1 0" });
  const sketchNote = () => {
    holder.querySelector(".track-draw-note").textContent = drawing.length
      ? `${drawing.length} point${drawing.length === 1 ? "" : "s"} · ${r1(trackMiles(drawing))} mi` : "Click along the route on the map above.";
  };
  trackMap.on("click", e => {
    if (!drawing) return;
    drawing.push([Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5))]);
    sketch.setLatLngs(drawing);
    sketchNote();
  });
  const stopDrawing = () => { drawing = null; sketch.remove(); drawRow.hidden = true; mapEl.classList.remove("drawing"); };

  holder.querySelector(".track-tools").onclick = e => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    say("");
    if (act === "draw") {
      drawing = [];
      sketch.setLatLngs([]).addTo(trackMap);
      drawRow.hidden = false;
      mapEl.classList.add("drawing");
      sketchNote();
      mapEl.scrollIntoView({ block: "nearest" });
    }
    if (act === "link") { const f = holder.querySelector("form"); f.hidden = false; f.name.focus(); }
  };
  drawRow.onclick = e => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "undo" && drawing?.length) { drawing.pop(); sketch.setLatLngs(drawing); sketchNote(); }
    if (act === "cancel") stopDrawing();
    if (act === "save") {
      if (!drawing || drawing.length < 2) { say("Click at least two points on the map first."); return; }
      const name = drawRow.querySelector("input").value.trim() || `Drawn track ${list.filter(t => t.kind === "drawn").length + 1}`;
      const coords = drawing;
      stopDrawing();
      save(tracks => [...tracks, { id: newId(), name, kind: "drawn", coords }]);
    }
  };

  // Uploading: the file is read here, in the browser, and only its points are kept
  holder.querySelector('input[type="file"]').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const { coords, name } = readTrackFile(await file.text(), file.name);
      save(tracks => [...tracks, { id: newId(), name, kind: "file", coords: thinTrack(coords) }]);
    } catch (err) {
      say(`Couldn't read ${file.name}: ${err.message}. Use a GPX, KML or GeoJSON file with a track or route in it.`);
    }
  };

  // A link to a track somewhere else
  const form = holder.querySelector("form");
  form.onsubmit = e => {
    e.preventDefault();
    let url = form.url.value.trim();
    if (url && !/^[a-z]+:\/\//i.test(url)) url = `https://${url}`;
    let ok = false;
    try {
      const u = new URL(url);
      ok = ["http:", "https:"].includes(u.protocol) && !/\s/.test(url) && /\.[a-z]{2,}$/i.test(u.hostname);
    } catch { /* not an address */ }
    if (!ok) { say("Enter a web address, like https://www.strava.com/activities/…"); form.url.focus(); return; }
    save(tracks => [...tracks, { id: newId(), name: form.name.value.trim() || site(url), kind: "link", url }]);
  };

  // Vertical gain and loss for tracks that don't have it yet, one at a time. Each is saved with its
  // track and written into its row as it comes, without redrawing the section (which would stop a
  // track being drawn).
  const missing = withPoints.filter(t => t.gain == null && !vertTried.has(t.id));
  missing.forEach(t => vertTried.add(t.id));
  (async () => {
    for (const t of missing) {
      const row = () => holder.querySelector(`li[data-track="${t.id}"] .muted.small`);
      try {
        const vert = await trackVert(t.coords);
        const lines = loadSkiLines(), track = lines.find(l => l.id === LINE.id)?.tracks?.find(x => x.id === t.id);
        if (track) { Object.assign(track, vert); saveSkiLines(lines); }
        Object.assign(t, vert);
        if (row()) row().innerHTML = row().innerHTML.replace("working out vert…",
          `<span class="track-vert">↑ ${vert.gain.toLocaleString()} ft · ↓ ${vert.loss.toLocaleString()} ft</span>`);
      } catch (err) {
        console.warn(`Vertical unavailable for ${t.name}`, err);
        if (row()) row().innerHTML = row().innerHTML.replace("working out vert…", "vert unavailable");
      }
    }
  })();

  holder.querySelectorAll(".line-tracks [data-act]").forEach(btn => btn.addEventListener("click", () => {
    const t = list[Number(btn.dataset.i)];
    if (btn.dataset.act === "zoom") trackMap.fitBounds(L.latLngBounds(t.coords).pad(0.1), { maxZoom: 16 });
    if (btn.dataset.act === "gpx") downloadGpx(t);
    if (btn.dataset.act === "remove" && confirm(`Remove the track "${t.name}"?`)) save(tracks => tracks.filter(x => x.id !== t.id));
  }));
}

// A line's tracks on a map filling the window, from Expand on its GPS Tracks map: the Ski Line Map's
// look (the ThickTracks logo at the top, the base maps and layers in the bottom left corner, all
// topoMap's), the line and its tracks drawn as on the small map, and in the bottom right corner the
// line's name, vertical and aspect with "Expand in 3D" and "Exit" (back to the line's page).
// Expand in 3D opens the 3D view (showSki3d) on satellite pictures, looking straight at the slope.
const TRACK_TRACE = "#ececed"; // the line itself, under its tracks
let lineBig = null; // { map, el }
function lineFacts(l) {
  const heights = [l.ft, ...(l.route || []).map(p => p.ft)].filter(h => h != null);
  const vert = heights.length > 1 ? Math.round(Math.max(...heights) - Math.min(...heights)) : null;
  const gain = Math.max(0, ...(l.tracks || []).map(t => t.gain ?? 0));
  return {
    vert: vert ? `${vert.toLocaleString()} ft vertical (${Math.round(Math.min(...heights)).toLocaleString()}–${Math.round(Math.max(...heights)).toLocaleString()} ft)`
      : gain ? `↑ ${gain.toLocaleString()} ft on its GPS track` : l.ft ? `${Math.round(l.ft).toLocaleString()} ft` : "Vertical not known",
    aspect: l.aspect != null ? `${aspect8(l.aspect)}-facing (${Math.round(l.aspect)}°)${l.slope != null ? ` · ${Math.round(l.slope)}° slope` : ""}` : "Flat or unknown aspect",
  };
}
function lineTrackShapes(l) {
  const list = l.tracks || [];
  return { path: skiPath(l), tracks: list.filter(t => t.coords?.length > 1).map(t => ({ t, color: TRACK_COLORS[list.indexOf(t) % TRACK_COLORS.length] })) };
}
function openLineBigMap() {
  const l = loadSkiLines().find(x => x.id === LINE.id) ?? LINE;
  if (lineBig) return;
  const el = document.createElement("div");
  el.id = "line-big";
  el.innerHTML = '<div id="line-big-map" class="map" aria-label="Big map of this line and its GPS tracks"></div><div class="line-big-fade" aria-hidden="true"></div>';
  document.body.append(el);
  document.body.classList.add("skimap-full", "linemap-full");
  document.documentElement.style.setProperty("--map-top", `${skiMapTop() + 8}px`);
  const map = topoMap("line-big-map", "wasatch-line-bigmap-v1");
  const { path, tracks } = lineTrackShapes(l);
  lineBig = { map, el, l, tracks, hidden: new Set(), drawn: new Map() }; // hidden: tracks switched off, by id
  skiLocateControl().addTo(map); // above + and −, as on the Ski Line Map
  if (path.length > 1) L.polyline(path, { color: TRACK_TRACE, weight: 3, opacity: 0.8, dashArray: "6 6", interactive: false }).addTo(map);
  L.circleMarker([l.lat, l.lon], { radius: 7, color: "#fff", weight: 2, fillColor: "#a3a5aa", fillOpacity: 1, interactive: false }).addTo(map);
  tracks.forEach(({ t, color }) => lineBig.drawn.set(t.id, L.polyline(t.coords, { color, weight: 4, opacity: 0.95 }).bindTooltip(escHtml(t.name), { sticky: true }).addTo(map)));
  const all = [...path, ...tracks.flatMap(({ t }) => t.coords)];
  map.fitBounds(L.latLngBounds(all.length ? all : [[l.lat, l.lon]]).pad(0.15), { maxZoom: 16, animate: false });
  // The line's name and facts, its tracks to switch on and off, and the ways out
  const info = L.control({ position: "bottomright" });
  info.onAdd = () => {
    const div = L.DomUtil.create("div", "line-big-info");
    L.DomEvent.disableClickPropagation(div);
    L.DomEvent.disableScrollPropagation(div);
    lineBigInfo(div, false);
    lineBig.info2d = div;
    return div;
  };
  info.addTo(map);
  history.pushState({ backOk: true, lineBig: true }, "", location.href); // the phone's Back closes it
}
// The big map's box, in 2D or 3D: the line's name, vertical, aspect and GPS tracks (each with a
// tick to show it or not, when there's more than one), then Expand in 3D or Back to 2D, and Back
// (to the line's page)
function lineBigInfo(div, in3d) {
  const { l, tracks, hidden } = lineBig, f = lineFacts(l);
  div.innerHTML = `<b>${escHtml(l.name)}</b><span>${escHtml(f.vert)}</span><span>${escHtml(f.aspect)}</span>
    ${tracks.length ? `<span class="muted">${tracks.length} GPS track${tracks.length === 1 ? "" : "s"}</span>` : ""}
    ${tracks.length > 1 ? `<div class="line-big-tracks">${tracks.map(({ t, color }) => `<label><input type="checkbox" data-track="${escHtml(t.id)}"${hidden.has(t.id) ? "" : " checked"}>
      <i style="background:${color}"></i>${escHtml(t.name)}</label>`).join("")}</div>` : ""}
    <div class="line-big-tools">${in3d ? '<button type="button" class="fav-btn" data-act="2d">Back to 2D</button>'
      : '<button type="button" class="fav-btn" data-act="3d">Expand in 3D</button>'}
    <button type="button" class="fav-btn" data-act="back">Back</button></div>`;
  div.onclick = e => {
    e.stopPropagation(); // not a map click
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "back") closeLineBigMap();
    if (act === "3d") lineBig3d(l, e.target);
    if (act === "2d") showSki3d(false);
  };
  div.querySelectorAll("[data-track]").forEach(box => box.onchange = () => {
    if (box.checked) lineBig.hidden.delete(box.dataset.track); else lineBig.hidden.add(box.dataset.track);
    lineBigTracksShown();
  });
}
// The tracks switched on, on the big map and in 3D, and their ticks in both boxes
function lineBigTracksShown() {
  const { map, drawn, hidden } = lineBig;
  drawn.forEach((line, id) => (hidden.has(id) ? line.remove() : line.addTo(map)));
  if (lineBig.info2d) lineBigInfo(lineBig.info2d, false);
  if (ski3d && ski3dCtx?.from === map) ski3d.getSource("ski-lines")?.setData(ski3dCtx.lines());
}
function closeLineBigMap() {
  if (!lineBig) return;
  showSki3d(false);
  skiStopLocating?.();
  lineBig.map.remove();
  lineBig.el.remove();
  lineBig = null;
  document.body.classList.remove("skimap-full", "linemap-full");
  if (history.state?.lineBig) history.back();
}
window.addEventListener("popstate", () => { if (lineBig && !history.state?.lineBig) closeLineBigMap(); });
// A 3D camera for a line on a Leaflet map: over the line and its tracks, looking straight at the
// slope (the way opposite to where it faces), tilted
// The 3D camera for a line: framed on its drawn down line only (never the whole GPS track, which
// may be the full loop up and around), looking at it the way that shows the most of it. Each way
// within 45° either side of straight uphill (bottom of the line to its top) is tried: the line's
// points (with their heights) are turned and tilted as the camera would see them, and the way where
// the line is drawn longest on screen wins, leaning well toward straight uphill (where the slope
// faces the camera and nothing hides it), so it turns only for a line that bends a lot. Without
// heights it looks opposite the line's aspect, as before; without a drawn line, at the start point.
// `reserve`: pixels on the right the line's panel will cover.
function line3dCamera(l, path, tracks, map, reserve = 0) {
  const PITCH = 62, rad = Math.PI / 180;
  const pts = path.length > 1 ? path.map(p => ({ lat: p[0] ?? p.lat, lon: p[1] ?? p.lng })) : [];
  // Heights in the path's order: the start point sits among the corners as skiPath puts it
  const at = Math.min(l.mainAt ?? 0, (l.route || []).length), cornerFt = (l.route || []).map(p => p.ft);
  const heights = [...cornerFt.slice(0, at), l.ft, ...cornerFt.slice(at)];
  const bearingOf = a => (a + 360) % 360;
  if (pts.length < 2) {
    return { center: [l.lon, l.lat], zoom: 14, bearing: l.aspect != null ? bearingOf(l.aspect + 180) : 0, pitch: PITCH };
  }
  // Ground metres east and north of the first point, and height in metres (null when not known)
  const lat0 = pts[0].lat, kx = 111320 * Math.cos(lat0 * rad), ky = 110540;
  const xyz = pts.map((p, i) => ({ e: (p.lon - pts[0].lon) * kx, n: (p.lat - lat0) * ky, h: heights[i] != null ? heights[i] * 0.3048 : null }));
  const known = xyz.filter(p => p.h != null);
  let uphill = l.aspect != null ? bearingOf(l.aspect + 180) : null;
  if (known.length >= 2) {
    const lo = known.reduce((a, p) => (p.h < a.h ? p : a)), hi = known.reduce((a, p) => (p.h > a.h ? p : a));
    if (hi.h - lo.h > 15) uphill = bearingOf(Math.atan2(hi.e - lo.e, hi.n - lo.n) / rad);
  }
  // Each point as the camera sees it, looking toward `bearing`: across the screen and up the screen
  const hMean = known.length ? known.reduce((a, p) => a + p.h, 0) / known.length : 0;
  const view = bearing => {
    const s = Math.sin(bearing * rad), c = Math.cos(bearing * rad);
    return xyz.map(p => {
      const across = p.e * c - p.n * s, ahead = p.e * s + p.n * c;
      return { x: across, y: ahead * Math.cos(PITCH * rad) + ((p.h ?? hMean) - hMean) * Math.sin(PITCH * rad) };
    });
  };
  const drawnLength = v => v.slice(1).reduce((a, p, i) => a + Math.hypot(p.x - v[i].x, p.y - v[i].y), 0);
  let bearing = uphill ?? 0;
  if (uphill != null && known.length >= 2) {
    let best = drawnLength(view(uphill)) * 1.15; // turning has to show clearly more of the line
    for (let d = -45; d <= 45; d += 5) {
      const score = drawnLength(view(uphill + d)) * (0.4 + 0.6 * Math.cos(d * rad));
      if (score > best) { best = score; bearing = bearingOf(uphill + d); }
    }
  }
  // Zoom so the line, as seen, fills about 60% of the width left of the panel and of the height
  const v = view(bearing), span = k => Math.max(30, Math.max(...v.map(p => p[k])) - Math.min(...v.map(p => p[k])));
  const size = map.getSize(), w = Math.max(200, size.x - reserve), hgt = Math.max(200, size.y);
  // MapLibre's metres per pixel at zoom z is 78271.517 × cos(latitude) / 2^z (512-pixel squares)
  const fit = Math.min(Math.log2(78271.517 * Math.cos(lat0 * rad) * w * 0.6 / span("x")),
    Math.log2(78271.517 * Math.cos(lat0 * rad) * hgt * 0.6 / span("y")));
  const b = L.latLngBounds(pts.map(p => [p.lat, p.lon])), c = b.getCenter();
  return { center: [c.lng, c.lat], zoom: Math.max(11, Math.min(15.5, fit)), bearing, pitch: PITCH };
}
const trackFeature = (coords, color) => ({ type: "Feature", properties: { color }, geometry: { type: "LineString", coordinates: coords.map(([la, lo]) => [lo, la]) } });
// Preview line, from a line's panel on the Ski Line Map: the 3D view on satellite pictures, facing
// the line, with its GPS tracks (as its page has them) drawn with the map's lines when it has any.
// The panel stays open on the right, over the 3D view, and the line is centred in the part left of
// it. Clicking anywhere on the 3D map (or 2D) goes back to the 2D map just as it was: the same place,
// zoom and layers, the panel still open.
function skiLine3d(l, button) {
  const line = loadSkiLines().find(x => x.id === l.id) ?? l;
  const { path, tracks } = lineTrackShapes(line);
  const lines = () => { const fc = ski3dLines(); fc.features.push(...tracks.map(({ t, color }) => trackFeature(t.coords, color))); return fc; };
  // Already in 3D (the panel opened there): fly to the line, facing it, on satellite pictures, with its tracks
  const reserve = () => matchMedia("(max-width: 700px)").matches ? 0 : Math.min(skiPanel?.offsetWidth ?? 0, skiMap.getSize().x / 2) + 20;
  if (ski3d && ski3dCtx?.from === skiMap) {
    if (ski3dCtx.main && !ski3dCtx.tilted) glSetTilted(true, false); // the flat smooth map tilts into 3D for it
    const cam = line3dCamera(line, path, tracks, skiMap, reserve());
    ski3dBase("Hi-res satellite");
    ski3dCtx.lines = lines;
    ski3d.getSource("ski-lines")?.setData(lines());
    ski3d.easeTo({ ...cam, padding: { top: 0, left: 0, bottom: 0, right: Math.min(skiPanel?.offsetWidth ?? 0, ski3d.getContainer().clientWidth / 2) + 20 }, duration: 1200 });
    return;
  }
  // On a phone the panel would cover the view, so it stays on the 2D map and a small box shows
  // instead: the line's name, vertical and aspect, Details (its page) and Open in 2D (back)
  const phone = matchMedia("(max-width: 700px)").matches;
  const was = { center: skiMap.getCenter(), zoom: skiMap.getZoom() };
  showSki3d(true, {
    button, base: "Hi-res satellite", camera: line3dCamera(line, path, tracks, skiMap, reserve()), keepPanel: true, lines, preview: was,
    panelOver: !phone,
    info: phone ? div => {
      const f = lineFacts(line);
      div.innerHTML = `<b>${escHtml(line.name)}</b><span>${escHtml(f.vert)}</span><span>${escHtml(f.aspect)}</span>
        <div class="line-big-tools"><a class="fav-btn" href="${skiLineHref(line)}">Details</a>
        <button type="button" class="fav-btn" data-act="2d">Open in 2D</button></div>`;
      div.querySelector('[data-act="2d"]').onclick = e => { e.stopPropagation(); showSki3d(false); };
    } : null,
  });
}
// The line in 3D on satellite pictures, looking straight at the slope (the way opposite to where it faces), tilted
function lineBig3d(l, button) {
  const { path, tracks } = lineTrackShapes(l);
  showSki3d(true, {
    from: lineBig.map, button, base: "Hi-res satellite", open: () => !!lineBig,
    camera: line3dCamera(l, path, tracks, lineBig.map),
    lines: () => ({ type: "FeatureCollection", features: [
      ...(path.length > 1 ? [{ type: "Feature", properties: { color: TRACK_TRACE }, geometry: { type: "LineString", coordinates: path.map(([la, lo]) => [lo, la]) } }] : []),
      ...tracks.filter(({ t }) => !lineBig?.hidden.has(t.id))
        .map(({ t, color }) => ({ type: "Feature", properties: { color }, geometry: { type: "LineString", coordinates: t.coords.map(([la, lo]) => [lo, la]) } })),
    ] }),
    // The same box in the bottom right corner, with Back to 2D
    info: div => lineBigInfo(div, true),
  });
}

// The same chart for any resort: `rows` is its GFS forecast from the current hour, `history` the
// model's record, `series` its models (modelSeries); `id` names the chart's elements, as in dailyChart.
// `avg` ({ snow, swe }, one value per row), when given, replaces the usual average of the models.
// Ski Lines also passes `pastDays` (how far back it reaches), `noRain` (no rain bars or labels) and
// `temps` (each day's high and low temperature drawn as lines) and `cloud` (each day's daytime
// cloud as two lines: all of it, and low and mid cloud only). Past days get a weather symbol, and
// cloud points, when `history` includes cloud cover and its layers.
function summaryChart({ id, rows, history, series, avg: given, pastDays, noRain = false, temps = false, cloud = false }) {
  if (!rows.length) return;
  const past = history.filter(r => r.time < rows[0].time); // everything before the current hour
  const avg = given ?? averageSnow(rows, series ?? modelSeries(rows));
  const ahead = avg.snow.map(v => v || 0), aheadSwe = avg.swe.map(v => v || 0);


  // Bucket every hour into its calendar day
  const days = new Map();
  const bucket = t => {
    const key = t.slice(0, 10);
    if (!days.has(key)) days.set(key, { fallen: 0, fallenSwe: 0, fallenRain: 0, rain: 0, day: 0, night: 0, daySwe: 0, nightSwe: 0, hi: null, lo: null });
    return days.get(key);
  };
  const tempInto = (b, temp) => {
    if (temp == null) return;
    b.hi = b.hi == null ? temp : Math.max(b.hi, temp);
    b.lo = b.lo == null ? temp : Math.min(b.lo, temp);
  };
  // Daylight low and mid cloud together, leaving out thin high cloud that lets the sun through.
  // The two layers are taken to overlap at random: 1 - (1 - low)(1 - mid).
  const lowMidInto = (b, r) => {
    if (r.isDay === 0 || r.isDay == null || r.cloudLow == null || r.cloudMid == null) return;
    b.lmSum = (b.lmSum || 0) + 100 * (1 - (1 - r.cloudLow / 100) * (1 - r.cloudMid / 100));
    b.lmHours = (b.lmHours || 0) + 1;
  };
  past.forEach(r => {
    const b = bucket(r.time);
    b.fallen += r.snow || 0; b.fallenSwe += r.swe || 0; b.fallenRain += r.rain || 0;
    tempInto(b, r.temp);
    lowMidInto(b, r);
    // Daylight cloud cover in the record, for a past day's weather symbol (when it was asked for)
    if (r.isDay && r.cloud != null) { b.cloudSum = (b.cloudSum || 0) + r.cloud; b.cloudHours = (b.cloudHours || 0) + 1; }
  });
  // Cloud cover as in the daily forecast: the models' average, the GFS alone until they load
  const drawn = (avg.series ?? []).filter(s => !s.snowOnly);
  const cloudAvg = drawn.length > 1 ? averageAcross(drawn, "cloud") : [];
  rows.forEach((r, i) => {
    const b = bucket(r.time), part = r.isDay ? "day" : "night";
    b[part] += ahead[i];
    b[part + "Swe"] += aheadSwe[i]; // snow water, so each part's snow-to-water ratio can be worked out
    b.rain += (given?.rain ? given.rain[i] : r.rain) || 0; // the GFS rain, as on the SWE chart, unless `avg` has its own
    tempInto(b, r.temp);
    lowMidInto(b, r); // the GFS layers
    // Daylight cloud cover, for the day's weather symbol (dayWeather), as in the daily forecast
    const cloud = cloudAvg[i] ?? r.cloud;
    if (r.isDay !== 0 && cloud != null) { b.cloudSum = (b.cloudSum || 0) + cloud; b.cloudHours = (b.cloudHours || 0) + 1; }
  });
  // Snow-to-water ratio of the forecast snow in one part of a day: total snow over total snow
  // water, which weights each hour by how much fell. Null if there is no snow.
  const ratioOf = (k, part) => {
    const d = days.get(k);
    return d[part] > 0.005 && d[part + "Swe"] > 0 ? d[part] / d[part + "Swe"] : null;
  };

  dailyChart({
    id,
    days,
    today: rows[0].time.slice(0, 10),
    hasPast: past.length > 0,
    pastDays,
    fallen: d => d.fallen,
    toCome: d => d.day + d.night,
    fallenSwe: d => d.fallenSwe,
    toComeSwe: d => d.daySwe + d.nightSwe,
    ...(noRain ? {} : { fallenRain: d => d.fallenRain, toComeRain: d => d.rain, showRain: true }),
    temps: temps ? { high: k => days.get(k).hi, low: k => days.get(k).lo } : null,
    cloud: cloud ? {
      all: k => { const d = days.get(k); return d.cloudHours ? d.cloudSum / d.cloudHours : null; }, // as for the weather symbol
      lowMid: k => { const d = days.get(k); return d.lmHours ? d.lmSum / d.lmHours : null; },
    } : null,
    fmt: r1,
    min: 0.05, // any day that shows 0.1" or more
    splitBelow: SNOW_LULL_IN, // a light day between two snowier stretches splits them into two storms
    // The daily forecast's weather symbol under each day's date; past days have one only when the
    // record includes cloud cover (Ski Lines asks for it)
    dayIcon: k => {
      const d = days.get(k);
      if (!d.cloudHours && !(d.day + d.night > 0)) return "";
      return dayWeather(d.fallen + d.day + d.night, d.fallenRain + d.rain, d.cloudHours ? d.cloudSum / d.cloudHours : null)[0];
    },
    yTitle: noRain ? "inches of snow" : "inches of snow/rain",
    grace: noRain ? "15%" : "30%", // room for a rain label above the snow label
    datasets: keys => [
      { label: "Already fallen (model estimate)", data: keys.map(k => days.get(k).fallen), backgroundColor: "#9a9ca1" },
      // Forecast bars are coloured by snow-to-water ratio, the same scale as the snow ratio chart.
      // The night part sits on top with a hairline under it and moons drawn over it (nightMoons).
      { label: "Forecast, daytime", data: keys.map(k => days.get(k).day), ratio: keys.map(k => ratioOf(k, "day")),
        backgroundColor: keys.map(k => ratioColor(ratioOf(k, "day"))) },
      { label: "Forecast, night", data: keys.map(k => days.get(k).night), ratio: keys.map(k => ratioOf(k, "night")),
        backgroundColor: keys.map(k => ratioColor(ratioOf(k, "night"))), isNight: true,
        borderColor: "#1d1e21", borderWidth: { top: 0, right: 0, bottom: 1, left: 0 }, borderSkipped: false },
      // Rain, in inches of water, stacked on top of the snow in the SWE chart's rain colours.
      // `isRain` keeps it out of the day's snow total (see barTotals).
      ...(noRain ? [] : [
        { label: "Rain, already fallen (model estimate)", data: keys.map(k => days.get(k).fallenRain),
          backgroundColor: WATER_COLORS.rainPast, isRain: true },
        { label: "Rain, forecast", data: keys.map(k => days.get(k).rain), backgroundColor: WATER_COLORS.rain, isRain: true },
      ]),
    ],
    tooltipLabel: ctx => {
      if (ctx.dataset.isRain) return `${ctx.dataset.label}: ${r2(ctx.parsed.y)}" of water`;
      const ratio = ctx.dataset.ratio?.[ctx.dataIndex];
      return `${ctx.dataset.label}: ${r1(ctx.parsed.y)}"` + (ratio != null ? ` (${ratioText(ratio)} snow to water)` : "");
    },
    plugins: [nightMoons],
  });
}

// The same chart for liquid: each day's rain and snow water (SWE), which together are all the
// precipitation that fell. Past days are the model's estimate; forecast rain is the GFS and
// forecast snow water is the model average, the figure behind the snow tiles.
const WATER_COLORS = { rainPast: "#5b7f74", swePast: "#9a9ca1", rain: "#5fd3a3", swe: "#9fd8ff" };
function renderWater() {
  const rows = allRows;
  if (!rows.length) return;
  const past = snowHistory.filter(r => r.time < rows[0].time);
  const aheadSwe = averageSnow(rows).swe.map(v => v || 0);

  const days = new Map();
  const bucket = t => {
    const key = t.slice(0, 10);
    if (!days.has(key)) days.set(key, { rainPast: 0, swePast: 0, rain: 0, swe: 0 });
    return days.get(key);
  };
  past.forEach(r => { const b = bucket(r.time); b.rainPast += r.rain || 0; b.swePast += r.swe || 0; });
  rows.forEach((r, i) => { const b = bucket(r.time); b.rain += r.rain || 0; b.swe += aheadSwe[i]; });

  const part = (key, label) => keys => ({ label, data: keys.map(k => days.get(k)[key]), backgroundColor: WATER_COLORS[key] });
  dailyChart({
    id: "water",
    days,
    today: rows[0].time.slice(0, 10),
    hasPast: past.length > 0,
    fallen: d => d.rainPast + d.swePast,
    toCome: d => d.rain + d.swe,
    fallenRain: d => d.rainPast,
    toComeRain: d => d.rain,
    greenWhenRainy: true,
    fmt: r2,
    min: 0.01,
    yTitle: "inches of water",
    datasets: keys => [
      part("rainPast", "Rain, already fallen (model estimate)")(keys),
      part("swePast", "Snow water, already fallen (model estimate)")(keys),
      part("rain", "Rain, forecast")(keys),
      part("swe", "Snow water (SWE), forecast")(keys),
    ],
    tooltipLabel: ctx => `${ctx.dataset.label}: ${r2(ctx.parsed.y)}"`,
  });
}

// ---------- Daily forecast (a strip of days, and one day's hours underneath) ----------
// Colours shared with the rest of the page: temperature above and below freezing, snow water,
// rain, and the wind and gust lines.
const TEMP_WARM = "#ff7a5c", TEMP_COLD = "#7aa8ff";
const PRECIP_COLORS = { snow: "#9fd8ff", rain: "#5fd3a3", none: "#9a9ca1" };
const WIND_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" ' +
  'stroke-linejoin="round" aria-hidden="true"><path d="M9.59 4.59A2 2 0 1 1 11 8H2m10.59 11.41A2 2 0 1 0 14 16H2m15.73-8.27A2.5 2.5 0 1 1 19.5 12H2"/></svg>';
const WINDY_MPH = 15; // a day's strongest wind must reach this to get the wind symbol

// The measures the hour-by-hour chart can show; the first is the one it opens on
const HOURLY_PARAMS = [
  { id: "precip", label: "Precip chance" },
  { id: "cloud", label: "Cloud cover" },
  { id: "temp", label: "Temperature" },
  { id: "feels", label: "Feels like" },
  { id: "wind", label: "Wind & gusts" },
  { id: "ratio", label: "Snow density" },
];
let dailyDay = null;      // "YYYY-MM-DD" of the day whose hours are showing
let dailyParam = HOURLY_PARAMS[0].id;
let dailyHours = [];      // every forecast hour with the model averages attached

// Writes each value above its bar (first dataset only). `fmt` gets the value and its position;
// values under `min` get no label. Where the bars are too narrow for every label to fit (a
// phone), only every second or third bar is labelled.
const valueLabels = (fmt, min) => ({
  id: "valueLabels",
  afterDatasetsDraw(chart) {
    const bars = chart.getDatasetMeta(0).data;
    if (!bars.length) return;
    const g = chart.ctx;
    g.save();
    g.font = "600 10px " + Chart.defaults.font.family;
    g.textAlign = "center";
    g.textBaseline = "bottom";
    g.fillStyle = "#d2d3d6";
    const values = chart.data.datasets[0].data;
    // `fmt` may return several lines (top line first); they are stacked upward from the bar
    const linesFor = (v, i) => (v != null && v >= min ? [].concat(fmt(v, i)) : []);
    const widest = Math.max(...values.map((v, i) => Math.max(0, ...linesFor(v, i).map(t => g.measureText(t).width))));
    const spacing = bars.length > 1 ? Math.abs(bars[1].x - bars[0].x) : Infinity;
    const every = Math.max(1, Math.ceil((widest + 3) / spacing));
    bars.forEach((el, i) => {
      if (i % every !== 0) return;
      const lines = linesFor(values[i], i);
      lines.forEach((t, n) => g.fillText(t, el.x, Math.min(el.y, el.base) - 3 - (lines.length - 1 - n) * 12));
    });
    g.restore();
  },
});

// Dims the first `count` hours of a chart (the ones that have already passed) by laying a
// see-through panel over them, bars and labels included, and draws a dashed "Now" line where
// the forecast takes over. It goes last in a chart's plugin list so it covers the value labels.
// `above` is how far over the top of the plot the panel reaches: 30 px on the hourly chart,
// whose labels sit above its bars, and 0 on charts that have a legend there instead.
const pastShade = (count, above = 30, label = "EARLIER TODAY") => ({
  id: "pastShade",
  afterDatasetsDraw(chart) {
    const { ctx: g, chartArea: area, scales: { x } } = chart;
    const total = chart.data.labels.length;
    const edge = count >= total ? area.right : (x.getPixelForValue(count - 1) + x.getPixelForValue(count)) / 2;
    const top = area.top - above;
    g.save();
    g.fillStyle = "rgba(29, 30, 33, 0.62)"; // the card colour, so what is underneath fades toward it (was rgba(22, 33, 47) in the blue-slate look)
    g.fillRect(area.left, top, edge - area.left, area.bottom - top);
    g.strokeStyle = "#ececed";
    g.lineWidth = 1;
    g.setLineDash([4, 3]);
    g.beginPath();
    g.moveTo(edge, top);
    g.lineTo(edge, area.bottom);
    g.stroke();
    g.setLineDash([]);
    g.font = "600 10px " + Chart.defaults.font.family;
    g.textBaseline = "top";
    g.fillStyle = "#ececed";
    if (count < total) { g.textAlign = "left"; g.fillText("NOW", edge + 4, top + 2); }
    if (edge - area.left > 90) { g.textAlign = "right"; g.fillStyle = "#9a9ca1"; g.fillText(label, edge - 5, top + 1); }
    g.restore();
  },
});

// A colour part of the way from one "#rrggbb" to another (t from 0 to 1)
const mixHex = (from, to, t) => {
  const part = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const k = Math.min(1, Math.max(0, t));
  return "#" + [0, 1, 2].map(i => Math.round(part(from, i) + (part(to, i) - part(from, i)) * k).toString(16).padStart(2, "0")).join("");
};

// A day's weather symbol and words, from its snow and rain (inches) and its daylight cloud cover
// (%). Shared by the daily forecast and the Snow Summaries, so a day gets the same symbol in both.
function dayWeather(snow, rain, cloud) {
  return snow >= 6 ? ["❄️", "Heavy snow"] :
    snow >= 0.3 ? ["🌨️", "Snow"] :
    rain >= 0.1 ? ["🌧️", "Rain"] :
    cloud == null ? ["", ""] :
    cloud < 25 ? ["☀️", "Sunny"] :
    cloud < 60 ? ["⛅", "Partly cloudy"] : ["☁️", "Cloudy"];
}

function renderDailyForecast() {
  const rows = allRows;
  if (!rows.length) return;
  // Today's hours that have already gone, then the forecast, so today shows all 24 hours
  const earlier = rows.earlier || [];
  const full = [...earlier, ...rows];
  // The same model averages as the snow tiles and the cloud chart; the GFS alone until they load
  const series = modelSeries(full);
  const avg = averageSnow(full, series);
  const many = series.length > 1;
  const cloudAvg = many ? averageAcross(series, "cloud") : [];
  const popAvg = many ? averageAcross(series, "pop", 1) : [];
  dailyHours = full.map((r, i) => ({
    ...r,
    past: i < earlier.length, // already happened: the model's record, not a forecast
    snowAvg: avg.snow[i] ?? 0,
    sweAvg: avg.swe[i] ?? 0,
    cloudAvg: cloudAvg[i] ?? r.cloud,
    pop: popAvg[i] ?? null,
  }));

  const days = new Map();
  for (const h of dailyHours) {
    const key = h.time.slice(0, 10);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(h);
  }
  if (!days.has(dailyDay)) dailyDay = days.keys().next().value;
  const total = (hrs, pick) => hrs.reduce((a, h) => a + (pick(h) || 0), 0);

  document.getElementById("daily-days").innerHTML = [...days].map(([key, hrs]) => {
    const date = new Date(key + "T12:00");
    const temps = hrs.map(h => h.temp).filter(v => v != null);
    const hi = Math.max(...temps), lo = Math.min(...temps);
    const snow = total(hrs, h => h.snowAvg), rain = total(hrs, h => h.rain);
    // Sky from the daylight hours, since that is when it matters for skiing
    const light = hrs.filter(h => h.isDay !== 0);
    const sky = light.length ? light : hrs;
    const cloud = total(sky, h => h.cloudAvg) / sky.length;
    const [symbol, words] = dayWeather(snow, rain, cloud);
    // Wind symbol on windy days, in the wind rose's colour for the day's strongest wind
    const peak = Math.max(...hrs.map(h => h.wind ?? 0)), gust = Math.max(...hrs.map(h => h.gust ?? 0));
    const windColor = SPEED_BINS[peak >= 30 ? 3 : peak >= 20 ? 2 : 1].color;
    const wind = peak >= WINDY_MPH
      ? `<span class="wind" style="color:${windColor}" title="Windy: up to ${r0(peak)} mph, gusts ${r0(gust)}">${WIND_ICON}</span>`
      : '<span class="wind"></span>';
    const tip = `${date.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}: ${words}` +
      (snow >= 0.05 ? `, ${r1(snow)}" of snow` : "") + `, wind up to ${r0(peak)} mph`;
    return `
    <button type="button" class="day${key === dailyDay ? " active" : ""}" data-day="${key}" aria-pressed="${key === dailyDay}" title="${tip}">
      <span class="dow">${date.toLocaleDateString([], { weekday: "short" })}</span>
      <span class="dom">${date.getDate()}</span>
      <span class="wx" aria-label="${words}">${symbol}</span>
      <span class="hi ${hi > 32 ? "warm" : "cold"}">${r0(hi)}°</span>
      <span class="lo ${lo > 32 ? "warm" : "cold"}">${r0(lo)}°</span>
      ${wind}
    </button>`;
  }).join("");

  document.getElementById("daily-tabs").innerHTML = HOURLY_PARAMS.map(p =>
    `<button type="button" class="range-btn${p.id === dailyParam ? " active" : ""}" data-param="${p.id}"
      aria-pressed="${p.id === dailyParam}">${p.label}</button>`).join("");

  // One click handler per strip: pick the day or the measure, mark it, redraw the hours
  const choose = (boxId, attr, set) => {
    const box = document.getElementById(boxId);
    box.onclick = e => {
      const btn = e.target.closest(`[data-${attr}]`);
      if (!btn) return;
      set(btn.dataset[attr]);
      box.querySelectorAll(`[data-${attr}]`).forEach(b => {
        b.classList.toggle("active", b === btn);
        b.setAttribute("aria-pressed", b === btn);
      });
      drawHourly();
    };
  };
  choose("daily-days", "day", v => { dailyDay = v; });
  choose("daily-tabs", "param", v => { dailyParam = v; });
  drawHourly();
}

// The chosen day's hours for the chosen measure, with a key underneath that explains the colours
function drawHourly() {
  const hrs = dailyHours.filter(h => h.time.slice(0, 10) === dailyDay);
  if (!hrs.length) return;
  const labels = hrs.map(h => h.time);
  const options = (y, unit) => {
    const o = baseOptions({ y }, 3); // an axis label every 3 hours, fewer on a narrow screen
    o.plugins.legend.display = false;
    o.plugins.tooltip.callbacks.label = ctx => `${ctx.dataset.label}: ${r0(ctx.parsed.y)}${unit}`;
    return o;
  };
  const box = color => `<i class="box" style="background:${color}"></i>`;
  let config, key;

  if (dailyParam === "precip") {
    // Bar height is the chance of any precipitation; the colour says what it would fall as
    const kind = h => (h.sweAvg > 0.001 && h.sweAvg >= (h.rain || 0) ? "snow" : (h.rain || 0) > 0.001 ? "rain" : "none");
    const o = options({ min: 0, max: 100, title: { display: true, text: "chance of precipitation (%)" } }, "%");
    o.layout = { padding: { top: 14 } }; // room for the label above a 100% bar
    o.plugins.tooltip.callbacks.label = ctx => {
      const h = hrs[ctx.dataIndex];
      const lines = [`Chance of precipitation: ${r0(ctx.parsed.y)}%`];
      if (h.snowAvg >= 0.05) lines.push(`Snow: ${r1(h.snowAvg)}" (${r2(h.sweAvg)}" water)`);
      if ((h.rain || 0) >= 0.005) lines.push(`Rain: ${r2(h.rain)}"`);
      return lines;
    };
    config = {
      type: "bar",
      data: { labels, datasets: [{ label: "Chance of precipitation", data: hrs.map(h => h.pop),
        backgroundColor: hrs.map(h => PRECIP_COLORS[kind(h)]) }] },
      options: o,
      plugins: [valueLabels(v => `${r0(v)}%`, 10)],
    };
    key = `<span>${box(PRECIP_COLORS.snow)}Would fall as snow</span><span>${box(PRECIP_COLORS.rain)}Would fall as rain</span>` +
      `<span>${box(PRECIP_COLORS.none)}Chance only, no amount forecast</span>`;
  } else if (dailyParam === "ratio") {
    // Snow density as a snow-to-water ratio, for the hours when the model average has snow:
    // inches of snow per inch of water, so a taller bar is lighter snow. Same colours as the
    // Snow Summary and the Snow-to-Water Ratio chart.
    const ratios = hrs.map(h => (h.sweAvg > 0.001 && h.snowAvg > 0 ? h.snowAvg / h.sweAvg : null));
    const o = options({ beginAtZero: true, suggestedMax: 20, title: { display: true, text: "inches of snow per inch of water" } }, "");
    o.layout = { padding: { top: 14 } };
    o.plugins.tooltip.callbacks.label = ctx => {
      const h = hrs[ctx.dataIndex];
      return [`Snow to water: ${ratioText(ctx.parsed.y)}`, `${r2(h.snowAvg)}" of snow from ${r2(h.sweAvg)}" of water`];
    };
    config = {
      type: "bar",
      data: { labels, datasets: [{ label: "Snow-to-water ratio", data: ratios, backgroundColor: ratios.map(ratioColor) }] },
      options: o,
      plugins: [valueLabels(v => r1(v), 0)],
    };
    key = `<span>${box(ratioColor(RATIO_LIGHT))}Light, ${RATIO_LIGHT} to 1 or more</span>` +
      `<span>${box(ratioColor(RATIO_HEAVY))}Average, ${RATIO_HEAVY} to ${RATIO_LIGHT} to 1</span>` +
      `<span>${box(ratioColor(0))}Heavy, under ${RATIO_HEAVY} to 1</span>` +
      (ratios.some(v => v != null) ? "" : "<span>No snow forecast for this day</span>");
  } else if (dailyParam === "cloud") {
    // Each bar takes the colour the cloud line has at that height: blue when clear, grey when cloudy
    const o = options({ min: 0, max: 100, title: { display: true, text: "cloud cover (%)" } }, "%");
    o.layout = { padding: { top: 14 } };
    config = {
      type: "bar",
      data: { labels, datasets: [{ label: "Cloud cover", data: hrs.map(h => h.cloudAvg),
        backgroundColor: hrs.map(h => mixHex(SKY_CLEAR, SKY_OVERCAST, (h.cloudAvg ?? 0) / 100)) }] },
      options: o,
      plugins: [dayNightBands(hrs.map(h => h.isDay)), valueLabels(v => `${r0(v)}%`, 1)],
    };
    key = `<span><i class="box" style="width:34px;background:linear-gradient(90deg, ${SKY_CLEAR}, ${SKY_OVERCAST})"></i>` +
      "Model average: blue when clear, grey when cloudy</span>" +
      `<span>${box("rgba(255, 226, 120, 0.35)")}Day</span><span>${box("#0f1012")}Night</span>`;
  } else if (dailyParam === "temp" || dailyParam === "feels") {
    // Bars rise from the bottom of the chart (not from zero), red above freezing and blue at or below
    const name = dailyParam === "temp" ? "Temperature" : "Feels like";
    const vals = hrs.map(h => h[dailyParam]);
    const seen = vals.filter(v => v != null);
    const floor = Math.floor((Math.min(...seen, 32) - 6) / 5) * 5;
    const o = options({ min: floor, suggestedMax: Math.max(...seen, 32) + 4, title: { display: true, text: "°F" } }, "°F");
    o.layout = { padding: { top: 14 } };
    o.plugins.tooltip.filter = item => item.dataset.label !== "Freezing";
    config = {
      type: "bar",
      data: { labels, datasets: [
        { label: name, data: vals, base: floor, backgroundColor: vals.map(v => (v != null && v <= 32 ? TEMP_COLD : TEMP_WARM)) },
        { type: "line", label: "Freezing", data: hrs.map(() => 32), borderColor: "rgba(201,212,226,0.6)", borderWidth: 1,
          borderDash: [4, 3], pointRadius: 0 },
      ] },
      options: o,
      plugins: [valueLabels(v => `${r0(v)}°`, -Infinity)],
    };
    key = `<span>${box(TEMP_WARM)}Above freezing</span><span>${box(TEMP_COLD)}At or below freezing</span>` +
      '<span><svg viewBox="0 0 34 10" aria-hidden="true"><line x1="0" y1="5" x2="34" y2="5" stroke-width="1" stroke-dasharray="4 3"/></svg>32°F</span>';
  } else {
    // One bar per hour: the wind speed in the wind rose colours, with the gust rising above it in
    // faint pink at the same width (the pink part is the gust minus the wind, stacked on top)
    const binColor = mph => SPEED_BINS[SPEED_BINS.findIndex(s => (mph ?? 0) < s.max)].color;
    const o = options({ stacked: true, beginAtZero: true, grace: "22%", title: { display: true, text: "mph" } }, " mph");
    o.scales.x.stacked = true;
    o.layout = { padding: { top: 6 } };
    o.plugins.tooltip.callbacks.label = ctx =>
      `${ctx.dataset.label}: ${r0(ctx.dataset.label === "Gusts" ? hrs[ctx.dataIndex].gust : ctx.parsed.y)} mph`;
    o.plugins.tooltip.callbacks.afterBody = items =>
      (items.length && hrs[items[0].dataIndex].dir != null
        ? `From ${compass(hrs[items[0].dataIndex].dir)} (${r0(hrs[items[0].dataIndex].dir)}°)` : "");
    // An arrow for where the wind is blowing toward (as elsewhere on the page) and the compass
    // point it comes from, e.g. "↗ SW"
    const TOWARD = ["↓", "↙", "←", "↖", "↑", "↗", "→", "↘"]; // indexed by where it comes from: N, NE, E, …
    const direction = deg => (deg == null ? "" : `${TOWARD[Math.round(deg / 45) % 8]} ${compass(deg)}`);
    config = {
      type: "bar",
      data: { labels, datasets: [
        // Listed first so the labels sit on top of it; `order` stacks it above the wind
        { label: "Gusts", data: hrs.map(h => Math.max(0, (h.gust ?? 0) - (h.wind ?? 0))), backgroundColor: "rgba(255, 107, 139, 0.35)",
          borderColor: "#ff6b8b", borderWidth: { top: 2, right: 0, bottom: 0, left: 0 }, order: 2 },
        { label: "Wind", data: hrs.map(h => h.wind), backgroundColor: hrs.map(h => binColor(h.wind)), order: 1 },
      ] },
      options: o,
      // Above each bar: the direction, then the wind with the gust in brackets, e.g. "17 (31)"
      plugins: [valueLabels((v, i) => [direction(hrs[i].dir), `${r0(hrs[i].wind)} (${r0(hrs[i].gust)})`].filter(Boolean), -Infinity)],
    };
    key = SPEED_BINS.map(s => `<span>${box(s.color)}Wind ${s.label.toLowerCase()}</span>`).join("") +
      `<span>${box("rgba(255, 107, 139, 0.45)")}Gust (the number in brackets)</span>` +
      "<span>Direction: where the wind comes from; the arrow shows where it is blowing toward</span>";
  }
  // Today: dim the hours that have already passed and mark where "now" is
  const gone = hrs.filter(h => h.past).length;
  if (gone) {
    config.plugins = [...(config.plugins || []), pastShade(gone)];
    config.options.layout = { padding: { top: 32 } }; // room for the "Now" caption above the labels
    config.options.plugins.tooltip.callbacks.footer = items =>
      (items.length && hrs[items[0].dataIndex].past ? "Already passed (the model's record)" : "");
    key += `<span>${box("rgba(154, 156, 161, 0.35)")}Dimmed: hours already passed (the model's record)</span>`;
  }
  makeChart("chart-hourly", config);
  document.getElementById("hourly-key").innerHTML = key;
  setSource("chart-hourly", HOURLY_SOURCES[dailyParam]);
}

// ---------- "Models:" line in the bottom right corner of each chart ----------
// What each chart's numbers are based on. Keep in step with the charts themselves.
const SNOW_MODELS = "GFS + HRRR, NBM, NAM";
const ALL_MODELS = "GFS + HRRR, NBM, NAM, ECMWF AI";
const STATION_SOURCE = "Source: station measurements, not a model";
const CHART_SOURCES = {
  "chart-summary": `Models: forecast is the average of ${SNOW_MODELS} · already fallen is the GFS + HRRR record`,
  "chart-water": `Models: forecast is the average of ${SNOW_MODELS} · already fallen is the GFS + HRRR record`,
  "chart-temp": `Models: average of ${ALL_MODELS}`,
  "chart-wind": `Models: wind is the average of ${ALL_MODELS} · gusts and direction from GFS + HRRR`,
  "chart-density": "Model: GFS + HRRR temperatures (Kuchera ratio)",
  "chart-snow-level": "Model: GFS + HRRR freezing level",
  "chart-cloud-models": `Models: ${ALL_MODELS}`,
  "chart-temp-models": `Models: ${ALL_MODELS}`,
  "chart-wind-models": `Models: ${ALL_MODELS}`,
  "chart-st-wind": STATION_SOURCE,
  "chart-st-rose": STATION_SOURCE,
  "chart-st-temp": STATION_SOURCE,
};
// The Daily Forecast chart changes with the measure picked
const HOURLY_SOURCES = {
  precip: `Models: chance from NBM (GFS after day 11) · snow or rain from the average of ${SNOW_MODELS}`,
  cloud: `Models: average of ${ALL_MODELS}`,
  temp: `Models: average of ${ALL_MODELS}`,
  feels: "Model: GFS + HRRR",
  wind: `Models: wind is the average of ${ALL_MODELS} · gusts and direction from GFS + HRRR`,
  ratio: `Models: snow from the average of ${SNOW_MODELS} · ratio from GFS + HRRR temperatures (Kuchera)`,
};
// Writes `text` as the small line at the bottom right of the card that holds the chart
function setSource(canvasId, text) {
  // A chart's own part of a ski line's combined card counts as its card (see setupLinePage)
  const card = document.getElementById(canvasId)?.closest(".line-section, .card");
  if (!card) return;
  let line = card.querySelector(":scope > .source");
  if (!line) {
    line = document.createElement("p");
    line.className = "source";
    card.appendChild(line);
  }
  line.textContent = text || "";
}
Object.entries(CHART_SOURCES).forEach(([id, text]) => setSource(id, text));

// ---------- Charts ----------
Chart.defaults.color = "#a3a5aa"; // --muted in style.css
Chart.defaults.borderColor = "rgba(163,165,170,0.15)";
Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;

// On a touch screen there is no "mouse out", so a tapped point's info box would stay up for good.
// This clears it a few seconds after the last touch, on every chart. Devices with a mouse are
// left alone: there the box follows the pointer and goes when it leaves.
const TOUCH_TIP_MS = 4000;
if (window.matchMedia("(hover: none)").matches) {
  Chart.register({
    id: "touchTipTimeout",
    afterEvent(chart) {
      clearTimeout(chart.$tipTimer);
      chart.$tipTimer = setTimeout(() => {
        if (!chart.ctx) return; // the chart was redrawn in the meantime
        chart.setActiveElements([]);
        chart.tooltip?.setActiveElements([], { x: 0, y: 0 });
        chart.update("none");
      }, TOUCH_TIP_MS);
    },
    beforeDestroy(chart) { clearTimeout(chart.$tipTimer); },
  });
}

let tickEvery = 24; // hours between x-axis labels; set in renderCharts() from the time range

// `step` is the wanted gap between axis labels in hours; left out, it follows the time range
// the tiles have set (tickEvery).
function baseOptions(extra = {}, step = null) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { labels: { boxWidth: 12 } },
      tooltip: { callbacks: { title: items => new Date(items[0].label).toLocaleString([], { weekday: "long", hour: "numeric" }) } },
    },
    scales: {
      x: {
        ticks: {
          autoSkip: false, maxRotation: 0,
          // Only label midnight on the 16-day axis so it stays readable; shorter ranges get more labels
          callback(val) {
            // One point per hour, so the room per hour is the axis width over the number of points
            return axisLabel(this.getLabelForValue(val), step ?? tickEvery, this.width / Math.max(1, this.ticks.length));
          },
          font: { size: 11 },
        },
        grid: { color: ctx => (ctx.tick && ctx.tick.label ? "rgba(139,155,176,0.25)" : "transparent") },
      },
      ...extra,
    },
  };
}

function makeChart(id, config) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(document.getElementById(id), config);
}

// Small arrow image used to show wind direction
function arrowImage() {
  const c = document.createElement("canvas");
  c.width = c.height = 18;
  const g = c.getContext("2d");
  g.fillStyle = "#ececed";
  g.beginPath();
  g.moveTo(9, 1); g.lineTo(15, 13); g.lineTo(9, 10); g.lineTo(3, 13); g.closePath();
  g.fill();
  return c;
}

// One entry per model for the comparison charts. Until the multi-model data arrives
// (or if it fails), this is just the GFS forecast the rest of the page uses.
// `rows` is the processed GFS forecast for location number `li` in locations.json.
function modelSeries(rows, li = 0, data = modelData) {
  if (!data?.[li]) {
    return [{ ...MODELS[0], swe: rows.map(r => r.swe), snow: rows.map(r => r.snow), cloud: rows.map(r => r.cloud),
      pop: rows.map(() => null), temp: rows.map(r => r.tempGfs ?? r.temp), wind: rows.map(r => r.windGfs ?? r.wind) }];
  }
  const h = data[li].hourly;
  const at = new Map(h.time.map((t, i) => [t, i]));
  const pick = (arr, r) => { const i = at.get(r.time); return arr && i != null ? arr[i] : null; };
  const none = rows.map(() => null);
  return MODELS.map(m => {
    const water = h[`snowfall_water_equivalent_${m.id}`], cloud = h[`cloud_cover_${m.id}`];
    // Each model's own snow water (SWE), which Open-Meteo gives directly: its precipitation minus
    // its rain. (Its snowfall can't be used: each model makes it at its own ratio, the NBM's about
    // 12 to 1, the NAM's 7 to 1.) The same Kuchera ratio then turns every model's water into snow,
    // so the lines differ only in precipitation. The GFS line uses the page's own figures, worked
    // out the same way, so it matches the tiles.
    const isMain = m.id === MODELS[0].id;
    // The GFS and NBM are blended with their older runs where those have been added (addOlderRuns)
    const lag = data[li].lagged?.[m.id];
    let swe = isMain ? rows.map(r => r.swe) : rows.map(r => pick(water, r));
    if (lag) swe = swe.map((w, i) => blendRuns(w, lag, rows[i].time));
    return {
      ...m,
      swe,
      snow: isMain && !lag ? rows.map(r => r.snow) : swe.map((w, i) => (w == null ? null : w * rows[i].kuchera)),
      cloud: m.snowOnly ? none : rows.map(r => pick(cloud, r)), // a snow-only model is on no other chart
      pop: m.snowOnly ? none : rows.map(r => pick(h[`precipitation_probability_${m.id}`], r)), // chance of precipitation, %
      // Temperature and wind for the Spaghettis charts; the GFS line uses the page's own values
      temp: isMain ? rows.map(r => r.tempGfs ?? r.temp) : m.snowOnly ? none : rows.map(r => pick(h[`temperature_2m_${m.id}`], r)),
      wind: isMain ? rows.map(r => r.windGfs ?? r.wind) : m.snowOnly ? none : rows.map(r => pick(h[`wind_speed_10m_${m.id}`], r)),
    };
  });
}

// Running total; stops (null) where a model's forecast ends
function cumulative(vals) {
  let acc = 0;
  return vals.map(v => (v == null ? null : (acc += v)));
}

// Hour-by-hour mean of the models that have data, while at least `min` of them still do
function averageAcross(series, key, min = 2) {
  return series[0][key].map((_, i) => {
    const v = series.map(s => s[key][i]).filter(x => x != null);
    return v.length >= min ? v.reduce((a, b) => a + b, 0) / v.length : null;
  });
}

// ---------- Wind roses ----------
const SPEED_BINS = [
  { label: "Under 10 mph", max: 10, color: "#fde3c8" },
  { label: "10–20 mph", max: 20, color: "#f8a55f" },
  { label: "20–30 mph", max: 30, color: "#e8590c" },
  { label: "30+ mph", max: Infinity, color: "#a8201a" },
];

// Wind drifting potential: an index of how readily the wind can move snow, hour by hour, counted
// on the aspect the wind blows toward. It is the product of two things, each from 0 to 1:
//
//   wind strength   Nothing below a threshold speed, then rising with the 4th power of wind speed
//                   to 1 at DRIFT.full. Blowing-snow transport measured on open ground grows as
//                   about u^4 (Tabler et al. 1990; Pomeroy & Gray), and lee-slope deposition
//                   behind a ridge as about u^3 (Föhn 1980). The threshold depends on the snow:
//                   about 10 mph while it is snowing (falling and fresh snow moves easily; CAIC,
//                   Liston et al. 2007), 17 mph for settled dry snow and 22 mph for wet snow
//                   (Li & Pomeroy 1997, 7.7 and 9.9 m/s at 10 m).
//   snow supply     How much loose snow is lying about to be moved. Every hour's snowfall joins a
//                   pool of loose snow. The pool shrinks as the snow ages and bonds (the drifting
//                   threshold rises with time since snowfall: Schmidt 1980; Li & Pomeroy 1997),
//                   shrinks fast once it is above freezing, and is used up by wind that is
//                   already moving it. Supply is pool / (pool + DRIFT.supplyHalf).
//
// The thresholds and the powers come from the studies named. The rates at which the pool shrinks
// are this page's own choices: the studies establish the effect but give no agreed rate.
// It is a guide to which aspects and which days, not an avalanche forecast.
const DRIFT = {
  fresh: 10, settled: 17, wet: 22, // threshold wind speeds, mph
  full: 30,                        // wind speed at which the wind factor reaches 1, mph
  power: 4,
  halfLifeCold: 36,                // hours for loose snow to halve by ageing at or below freezing
  halfLifeWet: 3,                  // the same above freezing
  strip: 0.25,                     // share of the loose snow a full-strength wind uses up each hour
  supplyHalf: 2,                   // inches of loose snow that give a supply of one half
};

// Runs the loose-snow pool through `before` (earlier hours, to set it up) and then `rows`, and
// returns the drifting potential for each hour of `rows`. `snow` is the hourly snowfall for `rows`.
function driftPotential(before, rows, snow) {
  let loose = 0;
  const step = (r, fell) => {
    loose += fell || 0;
    const wet = r.temp != null && r.temp > 32;
    const threshold = wet ? DRIFT.wet : (fell || 0) >= 0.05 ? DRIFT.fresh : DRIFT.settled;
    const u = r.wind ?? 0;
    const wind = u <= threshold ? 0
      : Math.min(1, (u ** DRIFT.power - threshold ** DRIFT.power) / (DRIFT.full ** DRIFT.power - threshold ** DRIFT.power));
    const supply = loose / (loose + DRIFT.supplyHalf);
    const out = { potential: wind * supply, loose };
    loose *= 0.5 ** (1 / (wet ? DRIFT.halfLifeWet : DRIFT.halfLifeCold)); // ageing
    loose *= 1 - DRIFT.strip * wind;                                        // moved by the wind
    return out;
  };
  before.forEach(r => step(r, r.snow));
  return rows.map((r, i) => step(r, snow[i]));
}

// Levels by the potential added up over the period shown, which reads as "hours of full-strength
// drifting"; deeper colour = more drifting. Because of the fourth power, moderate winds score
// far below 1 an hour, so the steps are small: with plenty of loose snow, about 12 hours of
// 20 mph wind lands in Moderate, 12 hours of 25 mph in High and 10 hours of 30 mph in Very high.
const LOADING_LEVELS = [
  { label: "Low", min: 0, color: "#cfe8ff" },
  { label: "Moderate", min: 0.5, color: "#7fc0ff" },
  { label: "High", min: 2, color: "#3f8cff" },
  { label: "Very high", min: 6, color: "#1d4ed8" },
];
const loadingLevel = v => LOADING_LEVELS.filter(l => v >= l.min).pop();

const sectorOf = deg => Math.round(deg / 22.5) % 16;
const oppositeDir = d => DIRS[(DIRS.indexOf(d) + 8) % 16];

// Options shared by both roses. Polar charts list one legend entry per direction by default,
// so the legend entries are passed in; clicking them is disabled.
function roseOptions(legend, tick, tooltip) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: true },
    scales: {
      r: {
        min: 0,
        startAngle: -11.25, // centre the N sector on straight up
        ticks: { backdropColor: "transparent", maxTicksLimit: 5, callback: tick },
        pointLabels: { display: true, centerPointLabels: true, font: { size: 11 } },
      },
    },
    plugins: {
      legend: {
        display: legend.length > 0, // an empty list means no colour key
        onClick: () => {},
        labels: {
          boxWidth: 12,
          generateLabels: () => legend.map(l => ({ text: l.label, fillStyle: l.color, strokeStyle: l.color,
            lineWidth: 0, fontColor: Chart.defaults.color })),
        },
      },
      tooltip,
    },
  };
}

// Share of hours by the direction the wind comes from, split into speed bands
// `unit` names what is being counted: forecast hours, or readings for a weather station.
function makeWindRose(id, rows, unit = "hours") {
  const valid = rows.filter(r => r.dir != null && r.wind != null);
  const bins = SPEED_BINS.map(() => new Array(16).fill(0));
  for (const r of valid) bins[SPEED_BINS.findIndex(s => r.wind < s.max)][sectorOf(r.dir)] += 100 / valid.length;
  // Polar charts can't stack, so each speed band is drawn as a running total from the centre,
  // with the slower bands on top (lower order) to give the stacked-ring look.
  const running = new Array(16).fill(0);
  const datasets = SPEED_BINS.map((s, b) => ({
    label: s.label,
    data: bins[b].map((v, i) => (running[i] += v)),
    own: bins[b], // this band's own share, for the tooltip
    backgroundColor: s.color, borderColor: "#1d1e21", borderWidth: 1, order: b,
  }));
  const pct = v => `${+v.toFixed(1)}%`;
  makeChart(id, {
    type: "polarArea",
    data: { labels: DIRS, datasets },
    options: roseOptions(SPEED_BINS, pct, {
      filter: item => item.dataset.own[item.dataIndex] > 0,
      callbacks: {
        title: items => (items.length ? `Wind from ${items[0].label}` : ""),
        label: ctx => `${ctx.dataset.label}: ${pct(ctx.dataset.own[ctx.dataIndex])} of ${unit}`,
      },
    }),
  });
}

// Wind drifting potential by the aspect being loaded (the side the wind blows toward).
// `drift` is driftPotential()'s result for `rows`, hour for hour.
function makeLoadingRose(id, rows, drift) {
  const sectors = DIRS.map(() => ({ score: 0, hours: 0, wind: 0, loose: 0 }));
  rows.forEach((r, i) => {
    const p = drift[i]?.potential ?? 0;
    if (p <= 0 || r.dir == null) return;
    const s = sectors[sectorOf((r.dir + 180) % 360)];
    s.score += p;
    if (p >= 0.05) s.hours += 1;
    s.wind += p * r.wind;          // for averages weighted by how strong the drifting is
    s.loose += p * drift[i].loose;
  });
  makeChart(id, {
    type: "polarArea",
    data: {
      labels: DIRS,
      datasets: [{
        data: sectors.map(s => s.score),
        backgroundColor: sectors.map(s => loadingLevel(s.score).color),
        borderColor: "#1d1e21", borderWidth: 1,
      }],
    },
    // The scale is the index itself, so the rings carry plain numbers with no unit
    // No colour key for now (pass LOADING_LEVELS instead of [] to bring it back)
    options: roseOptions([], v => `${+v.toFixed(1)}`, {
      filter: item => sectors[item.dataIndex].score > 0.005,
      callbacks: {
        title: items => (items.length ? `${items[0].label} aspects · wind from ${oppositeDir(items[0].label)}` : ""),
        label: ctx => {
          const s = sectors[ctx.dataIndex];
          return [
            `Drifting potential: ${loadingLevel(s.score).label} (${r1(s.score)})`,
            `Hours with drifting: ${s.hours}`,
            `Typical wind then: ${r0(s.wind / s.score)} mph`,
            `Loose snow available then: about ${r1(s.loose / s.score)}"`,
          ];
        },
      },
    }),
  });
}

// Hourly snow and snow water averaged over the snow models; drives the white line on the snowfall
// chart and the snow tiles. Models marked cloudOnly are left out, and so are those marked
// notInAverage, which are still returned in `series` so the snowfall charts can draw them.
// The average carries on with whichever models still have data, so past ~11 days it is the GFS alone.
function averageSnow(rows, series = modelSeries(rows)) {
  const drawn = series.filter(s => !s.cloudOnly);
  const snowModels = drawn.filter(s => !s.notInAverage);
  if (snowModels.length < 2) return { series: drawn, snow: rows.map(r => r.snow), swe: rows.map(r => r.swe) };
  return { series: drawn, snow: averageAcross(snowModels, "snow", 1), swe: averageAcross(snowModels, "swe", 1) };
}

// Shades the plot behind the lines: pale yellow while the sun is up, slightly darker at night.
// `isDay` holds 1 or 0 for each hour on the chart (null where unknown, which is left unshaded).
function dayNightBands(isDay) {
  return {
    id: "dayNightBands",
    beforeDatasetsDraw(chart) {
      const { ctx: g, chartArea: area, scales: { x } } = chart;
      const n = isDay.length;
      if (n < 2) return;
      // Each hour owns the strip halfway to its neighbours
      const edge = i => (i <= 0 ? area.left : i >= n ? area.right : (x.getPixelForValue(i - 1) + x.getPixelForValue(i)) / 2);
      g.save();
      let start = 0;
      for (let i = 1; i <= n; i++) {
        if (i < n && isDay[i] === isDay[start]) continue;
        if (isDay[start] != null) {
          g.fillStyle = isDay[start] ? "rgba(255, 226, 120, 0.10)" : "rgba(0, 0, 0, 0.22)"; // pale yellow day, dark night
          g.fillRect(edge(start), area.top, edge(i) - edge(start), area.bottom - area.top);
        }
        start = i;
      }
      g.restore();
    },
  };
}

// Writes the location and value above each long flat stretch of every average line (a lull between storms)
const plateauLabels = {
  id: "plateauLabels",
  afterDatasetsDraw(chart) {
    const avgs = chart.data.datasets.map((d, idx) => ({ d, idx }))
      .filter(a => a.d.isAverage && chart.isDatasetVisible(a.idx));
    const g = chart.ctx;
    const area = chart.chartArea;
    const H = 14; // label height in pixels
    g.save();
    g.font = "600 12px " + Chart.defaults.font.family;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 3;
    g.strokeStyle = "#1d1e21"; // card background, so the text stays readable over other lines

    // 1. Collect every label with the point on its line it belongs to
    const wanted = [];
    avgs.forEach(({ d, idx }, k) => {
      const vals = d.data, swe = d.swe;
      const pts = chart.getDatasetMeta(idx).data;
      // "Long" scales with the time range: about a day on the 16-day view, 6 hours on the short ones
      const minHours = Math.max(6, Math.round(vals.length / 16));
      let start = 0;
      for (let i = 1; i <= vals.length; i++) {
        const flat = i < vals.length && vals[i] != null && vals[start] != null && Math.abs(vals[i] - vals[start]) < 0.1;
        if (flat) continue;
        // Skip the flat-at-zero stretch before any snow has fallen
        if (vals[start] != null && vals[start] >= 0.1 && i - start >= minHours) {
          // Each line's label starts at a different point along the flat stretch
          const at = Math.floor(start + (i - 1 - start) * (k + 1) / (avgs.length + 1));
          // A narrow chart (a phone) has no room for the snow water, so it gets the shorter label
          const roomy = area.right - area.left >= 520;
          const text = `${d.shortLabel ?? d.label}: ${r1(vals[at])}"` + (roomy && swe?.[at] != null ? ` (${r2(swe[at])}" SWE)` : "");
          const w = g.measureText(text).width + 8;
          // Keep the whole label inside the plot
          const x = Math.min(Math.max(pts[at].x, area.left + w / 2), area.right - w / 2);
          wanted.push({ text, x, lineY: pts[at].y, w, color: d.borderColor });
        }
        start = i;
      }
    });

    // 2. Place them one at a time, highest line first. Each label tries just above its line, then
    // just below, then further out each way, and takes the first spot that touches no label
    // already placed. A label with no free spot inside the plot is left off, so none ever overlap.
    const placed = [];
    const hits = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < H;
    wanted.sort((a, b) => a.lineY - b.lineY);
    for (const label of wanted) {
      for (let step = 0; step < 16; step++) {
        const out = 6 + H / 2 + Math.floor(step / 2) * (H + 2);
        const y = label.lineY + (step % 2 === 0 ? -out : out);
        if (y - H / 2 < area.top || y + H / 2 > area.bottom) continue;
        const spot = { ...label, y };
        if (placed.some(p => hits(p, spot))) continue;
        placed.push(spot);
        g.fillStyle = label.color;
        g.strokeText(label.text, label.x, y);
        g.fillText(label.text, label.x, y);
        break;
      }
    }
    g.restore();
  },
};

// `ahead` is the forecast for the chosen time range, starting at the current hour.
function renderCharts(ahead) {
  // Every time chart starts at midnight today, so its days line up with the snow summary and the
  // daily forecast: today's hours before now come first (the model's record of them, drawn
  // dimmed), then the forecast. `gone` is how many of those earlier hours there are.
  const fullRows = li => {
    const all = locRows[li] || [];
    return [...(all.earlier || []), ...all.slice(0, ahead.length)];
  };
  const rows = fullRows(0);
  const gone = rows.length - ahead.length;
  const fromNow = vals => vals.map((v, i) => (i < gone ? null : v)); // blank the hours before now
  const shade = gone ? [pastShade(gone, 0)] : [];
  // The scale goes on the right at a fixed width, the same as the snow summary, so the plot
  // areas of all the charts start and end at the same place across the page
  const onRight = y => ({ ...y, position: "right", afterFit: scale => { scale.width = SUMMARY_AXIS_PX; } });
  // The time axis starts hard against the left edge: each day's label begins at its midnight
  // line and runs under that day, instead of being centred on the line and pushing the plot in
  const alignDays = o => {
    o.scales.x.ticks.align = "start";
    o.scales.x.afterFit = scale => { scale.paddingLeft = 0; scale.paddingRight = 0; };
    o.layout = { ...o.layout, autoPadding: false }; // no extra margin for the wind arrows at the edges
    return o;
  };
  const labels = rows.map(r => r.time);
  tickEvery = ahead.length <= 24 ? 3 : ahead.length <= 72 ? 6 : ahead.length <= 168 ? 12 : 24;

  // Model comparison: one line per model, plus the average, so agreement and spread are visible
  const series = modelSeries(rows);
  // Model lines are drawn at ~55% opacity ("8c" alpha) so the white average stands out
  const modelLine = (s, data) => ({ label: s.name, data, borderColor: s.color + "8c", backgroundColor: s.color,
    borderWidth: 1, borderDash: s.dash, pointRadius: 0, order: 1 });
  const averageLine = data => ({ label: "Average of models", data, borderColor: "#ffffff", backgroundColor: "#ffffff",
    borderWidth: 3, pointRadius: 0, order: 0 });
  const hasData = vals => vals.some(v => v != null);
  const compareOptions = (yScale, fmt) => {
    const o = alignDays(baseOptions({ y: onRight(yScale) }));
    o.plugins.tooltip.callbacks.label = ctx => `${ctx.dataset.label}: ${fmt(ctx.parsed.y)}`;
    o.plugins.tooltip.itemSort = (a, b) => b.parsed.y - a.parsed.y;
    return o;
  };

  // Snowfall by model: one chart for each forecast point, lowest first, leaving out the
  // ridge-top point (AREA.ridgePoint). Each model's running total is drawn in that model's own
  // colour (MODELS) and the thick white line is their average. The cards are made here, once.
  const byElevation = locations.map((_, i) => i).sort((a, b) => locations[a].elevation_ft - locations[b].elevation_ft);
  const snowLocs = byElevation.filter(li => locations[li].id !== AREA.ridgePoint);
  const snowHolder = document.getElementById("snow-model-charts");
  if (snowHolder && !snowHolder.children.length) {
    snowHolder.innerHTML = snowLocs.map(li => `<section class="card">
      <h2>Snowfall by model <span class="muted small">(${locations[li].name} · ${locations[li].elevation_ft.toLocaleString()} ft)</span></h2>
      <div class="chart-wrap"><canvas id="chart-snow-models-${li}"></canvas></div>
      <p class="source">Models: ${SNOW_MODELS} · ECMWF IFS is drawn for comparison but is not in the average</p>
    </section>`).join("");
  }
  for (const li of snowLocs) {
    const lr = li === 0 ? rows : fullRows(li);
    if (!snowHolder || !lr.length) continue;
    const avg = averageSnow(lr, li === 0 ? series : modelSeries(lr, li));
    const snowSets = [];
    // Running totals count from now, so the lines begin at the "Now" mark, not at midnight
    if (avg.series.length > 1) {
      avg.series.forEach(s => {
        if (hasData(s.snow)) snowSets.push({ label: s.name, data: cumulative(fromNow(s.snow)), borderColor: s.color,
          backgroundColor: s.color, borderWidth: 1.5, pointRadius: 0, order: 1 });
      });
    }
    // `swe` rides along on the dataset so plateauLabels and the tooltip can show the matching water total
    snowSets.push({ label: "Average (GFS + HRRR, NBM, NAM)", shortLabel: "Average", data: cumulative(fromNow(avg.snow)), swe: cumulative(fromNow(avg.swe)),
      borderColor: "#ffffff", backgroundColor: "#ffffff", borderWidth: 3, pointRadius: 0, order: 0, isAverage: true });
    const snowOptions = compareOptions({ beginAtZero: true, title: { display: true, text: "total snow (in)" } }, v => `${r1(v)}"`);
    snowOptions.plugins.tooltip.callbacks.label = ctx => `${ctx.dataset.label}: ${r1(ctx.parsed.y)}"` +
      (ctx.dataset.isAverage ? ` (${r2(ctx.dataset.swe[ctx.dataIndex])}" SWE)` : "");
    makeChart(`chart-snow-models-${li}`, {
      type: "line",
      data: { labels, datasets: snowSets },
      options: snowOptions,
      plugins: [plateauLabels, ...shade],
    });
  }

  // On the cloud chart the models share one colour and are told apart by line pattern alone
  const CLOUD_LINE = "#9fb3c8";
  const cloudSets = series.filter(s => hasData(s.cloud))
    .map(s => ({ ...modelLine(s, s.cloud), borderColor: CLOUD_LINE + "8c", backgroundColor: CLOUD_LINE })); // ~55% opacity
  if (series.length > 1) {
    // The average is coloured by its own value, blue when clear and grey when cloudy (skyLineColor)
    cloudSets.push({ ...averageLine(averageAcross(series, "cloud")), backgroundColor: SKY_CLEAR, borderColor: skyLineColor });
  }
  const cloudOptions = compareOptions({ min: 0, max: 100, title: { display: true, text: "%" } }, v => `${r0(v)}%`);
  cloudOptions.plugins.legend.display = false; // colour boxes can't show patterns; the key under the chart does
  makeChart("chart-cloud-models", {
    type: "line",
    data: { labels, datasets: cloudSets },
    options: cloudOptions,
    plugins: [dayNightBands(rows.map(r => r.isDay)), ...shade],
  });

  // Temperature and wind by model at the page's forecast point, drawn the same way as the cloud
  // chart: thin lines in one colour told apart by pattern, and a thick line for their average
  const thinModels = key => series.filter(s => hasData(s[key]))
    .map(s => ({ ...modelLine(s, s[key]), borderColor: CLOUD_LINE + "8c", backgroundColor: CLOUD_LINE }));
  const byModel = (id, key, yScale, fmt, average, extra = []) => {
    const sets = thinModels(key);
    if (series.length > 1) sets.push({ ...averageLine(averageAcross(series, key)), ...average });
    const o = compareOptions(yScale, fmt);
    o.plugins.legend.display = false; // the key under the chart shows the patterns
    o.plugins.tooltip.filter = item => !item.dataset.isGuide;
    makeChart(id, { type: "line", data: { labels, datasets: [...sets, ...extra] }, options: o, plugins: shade });
  };
  byModel("chart-temp-models", "temp", { title: { display: true, text: "°F" } }, v => `${r0(v)}°F`,
    // The average is red above freezing and blue at or below, as on the temperature chart
    { borderColor: "#ff7a5c", backgroundColor: "#ff7a5c", segment: { borderColor: ctx => (ctx.p1.parsed.y <= 32 ? "#7aa8ff" : "#ff7a5c") } },
    [{ label: "Freezing (32°F)", data: rows.map(() => 32), borderColor: "rgba(201,212,226,0.45)", borderWidth: 1, pointRadius: 0, isGuide: true }]);
  byModel("chart-wind-models", "wind", { beginAtZero: true, title: { display: true, text: "mph" } }, v => `${r0(v)} mph`,
    { borderColor: "#6cc3ff", backgroundColor: "#6cc3ff" });

  // The roses cover the forecast only, from now on. Drifting potential needs the loose snow
  // already lying about, so its calculation starts ten days back (the model's record of the
  // snow, temperature and wind at the page's forecast point) and then runs on through the
  // whole forecast with the model-average snowfall and that location's GFS wind.
  const before = snowHistory.filter(r => r.time < allRows[0].time).slice(-240);
  const driftFor = li => {
    const all = locRows[li];
    return driftPotential(before, all, averageSnow(all, modelSeries(all, li)).snow).slice(0, ahead.length);
  };
  // These charts are off the page while the Backcountry Ski Metrics tab is in development;
  // they are drawn again as soon as their canvases are put back in index.html.
  if (document.getElementById("chart-windrose")) {
    makeWindRose("chart-windrose", ahead);
    makeLoadingRose("chart-loading", ahead, driftFor(0));
    // The same pair for the top of Mt Baldy, from that point's own wind and snowfall
    const baldy = locations.findIndex(l => l.id === AREA.ridgePoint);
    if (baldy > 0 && locRows[baldy]?.length) {
      const baldyRows = locRows[baldy].slice(0, ahead.length);
      makeWindRose("chart-windrose-baldy", baldyRows);
      makeLoadingRose("chart-loading-baldy", baldyRows, driftFor(baldy));
    }
  }

  // Temperature at the page's forecast point plus the base and top of Collins. Colour shows
  // above or below freezing, so the locations are told apart by line style instead:
  // the forecast point is thick and solid, the extra ones thin with these dash patterns.
  const TEMP_EXTRA = AREA.tempExtra;
  const WARM = "#ff7a5c", COLD = "#7aa8ff";
  const tempLine = li => ({
    label: `${locations[li].name} (${locations[li].elevation_ft.toLocaleString()} ft)`,
    data: (li === 0 ? rows : fullRows(li)).map(r => r.temp),
    borderColor: WARM, borderWidth: li === 0 ? 2.5 : 1.5, borderDash: li === 0 ? [] : TEMP_EXTRA[locations[li].id],
    pointRadius: 0,
    segment: { borderColor: ctx => (ctx.p1.parsed.y <= 32 ? COLD : WARM) },
  });
  const tempLocs = byElevation.filter(li => li === 0 || locations[li].id in TEMP_EXTRA);
  const tempOptions = alignDays(baseOptions({ y: onRight({ title: { display: true, text: "°F" } }) }));
  tempOptions.plugins.tooltip.callbacks.label = ctx => `${ctx.dataset.label}: ${r0(ctx.parsed.y)}°F`;
  // The built-in legend can't show dash patterns, so the key under the chart in index.html replaces it
  tempOptions.plugins.legend.display = false;
  const freezing = { label: "Freezing (32°F)", data: rows.map(() => 32), borderColor: "rgba(201,212,226,0.45)", borderWidth: 1, pointRadius: 0 };
  makeChart("chart-temp", {
    type: "line",
    data: { labels, datasets: [...(LINE ? [lineTempLine({ name: "Main point", ft: LINE.ft, rows }, rows, WARM, COLD)] : tempLocs.map(tempLine)), freezing] },
    options: tempOptions,
    plugins: shade,
  });
  // A ski line's page: its highest and lowest points join the main point once their forecasts are in
  if (LINE) {
    const main = { name: "Main point", ft: LINE.ft, rows };
    lineTempShown = [main];
    drawLineTempKey();
    lineTempExtras().then(extra => {
      if (!extra.length || !charts["chart-temp"]) return;
      lineTempShown = [main, ...extra].sort((a, b) => (b.ft ?? 0) - (a.ft ?? 0));
      redrawLineTemps(rows, WARM, COLD, freezing);
      drawLineTempKey();
    });
    lineTempRedraw = () => redrawLineTemps(rows, WARM, COLD, freezing);
  }

  // On a ski line's page the wind chart starts 14 days back: the model's record of those days (wind,
  // gusts and direction), then today and the forecast, in a box that scrolls sideways and opens on today
  const pastWind = LINE ? snowHistory.filter(r => r.time < rows[0].time).slice(-SKI_PAST_DAYS * 24) : [];
  const wrows = [...pastWind, ...rows];
  const windShade = LINE ? [pastShade(pastWind.length + gone, 0, gone ? "PAST (MODEL RECORD)" : "PAST 14 DAYS (MODEL RECORD)")] : shade;
  const windScroll = document.getElementById("wind-scroll");
  if (windScroll?.clientWidth) {
    const perDay = (windScroll.clientWidth - SUMMARY_AXIS_PX) / SUMMARY_VISIBLE_BARS;
    document.getElementById("wind-inner").style.width = `${Math.max(windScroll.clientWidth, (perDay * wrows.length) / 24 + SUMMARY_AXIS_PX)}px`;
  }

  // The direction the wind comes from is written above the gust line as compass letters, at
  // regular intervals that widen until the letters have room (about every 12 hours on 16 days)
  const every = ahead.length <= 24 ? 2 : ahead.length <= 72 ? 3 : 6; // the closest spacing, in hours
  const directionLetters = {
    id: "directionLetters",
    afterDatasetsDraw(chart) {
      const { ctx: g, chartArea: area, scales: { x, y } } = chart;
      const pxPerHour = (area.right - area.left) / Math.max(1, wrows.length - 1);
      let step = every;
      while (step * pxPerHour < 28) step *= 2;
      g.save();
      g.font = "600 10px " + Chart.defaults.font.family;
      g.textAlign = "center";
      g.textBaseline = "bottom";
      g.lineWidth = 3;
      g.strokeStyle = "#1d1e21"; // card background, so the letters stay readable over the lines
      g.fillStyle = "#ececed";
      wrows.forEach((r, i) => {
        if (i % step !== 0 || r.dir == null) return;
        const px = x.getPixelForValue(i);
        if (px < area.left + 10 || px > area.right - 10) return; // would be cut off at the edge
        const py = Math.max(area.top + 12, y.getPixelForValue(r.gust ?? r.wind ?? 0) - 5);
        g.strokeText(compass(r.dir), px, py);
        g.fillText(compass(r.dir), px, py);
      });
      g.restore();
    },
  };
  makeChart("chart-wind", {
    type: "line",
    data: {
      labels: wrows.map(r => r.time),
      datasets: [
        { label: "Wind", data: wrows.map(r => r.wind), borderColor: "#6cc3ff", backgroundColor: "rgba(108,195,255,0.15)",
          fill: true, borderWidth: 2, pointRadius: 0 },
        { label: "Gusts", data: wrows.map(r => r.gust), borderColor: "#ff6b8b", borderWidth: 1.2, pointRadius: 0 },
      ],
    },
    options: (() => {
      const o = alignDays(baseOptions({ y: onRight({ beginAtZero: true, grace: "10%", title: { display: true, text: "mph" } }) }));
      o.plugins.tooltip.callbacks.label = ctx => `${ctx.dataset.label}: ${r0(ctx.parsed.y)} mph`;
      o.plugins.tooltip.callbacks.afterBody = items => {
        const r = items.length ? wrows[items[0].dataIndex] : null;
        return r && r.dir != null ? `From ${compass(r.dir)} (${r0(r.dir)}°)` : "";
      };
      return o;
    })(),
    plugins: [directionLetters, ...windShade],
  });
  // Open on today the first time; after that the chart stays where it was scrolled to
  if (windScroll?.clientWidth && pastWind.length && !windScroll.dataset.placed) {
    const x = charts["chart-wind"].scales.x;
    windScroll.scrollLeft = x.getPixelForValue(pastWind.length) - 4;
    windScroll.dataset.placed = "1";
  }

  // The rain & water chart is a day-by-day chart drawn by renderWater(), not zoomed by the tiles

  makeChart("chart-density", {
    type: "bar",
    data: {
      labels,
      datasets: [
        // Inches of snow per inch of water, for the hours when it snows; taller is lighter snow
        { label: "Snow-to-water ratio", data: rows.map(r => r.slr), backgroundColor: rows.map(r => ratioColor(r.slr)) },
      ],
    },
    options: (() => {
      const o = alignDays(baseOptions({ y: onRight({ beginAtZero: true, suggestedMax: 20,
        title: { display: true, text: "ratio" } }) }));
      o.plugins.legend.display = false;
      o.plugins.tooltip.callbacks.label = ctx => {
        const r = rows[ctx.dataIndex];
        return r.slr == null ? "No snow" : `${ratioText(r.slr)}: ${r2(r.snow)}" of snow from ${r2(r.swe)}" of water`;
      };
      return o;
    })(),
    plugins: shade,
  });

  // Snow level: the height above which precipitation falls as snow. The model gives the height
  // of the freezing level (0°C); snow usually survives about SNOW_LEVEL_DROP_FT below that
  // before melting to rain, so the snow level is drawn that far under it. The line is bright in
  // the hours when precipitation is forecast, which is when it matters, and dim in dry hours:
  // pale blue when it would fall as snow at the page's forecast point, and the page's rain
  // green when it would fall as rain there (the same test as the Daily Forecast's bars).
  // Flat lines mark the area's forecast points, to show which of them sit above the snow level.
  const SNOW_LEVEL_DROP_FT = 1000;
  const snowLevel = rows.map(r => (r.freezeFt == null ? null : r.freezeFt - SNOW_LEVEL_DROP_FT));
  const wet = rows.map(r => (r.swe || 0) + (r.rain || 0) > 0.001);
  const rainy = rows.map(r => (r.rain || 0) > 0.001 && (r.rain || 0) > (r.swe || 0));
  const LEVEL = PRECIP_COLORS.snow, RAIN = PRECIP_COLORS.rain;
  const feet = v => `${Math.round(v / 10) * 10}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + " ft";
  makeChart("chart-snow-level", {
    type: "line",
    data: {
      labels,
      datasets: [
        { label: "Snow level", data: snowLevel, borderColor: LEVEL, backgroundColor: LEVEL, borderWidth: 3, pointRadius: 0,
          segment: { borderColor: ctx => (rainy[ctx.p1DataIndex] ? RAIN : wet[ctx.p1DataIndex] ? LEVEL : "rgba(159, 216, 255, 0.3)") } },
        { label: "Freezing level", data: rows.map(r => r.freezeFt), borderColor: "rgba(255, 122, 92, 0.75)",
          backgroundColor: "rgba(255, 122, 92, 0.75)", borderWidth: 1.2, borderDash: [5, 4], pointRadius: 0 },
        ...byElevation.map(li => ({ label: `${locations[li].name} (${locations[li].elevation_ft.toLocaleString()} ft)`,
          data: rows.map(() => locations[li].elevation_ft), borderColor: locations[li].color + "b3",
          backgroundColor: locations[li].color, borderWidth: 1, pointRadius: 0, isGuide: true })),
      ],
    },
    options: (() => {
      const o = alignDays(baseOptions({ y: onRight({ title: { display: true, text: "feet" },
        ticks: { callback: v => v.toLocaleString() } }) }));
      o.plugins.tooltip.filter = item => !item.dataset.isGuide;
      // The legend above the chart lists only the forecast points; the snow level and freezing
      // level are in the key under the chart, which can show their line styles
      o.plugins.legend.labels.filter = (item, data) => data.datasets[item.datasetIndex].isGuide;
      o.plugins.tooltip.callbacks.label = ctx => `${ctx.dataset.label}: ${feet(ctx.parsed.y)}`;
      o.plugins.tooltip.callbacks.afterBody = items => {
        const i = items.length ? items[0].dataIndex : -1;
        if (i < 0 || snowLevel[i] == null) return "";
        const above = byElevation.filter(li => locations[li].elevation_ft >= snowLevel[i]).map(li => locations[li].name);
        return [rainy[i] ? `Rain forecast at ${locations[0].name} this hour` : wet[i] ? `Snow forecast at ${locations[0].name} this hour` : "Dry this hour",
          above.length ? `Above the snow level: ${above.join(", ")}` : "Every forecast point is below the snow level"];
      };
      return o;
    })(),
    plugins: shade,
  });
}

// ---------- Weather stations (measured, not forecast) ----------
// The area's stations are listed in AREAS at the top of this file. Every station ends up with
// `obs`: its readings, newest first, in the shape the National Weather Service feed uses
// ({ timestamp, temperature: { value }, windSpeed: { value }, ... } in °C and km/h).
const cToF = c => c * 9 / 5 + 32;
const kmhToMph = k => k * 0.621371;

async function loadStations() {
  if (!AREA.stations.length) return; // a map point has no stations
  const note = document.getElementById("stations-source");
  const { results, updated } = await fetchStations(AREA);
  if (note && updated) {
    const when = new Date(updated).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
    note.textContent = `${AREA.name}'s stations are collected once an hour, so a reading can be up to an hour or so old. Last collected ${when}.`;
  }
  renderStations(results);
  checkRidgeWind(results).catch(err => console.warn("Station wind check unavailable", err));
}

// Every station of `area` (an entry in AREAS) with its readings. `updated` is when the hourly job
// last collected them, for an area whose stations come from a file (null for the live feed).
async function fetchStations(area) {
  let results, updated = null;
  // Only this page's own resort's stations count toward its Weather Stations tab's refresh button
  const own = url => (area === AREA ? track(["stations"], url) : url);
  if (area.stationFeed === "nws") {
    results = await Promise.all(area.stations.map(async s => {
      try {
        // 500 is the most the feed gives at once: 3.5 days at a reading every 10 minutes, more if less often
        const j = await apiJson(own(`https://api.weather.gov/stations/${s.id}/observations?limit=500`));
        return { ...s, obs: (j.features || []).map(f => f.properties) }; // newest first
      } catch {
        return { ...s, obs: [] };
      }
    }));
  } else {
    // These stations are not on the public feed. scripts/fetch_stations.py saves their readings
    // to a file every hour (in °F, mph and inches), which is turned into the feed's shape here.
    let file = { columns: [], stations: {} };
    try {
      file = await apiJson(own(area.stationFeed), { cache: "no-store" });
    } catch { /* every station is then listed as not reporting */ }
    const col = name => file.columns.indexOf(name);
    const from = (row, name, convert = v => v) => {
      const v = row[col(name)];
      return { value: v == null ? null : convert(v) };
    };
    const fToC = f => (f - 32) * 5 / 9, mphToKmh = m => m / 0.621371;
    results = area.stations.map(s => ({
      ...s,
      obs: (file.stations[s.id]?.rows || []).map(row => ({
        timestamp: row[col("time")],
        temperature: from(row, "air_temp", fToC),
        relativeHumidity: from(row, "humidity"),
        dewpoint: from(row, "dew_point", fToC),
        windSpeed: from(row, "wind_speed", mphToKmh),
        windGust: from(row, "wind_gust", mphToKmh),
        windDirection: from(row, "wind_dir"),
        windChill: from(row, "wind_chill", fToC),
        snowDepth: from(row, "snow_depth"),       // inches; the public feed has no snow readings
        snowBoard: from(row, "snow_interval"),    // inches
      })).reverse(), // the file is oldest first
    }));
    updated = file.updated ?? null;
  }
  return { results, updated };
}

// The cells of a station's row in a station table, from its latest reading `o`: elevation, time
// (marked "old" past three hours), temperature, wind, gust and the direction it comes from
function stationCells(s, o) {
  const val = (key, convert) => (o[key]?.value == null ? null : convert(o[key].value));
  const when = new Date(o.timestamp);
  const old = Date.now() - when > 3 * 3600 * 1000;
  const dir = o.windDirection?.value;
  return `<td>${s.elevation_ft.toLocaleString()} ft</td>
      <td${old ? ' class="muted"' : ""}>${when.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}${old ? " (old)" : ""}</td>
      <td>${r0(val("temperature", cToF))}°F</td>
      <td>${r0(val("windSpeed", kmhToMph))} mph</td>
      <td>${r0(val("windGust", kmhToMph))} mph</td>
      <td>${dir == null ? "–" : `<span class="arrow" style="transform:rotate(${(dir + 180) % 360}deg)">↑</span> ${compass(dir)}`}</td>`;
}

// ---------- Weather Stations (in the Locations menu) ----------
// Every resort's stations on one page: a table per resort (then one per STATION_GROUPS canyon),
// highest station first, each row the
// station's latest reading. Clicking a station opens its charts and readings in a row right under
// it: the same #station-detail block the resort's own Weather Stations tab uses, moved into the
// table while it is open and put back afterwards. Clicking the station again closes it.
let allStationsShown = false;
const allStationResults = {}; // area key -> that resort's stations with their readings
async function renderAllStations() {
  const holder = document.getElementById("all-stations");
  if (!holder || allStationsShown) return;
  allStationsShown = true;
  homeStationDetail(); // the table is about to be redrawn, so take the detail out of it first
  holder.innerHTML = '<p class="muted">Loading every resort…</p>';
  const useful = x => x.temperature?.value != null || x.windSpeed?.value != null;
  const areas = await Promise.all([...Object.entries(AREAS), ...Object.entries(STATION_GROUPS)].map(async ([key, area]) => {
    try {
      return { key, area, ...(await fetchStations(area)) };
    } catch (err) {
      console.warn(`Weather stations unavailable for ${area.name}`, err);
      return { key, area, results: [], updated: null };
    }
  }));
  holder.innerHTML = areas.map(({ key, area, results, updated }) => {
    allStationResults[key] = results;
    const byHeight = [...results].sort((a, b) => b.elevation_ft - a.elevation_ft);
    const silent = byHeight.filter(s => !s.obs.some(useful)).map(s => s.name);
    const rows = byHeight.filter(s => s.obs.some(useful)).map(s => `<tr class="pick-row" data-id="${s.id}" data-area="${key}"
        tabindex="0" role="button" aria-pressed="false" aria-expanded="false">
      <td>${s.name}</td>
      ${stationCells(s, s.obs.find(useful))}
    </tr>`);
    const collected = updated ? ` · collected hourly, last ${new Date(updated).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : "";
    return `<section class="card">
      <h2>${key in AREAS ? `<a href="?area=${key}#stations">${area.name}</a>` : area.name} <span class="muted small">(latest measurements, highest station first${collected})</span></h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Station</th><th>Elevation</th><th>Measured</th><th>Temp</th><th>Wind</th><th>Gust</th><th>From</th></tr></thead>
          <tbody>${rows.join("") || '<tr><td colspan="7" class="muted">No station is reporting right now.</td></tr>'}</tbody>
        </table>
      </div>
      ${silent.length ? `<p class="muted small station-note">Not reporting right now: ${silent.join(", ")}.</p>` : ""}
    </section>`;
  }).join("") + `<p class="source">${STATION_SOURCE} · click a station to open its charts and readings under it</p>`;
  const pick = e => { const tr = e.target.closest("tr.pick-row"); if (tr) toggleInlineStation(tr); };
  holder.onclick = pick;
  holder.onkeydown = e => { if ((e.key === "Enter" || e.key === " ") && e.target.closest("tr.pick-row")) { e.preventDefault(); pick(e); } };
}

// Opens the picked station's detail in a row just under it, or closes it if it is already open there
function toggleInlineStation(tr) {
  const wasOpen = tr.nextElementSibling?.classList.contains("detail-row");
  homeStationDetail();
  if (wasOpen) return;
  const detail = document.getElementById("station-detail");
  const row = document.createElement("tr");
  row.className = "detail-row";
  row.innerHTML = '<td colspan="7"></td>';
  tr.after(row);
  row.firstElementChild.appendChild(detail);
  tr.setAttribute("aria-expanded", "true");
  fitInlineStation();
  stationResults = allStationResults[tr.dataset.area];
  showStation(tr.dataset.id); // drawn after the move, so the charts measure their new place
}

// The detail is as wide as the visible part of its table, and stays in view if the table scrolls sideways
function fitInlineStation() {
  const row = document.querySelector("#all-stations tr.detail-row");
  if (row) document.getElementById("station-detail").style.width = `${row.closest(".table-wrap").clientWidth}px`;
}
window.addEventListener("resize", fitInlineStation);

// Puts the station detail back on the resort's own Weather Stations tab, showing that resort's
// stations again, and closes any row it had open on the Weather Stations page
function homeStationDetail() {
  const detail = document.getElementById("station-detail");
  const home = document.getElementById("view-stations");
  document.querySelectorAll("#all-stations tr[aria-expanded]").forEach(tr => {
    tr.setAttribute("aria-expanded", "false");
    tr.classList.remove("active");
    tr.setAttribute("aria-pressed", "false");
  });
  if (detail.parentElement === home) return;
  detail.style.width = "";
  home.appendChild(detail);
  document.querySelectorAll("#all-stations tr.detail-row").forEach(r => r.remove());
  stationResults = ownStationResults;
  if (ownStationResults.length && ownActiveStation) showStation(ownActiveStation);
  else detail.hidden = true;
}

function renderStations(results) {
  const rows = [], silent = [];
  // The stations that have reported most in the last 24 hours come first; ties go to the lower one
  const dayAgo = Date.now() - 24 * 3600 * 1000;
  const useful = x => x.temperature?.value != null || x.windSpeed?.value != null;
  const lately = s => s.obs.filter(x => useful(x) && new Date(x.timestamp).getTime() >= dayAgo).length;
  // Ahead of that comes how many of those readings carried a wind or a snow measurement. A wind
  // sensor stuck on zero all day counts for nothing; a snow sensor reading zero does count,
  // since no snow is a real answer.
  const windOrSnow = s => {
    const day = s.obs.filter(x => new Date(x.timestamp).getTime() >= dayAgo);
    const windWorks = day.some(x => x.windSpeed?.value > 0 || x.windGust?.value > 0);
    return day.filter(x => (windWorks && x.windSpeed?.value != null) ||
      x.snowBoard?.value != null || x.snowDepth?.value != null).length;
  };
  const ranked = [...results].sort((a, b) =>
    windOrSnow(b) - windOrSnow(a) || lately(b) - lately(a) || a.elevation_ft - b.elevation_ft);
  for (const s of ranked) {
    const o = s.obs.find(useful);
    if (!o) { silent.push(s.name); continue; }
    rows.push(`<tr class="pick-row" data-id="${s.id}" tabindex="0" role="button" aria-pressed="false">
      <td>${s.name}</td>
      ${stationCells(s, o)}
      <td>${lately(s)}</td>
    </tr>`);
  }
  const tbody = document.querySelector("#stations tbody");
  tbody.innerHTML = rows.length ? rows.join("")
    : '<tr><td colspan="8" class="muted">No station is reporting right now.</td></tr>';
  document.getElementById("stations-silent").textContent =
    silent.length ? `Not reporting right now: ${silent.join(", ")}.` : "";

  // Clicking a station (or pressing Enter or Space on it) shows its charts and readings below
  ownStationResults = results;
  const pick = e => { const tr = e.target.closest("tr[data-id]"); if (tr) showStation(tr.dataset.id); };
  tbody.onclick = pick;
  tbody.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(e); } };
  const first = tbody.querySelector("tr[data-id]");
  ownActiveStation ??= first?.dataset.id ?? null;
  // While the detail is open on the Weather Stations page it is left there; it comes back later
  if (document.getElementById("station-detail").parentElement.id !== "view-stations") return;
  stationResults = results;
  if (ownActiveStation) showStation(ownActiveStation);
}

let stationResults = []; // the stations the detail is showing one of, with their recent readings, newest first
let activeStation = null; // id of the station whose detail is showing
let ownStationResults = []; // this resort's own stations (its Weather Stations tab)
let ownActiveStation = null; // the station picked on that tab

// "2026-10-11T18:10" in the viewer's local time, the label format the charts use
const localKey = d => {
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

// Chart options for station readings, which arrive every 10–30 minutes instead of hourly:
// the time axis is labelled at the first reading of every `everyHours`-th hour.
function stationOptions(labels, yScale, everyHours = 6) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { labels: { boxWidth: 12 } },
      tooltip: { callbacks: { title: items => new Date(items[0].label).toLocaleString([], { weekday: "long", hour: "numeric", minute: "2-digit" }) } },
    },
    scales: {
      x: {
        ticks: {
          autoSkip: false, maxRotation: 0,
          callback(val, i) {
            const t = labels[i], prev = labels[i - 1];
            if (prev && prev.slice(0, 13) === t.slice(0, 13)) return null; // only an hour's first reading
            const spanHours = Math.max(1, (new Date(labels[labels.length - 1]) - new Date(labels[0])) / 3600000);
            return axisLabel(t.slice(0, 13) + ":00", everyHours, this.width / spanHours);
          },
        },
        grid: { color: ctx => (ctx.tick && ctx.tick.label ? "rgba(139,155,176,0.25)" : "transparent") },
      },
      y: yScale,
    },
  };
}

// How far back the station wind rose can look, in hours; the buttons in the corner of its card
const ROSE_SPANS = [
  { hours: 6, label: "6 h" }, { hours: 12, label: "12 h" }, { hours: 24, label: "24 h" },
  { hours: 48, label: "48 h" }, { hours: 72, label: "72 h" },
];
let stationRoseHours = 24;

// The picked station's measured wind over the last `stationRoseHours` hours, hour by hour:
// a bar chart (average speed in blue, with the hour's strongest gust rising above it in red and
// an arrow for the direction), and under it a compass rose of where the wind came from.
// The buttons above the bar chart choose the period for both.
function drawStationWind() {
  const s = stationResults.find(r => r.id === activeStation);
  if (!s || !s.obs.length) return;
  const HOUR = 3600000;
  const hours = stationRoseHours;
  const start = Math.floor(Date.now() / HOUR) * HOUR - (hours - 1) * HOUR; // the last bar is the hour under way

  // Readings gathered into hours: mean speed, strongest gust, and direction weighted by speed
  const bins = Array.from({ length: hours }, (_, i) => ({ t: start + i * HOUR, n: 0, wind: 0, gust: null, x: 0, y: 0, dirs: 0 }));
  let used = 0;
  for (const o of s.obs) {
    const b = bins[Math.floor((new Date(o.timestamp).getTime() - start) / HOUR)];
    if (!b) continue;
    if (o.windSpeed?.value != null) {
      const mph = kmhToMph(o.windSpeed.value);
      b.n += 1; b.wind += mph; used += 1;
      if (o.windDirection?.value != null) {
        const rad = o.windDirection.value * Math.PI / 180;
        b.x += Math.sin(rad) * (mph || 0.1); b.y += Math.cos(rad) * (mph || 0.1); b.dirs += 1;
      }
    }
    if (o.windGust?.value != null) b.gust = Math.max(b.gust ?? 0, kmhToMph(o.windGust.value));
  }
  const avg = bins.map(b => (b.n ? b.wind / b.n : null));
  const gust = bins.map((b, i) => (b.gust == null ? null : Math.max(b.gust, avg[i] ?? 0)));
  // A calm hour has no direction worth drawing (stations report 0° when the vane is still)
  const dir = bins.map((b, i) => (b.dirs && avg[i] >= 0.5 ? (Math.atan2(b.x, b.y) * 180 / Math.PI + 360) % 360 : null));
  const labels = bins.map(b => localKey(new Date(b.t)));

  const bar = document.getElementById("st-rose-range");
  bar.innerHTML = '<span class="muted small">Wind charts cover the last</span>' +
    ROSE_SPANS.map(p => `<button type="button" class="range-btn${p.hours === hours ? " active" : ""}"
      data-span="${p.hours}" aria-pressed="${p.hours === hours}">${p.label}</button>`).join("");
  bar.onclick = e => {
    const btn = e.target.closest("[data-span]");
    if (!btn) return;
    stationRoseHours = Number(btn.dataset.span);
    drawStationWind();
  };

  // Bars touch, like a histogram. The red part is stacked on the blue, so its top is the gust.
  const every = Math.max(1, Math.ceil(hours / 40)); // an arrow on every bar until they would overlap
  const options = stationOptions(labels, { beginAtZero: true, stacked: true, title: { display: true, text: "mph" } },
    hours <= 12 ? 1 : hours <= 24 ? 3 : 6);
  options.scales.x.stacked = true;
  options.plugins.tooltip.callbacks.label = ctx => {
    const i = ctx.dataIndex;
    if (ctx.dataset.label === "Direction") return `From ${compass(dir[i])} (${r0(dir[i])}°)`;
    return ctx.dataset.label === "Gusts" ? `Gusts: ${r0(gust[i])} mph` : `Ave.: ${r0(avg[i])} mph`;
  };
  options.plugins.legend.labels.filter = item => item.text !== "Direction";
  options.scales.y.grace = "12%"; // headroom for the letters over the top arrows
  // The compass point the wind came from, written over each arrow
  const dirLetters = {
    id: "dirLetters",
    afterDatasetsDraw(chart) {
      const g = chart.ctx;
      g.save();
      g.font = "600 10px " + Chart.defaults.font.family;
      g.textAlign = "center";
      g.textBaseline = "bottom";
      g.fillStyle = "#d2d3d6";
      chart.getDatasetMeta(2).data.forEach((pt, i) => {
        if (chart.data.datasets[2].data[i] != null) g.fillText(compass(dir[i]), pt.x, pt.y - 10);
      });
      g.restore();
    },
  };
  makeChart("chart-st-wind", {
    type: "bar",
    plugins: [dirLetters],
    data: {
      labels,
      datasets: [
        { label: "Ave.", data: avg, backgroundColor: "#5aa0e6", categoryPercentage: 1, barPercentage: 1 },
        { label: "Gusts", data: gust.map((g, i) => (g == null ? null : g - (avg[i] ?? 0))), backgroundColor: "#f08c8c",
          categoryPercentage: 1, barPercentage: 1 },
        // Arrows point where the wind is blowing toward. Their own "stack" keeps them out of the bars' sum.
        { type: "line", label: "Direction", stack: "arrows", showLine: false,
          data: bins.map((_, i) => (i % every === 0 && dir[i] != null ? (gust[i] ?? avg[i] ?? 0) + 3 : null)),
          pointStyle: arrowImage(), pointRadius: 9, rotation: ctx => ((dir[ctx.dataIndex] ?? 0) + 180) % 360 },
      ],
    },
    options,
  });

  // Miles of wind: an hour at 10 mph is 10 miles of air going past. Split by where it came from.
  const sectors = DIRS.map(() => 0);
  let miles = 0;
  bins.forEach((b, i) => {
    if (avg[i] == null) return;
    miles += avg[i];
    if (dir[i] != null) sectors[sectorOf(dir[i])] += avg[i];
  });
  makeArrowRose("chart-st-rose", sectors);

  const span = hours === 1 ? "hour" : `${hours} hrs`;
  const top = sectors.map((m, i) => ({ m, name: DIRS[i] })).filter(x => x.m >= 0.5).sort((a, b) => b.m - a.m).slice(0, 3);
  const when = ms => new Date(ms).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
  const oldest = new Date(s.obs[s.obs.length - 1].timestamp).getTime();
  document.getElementById("st-rose-note").innerHTML = !used
    ? "No wind readings in this period."
    : `<b>${r0(miles)} miles of wind in ${span}.</b> ` +
      (top.length ? `Mostly from ${top.map(x => `${x.name} (${r0(x.m)} mi)`).join(", ")}. ` : "") +
      `${used} readings.` +
      (oldest > start + HOUR ? ` This station's available readings only go back to ${when(oldest)}.` : "");

  drawStationDrift(); // the wind loading rose, when it is on the page, covers the same period
}

// A compass rose in the style of Alta's own wind page: an arrow sits on the rim at each direction
// the wind came from and points inward, the way the wind blew. Its length is that direction's
// share of the miles of wind, with the busiest direction reaching the centre. `sectors` holds the
// miles from each of the sixteen directions in DIRS. Drawn by hand, since Chart.js has no such chart.
function makeArrowRose(id, sectors) {
  if (charts[id]) charts[id].destroy();
  const canvas = document.getElementById(id);
  const draw = () => {
    const box = canvas.parentElement.getBoundingClientRect();
    if (!box.width || !box.height) return; // hidden tab: drawn when it is shown again
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(box.width * dpr);
    canvas.height = Math.round(box.height * dpr);
    canvas.style.width = `${box.width}px`;
    canvas.style.height = `${box.height}px`;
    const g = canvas.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, box.width, box.height);
    const cx = box.width / 2, cy = box.height / 2;
    const R = Math.max(40, Math.min(box.width, box.height) / 2 - 34);

    // Rings: grey rim, green and orange inside it, a red dot at the centre
    const ring = (r, color, width) => { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.strokeStyle = color; g.lineWidth = width; g.stroke(); };
    ring(R, "#9a9ca1", 2);
    ring(R * 0.62, "#4caf6a", 2);
    ring(R * 0.3, "#e08a3c", 2);
    ring(2.5, "#ff5c5c", 2);

    // Compass letters: the four main points large, the four between them small
    g.fillStyle = "#ececed";
    g.textAlign = "center";
    g.textBaseline = "middle";
    DIRS.forEach((name, i) => {
      if (i % 2) return;
      const a = i * 22.5 * Math.PI / 180, main = i % 4 === 0;
      g.font = `${main ? "600 17px" : "11px"} ${Chart.defaults.font.family}`;
      const d = R + (main ? 17 : 15);
      g.fillText(name, cx + Math.sin(a) * d, cy - Math.cos(a) * d);
    });

    const total = sectors.reduce((a, b) => a + b, 0), most = Math.max(...sectors);
    if (!(most > 0)) return;
    g.strokeStyle = g.fillStyle = "#6c8cff";
    g.lineWidth = 2.5;
    g.lineCap = "round";
    sectors.forEach((m, i) => {
      if (m < total * 0.02) return; // leave out directions with next to no wind
      const a = i * 22.5 * Math.PI / 180, ux = Math.sin(a), uy = -Math.cos(a);
      const len = Math.max(11, R * m / most);
      const tx = cx + ux * R, ty = cy + uy * R;                   // tail on the rim
      const hx = cx + ux * (R - len), hy = cy + uy * (R - len);   // head toward the centre
      g.beginPath(); g.moveTo(tx, ty); g.lineTo(hx + ux * 6, hy + uy * 6); g.stroke();
      // Arrowhead with a notched back, pointing inward
      const px = -uy, py = ux;
      g.beginPath();
      g.moveTo(hx, hy);
      g.lineTo(hx + ux * 11 + px * 6, hy + uy * 11 + py * 6);
      g.lineTo(hx + ux * 7, hy + uy * 7);
      g.lineTo(hx + ux * 11 - px * 6, hy + uy * 11 - py * 6);
      g.closePath();
      g.fill();
    });
  };
  draw();
  window.addEventListener("resize", draw);
  // Stands in for a Chart.js chart, so the page's "refit every chart" and "replace this chart" code works on it
  charts[id] = { resize: draw, draw, destroy() { window.removeEventListener("resize", draw); } };
}

// Hour-by-hour model record at each station's own location (snow, temperature, wind), fetched
// the first time the station is picked. Keyed by station id; each entry is a promise.
const stationHistory = {};
function loadStationHistory(s) {
  if (!stationHistory[s.id]) {
    const day = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    const p = new URLSearchParams({
      latitude: s.lat,
      longitude: s.lon,
      elevation: Math.round(s.elevation_ft * 0.3048),
      timezone: locations[0].timezone,
      hourly: HISTORY_VARS.join(","),
      models: "ncep_gfs_seamless",
      start_date: day(-14), // ten days to build up the loose snow, plus the 72 hours the rose can show
      end_date: day(1),
      temperature_unit: "fahrenheit",
      precipitation_unit: "inch",
      wind_speed_unit: "mph",
    });
    stationHistory[s.id] = apiJson("https://historical-forecast-api.open-meteo.com/v1/forecast?" + p, { cache: "no-store" })
      .then(rowsOf);
    stationHistory[s.id].catch(() => { delete stationHistory[s.id]; }); // let a later click try again
  }
  return stationHistory[s.id];
}

// "YYYY-MM-DDTHH:00" for a moment in time, in the given timezone: the format the model's hours use
const hourKeyIn = tz => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hourCycle: "h23" });
  return ms => {
    const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:00`;
  };
};

// Wind drifting potential at the picked station over the last `stationRoseHours` hours: the
// same index as the forecast roses, but with the wind the station actually measured. Snowfall
// is the model's record for the station's location, since the stations don't report snow.
async function drawStationDrift() {
  const s = stationResults.find(r => r.id === activeStation);
  const note = document.getElementById("st-drift-note");
  // Off the page for now: nothing is fetched or drawn until its canvas is put back in index.html
  if (!document.getElementById("chart-st-drift") || !note) return;
  if (!s || !s.obs.length) return;
  const asked = { id: s.id, hours: stationRoseHours };
  note.textContent = "Loading the model's snowfall for this location…";
  let model;
  try {
    model = await loadStationHistory(s);
  } catch (err) {
    console.warn("Station snow history unavailable", err);
    note.textContent = "The model's snowfall for this location is unavailable right now.";
    return;
  }
  if (activeStation !== asked.id || stationRoseHours !== asked.hours) return; // another pick was made meanwhile

  // The station's readings averaged into hours: speed, direction (weighted by speed) and temperature
  const key = hourKeyIn(locations[0].timezone);
  const seen = {};
  for (const o of s.obs) {
    const b = (seen[key(new Date(o.timestamp).getTime())] ||= { n: 0, wind: 0, x: 0, y: 0, tn: 0, temp: 0 });
    if (o.windSpeed?.value != null && o.windDirection?.value != null) {
      const mph = kmhToMph(o.windSpeed.value), rad = o.windDirection.value * Math.PI / 180;
      b.n += 1; b.wind += mph; b.x += Math.sin(rad) * (mph || 0.1); b.y += Math.cos(rad) * (mph || 0.1);
    }
    if (o.temperature?.value != null) { b.tn += 1; b.temp += cToF(o.temperature.value); }
  }
  // The model's hours up to now, with the measured wind and temperature swapped in where the
  // station has them. Earlier hours keep the model's wind; they only build up the loose snow.
  const nowKey = key(Date.now());
  const rows = model.filter(r => r.time <= nowKey).map(r => {
    const b = seen[r.time];
    if (!b || !b.n) return { ...r, dir: null };
    return { ...r, wind: b.wind / b.n, dir: (Math.atan2(b.x, b.y) * 180 / Math.PI + 360) % 360,
      temp: b.tn ? b.temp / b.tn : r.temp, measured: true };
  });
  const drift = driftPotential([], rows, rows.map(r => r.snow));
  const sinceKey = key(Date.now() - stationRoseHours * 3600000);
  const picked = rows.map((_, i) => i).filter(i => rows[i].measured && rows[i].time > sinceKey);
  makeLoadingRose("chart-st-drift", picked.map(i => rows[i]), picked.map(i => drift[i]));

  const snow = picked.reduce((a, i) => a + (rows[i].snow || 0), 0);
  const score = picked.reduce((a, i) => a + drift[i].potential, 0);
  note.textContent = !picked.length ? "No wind readings in this period."
    : `Model snowfall here in this period: ${r1(snow)}". ` +
      (score < 0.005 ? "The measured wind was too light, or there was too little loose snow, for any drifting."
        : `Measured wind over ${picked.length} hours.`);
}

// Everything else a station on the NWS feed can report besides temperature and wind. Each one
// the picked station has readings for gets its own chart and its own column in the table.
// `convert` turns the feed's metric value into the unit shown; `zero` starts the axis at zero.
const STATION_EXTRAS = [
  { head: "Humidity", key: "relativeHumidity", unit: "%", color: "#6cc3ff", zero: true, convert: v => v, fmt: v => `${r0(v)}%` },
  { head: "Dew Point", key: "dewpoint", unit: "°F", color: "#5fd3a3", convert: cToF, fmt: v => `${r0(v)}°F` },
  { head: "Wind Chill", key: "windChill", unit: "°F", color: "#7aa8ff", convert: cToF, fmt: v => `${r0(v)}°F` },
  { head: "Heat Index", key: "heatIndex", unit: "°F", color: "#ff7a5c", convert: cToF, fmt: v => `${r0(v)}°F` },
  { head: "Precipitation, Last Hour", key: "precipitationLastHour", unit: "inches of water", color: "#6cc3ff", zero: true, bars: true,
    convert: v => v / 25.4, fmt: v => `${v.toFixed(2)}"` },
  { head: "Pressure", key: "barometricPressure", unit: "inHg", color: "#c9a6ff", convert: v => v / 3386.39, fmt: v => `${v.toFixed(2)} inHg` },
  { head: "Visibility", key: "visibility", unit: "miles", color: "#d2d3d6", zero: true, convert: v => v / 1609.34, fmt: v => `${r1(v)} mi` },
  // Snow only comes from the stations read from a saved file (see loadStations), already in inches
  { head: "New-Snow Board", key: "snowBoard", unit: "inches", color: "#9fd8ff", zero: true, convert: v => v, fmt: v => `${r1(v)}"` },
  { head: "Snow Depth", key: "snowDepth", unit: "inches", color: "#6cc3ff", zero: true, convert: v => v, fmt: v => `${r1(v)}"` },
];

// Wind chart, temperature chart and reading-by-reading table for one station
function showStation(id) {
  const s = stationResults.find(r => r.id === id);
  if (!s || !s.obs.length) return;
  activeStation = id;
  if (stationResults === ownStationResults) ownActiveStation = id;
  // Rows on the resort's own tab and on the Weather Stations page; ids are unique across resorts
  document.querySelectorAll("tr.pick-row[data-id]").forEach(tr => {
    tr.classList.toggle("active", tr.dataset.id === id);
    tr.setAttribute("aria-pressed", tr.dataset.id === id);
  });
  document.getElementById("station-detail").hidden = false;
  document.querySelectorAll(".st-name").forEach(el => { el.textContent = `${s.name} · ${s.elevation_ft.toLocaleString()} ft`; });

  // A sensor that has read nothing but zero for a day (or nothing at all) is likely iced up or
  // broken: its charts go below the readings table. Worked out afresh on every load, so they
  // move back up once the sensor reports real values again.
  const dayAgo = Date.now() - 24 * 3600 * 1000;
  const recent = s.obs.filter(o => new Date(o.timestamp).getTime() >= dayAgo);
  const flat = keys => !(recent.length ? recent : s.obs).some(o => keys.some(k => o[k]?.value));
  // A station with no readings of a kind at all has no such sensor: those charts are left out
  const none = keys => !s.obs.some(o => keys.some(k => o[k]?.value != null));
  const blocks = [
    { id: "st-wind-block", name: "wind", keys: ["windSpeed", "windGust"] },
    { id: "st-temp-block", name: "temperature", keys: ["temperature"] },
  ].map(b => ({ ...b, missing: none(b.keys), flat: !none(b.keys) && flat(b.keys) }));
  blocks.forEach(b => { document.getElementById(b.id).hidden = b.missing; });
  const detail = document.getElementById("station-detail");
  // With four readings or fewer the charts say little, so the readings table goes first
  const live = [...blocks.filter(b => !b.flat), { id: "st-extra" }], log = { id: "st-log-block" };
  for (const b of [...(s.obs.length <= 4 ? [log, ...live] : [...live, log]), ...blocks.filter(b => b.flat)]) {
    const el = document.getElementById(b.id);
    el.classList.toggle("sensor-flat", !!b.flat); // red cards while moved down, the usual blue otherwise
    detail.appendChild(el);
  }
  const dead = blocks.filter(b => b.flat).map(b => b.name);
  document.getElementById("st-flat-note").textContent = !dead.length ? ""
    : `This station's ${dead.join(" and ")} ${dead.length > 1 ? "sensors have" : "sensor has"} read only zero, or nothing, ` +
      `over the last 24 hours, so the ${dead.join(" and ")} charts are at the bottom.`;

  const obs = s.obs.slice().reverse(); // oldest first for the charts
  const labels = obs.map(o => localKey(new Date(o.timestamp)));
  const get = (o, key, convert) => (o[key]?.value == null ? null : convert(o[key].value));
  const temp = obs.map(o => get(o, "temperature", cToF));

  drawStationWind(); // hourly wind bars and the wind rose, over the period picked above them

  const tempOptions = stationOptions(labels, { title: { display: true, text: "°F" } });
  tempOptions.plugins.tooltip.callbacks.label = ctx => `${ctx.dataset.label}: ${r0(ctx.parsed.y)}°F`;
  makeChart("chart-st-temp", {
    type: "line",
    data: {
      labels,
      datasets: [
        { label: "Temperature", data: temp, borderColor: "#ff7a5c", borderWidth: 2, pointRadius: 0, spanGaps: true,
          segment: { borderColor: ctx => (ctx.p1.parsed.y <= 32 ? "#7aa8ff" : "#ff7a5c") } },
        { label: "Freezing (32°F)", data: obs.map(() => 32), borderColor: "rgba(201,212,226,0.45)", borderWidth: 1, pointRadius: 0 },
      ],
    },
    options: tempOptions,
  });

  // One small chart for everything else the station reports, just above the readings table
  const extras = STATION_EXTRAS.filter(m => s.obs.some(o => o[m.key]?.value != null));
  Object.keys(charts).filter(id => id.startsWith("chart-st-x-")).forEach(id => { charts[id].destroy(); delete charts[id]; });
  document.getElementById("st-extra").innerHTML = extras.map(m => `<section class="card">
      <h2>${m.head} <span class="muted small">(${s.name} · ${s.elevation_ft.toLocaleString()} ft)</span></h2>
      <div class="chart-wrap"><canvas id="chart-st-x-${m.key}"></canvas></div>
      <p class="source">${STATION_SOURCE}</p>
    </section>`).join("");
  for (const m of extras) {
    const options = stationOptions(labels, { beginAtZero: !!m.zero, title: { display: true, text: m.unit } }, 12);
    options.plugins.legend.display = false;
    options.plugins.tooltip.callbacks.label = ctx => `${m.head}: ${m.fmt(ctx.parsed.y)}`;
    makeChart(`chart-st-x-${m.key}`, {
      type: m.bars ? "bar" : "line",
      data: {
        labels,
        datasets: [{ label: m.head, data: obs.map(o => get(o, m.key, m.convert)), borderColor: m.color,
          backgroundColor: m.bars ? m.color : m.color + "26", fill: !!m.zero, borderWidth: m.bars ? 0 : 2,
          pointRadius: 0, spanGaps: true }],
      },
      options,
    });
  }

  // Reading-by-reading table, newest first, with only the columns this station reports
  const columns = [
    { head: "Temp", key: "temperature", fmt: v => `${r0(cToF(v))}°F` },
    { head: "Wind", key: "windSpeed", fmt: v => `${r0(kmhToMph(v))} mph` },
    { head: "Gust", key: "windGust", fmt: v => `${r0(kmhToMph(v))} mph` },
    { head: "From", key: "windDirection", fmt: v => `${compass(v)} (${r0(v)}°)` },
    ...STATION_EXTRAS.map(m => ({ head: m.head, key: m.key, fmt: v => m.fmt(m.convert(v)) })),
  ].filter(c => s.obs.some(o => o[c.key]?.value != null));
  document.querySelector("#station-log thead").innerHTML =
    `<tr><th>Measured</th>${columns.map(c => `<th>${c.head}</th>`).join("")}</tr>`;
  document.querySelector("#station-log tbody").innerHTML = s.obs.map(o => `<tr>
      <td>${new Date(o.timestamp).toLocaleString([], { weekday: "short", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })}</td>
      ${columns.map(c => `<td>${o[c.key]?.value == null ? "–" : c.fmt(o[c.key].value)}</td>`).join("")}
    </tr>`).join("");
}

// Compares the model's recent wind for the Mt Baldy point with what a summit station measured,
// to show how far the wind behind the Baldy roses can be trusted.
async function checkRidgeWind(results) {
  const note = document.getElementById("station-check");
  const hasWind = r => r && r.obs.some(o => o.windSpeed?.value != null);
  const st = AREA.ridgeStations.map(id => results.find(r => r.id === id)).find(hasWind);
  if (!st) return;
  const loc = locations.find(l => l.id === AREA.ridgePoint) ?? locations[0];

  // Measured wind averaged into hours, keyed by the UTC hour ("2026-10-12T00")
  const byHour = {};
  for (const o of st.obs) {
    if (o.windSpeed?.value != null) (byHour[o.timestamp.slice(0, 13)] ||= []).push(kmhToMph(o.windSpeed.value));
  }
  const p = new URLSearchParams({
    ...pointParams([loc]),
    timezone: "GMT",
    hourly: "wind_speed_10m",
    models: "ncep_gfs_seamless",
    past_days: 3,
    forecast_days: 1,
    wind_speed_unit: "mph",
  });
  const h = (await apiJson("https://api.open-meteo.com/v1/forecast?" + p, { cache: "no-store" })).hourly;
  const pairs = [];
  h.time.forEach((t, i) => {
    const seen = byHour[t.slice(0, 13)];
    if (seen && h.wind_speed_10m[i] != null) pairs.push([seen.reduce((a, b) => a + b, 0) / seen.length, h.wind_speed_10m[i]]);
  });
  if (pairs.length < 12) return;
  const mean = k => pairs.reduce((a, pair) => a + pair[k], 0) / pairs.length;
  const miss = pairs.reduce((a, [seen, model]) => a + Math.abs(model - seen), 0) / pairs.length;
  note.textContent = `Model check: over the last ${pairs.length} hours the wind measured at ${st.name} averaged ` +
    `${r0(mean(0))} mph. The model's wind for the ${loc.name} point averaged ${r0(mean(1))} mph over the same hours, ` +
    `and was off by about ${r0(miss)} mph in a typical hour.`;
}

// ---------- Backcountry Ski Metrics: PRISM-downscaled Snow Summary (Beta) ----------
// A trial of the statistical downscaling of Lewis & Steenburgh (2017), as in the University of
// Utah Snow Ensemble. A model's precipitation is the average over its grid box, so each model's is
// multiplied by how much wetter the forecast point is than a box one grid wide around it, in
// PRISM's 1991–2020 normals: factor = PRISM at the point ÷ PRISM's mean over the box. The factors
// (per point, model and month, kept to 0.5–3.0) are worked out once by scripts/prism_factors.py
// into data/prism-factors.json. The fine models' boxes (2.5–3 km) are barely bigger than the
// point, so their factors are near 1; the coarse ensembles' are 1.2–2.2 at Alta.
// It only draws on this tab and changes nothing the other tabs show. Turn it off with DOWNSCALE_BETA.
const DOWNSCALE_BETA = true;
if (!DOWNSCALE_BETA) document.querySelectorAll(".ds-beta").forEach(el => el.remove());
// The deterministic models, fetched one by one so each gets the factor for its own grid. HRRR and
// GFS are separate here (the rest of the page uses Open-Meteo's GFS + HRRR blend as one model), so
// the blended average below is of up to four models, not the Forecast tab's three.
const DS_MODELS = [
  { key: "hrrr", api: "ncep_hrrr_conus", name: "HRRR", color: "#ff8a5c", dash: [] },
  { key: "gfs", api: "ncep_gfs013", name: "GFS", color: "#ff6fae", dash: [8, 3, 2, 3] },
  { key: "nam", api: "ncep_nam_conus", name: "NAM", color: "#6cc3ff", dash: [2, 3] },
  { key: "nbm", api: "ncep_nbm_conus", name: "NBM", color: "#ffd166", dash: [6, 3] },
];
// The ensembles on the plume chart. The GEFS comes on two grids: 0.25° for its first ~10.5 days,
// then 0.5° to Day 16. Each member takes its 0.25° value while there is one and its 0.5° value
// after, each times the factor for its own grid. `suffix` ends the member's key in the response.
const DS_ENSEMBLES = [
  { name: "GEFS", color: "#5fd3a3", parts: [
    { api: "ncep_gefs025", key: "gefs025", suffix: "ncep_gefs025" },
    { api: "ncep_gefs05", key: "gefs05", suffix: "ncep_gefs05" },
  ] },
  { name: "ECMWF ENS", color: "#b388ff", parts: [{ api: "ecmwf_ifs025", key: "ecmwf_ens", suffix: "ecmwf_ifs025_ensemble" }] },
];
const DS_PERIODS = [{ label: "24 h", hours: 24 }, { label: "72 h", hours: 72 }, { label: "7 days", hours: 168 }, { label: "16 days", hours: 384 }];
let dsFactors = null;      // data/prism-factors.json
const dsGrids = new Map(); // month (1–12) -> that month's PRISM normals over the Map's region, for spots off locations.json
const dsModels = new Map(); // location id -> its { det, ens } downloads
let dsPoint = 0;           // the forecast point shown: an index into `locations`
const dsShowing = () => !document.getElementById("view-metrics").hidden;

async function showDownscale() {
  if (!DOWNSCALE_BETA) return;
  const status = document.getElementById("ds-status");
  if (!locations.length || !locRows[0]?.length) { status.textContent = "Waiting for the forecast to load…"; return; }
  try {
    dsFactors ??= await apiJson(track(["metrics"], "data/prism-factors.json"));
  } catch {
    status.textContent = "No downscaling factors yet (run scripts/prism_factors.py to make data/prism-factors.json).";
    return;
  }
  drawDsPoints();
  const li = dsPoint, loc = locations[li], rows = locRows[li];
  document.querySelectorAll(".ds-point-name").forEach(el => { el.textContent = loc.name; });
  // The page's times are already Mountain Time, so the month is the forecast's first hour's
  const month = Number(rows[0].time.slice(5, 7));
  let fac;
  try {
    fac = await dsFactorsAt(loc, month);
  } catch (err) {
    console.warn("PRISM normals unavailable", err);
    status.textContent = "Couldn't load the PRISM normals right now.";
    return;
  }
  if (li !== dsPoint) return; // another point was picked meanwhile
  if (!fac) {
    const r = dsFactors.region;
    status.textContent = `${loc.name} is outside the area the PRISM factors cover (${r.south}° to ${r.north}° N, ` +
      `${-r.west}° to ${-r.east}° W: Provo to Ogden, the Great Salt Lake's shore to Kamas), so there is nothing to downscale with.`;
    document.getElementById("ds-table").innerHTML = "";
    ["ds-note", "ds-ratio-note", "ds-plume-key", "ds-plume-note"].forEach(id => { document.getElementById(id).textContent = ""; });
    for (const id of ["chart-ds-plume", "chart-ds-summary"]) { charts[id]?.destroy(); delete charts[id]; }
    return;
  }
  let m = dsModels.get(loc.id);
  if (!m) {
    status.textContent = `Loading the models for ${loc.name}…`;
    const params = { ...pointParams([loc]), forecast_days: 16, precipitation_unit: "inch" };
    try {
      const [det, ens, levels, history] = await Promise.all([
        apiJson(track(["metrics"], "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
          ...params, hourly: "precipitation,snowfall_water_equivalent", models: DS_MODELS.map(d => d.api).join(",") })), { cache: "no-store" }),
        apiJson(track(["metrics"], "https://ensemble-api.open-meteo.com/v1/ensemble?" + new URLSearchParams({
          ...params, hourly: "snowfall_water_equivalent", models: DS_ENSEMBLES.flatMap(e => e.parts.map(p => p.api)).join(",") })), { cache: "no-store" }),
        apiJson(track(["metrics"], dsRatioUrl(loc)), { cache: "no-store" }),
        // The past days on the Snow Summary chart: the page's own record for its main point, and
        // the same record fetched for any other (none if it fails)
        li === 0 && snowHistory.length ? snowHistory
          : apiJson(historyUrl(loc), { cache: "no-store" }).then(rowsOf).catch(() => []),
      ]);
      m = { det, ens, ratios: dsRatios(levels, loc), history };
      dsModels.set(loc.id, m);
    } catch (err) {
      console.warn("Downscaled models unavailable", err);
      if (li === dsPoint) status.textContent = "Couldn't load the models right now.";
      return;
    }
    if (li !== dsPoint) return;
  }
  status.textContent = "";
  drawDownscale(li, month, fac, m);
}

// One button per forecast point of the resort (none on a spot from the Map, which has only itself)
function drawDsPoints() {
  const bar = document.getElementById("ds-points");
  bar.style.display = locations.length < 2 ? "none" : ""; // .range-bar's display: flex outranks `hidden`
  bar.innerHTML = '<span class="muted small">Forecast point</span>' + locations.map((l, i) =>
    `<button type="button" class="range-btn${i === dsPoint ? " active" : ""}" data-point="${i}" aria-pressed="${i === dsPoint}">` +
    `${escHtml(l.name)} · ${l.elevation_ft.toLocaleString()} ft</button>`).join("");
  bar.onclick = e => {
    const btn = e.target.closest("[data-point]");
    if (!btn || Number(btn.dataset.point) === dsPoint) return;
    dsPoint = Number(btn.dataset.point);
    showDownscale();
  };
}

// This month's PRISM value (mm) and factors at the point's exact latitude and longitude. A forecast
// point in locations.json has its factors saved by scripts/prism_factors.py; anywhere else (a spot
// from the Map) they are worked out here from that month's normals in exactly the same way: PRISM
// in the 800 m cell the point falls in ÷ the mean of the cells whose centres lie inside a box one
// model grid wide, centred on the point. null outside the region the normals are saved for.
async function dsFactorsAt(loc, month) {
  const saved = dsFactors.points[loc.id];
  if (saved && saved.lat === loc.lat && saved.lon === loc.lon) {
    const pick = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v[month - 1]]));
    return { mm: saved.prism_mm[month - 1], factors: pick(saved.factors), unclamped: pick(saved.unclamped), saved: true };
  }
  const reg = dsFactors.region, g = reg.grid;
  if (loc.lat < reg.south || loc.lat > reg.north || loc.lon < reg.west || loc.lon > reg.east) return null;
  if (!dsGrids.has(month)) {
    const file = reg.files.replace("MM", String(month).padStart(2, "0"));
    dsGrids.set(month, fetch(file).then(r => {
      if (!r.ok) throw new Error(`${file} returned ${r.status}`);
      return r.arrayBuffer();
    }).then(b => new Uint16Array(b)) // little-endian, as every browser is
      .catch(err => { dsGrids.delete(month); throw err; }));
  }
  const cells = await dsGrids.get(month);
  const value = (r, c) => { const v = cells[r * g.cols + c]; return v === g.nodata || v == null ? null : v / g.scale; };
  const at = value(Math.floor((g.north - loc.lat) / g.res), Math.floor((loc.lon - g.west) / g.res));
  if (at == null) return null;
  const kmLat = dsFactors.km_per_deg, kmLon = kmLat * Math.cos(loc.lat * Math.PI / 180);
  const factors = {}, unclamped = {};
  for (const [key, grid] of Object.entries(dsFactors.grids)) {
    const halfLat = grid.deg ? grid.deg / 2 : grid.km / 2 / kmLat;
    const halfLon = grid.deg ? grid.deg / 2 : grid.km / 2 / kmLon;
    const c0 = Math.ceil((loc.lon - halfLon - g.west) / g.res - 0.5), c1 = Math.floor((loc.lon + halfLon - g.west) / g.res - 0.5);
    const r0 = Math.ceil((g.north - loc.lat - halfLat) / g.res - 0.5), r1 = Math.floor((g.north - loc.lat + halfLat) / g.res - 0.5);
    let sum = 0, n = 0;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const v = value(r, c);
        if (v != null) { sum += v; n++; }
      }
    }
    const raw = n && sum > 0 ? at / (sum / n) : 1;
    unclamped[key] = Math.round(raw * 1000) / 1000;
    factors[key] = Math.min(Math.max(unclamped[key], dsFactors.clamp[0]), dsFactors.clamp[1]);
  }
  return { mm: at, factors, unclamped, saved: false };
}

// The Kuchera ratio for this tab only: the same as the rest of the page (kucheraSLR, the warmest
// of the 2 m temperature and the 700–500 hPa temperatures) except that a pressure level lying below
// the point's ground is left out. 700 hPa sits at about 3,000–3,150 m (9,900–10,300 ft), so on a
// summit like Mt Baldy (11,068 ft) the rest of the page lets that warmer air beneath the point set
// the ratio. `h` is a gfs_seamless hourly block with temperature_* and geopotential_height_* for
// DS_LEVELS. Returns Map(time -> { ratio, skipped: how many levels were below ground }).
const DS_LEVELS = [700, 650, 600, 550, 500];
const dsRatioUrl = loc => "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
  ...pointParams([loc]), forecast_days: 16, models: "gfs_seamless", temperature_unit: "fahrenheit",
  hourly: ["temperature_2m", ...DS_LEVELS.map(l => `temperature_${l}hPa`), ...DS_LEVELS.map(l => `geopotential_height_${l}hPa`)].join(","),
});
function dsRatios(data, loc) {
  const h = data.hourly;
  const ground = loc.elevation_ft * 0.3048;
  // Heights come in metres unless the request asked for imperial units; checked rather than assumed
  const toM = data.hourly_units?.[`geopotential_height_${DS_LEVELS[0]}hPa`] === "ft" ? 0.3048 : 1;
  return new Map(h.time.map((t, i) => {
    let skipped = 0;
    const temps = [h.temperature_2m?.[i]];
    for (const l of DS_LEVELS) {
      const z = h[`geopotential_height_${l}hPa`]?.[i];
      if (z != null && z * toM < ground) { skipped++; continue; } // below the point's ground
      temps.push(h[`temperature_${l}hPa`]?.[i]);
    }
    return [t, { ratio: kucheraSLR(temps, snowRatioCap(data.latitude, data.longitude)), skipped }];
  }));
}

// Writes each bold line's total and factor where the line ends (dataset `endLabel`), moving
// labels up or down so none overlap
const dsEndLabels = {
  id: "dsEndLabels",
  afterDatasetsDraw(chart) {
    const g = chart.ctx, area = chart.chartArea, H = 14;
    g.save();
    g.font = "600 11px " + Chart.defaults.font.family;
    g.textBaseline = "middle";
    g.lineWidth = 3;
    g.strokeStyle = "#1d1e21"; // card background, so the text stays readable over other lines
    const wanted = [];
    chart.data.datasets.forEach((d, idx) => {
      if (!d.endLabel || !chart.isDatasetVisible(idx)) return;
      let last = d.data.length - 1;
      while (last >= 0 && d.data[last] == null) last--;
      if (last < 0) return;
      const pt = chart.getDatasetMeta(idx).data[last];
      const text = d.endLabel(d.data[last]);
      const w = g.measureText(text).width + 6;
      // Written to the left of where the line ends, but never past either edge of the plot
      const right = Math.max(Math.min(pt.x - 4, area.right - 2), area.left + w);
      wanted.push({ text, right, left: right - w, lineY: pt.y, color: d.borderColor });
    });
    // Highest line first; each label tries just above its line, then further away each way
    wanted.sort((a, b) => a.lineY - b.lineY);
    const placed = [];
    for (const l of wanted) {
      const free = y => y - H / 2 >= area.top && y + H / 2 <= area.bottom &&
        placed.every(p => p.right < l.left || p.left > l.right || Math.abs(p.y - y) >= H);
      for (let k = 0; k < 40; k++) {
        const y = l.lineY - 9 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * H;
        if (free(y)) { placed.push({ ...l, y }); break; }
      }
    }
    for (const l of placed) {
      g.textAlign = "right";
      g.strokeText(l.text, l.right, l.y);
      g.fillStyle = l.color;
      g.fillText(l.text, l.right, l.y);
    }
    g.restore();
  },
};

function drawDownscale(li, month, fac, { det: detData, ens: ensData, ratios, history }) {
  const loc = locations[li];
  const rows = locRows[li];
  const monthName = new Date(2000, month - 1, 1).toLocaleString([], { month: "long" });
  const factor = key => fac.factors[key];
  // Every hour from now on; snow from snow water with this tab's Kuchera ratio (dsRatios: levels
  // below the ground left out), the rest of the page's where it has none, 10 to 1 past the end
  const times = rows.map(r => r.time);
  const ratio = new Map(rows.map(r => [r.time, ratios.get(r.time)?.ratio ?? r.kuchera]));
  const onTimes = h => { const at = new Map(h.time.map((t, i) => [t, i])); return arr => times.map(t => (arr && at.has(t) ? arr[at.get(t)] : null)); };

  // Deterministic models: raw and downscaled hourly snow water and snow
  const pickDet = onTimes(detData.hourly);
  const det = DS_MODELS.map(m => {
    const f = factor(m.key);
    const water = pickDet(detData.hourly[`snowfall_water_equivalent_${m.api}`]);
    const precip = pickDet(detData.hourly[`precipitation_${m.api}`]);
    const scaled = water.map(w => (w == null ? null : w * f));
    const snowOf = ws => ws.map((w, i) => (w == null ? null : w * (ratio.get(times[i]) ?? 10)));
    return { ...m, factor: f, precip, precipDs: precip.map(p => (p == null ? null : p * f)),
      swe: water, sweDs: scaled, snow: snowOf(water), snowDs: snowOf(scaled) };
  }).filter(m => m.swe.some(v => v != null));
  if (!det.length) { document.getElementById("ds-status").textContent = "None of the models has data for this point right now."; return; }
  // The blended average: the hour-by-hour mean of the models that still have data, as on the Forecast tab
  const blend = { name: "Blend (average)", factor: null };
  for (const k of ["swe", "sweDs", "snow", "snowDs", "precip", "precipDs"]) blend[k] = averageAcross(det, k, 1);

  // Snow Summary table: each period's total, raw → downscaled
  const total = (vals, n) => {
    const part = vals.slice(0, n);
    return { sum: part.reduce((a, v) => a + (v || 0), 0), partial: part.some(v => v == null) };
  };
  const cell = (s, n) => {
    const raw = total(s.snow, n), ds = total(s.snowDs, n);
    if (!s.snow.slice(0, n).some(v => v != null)) return `<td class="muted">–</td>`;
    const ends = raw.partial ? ` class="muted" title="${s.name} ends before this period does: total through its last hour"` : "";
    return `<td${ends}>${r1(raw.sum)}" → <b>${r1(ds.sum)}"</b>${raw.partial ? "*" : ""}</td>`;
  };
  const grid = key => { const g = dsFactors.grids[key]; return g.km ? `${g.km} km` : `${+g.deg.toFixed(3)}°`; };
  document.getElementById("ds-table").innerHTML = `<thead><tr><th>Model</th><th>Grid</th><th>Factor (${monthName})</th>` +
    DS_PERIODS.map(p => `<th>${p.label}</th>`).join("") + `</tr></thead><tbody>` +
    det.map(m => `<tr><td>${m.name}</td><td>${grid(m.key)}</td><td>×${m.factor.toFixed(2)}</td>${DS_PERIODS.map(p => cell(m, p.hours)).join("")}</tr>`).join("") +
    `<tr class="ds-blend"><td><b>${blend.name}</b></td><td></td><td></td>${DS_PERIODS.map(p => cell(blend, p.hours)).join("")}</tr></tbody>`;
  const blendWater = n => `${r2(total(blend.swe, n).sum)}" → ${r2(total(blend.sweDs, n).sum)}"`;
  const clamped = Object.keys(fac.factors).filter(k => fac.factors[k] !== fac.unclamped[k]);
  document.getElementById("ds-note").innerHTML =
    `Each cell is raw snow → <b>downscaled</b> snow for ${escHtml(loc.name)} (${loc.elevation_ft.toLocaleString()} ft), from now. ` +
    `* the model ends before the period does. Blend snow water: 72 h ${blendWater(72)}, 16 days ${blendWater(384)}. ` +
    `The blend counts HRRR and GFS as separate models while both run, so it is not the Forecast tab's average. ` +
    `Factors worked out at this point's exact position (${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}), where PRISM's ${monthName} normal is ` +
    `${r1(fac.mm)} mm (${r2(fac.mm / 25.4)}")` +
    (clamped.length ? `; held to ${dsFactors.clamp.join("–")}: ${clamped.map(k => `${dsFactors.grids[k].name} (×${fac.unclamped[k].toFixed(2)} before)`).join(", ")}` : "") + ".";

  // How this tab's snow ratio compares with the rest of the page's, over the forecast's snow
  // (each hour weighted by its downscaled snow water)
  let water = 0, here = 0, there = 0, skippedHours = 0;
  rows.forEach((r, i) => {
    if (ratios.get(r.time)?.skipped) skippedHours++;
    const w = blend.sweDs[i];
    if (!(w > 0)) return;
    water += w; here += w * ratio.get(r.time); there += w * r.kuchera;
  });
  const below = DS_LEVELS.filter(l => rows.some(r => (ratios.get(r.time)?.skipped ?? 0) > DS_LEVELS.indexOf(l)));
  document.getElementById("ds-ratio-note").textContent = !skippedHours
    ? `Snow ratio: every pressure level is above ${loc.name}'s ground, so the Kuchera ratio is the same as on the other tabs.`
    : `Snow ratio: ${below.map(l => `${l} hPa`).join(" and ")} ${below.length > 1 ? "are" : "is"} below ${loc.name}'s ground in ` +
      `${Math.round(100 * skippedHours / rows.length)}% of the forecast hours and left out of the Kuchera ratio here` +
      (water > 0 ? `. Over the forecast's snow that gives ${ratioText(here / water)}, against ${ratioText(there / water)} with every level counted (the other tabs).` : ".");

  // Snow Summary chart, as on the Forecast tab, from the downscaled blend. The past days are the
  // same GFS + HRRR record as there, not downscaled.
  summaryChart({ id: "ds-summary", rows, history,
    avg: { snow: blend.snowDs, swe: blend.sweDs, rain: blend.precipDs.map((p, i) => (p == null ? null : Math.max(0, p - (blend.sweDs[i] ?? 0)))) } });

  // Plume chart: every ensemble member's downscaled running total, thin, in its family's colour;
  // each family's mean thick; the deterministic models' downscaled totals dashed; the blend white.
  // The bold lines carry their total and factor at their ends (dsEndLabels), the key and the tooltip.
  const famFactor = fam => fam.parts.map(p => `×${factor(p.key).toFixed(2)}`).join("→");
  const pickEns = onTimes(ensData.hourly);
  const memberKeys = suffix => Object.keys(ensData.hourly)
    .filter(k => k.startsWith("snowfall_water_equivalent") && k.endsWith(`_${suffix}`))
    .map(k => [k.replace(`_${suffix}`, "").replace("snowfall_water_equivalent", "") || "_control", k]);
  const toSnow = (w, i) => (w == null ? null : w * (ratio.get(times[i]) ?? 10));
  const sets = [];
  const familyNotes = [];
  for (const fam of DS_ENSEMBLES) {
    // One running total per member, joining the family's grids hour by hour
    const members = new Map();
    for (const part of fam.parts) {
      const f = factor(part.key);
      for (const [member, key] of memberKeys(part.suffix)) {
        const vals = pickEns(ensData.hourly[key]).map(w => (w == null ? null : w * f));
        const have = members.get(member);
        members.set(member, have ? have.map((v, i) => v ?? vals[i]) : vals);
      }
    }
    const runs = [...members.values()].map(w => cumulative(w.map(toSnow)));
    if (!runs.length) continue;
    runs.forEach((data, n) => sets.push({ label: `${fam.name} member ${n}`, data, borderColor: fam.color + "59",
      borderWidth: 1, pointRadius: 0, order: 3, isMember: true }));
    const mean = times.map((_, i) => { const v = runs.map(r => r[i]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; });
    sets.push({ label: `${fam.name} mean (${runs.length} members, ${famFactor(fam)})`, data: mean, borderColor: fam.color, backgroundColor: fam.color,
      borderWidth: 4, pointRadius: 0, order: 1, endLabel: v => `${fam.name} ${r1(v)}" ${famFactor(fam)}` });
    familyNotes.push(`${fam.name} ${fam.parts.map(p => `×${factor(p.key).toFixed(2)} (${grid(p.key)})`).join(" then ")}`);
  }
  det.forEach(m => sets.push({ label: `${m.name} (downscaled ×${m.factor.toFixed(2)})`, data: cumulative(m.snowDs), borderColor: m.color, backgroundColor: m.color,
    borderWidth: 2, borderDash: m.dash, pointRadius: 0, order: 0, endLabel: v => `${m.name} ${r1(v)}" ×${m.factor.toFixed(2)}` }));
  sets.push({ label: "Blend (downscaled)", data: cumulative(blend.snowDs), borderColor: "#ffffff", backgroundColor: "#ffffff",
    borderWidth: 3, pointRadius: 0, order: 0, endLabel: v => `Blend ${r1(v)}"` });

  const o = baseOptions({ y: { beginAtZero: true, position: "right", title: { display: true, text: "total snow (in)" } } }, 24);
  o.animation = false; // over a hundred lines
  o.plugins.legend.display = false; // the key under the chart
  o.plugins.tooltip.filter = item => !item.dataset.isMember;
  o.plugins.tooltip.itemSort = (a, b) => b.parsed.y - a.parsed.y;
  o.plugins.tooltip.callbacks.label = ctx => `${ctx.dataset.label}: ${r1(ctx.parsed.y)}"`;
  o.scales.x.title = { display: true, text: "Mountain Time" };
  makeChart("chart-ds-plume", { type: "line", data: { labels: times, datasets: sets }, options: o, plugins: [dsEndLabels] });

  const swatch = (color, width, dash = []) => `<svg viewBox="0 0 34 10" aria-hidden="true"><line x1="0" y1="5" x2="34" y2="5" ` +
    `style="stroke:${color}" stroke-width="${width}" stroke-dasharray="${dash.join(" ")}"/></svg>`;
  document.getElementById("ds-plume-key").innerHTML =
    DS_ENSEMBLES.map(f => `<span>${swatch(f.color + "80", 1)}${f.name} members</span><span>${swatch(f.color, 4)}${f.name} mean ${famFactor(f)}</span>`).join("") +
    det.map(m => `<span>${swatch(m.color, 2, m.dash)}${m.name} ×${m.factor.toFixed(2)}</span>`).join("") +
    `<span>${swatch("#ffffff", 3)}Blend</span>`;
  document.getElementById("ds-plume-note").textContent =
    `Downscaled with ${monthName}'s factors: ${familyNotes.join(" · ")} · ` + det.map(m => `${m.name} ×${m.factor.toFixed(2)}`).join(" · ") + ".";
}

// ---------- Refresh button to the left of the resort tabs ----------
// Refreshes only the tab that is open. Forecast gathers its forecast, model averages, model
// record, measured snow and NWS text again; Spaghettis the model comparison; Weather Stations the
// station readings; Cams reloads its pictures. apiJson() only really downloads what is over three
// minutes old, so if none of the open tab's downloads is that old yet the button just says so.
const TAB_REFRESH = {
  forecast: () => {
    const loc = locations[0];
    loadNws(loc);
    loadModels(locations);
    loadHistory(loc).catch(err => console.warn("Snow history unavailable", err));
    loadMeasured().catch(err => console.warn("Measured snow unavailable", err));
    return loadForecast();
  },
  models: () => loadModels(locations),
  stations: () => loadStations(),
  "machine-learning": () => { mlData = null; mlEnsemble = null; return showMachineLearning(); },
  metrics: () => { dsModels.clear(); return showDownscale(); },
};
document.getElementById("refresh").addEventListener("click", () => {
  const note = document.getElementById("refresh-note");
  const say = text => {
    note.textContent = text;
    clearTimeout(note.timer);
    note.timer = setTimeout(() => { note.textContent = ""; }, 5000);
  };
  const view = ["forecast", "machine-learning", "metrics", "models", "stations", "cams", "guide", "info", "mapguide"]
    .find(v => !document.getElementById(`view-${v}`).hidden);
  if (view === "cams") { drawMountainCams(); say("Pictures reloaded."); return; }
  if (!TAB_REFRESH[view]) { say("Nothing on this tab to refresh."); return; }
  const times = [...tabDownloads[view]].map(u => apiFetchedAt.get(u)).filter(t => t != null);
  const wait = times.length ? API_FRESH_MS - (Date.now() - Math.min(...times)) : 0;
  if (wait > 0) {
    const mins = Math.ceil(wait / 60000);
    say(`Up to date. New data can be fetched in ${mins} minute${mins === 1 ? "" : "s"}.`);
    return;
  }
  Promise.resolve(TAB_REFRESH[view]()).then(() => say("Refreshed."))
    .catch(err => { console.warn("Refresh failed", err); say("Couldn't refresh right now."); });
});

// ---------- Refresh button beside "Storm Results" / "Weather Cameras" ----------
// Storm Results downloads every resort's measured snow and model record again, but, like the
// button beside a resort's name, only once three minutes have passed since the last download;
// before that it just says so. Weather Cameras reloads its pictures straight away (UDOT updates
// them about once a minute and they count against no limit).
document.getElementById("global-refresh").addEventListener("click", () => {
  const note = document.getElementById("global-refresh-note");
  const say = text => {
    note.textContent = text;
    clearTimeout(note.timer);
    note.timer = setTimeout(() => { note.textContent = ""; }, 5000);
  };
  if (!document.getElementById("view-cameras").hidden) {
    drawCameras();
    say("Pictures reloaded.");
    return;
  }
  // The Map has nothing to refresh: a spot's forecast is fetched fresh each time it is clicked
  if (!document.getElementById("view-map").hidden) {
    say("Click a spot on the map for its latest forecast.");
    return;
  }
  if (!document.getElementById("view-skimap").hidden) {
    say("Click a spot on the map to add a ski line.");
    return;
  }
  if (!document.getElementById("view-skilines").hidden) {
    renderSkiLines(true).then(() => say("Refreshed.")).catch(() => say("Couldn't refresh right now."));
    return;
  }
  if (!document.getElementById("view-udot").hidden) {
    loadUdot().then(() => say("Refreshed.")).catch(() => say("Couldn't refresh right now."));
    return;
  }
  // Weather Stations redraws straight away; readings under three minutes old come from the saved copy
  if (!document.getElementById("view-allstations").hidden) {
    allStationsShown = false;
    renderAllStations().then(() => say("Refreshed.")).catch(err => console.warn("Refresh failed", err));
    return;
  }
  const mountains = !document.getElementById("view-mountains").hidden;
  const favorites = !document.getElementById("view-favorites").hidden;
  const urls = favorites ? favUrls : mountains ? mountainUrls : stormUrls;
  const times = urls.map(u => apiFetchedAt.get(u)).filter(t => t != null);
  const wait = times.length ? API_FRESH_MS - (Date.now() - Math.min(...times)) : 0;
  if (wait > 0) {
    const mins = Math.ceil(wait / 60000);
    say(`Up to date. New data can be fetched in ${mins} minute${mins === 1 ? "" : "s"}.`);
    return;
  }
  const redraw = favorites ? () => renderFavorites(true)
    : mountains ? () => { mountainsShown = false; return renderMountainForecasts(); }
    : () => { stormResultsShown = false; return renderStormResults(); };
  redraw().then(() => say("Refreshed.")).catch(err => console.warn("Refresh failed", err));
});

// ---------- Forecast / Info tabs ----------
// The drop-down menu also closes on a click anywhere else, or on Escape
const menus = [...document.querySelectorAll("details.menu")];
// Guide & Info in the menu: its name or its arrow opens and closes its pages under it
const GUIDE_VIEWS = ["guide", "info", "mapguide"];
const guideList = document.getElementById("guide-list");
const guideToggles = [document.getElementById("guide-toggle"), guideList.previousElementSibling.querySelector(".sub-toggle")];
const showGuideList = open => {
  guideList.hidden = !open;
  guideToggles.forEach(b => b.setAttribute("aria-expanded", open));
};
guideToggles.forEach(b => b.addEventListener("click", () => showGuideList(guideList.hidden)));
document.addEventListener("click", e => menus.forEach(m => { if (!m.contains(e.target)) m.open = false; }));
document.addEventListener("keydown", e => { if (e.key === "Escape") menus.forEach(m => { m.open = false; }); });
document.querySelectorAll(".tab[data-view]").forEach(btn => btn.addEventListener("click", () => {
  const view = btn.dataset.view;
  for (const v of ["forecast", "machine-learning", "metrics", "models", "stations", "cams", "guide", "info", "favorites", "storms", "mountains", "cameras", "allstations", "udot", "map", "skimap", "skilines", "routes", "mapguide"]) document.getElementById(`view-${v}`).hidden = v !== view;
  document.querySelectorAll(".tab[data-view]").forEach(b => {
    b.classList.toggle("active", b === btn);
    b.setAttribute("aria-pressed", b === btn);
  });
  // The menu closes after a pick; Guide & Info lights up, and stays open, while one of its pages is showing
  menus.forEach(m => { m.open = false; });
  const inGuide = GUIDE_VIEWS.includes(view);
  document.getElementById("guide-toggle").classList.toggle("active", inGuide);
  if (inGuide) showGuideList(true);
  // Storm Results and Weather Cameras cover every resort, so the header shows their name instead
  const global = { favorites: "Favorites", storms: "Storm Results", mountains: "Forecast Summaries", cameras: "Weather Cameras", allstations: "Weather Stations", udot: "UDOT", map: "Map", skimap: "Ski Line Map", skilines: "Ski Lines", routes: "Routes", mapguide: "Map Guide" }[view];
  document.body.classList.toggle("global-mode", !!global);
  document.body.classList.toggle("map-mode", view === "map" || view === "skimap"); // nothing under the map
  document.getElementById("global-title").textContent = global || "";
  document.querySelector("#area-menu summary").classList.toggle("active", !!global);
  // "Alta Forecast" in that menu is ticked while Alta's own page is showing
  document.getElementById("resort-forecasts").classList.toggle("active", !global && !POINT && AREA_KEY === "alta");
  renderListMenu(); // the open list is highlighted in the menu only while its page shows
  if (view === "favorites") renderFavorites().catch(err => console.warn("List unavailable", err));
  if (view === "storms") renderStormResults().catch(err => console.warn("Storm results unavailable", err));
  if (view === "mountains") renderMountainForecasts().catch(err => console.warn("Mountain forecasts unavailable", err));
  if (view === "allstations") renderAllStations().catch(err => console.warn("Weather stations unavailable", err));
  if (view === "stations") homeStationDetail(); // back from the Weather Stations page, if it was open there
  if (view === "machine-learning") showMachineLearning();
  if (view === "metrics") showDownscale();
  showCameras(view === "cameras");
  showMountainCams(view === "cams");
  showMap(view === "map");
  showUdot(view === "udot");
  showSkiMap(view === "skimap");
  if (view === "skilines") renderSkiLines().catch(err => console.warn("Ski lines unavailable", err));
  if (view === "routes") renderRoutes();
  // Beside the title on either ski page, a button to the other one
  const jump = document.getElementById("ski-jump");
  jump.hidden = view !== "skimap" && view !== "skilines";
  jump.textContent = view === "skimap" ? "Ski Lines →" : "Ski Line Map →";
  jump.dataset.to = view === "skimap" ? "skilines" : "skimap";
  // Keep the tab in the address, so a reload or a switch of resort comes back to it. Picking a
  // tab is a step in the browser's history, so Back returns to the tab before; a tab opened by
  // the address itself or by Back/Forward only rewrites the current step.
  // The site's plain address opens the Ski Line Map, so the Forecast tab there takes Alta's own address
  const url = location.pathname + (view === "forecast" && !location.search ? "?area=alta" : location.search) + (view === "forecast" ? "" : `#${view}`);
  if (restoringView || url === location.pathname + location.search + location.hash) {
    history.replaceState(history.state, "", url);
  } else {
    history.pushState({ backOk: true }, "", url); // the step before this one is on this site
  }
  updateBack();
  // Charts can't measure themselves while hidden, so refit them when their tab comes back
  Object.values(charts).forEach(c => c.resize());
}));
// The Cams tab is only there for a resort with cams listed in AREAS, and Weather Stations for one with stations
renderListMenu(); // the saved-spot lists in the Locations menu
if (!AREA.cams) document.querySelector('.tab[data-view="cams"]').remove();
if (!AREA.stations.length) document.querySelector('.tabs[data-area-pages] .tab[data-view="stations"]').remove();
// The Machine Learning tab is on Alta's page only, for now
if (POINT || AREA_KEY !== "alta") document.querySelector('.tab[data-view="machine-learning"]').remove();

// ---------- Back button ----------
// The ← at the left of the header, on every page. Each step in the browser's history records in
// `backOk` whether the step before it is part of this site: a tab picked here always is, and a
// page opened from a link is when the link was on this site (its referrer). The button goes back
// when that is so; when going back would leave the site it opens Alta's Forecast tab instead, and
// it is greyed out only when that is already what is showing.
// The home page is the Ski Line Map: the site's plain address, with nothing after it, opens there
// (Alta's forecast is at ?area=alta). When going back would leave the site, Back opens the Ski Line Map.
let restoringView = false; // true while a tab is opened from the address, not by a click
if (!history.state || history.state.backOk === undefined) {
  let fromHere = false;
  try { fromHere = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch { /* no referrer */ }
  history.replaceState({ ...(history.state || {}), backOk: fromHere }, "");
}
// The plain address: this page is the home page, whose tab with none named is the Ski Line Map
const onHomePage = () => !location.search;
const onHome = () => onHomePage() && (!location.hash || location.hash === "#skimap");
function updateBack() {
  const stuck = !history.state?.backOk && onHome();
  document.querySelectorAll("button.back").forEach(b => {
    b.disabled = stuck;
    b.title = history.state?.backOk || stuck ? "Back" : "Back to the Ski Line Map";
  });
}
document.querySelectorAll("button.back").forEach(b => b.addEventListener("click", () => {
  if (history.state?.backOk) history.back();
  else if (onHome()) return;
  // Already on the home page, on another tab: switch to the Ski Line Map without reloading
  else if (onHomePage()) document.querySelector('.tab[data-view="skimap"]').click();
  else location.href = location.pathname;
}));
// The ThickTracks logo: back to the Ski Line Map, which opens where it was left (its view is kept in
// this browser, SKI_MAP_VIEW_KEY). On the home page it just switches tab; elsewhere (a resort's or a
// line's page) the link goes to the home page, whose plain address opens the map.
document.querySelector(".brand-home")?.addEventListener("click", e => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; // a new tab or window: the link as it is
  if (!onHomePage()) return;
  e.preventDefault();
  if (document.getElementById("view-skimap").hidden) document.querySelector('.tab[data-view="skimap"]').click();
});
// Opens the tab the address names (#models, #map …), without adding a history step. With none
// named, the home page opens the Ski Line Map and a resort's page (?area=…) its Forecast tab.
// #cams on a resort without cams stays on the Forecast tab.
function openViewFromAddress() {
  const btn = (location.hash.length > 1 && document.querySelector(`.tab[data-view="${CSS.escape(location.hash.slice(1))}"]`))
    || document.querySelector(`.tab[data-view="${onHomePage() ? "skimap" : "forecast"}"]`);
  restoringView = true;
  try { btn.click(); } finally { restoringView = false; }
}
// Back and Forward between tabs of this page
window.addEventListener("popstate", () => { openViewFromAddress(); updateBack(); });
if (location.hash || onHomePage()) openViewFromAddress();
updateBack();

// ---------- National Weather Service ----------
async function loadNws(loc) {
  const box = document.getElementById("nws");
  try {
    const point = await apiJson(track(["forecast"], `https://api.weather.gov/points/${loc.lat},${loc.lon}`));
    const fc = await apiJson(track(["forecast"], point.properties.forecast));

    box.innerHTML = fc.properties.periods.map(p => `
      <div class="nws-period" title="${p.detailedForecast.replace(/"/g, "&quot;")}">
        <img src="${p.icon}" alt="">
        <div class="name">${p.name}</div>
        <div class="temp">${p.temperature}°${p.temperatureUnit}</div>
        <div>${p.shortForecast}</div>
        <div class="muted">${p.windSpeed} ${p.windDirection}</div>
      </div>`).join("");
  } catch (err) {
    console.error(err);
    box.innerHTML = `<p class="muted">NWS forecast unavailable right now (${err.message}).</p>`;
  }
}

// ---------- Start ----------
main();

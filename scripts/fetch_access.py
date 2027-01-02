"""Builds access.geojson: the Wasatch's trailheads and park and rides, and Alta's early morning
reservation lot, for the Ski Line Map (the Access section in app.js).

  py -I scripts/fetch_access.py path/to/uta-gtfs/stops.txt

Sources (each feature keeps its source in "src"):
- Trailheads: UGRC's Utah Trailheads (SGID, open data), plus OpenStreetMap's highway=trailhead points
  more than 200 m from any of UGRC's (UGRC merges the two the same way).
- Park and rides: UTA's stops named "P+R" (its GTFS stops.txt, downloaded from
  https://gtfsfeed.rideuta.com/GTFS.zip into a folder of its own), plus OpenStreetMap's parking
  tagged park_ride, more than 300 m from UTA's. Airport parking companies are left out; pieces of
  one lot (and a stop's two directions) become one point.
- Alta's early morning reservation lot: the South Flagstaff lot, between the Alta Lodge and the
  Rustler Lodge on the south side of SR 210 (as Alta describes it), OpenStreetMap's outlines
  973195475 (the outline north of the road, 973195476, is the separate overnight lot).
OpenStreetMap data is ODbL: credited on the map as "© OpenStreetMap contributors".
"""
import csv, json, math, re, sys, urllib.parse, urllib.request
from pathlib import Path

BOX = (39.90, -112.15, 41.40, -111.15)  # south, west, north, east: Ogden to Nebo, the valley to Park City and Heber
UA = {"User-Agent": "thicktracks-access-script"}
OUT = Path(__file__).resolve().parent.parent / "access.geojson"
ALTA_LOT_WAYS = [973195475]

def get(url, data=None):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, data=data, headers=UA), timeout=180))

def overpass(q):
    return get("https://overpass-api.de/api/interpreter", urllib.parse.urlencode({"data": q}).encode())["elements"]

def metres(a, b):
    k = 111320 * math.cos(math.radians(a[0]))
    return math.hypot((a[0] - b[0]) * 110540, (a[1] - b[1]) * k)

def inside(lat, lon):
    return BOX[0] <= lat <= BOX[2] and BOX[1] <= lon <= BOX[3]

def merge(points, reach):
    """One point for each cluster within `reach` metres: the first one's name, the cluster's middle."""
    out = []
    for p in points:
        near = next((o for o in out if o["src"] == p["src"] and metres((o["lat"], o["lon"]), (p["lat"], p["lon"])) < reach), None)
        if near:
            near["_n"] += 1
            near["lat"] += (p["lat"] - near["lat"]) / near["_n"]
            near["lon"] += (p["lon"] - near["lon"]) / near["_n"]
            if not near["name"] and p["name"]:
                near["name"] = p["name"]
        else:
            out.append({**p, "_n": 1})
    return out

def trailheads():
    q = urllib.parse.urlencode({"where": "1=1", "geometry": f"{BOX[1]},{BOX[0]},{BOX[3]},{BOX[2]}", "geometryType": "esriGeometryEnvelope",
        "inSR": 4326, "outSR": 4326, "outFields": "PrimaryName,Features,SeasonalRestriction,InfoURL", "resultRecordCount": 4000, "f": "json"})
    ugrc = [{"name": (f["attributes"]["PrimaryName"] or "").strip(), "lat": f["geometry"]["y"], "lon": f["geometry"]["x"], "src": "UGRC",
             "info": "; ".join(x for x in [f["attributes"].get("Features"), f["attributes"].get("SeasonalRestriction")] if x)}
            for f in get(f"https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/UtahTrailheads/FeatureServer/0/query?{q}")["features"]]
    osm = []
    for e in overpass(f'[out:json][timeout:120];nwr["highway"="trailhead"]({BOX[0]},{BOX[1]},{BOX[2]},{BOX[3]});out center tags;'):
        c = e.get("center") or {"lat": e.get("lat"), "lon": e.get("lon")}
        p = (c["lat"], c["lon"])
        if any(metres(p, (u["lat"], u["lon"])) < 200 for u in ugrc):
            continue
        name = e.get("tags", {}).get("name", "").strip()
        osm.append({"name": name, "lat": p[0], "lon": p[1], "src": "OpenStreetMap", "info": ""})
    return ugrc + merge(osm, 60)

def park_and_rides(stops_txt):
    uta = []
    for s in csv.DictReader(open(stops_txt, encoding="utf-8-sig")):
        if not re.search(r"\bP\s*\+\s*R\b|park\s*(and|&|n')?\s*ride", s["stop_name"], re.I):
            continue
        lat, lon = float(s["stop_lat"]), float(s["stop_lon"])
        if not inside(lat, lon):
            continue
        name = re.sub(r"\s*\((up|down|[nsew]b)\)\s*$", "", s["stop_name"], flags=re.I)
        name = re.sub(r"\bP\s*\+\s*R\b", "Park and Ride", name)
        name = re.sub(r"\s*\(Bay [A-Z]\)\s*$", "", name).strip()  # (the bus bay at the lot)
        uta.append({"name": name, "lat": lat, "lon": lon, "src": "UTA", "info": ""})
    uta = merge(uta, 250)
    osm = []
    q = f"""[out:json][timeout:120];
(nwr["amenity"="parking"]["park_ride"]["park_ride"!="no"]({BOX[0]},{BOX[1]},{BOX[2]},{BOX[3]});
 nwr["amenity"="parking"]["name"~"[Pp]ark ?(and|&|n'?|-and-) ?[Rr]ide"]({BOX[0]},{BOX[1]},{BOX[2]},{BOX[3]}););
out center tags;"""
    for e in overpass(q):
        t = e.get("tags", {})
        name = t.get("name", "").strip()
        if re.search(r"airport|jet|valet|parking spot", f'{name} {t.get("operator", "")}', re.I):  # airport parking companies
            continue
        c = e.get("center") or {"lat": e.get("lat"), "lon": e.get("lon")}
        p = (c["lat"], c["lon"])
        if any(metres(p, (u["lat"], u["lon"])) < 300 for u in uta):
            continue
        cap = t.get("capacity")
        osm.append({"name": name, "lat": p[0], "lon": p[1], "src": "OpenStreetMap",
                    "info": "; ".join(x for x in [t.get("operator"), f"{cap} spaces" if cap else None] if x)})
    osm = merge(osm, 250)
    for p in osm:
        if not p["name"]:
            p["name"] = "Park and Ride"
    return uta + osm

def alta_lot():
    ids = ",".join(map(str, ALTA_LOT_WAYS))
    rings = [[[round(n["lon"], 6), round(n["lat"], 6)] for n in e["geometry"]] for e in overpass(f"[out:json];way(id:{ids});out geom;")]
    return {"type": "Feature", "properties": {"kind": "reserve", "name": "Early Morning Reservation Lot",
            "info": "Alta's South Flagstaff lot: parking from 6 am with an early morning reservation (book at altaearlyparking.com)",
            "url": "https://www.altaearlyparking.com/", "src": "OpenStreetMap"},
            "geometry": {"type": "MultiPolygon", "coordinates": [[r] for r in rings]}}

def main():
    th, pr = trailheads(), park_and_rides(sys.argv[1])
    feats = [{"type": "Feature", "properties": {"kind": kind, "name": p["name"] or "Trailhead", "info": p["info"], "src": p["src"]},
              "geometry": {"type": "Point", "coordinates": [round(p["lon"], 6), round(p["lat"], 6)]}}
             for kind, lst in (("trailhead", th), ("parkride", pr)) for p in lst]
    feats.append(alta_lot())
    OUT.write_text(json.dumps({"type": "FeatureCollection", "features": feats}, separators=(",", ":")), encoding="utf-8")
    print(f"{OUT.name}: {len(th)} trailheads ({sum(p['src'] == 'UGRC' for p in th)} UGRC), {len(pr)} park and rides "
          f"({sum(p['src'] == 'UTA' for p in pr)} UTA), 1 reservation lot, {OUT.stat().st_size / 1024:.0f} KB")

if __name__ == "__main__":
    main()

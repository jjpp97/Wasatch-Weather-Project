"""Save what UDOT reports for the Cottonwood canyons to one file for the page's UDOT tab.

UDOT's API needs a key and does not answer web pages directly, so this is run on a schedule (see
.github/workflows/udot.yml). Each run reads the previous file, because working out when a plow
last started up a canyon needs the sighting before this one.

The key comes from the UDOT_KEY environment variable (a GitHub secret when run by the workflow).
To run it by hand, pass a text file holding the key:

    python scripts/fetch_udot.py old.json new.json C:\\path\\to\\udot-key.txt

The key is never written to the file or printed.
"""
import datetime
import email.utils
import html
import json
import math
import os
import pathlib
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

API = "https://www.udottraffic.utah.gov/api"
POSTS_FEED = "https://cottonwoodcanyons.udot.utah.gov/feed/"
POST_DAYS = 90
USER_AGENT = "Mozilla/5.0 (compatible; WasatchWeather)"

# The canyons and the roads leading to them: south, north, west, east
AREA = (40.555, 40.67, -111.85, -111.55)
ROADS = re.compile(r"\bSR[- ]?0*(190|209|210)\b", re.I)
CANYON_ROADS = re.compile(r"\bSR[- ]?0*(190|210)\b", re.I)
PLACES = re.compile(r"cottonwood|\balta\b|snowbird|solitude|\bbrighton\b|guardsman", re.I)
AVALANCHE = re.compile(r"avalanche|\bavy\b|interlodge|backcountry clos", re.I)

# Each canyon's road from the mouth up (lat, lon), from UDOT's signs and road stations along it
CANYONS = {
    "lcc": [(40.5722, -111.7754), (40.5710, -111.7437), (40.5758, -111.6877), (40.5761, -111.6819),
            (40.5891, -111.6452), (40.5920, -111.6279)],
    "bcc": [(40.6188, -111.7877), (40.6229, -111.7504), (40.6341, -111.7235), (40.6503, -111.6499),
            (40.6410, -111.6360), (40.6191, -111.5939), (40.6040, -111.5826)],
}
ROAD_REACH_KM = 0.8    # how far from those lines still counts as on the road
PLOW_GONE_S = 30 * 60  # a plow unseen for this long has finished; seen again, it is a new trip
PLOW_MOVE_MILES = 0.2  # smaller changes in position are not counted as moving


def read_key():
    if len(sys.argv) > 3:
        return pathlib.Path(sys.argv[3]).read_text(encoding="utf-8").strip()
    key = os.environ.get("UDOT_KEY", "").strip()
    if not key:
        sys.exit("No key: set UDOT_KEY or pass the path of a file that holds it.")
    return key


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=60) as res:
        return res.read()


def endpoint(key, version, name):
    """One list from the API, or None if it could not be had. Errors never show the URL: it holds the key."""
    query = urllib.parse.urlencode({"key": key, "format": "json"})
    try:
        return json.loads(get(f"{API}/{version}/get/{name}?{query}"))
    except urllib.error.HTTPError as err:
        print(f"{name}: UDOT returned HTTP {err.code}")
    except (urllib.error.URLError, TimeoutError, ValueError) as err:
        print(f"{name}: failed ({type(err).__name__})")
    return None


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def plain(text):
    """Text with any HTML taken out."""
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text or ""))).strip()


def in_area(lat, lon):
    return lat is not None and lon is not None and AREA[0] <= lat <= AREA[1] and AREA[2] <= lon <= AREA[3]


def locate(lat, lon):
    """(canyon, miles up the road from its mouth) for a spot on a canyon's road, else (None, None)."""
    for canyon, line in CANYONS.items():
        best, travelled = None, 0.0
        for (lat1, lon1), (lat2, lon2) in zip(line, line[1:]):
            scale = math.cos(math.radians(lat1)) * 111.32
            ax, ay = (lon2 - lon1) * scale, (lat2 - lat1) * 110.57
            px, py = (lon - lon1) * scale, (lat - lat1) * 110.57
            length = math.hypot(ax, ay)
            along = max(0.0, min(1.0, (px * ax + py * ay) / (length * length)))
            away = math.hypot(px - ax * along, py - ay * along)
            if best is None or away < best[0]:
                best = (away, travelled + along * length)
            travelled += length
        if best[0] <= ROAD_REACH_KM:
            return canyon, round(best[1] * 0.621371, 1)
    return None, None


def signs(rows):
    return [{
        "id": r.get("Id"),
        "name": r.get("Name"),
        "road": r.get("Roadway"),
        "messages": [m.strip() for m in (r.get("Messages") or []) if m and m.strip() != "NO_MESSAGE"],
        "updated": r.get("LastUpdated"),
    } for r in rows if in_area(r.get("Latitude"), r.get("Longitude"))]


def events(rows):
    found = []
    for r in rows:
        text = plain(r.get("Description"))
        comment = plain(r.get("Comment"))
        about = f"{text} {comment} {r.get('Location') or ''}"
        if not (ROADS.search(r.get("RoadwayName") or "") or PLACES.search(about)
                or in_area(r.get("Latitude"), r.get("Longitude"))):
            continue
        found.append({
            "id": r.get("ID"),
            "road": r.get("RoadwayName"),
            "type": r.get("EventType"),
            "subtype": r.get("EventSubType"),
            "full_closure": bool(r.get("IsFullClosure")),
            "text": text,
            "comment": comment,
            "from": r.get("MPStart"),
            "to": r.get("MPEnd"),
            "start": r.get("StartDate"),
            "end": r.get("PlannedEndDate"),
            "updated": r.get("LastUpdated"),
            "avalanche": bool(AVALANCHE.search(about)),
        })
    return found


def alerts(rows):
    return [{
        "text": plain(r.get("Message")),
        "notes": plain(r.get("Notes")),
        "regions": r.get("Regions") or [],
        "start": r.get("StartTime"),
        "end": r.get("EndTime"),
        "high": bool(r.get("HighImportance")),
        "canyons": bool(ROADS.search(f"{r.get('Message')} {r.get('Notes')}")
                        or PLACES.search(f"{r.get('Message')} {r.get('Notes')}")),
        "avalanche": bool(AVALANCHE.search(f"{r.get('Message')} {r.get('Notes')}")),
    } for r in rows]


def road_conditions(rows):
    return [{
        "road": r.get("RoadwayName"),
        "condition": r.get("RoadCondition"),
        "weather": r.get("WeatherCondition"),
        "restriction": r.get("Restriction"),
        "updated": r.get("LastUpdated"),
        "lines": r.get("EncodedPolyline") or [],  # this endpoint sends a list, one per stretch of road
    } for r in rows if CANYON_ROADS.search(r.get("RoadwayName") or "")]


def road_forecasts(rows):
    return [{
        "road": r.get("Roadway"),
        "updated": r.get("LastUpdated"),
        "periods": [{"when": f.get("Timeframe"), "condition": f.get("Condition"), "reason": f.get("ConditionReason")}
                    for f in r.get("ForecastInfo") or []],
    } for r in rows if CANYON_ROADS.search(r.get("Roadway") or "")]


def road_stations(rows):
    """UDOT's stations on the canyon roads, the ones with a road sensor, from the top of each canyon down."""
    found = []
    for r in rows:
        canyon, miles = locate(r.get("Latitude"), r.get("Longitude"))
        if canyon is None or number(r.get("SurfaceTemp")) is None:
            continue
        found.append({
            "name": r.get("StationName"),
            "canyon": canyon,
            "miles": miles,
            "surface": r.get("SurfaceStatus"),
            "surface_temp": number(r.get("SurfaceTemp")),
            "air_temp": number(r.get("AirTemperature")),
            "precip": r.get("Precipitation"),
            "wind": number(r.get("WindSpeedAvg")),
            "gust": number(r.get("WindSpeedGust")),
            "wind_dir": r.get("WindDirection"),
            "updated": r.get("LastUpdated"),
        })
    return sorted(found, key=lambda s: (s["canyon"] != "lcc", -s["miles"]))


def plows(rows):
    found = []
    for r in rows:
        lat, lon = r.get("Latitude"), r.get("Longitude")
        if not in_area(lat, lon):
            continue
        canyon, miles = locate(lat, lon)
        found.append({
            "id": str(r.get("Id")),
            "name": r.get("Name"),
            "lat": lat,
            "lon": lon,
            "bearing": r.get("Bearing"),
            "updated": r.get("LastUpdated"),
            "track": r.get("EncodedPolyline"),
            "canyon": canyon,
            "miles": miles,
        })
    return found


def track_plows(found, state, last):
    """Updates `last` (canyon -> latest start up it) and `state` (plow id -> its last sighting).

    A trip starts when a plow is first seen on a canyon's road, or turns back uphill after coming
    down. The time is that sighting's, so it can run late by up to the time between runs.
    """
    for plow in found:
        before = state.get(plow["id"])
        if plow["canyon"] is None:
            state.pop(plow["id"], None)
            continue
        updated = plow["updated"] or 0
        recent = before and before["canyon"] == plow["canyon"] and updated - before["updated"] < PLOW_GONE_S
        change = plow["miles"] - before["miles"] if recent else 0
        if not recent or (before["falling"] and change > PLOW_MOVE_MILES):
            last[plow["canyon"]] = {"at": updated, "plow": plow["name"], "miles": plow["miles"]}
        falling = bool(recent) and (change < -PLOW_MOVE_MILES or (before["falling"] and change <= PLOW_MOVE_MILES))
        state[plow["id"]] = {"canyon": plow["canyon"], "miles": plow["miles"], "updated": updated, "falling": falling}
    newest = max((s["updated"] for s in state.values()), default=0)
    for plow_id in [i for i, s in state.items() if newest - s["updated"] > 86400]:
        del state[plow_id]


def posts():
    """The notices on UDOT's Cottonwood Canyons site. There is no other feed of backcountry closures. None if unavailable."""
    try:
        root = ET.fromstring(get(POSTS_FEED))
    except (urllib.error.URLError, TimeoutError, ET.ParseError) as err:
        print(f"posts: failed ({type(err).__name__})")
        return None
    oldest = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=POST_DAYS)
    found = []
    for item in root.iter("item"):
        try:
            when = email.utils.parsedate_to_datetime(item.findtext("pubDate"))
        except (TypeError, ValueError):
            continue
        if when < oldest:
            continue
        title, text = plain(item.findtext("title")), plain(item.findtext("description"))
        categories = [plain(c.text) for c in item.findall("category")]
        found.append({
            "title": title,
            "text": text,
            "link": item.findtext("link"),
            "date": int(when.timestamp()),
            "categories": categories,
            "closure": bool(re.search(r"clos", f"{title} {text} {' '.join(categories)}", re.I)),
            "avalanche": bool(AVALANCHE.search(f"{title} {text} {' '.join(categories)}")),
        })
    return found


def main():
    if len(sys.argv) < 3:
        sys.exit("Usage: fetch_udot.py old.json new.json [key file]")
    old_path, new_path = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
    try:
        old = json.loads(old_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        old = {}
    key = read_key()

    # Ten calls a minute is UDOT's limit; this is six, plus the notices from the Canyons site
    wanted = {
        "signs": ("v2", "messagesigns", signs),
        "events": ("v2", "event", events),
        "alerts": ("v2", "alerts", alerts),
        "roads": ("v3", "roadconditions", road_conditions),
        "forecasts": ("v2", "futuredrivingconditions", road_forecasts),
        "stations": ("v2", "weatherstations", road_stations),
    }
    out, failed = {}, []
    for name, (version, path, shape) in wanted.items():
        rows = endpoint(key, version, path)
        if rows is None:
            failed.append(name)
        out[name] = old.get(name, []) if rows is None else shape(rows)

    rows = endpoint(key, "v2", "servicevehicles")
    state, last = old.get("plow_state", {}), old.get("last_plow", {})
    if rows is None:
        failed.append("plows")
        out["plows"] = old.get("plows", [])
    else:
        out["plows"] = plows(rows)
        track_plows(out["plows"], state, last)
    out["plow_state"], out["last_plow"] = state, last

    found_posts = posts()
    if found_posts is None:
        failed.append("posts")
    out["posts"] = old.get("posts", []) if found_posts is None else found_posts

    if len(failed) == len(wanted) + 2:
        sys.exit("UDOT sent nothing, file left as it is.")
    out["failed"] = failed
    out["updated"] = int(datetime.datetime.now(datetime.timezone.utc).timestamp())
    new_path.parent.mkdir(parents=True, exist_ok=True)
    new_path.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print("Saved: " + ", ".join(f"{len(out[n])} {n}" for n in (*wanted, "plows", "posts")))
    if failed:
        print("Kept the last copy of: " + ", ".join(failed))


if __name__ == "__main__":
    main()

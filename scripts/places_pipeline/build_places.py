#!/usr/bin/env python3
"""Build data/places/places-v1.json: everything the 탐험 map search can jump to.

Sources (all free / open; see data/places/README.md for licences):
  * curated_kr.tsv / curated_world.tsv  - hand-written Korean names + aliases for
    famous Korean dive points and world dive destinations. Coordinates come from
    OpenStreetMap Nominatim (nominatim.json, made by fetch_nominatim.py), checked
    against the rough coordinate in the TSV for Korea.
  * dive-sites-open (github.com/AndreiC79/dive-sites-open, data/divesites.csv)
    - 3k+ named dive sites from OpenStreetMap + Wikidata, ODbL 1.0.
  * Natural Earth 1:10m/1:50m vectors (public domain): countries, islands,
    island groups, seas/bays/straits, states/provinces, populated places, with
    the Korean names Natural Earth ships (NAME_KO).

Usage:
  python build_places.py --ne DIR --dives divesites.csv --out ../../data/places/places-v1.json
"""
import argparse, csv, json, math, os, re, sys
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))

# kind codes used by the app (src/data/places.ts)
K_KR, K_SPOT, K_AREA, K_ISLAND, K_COUNTRY, K_REGION, K_SEA, K_DIVE, K_CITY = (
    "kr", "spot", "area", "island", "country", "region", "sea", "dive", "city")

def r4(v): return round(float(v), 4)

def clamp_delta(d, lo=0.05, hi=60.0):
    return round(min(hi, max(lo, d)), 3)

def bbox_of(geom):
    xs, ys = [], []
    def walk(c):
        if isinstance(c[0], (int, float)):
            xs.append(c[0]); ys.append(c[1])
        else:
            for x in c: walk(x)
    walk(geom["coordinates"])
    return min(xs), min(ys), max(xs), max(ys)

def largest_part_bbox(geom):
    """For multipolygons crossing the antimeridian or with far-flung parts
    (France, USA...), centre on the largest polygon instead of the whole bbox."""
    if geom["type"] != "MultiPolygon":
        return bbox_of(geom)
    best, area = None, -1
    for poly in geom["coordinates"]:
        b = bbox_of({"coordinates": poly})
        a = (b[2] - b[0]) * (b[3] - b[1])
        if a > area: best, area = b, a
    return best

def from_bbox(b):
    x0, y0, x1, y1 = b
    lat, lng = (y0 + y1) / 2, (x0 + x1) / 2
    d = max(y1 - y0, (x1 - x0) * math.cos(math.radians(lat))) * 1.3
    return r4(lat), r4(lng), clamp_delta(d)

# What Korean divers actually type, where Natural Earth's NAME_KO differs.
COUNTRY_ALIASES = {
    "AU": ["호주"], "US": ["미국", "미합중국"], "GB": ["영국"], "KR": ["한국", "대한민국"], "KP": ["북한"],
    "TW": ["대만"], "CN": ["중국"], "JP": ["일본"], "FM": ["미크로네시아", "마이크로네시아"], "MH": ["마셜 제도", "마샬"],
    "PG": ["파푸아뉴기니"], "AE": ["아랍에미리트", "UAE"], "ZA": ["남아공", "남아프리카공화국"], "MM": ["미얀마"],
    "TL": ["동티모르"], "VN": ["베트남"], "PH": ["필리핀"], "MV": ["몰디브"], "NZ": ["뉴질랜드"], "EG": ["이집트"],
    "TH": ["태국"], "ID": ["인도네시아"], "MY": ["말레이시아"], "PW": ["팔라우"], "MX": ["멕시코"], "CR": ["코스타리카"],
    "EC": ["에콰도르"], "BZ": ["벨리즈"], "HN": ["온두라스"], "BS": ["바하마"], "FJ": ["피지"], "SC": ["세이셸"],
    "MU": ["모리셔스"], "LK": ["스리랑카"], "MT": ["몰타"], "HR": ["크로아티아"], "GR": ["그리스"], "CY": ["키프로스", "사이프러스"],
}

def _km(a_lat, a_lng, b_lat, b_lng):
    return math.hypot(a_lat - b_lat, (a_lng - b_lng) * math.cos(math.radians(a_lat))) * 111

def load(path):
    with open(path, encoding="utf-8") as f: return json.load(f)

def P(f, *keys):
    p = f["properties"]
    for k in keys:
        v = p.get(k) or p.get(k.lower()) or p.get(k.upper())
        if v not in (None, "", -99, "-99"): return v
    return ""

def clean_ko(s):
    return re.sub(r"\s+", " ", (s or "").strip())

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ne", required=True)
    ap.add_argument("--dives", required=True)
    ap.add_argument("--nominatim", default=os.path.join(HERE, "nominatim.json"))
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    rows = []  # [name, aliases, lat, lng, kind, sub, delta]
    seen = set()
    def add(name, aliases, lat, lng, kind, sub, delta):
        name = clean_ko(name)
        if not name: return
        key = (name.lower(), kind, round(lat, 1), round(lng, 1))
        if key in seen: return
        seen.add(key)
        al = ";".join(x for x in dict.fromkeys(clean_ko(x) for x in aliases) if x and x != name)
        rows.append([name, al, r4(lat), r4(lng), kind, sub, delta])

    # ---- countries (needed first: country_code -> Korean name) ----
    iso_ko = {}
    for f in load(os.path.join(a.ne, "ne_50m_admin_0_countries.geojson"))["features"]:
        ko = clean_ko(P(f, "NAME_KO"))
        en = P(f, "NAME_EN") or P(f, "NAME")
        for k in ("ISO_A2", "ISO_A2_EH", "WB_A2"):
            iso = P(f, k)
            if iso and len(str(iso)) == 2: iso_ko.setdefault(iso, ko)
        lat, lng, d = from_bbox(largest_part_bbox(f["geometry"]))
        extra = COUNTRY_ALIASES.get(P(f, "ISO_A2") or P(f, "ISO_A2_EH"), [])
        add(ko or en, [en, P(f, "NAME_LONG"), P(f, "FORMAL_EN"), *extra], lat, lng, K_COUNTRY, "나라", clamp_delta(d, 0.3, 40))
    # a few names Korean divers use that Natural Earth spells differently
    iso_ko.update({"KR": "대한민국", "US": "미국", "GB": "영국", "MV": "몰디브"})

    # ---- curated (Korean names) ----
    nom = load(a.nominatim) if os.path.exists(a.nominatim) else {}
    def curated(fname, korea):
        out = []
        for line in open(os.path.join(HERE, fname), encoding="utf-8"):
            if line.startswith("#") or not line.strip(): continue
            c = line.rstrip("\n").split("\t")
            out.append(c)
        return out
    flagged = []
    for c in curated("curated_kr.tsv", True):
        ko, al, q, region, kind, lat, lng = c[:7]
        lat, lng = float(lat), float(lng)
        n = nom.get(q)
        if n:
            dist = _km(n["lat"], n["lng"], lat, lng)
            if dist <= 25: lat, lng = n["lat"], n["lng"]
            else: flagged.append(f"{ko}: nominatim {dist:.0f} km away, kept curated")
        else:
            flagged.append(f"{ko}: no nominatim hit, kept curated")
        delta = {"point": 0.06, "area": 0.35, "island": 0.25}[kind]
        if ko in ("제주도",): delta = 0.9
        if ko in ("울릉도", "거제도"): delta = 0.3
        add(ko, al.split(";"), lat, lng, K_KR if kind == "point" else (K_ISLAND if kind == "island" else K_AREA),
            f"대한민국 · {region}", delta)
    for c in curated("curated_world.tsv", False):
        ko, al, q, country, kind, lat, lng = c[:7]
        lat, lng = float(lat), float(lng)
        d = {"point": 0.12, "area": 0.6, "island": 0.4}[kind]
        n = nom.get(q)
        # Nominatim's first hit for a bare English name is often elsewhere (a pub called
        # "Cebu Island" in Japan...), so only trust it near our own rough position.
        if n and _km(n["lat"], n["lng"], lat, lng) <= 50:
            lat, lng = n["lat"], n["lng"]
            if "bbox" in n and kind != "point":
                d = clamp_delta(from_bbox(n["bbox"])[2], 0.15, 6)
        else:
            flagged.append(f"{ko}: nominatim {'far' if n else 'missing'}, kept curated")
        add(ko, al.split(";"), lat, lng, {"point": K_SPOT, "area": K_AREA, "island": K_ISLAND}[kind], country, d)

    # ---- dive sites (OSM + Wikidata via dive-sites-open, ODbL) ----
    n_dive = 0
    with open(a.dives, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            try: lat, lng = float(r["lat"]), float(r["lon"])
            except ValueError: continue
            name = r["name"].strip()
            if not name or len(name) > 80: continue
            country = iso_ko.get(r.get("country_code") or "", "") or r.get("country", "")
            alts = [x for x in re.split(r"[;|]", r.get("alt_names") or "") if x.strip()]
            add(name, alts, lat, lng, K_DIVE, country, 0.06); n_dive += 1

    # ---- islands / island groups / capes etc. ----
    for f in load(os.path.join(a.ne, "ne_10m_geography_regions_polys.geojson"))["features"]:
        cls = P(f, "FEATURECLA")
        if cls not in ("Island", "Island group", "Peninsula", "Pen/cape", "Coast", "Archipelago", "Isthmus", "Lagoon", "Reef"): continue
        ko, en = clean_ko(P(f, "NAME_KO")), P(f, "NAME_EN") or P(f, "NAME")
        lat, lng, d = from_bbox(bbox_of(f["geometry"]))
        add(ko or en, [en, P(f, "NAME")], lat, lng, K_ISLAND if "Island" in cls else K_AREA,
            "섬" if cls == "Island" else ("제도" if cls == "Island group" else "지형"), clamp_delta(d, 0.15, 25))
    for f in load(os.path.join(a.ne, "ne_10m_geography_regions_points.geojson"))["features"]:
        cls = P(f, "featurecla")
        if cls not in ("island", "island group", "cape"): continue
        ko, en = clean_ko(P(f, "name_ko")), P(f, "name_en") or P(f, "name")
        lng, lat = f["geometry"]["coordinates"][:2]
        add(ko or en, [en, P(f, "name")], lat, lng, K_ISLAND if "island" in cls else K_AREA,
            "섬" if cls == "island" else ("제도" if cls == "island group" else "곶"), 0.4 if cls != "cape" else 0.2)

    # ---- seas, bays, straits ----
    for f in load(os.path.join(a.ne, "ne_10m_geography_marine_polys.geojson"))["features"]:
        ko, en = clean_ko(P(f, "name_ko")), P(f, "name_en") or P(f, "name")
        if not (ko or en): continue
        lat, lng, d = from_bbox(bbox_of(f["geometry"]))
        add(ko or en, [en, P(f, "name")], lat, lng, K_SEA, "바다", clamp_delta(d, 0.2, 60))

    # ---- states / provinces (Bali, Sabah, Okinawa-ken ...) ----
    for f in load(os.path.join(a.ne, "ne_10m_admin_1_states_provinces.geojson"))["features"]:
        ko, en = clean_ko(P(f, "name_ko")), P(f, "name_en") or P(f, "name")
        if not (ko or en): continue
        lat, lng, d = from_bbox(largest_part_bbox(f["geometry"]))
        country = iso_ko.get(P(f, "iso_a2"), "") or P(f, "admin")
        add(ko or en, [en, P(f, "name"), P(f, "name_alt")], lat, lng, K_REGION, country, clamp_delta(d, 0.15, 20))

    # ---- populated places (towns divers fly into) ----
    for f in load(os.path.join(a.ne, "ne_10m_populated_places.geojson"))["features"]:
        ko, en = clean_ko(P(f, "NAME_KO")), P(f, "NAME_EN") or P(f, "NAME")
        if not (ko or en): continue
        lng, lat = f["geometry"]["coordinates"][:2]
        country = iso_ko.get(P(f, "ISO_A2"), "") or P(f, "ADM0NAME")
        add(ko or en, [en, P(f, "NAME"), P(f, "NAMEASCII")], lat, lng, K_CITY, country, 0.3)

    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    out = {
        "version": 1,
        "built": date.today().isoformat(),
        "fields": ["name", "aliases", "lat", "lng", "kind", "sub", "delta"],
        "attribution": "Dive sites © OpenStreetMap contributors (ODbL 1.0) and Wikidata (CC0), via dive-sites-open. "
                       "Countries, islands, seas, regions and places: Natural Earth (public domain). "
                       "Korean dive points and Korean names: Mola, positions checked with OpenStreetMap Nominatim.",
        "places": rows,
    }
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    from collections import Counter
    print("rows", len(rows), Counter(r[4] for r in rows), "dive in", n_dive, "bytes", os.path.getsize(a.out))
    for x in flagged: print("FLAG", x, file=sys.stderr)

if __name__ == "__main__":
    main()

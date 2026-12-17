#!/usr/bin/env python3
"""Look up every curated place in OpenStreetMap Nominatim (1 request/second, per the
usage policy) and cache {query: {lat, lng, bbox}} in nominatim.json. build_places.py only
uses a hit when it lies near the rough coordinate written in the TSV.

  python fetch_nominatim.py            # only queries not cached yet
"""
import json, os, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "nominatim.json")
UA = "Mola-places-pipeline/1.0 (+https://mola-zeta.vercel.app/support)"

def queries():
    for fname, cc in (("curated_kr.tsv", "kr"), ("curated_world.tsv", "")):
        for line in open(os.path.join(HERE, fname), encoding="utf-8"):
            if line.startswith("#") or not line.strip(): continue
            yield line.rstrip("\n").split("\t")[2], cc

def main():
    cache = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    for q, cc in queries():
        if q in cache: continue
        params = {"format": "jsonv2", "limit": 1, "accept-language": "ko", "q": q}
        if cc: params["countrycodes"] = cc
        req = urllib.request.Request("https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(params),
                                     headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=30) as r:
            res = json.load(r)
        if res:
            x = res[0]; s, n, w, e = map(float, x["boundingbox"])
            cache[q] = {"lat": round(float(x["lat"]), 4), "lng": round(float(x["lon"]), 4), "bbox": [w, s, e, n]}
        else:
            cache[q] = None
        print(q, "->", cache[q])
        time.sleep(1.1)
    json.dump(cache, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=0)

if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Mola 해양 생물 DB 확장 파이프라인 (무료 공개 데이터 전용).

단계 (순서대로 실행, 각 단계 결과는 data/species/pipeline/ 아래에 저장돼 다시 실행해도 이어서 진행돼요):

  python scripts/species_pipeline/pipeline.py candidates   # 1. OBIS: 다이빙 지역·수심 40m 이내에서 관찰된 종 후보
  python scripts/species_pipeline/pipeline.py worms        # 2. WoRMS: 학명 표준화(유효 학명·AphiaID), 분류, 영어/한국어 일반명
  python scripts/species_pipeline/pipeline.py wikidata     # 3. Wikidata(CC0): 한국어·영어 이름, IUCN 등급
  python scripts/species_pipeline/pipeline.py gbif         # 4. GBIF: 나라별 관찰 수, 주요 나라의 월별 관찰 수
  python scripts/species_pipeline/pipeline.py build        # 5. 합치기 → 후보 JSON + 검수용 CSV + 설명 초안용 입력(JSONL)
  python scripts/species_pipeline/pipeline.py promote      # 7. 검수 CSV에서 '승인'한 종 + 검수 끝난 설명을 도감에 추가

  python scripts/species_pipeline/pipeline.py all          # 1–5를 한 번에

6단계(설명 초안)는 build가 만든 drafts/prompts.jsonl을 Claude에게 주고 초안을 drafts/facts-draft-*.json으로 받은 뒤,
사람이 검수해서 "reviewed": true 로 바꾸는 방식이에요. 자세한 건 README.md를 보세요.

외부 패키지 없이 파이썬 표준 라이브러리만 써요(Python 3.9+).
"""
from __future__ import annotations

import argparse
import csv
import glob
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from typing import Any, Iterable

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
SPECIES_DIR = os.path.join(REPO, "data", "species")
OUT = os.path.join(SPECIES_DIR, "pipeline")
CACHE = os.path.join(OUT, "cache")
DRAFTS = os.path.join(OUT, "drafts")
CATALOG = os.path.join(SPECIES_DIR, "species-v3.json")
FACTS = os.path.join(SPECIES_DIR, "species-facts-ko.json")

UA = "MolaSpeciesPipeline/0.2 (marine species field guide data builder)"
OBIS = "https://api.obis.org/v3"
WORMS = "https://www.marinespecies.org/rest"
GBIF = "https://api.gbif.org/v1"
WIKIDATA_SPARQL = "https://query.wikidata.org/sparql"

# Wikidata IUCN status item → 앱 표기
IUCN_QID = {
    "Q211005": "IUCN 최소관심(LC)",
    "Q719675": "IUCN 준위협(NT)",
    "Q278113": "IUCN 취약(VU)",
    "Q11394": "IUCN 위기(EN)",
    "Q219127": "IUCN 위급(CR)",
    "Q239509": "IUCN 야생절멸(EW)",
    "Q237350": "IUCN 절멸(EX)",
    "Q3245245": "IUCN 정보부족(DD)",
}
MONTH_KO = ["1월", "2월", "3월", "4월", "5월", "6월", "7월", "8월", "9월", "10월", "11월", "12월"]


# ───────────────────────── 공통 도구 ─────────────────────────

def log(*a: Any) -> None:
    print(*a, flush=True)


def load_json(path: str, default: Any = None) -> Any:
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save_json(path: str, data: Any, indent: int | None = 1) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=indent)
    os.replace(tmp, path)


def load_config() -> dict:
    global UA
    cfg = load_json(os.path.join(HERE, "config.json"))
    contact = (cfg.get("contact") or "").strip()
    if contact:  # Wikimedia는 연락처가 있는 User-Agent를 권장해요
        UA = f"MolaSpeciesPipeline/0.2 ({contact})"
    return cfg


class Http:
    """디스크 캐시 + 간격 조절 + 재시도. 같은 URL은 다시 요청하지 않아요."""

    def __init__(self, delay: float = 0.25, offline: bool = False):
        self.delay = delay
        self.offline = offline
        self._last = 0.0
        os.makedirs(CACHE, exist_ok=True)

    def _cache_path(self, url: str) -> str:
        return os.path.join(CACHE, hashlib.sha1(url.encode("utf-8")).hexdigest() + ".json")

    def get(self, url: str, params: dict | None = None, accept: str = "application/json", post: dict | None = None) -> Any:
        if params:
            url = url + ("&" if "?" in url else "?") + urllib.parse.urlencode(params, doseq=True)
        data = urllib.parse.urlencode(post).encode("utf-8") if post else None
        cp = self._cache_path(url + ("\n" + data.decode("utf-8") if data else ""))
        if os.path.exists(cp):
            with open(cp, encoding="utf-8") as f:
                return json.load(f)["body"]
        if self.offline:
            raise RuntimeError(f"offline mode, not cached: {url}")
        body: Any = None
        for attempt in range(5):
            wait = self.delay - (time.time() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.time()
            headers = {"User-Agent": UA, "Accept": accept}
            if data:
                headers["Content-Type"] = "application/x-www-form-urlencoded"
            req = urllib.request.Request(url, data=data, headers=headers)
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    raw = r.read().decode("utf-8")
                    body = json.loads(raw) if raw.strip() else None
                break
            except urllib.error.HTTPError as e:
                if e.code in (204, 400, 404):  # WoRMS는 결과 없음을 204/400으로 돌려줘요
                    body = None
                    break
                if e.code in (429, 500, 502, 503, 504):
                    ra = e.headers.get("Retry-After") if e.headers else None
                    time.sleep(int(ra) if ra and ra.isdigit() else 2 ** attempt * 3)
                    continue
                detail = ""
                try:
                    detail = e.read().decode("utf-8", "replace")[:300]
                except Exception:
                    pass
                raise RuntimeError(f"HTTP {e.code} ({urllib.parse.urlsplit(url).netloc}): {detail}") from None
            except (urllib.error.URLError, TimeoutError) as e:
                log(f"  ! 네트워크 오류({e}), 재시도 {attempt + 1}/5")
                time.sleep(2 ** attempt * 2)
        else:
            raise RuntimeError(f"요청 실패(네트워크): {urllib.parse.urlsplit(url).netloc}")
        with open(cp, "w", encoding="utf-8") as f:
            json.dump({"url": url, "body": body}, f, ensure_ascii=False)
        return body


def chunks(seq: list, n: int) -> Iterable[list]:
    for i in range(0, len(seq), n):
        yield seq[i : i + n]


# ───────────────────────── 1. OBIS 후보 ─────────────────────────

def step_candidates(http: Http, cfg: dict) -> None:
    by_id: dict[str, dict] = {}
    for reg in cfg["regions"]:
        log(f"[OBIS] {reg['name_ko']} …")
        skip, page = 0, 1000
        while True:
            res = http.get(
                f"{OBIS}/checklist",
                {"geometry": reg["wkt"], "enddepth": cfg["max_depth_m"], "size": page, "skip": skip},
            )
            rows = (res or {}).get("results", [])
            for r in rows:
                if (r.get("taxonRank") or "").lower() != "species":
                    continue
                tid = str(r.get("taxonID") or r.get("acceptedNameUsageID") or "")
                if not tid:
                    continue
                e = by_id.setdefault(
                    tid,
                    {
                        "aphia_id": tid,
                        "sci_name": r.get("scientificName") or r.get("acceptedNameUsage"),
                        "taxonomy": {k: r.get(k) for k in ("kingdom", "phylum", "class", "order", "family", "genus")},
                        "obis_category": r.get("category"),
                        "records": 0,
                        "regions": {},
                    },
                )
                n = int(r.get("records") or 0)
                e["records"] += n
                e["regions"][reg["id"]] = e["regions"].get(reg["id"], 0) + n
            total = (res or {}).get("total", 0)
            skip += page
            if not rows or skip >= total:
                break
    cands = [e for e in by_id.values() if e["records"] >= cfg["min_obis_records"]]
    cands.sort(key=lambda e: (-len(e["regions"]), -e["records"]))
    save_json(os.path.join(OUT, "01-candidates.json"), cands)
    log(f"[OBIS] 후보 {len(cands)}종 (전체 {len(by_id)}종 중 기록 {cfg['min_obis_records']}건 이상)")


# ───────────────────────── 2. WoRMS ─────────────────────────

def select_for_lookup(cfg: dict) -> list[dict]:
    """OBIS 분류로 미리 걸러(식물·조류·플랑크톤 등 제외) 우선순위 상위 max_candidates종만 다음 단계로 보내요."""
    cands = load_json(os.path.join(OUT, "01-candidates.json"), [])
    rules = cfg["groups"]["rules"]
    caps = cfg.get("max_per_group", {})
    keep = []
    for c in cands:
        g = map_group({k: v for k, v in c["taxonomy"].items() if v}, rules)
        if g:
            keep.append((g[0], c))
    keep.sort(key=lambda gc: (-len(gc[1]["regions"]), -gc[1]["records"]))
    used: Counter = Counter()
    out = []
    for g, c in keep:
        if g in caps and used[g] >= caps[g]:
            continue
        used[g] += 1
        out.append(c)
        if len(out) >= cfg["max_candidates"]:
            break
    return out


def step_worms(http: Http, cfg: dict, vernaculars: bool = False) -> None:
    cands = select_for_lookup(cfg)
    out: dict[str, dict] = load_json(os.path.join(OUT, "02-worms.json"), {})
    todo = [c for c in cands if c["aphia_id"] not in out]
    log(f"[WoRMS] 대상 {len(cands)}종 중 {len(todo)}종 조회 (50종씩 묶어서 요청)")
    for bi, batch in enumerate(chunks(todo, 50), 1):
        recs = http.get(f"{WORMS}/AphiaRecordsByAphiaIDs", {"aphiaids[]": [c["aphia_id"] for c in batch]}) or []
        by_id = {str(r.get("AphiaID")): r for r in recs if r}
        # 동의어면 유효 학명 레코드를 한 번 더 묶어서 받아요
        need = sorted({str(r["valid_AphiaID"]) for r in by_id.values() if r.get("valid_AphiaID") and str(r["valid_AphiaID"]) != str(r.get("AphiaID"))})
        valid = {}
        if need:
            for r in http.get(f"{WORMS}/AphiaRecordsByAphiaIDs", {"aphiaids[]": need}) or []:
                if r:
                    valid[str(r.get("AphiaID"))] = r
        for c in batch:
            aid = c["aphia_id"]
            rec = by_id.get(aid) or {}
            valid_id = str(rec.get("valid_AphiaID") or aid)
            rec = valid.get(valid_id, rec)
            names: dict[str, list[str]] = defaultdict(list)
            if vernaculars:
                for v in http.get(f"{WORMS}/AphiaVernacularsByAphiaID/{valid_id}") or []:
                    lang = (v.get("language_code") or "").lower()
                    if lang in ("eng", "kor") and v.get("vernacular"):
                        names[lang].append(v["vernacular"].strip())
            out[aid] = {
                "valid_aphia_id": valid_id,
                "valid_name": rec.get("valid_name") or rec.get("scientificname") or c["sci_name"],
                "status": rec.get("status"),
                "rank": rec.get("rank"),
                "is_marine": rec.get("isMarine"),
                "taxonomy": {k: rec.get(k) for k in ("kingdom", "phylum", "class", "order", "family", "genus")},
                "vernacular_en": names.get("eng", [])[:5],
                "vernacular_ko": names.get("kor", [])[:5],
            }
        save_json(os.path.join(OUT, "02-worms.json"), out)
        log(f"  … {min(bi * 50, len(todo))}/{len(todo)}")
    log(f"[WoRMS] 완료 {len(out)}종")


# ───────────────────────── 3. Wikidata ─────────────────────────

SPARQL = """
SELECT ?aphia ?item ?ko ?en ?iucn ?kowiki WHERE {
  VALUES ?aphia { %s }
  ?item wdt:P850 ?aphia .
  OPTIONAL { ?item rdfs:label ?ko FILTER(LANG(?ko) = "ko") }
  OPTIONAL { ?item wdt:P1843 ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?item wdt:P141 ?iucn }
  OPTIONAL { ?kowiki schema:about ?item ; schema:isPartOf <https://ko.wikipedia.org/> }
}
"""


def step_wikidata(http: Http, cfg: dict) -> None:
    worms = load_json(os.path.join(OUT, "02-worms.json"), {})
    ids = sorted({w["valid_aphia_id"] for w in worms.values()})
    out: dict[str, dict] = {}
    log(f"[Wikidata] {len(ids)}종 조회")
    failed = 0
    for bi, batch in enumerate(chunks(ids, 50), 1):
        q = SPARQL % " ".join(f'"{i}"' for i in batch)
        try:
            res = http.get(WIKIDATA_SPARQL, accept="application/sparql-results+json", post={"query": q, "format": "json"})
        except RuntimeError as e:
            failed += 1
            log(f"  ! 묶음 {bi} 실패, 건너뜀: {e}")
            if failed >= 3 and failed == bi:
                sys.exit("Wikidata 요청이 계속 실패해요. config.json의 \"contact\"에 연락처(이메일이나 GitHub 주소)를 넣고 다시 실행해 보세요.")
            continue
        if bi % 5 == 0:
            log(f"  … {min(bi * 50, len(ids))}/{len(ids)}")
        for b in (res or {}).get("results", {}).get("bindings", []):
            aid = b["aphia"]["value"]
            e = out.setdefault(aid, {"qid": b["item"]["value"].rsplit("/", 1)[-1], "name_ko": None, "name_en": [], "iucn": None, "kowiki": None})
            if "ko" in b and not e["name_ko"]:
                e["name_ko"] = b["ko"]["value"]
            if "en" in b and b["en"]["value"] not in e["name_en"]:
                e["name_en"].append(b["en"]["value"])
            if "iucn" in b:
                e["iucn"] = IUCN_QID.get(b["iucn"]["value"].rsplit("/", 1)[-1], e["iucn"])
            if "kowiki" in b:
                e["kowiki"] = b["kowiki"]["value"]
    save_json(os.path.join(OUT, "03-wikidata.json"), out)
    ko = sum(1 for e in out.values() if e["name_ko"])
    log(f"[Wikidata] 연결 {len(out)}종, 한국어 이름 {ko}종")


# ───────────────────────── 4. GBIF ─────────────────────────

def _facet(res: Any, field: str) -> dict[str, int]:
    for f in (res or {}).get("facets", []):
        if f.get("field", "").upper() == field.upper():
            return {c["name"]: int(c["count"]) for c in f.get("counts", [])}
    return {}


def step_gbif(http: Http, cfg: dict) -> None:
    worms = load_json(os.path.join(OUT, "02-worms.json"), {})
    out: dict[str, dict] = load_json(os.path.join(OUT, "04-gbif.json"), {})
    dive_countries = sorted({r["country"] for r in cfg["regions"]})
    todo = [(aid, w) for aid, w in worms.items() if w["valid_aphia_id"] not in out]
    log(f"[GBIF] {len(todo)}종 조회 (이미 {len(out)}종 완료)")
    for i, (aid, w) in enumerate(todo, 1):
        vid = w["valid_aphia_id"]
        m = http.get(f"{GBIF}/species/match", {"name": w["valid_name"], "strict": "true"}) or {}
        key = m.get("usageKey") if m.get("matchType") in ("EXACT", "FUZZY") else None
        if key and m.get("acceptedUsageKey"):
            key = m["acceptedUsageKey"]
        entry: dict[str, Any] = {"gbif_key": key, "countries": {}, "months_by_country": {}}
        if key:
            res = http.get(
                f"{GBIF}/occurrence/search",
                {"taxonKey": key, "occurrenceStatus": "PRESENT", "limit": 0, "facet": "country", "facetLimit": 300},
            )
            countries = _facet(res, "COUNTRY")
            entry["countries"] = {c: n for c, n in countries.items() if c in dive_countries}
            top = sorted(entry["countries"].items(), key=lambda kv: -kv[1])[:3]
            for cc, n in top:
                if n < 10:
                    continue
                res = http.get(
                    f"{GBIF}/occurrence/search",
                    {"taxonKey": key, "country": cc, "occurrenceStatus": "PRESENT", "limit": 0, "facet": "month", "facetLimit": 12},
                )
                entry["months_by_country"][cc] = {int(k): v for k, v in _facet(res, "MONTH").items()}
        out[vid] = entry
        if i % 25 == 0:
            save_json(os.path.join(OUT, "04-gbif.json"), out)
            log(f"  … {i}/{len(todo)}")
    save_json(os.path.join(OUT, "04-gbif.json"), out)
    log(f"[GBIF] 완료 {len(out)}종")


# ───────────────────────── 5. 합치기 ─────────────────────────

def _as_list(v: Any) -> list:
    return v if isinstance(v, list) else [v]


def map_group(tax: dict, rules: list[dict]) -> tuple[str, str] | None:
    for rule in rules:
        ok = True
        for field, want in rule["match"].items():
            have = (tax.get(field) or "")
            if have not in _as_list(want):
                ok = False
                break
        if ok:
            return rule["group"], rule["subgroup"]
    return None


def best_months(months: dict[int, int]) -> list[int]:
    """월별 관찰 수가 평균의 1.2배 이상인 달. 기록이 적으면 빈 목록."""
    total = sum(months.values())
    if total < 24:
        return []
    mean = total / 12
    return sorted(m for m in range(1, 13) if months.get(m, 0) >= mean * 1.2)


def months_label(ms: list[int]) -> str:
    if not ms:
        return ""
    # 연속 구간으로 묶기 (12월→1월 이어짐 포함)
    s = set(ms)
    runs, seen = [], set()
    for m in range(1, 13):
        if m in s and ((m - 2) % 12 + 1) not in s:
            run, cur = [], m
            while cur in s and cur not in seen:
                run.append(cur)
                seen.add(cur)
                cur = cur % 12 + 1
            runs.append(run)
    if not runs:  # 1년 내내
        return "연중"
    return ", ".join(f"{r[0]}–{r[-1]}월" if len(r) > 1 else f"{r[0]}월" for r in runs)


def step_build(http: Http, cfg: dict) -> None:
    cands = select_for_lookup(cfg)
    worms = load_json(os.path.join(OUT, "02-worms.json"), {})
    wiki = load_json(os.path.join(OUT, "03-wikidata.json"), {})
    gbif = load_json(os.path.join(OUT, "04-gbif.json"), {})
    catalog = load_json(CATALOG, {"species": []})
    existing = {s["sci_name"].strip().lower(): s["no"] for s in catalog["species"]}
    existing_ko = {s["name_ko"].strip(): s["no"] for s in catalog["species"]}
    # 도감에 '속 spp.'처럼 속 단위로 묶인 항목이 있으면, 같은 속의 새 종은 중복일 수 있어요.
    spp_genera = genus_level_entries(load_json(CATALOG))
    region_name = {r["id"]: r["name_ko"] for r in cfg["regions"]}
    rules = cfg["groups"]["rules"]

    merged: dict[str, dict] = {}
    for c in cands:
        w = worms.get(c["aphia_id"])
        if not w or (w.get("status") not in (None, "accepted")) and w["valid_aphia_id"] == c["aphia_id"]:
            continue
        if w.get("is_marine") == 0:
            continue
        vid = w["valid_aphia_id"]
        tax = {k: v for k, v in (w.get("taxonomy") or {}).items() if v} or c["taxonomy"]
        grp = map_group(tax, rules)
        if not grp:
            continue
        e = merged.get(vid)
        if e:  # 동의어가 같은 유효 학명으로 합쳐지는 경우
            e["obis_records"] += c["records"]
            for k, v in c["regions"].items():
                e["regions"][k] = e["regions"].get(k, 0) + v
            continue
        wd = wiki.get(vid, {})
        gb = gbif.get(vid, {})
        name_ko = wd.get("name_ko") or (w["vernacular_ko"][0] if w["vernacular_ko"] else None)
        name_en = (w["vernacular_en"][:1] or wd.get("name_en", [])[:1] or [None])[0]
        merged[vid] = {
            "aphia_id": vid,
            "sci_name": w["valid_name"],
            "name_ko": name_ko,
            "name_en": name_en,
            "group": grp[0],
            "subgroup": grp[1],
            "taxonomy": tax,
            "iucn": wd.get("iucn"),
            "wikidata": wd.get("qid"),
            "kowiki": wd.get("kowiki"),
            "obis_records": c["records"],
            "regions": dict(c["regions"]),
            "gbif_key": gb.get("gbif_key"),
            "gbif_countries": gb.get("countries", {}),
            "months_by_country": gb.get("months_by_country", {}),
            "in_catalog": existing.get(w["valid_name"].strip().lower()),
        }

    rows = sorted(merged.values(), key=lambda e: (e["in_catalog"] is not None, -len(e["regions"]), -e["obis_records"]))
    rows = rows[: cfg["max_candidates"]]
    for e in rows:
        e["top_regions"] = [region_name[k] for k, _ in sorted(e["regions"].items(), key=lambda kv: -kv[1])[:5]]
        e["best_months"] = {cc: best_months({int(k): v for k, v in ms.items()}) for cc, ms in e["months_by_country"].items()}
        e["needs_review"] = [
            reason
            for reason, bad in (
                ("한국어 이름 없음", not e["name_ko"]),
                ("한국어 이름이 도감의 다른 종과 같음", bool(e["name_ko"]) and not e["in_catalog"] and e["name_ko"].strip() in existing_ko),
                ("도감에 같은 속(spp.) 항목 있음", not e["in_catalog"] and e["sci_name"].split()[0] in spp_genera),
                ("영어 이름 없음", not e["name_en"]),
                ("월별 자료 부족", not any(e["best_months"].values())),
            )
            if bad
        ]
    save_json(os.path.join(OUT, "05-candidates-merged.json"), rows)

    # 검수용 CSV (엑셀에서 한글이 깨지지 않게 UTF-8 BOM)
    csv_path = os.path.join(OUT, "review.csv")
    prev = {}
    if os.path.exists(csv_path):
        with open(csv_path, encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                prev[r["aphia_id"]] = r
    cols = ["status", "aphia_id", "sci_name", "name_ko", "name_en", "group", "subgroup", "family", "iucn",
            "in_catalog", "obis_records", "top_regions", "best_months", "needs_review", "memo"]
    with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=cols)
        wr.writeheader()
        for e in rows:
            p = prev.get(e["aphia_id"], {})
            bm = "; ".join(f"{cc}: {months_label(ms)}" for cc, ms in e["best_months"].items() if ms)
            wr.writerow({
                # 사람이 적은 값(상태·이름 수정·메모)은 다시 build해도 유지
                "status": p.get("status") or ("이미 있음" if e["in_catalog"] else "검토"),
                "aphia_id": e["aphia_id"],
                "sci_name": e["sci_name"],
                "name_ko": p.get("name_ko") or e["name_ko"] or "",
                "name_en": p.get("name_en") or e["name_en"] or "",
                "group": p.get("group") or e["group"],
                "subgroup": p.get("subgroup") or e["subgroup"],
                "family": e["taxonomy"].get("family") or "",
                "iucn": e["iucn"] or "",
                "in_catalog": e["in_catalog"] or "",
                "obis_records": e["obis_records"],
                "top_regions": ", ".join(e["top_regions"]),
                "best_months": bm,
                "needs_review": ", ".join(e["needs_review"]),
                "memo": p.get("memo", ""),
            })

    # 설명 초안용 입력 (Claude에게 그대로 전달)
    os.makedirs(DRAFTS, exist_ok=True)
    with open(os.path.join(DRAFTS, "prompts.jsonl"), "w", encoding="utf-8") as f:
        for e in rows:
            if e["in_catalog"]:
                continue
            f.write(json.dumps({
                "aphia_id": e["aphia_id"],
                "sci_name": e["sci_name"],
                "name_ko": e["name_ko"],
                "name_en": e["name_en"],
                "family": e["taxonomy"].get("family"),
                "group": e["group"],
                "iucn": e["iucn"],
                "observed_in": e["top_regions"],
                "best_months_by_country": {cc: months_label(ms) for cc, ms in e["best_months"].items() if ms},
            }, ensure_ascii=False) + "\n")

    new = sum(1 for e in rows if not e["in_catalog"])
    log(f"[build] 후보 {len(rows)}종 (도감에 없는 새 종 {new}종) → {os.path.relpath(csv_path, REPO)}")
    log("        검수: review.csv의 status 열을 '승인' / '제외' 로 바꾸고, 이름이 틀리면 직접 고쳐요.")


# ───────────────────────── 7. 도감 반영 ─────────────────────────

FACT_KEYS = ["family", "iucn", "size", "habitat", "depth", "food", "overview", "where", "season", "didYouKnow", "tip", "danger", "idMarks", "lookalikes", "behaviorNote"]

def genus_level_entries(catalog: dict) -> dict:
    """도감에서 'Pterois spp.'처럼 속 단위로 적힌 항목: {속 이름: 번호}"""
    out = {}
    for sp in catalog.get("species", []):
        parts = (sp.get("sci_name") or "").replace("(", " ").split()
        if len(parts) >= 2 and parts[1].rstrip(".").lower() in ("spp", "sp"):
            out[parts[0]] = sp["no"]
    return out


REQUIRED = ["family", "size", "habitat", "depth", "food", "overview", "where", "season", "didYouKnow", "tip"]


def step_promote(http: Http, cfg: dict, dry_run: bool) -> None:
    csv_path = os.path.join(OUT, "review.csv")
    if not os.path.exists(csv_path):
        sys.exit("review.csv가 없어요. 먼저 build를 실행하세요.")
    with open(csv_path, encoding="utf-8-sig", newline="") as f:
        approved = [r for r in csv.DictReader(f) if r["status"].strip() == "승인"]

    drafts: dict[str, dict] = {}
    for p in sorted(glob.glob(os.path.join(DRAFTS, "facts-draft-*.json"))):
        for aid, d in (load_json(p, {}) or {}).items():
            drafts[str(aid)] = d

    catalog = load_json(CATALOG)
    facts = load_json(FACTS)
    have_sci = {s["sci_name"].strip().lower() for s in catalog["species"]}
    have_ko = {s["name_ko"].strip() for s in catalog["species"]}
    next_no = max(int(s["no"]) for s in catalog["species"]) + 1
    spp_genera = genus_level_entries(catalog)

    added, skipped = [], []
    for r in approved:
        aid = r["aphia_id"]
        if r["sci_name"].strip().lower() in have_sci:
            skipped.append((r["sci_name"], "이미 도감에 있음"))
            continue
        if not r["name_ko"].strip():
            skipped.append((r["sci_name"], "한국어 이름 없음"))
            continue
        if r["name_ko"].strip() in have_ko:
            skipped.append((r["sci_name"], f"한국어 이름 '{r['name_ko'].strip()}'이 이미 다른 종에 쓰임"))
            continue
        genus = r["sci_name"].strip().split()[0]
        if genus in spp_genera:
            log(f"  ! {r['sci_name']}: 도감 {spp_genera[genus]}번이 '{genus} spp.'로 이미 있어요. 따로 넣어도 되는지 확인하세요.")
        d = drafts.get(aid)
        if not d or not d.get("reviewed"):
            skipped.append((r["sci_name"], "검수 끝난 설명 없음(reviewed: true 필요)"))
            continue
        missing = [k for k in REQUIRED if not d.get(k)]
        if missing:
            skipped.append((r["sci_name"], "설명 항목 빠짐: " + ", ".join(missing)))
            continue
        no = f"{next_no:03d}"
        next_no += 1
        catalog["species"].append({
            "no": no, "group": r["group"], "subgroup": r["subgroup"],
            "name_ko": r["name_ko"].strip(), "name_en": r["name_en"].strip(), "sci_name": r["sci_name"].strip(),
            "art": "N", "art_key": "", "note": f"pipeline aphia:{aid}",
        })
        facts["facts"][no] = {k: d[k] for k in FACT_KEYS if d.get(k)}
        have_sci.add(r["sci_name"].strip().lower())
        have_ko.add(r["name_ko"].strip())
        added.append((no, r["name_ko"]))

    for no, name in added:
        log(f"  + {no} {name}")
    for sci, why in skipped:
        log(f"  - {sci}: {why}")
    log(f"[promote] 추가 {len(added)}종, 건너뜀 {len(skipped)}종{' (dry-run: 저장 안 함)' if dry_run else ''}")
    if added and not dry_run:
        save_json(CATALOG, catalog, indent=1)
        save_json(FACTS, facts, indent=1)


# ───────────────────────── CLI ─────────────────────────

def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["candidates", "worms", "wikidata", "gbif", "build", "promote", "all"])
    ap.add_argument("--offline", action="store_true", help="캐시에 있는 응답만 사용 (테스트용)")
    ap.add_argument("--dry-run", action="store_true", help="promote: 저장하지 않고 결과만 출력")
    ap.add_argument("--vernaculars", action="store_true", help="worms: WoRMS 일반명도 받기 (종마다 요청이 하나 더 생겨 느려져요)")
    ap.add_argument("--delay", type=float, default=0.25, help="요청 간격(초). 기본 0.25")
    args = ap.parse_args()
    cfg = load_config()
    http = Http(delay=args.delay, offline=args.offline)
    os.makedirs(OUT, exist_ok=True)
    steps = {
        "candidates": step_candidates, "worms": lambda h, c: step_worms(h, c, args.vernaculars), "wikidata": step_wikidata,
        "gbif": step_gbif, "build": step_build,
    }
    if args.step == "all":
        for name in ["candidates", "worms", "wikidata", "gbif", "build"]:
            steps[name](http, cfg)
    elif args.step == "promote":
        step_promote(http, cfg, args.dry_run)
    else:
        steps[args.step](http, cfg)


if __name__ == "__main__":
    main()

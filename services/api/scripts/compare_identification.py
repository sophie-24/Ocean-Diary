"""예전 방식(사진 1장 = 1종, 후보 3개)과 새 방식(여러 생물)을 같은 시험 세트로 실제 OpenAI에 돌려 비교한다.

실행 (services/api 에서. 실제 OpenAI 호출이라 비용이 든다):
    python scripts/compare_identification.py --photos <사진폴더> --labels <정답.csv> --out <결과폴더>

- OPENAI_API_KEY / OPENAI_MODEL 이 환경에 없으면 저장소 루트 .env 에서 그 두 값만 읽는다.
- 결과폴더에 raw-<방식>.json(사진별 AI 응답, 다시 돌리면 이어서 함), 비교-사진별.csv, 비교-요약.txt 를 쓴다.
- 채점 규칙은 eval_identification.py 와 같다. 예전 방식은 상위분류를 내지 않으므로 도감 밖 생물 점수는 0이다.
"""

from __future__ import annotations

import argparse
import csv
import json
import mimetypes
import os
import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[1]


def _load_env() -> None:
    env = REPO / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            key, _, value = line.partition("=")
            key = key.strip()
            if key in {"OPENAI_API_KEY", "OPENAI_MODEL", "OPENAI_REASONING_EFFORT"} and not os.environ.get(key):
                os.environ[key] = value.strip().strip('"').strip("'")
    os.environ.setdefault("IDENTIFICATION_PROVIDER", "openai")
    os.environ.setdefault("AI_PROVIDER_TIMEOUT_SECONDS", "120")


_load_env()
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

import _old_identification_providers as old_prov  # noqa: E402
from app import identification_providers as new_prov  # noqa: E402
from app.settings import settings  # noqa: E402
from eval_identification import load_catalog, load_labels  # noqa: E402


def run_old(data: bytes, mime: str, catalog) -> list[dict]:
    preds = old_prov.identify_with_configured_provider(
        data, mime, [old_prov.SpeciesLabel(c.slug, c.common_name_ko, c.scientific_name, c.common_name_en, c.group_ko) for c in catalog]
    )
    return [{"group": None, "candidates": [[p.slug, p.confidence_band] for p in preds]}] if preds else []


def run_new(data: bytes, mime: str, catalog) -> list[dict]:
    orgs = new_prov.identify_with_configured_provider(data, mime, catalog)
    return [{"group": o.group_ko, "count": o.count, "candidates": [[c.slug, c.confidence_band] for c in o.candidates]} for o in orgs]


CLIP: dict[str, list[list]] = {}
CATALOG_BY_SLUG: dict = {}


def run_bioclip(data: bytes, mime: str, catalog, photo: str = "") -> list[dict]:
    ranked = CLIP.get(photo) or []
    bands = ["high" if s >= 0.5 else "medium" if s >= 0.2 else "low" for _, s in ranked[:3]]
    return [{"group": None, "candidates": [[slug, band] for (slug, _), band in zip(ranked[:3], bands)]}] if ranked else []


def run_clip10(data: bytes, mime: str, catalog, photo: str = "") -> list[dict]:
    """예전 방식(1번 호출) 그대로, 단 도감 전체 대신 BioCLIP이 고른 후보 10종만 보여 준다."""
    subset = [CATALOG_BY_SLUG[slug] for slug, _ in (CLIP.get(photo) or [])[:10] if slug in CATALOG_BY_SLUG]
    return run_old(data, mime, subset) if subset else []


def collect(mode, fn, photos_dir, truth, catalog, out_dir, workers):
    raw_path = out_dir / f"raw-{mode}.json"
    raw = json.loads(raw_path.read_text(encoding="utf-8")) if raw_path.exists() else {}
    todo = [p for p in truth if p not in raw or "error" in raw[p]]

    def one(photo):
        path = photos_dir / photo
        mime = mimetypes.guess_type(path.name)[0] or "image/jpeg"
        t = time.monotonic()
        try:
            kwargs = {"photo": photo} if mode in {"bioclip", "clip10"} else {}
            return photo, {"organisms": fn(path.read_bytes(), mime, catalog, **kwargs), "seconds": round(time.monotonic() - t, 1)}
        except Exception as exc:  # noqa: BLE001
            return photo, {"error": getattr(exc, "code", repr(exc)), "seconds": round(time.monotonic() - t, 1)}

    with ThreadPoolExecutor(workers) as pool:
        for i, (photo, res) in enumerate(pool.map(one, todo), 1):
            raw[photo] = res
            print(f"[{mode}] {i}/{len(todo)} {photo}: {res.get('error') or len(res['organisms'])} ({res['seconds']}s)", flush=True)
            raw_path.write_text(json.dumps(raw, ensure_ascii=False, indent=1), encoding="utf-8")
    return raw


def score(raw, truth, slug_to_no, no_to_name):
    t = defaultdict(float)
    per = {}
    for photo, gt in truth.items():
        res = raw.get(photo, {})
        if "error" in res or not res:
            t["errors"] += 1
            per[photo] = {"err": res.get("error", "없음")}
            continue
        orgs = res["organisms"]
        top1 = {slug_to_no.get(o["candidates"][0][0]) for o in orgs if o["candidates"]}
        top3 = {slug_to_no.get(c[0]) for o in orgs for c in o["candidates"]}
        groups = " ".join(o.get("group") or "" for o in orgs)
        gt_nos = {g["no"] for g in gt if g["no"]}
        missed, hit = [], 0
        for g in gt:
            if g["no"]:
                t["gt_species"] += 1
                t["top1"] += g["no"] in top1
                if g["no"] in top3:
                    t["top3"] += 1
                else:
                    missed.append(f"{g['no']} {no_to_name.get(g['no'], g['name'])}")
            else:
                t["gt_group"] += 1
                key = g["group"].replace("류", "")
                if key and key in groups:
                    t["group_hit"] += 1
                else:
                    missed.append(f"(도감 밖) {g['group']}")
        wrong = sorted(n for n in top1 - gt_nos if n)
        multi = len(gt) > 1
        all_found = all(
            (g["no"] in top3) if g["no"] else (g["group"].replace("류", "") in groups and g["group"])
            for g in gt
        )
        t["photos"] += 1
        t["all_found"] += all_found
        t["multi_photos"] += multi
        t["multi_all_found"] += multi and all_found
        t["main_top1"] += bool(gt and gt[0]["no"] and gt[0]["no"] in top1)
        t["main_top3"] += bool(gt and gt[0]["no"] and gt[0]["no"] in top3)
        t["main_total"] += bool(gt and gt[0]["no"])
        t["wrong"] += len(wrong)
        t["predicted"] += len(orgs)
        t["seconds"] += res["seconds"]
        per[photo] = {
            "orgs": " / ".join(
                f"{o.get('group') or ''}→" + ",".join(f"{no_to_name.get(slug_to_no.get(c[0], ''), c[0])}({c[1]})" for c in o["candidates"])
                for o in orgs
            ),
            "missed": "; ".join(missed),
            "wrong": "; ".join(f"{n} {no_to_name.get(n, '')}" for n in wrong),
            "sec": res["seconds"],
            "n": len(orgs),
        }
    return t, per


def pct(a, b):
    return f"{a / b:.0%} ({int(a)}/{int(b)})" if b else "-"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--photos", required=True, type=Path)
    ap.add_argument("--labels", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--modes", default="old,new")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--clip", type=Path, help="bioclip_rank.py 결과 JSON (bioclip, clip10 방식에 필요)")
    args = ap.parse_args()
    if not settings.openai_api_key:
        print("OPENAI_API_KEY 가 없습니다 (환경 또는 저장소 루트 .env).")
        return 2
    args.out.mkdir(parents=True, exist_ok=True)
    catalog, slug_to_no, no_to_name = load_catalog()
    truth = load_labels(args.labels)
    if args.limit:
        truth = dict(list(truth.items())[: args.limit])
    print(f"모델 {settings.openai_model}, reasoning {settings.openai_reasoning_effort or '-'}, 사진 {len(truth)}장, 재확인 최대 {settings.identification_recheck_max}")
    if args.clip:
        CLIP.update(json.loads(args.clip.read_text(encoding="utf-8")))
    CATALOG_BY_SLUG.update({c.slug: c for c in catalog})
    fns = {"old": run_old, "new": run_new, "bioclip": run_bioclip, "clip10": run_clip10}
    modes = [m for m in args.modes.split(",") if m in fns]
    if {"bioclip", "clip10"} & set(modes) and not CLIP:
        print("--clip 결과 JSON이 필요합니다.")
        return 2
    results = {m: score(collect(m, fns[m], args.photos, truth, catalog, args.out, args.workers), truth, slug_to_no, no_to_name) for m in modes}

    lines = [f"모델 {settings.openai_model}, reasoning {settings.openai_reasoning_effort or '-'}, 사진 {len(truth)}장", ""]
    rows = [
        ("정답 생물(도감 안) 후보 3개 안에 찾음", lambda t: pct(t["top3"], t["gt_species"])),
        ("정답 생물(도감 안) 1순위로 맞힘", lambda t: pct(t["top1"], t["gt_species"])),
        ("도감 밖 생물 상위분류 맞힘", lambda t: pct(t["group_hit"], t["gt_group"])),
        ("주인공 생물 1순위 맞힘", lambda t: pct(t["main_top1"], t["main_total"])),
        ("주인공 생물 후보 3개 안", lambda t: pct(t["main_top3"], t["main_total"])),
        ("여러 생물 사진에서 전부 찾음", lambda t: pct(t["multi_all_found"], t["multi_photos"])),
        ("엉뚱한 1순위(정답에 없는 종)", lambda t: str(int(t["wrong"]))),
        ("AI가 낸 생물 수 합계", lambda t: str(int(t["predicted"]))),
        ("사진당 평균 시간(초)", lambda t: f"{t['seconds'] / max(1, t['photos']):.1f}"),
        ("오류 난 사진", lambda t: str(int(t["errors"]))),
    ]
    lines.append("지표 | " + " | ".join({"old": "예전 방식", "new": "새 방식", "bioclip": "BioCLIP만", "clip10": "BioCLIP 10종 + AI"}.get(m, m) for m in modes))
    for label, f in rows:
        lines.append(f"{label} | " + " | ".join(f(results[m][0]) for m in modes))
    summary = "\n".join(lines)
    print("\n" + summary)
    (args.out / "비교-요약.txt").write_text(summary + "\n", encoding="utf-8")

    with (args.out / "비교-사진별.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        head = ["사진", "정답 생물 수"]
        for m in modes:
            head += [f"{m} AI 결과", f"{m} 놓친 생물", f"{m} 엉뚱한 1순위", f"{m} 초"]
        w.writerow(head)
        for photo, gt in truth.items():
            row = [photo, len(gt)]
            for m in modes:
                p = results[m][1].get(photo, {})
                row += [p.get("orgs", p.get("err", "")), p.get("missed", ""), p.get("wrong", ""), p.get("sec", "")]
            w.writerow(row)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

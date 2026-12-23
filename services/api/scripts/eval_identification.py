"""여러 생물 인식 시험: 사진 폴더 + 정답 CSV로 AI 식별을 돌려 생물별 정확도를 잰다.

정답 CSV (UTF-8, 한 줄 = 사진 속 생물 한 종류):
    사진,번호,도감번호,이름,상위분류,확실도,메모
    reef_001.jpg,1,037,오셀라리스흰동가리,흰동가리류,확실,
    reef_001.jpg,2,,,새우류,추정,말미잘 속 작은 새우
- 도감번호가 비어 있으면 도감에 없는 생물(상위분류만 맞히면 됨)이다.
- 생물이 하나도 없는 사진은 번호를 비우고 한 줄만 쓴다.

실행 (services/api 에서, 실제 OpenAI 호출이므로 비용이 든다. 사진 1장에 1~4번 호출):
    IDENTIFICATION_PROVIDER=openai OPENAI_API_KEY=... \
    python scripts/eval_identification.py --photos <사진폴더> --labels <정답.csv> [--out 결과.csv]

지표:
- 생물 재현율: 정답 생물(도감번호 있는 것) 중 AI가 어느 생물의 후보 3개 안에 넣은 비율
- 1순위 정답률: 정답 생물 중 어느 생물의 1순위로 나온 비율
- 놓친 생물: 정답에는 있는데 AI 결과 어디에도 없는 생물 (도감 밖 생물은 상위분류 글자로 느슨하게 비교)
- 엉뚱한 생물: AI가 1순위로 냈는데 그 사진 정답에 없는 종
"""

from __future__ import annotations

import argparse
import csv
import json
import mimetypes
import sys
import time
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.identification_providers import SpeciesLabel, identify_with_configured_provider  # noqa: E402
from app.seed_species import CATALOG_V3_PATH, _slug  # noqa: E402


def load_catalog() -> tuple[list[SpeciesLabel], dict[str, str], dict[str, str]]:
    data = json.loads(CATALOG_V3_PATH.read_text(encoding="utf-8"))
    labels, slug_to_no, no_to_name = [], {}, {}
    for item in data["species"]:
        slug = f"v3-{item['no']}-{_slug(item['name_en'])}"
        labels.append(SpeciesLabel(slug, item["name_ko"], item.get("sci_name") or "", item["name_en"], item["group"]))
        slug_to_no[slug] = item["no"]
        no_to_name[item["no"]] = item["name_ko"]
    return labels, slug_to_no, no_to_name


def load_labels(path: Path) -> dict[str, list[dict]]:
    by_photo: dict[str, list[dict]] = defaultdict(list)
    with path.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            photo = (row.get("사진") or "").strip()
            if not photo:
                continue
            by_photo[photo]  # keep photos with no organisms
            if (row.get("번호") or "").strip():
                no = (row.get("도감번호") or "").strip()
                by_photo[photo].append({
                    "no": no.zfill(3) if no else "",
                    "group": (row.get("상위분류") or "").strip(),
                    "name": (row.get("이름") or "").strip(),
                })
    return by_photo


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--photos", required=True, type=Path)
    parser.add_argument("--labels", required=True, type=Path)
    parser.add_argument("--out", type=Path, default=Path("eval-result.csv"))
    args = parser.parse_args()

    catalog, slug_to_no, no_to_name = load_catalog()
    truth = load_labels(args.labels)
    totals = defaultdict(int)
    rows = []
    for photo, gt in truth.items():
        path = args.photos / photo
        if not path.exists():
            print(f"[건너뜀] 사진 없음: {photo}")
            continue
        mime = mimetypes.guess_type(path.name)[0] or "image/jpeg"
        started = time.monotonic()
        organisms = identify_with_configured_provider(path.read_bytes(), mime, catalog)
        elapsed = time.monotonic() - started
        top1 = {slug_to_no.get(o.candidates[0].slug) for o in organisms if o.candidates}
        top3 = {slug_to_no.get(c.slug) for o in organisms for c in o.candidates}
        groups = " ".join(o.group_ko or "" for o in organisms)
        gt_nos = {g["no"] for g in gt if g["no"]}
        found_top1 = found_top3 = 0
        missed = []
        for g in gt:
            if g["no"]:
                totals["gt_species"] += 1
                if g["no"] in top1:
                    found_top1 += 1
                if g["no"] in top3:
                    found_top3 += 1
                else:
                    missed.append(f"{g['no']} {no_to_name.get(g['no'], g['name'])}")
            else:
                totals["gt_group_only"] += 1
                key = g["group"].replace("류", "")
                if key and key in groups:
                    totals["group_hit"] += 1
                else:
                    missed.append(f"(도감 밖) {g['group'] or g['name']}")
        wrong = sorted(n for n in top1 - gt_nos if n)
        totals["top1"] += found_top1
        totals["top3"] += found_top3
        totals["wrong"] += len(wrong)
        totals["photos"] += 1
        totals["predicted"] += len(organisms)
        totals["seconds"] += elapsed
        rows.append({
            "사진": photo,
            "정답 생물 수": len(gt),
            "AI 생물 수": len(organisms),
            "AI 결과": " / ".join(
                f"{i}. {o.group_ko or ''} → "
                + ", ".join(f"{no_to_name.get(slug_to_no.get(c.slug, ''), c.slug)}({c.confidence_band})" for c in o.candidates)
                for i, o in enumerate(organisms, start=1)
            ),
            "놓친 생물": "; ".join(missed),
            "엉뚱한 1순위": "; ".join(f"{n} {no_to_name.get(n, '')}" for n in wrong),
            "초": round(elapsed, 1),
        })
        print(f"{photo}: 정답 {len(gt)} / AI {len(organisms)} / 놓침 {len(missed)} / {elapsed:.1f}s")

    if rows:
        with args.out.open("w", encoding="utf-8-sig", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
    gt_species = max(1, totals["gt_species"])
    print("\n== 요약 ==")
    print(f"사진 {totals['photos']}장, 정답 생물 {totals['gt_species']}종(+도감 밖 {totals['gt_group_only']}), AI가 낸 생물 {totals['predicted']}개")
    print(f"생물 재현율(후보 3개 안): {totals['top3'] / gt_species:.0%}")
    print(f"1순위 정답률: {totals['top1'] / gt_species:.0%}")
    if totals["gt_group_only"]:
        print(f"도감 밖 생물 상위분류 맞힘: {totals['group_hit'] / totals['gt_group_only']:.0%}")
    print(f"엉뚱한 1순위: {totals['wrong']}개, 사진당 평균 {totals['seconds'] / max(1, totals['photos']):.1f}초")
    print(f"사진별 결과: {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

# 해양 생물 DB 확장 파이프라인

무료 공개 데이터만 써서 도감 후보 종을 모으고, 사람이 검수한 종만 도감(`data/species/species-v3.json` + `species-facts-ko.json`)에 넣는 도구예요. 파이썬 표준 라이브러리만 쓰기 때문에 따로 설치할 패키지는 없어요(Python 3.9 이상).

## 쓰는 데이터와 라이선스

| 단계 | 소스 | 가져오는 것 | 라이선스 |
|---|---|---|---|
| 1 | OBIS `api.obis.org` | 다이빙 지역·수심 40m 이내에서 관찰된 종과 관찰 수 | 집계 수치만 써요 (데이터셋은 CC0·CC BY) |
| 2 | WoRMS `www.marinespecies.org` | 유효 학명, AphiaID, 분류, 일반명 | CC BY 4.0 → 앱 정보 화면에 출처 표기 필요 |
| 3 | Wikidata `query.wikidata.org` | 한국어·영어 이름, IUCN 등급, 한국어 위키 링크 | CC0 |
| 4 | GBIF `api.gbif.org` | 나라별·월별 관찰 수 (집계만) | 집계 수치만 써요 |

FishBase(CC BY-NC), 위키백과 본문(CC BY-SA), 다른 다이빙 앱 내용은 쓰지 않아요. 사진도 가져오지 않아요.

## 실행 순서

저장소 폴더에서 실행해요(Windows PowerShell 기준).

```powershell
python scripts/species_pipeline/pipeline.py all
```

`all`은 1–5단계를 차례로 돌려요. 처음엔 지역 18곳과 후보 종이 많아서 **1–2시간쯤** 걸릴 수 있어요. 응답은 `data/species/pipeline/cache/`에 저장되기 때문에 중간에 끊겨도 다시 실행하면 이어서 진행돼요. 단계별로 따로 돌릴 수도 있어요: `candidates`, `worms`, `wikidata`, `gbif`, `build`.

결과물(`data/species/pipeline/`):

- `review.csv`: 검수 시트예요. 엑셀로 열면 돼요.
- `05-candidates-merged.json`: 합친 전체 데이터예요.
- `drafts/prompts.jsonl`: 설명 초안을 쓸 때 넣는 입력이에요.

## 검수 → 설명 초안 → 도감 반영

1. **종 고르기**: `review.csv`의 `status`를 `승인` 또는 `제외`로 바꿔요. 한국어 이름이 비어 있거나 틀리면 `name_ko`를 직접 고쳐요. `needs_review` 열에 확인할 점이 적혀 있어요. 다시 `build`해도 직접 고친 값은 유지돼요.
2. **설명 초안**: 승인한 종의 `drafts/prompts.jsonl` 줄을 Claude에게 주고 `DRAFTING.md` 형식으로 초안을 받아요. 받은 초안은 `drafts/facts-draft-001.json` 같은 이름으로 저장해요.
3. **설명 검수**: 사람이 읽고 사실을 확인한 종만 `"reviewed": true`로 바꿔요.
4. **반영**: 먼저 `python scripts/species_pipeline/pipeline.py promote --dry-run`으로 결과를 확인하고, 문제가 없으면 `--dry-run` 없이 실행해요. 새 종은 315번부터 붙고, 일러스트 없이(`art: "N"`) 들어가요.

`promote`는 다음 종을 자동으로 건너뛰어요: 학명이 도감에 이미 있는 종, 한국어 이름이 비었거나 다른 종과 겹치는 종, 검수 끝난 설명이 없는 종.

## 지역·조건 바꾸기

`config.json`에서 바꿀 수 있어요.

- `regions`: 다이빙 지역 사각형(WKT, 경도 위도 순서)이에요. `country`는 GBIF 월별 통계에 쓰는 나라 코드예요.
- `contact`: Wikidata가 요청을 거부(HTTP 403)하면 여기에 연락처(이메일이나 GitHub 주소)를 넣어요. 요청 헤더(User-Agent)에만 쓰여요.
- `max_depth_m`(기본 40), `min_obis_records`(기본 5), `max_candidates`(기본 1500)
- `groups.rules`: WoRMS 분류를 앱의 그룹(상어/가오리/물고기…)으로 나누는 규칙이에요. 어느 규칙에도 맞지 않는 종(조류, 플랑크톤 등)은 빠져요.

## 주의

- 한국어 이름은 Wikidata와 WoRMS 값이라 틀릴 수 있어요. 예를 들어 근연종 이름이 붙어 있는 경우가 있으니 꼭 검수해 주세요. 국립해양생물자원관 국명과 비교하면 좋아요.
- 월별 통계는 관찰(사진 기록) 수라서, 다이버가 많이 가는 성수기에 몰리는 경향이 있어요. "만나기 좋은 시기"의 참고 자료로만 쓰고 그대로 믿지는 마세요.
- WoRMS(CC BY) 출처 표기를 앱 정보 화면에 넣어야 해요. 예: "분류 정보: WoRMS Editorial Board, World Register of Marine Species".

# places_pipeline — 탐험 지도 검색 데이터

`data/places/places-v1.json`(탐험 탭 지도 검색)을 만드는 스크립트. 앱은 이 파일 하나만 읽어요.

## 입력 (모두 무료·오픈 라이선스)

| 입력 | 내용 | 라이선스 |
|---|---|---|
| `curated_kr.tsv` | 국내 다이빙 포인트·섬 (제주, 울릉·독도, 동해, 남해 등) 한국어 이름·별칭·대략 좌표 | Mola 작성 |
| `curated_world.tsv` | 해외 다이빙 명소·지역의 한국어 이름·별칭·대략 좌표 | Mola 작성 |
| `nominatim.json` | 위 목록을 OpenStreetMap Nominatim으로 찾은 좌표 캐시 (`fetch_nominatim.py`) | ODbL (© OpenStreetMap contributors) |
| [dive-sites-open](https://github.com/AndreiC79/dive-sites-open) `data/divesites.csv` | 전 세계 다이빙 포인트 3,311곳 (OpenStreetMap + Wikidata) | ODbL 1.0 |
| [Natural Earth](https://www.naturalearthdata.com/) 10m/50m GeoJSON | 나라, 섬·제도, 바다·만·해협, 주/도, 도시 (한국어 이름 `NAME_KO` 포함) | 퍼블릭 도메인 |

Nominatim 좌표는 TSV의 대략 좌표 근처(국내 25 km, 해외 50 km)일 때만 씁니다. 같은 이름의 엉뚱한 장소(예: 서울의 식당 "속초항")를 걸러내기 위해서예요. 걸러진 항목은 빌드할 때 `FLAG`로 출력돼요.

## 다시 만들기

```sh
# 1) Natural Earth GeoJSON 받기 (github 미러)
mkdir -p /tmp/ne && cd /tmp/ne
B=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson
for f in ne_50m_admin_0_countries ne_10m_geography_regions_points ne_10m_geography_regions_polys \
         ne_10m_geography_marine_polys ne_10m_admin_1_states_provinces ne_10m_populated_places; do
  curl -sfO $B/$f.geojson; done
# 2) 다이빙 포인트
git clone --depth 1 https://github.com/AndreiC79/dive-sites-open /tmp/dive-sites-open
# 3) (TSV에 새 장소를 넣었을 때만) Nominatim 좌표 받기 — 1초에 1건
python scripts/places_pipeline/fetch_nominatim.py
# 4) 빌드
python scripts/places_pipeline/build_places.py --ne /tmp/ne \
  --dives /tmp/dive-sites-open/data/divesites.csv --out data/places/places-v1.json
# 5) 확인
cd apps/mobile && npm run test:places
```

국내 포인트를 추가하려면 `curated_kr.tsv`에 한 줄 넣고 3~5를 실행하면 돼요.

## 라이선스 의무 (중요)

- 다이빙 포인트와 Nominatim 좌표는 **ODbL**: 앱 지도에 "© OpenStreetMap contributors" 표기(이미 지도 우하단에 있음)를 유지하고, `places-v1.json`은 ODbL 파생 데이터베이스이므로 요청이 오면 이 파일을 ODbL로 제공할 수 있어야 해요.
- Natural Earth는 표기 의무가 없지만 `places-v1.json`의 `attribution`에 함께 적어 두었어요.

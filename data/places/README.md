# places-v1.json

탐험 탭 지도 검색용 장소 목록(약 1.7만 곳). 직접 고치지 말고 `scripts/places_pipeline/`로 다시 만들어요.

행 형식: `[이름, 별칭(;로 구분), 위도, 경도, 종류, 부가설명(나라·지역), 지도 확대 폭(latitudeDelta)]`
종류: `kr` 국내 포인트, `spot` 해외 명소, `dive` 다이빙 포인트(OSM·Wikidata), `area` 다이빙 지역, `island` 섬·제도, `country` 나라, `region` 주/도, `sea` 바다, `city` 도시.

데이터 출처와 라이선스: 다이빙 포인트 © OpenStreetMap contributors (ODbL 1.0)·Wikidata (CC0) via dive-sites-open, 나라·섬·바다·지역·도시 Natural Earth (퍼블릭 도메인), 국내 포인트·한국어 이름 Mola (좌표는 OpenStreetMap Nominatim으로 확인). 이 파일은 ODbL 파생 데이터베이스예요.

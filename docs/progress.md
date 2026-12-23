# OCEAN DIARY 개발 현황

마지막 갱신: 2026-12-21 KST

이 문서는 작업 단위가 끝날 때 현재 코드, 확인 결과, 다음 단계를 갱신합니다. 진행 중인 명령의 초 단위 화면을 스트리밍하지는 않으며, 작업 중간에도 이 채팅에 주요 변경과 검사 상태를 알립니다.

## 현재 단계

### 2026-12-22 · 일러스트 98종 추가, 도감 364종 모두 그림 연결 (Claude 세션)

- 사용자가 준 시트 11장(98종)을 생물별로 잘라 `apps/mobile/assets/illustrations/species/*.webp`(540x240, 투명)로 저장하고 `SPECIES_ART`와 `species-v3.json`(`art`, `art_key`)에 연결. `SeaCreature`는 왼쪽을 보는 그림을 전제로 하므로 오른쪽을 보던 10종(092~097, 146, 178, 181, 353)은 좌우를 뒤집음.
- **그림이 실제 종과 다름**: `species-facts-ko.json`의 `idMarks`와 눈으로 대조해 25종이 뚜렷하게 다름. 049, 118, 315, 316, 318, 319, 320, 323, 324, 325, 326, 329, 334, 336, 338, 340, 343, 347, 348, 351, 353, 354, 355, 359, 360. **사용자 결정: 다시 그릴 때까지 숨김** → 이 25종은 `art: "N"`, `art_key: ""`(파일과 `SPECIES_ART` 키는 남아 있음). 새 그림은 같은 파일명으로 덮어쓰고 `art: "Y"`와 `art_key`를 채우면 됨.
- **숨겼던 25종 해결(같은 날)**: 사용자가 다시 그린 시트를 종별 특징과 대조해 25종 모두 교체, `art: "Y"`로 복구. 아쉬운 점: 353은 껍데기가 원뿔고둥보다 뾰족하고, 323은 돌기 띠가 실제보다 여러 번 반복됨.
- 318 노란테민챙이아재비 설명 수정(사용자 요청): "검은 몸에 노란·파란 테두리" → 흰 바탕에 회갈색 그물무늬, 연노란 테두리(근거: Sea Slug Forum, reeflex).
- 확인: 364개 키·파일·카탈로그 일치, `test:sea` 11개·`test:home` 6개 통과. **실기기 미확인**. 서버 `art_key`는 `fly deploy`(seed_species) 때 반영.

### 2026-12-21 · 사진 한 장에서 여러 생물 찾기 (1단계) (Claude 세션)

- **문제(사용자)**: 사진에 생물이 여럿 있어도 하나만 잡음. 원인은 설계: AI에게 "후보 최대 3개"만 묻고(위치 없음), DB 후보가 사진 단위, 화면도 사진 1장 = 1종. 리서치·비교: `/mnt/project-files/mola-ai-id/research/여러-생물-인식-고도화.md`.
- **서버**: AI 응답을 `organisms[]`로 바꿈. 생물(같은 종 떼는 하나로 묶고 count)마다 위치 박스(0-1000, ymin/xmin/ymax/xmax), 한국어 상위분류(`group_ko`, 예: 나비고기류), 후보 최대 3개, 최대 8종. 1순위가 high가 아니거나 화면의 15%보다 작은 생물은 그 부분을 잘라(여백 20%, 짧은 변 320px 이상) 한 번 더 물어봄(`IDENTIFICATION_RECHECK_MAX`, 기본 3, 0이면 끔). 재확인 실패는 무시하고 첫 답 유지. 같은 종이 두 번 나오면 하나만 남김. 후보 있는 생물이 앞.
- **DB** 마이그레이션 `0017_identification_detections`: 새 테이블 `identification_detections`(job, position, box, group_label, count) + `identification_candidates.detection_id`. 순위 유일성은 생물별(예전 행은 detection_id NULL로 사진별 그대로). `REQUIRED_DB_SCHEMA_REVISION` = 0017.
- **API 호환**: `GET /v1/identification-jobs/{id}`에 `organisms` 추가. 기존 `candidates`는 첫 생물의 후보라 **예전 앱도 그대로 동작**. 관찰 저장(`ai_confirmed`)은 어느 생물의 후보든 허용(기존 검사 그대로), 사진 1장에 관찰 여러 개 가능.
- **관리자 로그**: 후보에 `organism`(몇 번째 생물)·`group`, 항목에 `organisms` 추가. '정답'은 고른 종이 **어느 생물이든 1순위**였을 때.
- **앱**: 결과 화면에서 박스가 있으면 사진을 잘리지 않게(contain) 보여주고 생물마다 번호 박스. 여러 종이면 "이 사진에서 친구 N종을 찾았어요" + 칩(번호·이름·×마리), 생물별로 "N번 이 친구가 맞나요?" → 저장하면 다음 생물로, "N번 친구는 건너뛸게요". 생물마다 저장 키 `saveKey:o<position>`. 모두 끝나면 사진 완료(`saved` + `extra`), 다 건너뛰면 건너뜀. 후보 없이 상위분류만 있으면 "○○류 같아요. 이름으로 찾아볼까요?". 마지막 요약은 "사진 N장에서 친구 M종". 예전 서버 응답·저장된 세션은 후보 목록을 생물 1개로 취급.
- **시험 도구**: `services/api/scripts/eval_identification.py` (사진 폴더 + 정답 CSV → 생물 재현율, 1순위 정답률, 놓친 생물, 엉뚱한 1순위). 실제 OpenAI 호출이라 비용 발생.
- 확인: 컨테이너 PostgreSQL에서 마이그레이션 up/down/up, 새 테스트 9개 통과(기존 실패 2건 `test_site_stamp_and_places_and_summary`(314→364 종 수), `test_admin_sea_stats`는 변경 전부터 실패). 앱 tsc: discover 파일 오류 없음. **실제 OpenAI로는 아직 안 돌림, 실기기 미확인**(박스 위치가 사진과 맞는지 특히).
- **배포**: `fly deploy`(마이그레이션 자동) + 앱은 JS만 바뀌어 OTA 가능. 순서는 서버 먼저(예전 앱은 영향 없음).

### 2026-12-18 · 로그북·그림일기 저장 후 나가기 정리 (Claude 세션)

- **문제(사용자)**: 저장 후 X를 누르면 로그북이 아니라 홈 탭으로 감. 그림일기 없이 완료해도 저장이 확실해야 하고, 그림일기는 완료 → 완성본 → 완료 → 로그북 목록이어야 함.
- **원인**: 나가기가 `dismissAll()`이라 탭 화면으로만 돌아가고 탭은 직전 탭(대개 홈) 그대로였음. "저장하고 그림일기 쓰기"는 로그를 `is_draft: true`(작성 중)로 만들어서, 그림일기를 끝내지 않으면 계속 작성 중으로 남았음.
- **수정**: `src/lib/nav.ts` `goToLogbook(router)` = `router.dismissTo("/log")` (스택을 비우고 로그북 탭 선택). 상세 X·완료, 삭제 후, 임시저장, 가져오기 "로그북으로", 그림일기 "나중에"에 사용. 로그는 임시저장일 때만 `is_draft: true`, 수정 완료는 `is_draft: false`. 그림일기 꾸미기 "완료" → 저장 후 **완성본 보기**(편집 잠금, 아래 "다시 꾸미기 / 완료"), 완성본의 완료 → 로그북 목록. 글 고치기 → 고치기 완료 → 꾸미기 화면으로 돌아가 완성본 보기(`show=done` 파라미터). 글 없이 저장 → 상세(완료 버튼 있음).
- 확인: 컨테이너 tsc 새 오류 없음. **실기기 미확인**(특히 dismissTo가 로그북 탭을 고르는지).

### 2026-12-18 · 키보드가 입력칸을 가리는 문제 + 이메일 로그인 (Claude 세션)

- **원인**: RN `KeyboardAvoidingView`를 iOS에서만 켜 두어서 Android(edge-to-edge)는 아무것도 안 했고, iOS도 부모 기준 y로 겹침을 계산해 헤더·SafeArea 높이만큼 덜 올렸으며, 스크롤 화면에서 포커스된 칸까지 스크롤해 주지 않았음. 로그인 화면은 아예 키보드 처리가 없었음.
- **공용 부품** `src/components/ui/KeyboardAware.tsx` (JS만, 네이티브 모듈 없음 → OTA 가능): `KeyboardAwareScrollView`(ScrollView 대체: 키보드가 뜨거나 다른 칸을 누르면 포커스된 칸을 키보드 위로 스크롤, 가려지는 높이만큼 아래 여백), `useKeyboardAwareScroll`(FlatList용), `KeyboardSafeView`(스크롤 없는 화면: 겹치는 만큼 paddingBottom). 창 기준 좌표(measureInWindow)로 키보드 윗변과 비교해서 Android에서 창이 실제로 줄어드는 경우엔 두 번 올라가지 않음.
- **적용**: 로그인, 닉네임, 로그 작성, 로그 가져오기, 그림일기 쓰기, 제보하기, 사진 결과의 생물 검색. 새 입력 화면은 이 부품을 쓸 것(그냥 KeyboardAvoidingView 금지). 상단 검색칸(도감·탐험 지도)은 키보드와 안 겹쳐서 그대로.
- **이메일 로그인**: "이메일로 로그인 (기존 계정)"을 다시 누르면 칸이 닫히던 토글 제거(한 번 열면 유지), 화면이 다시 그려져도 열린 상태·이메일 유지, 이메일 엔터 → 비밀번호, 비밀번호 엔터 → 로그인. 실패 이유를 구분해서 보여 줌(비밀번호 틀림 / 이메일 인증 안 됨 / 네트워크 / 요청 제한).
- **로그 저장 후 나가기**: 새 로그를 저장하면 상세 화면이 `from=saved`로 열리고, 아래에 "로그북에 저장했어요" + **완료** 버튼(로그북 목록으로), 왼쪽 위는 X. 스쿠버 "수면, 수중 기록" 카드가 비어 있으면 "수심·시간은 아직 비어 있어요" 표시. **기록 수정**: 상세 화면 오른쪽 위 "수정" → `/log/edit/[id]`(LogFormScreen `editLog`, 저장된 값으로 채움, 종류 토글·임시저장 숨김, "수정 완료" = 기존 PATCH `/v1/dive-logs/{id}`). details는 폼이 쓰는 키만 바꾸고 나머지(다이브 컴퓨터 profile·import 등)는 유지. 명소(site_id)는 바뀐 경우에만 보냄. 서버 변경 없음.
- 확인: 컨테이너 tsc에서 바꾼 파일 오류 없음(기존 오류 그대로). **실기기 미확인**.

### 2026-12-17 · EAS Update(OTA) 도입 + iOS 빌드 5 (Claude 세션)

- **결정(사용자)**: 빌드 4는 심사에 내지 않고, 로그인 버튼 폭 수정(`app/login.tsx`) + expo-updates를 넣은 **빌드 5(1.0.0)**로 심사.
- `expo-updates ~58.0.24` 추가(package.json, 로컬 `npm install` 필요). `app.json`: `runtimeVersion {policy: appVersion}`, `updates.url = u.expo.dev/<projectId>`, `checkAutomatically ON_LOAD`, `fallbackToCacheTimeout 0`(앱은 바로 뜨고, 새 업데이트는 받아 두었다가 다음 실행 때 적용). `ios.buildNumber` 4→5.
- `eas.json` 빌드 프로필마다 채널: development / preview / production.
- **OTA 보내기**: `npm run update:prod -- "메시지"` (`scripts/publish-update.mjs`). 로컬 `.env`·`.env.local`을 끄고(EXPO_NO_DOTENV=1) expo.dev production 환경변수만 씀. **그냥 `eas update`를 치면 안 됨**: 로컬 `.env`의 `EXPO_PUBLIC_DEV_AUTH_TOKEN`·LAN API 주소가 번들에 들어갈 수 있음.
- **규칙**: JS·이미지·데이터만 바뀐 수정 = OTA 가능. 네이티브 변경(새 네이티브 패키지, app.json 플러그인/권한)은 `version`을 올려(예: 1.0.1) 새 스토어 빌드. runtimeVersion = 앱 버전이라 버전을 안 올리고 네이티브를 바꾼 뒤 OTA를 보내면 기존 앱이 깨질 수 있음.
- 확인: 설정 파일만 바꿈. **실기기 미확인**(빌드 5에서 첫 OTA 수신).

### 2026-12-17 · 로그 작성 "현재 위치로 채우기" (위치는 기기 안에서만) (Claude 세션)

- **결정(사용자)**: GPS 좌표는 저장하지 않고, 폰 안에서만 위치를 써서 가까운 포인트 이름을 채운다. 서버(`dive_log_schemas.py`의 좌표 키 거부)·App Store 개인정보 라벨은 그대로(기기 안에서만 처리 = Apple 기준 "수집" 아님).
- **앱** `LogFormScreen`: 지역 칸 위에 "현재 위치로 채우기" 버튼. 누를 때만 위치 권한 요청 → 위치 1회(최근 5분 내 값 우선, 15초 제한) → `findNearby`로 8 km 안 다이빙 포인트(명소 스탬프 40곳 + `data/places` 국내·해외 포인트) 최대 4개를 거리순으로 보여줌. 지역 칸이 비어 있으면 40 km 안 다이빙 지역(없으면 25 km 안 섬·도시)으로 "나라, 지역" 채움. 포인트를 고르면 이름 채우고, 명소면 스탬프(site_id)도 연결. 좌표는 함수 안에서 버려지고 상태·서버로 가지 않음. 데이터가 앱에 들어 있어서 오프라인(보트 위)에서도 동작.
- 로직 `src/features/log/nearby.ts`(순수 함수, `npm run test:nearby` 6개 통과). OSM의 "Dive Site" 같은 의미 없는 이름은 거름.
- **네이티브**: `expo-location ~58.0.20` 추가(package.json, app.json 플러그인). iOS는 "사용 중에만" 권한 문구 하나(항상 허용·백그라운드 키 없음), Android는 COARSE/FINE만. **새 빌드 필요**(빌드 4에 포함). 로컬에서 `npm install` 필요.
- **개인정보**: 앱 `PrivacyScreen`, 웹 `/privacy`, `docs/privacy-policy-draft.md`에 "현재 위치로 채우기는 기기 안에서만 위치를 쓰고 저장·전송하지 않음" 문구 추가. 웹은 Vercel 배포 필요.
- 확인: 컨테이너 tsc에서 새/바꾼 파일 오류 없음. **실기기 미확인**(권한 팝업, 실제 위치 정확도).

### 2026-12-17 · 탐험 지도 검색 확장: 나라·섬·국내 포인트 + DB에 없으면 지도 이동 (Claude 세션)

- **문제**: 탐험 지도 검색이 명소 40곳 안에서만 글자를 찾아서, 나라·섬·국내 포인트는 아예 검색되지 않았음.
- **데이터** `data/places/places-v1.json`(약 1.7만 곳, 1.3 MB, 앱은 처음 검색할 때만 불러옴): 국내 다이빙 포인트·섬 113곳(제주 문섬·범섬·섶섬·차귀도·우도…, 울릉도·독도, 고성·양양·속초·강릉·삼척, 포항·울진, 부산, 거제·통영·남해·여수·완도·신안 등, 한국어 이름+별칭), 해외 다이빙 명소·지역 210곳 한국어 이름, 전 세계 다이빙 포인트 3,261곳(OpenStreetMap+Wikidata, dive-sites-open, ODbL), 나라 242·섬/제도 700여·바다 295·주/도 4,588·도시 7,338(Natural Earth, 퍼블릭 도메인, 한국어 이름 포함). 좌표는 OSM Nominatim으로 확인(국내 25 km/해외 50 km 안일 때만 채택). 만드는 법·라이선스: `scripts/places_pipeline/README.md`.
- **앱** `SiteMapScreen`: 입력하면 명소(스탬프 40곳) → 장소 결과(종류·나라 표시) → "'검색어' 지도에서 찾기" 순으로 보여줌. 결과를 누르면 그 크기에 맞게 지도 이동 + 검색 핀 + 카드. 엔터 = 가장 잘 맞는 결과로 이동, 없으면 지도 검색. DB에 없으면 OpenStreetMap Nominatim(무료, 키 없음)으로 위치를 찾아 이동(엔터/버튼 때만 호출, 캐시). 확대(위도 폭 2.5° 이하)하면 화면 안 다이빙 포인트가 작은 점 핀으로 보임(최대 150개).
- 검색 로직 `src/data/placeSearch.ts`(순수 함수, `npm run test:places` 통과), 로더 `places.ts`, 지오코딩 `geocode.ts`.
- 확인: 컨테이너 tsc에서 새/바꾼 파일 오류 없음(기존 오류 6건 그대로). **실기기 미확인**(지도 이동·핀·키보드).
- **배포**: JS와 데이터만 바뀜 → 새 네이티브 빌드·fly deploy·마이그레이션 필요 없음(앱 빌드에 포함되면 됨). 개인정보 처리방침의 제3자 목록에 "지도 검색어가 OpenStreetMap(Nominatim)에 전송됨"을 넣을지 검토 필요.

### 2026-12-17 · 사진으로 친구 찾기: 여러 장 슬라이드, 속도, 관리자 기록 (Claude 세션)

- **확인 결과**: 앱은 사진마다 따로 식별을 요청했지만(2장씩), 서버 작업자가 **한 번에 1장만** 처리했고, AI 호출 동안 그 사용자의 다른 요청(다음 사진 업로드·상태 확인)이 **사용자 잠금에 막혀 기다렸음**. 그래서 여러 장이 사실상 한 줄로 처리됨.
- **서버 속도**: `worker.py` 동시 처리(`WORKER_CONCURRENCY`, 기본 4, SKIP LOCKED라 중복 없음). 사용자 잠금을 공유 잠금으로(`auth.py`, `worker.py`; 계정 삭제만 배타 잠금). OpenAI 요청: `reasoning.effort=low`(`OPENAI_REASONING_EFFORT`, gpt-6-luna 기본값 medium이 대기의 큰 몫), 도감 목록을 JSON 대신 한 줄 형식으로(입력 토큰 감소), `prompt_cache_key` 고정, `max_output_tokens` 300→1500(추론 토큰 포함 한도).
- **앱 슬라이드**: 결과 화면 = 사진별 가로 슬라이드(점 표시, 분석 중/실패 재시도/저장됨 상태). 저장하면 다음 남은 사진으로 넘어가고, 다 끝나면 수집 화면이 이번에 기록한 친구들을 가로 카드로 보여줌. 앱 동시 요청 3장. 선택값은 사진별(`PhotoWork.picked/manual`).
- **고른 사진 지우기**: 사진 고르기 화면에서 사진마다 × 로 지우기, "모두 지우기". 바닷속 친구 찾기를 안 하고 화면을 떠나면 고른 사진은 기기 저장·복구 대상에서 빠지고 복사본도 지움(시작한 사진만 이어하기로 남음).
- **새 기록의 만난 생물**: 로그 작성 중 사진으로 확정한 생물이 "만난 생물"과 "사진으로 생물 추가" 사이에 표시됨(`recentSaves`), 로그를 저장하면 그 관찰들을 새 로그에 연결(PATCH dive_log_id).
- **관리자 AI 식별 로그**(`/admin/identifications`): 사진 썸네일(10분 서명 URL), AI 후보 1~3순위, 사용자 선택(1순위 맞음/다른 후보/직접 고름/이름 없이/선택 안 함, 필터 가능), AI 처리 시간·대기열, 앱 이벤트 `discover_result`의 기다린 시간·결과 화면 체류 시간, 최근 30일 정확도 카드.
- 확인: 서버 pytest 새 `test_admin_identifications.py` 통과, events·admin 기존 테스트 통과(시드 데이터가 필요한 4개는 로컬 환경 문제로 실패, 이번 변경과 무관). 모바일 컨테이너 tsc에서 바뀐 파일 오류 없음. **실기기 미확인**(슬라이드 스와이프, 키보드).
- **배포 필요**: `fly deploy`(마이그레이션 없음). 웹 재배포(관리자). 앱은 JS만 변경(새 dev 빌드 불필요). 사용 모델이 추론 모델이 아니면 `fly secrets set OPENAI_REASONING_EFFORT=""`. 개인정보 처리방침에 "식별 품질 개선을 위해 운영자가 사진을 열람할 수 있음" 문구 검토 필요.

### 2026-12-17 · 탭 이동·로그북·홈 사용성 (Claude 세션)

- 발견 탭 닫기(X): 사진을 고른 상태면 고른 사진을 비우고 발견 첫 화면으로. 비어 있으면 직전 탭으로(`(tabs)/_layout.tsx` `backBehavior="history"`, 예전엔 항상 홈).
- 탭 다시 누르기 = 맨 위로: `TabBar`가 `tabPress` 이벤트를 보내고 로그북·발견·탐험(도감/명소/스티커/지도 목록)은 `useScrollToTop`, 홈은 `src/lib/useTabReselect.ts`로 시트 내리기+카드 닫기.
- 로그북: 큰 온보딩은 처음 한 번만(기기에 `mola:logbook-intro-done` 저장, 로그가 생기거나 건너뛰기/시작하면 끝). 목록을 다시 불러오는 중엔 로딩 표시. ⬇ 버튼 없애고 + 하나로 "다이브 컴퓨터에서 가져오기 / 새로 기록하기" 선택 시트. 손님은 로그인 안내(`requireAccount("log")`).
- 로그북 요약: "총 다이빙"이 스쿠버 수만 세던 것을 전체로. "누적/최대" → "총 수중 시간/최대 수심"으로 이름 바꾸고 값이 있을 때만 표시.
- 홈 생물 카드(못 만난 손님): "명소 보기" 대신 "생물 자세히 보기"(`/species/[no]`).
- 홈 소리: iOS 무음 스위치가 켜져 있으면 `playsInSilentMode:false` 때문에 완전히 묵음이었음 → true, 오디오 모드 설정을 기다린 뒤 재생, 볼륨 0.6→1(원본이 평균 -26 dB로 작음).
- 확인: 컨테이너 tsc에서 바꾼 파일 오류 없음. **실기기 미확인**(특히 소리·탭 재클릭).

### 2026-12-17 · 그림일기 꾸미기 개선 (Claude 세션)

- 지우개 탭 추가: 붓 그림만 문질러 지움(획을 잘라냄, 크기 3단계), 스티커는 기존 × 버튼. 되돌리기는 붓·지우개 공통 히스토리.
- 붓 딜레이 원인: 손가락 이동마다 JS로 넘겨 화면 전체를 setState로 다시 그리던 구조. 진행 중 획을 UI 스레드 shared value + Skia로 직접 그리도록 변경(이동 중 리렌더 0).
- 스티커 선택 시 캔버스 아래 크기 −/+ 버튼(35~260%), 핀치도 유지.
- "글 고치기": 꾸민 레이아웃을 먼저 저장 후 `write?mode=edit`로 열고, 글만 저장한 뒤 꾸미기 화면으로 back → 꾸미기 유지. 뒤로가기/다이빙 기록 탭으로 나갈 때도 레이아웃 자동 저장.
- 완료/다이빙 기록 탭 → 스택을 비우고 `log/[id]?from=diary`로 열어 X(닫기)로 바로 원래 탭으로 나감(예전엔 같은 기록 화면이 스택에 겹쳐 뒤로가기가 돌았음).
- typecheck: 새 오류 없음(DiaryCanvas·add() 기존 오류 2건은 그대로).

### 2026-12-17 · 회원가입 없이 둘러보기 (Claude 세션)

- 로그인 화면에 "회원가입 없이 둘러보기" 추가 → 게스트로 홈(나의 바다)·도감·탐험 지도·생물/명소 상세를 볼 수 있음. 앱을 껐다 켜도 게스트 유지(`mola:guest.v1`), 로그인/로그아웃하면 해제.
- 계정 기능은 로그인 유도 시트(`src/features/auth/LoginPrompt.tsx`, "로그인 / 회원가입" · "계속 둘러보기"): `app/_layout.tsx` AuthGate가 게스트의 `log/*`·`diary/*`·`discover/*`·`profile`·`nickname*` 진입을 되돌리고 시트를 띄움. 발견 탭 "사진 고르기"도 시트.
- 게스트는 토큰이 없어서 로그·도감 수집·요약·스탬프 조회가 빈 계정처럼 보이게 함(`queries.ts` `accountGet`). 계정이 바뀌면 모든 쿼리 다시 불러옴(`auth.tsx`).
- 게스트에겐 앱 소개 팝업을 띄우지 않음(가입 후 뜸). 확인: 컨테이너 tsc에서 바뀐 파일 오류 없음. **실기기 미확인.**

### 2026-12-17 · 다이브 컴퓨터 가져오기 화면 (Claude 세션)

- 새 화면 `app/log/import.tsx` → `src/features/log/LogImportScreen.tsx`: 파일 고르기(여러 개) → 다이브 목록 미리보기(날짜·장소·수심·시간·기체·작은 수심 그래프, 이미 있는 다이브는 "이미 있음"으로 선택 해제) → 빠진 지역·포인트 입력(같은 날 다이브는 지역이 함께 채워짐, 명소 이름과 같으면 스탬프) → 오래된 순으로 저장 → 완료.
- 들어가는 곳: 로그북 헤더 ⬇ 버튼, 빈 로그북 안내 링크, 새 기록 화면 수중 기록 안내문의 "파일로 가져오기".
- 로그 상세: `details.profile`이 있으면 "수심 그래프" 카드(`DepthProfile.tsx`).
- 파일 고르기는 이미 설치된 `expo-file-system`의 `File.pickFileAsync` 사용 → **새 패키지·새 dev 빌드 필요 없음**(Metro 재시작만).
- 확인: 컨테이너 tsc에서 새·변경 파일 오류 없음(기존 15개 그대로), `npm run test:import` 10개 통과.
- **실기기 미확인**: Android content:// 파일 읽기, iOS 파일 앱 선택, 큰 Subsurface 파일 속도, 실제 기기에서 내보낸 UDDF/FIT.

### 2026-12-16 · 다이브 컴퓨터 로그 가져오기: 1단계 파서 (Claude 세션)

- 설계 문서 `docs/dive-computer-import.md` 신설: 파일 올리기(UDDF·Subsurface·FIT) = 지금 가능, 블루투스(libdivecomputer, LGPL) = 기술적으로 가능하나 출시 후, Garmin/Suunto 클라우드 = 제휴 승인 필요.
- 파서 `src/features/log/import/` (순수 TS, 새 패키지 없음): `xml.ts`·`uddf.ts`·`subsurface.ts`·`fit.ts`(최소 FIT 디코더)·`index.ts`(`parseDiveFile`, `toLogDraft` → LogFormScreen과 같은 `details` 키). 좌표는 버림, 프로필은 120점으로 줄여 8 KB 제한 안. 중복은 시작 시각(분) 지문으로 앱에서 확인(서버 Idempotency-Key로는 안 씀: 포인트 이름이 바뀌면 409).
- 테스트 `npm run test:import` (9개 통과, FIT 샘플은 Garmin 공식 SDK로 생성한 `__fixtures__/descent-nitrox.fit`).
- **아직 화면 없음.** 다음 = 가져오기 화면 + `expo-document-picker`(네이티브 → 새 dev 빌드 필요).

### 2026-12-16 · 앱 심사 체크리스트 점검 (Claude 세션)

- 체크리스트 신설: `docs/app-review-checklist.md` (App Store + Google Play, 항목별 충족/수정/직접 할 일).
- 고친 것: 제보하기가 항상 401로 실패하던 버그(`ReportScreen`이 없는 `session`을 읽음 → 공용 `api()` 사용), 제보 완료 화면의 없는 알림 약속 삭제, 그림일기 사진 저장이 SDK 58에서 조용히 실패하던 문제(`expo-media-library/legacy` + 저장 전용 권한), 지도 타일 출처 표기(OSM·Esri), 앱 처리방침의 깨진 주소·실명 교체 + 앱 이용 기록 항목, 웹 처리방침 동일 반영, `/support#delete-account`(Play 계정 삭제 URL), `app.json`에 사진 저장 권한 문구·iOS 개인정보 매니페스트·Android blockedPermissions.
- 확인: 컨테이너 tsc에서 변경 파일 새 오류 없음(DiaryDecorateScreen 441행 오류는 기존).
- 필요: `app.json` 변경은 새 빌드에서 적용. 웹 재배포. 스토어 콘솔 작업은 체크리스트 F절.

### 2026-12-16 · 발견 → 도감 상세 바로 이동, 오늘의 바다 친구 다양화 (Claude 세션)

- **발견 "도감에서 보기"**: 예전엔 도감 탭(기본=지도)으로만 이동했음. 이제 도감 탭을 **도감(생물) 뷰로 바꾸고 그 생물의 상세 화면을 바로 열어요**. 뒤로 가면 도감 목록. (`DiscoverCollectedScreen` → `router.navigate({ pathname: "/dogam", params: { view: "book", species: catalog_no } })`, `app/(tabs)/dogam.tsx`가 파라미터를 읽고 지운 뒤 `/species/[no]`를 push). 다른 화면에서도 같은 방식으로 쓸 수 있음.
- **오늘의 바다 친구 확인 결과**: 날마다 바뀌긴 했지만 ① UTC 기준이라 한국 시간 오전 9시에 바뀌고, ② 도감 번호 순서대로 하나씩 넘어가서 비슷한 생물(같은 무리)이 며칠씩 이어지고, ③ 앱을 켜 둔 채 자정이 지나면 안 바뀌었음.
- **개선** (`src/features/home/todayFriend.ts`, 순수 함수 + 테스트 `npm run test:home` 6개 통과): 내 시간 자정에 바뀜(앱 복귀 시에도 확인), 날마다 시드 랜덤(사용자마다 다름), **모든 후보가 한 번씩 나오기 전엔 반복 없음**, 어제와 같은 무리는 피함. 날마다 테마가 바뀜: **제철**(facts.season의 "5–10월" 같은 달 범위에 이번 달 포함) → **지난 다이빙 나라**(species.regions) → **아무나**. 카드에 이유 한 줄("12월에 만나기 좋아요", "필리핀에서 만날 수 있어요")과 테마에 맞는 설명(시기/장소/알고 있었나요). 다 만났으면 "다시 만나고 싶은 친구"로 계속 보여줌(예전엔 사라짐).
- 확인: 컨테이너 tsc에서 바뀐 파일 오류 없음(기존 다른 파일 오류 17개는 그대로). JS만 변경이라 재빌드 불필요. **실기기 미확인**.

### 2026-12-16 · 나의 바다 MVP: 홈 = 전체 화면 바다 (Claude 세션)

- **홈이 바다가 됨** (`src/features/home/HomeScreen.tsx`, `HomeSheet.tsx`): 파란 물 + 기본 산호초 + 자리돔 장식, 생물 약 12마리. 주민(기록한 종, 선명) ↔ 손님(못 만난 종, 흐릿·먼 층, 마지막 다이빙 나라 기준). 주민이 늘면 손님이 줄어 밀도 유지, 주민이 많으면 날마다 순환(최근 다이빙 종 고정). 아래 로그 요약 시트(접힘/반/전체).
- **캐스팅 엔진** `src/features/sea/composeSea.ts` (순수 함수, 시드 랜덤): 크기 = 13.6×길이^0.41, 큰 생물 최대 2, 2개 층(먼/가까운) + 바닥 띠. 테스트 `npm run test:sea` (11개 통과).
- **움직임** `SeaCreature.tsx`: cruise/hover/bottom 3가지 + 깊이 회전, 큰 생물은 화면을 지나가기, 무리 종은 3마리. 배경 `BlueWaterScene.tsx`, 무대 `SeaView.tsx`. 동작 줄이기 = 정지 화면.
- **카드** `SeaCards.tsx`: 주민 명패(처음 만난 날·장소·횟수), 손님 "어디서 만날까요"(facts.where 첫 문장 + 추천 명소 → `/site/[no]`). **소리 알약**: 스쿠버/물방울/끄기, 기본 꺼짐, 고른 뒤에만 재생(`oceanSound.ts`, 예전 저장값 "on"은 꺼짐으로 처리).
- **온보딩 '나의 바다' 단계 = 첫 친구 고르기** (`StarterStep.tsx`): 손님으로 가득 찬 바다 위에서 3종(푸른바다거북·흰동가리·리프 만타) 중 선택. 도감 수에 안 들어감. 고르기 전엔 건너뛰기/뒤로가기가 이 단계로 돌아옴. 저장 = 기기 + 서버 `user_profiles`.
- **생물 데이터**: `data/species/species-v3.json` 314종 전부에 `length_cm`, `behavior`(cruise 91·hover 46·bottom 92·fixed 34), `school`, `regions`(나라) 추가. 앱은 `src/data/species.ts`에서 읽음(파이프라인 신규 종은 분류군 기본값으로 대체). 예전 수족관(tanks) 하드코딩 캐스트는 홈에서 더 이상 안 씀.
- **측정**: 앱 `src/lib/analytics.ts`(로그인 사용자만, 묶어서 전송) → 서버 `POST /v1/events`(허용 목록 7종, 짧은 props만) → `app_events` 테이블. 관리자 `/v1/admin/stats`에 `sea` 블록, 웹 `/admin`에 "나의 바다" 카드(탭 비율·소리 켠 비율·머문 시간·첫 친구 비율·14일 추이). 계정 삭제 시 이벤트·프로필도 삭제.
- **사용자 플로우 문서 신설**: `docs/user-flow.md` (현재 4탭 앱 기준 전체 흐름).

**확인한 것**
- 모바일: 컨테이너 tsc에서 새·변경 파일 오류 없음(기존 다른 파일 오류 13개는 그대로). 캐스팅 테스트 11개 통과.
- 서버: 로컬 Postgres에서 `alembic upgrade head` → 0015 down/up 정상, 시드 정상, pytest **45개 통과**(새 `tests/test_events_sea.py` 17개 포함).
- 웹: `apps/web` tsc 오류 없음.
- **실기기 미확인**: 중급 안드로이드 프레임(목표 45fps 이상), 시트 제스처, 소리 재생, 첫 친구 단계의 Android 뒤로가기, 실제 화면 모양.

**배포 중 발견한 문제 (2026-12-16 수정)**
- `fly deploy` 후 서버가 켜지지 않음: `app/reports.py`가 async SQLAlchemy(`greenlet` 필요)를 import했는데 운영 이미지엔 greenlet이 없어 시작 시 ImportError. reports를 일반(sync) 방식으로 고침. `user_reports` 테이블도 마이그레이션이 없어서 **0016_user_reports** 추가(이미 있으면 건너뜀). 계정 삭제 시 신고도 삭제.
- 관리자 웹 "세션이 만료됐어요" 반복: 미들웨어 게이트 쿠키와 로그인 쿠키 이름이 둘 다 `mola_admin`이었음 → 게이트 쿠키를 `mola_admin_gate`로 변경.

**배포·빌드 필요**
- ⚠️ 서버 배포(fly) + **마이그레이션 0015** (`alembic upgrade head`). 배포 전에는 앱 이벤트 전송이 실패해도 조용히 버리고, 첫 친구는 기기에만 저장됨.
- 웹(`apps/web`) 재배포(관리자 카드). 0015 전이면 카드는 "아직 데이터 없음".
- 서버 시드 재실행은 선택(새 필드는 앱 번들의 JSON에서 읽음).
- 새 네이티브 의존성 없음 → 이 작업만으로는 dev 빌드 재생성 불필요(앞서 추가한 react-native-maps·expo-image-manipulator 때문에 필요한 빌드는 그대로).
- 개인정보 처리방침에 "앱 이용 기록(화면 이벤트)" 항목 추가 필요(`privacy-policy-draft.md`에 초안 행 추가함, 공개 페이지 `/privacy`는 아직 그대로).
- 종 파이프라인 `promote`가 새 필드(length_cm 등)를 아직 채우지 않음 → 신규 종은 앱 기본값 사용.

### 2026-12-17 · 도감 설명 새 형식 + 신규 50종 추가 (Claude 세션)
- 도감 364종(기존 314 + 신규 315~364). 신규 종은 파이프라인 promote로 추가했고, length_cm/behavior/school/regions도 채움. API는 `fly deploy` 때 seed_species가 새 종을 DB에 넣음.
- species-facts-ko.json 새 필드: `idMarks`(구별 포인트), `lookalikes`(닮은 생물, no 또는 도감 이름으로 링크), `behaviorNote`(행동과 다이버 반응), `danger`(위험, 71종). `manner`(관찰 매너)는 사용자 결정으로 화면·데이터에서 뺌.
- SpeciesDetailScreen 순서: 소개 → 구별 포인트 → 기본 정보 → 주의하세요(danger) → 어디서·언제 → 행동과 다이버 반응 → 닮은 생물 → 알고 있었나요 → 다이버 팁.
- 형식 근거 문서: https://claude.ai/artifact/SyREEz34ptvdX3DfMi4L14
- 남은 일: DiscoverCollectedScreen MILESTONES 끝값 314 → 364 확인 필요. 037 흰동가리(A. ocellaris) 이름 정리(한국 표준명 흰동가리는 A. clarkii) 미결정. 앱 내 WoRMS 출처 표기 필요.

### 2026-12-16 · 파이프라인 1차 실행 결과 + 설명 초안 1묶음 (Claude 세션)
- 사용자 로컬 실행으로 1~5단계 완료: review.csv 1,489행(새 종 1,446, 한국어 이름 있는 새 종 109).
- `data/species/pipeline/drafts/facts-draft-001.json`: 다이버가 자주 보는 새 종 50종 설명 초안(전부 `reviewed: false`). review.csv memo에 "Claude 초안 있음" 표시.
- build에 "도감에 같은 속(spp.) 항목 있음" 플래그 추가(예: Gymnothorax javanicus ↔ 030), promote는 같은 속이면 경고만 출력.
- 이름 충돌 주의: Amphiprion clarkii가 '흰동가리'로 들어와 037과 겹침 → '클라크흰동가리' 제안. 파랑돔·보리멸·청새치도 기존 종과 이름 겹침(초안에서 제외).
- 남은 일: 초안 검수 → reviewed:true, review.csv status '승인' → `promote --dry-run` → `promote`. 앱 내 WoRMS(CC BY) 출처 표기 필요.

### 2026-12-15 · 해양 생물 DB 확장 파이프라인 (Claude 세션)

- `scripts/species_pipeline/pipeline.py` (표준 라이브러리만, 무료 공개 데이터): OBIS(다이빙 지역 18곳·수심 40m 후보) → WoRMS(학명 표준화·분류) → Wikidata(CC0, 한국어명·IUCN) → GBIF(나라별·월별 관찰 수) → `data/species/pipeline/review.csv` 검수 시트 + `drafts/prompts.jsonl`. 승인(`status=승인`)하고 설명 초안을 검수(`reviewed: true`)한 종만 `promote`로 species-v3.json·species-facts-ko.json에 추가(315번부터, 일러스트 없음).
- 설명 초안은 `DRAFTING.md` 프롬프트로 Claude에게 받아요(유료 API를 쓰지 않음). FishBase·위키백과 본문·다른 앱 내용은 쓰지 않아요.
- 테스트: 가짜 API 응답으로 전체 흐름(all → build → promote, 중복 방지)을 확인했어요. **실제 API 호출은 아직 안 돌렸어요**. 원격 세션 네트워크에서 4개 호스트가 막혀 있어서, 로컬 PowerShell에서 `python scripts/species_pipeline/pipeline.py all`로 실행해야 해요.
- 앱에 WoRMS(CC BY) 출처 표기를 넣어야 해요(정보 화면, 미구현).

### 2026-12-15 · 도감 상세 설명 314종 전부 작성 (Claude 세션)

- 원인: 상세 설명(`src/data/facts.ts` SPECIES_FACTS)이 4종(001·006·007·026)뿐이라 나머지는 "자세한 도감 설명을 준비하고 있어요."가 떴음.
- **새 데이터 파일** `data/species/species-facts-ko.json` (종 번호 = species-v3.json `no`, 314종 전부). 필드: family, iucn(해당 시), size, habitat, depth, food, **overview(소개), where(주로 만나는 곳, 한국·아시아 포인트 우선), season(만나기 좋은 시기), tip(다이버 팁)**, didYouKnow, manner(해당 시). `facts.ts`는 이 JSON을 import만 함(기존 4종 문구 유지 + 새 필드 추가).
- **상세 화면** (`SpeciesDetailScreen`): 소개 → 기본 정보 → "어디서, 언제 만날까요"(만나는 곳·시기) → 알고 있었나요 → 다이버 팁 → 관찰 매너 순. JS만 변경(재빌드 불필요).
- 사실 확인: 일반 도감 지식 기반으로 보수적으로 작성, IUCN 등 불확실 항목은 웹 확인(예: 점박이매가오리 EN, 참다랑어 NT). 식용 위주 종(꽃게·대하·명태 등)은 "다이빙 중엔 만나기 어려움"을 명시.
- 확인: 컨테이너 tsc에서 변경 파일 오류 없음(기존 다른 파일 오류 15개는 그대로).

### 2026-12-15 · AI 동의 흐름 이동 + 발견 속도·정확도 개선 (Claude 세션)

- **AI 동의를 온보딩으로 이동**: 앱 소개 팝업의 "사진 한 장으로 생물 식별" 단계가 동의 단계를 겸함([나중에]/[좋아요], 미리 체크 X — App Store 5.1.2(i) 명시적 허락). 동의 키는 기존과 동일(`ocean-diary:ai-consent:{provider}:{version}`), 로직은 `src/features/discover/aiConsent.ts`. "나중에"를 고른 사람만 첫 분석 때 짧은 시트로 다시 물음(문구 완화).
- **정확도**: 서버 OpenAI 요청 이미지 `detail: "low"` → `"high"` (`services/api/app/identification_providers.py`). ⚠️ 서버 배포(fly) 필요. 토큰 비용 증가.
- **속도**: ① 업로드 전 사진 축소(긴 변 1600px JPEG, EXIF 제거) `src/api/shrinkPhoto.ts` — `expo-image-manipulator ~58.0.16` 추가(네이티브 → **npm install + dev 빌드 재생성 필요**, 옛 빌드에선 원본 업로드로 자동 대체). ② 선택한 사진 전체를 시작 시 백그라운드로 2장씩 업로드·식별(`photoRunner.ts`), 분석 화면은 같은 작업을 공유. ③ 폴링 1.5초→0.8초, worker 유휴 대기 1초→0.4초.
- 주의: 일괄 분석은 넘길 사진도 미리 분석하므로 일일 식별 한도(`MAX_IDENTIFICATION_JOBS_PER_USER_PER_DAY=10`)를 더 빨리 씀.
- 확인: 변경 파일 tsc 오류 없음(컨테이너에서 apps/mobile만 복사해 확인. 기존 파일의 다른 오류는 그대로). 실기기 확인 전.

### 2026-12-15 · 탭 이름 "탐험" + 발견 화면 쌓임 수정 (Claude 세션)

- 4번째 탭 라벨 "지도·도감" → **"탐험"** (`TabBar.tsx`, `(tabs)/_layout.tsx`).
- **화면이 끝없이 쌓이던 문제 수정**: 로그 작성(모달)·로그 상세의 "사진으로 추가"가 `/discover`(탭)를 push해 탭 묶음이 통째로 새로 쌓이고, 발견 완료 후 "이 날의 로그북 쓰기"가 다시 모달을 push해 루프가 생겼음.
  - 로그 화면에서는 새 스택 라우트 `app/discover/pick.tsx`를 연다. `discoverStore.origin`("tab"|"stack")으로 시작 위치를 기억하고, 발견 완료/닫기 시 push 없이 **시작한 화면으로 돌아감**(stack이면 `dismiss(2)`, 탭이면 `back()`).
  - 분석·결과 화면의 "돌아가기"도 `/discover` push 대신 `back()`.
  - `log/new`는 아래에서 올라오는 모달 시트 → 일반 화면 전환(slide_from_right)으로 변경.
- 미확인: 원격 브리지 typecheck 시간 초과. 로컬 `npm run typecheck` + dev client로 확인 필요.

### 2026-12-15 · 도감/스티커 UX 보정 (Claude 세션)

- **스티커북 개편**: 기본 스티커를 맨 위(4열로 폭 꽉 채움, 오른쪽 빈 공간 해결), 그 아래 **수집한 생물 스티커만**(3열) 하나씩 추가. 전체 종을 반투명으로 나열하던 방식 제거(도감과 중복이라). `DogamScreen` 스티커 분기를 ScrollView로 재구성.
- **도감 탭 기본 뷰 = 지도**(`(tabs)/dogam.tsx` default "map"), 하단 탭 라벨 "도감" → **"지도·도감"**(`TabBar.tsx`). ⚠️ 도감 탭이 기본으로 실측 지도를 열므로, react-native-maps 포함 **새 dev 빌드가 있어야** 그 탭이 안 죽음.
- **도감 생물 미수집 반투명**: `SpeciesCard` 수집=opacity 1, 미수집=opacity 0.3 (모아야 함을 직관적으로).

### 2026-12-15 · 스티커북 (도감 3번째 세그먼트) — 자동 등록 가시화 (Claude 세션)

- **자동 등록 메커니즘은 이미 작동 중** 확인: `DiaryDecorateScreen`이 `useCollection()`으로 수집 종을 "내 생물" 스티커로 자동 노출. 다만 스티커를 모아 보는 **독립 화면이 없었음**(다이어리 편집기 안에서만), 다이어리 보조화 이후 더 묻힘.
- **스티커북 신규** (`DogamScreen`에 3번째 세그먼트 "스티커" 추가): 도감 탭 = 바다 생물 / 명소 스탬프 / **스티커**. 상단 "내 생물 스티커"(전체 종을 슬롯으로, 수집=풀컬러·미수집=실루엣 `???`) + 하단 "기본 스티커"(STICKER_CATEGORIES 44종, 카테고리별). 수집은 `useCollection()` 라이브 → 종 식별 시 즉시 채워짐(포켓몬 고식 진행도).
- 파일: `src/features/dogam/DogamScreen.tsx` (segments 추출+스티커 분기), import 추가(Critter, expo-image Image, stickers). 재빌드 불필요(JS만).

### 2026-12-15 · 다이어리 선택화 ② — 보조 버튼 강등 (Claude 세션)

- **발견 완료 화면** (`DiscoverCollectedScreen`): 로그가 있을 때 주 버튼을 "그림일기에 스티커로 붙이기" → **"완료"(로그 상세로 이동)**로 변경. 그림일기는 하단 보조행에 **작은 보조 버튼**으로 이동.
- **로그 상세** (`LogDetailScreen`): "그림일기 | 다이빙 기록" 동급 탭 + 상단 "편집"(그림일기) → **"다이빙 기록" 타이틀 중심 + 우상단 작은 "그림일기" 링크**로 강등.
- 미적용(사용자 선택 외): ① 로그 저장 직후 자동 그림일기 이동(`LogFormScreen`의 thenDiary)과 ③ 그림일기 전용 "서재" 화면은 그대로 둠. 필요 시 추가.

### 2026-12-15 · 실측 지도 + 명소 상세 구현 (Claude 세션)

- **실측 지도 화면 신규** (`apps/mobile/src/features/dogam/SiteMapScreen.tsx`): react-native-maps 기반. OSM 타일(기본) + Esri 위성(토글), 40개 명소를 실제 좌표로 핀(수집=파란 핀/미수집=흰 핀), 검색·선택 카드·하단 목록. 도감 탭 "지도" 뷰를 이 화면으로 교체(`app/(tabs)/dogam.tsx`), 레거시 `app/sea/map.tsx`도 교체. 기존 커스텀 SVG 세계지도(`features/sea/SeaMapScreen.tsx`)는 **미사용**(차후 삭제 가능).
- **명소 상세 라우트 신규** (`app/site/[no].tsx` + `src/features/dogam/SiteDetailScreen.tsx`): 도감이 참조만 하고 **없던** `/site/[no]` 라우트 해결. 스탬프 히어로, 정보(수심·난이도·분류), 소개, **위성 미니맵(실좌표)**, 스탬프 상태, "이 명소로 로그 쓰기" CTA.
- **사이트 좌표** (`src/data/siteCoords.ts`): OSM Nominatim + Wikidata 지오코딩(API 11곳) + 교차검증 좌표(29곳) 하이브리드, 사이트별 출처 태그. 지도는 실제 타일이라 좌표는 핀 위치용.
- ⚠️ **로컬에서 필요** (브리지로는 네이티브 빌드/타입체크 불가): ① `npx expo install react-native-maps` ② Android는 Google Maps API 키(`app.json` → `android.config.googleMaps.apiKey`) 필요(iOS는 Apple 지도 베이스라 불필요) ③ expo-dev-client **재빌드** 후 실기기 확인.

### 2026-12-14 · Mola 디자인 확정 반영 시작 (Claude 세션)

- **지도 방식 결정**: 실측 지도 사용. 탐색(사이트 지도) = OpenStreetMap 표준 타일, 사이트 상세/위치 = Esri World Imagery(위성). 둘 다 API 키 불필요. 앱 구현은 인터랙티브 지도 SDK(react-native-maps 또는 MapLibre)로 OSM 타일 + "© OpenStreetMap contributors" 출처 표기. (CartoDB Positron·Mapbox·Google Static Maps는 키 필요라 제외.)
- **하단 탭바 확정안 반영**: 4탭 유지하되 (1) 발견 플로팅 센터 FAB 제거 → 일반 탭, (2) 선택 시 pill 배경 제거 → 아이콘·라벨만 Ocean(#2563EB)로, (3) 순서 홈·로그북·발견·도감, (4) dogam 라벨 "지도"→"도감"·아이콘 그리드, (5) 도감 탭 기본 뷰 map→book(생물 우선). 파일: `apps/mobile/src/components/TabBar.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/dogam.tsx`.
- 확인: 원격 브리지 typecheck는 Windows FS 지연으로 타임아웃. 로컬에서 `npm run typecheck` / Expo 실행으로 확인 권장.
- 다음(디자인 확정 대비 미구현/상이): ① 다이빙 사이트 **검색/탐색** 기능(실측 지도 기반 사이트 목록+상세)은 현재 앱에 없음 — 현재는 "다녀온 나라 세계지도 + 장소 수조"뿐. 신규 구현 필요. ② AI 종 식별 시 스티커북 자동 등록. ③ 다이어리 선택화(서재 진입). ④ 나의 바다(비탭) 진입 동선.

### 2026-11-09 · iOS 출시 handoff

- 저장소 확인: `feat/v2-ui` HEAD는 보고된 `7c1211c`이며 `origin/feat/v2-ui`보다 5개 커밋 앞서 있다. 기존 사용자 작업으로 `apps/mobile/tsconfig.json`이 수정돼 있고 `apps/mobile/.gitignore`가 새 파일이라 유지했다.
- v2 계획의 남은 순서를 로컬 종단 흐름 확인 → Apple Developer Program 등록 → App Store Connect와 개인정보 자료 → 공개 운영 서버/EAS 설정 → TestFlight 실제 iPhone 확인으로 정리해 `docs/ios-release-checklist.md`를 만들고 README에 연결했다.
- Apple Developer 개인/조직 계정 기준, 연회비, D‑U‑N‑S 요건, TestFlight 외부 검토, 개인정보 URL, 소셜 로그인 4.8 조건을 Apple 공식 문서에서 확인했다. Supabase Kakao/Google, Expo iOS build/submit 문서도 연결했다.
- Kakao/Google은 아직 현재 구현에 들어 있지 않다. 현재 이메일 코드 로그인을 유지한다면 Apple 로그인은 당장 필수 작업으로 단정하지 않는다. 향후 Google/Kakao를 기본 로그인으로 추가할 때 4.8에 맞는 동등 로그인 옵션을 설계한다.
- 이번 변경은 출시 문서와 README/TODO 갱신이다. 앱/API 코드, Apple 등록, AWS 배포, iPhone 빌드/실기기 동작은 실행하지 않았다.

### 2026-11-04 · v2 시작 (`feat/v2-ui` 브랜치)

- 결정: Supabase 로그인 유지, GPS 좌표 미저장(지역·포인트 이름만), 5개 탭 모두 출시. 세부는 `docs/plan-v2.md`.
- `main`에 v1 기준 커밋을 남기고, Expo 임시 빌드 폴더를 정리했다.
- 앱 진입점을 `expo-router`로 바꾸고 5탭 뼈대·커스텀 탭 바·디자인 토큰·Noto Sans KR/Gaegu/Gamja Flower 폰트·WebP 일러스트 40장을 넣었다.
- 도감 탭(바다 생물 181종 + 명소 스탬프 40곳)을 캔버스대로 구현했다. 수집 데이터는 아직 목업.
- 확인: `npm run typecheck` 통과, `expo export --platform ios` 번들 생성 통과, 웹 export 화면 캡처로 도감·명소·탭 바 확인. 실제 iPhone 확인 전.

### 2026-11-04 · 3단계 프론트엔드 (목업 데이터)

- 홈, 생물 상세(`species/[no]`), 발견 4단계(선택 → 분석 → 결과 → 수집 도장) 구현.
- 로그북 목록·새 기록(스쿠버/프리/스노클, 필수 3개)·기록 상세, 그림일기 글쓰기(500자, 원고지) 구현.
- 나의 바다: 산호초 수조 — 3D 턴 유영(Reanimated), 실시간 조명 4단계, 만다린 해 질 녘 춤, 밤 사냥, 명판, 감상 모드.
- 추가: 대양 수조(트레발리 소용돌이), 마크로 수조(돋보기 찾기), 말라파스쿠아 장소 수조, 세계 지도(확대·이동·검색·다녀온 나라 색), 크레파스 스티커 44종과 그림일기 꾸미기(끌기·두 손가락 크기/회전·이미지 공유).
- 남은 프론트: 바다 소리(음원 대기). 이후 4단계 서버.
- 확인: 타입 검사 통과, 웹 export 화면 캡처로 흐름 확인. 실제 iPhone 확인 전.

### 2026-11-04 · 5단계 연동

- 목업을 모두 API로 바꿨다(`src/mocks`, v1 `LegacyApp`과 v1 전용 컴포넌트 삭제). 데이터 훅은 `src/api/queries.ts`(TanStack Query).
- 로그인: Supabase 이메일 코드(`app/login.tsx`). Supabase 설정이 없으면 개발용 토큰으로 동작.
- 홈: 요약·도감 진행·최근 만남·오늘의 바다 친구(못 만난 종 중 날마다 바뀜)·배지 과제. 커뮤니티 영역은 출시 범위에서 뺐다.
- 발견: 사진 보관함(최대 10장) → 업로드(presigned PUT) → 식별 작업 폴링 → 후보 확인/이름 검색/이름 없이 저장 → 관찰 저장. 촬영일(EXIF)이 같은 로그에 자동 연결. 외부 AI를 쓰면 처음 한 번 안내·동의.
- 도감·생물 상세(만남 타임라인 `GET /v1/observations?species_id=`), 로그북·그림일기, 수조(만난 종만 등장), 장소 수조·지도(`/v1/places`).
- 내 계정 화면: 로그아웃, 앱 안에서 계정 삭제(App Store 5.1.1(v) 요건).
- 확인: 타입 검사 통과, `pytest` 12개 통과, 로컬 API+worker(mock)+S3 대역으로 웹 화면에서 사진 선택→업로드→식별→저장→도감·상세·수조·지도까지 확인. 실제 iPhone 확인 전.

### 2026-11-04 · 4단계 서버

- 마이그레이션 `0013_v2_logbook`: 생물 카탈로그 v3 컬럼, `dive_sites`, `dive_logs`, `site_stamps`, `observations.dive_log_id`.
- 시드: 기존 7종 + 도감 181종(고정 UUID) + 명소 40곳. 여러 번 실행해도 안전.
- API: 다이빙 로그 CRUD(종류별 번호, 멱등 키, GPS 키 거부, 500자 일기, 스티커 배치), 명소/스탬프, 장소 묶음, 홈 요약. 계약은 `docs/api-contract-v2.md`.
- 계정 삭제 시 로그·스탬프도 함께 삭제.
- 확인: 실제 PostgreSQL 16에서 마이그레이션 up/down/up, 시드 2회, `pytest` 11개 통과.

### 이전 (v1)

- 기능명세 v1에 맞춰 MVP 핵심 흐름을 구현하고, 큰 모바일 화면 파일을 기능별 컴포넌트로 점진적으로 분리하고 있습니다.
- 이번 작업: 사용자 Metro 로그에서 `App.tsx:96`의 `Paths.document` 생성 오류가 여전히 보이는 점을 반영했습니다. 브라우저의 `document` 존재 여부도 확인해, 런타임이 `Platform.OS`를 다르게 보고해도 웹에서는 native File을 만들지 않게 했습니다. 웹 사진/초안 정리 분기도 동일한 감지값을 공유합니다. 미리보기 시작 도우미에 `-ClearCache` 옵션을 추가했습니다.
- 직전 작업: 홈 S01 하단 사진 선택·초안 저장 재시도 버튼 UI를 `apps/mobile/src/features/home/PhotoCaptureAction.tsx`로 분리했습니다. 버튼 동작과 초안/API 상태는 기존 App 상위 로직이 계속 맡습니다.
- 직전 작업: 홈 S01의 소개·계정 진입·초안 이어하기·발견 요약·최근 발견 UI를 `apps/mobile/src/features/home/HomeDiscoverySection.tsx`로 분리했습니다.
- 직전 작업: 사진 식별·후보 확인·관찰 날짜/지역 입력·기록 저장 화면 S07/S08/S09를 `apps/mobile/src/features/observations/IdentificationFlowModal.tsx`로 분리했습니다.
- 세 화면 추출과 화면 전용 스타일 정리 후 `apps/mobile/App.tsx`: 2,280줄입니다.
- 채팅 실행 환경의 `localhost`는 사용자의 브라우저에서 접근할 수 없는 별도 네트워크입니다. 사용자의 Windows PowerShell에서 Expo 미리보기를 직접 실행하도록 `scripts/start-mobile-preview.ps1`을 추가했습니다.

## 최근 확인

- 모바일 `npm run typecheck`: 브라우저 런타임 감지 보강 후 통과
- Android Expo 정적 export: 직전 확인 815 modules, 2.6 MB bundle; 홈 화면 추출 뒤 재생성 전
- 이번 변경 파일 7개의 직접 후행 공백 검사: 통과
- 미리보기 시작 스크립트 PowerShell 구문 검사와 README/스크립트 공백 검사: 통과
- 이 도구 세션의 loopback은 브라우저와 연결되지 않아 실제 화면 렌더는 사용자 PC에서 스크립트를 실행한 뒤 확인해야 합니다.
- Expo Web의 Metro 로그는 JS 번들 생성까지 성공했으나 앱 시작 때 파일 시스템 생성 오류가 있었습니다. 수정 코드는 정적 검사만 완료했습니다. 기존 Metro가 캐시에 든 코드를 계속 쓰지 않도록 사용자 PowerShell에서 `Ctrl+C` 후 `scripts/start-mobile-preview.ps1 -ClearCache`로 재시작하고 브라우저 화면을 확인해야 합니다.
- 위 결과는 TypeScript/정적 번들 확인이며 네이티브 APK, 실제 기기, TalkBack 검증은 아닙니다.

## 남은 큰 출시 게이트

- Android 실제 기기의 사진 업로드·로그인·식별·저장·재시작 복구·TalkBack 확인
- Supabase/MinIO/worker/외부 AI를 사용한 실제 로그인·사진·재시도·삭제·비용 흐름 확인
- 한국 수중 사진 AI 정확도와 생물 일러스트 생물학 검수
- 개인정보처리자·수탁자·리전·법적 근거 확정 및 처리방침 검토
- Android release APK/AAB 생성·설치, EAS 환경 설정과 앱스토어 제출 준비

세부 항목과 사용자 환경에서 실행할 작업은 `docs/todo.md`가 기준입니다.


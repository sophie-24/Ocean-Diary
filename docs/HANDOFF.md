# Mola — 개발 핸드오프 브리프 (2026-12-15)

> 새 계정/새 세션의 Claude가 이 파일을 읽고 바로 이어서 개발할 수 있도록 정리한 문서.
> 이 채팅 자체는 넘길 수 없지만, 아래 "소스 오브 트루스"만 있으면 컨텍스트는 유지됩니다.

## 0. 새 세션에서 먼저 할 일
1. 이 레포(`C:\Users\20231\Ocean Diary`)를 Claude 데스크톱 앱에서 **폴더 연결**. 작업은 **항상 `apps/mobile`에서** (레포 루트엔 package.json 없음 — 루트에서 expo/eas 명령은 전부 실패).
2. **`docs/progress.md`를 최상단부터 읽기**, 사용자 흐름은 `docs/user-flow.md` (변경 로그·결정, 최신이 맨 위). 이어서 `docs/plan-v2.md`, `docs/todo.md`, `docs/product-overview.md`, `docs/feature-spec-v1.md`, `docs/api-contract-v2.md`, 그리고 `Mola PRD.pdf`.
3. 아래 1~4를 숙지.

## 1. 프로젝트 개념 (확정)
- Mola = **로그북 + 생물 발견(AI 종 식별)** 중심 다이빙 앱. 포켓몬 고처럼 바다 생물을 하나씩 수집.
- 하단 **4탭: 홈 · 로그북 · 발견 · 도감** (모두 동일 컴포넌트, 선택 시 Ocean(#2563EB) 색만 변경). 발견 플로팅 FAB·선택 pill 배경 없음.
- 다이어리(그림일기)는 **보조**(필수 흐름 아님). 스티커는 종 식별 시 자동 등록.
- 지도는 **실측**: 탐색=OpenStreetMap 타일, 상세=Esri 위성. react-native-maps.
- 디자인 시스템 = "조용한 바다" v3 (`src/theme/tokens.ts`, Figma와 일치).

## 2. 이번 세션에 바뀐 것 (모두 코드에 반영됨)
- **하단 탭바 4탭 통일**: `src/components/TabBar.tsx` (발견 FAB·pill 제거), `app/(tabs)/_layout.tsx` 순서 홈/로그북/발견/도감. 4번째 탭 라벨 "지도·도감".
- **실측 지도** `src/features/dogam/SiteMapScreen.tsx` (OSM+위성 토글, 40 명소 핀, 검색/목록) → 도감 탭 "지도" 뷰로 사용. 레거시 `app/sea/map.tsx`도 교체. 기존 SVG 세계지도 `features/sea/SeaMapScreen.tsx`는 **미사용**(삭제 가능).
- **명소 상세** `app/site/[no].tsx` + `src/features/dogam/SiteDetailScreen.tsx` (도감이 참조만 하고 없던 `/site/[no]` 라우트 버그 해결, 위성 미니맵 포함).
- **사이트 좌표** `src/data/siteCoords.ts` (OSM Nominatim+Wikidata API 11곳 + 교차검증 29곳, 출처 태그). 지도는 실제 타일이라 좌표는 핀 위치용.
- **다이어리 보조화**: `DiscoverCollectedScreen`·`LogDetailScreen`에서 "그림일기"를 주버튼→작은 보조로. (단, 로그 저장 직후 자동 그림일기 흐름 `LogFormScreen` thenDiary는 **유지**하기로 함.)
- **스티커북**: 도감 탭 내부 세그먼트가 `바다 생물 | 명소 스탬프 | 스티커` 3개가 됨(`DogamScreen.tsx`). 스티커 뷰 = 기본 44종 먼저 + **수집한 생물 스티커만** 뒤에 추가(전체 반투명 나열 없음).
- **도감 탭 기본 뷰 = 지도** (`(tabs)/dogam.tsx` default "map"). 도감 생물 **미수집 반투명(opacity 0.3)**, 수집=선명 (`SpeciesCard.tsx`).
- **지도 키 보안**: `app.config.js`가 Android Google Maps 키를 **env(`GOOGLE_MAPS_ANDROID_KEY`)에서만** 주입(하드코딩 X). `.env.example`에 변수 추가됨.

## 3. 아직 안 한 것 / 다음 후보
- **react-native-maps 포함 새 dev 빌드가 필수** (지도=네이티브 모듈). 안 하면 도감 탭(기본=지도) 진입 시 에러. `npx expo install react-native-maps`는 이미 되어 있음(package.json 1.29.11).
- 로컬 typecheck/실행은 각자 환경에서 (원격 브리지로는 Windows 파일시스템이 느려 타임아웃).
- 남은 확정 대비 항목: **온보딩/Splash 정비**, **홈 화면을 로그북 중심으로 정렬**.
- (2026-12-16) 홈은 "나의 바다" 전체 화면으로 바뀜(로그 요약은 아래 시트). 현재 사용자 흐름 = `docs/user-flow.md`.

## 4. 빌드/배포 주의 (중요)
- **Windows라 iOS 로컬 빌드 불가** → **EAS 클라우드 빌드만** (`eas build -p ios --profile development`). 모든 expo/eas 명령은 `apps/mobile`에서.
- **OTA 있음 (2026-12-17, iOS 빌드 5부터)**: expo-updates + EAS Update. JS만 바뀐 수정은 `npm run update:prod -- "메시지"`로 심사 없이 배포(그냥 `eas update` 금지, 로컬 .env가 섞임). 네이티브 변경은 app.json `version`을 올리고 새 빌드. 개발 루프 = dev 빌드 1회 + `npx expo start --dev-client`(Fast Refresh).
- **네이티브 추가/변경 시에만** dev 빌드 재생성. JS만 바뀌면 재빌드 불필요.
- Android Google Maps 키 = **제한 키(package com.molalog.app + SHA-1 + Maps SDK for Android) + env**. iOS는 Apple 지도 베이스라 키 불필요.

## 5. 소스 오브 트루스 (이게 핸드오프의 핵심)
- **코드 = git 레포**. 반드시 **커밋+푸시**해서 새 환경이 받게 할 것.
- **결정/진행 상태 = `docs/progress.md`** (매 작업마다 갱신, 최신이 위).
- 이 브리프 = `docs/HANDOFF.md`로 레포에 저장해두면 새 세션이 바로 참조 가능.
- (계정이 같은 조직/공유면) claude.ai 프로젝트 "Mola"의 문서로도 올려둘 수 있음.

# 다이브 컴퓨터 로그 가져오기 설계

작성: 2026-12-16 · 상태: 1단계(파서) + 2단계(가져오기 화면) 코드 있음 · 새 패키지·새 빌드 불필요 · 실기기 미확인

## 결론 먼저

| 방식 | 가능? | 난이도 | 추천 시점 |
|---|---|---|---|
| **파일 올리기** (UDDF · Subsurface XML · FIT) | ✅ 가능 | 낮음 (순수 JS) | **지금** (1단계) |
| **블루투스 직접 연결** (libdivecomputer) | ⚠️ 기술적으로 가능 | 높음 (네이티브 모듈 + 라이선스) | 출시 후 (3단계) |
| 제조사 클라우드 연동 (Garmin / Suunto API) | ⚠️ 제휴 승인 필요 | 중간 (서버) | 사용자 많아진 뒤 (선택) |

파일 올리기만으로도 거의 모든 다이브 컴퓨터를 덮을 수 있어요. 대부분의 제조사 앱·PC 프로그램과 무료 Subsurface가 UDDF나 FIT로 내보내기 때문이에요.

## 1. 파일 올리기

### 어떤 기기가 어떤 파일을 주나
| 기기 / 앱 | 내보내기 | Mola에서 |
|---|---|---|
| Garmin Descent (Mk2·Mk3·G1·X50i) | Garmin Connect에서 활동 → "원본 내보내기" = **.fit** | FIT |
| Suunto (EON, D5, Ocean, Nautic) | Suunto 앱 다이브 → 내보내기 **.fit** (앱 최신 버전) / Suunto DM5 **UDDF** | FIT / UDDF |
| Shearwater (Perdix, Teric, Peregrine…) | Shearwater Cloud → 내보내기 (UDDF 등) | UDDF |
| 그 외 (Mares, Cressi, Aqualung, Oceanic, Scubapro…) | **Subsurface**(무료, PC·모바일)로 기기에서 받은 뒤 → 내보내기 **UDDF** 또는 .ssrf | UDDF / Subsurface |
| MacDive, Diving Log, DiveMate 등 다른 로그북 앱 | **UDDF** 내보내기 | UDDF |

Subsurface는 libdivecomputer로 수백 종의 기기를 지원하므로, "우리 앱이 직접 못 읽는 기기 → Subsurface 거쳐 UDDF"가 모든 기기의 탈출구가 돼요.

### 이미 만든 코드 (`apps/mobile/src/features/log/import/`)
순수 TypeScript, 새 패키지 없음. Node 테스트로 돌아가요: `npm run test:import` (9개 통과).

- `xml.ts` — 의존성 없는 작은 XML 리더 (엔티티, CDATA, 주석, 네임스페이스 접두사 처리)
- `uddf.ts` — UDDF 2.x/3.x. SI 단위(켈빈, 파스칼, 0~1 비율) 변환, `<link ref>`로 장소·버디·기체 연결
- `subsurface.ts` — Subsurface XML. "30.2 m", "27.0 C", "52:30 min", ft/F/psi 단위 변환, trip 안의 다이브
- `fit.ts` — 최소 FIT 디코더. 빅엔디언, 개발자 필드, 압축 타임스탬프, 여러 FIT 이어 붙인 파일 처리. `session` · `record(depth/temperature)` · `dive_summary` · `dive_gas` · `tank_summary` · `activity(local_timestamp)` · `file_id` 사용. Garmin 공식 FIT SDK로 만든 파일로 검증함
- `index.ts` — `detectFormat` (확장자보다 내용으로 판별), `parseDiveFile`, `toLogDraft`, `diveFingerprint`, `compactProfile`
- `types.ts` — 공통 모양 `ImportedDive`

### 로그 모델에 맞추기 (`toLogDraft`)
지금 `LogFormScreen`이 저장하는 `details` 키와 같은 이름·같은 문자열 형식으로 채워요. 그래서 로그 상세 화면은 손대지 않아도 보여요.

| 파일 값 | `details` 키 (스쿠버) |
|---|---|
| 시작 시각 | `timeIn` "09:05" |
| 시작 + 잠수 시간 | `timeOut` "09:54" |
| 잠수 시간 | `bottom` "49" (분) |
| 최대 / 평균 수심 | `maxDepth` / `avgDepth` |
| 최저 수온 / 기온 | `waterTemp` / `surfTemp` |
| 탱크 시작·끝 압력 | `barIn` / `barOut` (bar) |
| 수면 휴식 | `interval` "1:10" |
| 기체 | `gas` ["공기" / "나이트록스" / "트라이믹스"], 나이트록스면 `o2` "32" |
| 시야 | `vis` |
| 버디 / 메모 | `buddy` / `memo` |
| 시작 시각 18시~5시 | `dayNight` "night" |
| (고정) | `gear` ["컴퓨터"] |
| 가져온 출처 | `import` { format, computer, fingerprint, importedAt } |
| 수심 그래프 | `profile` { step(초), dm[수심×10] } 최대 120점 |

- 프리다이빙(FIT `apnea`) → `kind: "free"`, `bestDepth`, `dives`(세션 안 다이브 수), `waterTemp`.
- 날짜 = 다이브 **현지 시각** 기준. FIT는 UTC라 `activity.local_timestamp`로 현지 시각을 구하고, 없으면 휴대폰 시간대로 계산하고 경고를 띄워요.
- **좌표는 절대 저장 안 함.** UDDF/FIT에 GPS가 있어도 버려요 (서버도 `lat/lng/location` 키를 거부함, 제품 결정 "장소는 이름만").
- 서버 `details` 8 KB 제한: 프로필은 최대 120점, 1점당 정수 하나로 줄여 보통 0.5~1 KB. 테스트로 8 KB 미만 확인.
- **지역·포인트**: UDDF/Subsurface는 장소 이름이 있으면 채우고, FIT는 장소 이름이 없어요. 서버는 두 값이 비면 저장을 거부하므로 가져오기 화면에서 꼭 물어봐요 (`missing`).

### 중복 방지
- 지문 `diveFingerprint` = 현지 시작 시각(분 단위) → `dc-202603140912`. 같은 다이브를 UDDF로도, FIT로도 올려도 같은 값.
- **서버 Idempotency-Key로 쓰지 않아요.** 지금 서버는 같은 키에 포인트 이름이 다르면 409를 내고, 지운 로그도 다시 돌려줘요. 그래서 키는 지금처럼 가져올 때마다 새로 만들고, 중복은 따로 확인해요:
  - 1단계: 앱이 불러온 로그(`useDiveLogs`)에서 `details.import.fingerprint`가 같거나, **같은 날짜 + 같은 입수 시각(timeIn)** 인 로그가 있으면 "이미 있음"으로 표시하고 기본 체크 해제. (손으로 적은 로그와도 겹침 감지)
  - 2단계(서버): `POST /v1/dive-logs/import-check { fingerprints[] } → 이미 있는 것` 추가. 50개 넘게 로그가 있어도 정확해져요.
- 다이브 번호: 서버가 순서대로 `#N`을 붙이므로 옛 다이브를 한꺼번에 가져오면 번호가 날짜 순과 달라질 수 있어요. 가져오기는 **날짜 오래된 순으로 저장**해서 순서를 맞춰요. (기기 다이브 번호 `diveNumber`는 `details`에 넣지 않음, 필요해지면 추가)

### 화면 흐름 (2단계, 만듦: `app/log/import.tsx` → `src/features/log/LogImportScreen.tsx`)
1. 로그북 탭 → 기록 추가 시트에 **"다이브 컴퓨터 파일 가져오기"** 버튼 (+ 로그 작성 화면 안내문 "다이브 컴퓨터 화면을 보면서 옮겨 적어 주세요" 옆에 "파일로 가져오기" 링크)
2. 파일 고르기: `expo-document-picker` (`type: "*/*"` — iOS는 .uddf/.fit에 표준 MIME이 없어서 전체 허용 후 내용으로 판별), `expo-file-system`으로 바이트 읽기
3. 미리보기 목록: 날짜 · 장소 · 최대 수심 · 시간 · 작은 수심 그래프. 이미 있는 다이브는 "이미 있음" 회색. 전체 선택/해제
4. 빠진 지역·포인트 입력: 같은 날 다이브는 한 번에 묶어서 물어보기 + 명소 검색(`useDiveSites`)으로 고르면 `site_id`도 연결 → 도감 스탬프
5. 저장: 오래된 순으로 하나씩 `POST /v1/dive-logs` (진행 막대). 실패한 것만 다시 시도
6. 끝: "N개 가져왔어요" → 로그북. 가져온 로그는 상세에서 평소처럼 수정·그림일기·생물 기록 가능
7. (덤) 공유 시트로 받기: 다른 앱에서 .uddf/.fit "공유 → Mola" — iOS `CFBundleDocumentTypes`, Android intent filter 필요해서 3단계와 같이

로그 상세 화면에는 `details.profile`이 있으면 수심 그래프(react-native-svg, 이미 설치됨)를 보여주면 좋아요.

### 실제 구현 (2026-12-17)
- 들어가는 곳: 로그북 헤더의 ⬇ 버튼, 빈 로그북 안내의 "다이브 컴퓨터 파일로 가져오기", 새 기록 화면 수중 기록 안내문의 "파일로 가져오기".
- 파일 고르기 = **이미 설치된 `expo-file-system`의 `File.pickFileAsync({ multipleFiles: true, mimeTypes: "*/*" })`** + `file.bytes()`. `expo-document-picker`는 필요 없어서 **새 패키지·새 dev 빌드 없음** (SDK 56부터 들어 있는 기능).
- 미리보기 상태 계산은 순수 함수 `import/plan.ts` (`buildItems`, `setPlace`, `summary`, 테스트 포함). 지역은 같은 날 빈 다이브에 따라 채워지고, 포인트는 다이브마다 따로.
- 포인트 이름이 명소 이름(한/영)과 정확히 같으면 `site_id`를 붙여 도감 스탬프가 찍혀요.
- 저장은 오래된 순서로 하나씩, 다이브마다 Idempotency-Key를 따로 두고 재시도 때 같은 키를 다시 써요. 실패한 것만 목록에 남아요.
- 로그 상세에 `details.profile`이 있으면 "수심 그래프" 카드(`DepthProfile.tsx`, react-native-svg) + "다이브 컴퓨터에서 가져온 기록 · 기기명".
- 실기기 확인 필요: Android에서 고른 파일(content://)의 `bytes()` 읽기, iOS 파일 앱에서 .uddf/.fit 선택, 수백 개 다이브 파일의 속도.

## 2. 블루투스 직접 연결

### 가능한가
**기술적으로는 가능해요.** 근거: Subsurface-mobile(iOS·Android)이 앱스토어에서 블루투스로 Shearwater, Suunto EON, Mares, Oceanic 등 많은 기기를 받아와요. 모두 오픈소스 C 라이브러리 **libdivecomputer**를 써요. iOS용 Swift 래퍼 `libdc-swift`(LGPL-2.1)도 있어요 (Suunto EON Steel/Core, Shearwater Perdix/Tern, Mares Icon HD, Pelagic i330R/DSX 등 BLE 지원 기기 전체).

**하지만 지금 바로는 추천하지 않아요.**
1. **제조사마다 프로토콜이 달라요.** BLE 연결(react-native-ble-plx)은 쉽지만, 받은 바이트를 다이브로 바꾸는 부분은 기기별 비공개 프로토콜이라 직접 짜면 안 되고 libdivecomputer를 넣어야 해요.
2. **네이티브 모듈을 직접 만들어야 해요.** Expo Module(Swift + Kotlin)로 libdivecomputer(C)를 감싸고, iOS·Android 각각 BLE 전송 코드를 연결해야 해요. Windows라 iOS는 EAS 빌드로만 확인 가능해서 개발 루프가 느려요.
3. **라이선스 (중요).** libdivecomputer는 LGPL-2.1이에요. 비공개 앱에 넣으려면 사용자가 라이브러리를 바꿔 끼울 수 있게 해야 해요 → iOS에선 **동적 프레임워크로 분리** + 라이브러리 소스·수정사항 공개 + 앱 안 고지. 출시 전에 이 방식이 괜찮은지 법률 확인 권장.
4. **Garmin은 블루투스로 안 돼요.** Garmin Descent는 다이브 로그를 BLE로 열어주지 않아요 (Garmin Connect 경유만). Suunto 최신 기기(Ocean, Nautic)도 Suunto 앱 동기화 위주.
5. **기기별 실기 테스트가 필요해요.** 빌려서라도 최소 2~3종(Shearwater, Suunto, Mares)으로 확인해야 해요.
6. 앱 심사: 블루투스 권한 문구(`NSBluetoothAlwaysUsageDescription`) 추가 필요. 심사 자체는 문제 없음 (Subsurface-mobile, DiveSync 등 선례).

### 만든다면 (3단계 설계)
```
[React Native 화면]
   │  useDiveComputer(): 검색 → 연결 → 진행률 → ImportedDive[]
[Expo Module "mola-divecomputer" (Swift/Kotlin)]
   │  scan(), download(deviceId, lastFingerprint) → 이벤트: progress, dive(raw)
   │  BLE 전송: iOS CoreBluetooth / Android BluetoothGatt  ← libdivecomputer custom I/O 콜백
[libdivecomputer (C, LGPL, 동적 링크)]
   │  기기 프로토콜 + 파서 → 샘플/요약
[JS] → ImportedDive (types.ts, format "ble") → toLogDraft() → 1단계와 같은 미리보기·저장 화면
```
- **파일 가져오기와 같은 `ImportedDive` → `toLogDraft` → 미리보기 화면을 그대로 써요.** 그래서 1·2단계에서 만든 것이 3단계에서 버려지지 않아요.
- libdivecomputer의 "fingerprint"(기기가 마지막으로 보낸 다이브 표식)를 기기별로 저장해 두면 다음부터는 **새 다이브만** 받아와요.
- 다른 선택지: libdivecomputer 대신 기기 1~2종 프로토콜만 직접 구현 — 라이선스는 깔끔하지만 기기 하나 추가할 때마다 리버스 엔지니어링이 필요해서 비추천.

## 3. 제조사 클라우드 연동 (선택)
- **Garmin**: Connect Developer Program의 Activity API가 FIT 파일을 줘요. 하지만 여러 사용자용은 **비즈니스 승인**이 필요하고, 문서상 지원 활동 목록에 다이빙이 명시돼 있진 않아요. 개인 API 키(2026년 10월)는 본인 계정 전용이라 Mola에 못 써요.
- **Suunto**: API Zone 파트너 프로그램(OAuth)으로 운동 기록을 FIT로 받아요. 마찬가지로 제휴 신청 필요.
- 둘 다 서버(Fly)에서 웹훅/주기 동기화 → 받은 FIT를 1단계 `parseFit`과 같은 로직(서버는 Python이라 `fitdecode` 등)으로 처리. 사용자 수가 생긴 뒤 신청하는 게 현실적이에요.

## 단계별 계획
| 단계 | 내용 | 빌드 | 상태 |
|---|---|---|---|
| 1 | 파서 + 로그 매핑 + 테스트 | 불필요 | ✅ 코드 있음 |
| 2 | 가져오기 화면 + 중복 표시 + 수심 그래프 (`expo-file-system` 파일 고르기) | 불필요 | ✅ 코드 있음, 실기기 미확인 |
| 2.5 | 서버 `import-check` 엔드포인트, 공유 시트로 파일 받기 | 서버 배포 / 새 빌드 | 선택 |
| 3 | 블루투스 (libdivecomputer Expo 모듈) | 새 빌드 + 실기기 | 출시 후, 라이선스 확인 뒤 |
| 4 | Garmin/Suunto 클라우드 제휴 | 서버 | 선택 |

## 참고
- UDDF 스펙: uddf.org
- FIT SDK (필드 번호 기준): developer.garmin.com/fit
- Subsurface 다이브 컴퓨터 지원 목록 / Subsurface-mobile (App Store id1093217161)
- libdc-swift: github.com/deepsealabs/libdc-swift (LGPL-2.1)
- Suunto 포럼: Suunto 앱 FIT 내보내기 → Subsurface 가져오기 사례
- Garmin Activity API: developer.garmin.com/gc-developer-program/activity-api/

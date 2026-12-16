# Mola 앱 심사 체크리스트 (App Store + Google Play)

점검일: 2026-12-16 · 기준: App Review Guidelines(2026-06 개정 반영), Apple Upcoming Requirements, Google Play 정책(2026-07 개정, 대상 API 36)
표시: ✅ 충족(코드 확인) · 🔧 이번에 고침 · ⚠️ 확인·결정 필요 · 👤 직접 할 일(콘솔·계정)

## A. 공통: 기능과 완성도
| # | 항목 | 근거 | 상태 |
|---|---|---|---|
| A1 | 심사 중 서버가 켜져 있고 모든 기능이 동작 (API·식별 worker·사진 저장소) | Apple 2.1 | 👤 제출 전 운영 서버 상태·OpenAI 키·한도 확인 |
| A2 | 심사용 로그인 수단 제공 | Apple 2.1 / Play 앱 액세스 | ✅ 이메일 로그인(기존 계정) 있음 → 👤 심사 전용 계정을 만들어 아이디·비밀번호를 심사 메모와 Play "앱 액세스"에 입력 |
| A3 | 빈 화면·자리표시 문구 없음 | Apple 2.1, 2.3 | ⚠️ 일러스트 없는 생물이 있으면 기본 그림으로 보이는지 실기기 확인 |
| A4 | 존재하지 않는 기능을 약속하지 않음 | Apple 2.3.1 | 🔧 제보 완료 화면의 "알림을 보내드릴게요" 삭제(푸시 기능 없음) |
| A5 | 제보 기능이 실제로 동작 | Apple 2.1 | 🔧 제보가 항상 401로 실패하던 버그 수정(로그인 토큰을 안 붙이고 있었음) |
| A6 | 그림일기 "사진 보관함에 저장" 동작 | Apple 2.1 | 🔧 SDK 58에서 예전 API(`saveToLibraryAsync`)가 런타임에 오류를 내 저장이 조용히 실패 → `expo-media-library/legacy`로 변경, 저장 전용 권한만 요청 |
| A7 | 최소 기능·스팸 아님 | Apple 4.2, 4.3(2026-06 강화) | ✅ 로그북·AI 식별·도감·나의 바다로 고유 기능 충분 |
| A8 | 스크린샷이 실제 앱 화면 | Apple 2.3.3 | 👤 현재 4탭(홈=나의 바다) 기준으로 새로 캡처 |

## B. 로그인·계정
| # | 항목 | 근거 | 상태 |
|---|---|---|---|
| B1 | 소셜 로그인(카카오·Google)이 있으면 Apple 로그인 같은 동등 옵션 제공 | Apple 4.8 | ✅ Sign in with Apple(공식 버튼, 맨 위) |
| B2 | 앱 안에서 계정 삭제 | Apple 5.1.1(v) / Play 계정 삭제 정책 | ✅ 설정 → 회원탈퇴, 서버에서 로그·사진·이벤트·제보·Supabase 계정까지 삭제 |
| B3 | Apple 로그인 계정 삭제 시 Apple 토큰 철회 | Apple 5.1.1(v) | ✅ 탈퇴 때 Apple 재인증 코드로 revoke |
| B4 | 앱 밖에서 삭제를 요청할 수 있는 웹 링크 | Play 계정 삭제 정책 | 🔧 `/support#delete-account` 섹션 추가 → 👤 웹 배포 후 Play 데이터 보안 양식에 `https://mola-zeta.vercel.app/support#delete-account` 입력 |
| B5 | 로그인 없이 쓸 수 있는 기능은 로그인 강요하지 않기 | Apple 5.1.1(v) | ⚠️ 지금은 첫 화면이 로그인. 로그북 동기화가 핵심이라 대체로 통과하지만, 반려되면 "둘러보기(도감만)" 모드가 대응책 |

## C. 개인정보·AI
| # | 항목 | 근거 | 상태 |
|---|---|---|---|
| C1 | 처리방침 URL(앱 안 + 스토어) | Apple 5.1.1(i) / Play | ✅ `/privacy` 공개 중. 🔧 앱 안 처리방침의 깨진 주소(today.mola.app) → mola-zeta로, 실명·개인 메일 → "Mola 개인정보 보호 담당"·공개 메일로 교체 |
| C2 | 처리방침이 실제 수집과 일치 | Apple 5.1.1, Play User Data | 🔧 앱 이용 기록(나의 바다 화면 이벤트)과 "Mola 서버는 비밀번호 저장 안 함"(이메일 로그인 추가 반영)을 웹·앱 처리방침에 추가. 👤 시행일 갱신 여부 결정 |
| C3 | 제3자 AI로 개인 데이터를 보내기 전 명시적 동의 | Apple 5.1.2(i)(2025-11) / Play User Data(2026-07, AI 연동) | ✅ 온보딩 발견 단계에서 "OpenAI, 미국" 표기 + [나중에]/[좋아요], 미리 체크 없음. 거절해도 직접 검색 가능 |
| C4 | 권한 설명 문구(목적 구체적, 한국어) | Apple 5.1.1(i) | ✅ 사진 보관함. 🔧 사진 저장 문구(NSPhotoLibraryAddUsageDescription) 추가. 카메라·마이크·위치 권한 없음 |
| C5 | 개인정보 매니페스트(Required Reason API) | Apple(2024-05~) | 🔧 `app.json` `ios.privacyManifests` 추가(UserDefaults·FileTimestamp·SystemBootTime·DiskSpace, 추적 없음) |
| C6 | 추적·광고 SDK | Apple 5.1.2, ATT | ✅ 없음(IDFA 미사용) → ATT 팝업 불필요 |
| C7 | App Privacy 라벨 | Apple | 👤 이메일·이름·사용자 ID·사진·기타 사용자 콘텐츠 + **제품 상호작용(앱 이용 기록) 추가**, 모두 "사용자와 연결 / 추적 아님" |
| C8 | Play 데이터 보안 양식 | Play | 👤 위와 같은 항목 + 전송 암호화 예 + 삭제 요청 가능 예 + 삭제 URL |
| C9 | 사진 권한 최소화 | Play 사진·동영상 권한 정책 | ✅ 시스템 사진 선택기 사용. 🔧 `blockedPermissions`로 READ_MEDIA_IMAGES/VIDEO/AUDIO·위치·카메라·마이크가 실수로 들어가지 않게 막음 |

## D. 콘텐츠·저작권
| # | 항목 | 근거 | 상태 |
|---|---|---|---|
| D1 | 사용자 간 공개 콘텐츠(UGC) | Apple 1.2 | ✅ 공개 피드·채팅 없음 → 신고/차단 요건 해당 없음(제보는 운영자에게만 감) |
| D2 | 지도 타일 출처 표기 | Apple 5.2 / OSM·Esri 약관 | 🔧 지도 화면에 "© OpenStreetMap contributors"·"Esri, Maxar, Earthstar Geographics" 표시 추가. ⚠️ OSM 공용 타일 서버는 앱 대량 사용을 금지하는 정책이라, 사용자가 늘면 MapTiler 등 유료/키 타일로 전환 필요 |
| D3 | 생물 데이터 출처 | 라이선스 | ⚠️ 파이프라인으로 WoRMS(CC BY) 데이터를 넣으면 앱 정보 화면에 출처 표기 필요(아직 미구현) |
| D4 | 연령 등급 | Apple(2026-01 새 설문) / Play IARC | 👤 Apple 새 연령 설문 응답(폭력·도박 없음, 외부 링크·AI 있음 표기), Play 콘텐츠 등급 설문. 미평가 앱은 Play 게시 불가 |

## E. 빌드·기술 요건
| # | 항목 | 근거 | 상태 |
|---|---|---|---|
| E1 | Xcode 26 / iOS 26 SDK로 빌드 | Apple(2026-04-28~) | ✅ EAS 최신 이미지 사용 시 자동 |
| E2 | Android 대상 API 36 | Play(2026-08-31~) | ✅ Expo SDK 58 기본값 targetSdk 36 |
| E3 | 수출 규정(암호화) | Apple | ✅ `ITSAppUsesNonExemptEncryption: false` |
| E4 | 빌드 번호 증가 | Apple/Play | 👤 제출마다 `ios.buildNumber`(현재 2), `android.versionCode`(현재 1) 올리기 |
| E5 | 운영 빌드 환경변수 | 앱 설정 | ✅ `app.config.js`가 HTTPS API·Supabase publishable key 강제, 개발 토큰 차단. 👤 EAS production 환경에 `GOOGLE_MAPS_ANDROID_KEY` 등록 |
| E6 | iPad | Apple 2.4.1 | ✅ `supportsTablet: false`(아이폰 전용) |

## F. 직접 해야 할 일 (콘솔·계정)
1. **App Store Connect**: 심사 메모에 심사용 이메일 계정과 "홈(나의 바다) → 발견 탭 → 사진 → AI 후보 → 도감 기록" 순서, AI 동의 위치(온보딩 발견 단계) 적기. 기존 `docs/app-store-submission.md`의 "데모 계정 필요 없음"은 이메일 계정 제공으로 바꾸기.
2. App Privacy 라벨에 **제품 상호작용** 추가, 새 연령 등급 설문 응답.
3. 스크린샷 새로 찍기(6.9인치), 설명문의 "직접 그린 일러스트로 만나요"는 일러스트 없는 종이 남아 있으면 "일러스트와 함께"처럼 완화.
4. **Google Play Console**: 데이터 보안 양식, 계정 삭제 URL, 콘텐츠 등급, 앱 액세스(심사 계정), 타깃층(13세 이상 권장), 광고 없음 표시.
5. Play 개인 개발자 계정이 2023-11-13 이후 생성이면 **비공개 테스트 12명 이상·14일 연속** 후에야 프로덕션 신청 가능.
6. 운영 서버: fly 배포 후 `/health`·로그인·식별 1회 확인, OpenAI 월 사용 한도 설정.
7. 웹(`apps/web`) 재배포: 처리방침·삭제 안내 반영.
8. 이번 수정 중 `app.json` 변경(권한·매니페스트)은 **새 빌드**에서만 적용됨(JS 변경은 Metro로 바로 확인 가능).

## 출처
- Apple App Review Guidelines: https://developer.apple.com/app-store/review/guidelines/
- Apple Upcoming Requirements: https://developer.apple.com/support/upcoming-requirements/
- 2026 가이드라인 변경 정리: https://www.macobserver.com/news/apple-app-review-guidelines-2026-changes-explained/
- Google Play 대상 API: https://support.google.com/googleplay/android-developer/answer/11926878
- Google Play 2026-07 정책 정리: https://dev.to/mr_manushukla/google-plays-july-2026-policy-update-5-changes-to-ship-before-the-31-august-deadline-3bie

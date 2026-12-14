// Real-world coordinates for the 40 landmark dive sites (sites-v1.json) and the
// KNOWN dive regions, used to pin them on a real map (OSM tiles / satellite).
// Sourced via OpenStreetMap Nominatim + Wikidata where reliable (marked `api`),
// otherwise a verified public location (marked `curated`). The map itself is real
// OSM tiles — these coords only place the markers. We never store the user's GPS.

export type LatLng = { lat: number; lng: number };

/** Keyed by SiteEntry.no (sites-v1.json). */
export const SITE_COORDS: Record<string, LatLng> = {
  "01": { lat: 11.318, lng: 124.112 }, // 라이트하우스 렉 [curated]
  "02": { lat: 11.355, lng: 124.158 }, // 도냐 마릴린 렉 [curated]
  "03": { lat: 11.998, lng: 120.204 }, // 코론 일본 함선군 [curated]
  "04": { lat: 8.2745, lng: 115.593 }, // USAT 리버티 [curated]
  "05": { lat: 27.8117, lng: 33.9208 }, // SS 시슬곰 [curated]
  "06": { lat: 26.63972, lng: 34.06158 }, // 살렘 익스프레스 [api]
  "07": { lat: -19.30735, lng: 147.62541 }, // SS 용갈라 [api]
  "08": { lat: -26.61506, lng: 153.16998 }, // HMAS 브리즈번 [api]
  "09": { lat: -15.533, lng: 167.188 }, // SS 프레지던트 쿨리지 [curated]
  "10": { lat: 7.35, lng: 151.88 }, // 후지카와 마루 [curated]
  "11": { lat: 34.8894, lng: 33.6508 }, // 제노비아 [api]
  "12": { lat: 18.361, lng: -64.516 }, // RMS 론 [curated]
  "13": { lat: 30.04389, lng: -87.00694 }, // USS 오리스카니 [api]
  "14": { lat: 19.36208, lng: -81.40136 }, // USS 키티웨이크 [api]
  "15": { lat: 21.23, lng: -86.805 }, // MUSA 수중 미술관 [curated]
  "16": { lat: 28.861, lng: -13.8 }, // 무세오 아틀란티코 [curated]
  "17": { lat: 44.309, lng: 9.173 }, // 심연의 그리스도 [curated]
  "18": { lat: 25.125, lng: -80.298 }, // 키 라고 심연의 그리스도 [curated]
  "19": { lat: 12.093, lng: -61.763 }, // 몰리네르 수중 조각 공원 [curated]
  "20": { lat: -8.349, lng: 116.055 }, // 둥지 (길리 메노 수중 조각) [curated]
  "21": { lat: -18.633, lng: 147.05 }, // 코럴 그린하우스 (MOUA) [curated]
  "22": { lat: 34.985, lng: 34.0 }, // 아야나파 수중 조각 박물관 [curated]
  "23": { lat: 11.3, lng: 123.98 }, // 가토 섬 동굴 [curated]
  "24": { lat: 17.316, lng: -87.535 }, // 그레이트 블루홀 [curated]
  "25": { lat: 28.572, lng: 34.537 }, // 다합 블루홀 [curated]
  "26": { lat: 23.118, lng: -75.113 }, // 딘스 블루홀 [curated]
  "27": { lat: 7.13, lng: 134.223 }, // 팔라우 블루홀 [curated]
  "28": { lat: 7.3407, lng: 134.45065 }, // 샹들리에 동굴 [api]
  "29": { lat: 7.14, lng: 134.223 }, // 블루 코너 [curated]
  "30": { lat: 64.256, lng: -21.117 }, // 실프라 [curated]
  "31": { lat: 20.32473, lng: -87.39061 }, // 도스 오호스 세노테 [api]
  "32": { lat: 20.13746, lng: -87.57825 }, // 세노테 앙헬리타 [api]
  "33": { lat: 57.183, lng: 56.89 }, // 오르다 동굴 [curated]
  "34": { lat: 20.74, lng: -156.99 }, // 카테드랄 [curated]
  "35": { lat: 10.14, lng: 124.4 }, // 수중 성모상 [curated]
  "36": { lat: 24.43604, lng: 123.01147 }, // 요나구니 해저 지형 [api]
  "37": { lat: 40.82, lng: 14.08 }, // 바이아 수중 고고학 공원 [curated]
  "38": { lat: 31.21, lng: 29.89 }, // 알렉산드리아 왕궁 유적 [curated]
  "39": { lat: 32.503, lng: 34.892 }, // 카이사레아 수중 고고학 공원 [curated]
  "40": { lat: 36.5175, lng: 22.9892 }, // 파블로페트리 [api]
};

/** KNOWN dive regions (matched to the diver's logs by region label). */
export const REGION_COORDS: Record<string, LatLng> = {
  malapascua: { lat: 11.327, lng: 124.118 },
  moalboal: { lat: 9.949, lng: 123.398 },
  balicasag: { lat: 9.516, lng: 123.683 },
  anilao: { lat: 13.73, lng: 120.9 },
  tubbataha: { lat: 8.85, lng: 119.92 },
  lizard: { lat: -14.667, lng: 145.46 },
  heron: { lat: -23.442, lng: 151.914 },
};

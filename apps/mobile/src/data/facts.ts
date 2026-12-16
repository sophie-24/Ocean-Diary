// Field-guide copy for every catalog species (shown in 도감 detail and 홈).
// Content lives in data/species/species-facts-ko.json, keyed by catalog no.
import factsCatalog from "../../../../data/species/species-facts-ko.json";

export type SpeciesFacts = {
  family: string;
  iucn?: string;
  size: string;
  habitat: string;
  depth: string;
  food: string;
  /** 생김새·행동 소개 */
  overview?: string;
  /** 주로 만나는 다이빙 지역 */
  where?: string;
  /** 만나기 좋은 시기 */
  season?: string;
  didYouKnow: string;
  /** 다이버 팁 */
  tip?: string;
  /** 물속에서 알아보는 표시 2~3개 */
  idMarks?: string[];
  /** 헷갈리는 생물과 차이. no가 있거나 name이 도감 이름과 같으면 그 종으로 이동 */
  lookalikes?: { name: string; no?: string; diff: string }[];
  /** 행동과 다이버가 다가갈 때의 반응 */
  behaviorNote?: string;
  /** 독·쏘임·물림 등 위험 (해당될 때만) */
  danger?: string;
  /** 예전 '관찰 매너'. 2026-12-17부터 화면에 안 보여요 */
  manner?: string;
};

export const SPECIES_FACTS: Record<string, SpeciesFacts> = factsCatalog.facts as unknown as Record<string, SpeciesFacts>;

export type EncounterRecord = { round: number; date: string; place: string; meta: string; first: boolean; logLabel?: string };

export const MOCK_ENCOUNTERS: Record<string, EncounterRecord[]> = {
  "006": [
    { round: 1, date: "2025.04.15", place: "보홀 · 발리카삭", meta: "수심 18m · 사진 2장", first: true },
    { round: 2, date: "2025.11.22", place: "세부 모알보알 · 페스카도르 섬", meta: "수심 22m · 영상 0:15", first: false },
    { round: 3, date: "2026.11.01", place: "말라파스쿠아 · 가토 섬", meta: "수심 16m · 동굴", first: false, logLabel: "로그북 #36" },
  ],
  "007": [{ round: 1, date: "2026.11.02", place: "말라파스쿠아 · 모나드 숄", meta: "수심 24m · 사진 3장", first: true, logLabel: "로그북 #38" }],
  "026": [{ round: 1, date: "2026.11.01", place: "말라파스쿠아 · 라이트하우스", meta: "수심 7m · 해 질 녘", first: true, logLabel: "로그북 #37" }],
};

export const REGULAR_BADGE_GOAL = 5;

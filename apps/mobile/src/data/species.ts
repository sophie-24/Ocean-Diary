import catalog from "../../../../data/species/species-v3.json";
import { isCritterKind, type CritterKind } from "./illustrations";

type RawSpecies = (typeof catalog.species)[number];

/** How a species moves in 나의 바다. "fixed" = sessile reef life (coral, anemone, clam) that never swims. */
export type SeaBehavior = "cruise" | "hover" | "bottom" | "fixed";

export type SpeciesEntry = {
  /** Catalog number, zero-padded ("001") */
  no: string;
  group: string;
  subgroup: string;
  nameKo: string;
  nameEn: string;
  sciName: string;
  /** Illustration key when artwork is ready, otherwise null */
  art: CritterKind | null;
  /** Typical adult length a diver sees, in cm (null when unknown). Drives the on-screen size in 나의 바다. */
  lengthCm: number | null;
  behavior: SeaBehavior;
  /** Swims in a school: drawn as 3 in 나의 바다. */
  school: boolean;
  /** Countries (Korean names, as in countries.ts) where divers commonly meet it, most typical first. */
  regions: string[];
};

const BEHAVIORS: readonly SeaBehavior[] = ["cruise", "hover", "bottom", "fixed"];
const isBehavior = (v: unknown): v is SeaBehavior => typeof v === "string" && (BEHAVIORS as readonly string[]).includes(v);

/** Fallback for catalog rows added before their sea traits were filled in (e.g. new pipeline species). */
function defaultBehavior(group: string): SeaBehavior {
  if (["상어", "고래 · 돌고래", "거북이", "포유류 · 파충류"].includes(group)) return "cruise";
  if (["산호 · 자포동물"].includes(group)) return "fixed";
  if (["마크로", "극피동물", "기타"].includes(group)) return "bottom";
  return "hover";
}

const toEntry = (s: RawSpecies): SpeciesEntry => ({
  no: s.no,
  group: s.group,
  subgroup: s.subgroup,
  nameKo: s.name_ko,
  nameEn: s.name_en,
  sciName: s.sci_name,
  art: s.art === "Y" && isCritterKind(s.art_key) ? s.art_key : null,
  lengthCm: typeof s.length_cm === "number" ? s.length_cm : null,
  behavior: isBehavior(s.behavior) ? s.behavior : defaultBehavior(s.group),
  school: s.school === true,
  regions: Array.isArray(s.regions) ? s.regions : [],
});

export const SPECIES: SpeciesEntry[] = catalog.species.map(toEntry);

export const SPECIES_BY_NO: Record<string, SpeciesEntry> = Object.fromEntries(SPECIES.map((s) => [s.no, s]));

/** Group order follows the catalog (상어 → 가오리 → 물고기 …). */
export const SPECIES_GROUPS: string[] = Array.from(new Set(SPECIES.map((s) => s.group)));

export const TOTAL_SPECIES = SPECIES.length;

// Searchable gazetteer for the 탐험 map: ~16k countries, islands, seas, regions, towns and dive
// points (built by scripts/places_pipeline/build_places.py → data/places/places-v1.json).
// The JSON is ~1 MB, so it is required lazily the first time the map search needs it.
import { buildIndex, toPlaces, type PlaceIndex, type PlaceRow } from "./placeSearch";

export { KIND_LABEL, DIVE_KINDS, searchPlaces, divePointsIn, type Place, type PlaceKind } from "./placeSearch";

type PlacesFile = { attribution: string; places: PlaceRow[] };

let cached: PlaceIndex | null = null;

export function getPlaceIndex(): PlaceIndex {
  if (!cached) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: keeps 1 MB of JSON off app start
    const file = require("../../../../data/places/places-v1.json") as PlacesFile;
    cached = buildIndex(toPlaces(file.places));
  }
  return cached;
}

"""Vision-provider adapters for the asynchronous species identification worker."""

import base64
import io
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Literal
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from app.settings import settings

logger = logging.getLogger("ocean-diary.ai-provider")

ConfidenceBand = Literal["high", "medium", "low"]


@dataclass(frozen=True)
class SpeciesLabel:
    slug: str
    common_name_ko: str
    scientific_name: str
    common_name_en: str | None = None
    group_ko: str | None = None


@dataclass(frozen=True)
class SpeciesPrediction:
    slug: str
    confidence_band: ConfidenceBand


@dataclass(frozen=True)
class OrganismPrediction:
    """One organism (or one school of the same kind) the model found in the photo.

    `box` is (ymin, xmin, ymax, xmax) on a 0-1000 scale of the upright image, or None when the
    model gave no usable box. `group_ko` is a short Korean group name ("나비고기류") so the app can
    still say what it probably is when no catalog species is a defensible match.
    """

    box: tuple[int, int, int, int] | None
    group_ko: str | None
    count: int
    candidates: list[SpeciesPrediction] = field(default_factory=list)


class IdentificationProviderError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


MAX_ORGANISMS = 8
MAX_CANDIDATES = 3
# Organisms whose top candidate is not "high", or that fill less than this share of the photo,
# are cropped and asked about again on their own: small subjects are lost when the whole photo is
# downscaled to the model's input size.
RECHECK_AREA_SHARE = 0.15


def _catalog_text(species_catalog: list[SpeciesLabel]) -> str:
    # One compact line per species ("slug | 한국어 | scientific | English | group") instead of a
    # JSON object each: the same information in far fewer prompt tokens, which is most of the
    # model's input with ~360 species. The text stays identical between calls so the provider's
    # prompt cache can reuse it (cached input is faster and 10x cheaper).
    return "\n".join(
        " | ".join(
            part
            for part in (
                item.slug,
                item.common_name_ko,
                item.scientific_name,
                item.common_name_en or "",
                item.group_ko or "",
            )
        ).rstrip(" |")
        for item in species_catalog
    )


def _candidate_schema(allowed_slugs: list[str]) -> dict:
    return {
        "type": "array",
        "maxItems": MAX_CANDIDATES,
        "items": {
            "type": "object",
            "additionalProperties": False,
            "properties": {
                "slug": {"type": "string", "enum": allowed_slugs},
                "confidence_band": {"type": "string", "enum": ["high", "medium", "low"]},
            },
            "required": ["slug", "confidence_band"],
        },
    }


def _organisms_schema(allowed_slugs: list[str]) -> dict:
    return {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "organisms": {
                "type": "array",
                "maxItems": MAX_ORGANISMS,
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "box_2d": {
                            "type": "array",
                            "minItems": 4,
                            "maxItems": 4,
                            "items": {"type": "integer"},
                        },
                        "group_ko": {"type": "string"},
                        "count": {"type": "integer"},
                        "candidates": _candidate_schema(allowed_slugs),
                    },
                    "required": ["box_2d", "group_ko", "count", "candidates"],
                },
            }
        },
        "required": ["organisms"],
    }


_SYSTEM_INSTRUCTIONS = (
    "Identify marine organisms in underwater photographs. Return only plausible matches from "
    "the supplied marine species field-guide catalog. Do not guess when the subject is unclear, "
    "too small, obscured, or absent from the catalog. Order candidates by visual plausibility. "
    "Confidence bands are qualitative triage only, not calibrated probabilities. The diver must confirm."
)

_DETECT_PROMPT = (
    "Find EVERY distinct marine animal in this photo, not only the main subject: fish, sharks, rays, "
    "turtles, nudibranchs and other sea slugs, octopus, cuttlefish, squid, shrimp, crabs, lobsters, "
    "sea stars, sea urchins, anemones, jellyfish, eels, seahorses and so on. Include small or partly "
    "hidden animals at the edges and in the background when their shape is recognisable. Skip divers, "
    "equipment, plain reef/rock/sand and coral or algae that only form the background.\n"
    "Return one entry per kind of animal. Several individuals of the same kind (a school of fish) are one "
    "entry: box_2d covers the group and count says how many are visible (estimate for big schools). "
    "Order entries from the most prominent to the least.\n"
    "For each entry:\n"
    "- box_2d: [ymin, xmin, ymax, xmax] integers on a 0-1000 scale of the image.\n"
    "- group_ko: a short Korean name for the animal group, e.g. 나비고기류, 갯민숭달팽이류, 쏠배감펭류, "
    "새우류, 바다거북류, 가오리류, 곰치류.\n"
    "- candidates: up to three catalog species that defensibly match this animal, best first. Leave it "
    "empty if no catalog entry is a defensible match; the entry still counts.\n"
    "Return an empty organisms list only if the photo has no marine animal at all. Do not infer a species "
    "from location or metadata.\n"
    "Catalog (slug | Korean name | scientific name | English name | group):\n"
)

_RECHECK_PROMPT = (
    "This is a close-up crop of one animal (or one group of the same animal) from an underwater photo. "
    "Identify up to three catalog species that defensibly match it, best first. If no catalog entry is a "
    "defensible match, return an empty candidates list. Do not infer a species from location or metadata.\n"
    "Catalog (slug | Korean name | scientific name | English name | group):\n"
)


def _call_openai(prompt_text: str, image_bytes: bytes, mime_type: str, schema: dict, name: str) -> dict:
    image_data_url = f"data:{mime_type};base64,{base64.b64encode(image_bytes).decode('ascii')}"
    payload = {
        "model": settings.openai_model,
        "store": False,
        # Reasoning tokens count against this limit, so leave room beyond the JSON answer.
        "max_output_tokens": 3000,
        # Same key for every call so requests land where the long catalog prefix is cached.
        "prompt_cache_key": "mola-species-id-v2",
        "instructions": _SYSTEM_INSTRUCTIONS,
        "input": [
            {
                "role": "user",
                "content": [
                    {"type": "input_text", "text": prompt_text},
                    {"type": "input_image", "image_url": image_data_url, "detail": "high"},
                ],
            }
        ],
        "text": {"format": {"type": "json_schema", "name": name, "strict": True, "schema": schema}},
    }
    effort = settings.openai_reasoning_effort.strip().lower()
    if effort:
        # gpt-6-luna reasons at "medium" by default, which is most of the wait for a short
        # pick-from-a-list task. "low" keeps accuracy for this job and answers much sooner.
        payload["reasoning"] = {"effort": effort}
    request = Request(
        "https://api.openai.com/v1/responses",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {settings.openai_api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urlopen(request, timeout=settings.ai_provider_timeout_seconds) as response:
            response_body = json.loads(response.read())
    except HTTPError as exc:
        error_code = "AI_PROVIDER_CONFIG_ERROR" if exc.code in {401, 403} else "AI_PROVIDER_UNAVAILABLE"
        raise IdentificationProviderError(error_code) from exc
    except (TimeoutError, URLError, OSError, json.JSONDecodeError) as exc:
        raise IdentificationProviderError("AI_PROVIDER_UNAVAILABLE") from exc

    if not isinstance(response_body, dict):
        raise IdentificationProviderError("AI_INVALID_RESPONSE")
    usage = response_body.get("usage")
    if isinstance(usage, dict):
        input_tokens = usage.get("input_tokens")
        output_tokens = usage.get("output_tokens")
        if (
            isinstance(input_tokens, int)
            and not isinstance(input_tokens, bool)
            and isinstance(output_tokens, int)
            and not isinstance(output_tokens, bool)
            and input_tokens >= 0
            and output_tokens >= 0
        ):
            logger.info(
                "provider response provider=openai model=%s call=%s input_tokens=%s output_tokens=%s",
                settings.openai_model,
                name,
                input_tokens,
                output_tokens,
            )

    output_text = response_body.get("output_text")
    if output_text is None:
        chunks = []
        output_items = response_body.get("output", [])
        if not isinstance(output_items, list):
            raise IdentificationProviderError("AI_INVALID_RESPONSE")
        for item in output_items:
            if not isinstance(item, dict):
                raise IdentificationProviderError("AI_INVALID_RESPONSE")
            if item.get("type") != "message":
                continue
            content_items = item.get("content", [])
            if not isinstance(content_items, list):
                raise IdentificationProviderError("AI_INVALID_RESPONSE")
            for content in content_items:
                if not isinstance(content, dict):
                    raise IdentificationProviderError("AI_INVALID_RESPONSE")
                if content.get("type") == "output_text" and isinstance(content.get("text"), str):
                    chunks.append(content["text"])
        output_text = "".join(chunks)
    elif not isinstance(output_text, str):
        raise IdentificationProviderError("AI_INVALID_RESPONSE")
    try:
        result = json.loads(output_text)
    except json.JSONDecodeError as exc:
        raise IdentificationProviderError("AI_INVALID_RESPONSE") from exc
    if not isinstance(result, dict):
        raise IdentificationProviderError("AI_INVALID_RESPONSE")
    return result


def parse_candidates(raw: object, allowed: set[str]) -> list[SpeciesPrediction]:
    """Validated, de-duplicated candidates. Raises ValueError on a malformed list."""
    if not isinstance(raw, list) or len(raw) > MAX_CANDIDATES:
        raise ValueError("invalid candidate list")
    seen: set[str] = set()
    predictions: list[SpeciesPrediction] = []
    for item in raw:
        if not isinstance(item, dict):
            raise ValueError("invalid candidate")
        slug = item.get("slug")
        confidence = item.get("confidence_band")
        if slug not in allowed or confidence not in {"high", "medium", "low"}:
            raise ValueError("invalid candidate")
        if slug in seen:
            continue
        seen.add(slug)
        predictions.append(SpeciesPrediction(slug=slug, confidence_band=confidence))
    return predictions


def _parse_box(raw: object) -> tuple[int, int, int, int] | None:
    """Clamp to 0-1000 and order the edges; None for anything unusable (the entry is still kept)."""
    if not isinstance(raw, list) or len(raw) != 4:
        return None
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in raw):
        return None
    ymin, xmin, ymax, xmax = (max(0, min(1000, int(round(v)))) for v in raw)
    ymin, ymax = sorted((ymin, ymax))
    xmin, xmax = sorted((xmin, xmax))
    if ymax - ymin < 5 or xmax - xmin < 5:
        return None
    return (ymin, xmin, ymax, xmax)


def parse_organisms(result: dict, allowed: set[str]) -> list[OrganismPrediction]:
    """Turn the detection answer into organisms. Entries with candidates come first (stable), so
    the first organism is the most prominent identifiable one: older app versions only read it."""
    raw = result.get("organisms")
    if not isinstance(raw, list):
        raise ValueError("invalid organism list")
    organisms: list[OrganismPrediction] = []
    for item in raw[:MAX_ORGANISMS]:
        if not isinstance(item, dict):
            raise ValueError("invalid organism")
        candidates = parse_candidates(item.get("candidates", []), allowed)
        group = item.get("group_ko")
        group = group.strip()[:40] or None if isinstance(group, str) else None
        count = item.get("count")
        count = max(1, min(999, int(count))) if isinstance(count, int) and not isinstance(count, bool) else 1
        box = _parse_box(item.get("box_2d"))
        if not candidates and not group:
            continue
        organisms.append(OrganismPrediction(box=box, group_ko=group, count=count, candidates=candidates))
    # The same species picked as top candidate for two boxes is one kind of animal: keep the first.
    seen_top: set[str] = set()
    unique: list[OrganismPrediction] = []
    for organism in organisms:
        top = organism.candidates[0].slug if organism.candidates else None
        if top and top in seen_top:
            continue
        if top:
            seen_top.add(top)
        unique.append(organism)
    return sorted(unique, key=lambda o: 0 if o.candidates else 1)


def needs_recheck(organism: OrganismPrediction) -> bool:
    if organism.box is None:
        return False
    ymin, xmin, ymax, xmax = organism.box
    area = (ymax - ymin) * (xmax - xmin) / 1_000_000
    top_band = organism.candidates[0].confidence_band if organism.candidates else None
    return top_band != "high" or area < RECHECK_AREA_SHARE


_BAND_RANK = {"low": 0, "medium": 1, "high": 2}


def merge_recheck(
    first: list[SpeciesPrediction], close_up: list[SpeciesPrediction], limit: int = 3
) -> list[SpeciesPrediction]:
    """Combine the whole-photo answer with the close-up answer for one organism.

    The close-up only takes the lead when it is strictly more confident than the first answer,
    so an unsure close-up never overwrites a good first pick (seen in tests: a clownfish turned
    into a catfish). Otherwise the first answer keeps its order and the close-up only fills the
    remaining candidate slots.
    """
    if not first:
        return close_up[:limit]
    if not close_up:
        return first[:limit]
    if _BAND_RANK[close_up[0].confidence_band] > _BAND_RANK[first[0].confidence_band]:
        lead, rest = close_up, first
    else:
        lead, rest = first, close_up
    merged = list(lead)
    seen = {c.slug for c in merged}
    for candidate in rest:
        if candidate.slug not in seen:
            merged.append(candidate)
            seen.add(candidate.slug)
    return merged[:limit]


def crop_box(image_bytes: bytes, box: tuple[int, int, int, int], pad: float = 0.2, min_side: int = 320) -> bytes:
    """JPEG crop of a 0-1000 box with some margin, upscaled so its short side is at least `min_side`."""
    from PIL import Image, ImageOps  # Pillow is already a server dependency (media checks).

    with Image.open(io.BytesIO(image_bytes)) as opened:
        image = ImageOps.exif_transpose(opened).convert("RGB")
    width, height = image.size
    ymin, xmin, ymax, xmax = box
    box_w = (xmax - xmin) / 1000 * width
    box_h = (ymax - ymin) / 1000 * height
    left = max(0, int(xmin / 1000 * width - box_w * pad))
    top = max(0, int(ymin / 1000 * height - box_h * pad))
    right = min(width, int(xmax / 1000 * width + box_w * pad))
    bottom = min(height, int(ymax / 1000 * height + box_h * pad))
    crop = image.crop((left, top, max(right, left + 1), max(bottom, top + 1)))
    short = min(crop.size)
    if short < min_side:
        scale = min_side / max(short, 1)
        crop = crop.resize((max(1, round(crop.width * scale)), max(1, round(crop.height * scale))), Image.LANCZOS)
    out = io.BytesIO()
    crop.save(out, format="JPEG", quality=90)
    return out.getvalue()


def identify_with_configured_provider(
    image_bytes: bytes,
    mime_type: str,
    species_catalog: list[SpeciesLabel],
) -> list[OrganismPrediction]:
    provider = settings.identification_provider.strip().lower()
    if provider == "mock":
        # Never invent wildlife labels in the development fallback.
        return []
    if provider != "openai":
        raise IdentificationProviderError("IDENTIFICATION_PROVIDER_NOT_CONFIGURED")
    if not settings.openai_api_key:
        raise IdentificationProviderError("AI_PROVIDER_CONFIG_ERROR")
    if not species_catalog:
        return []

    catalog = _catalog_text(species_catalog)
    allowed_slugs = [item.slug for item in species_catalog]
    allowed = set(allowed_slugs)
    result = _call_openai(
        _DETECT_PROMPT + catalog,
        image_bytes,
        mime_type,
        _organisms_schema(allowed_slugs),
        "marine_organisms",
    )
    try:
        organisms = parse_organisms(result, allowed)
    except (TypeError, KeyError, ValueError) as exc:
        raise IdentificationProviderError("AI_INVALID_RESPONSE") from exc

    limit = max(0, settings.identification_recheck_max)
    targets = [i for i, o in enumerate(organisms) if needs_recheck(o)][:limit]
    if not targets:
        return organisms

    recheck_schema = {
        "type": "object",
        "additionalProperties": False,
        "properties": {"candidates": _candidate_schema(allowed_slugs)},
        "required": ["candidates"],
    }

    def recheck(index: int) -> list[SpeciesPrediction] | None:
        # A failed close-up never fails the job: the first answer still stands.
        try:
            crop = crop_box(image_bytes, organisms[index].box)  # type: ignore[arg-type]
            answer = _call_openai(_RECHECK_PROMPT + catalog, crop, "image/jpeg", recheck_schema, "marine_species_candidates")
            return parse_candidates(answer.get("candidates"), allowed)
        except Exception:  # noqa: BLE001 - logged and ignored by design
            logger.warning("organism recheck failed index=%s", index, exc_info=True)
            return None

    with ThreadPoolExecutor(max_workers=len(targets)) as pool:
        answers = list(pool.map(recheck, targets))
    for index, candidates in zip(targets, answers):
        if candidates:
            old = organisms[index]
            merged = merge_recheck(old.candidates, candidates)
            organisms[index] = OrganismPrediction(box=old.box, group_ko=old.group_ko, count=old.count, candidates=merged)
    # A close-up can turn two boxes into the same species, or give a group its first candidates.
    return parse_organisms(
        {
            "organisms": [
                {
                    "box_2d": list(o.box) if o.box else None,
                    "group_ko": o.group_ko or "",
                    "count": o.count,
                    "candidates": [{"slug": c.slug, "confidence_band": c.confidence_band} for c in o.candidates],
                }
                for o in organisms
            ]
        },
        allowed,
    )

#!/usr/bin/env python3

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

from common import (
    DEFAULT_GEMINI_MODEL,
    build_gemini_image_part,
    clamp_percent,
    extract_json_from_text,
    gemini_generate,
    hex_to_rgb,
    prettify_stem,
    save_json,
)


ALLOWED_TYPES = {"background", "atmosphere", "subject", "accent"}
ALLOWED_SHAPES = {
    "gradient",
    "horizontal_polygons",
    "ripples",
    "soft_clouds",
    "geometric_assembly",
    "faceted_polygons",
    "vertical_polygons",
    "orbs",
}


def brightness(hex_color: str) -> float:
    red, green, blue = hex_to_rgb(hex_color)
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


def saturation_score(hex_color: str) -> float:
    red, green, blue = [channel / 255.0 for channel in hex_to_rgb(hex_color)]
    high = max(red, green, blue)
    low = min(red, green, blue)
    if high == 0:
        return 0.0
    return (high - low) / high


def nearest_palette_color(color: str, palette: list[str]) -> str:
    if color in palette:
        return color
    try:
        target = hex_to_rgb(color)
    except Exception:
        return palette[0]
    return min(
        palette,
        key=lambda candidate: sum((component_a - component_b) ** 2 for component_a, component_b in zip(target, hex_to_rgb(candidate))),
    )


def parse_box(value: Any) -> dict[str, float]:
    if isinstance(value, dict):
        x = value.get("x", value.get("left", 0))
        y = value.get("y", value.get("top", 0))
        w = value.get("w", value.get("width", 100))
        h = value.get("h", value.get("height", 100))
        return {
            "x": clamp_percent(x),
            "y": clamp_percent(y),
            "w": clamp_percent(w),
            "h": clamp_percent(h),
        }
    if isinstance(value, str):
        tokens = {}
        for part in value.split(","):
            if ":" not in part:
                continue
            key, raw_value = part.split(":", 1)
            tokens[key.strip().lower()] = raw_value.strip()
        if {"x", "y"} <= set(tokens):
            return {
                "x": clamp_percent(tokens.get("x", 0)),
                "y": clamp_percent(tokens.get("y", 0)),
                "w": clamp_percent(tokens.get("w", tokens.get("width", 100))),
                "h": clamp_percent(tokens.get("h", tokens.get("height", 100))),
            }
    return {"x": 0.0, "y": 0.0, "w": 100.0, "h": 100.0}


def canonicalize_layer_plan(raw_payload: dict[str, Any], survey: dict[str, Any]) -> dict[str, Any]:
    palette = survey["palette"]
    raw_layers = raw_payload.get("layers") or []
    layers = []
    for index, layer in enumerate(raw_layers):
        layer_type = str(layer.get("type") or "accent").strip().lower()
        if layer_type not in ALLOWED_TYPES:
            layer_type = "accent"
        shape_style = str(layer.get("shapeStyle") or "faceted_polygons").strip().lower()
        if shape_style not in ALLOWED_SHAPES:
            shape_style = "faceted_polygons"
        colors = [
            nearest_palette_color(str(color).strip(), palette)
            for color in (layer.get("colors") or [])
            if str(color).strip()
        ]
        if not colors:
            if layer_type == "background":
                colors = [palette[0], palette[min(1, len(palette) - 1)]]
            elif layer_type == "subject" and survey.get("subjectCandidate", {}).get("colors"):
                colors = [entry["color"] for entry in survey["subjectCandidate"]["colors"][:2]]
            else:
                colors = [palette[min(index, len(palette) - 1)]]
        box = parse_box(layer.get("boundingBox"))
        layers.append(
            {
                "name": str(layer.get("name") or f"Layer {index + 1}").strip() or f"Layer {index + 1}",
                "type": layer_type,
                "boundingBox": box,
                "colors": colors[:4],
                "shapeStyle": shape_style,
                "opacity": round(float(layer.get("opacity", 1.0)), 2),
                "rotationDeg": round(float(layer.get("rotationDeg", 0.0)), 2),
                "notes": str(layer.get("notes") or "").strip(),
            }
        )

    if not layers:
        raise ValueError("Layer plan did not include any layers.")

    background_present = any(layer["type"] == "background" for layer in layers)
    if not background_present:
        layers.insert(
            0,
            {
                "name": "Ground Wash",
                "type": "background",
                "boundingBox": {"x": 0.0, "y": 0.0, "w": 100.0, "h": 100.0},
                "colors": survey["palette"][:2],
                "shapeStyle": "gradient",
                "opacity": 1.0,
                "rotationDeg": 0.0,
                "notes": "Fallback background inserted by the local pipeline.",
            },
        )

    return {
        "mode": "gemini",
        "model": raw_payload.get("model") or DEFAULT_GEMINI_MODEL,
        "title": str(raw_payload.get("title") or prettify_stem(Path(survey["sourceImage"]).stem)).strip(),
        "sceneSummary": str(raw_payload.get("sceneSummary") or "").strip(),
        "layers": layers[:6],
    }


def build_gemini_prompt(survey: dict[str, Any]) -> str:
    return "\n".join(
        [
            "You are the Art Director for a restrained SVG abstraction pipeline.",
            "You are given a source photo plus deterministic survey JSON.",
            "Map semantic scene meaning onto the measured coordinates and palette. Do not trace pixel-perfect outlines.",
            "Return JSON only with this exact shape:",
            "{",
            '  "title": "Short title",',
            '  "sceneSummary": "One short sentence.",',
            '  "layers": [',
            "    {",
            '      "name": "Layer name",',
            '      "type": "background|atmosphere|subject|accent",',
            '      "boundingBox": {"x": 0, "y": 0, "w": 100, "h": 100},',
            '      "colors": ["#112233"],',
            '      "shapeStyle": "gradient|horizontal_polygons|ripples|soft_clouds|geometric_assembly|faceted_polygons|vertical_polygons|orbs",',
            '      "opacity": 0.0,',
            '      "rotationDeg": 0.0,',
            '      "notes": "One sentence about intent."',
            "    }",
            "  ]",
            "}",
            "Rules:",
            "- Use only hex colors from the survey palette.",
            "- Keep layer count between 3 and 6.",
            "- Ensure at least one background layer that covers the full canvas.",
            "- Use horizontal_polygons for water reflections or long horizontal light bands.",
            "- Use ripples only for thin atmospheric or water-surface marks.",
            "- Use geometric_assembly for boats, people, cars, buildings, poles, or any crisp focal subject.",
            "- Bounding boxes are percentages from 0 to 100.",
            "- Favor compositional restraint over literal tracing.",
            "",
            "Survey JSON:",
            str(survey),
        ]
    )


def choose_accent_color(survey: dict[str, Any], excluded: list[str]) -> str:
    palette = [color for color in survey["palette"] if color not in excluded]
    if not palette:
        return survey["palette"][0]
    return max(palette, key=lambda color: (saturation_score(color), brightness(color)))


def fallback_layer_plan(survey: dict[str, Any], error_message: str = "") -> dict[str, Any]:
    top_colors = [entry["color"] for entry in survey["regions"]["top"][:2]] or survey["palette"][:2]
    bottom_colors = [entry["color"] for entry in survey["regions"]["bottom"][:2]] or survey["palette"][:2]
    horizon_y = float(survey["horizon"]["yPercent"])
    subject = survey.get("subjectCandidate") or {}
    subject_colors = [entry["color"] for entry in subject.get("colors", [])] or []
    accent = choose_accent_color(survey, excluded=top_colors[:1] + bottom_colors[:1])

    layers = [
        {
            "name": "Atmospheric Wash",
            "type": "background",
            "boundingBox": {"x": 0.0, "y": 0.0, "w": 100.0, "h": 100.0},
            "colors": top_colors[:2] or survey["palette"][:2],
            "shapeStyle": "gradient",
            "opacity": 1.0,
            "rotationDeg": 0.0,
            "notes": "Global base gradient derived from the dominant upper-half colors.",
        }
    ]

    if 18.0 <= horizon_y <= 82.0:
        layers.append(
            {
                "name": "Surface Plane",
                "type": "atmosphere",
                "boundingBox": {"x": 0.0, "y": horizon_y, "w": 100.0, "h": clamp_percent(100.0 - horizon_y)},
                "colors": bottom_colors[:2] or [survey["palette"][0]],
                "shapeStyle": "horizontal_polygons",
                "opacity": 0.92,
                "rotationDeg": 0.0,
                "notes": "Compressed horizontal polygons for the lower plane.",
            }
        )
        layers.append(
            {
                "name": "Surface Ripples",
                "type": "accent",
                "boundingBox": {"x": 0.0, "y": horizon_y, "w": 100.0, "h": clamp_percent(100.0 - horizon_y)},
                "colors": [bottom_colors[0]],
                "shapeStyle": "ripples",
                "opacity": 0.3,
                "rotationDeg": 0.0,
                "notes": "Thin surface motion marks extracted from the lower-half contrast.",
            }
        )
    else:
        layers.append(
            {
                "name": "Vertical Facets",
                "type": "atmosphere",
                "boundingBox": {"x": 0.0, "y": 0.0, "w": 100.0, "h": 100.0},
                "colors": bottom_colors[:2] or [survey["palette"][-1]],
                "shapeStyle": "vertical_polygons",
                "opacity": 0.78,
                "rotationDeg": 0.0,
                "notes": "Fallback faceted structure when a clear horizon is not detected.",
            }
        )

    if brightness(accent) > 135:
        reflection_x = 35.0
        reflection_w = 30.0
        if subject:
            reflection_x = clamp_percent(float(subject.get("x", 35.0)) - 6.0)
            reflection_w = clamp_percent(float(subject.get("w", 24.0)) + 12.0)
        layers.append(
            {
                "name": "Light Accent",
                "type": "accent",
                "boundingBox": {"x": reflection_x, "y": 0.0, "w": reflection_w, "h": 100.0},
                "colors": [accent],
                "shapeStyle": "horizontal_polygons",
                "opacity": 0.62,
                "rotationDeg": 0.0,
                "notes": "Vertical accent band to preserve reflected or direct highlight energy.",
            }
        )

    if subject and float(subject.get("confidence", 0.0)) >= 0.18:
        layers.append(
            {
                "name": "Primary Subject",
                "type": "subject",
                "boundingBox": {
                    "x": clamp_percent(subject["x"]),
                    "y": clamp_percent(subject["y"]),
                    "w": clamp_percent(subject["w"]),
                    "h": clamp_percent(subject["h"]),
                },
                "colors": subject_colors[:2] or [accent],
                "shapeStyle": "geometric_assembly",
                "opacity": 0.98,
                "rotationDeg": 12.0 if float(subject.get("w", 0)) > float(subject.get("h", 0)) else 0.0,
                "notes": "Crisp assembly around the strongest non-background saliency cluster.",
            }
        )
    else:
        layers.append(
            {
                "name": "Soft Cloud Mass",
                "type": "atmosphere",
                "boundingBox": {"x": 10.0, "y": 4.0, "w": 80.0, "h": clamp_percent(max(20.0, horizon_y))},
                "colors": top_colors[:2] or [survey["palette"][0]],
                "shapeStyle": "soft_clouds",
                "opacity": 0.45,
                "rotationDeg": 0.0,
                "notes": "Fallback atmospheric softness when no clear subject emerges.",
            }
        )

    return {
        "mode": "fallback",
        "model": "",
        "title": prettify_stem(Path(survey["sourceImage"]).stem),
        "sceneSummary": "Local heuristic layer plan used because the remote art director was unavailable.",
        "layers": layers[:6],
        "warnings": [error_message] if error_message else [],
    }


def plan_layers(
    survey: dict[str, Any],
    normalized_image_path: Path,
    model: str = DEFAULT_GEMINI_MODEL,
    allow_remote: bool = True,
) -> dict[str, Any]:
    if not allow_remote:
        return fallback_layer_plan(survey, error_message="Remote art-director stage was skipped.")

    try:
        response = gemini_generate(
            parts=[
                {"text": build_gemini_prompt(survey)},
                build_gemini_image_part(normalized_image_path),
            ],
            model=model,
            temperature=0.2,
            max_output_tokens=4096,
            response_mime_type="application/json",
        )
        payload = extract_json_from_text(response["text"])
        if not isinstance(payload, dict):
            raise ValueError("Gemini art director did not return a JSON object.")
        payload["model"] = response["model"]
        return canonicalize_layer_plan(payload, survey)
    except Exception as error:
        return fallback_layer_plan(survey, error_message=str(error))


def main() -> int:
    parser = argparse.ArgumentParser(description="Turn survey JSON into a semantic art-direction layer plan.")
    parser.add_argument("survey", help="Path to the survey JSON")
    parser.add_argument("--image", required=True, help="Path to the normalized source image")
    parser.add_argument("--output", required=True, help="Where to write the art-director JSON")
    parser.add_argument("--model", default=DEFAULT_GEMINI_MODEL, help="Gemini model to use")
    parser.add_argument("--skip-gemini", action="store_true", help="Force the local fallback planner")
    args = parser.parse_args()

    survey_path = Path(args.survey).expanduser().resolve()
    payload = extract_json_from_text(survey_path.read_text(encoding="utf-8"))
    plan = plan_layers(
        survey=payload,
        normalized_image_path=Path(args.image).expanduser().resolve(),
        model=args.model,
        allow_remote=not args.skip_gemini,
    )
    save_json(Path(args.output).expanduser().resolve(), plan)
    print(args.output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

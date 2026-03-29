#!/usr/bin/env python3

from __future__ import annotations

import argparse
import html
import random
from pathlib import Path
from typing import Any

from common import (
    DEFAULT_GEMINI_MODEL,
    clamp,
    clamp_percent,
    extract_json_from_text,
    extract_svg_from_text,
    gemini_generate,
    hex_to_rgb,
    rgb_to_hex,
    save_json,
    simplify_ratio,
    text_seed,
)


def lighten(hex_color: str, amount: float) -> str:
    red, green, blue = hex_to_rgb(hex_color)
    values = [
        red + (255 - red) * amount,
        green + (255 - green) * amount,
        blue + (255 - blue) * amount,
    ]
    return rgb_to_hex(values)


def darken(hex_color: str, amount: float) -> str:
    red, green, blue = hex_to_rgb(hex_color)
    values = [red * (1 - amount), green * (1 - amount), blue * (1 - amount)]
    return rgb_to_hex(values)


def px_from_percent(value: float, total: float) -> float:
    return round(float(value) * float(total) / 100.0, 2)


def compute_canvas_dimensions(survey: dict[str, Any], long_side: int) -> tuple[int, int]:
    width = int(survey["width"])
    height = int(survey["height"])
    if width >= height:
        canvas_width = long_side
        canvas_height = max(1, int(round(long_side * height / width)))
    else:
        canvas_height = long_side
        canvas_width = max(1, int(round(long_side * width / height)))
    return canvas_width, canvas_height


def compile_render_plan(
    survey: dict[str, Any],
    art_plan: dict[str, Any],
    long_side: int = 960,
) -> dict[str, Any]:
    canvas_width, canvas_height = compute_canvas_dimensions(survey, long_side=long_side)
    layers = []
    for index, layer in enumerate(art_plan["layers"]):
        box = layer["boundingBox"]
        layers.append(
            {
                "name": layer["name"],
                "type": layer["type"],
                "shapeStyle": layer["shapeStyle"],
                "colors": layer["colors"],
                "opacity": float(layer.get("opacity", 1.0)),
                "rotationDeg": float(layer.get("rotationDeg", 0.0)),
                "notes": layer.get("notes", ""),
                "boundingBoxPct": box,
                "boundingBoxPx": {
                    "x": px_from_percent(box["x"], canvas_width),
                    "y": px_from_percent(box["y"], canvas_height),
                    "w": px_from_percent(box["w"], canvas_width),
                    "h": px_from_percent(box["h"], canvas_height),
                },
                "seed": text_seed(f"{survey['sourceImage']}:{index}:{layer['name']}"),
            }
        )

    return {
        "title": art_plan.get("title") or Path(survey["sourceImage"]).stem,
        "sceneSummary": art_plan.get("sceneSummary", ""),
        "sourceImage": survey["sourceImage"],
        "aspectRatio": simplify_ratio(canvas_width, canvas_height),
        "canvas": {"width": canvas_width, "height": canvas_height},
        "palette": survey["palette"],
        "surveyHorizon": survey["horizon"],
        "artDirectorMode": art_plan.get("mode", ""),
        "layers": layers,
    }


def build_layer_prompt(index: int, layer: dict[str, Any]) -> str:
    box = layer["boundingBoxPx"]
    return "\n".join(
        [
            f"LAYER {index + 1}: {layer['name']}",
            f"- type: {layer['type']}",
            f"- shape style: {layer['shapeStyle']}",
            f"- colors: {', '.join(layer['colors'])}",
            f"- opacity: {layer['opacity']}",
            f"- rotationDeg: {layer['rotationDeg']}",
            f"- bounding box px: x={box['x']}, y={box['y']}, w={box['w']}, h={box['h']}",
            f"- notes: {layer['notes'] or 'none'}",
        ]
    )


def build_draftsman_prompt(render_plan: dict[str, Any]) -> str:
    layer_instructions = "\n\n".join(
        build_layer_prompt(index, layer) for index, layer in enumerate(render_plan["layers"])
    )
    return "\n".join(
        [
            "Write raw SVG only. No markdown fences. No explanation.",
            f"Canvas: width={render_plan['canvas']['width']}, height={render_plan['canvas']['height']}.",
            f"ViewBox: 0 0 {render_plan['canvas']['width']} {render_plan['canvas']['height']}.",
            f"Title: {render_plan['title']}",
            f"Scene summary: {render_plan.get('sceneSummary', '') or 'n/a'}",
            f"Palette: {', '.join(render_plan['palette'])}",
            "Allowed SVG primitives: <svg>, <defs>, <g>, <rect>, <ellipse>, <circle>, <polygon>, <path>, <line>, <linearGradient>, <radialGradient>, <stop>, <clipPath>.",
            "Do not embed raster images. Do not use filters, text, script, style tags, foreignObject, or masks.",
            "The composition should be restrained, layered, and abstracted. Respect the shapeStyle instructions instead of tracing the photo.",
            "For geometric_assembly layers, use only rects, ellipses, circles, polygons, and simple straight-edged paths.",
            "For horizontal_polygons layers, build wide stacked polygons or short ribbon paths.",
            "For ripples layers, use many low-opacity lines or shallow paths.",
            "For gradient layers, use clean gradient rects or large simple shapes.",
            "Return one complete SVG document with both opening and closing <svg> tags.",
            "Keep it compact: aim for fewer than 120 total shape elements and fewer than 350 lines.",
            "",
            layer_instructions,
        ]
    )


def render_gradient(layer: dict[str, Any], gradient_id: str) -> tuple[str, str]:
    box = layer["boundingBoxPx"]
    colors = layer["colors"][:2]
    if len(colors) == 1:
        colors.append(lighten(colors[0], 0.24))
    defs = (
        f'<linearGradient id="{gradient_id}" x1="0%" y1="0%" x2="0%" y2="100%">'
        f'<stop offset="0%" stop-color="{html.escape(colors[0])}" />'
        f'<stop offset="100%" stop-color="{html.escape(colors[1])}" />'
        f"</linearGradient>"
    )
    markup = (
        f'<rect x="{box["x"]}" y="{box["y"]}" width="{box["w"]}" height="{box["h"]}" '
        f'fill="url(#{gradient_id})" opacity="{layer["opacity"]}" />'
    )
    return defs, markup


def render_horizontal_polygons(layer: dict[str, Any]) -> str:
    box = layer["boundingBoxPx"]
    rng = random.Random(layer["seed"])
    left = box["x"]
    top = box["y"]
    width = max(1.0, box["w"])
    height = max(1.0, box["h"])
    strip_count = max(10, min(24, int(height / 20)))
    pieces = [f'<g opacity="{layer["opacity"]}">']
    for index in range(strip_count):
        y0 = top + index * height / strip_count
        y1 = top + (index + 1) * height / strip_count
        jitter = height / strip_count * 0.38
        points = [
            (left - rng.uniform(0, width * 0.04), y0 + rng.uniform(-jitter, jitter)),
            (left + width * 0.28 + rng.uniform(-width * 0.04, width * 0.04), y0 + rng.uniform(-jitter, jitter)),
            (left + width * 0.72 + rng.uniform(-width * 0.04, width * 0.04), y1 + rng.uniform(-jitter, jitter)),
            (left + width + rng.uniform(-width * 0.04, width * 0.04), y1 + rng.uniform(-jitter, jitter)),
            (left + width + rng.uniform(-width * 0.04, width * 0.04), y0 + rng.uniform(-jitter, jitter)),
            (left + rng.uniform(0, width * 0.05), y1 + rng.uniform(-jitter, jitter)),
        ]
        fill = layer["colors"][index % len(layer["colors"])]
        pieces.append(
            '<polygon fill="{fill}" points="{points}" />'.format(
                fill=html.escape(fill),
                points=" ".join(f"{round(x, 2)},{round(y, 2)}" for x, y in points),
            )
        )
    pieces.append("</g>")
    return "".join(pieces)


def render_ripples(layer: dict[str, Any]) -> str:
    box = layer["boundingBoxPx"]
    rng = random.Random(layer["seed"])
    pieces = [f'<g opacity="{layer["opacity"]}">']
    line_count = max(14, min(42, int(box["h"] / 12)))
    for index in range(line_count):
        y = box["y"] + (index + 0.5) * box["h"] / line_count
        amplitude = box["h"] * 0.015
        stroke = layer["colors"][index % len(layer["colors"])]
        start = box["x"] + rng.uniform(0, box["w"] * 0.08)
        end = box["x"] + box["w"] - rng.uniform(0, box["w"] * 0.08)
        mid = (start + end) / 2
        path = (
            f"M {round(start, 2)} {round(y, 2)} "
            f"Q {round(mid, 2)} {round(y + rng.uniform(-amplitude, amplitude), 2)} "
            f"{round(end, 2)} {round(y + rng.uniform(-amplitude, amplitude), 2)}"
        )
        pieces.append(
            f'<path d="{path}" fill="none" stroke="{html.escape(stroke)}" '
            f'stroke-width="{round(0.8 + rng.random() * 1.4, 2)}" stroke-linecap="round" />'
        )
    pieces.append("</g>")
    return "".join(pieces)


def render_soft_clouds(layer: dict[str, Any]) -> str:
    box = layer["boundingBoxPx"]
    rng = random.Random(layer["seed"])
    pieces = [f'<g opacity="{layer["opacity"]}">']
    cloud_count = max(6, min(16, int((box["w"] * box["h"]) / 50000) + 6))
    for index in range(cloud_count):
        cx = box["x"] + rng.uniform(box["w"] * 0.08, box["w"] * 0.92)
        cy = box["y"] + rng.uniform(box["h"] * 0.08, box["h"] * 0.9)
        rx = box["w"] * rng.uniform(0.08, 0.22)
        ry = box["h"] * rng.uniform(0.05, 0.12)
        fill = lighten(layer["colors"][index % len(layer["colors"])], rng.uniform(0.04, 0.22))
        pieces.append(
            f'<ellipse cx="{round(cx, 2)}" cy="{round(cy, 2)}" rx="{round(rx, 2)}" '
            f'ry="{round(ry, 2)}" fill="{html.escape(fill)}" />'
        )
    pieces.append("</g>")
    return "".join(pieces)


def render_geometric_assembly(layer: dict[str, Any]) -> str:
    box = layer["boundingBoxPx"]
    cx = box["x"] + box["w"] / 2
    cy = box["y"] + box["h"] / 2
    base = layer["colors"][0]
    accent = layer["colors"][1] if len(layer["colors"]) > 1 else darken(base, 0.18)
    highlight = lighten(base, 0.18)
    rotation = layer.get("rotationDeg", 0.0)
    width = box["w"]
    height = box["h"]
    body_width = width * 0.68
    body_height = height * 0.34
    parts = [
        f'<g opacity="{layer["opacity"]}" transform="translate({round(cx, 2)} {round(cy, 2)}) rotate({round(rotation, 2)}) translate({round(-cx, 2)} {round(-cy, 2)})">',
        f'<ellipse cx="{round(cx, 2)}" cy="{round(cy, 2)}" rx="{round(body_width / 2, 2)}" ry="{round(body_height / 2, 2)}" fill="{html.escape(base)}" />',
        f'<polygon fill="{html.escape(accent)}" points="{round(cx + body_width / 2, 2)},{round(cy, 2)} {round(cx + width * 0.42, 2)},{round(cy - body_height * 0.42, 2)} {round(cx + width * 0.42, 2)},{round(cy + body_height * 0.42, 2)}" />',
        f'<polygon fill="{html.escape(darken(base, 0.26))}" points="{round(cx - body_width / 2, 2)},{round(cy, 2)} {round(cx - width * 0.42, 2)},{round(cy - body_height * 0.28, 2)} {round(cx - width * 0.42, 2)},{round(cy + body_height * 0.28, 2)}" />',
        f'<rect x="{round(cx - width * 0.08, 2)}" y="{round(cy - height * 0.24, 2)}" width="{round(width * 0.16, 2)}" height="{round(height * 0.18, 2)}" fill="{html.escape(highlight)}" />',
        f'<circle cx="{round(cx, 2)}" cy="{round(cy - height * 0.16, 2)}" r="{round(min(width, height) * 0.09, 2)}" fill="{html.escape(accent)}" />',
        "</g>",
    ]
    return "".join(parts)


def render_faceted_polygons(layer: dict[str, Any], vertical: bool = False) -> str:
    box = layer["boundingBoxPx"]
    rng = random.Random(layer["seed"])
    piece_count = max(8, min(22, int((box["w"] + box["h"]) / 60)))
    pieces = [f'<g opacity="{layer["opacity"]}">']
    for index in range(piece_count):
        if vertical:
            x0 = box["x"] + index * box["w"] / piece_count
            x1 = box["x"] + (index + 1) * box["w"] / piece_count
            points = [
                (x0, box["y"] + rng.uniform(0, box["h"] * 0.25)),
                (x1, box["y"]),
                (x1, box["y"] + box["h"]),
                (x0, box["y"] + box["h"] - rng.uniform(0, box["h"] * 0.25)),
            ]
        else:
            points = [
                (box["x"] + rng.uniform(0, box["w"]), box["y"] + rng.uniform(0, box["h"])),
                (box["x"] + rng.uniform(0, box["w"]), box["y"] + rng.uniform(0, box["h"])),
                (box["x"] + rng.uniform(0, box["w"]), box["y"] + rng.uniform(0, box["h"])),
                (box["x"] + rng.uniform(0, box["w"]), box["y"] + rng.uniform(0, box["h"])),
            ]
        fill = layer["colors"][index % len(layer["colors"])]
        pieces.append(
            '<polygon fill="{fill}" points="{points}" />'.format(
                fill=html.escape(fill),
                points=" ".join(f"{round(x, 2)},{round(y, 2)}" for x, y in points),
            )
        )
    pieces.append("</g>")
    return "".join(pieces)


def render_orbs(layer: dict[str, Any]) -> str:
    box = layer["boundingBoxPx"]
    rng = random.Random(layer["seed"])
    pieces = [f'<g opacity="{layer["opacity"]}">']
    orb_count = max(5, min(20, int((box["w"] * box["h"]) / 38000) + 5))
    for index in range(orb_count):
        cx = box["x"] + rng.uniform(box["w"] * 0.05, box["w"] * 0.95)
        cy = box["y"] + rng.uniform(box["h"] * 0.05, box["h"] * 0.95)
        radius = min(box["w"], box["h"]) * rng.uniform(0.03, 0.12)
        fill = lighten(layer["colors"][index % len(layer["colors"])], rng.uniform(0.0, 0.18))
        pieces.append(
            f'<circle cx="{round(cx, 2)}" cy="{round(cy, 2)}" r="{round(radius, 2)}" fill="{html.escape(fill)}" />'
        )
    pieces.append("</g>")
    return "".join(pieces)


def render_layer_markup(layer: dict[str, Any], gradient_id: str) -> tuple[str, str]:
    shape_style = layer["shapeStyle"]
    if shape_style == "gradient":
        return render_gradient(layer, gradient_id)
    if shape_style == "horizontal_polygons":
        return "", render_horizontal_polygons(layer)
    if shape_style == "ripples":
        return "", render_ripples(layer)
    if shape_style == "soft_clouds":
        return "", render_soft_clouds(layer)
    if shape_style == "geometric_assembly":
        return "", render_geometric_assembly(layer)
    if shape_style == "vertical_polygons":
        return "", render_faceted_polygons(layer, vertical=True)
    if shape_style == "orbs":
        return "", render_orbs(layer)
    return "", render_faceted_polygons(layer, vertical=False)


def render_taste_engine_svg(render_plan: dict[str, Any]) -> str:
    width = render_plan["canvas"]["width"]
    height = render_plan["canvas"]["height"]
    defs: list[str] = []
    layers_markup: list[str] = []

    for index, layer in enumerate(render_plan["layers"]):
        gradient_id = f"grad-{index}"
        defs_markup, markup = render_layer_markup(layer, gradient_id)
        if defs_markup:
            defs.append(defs_markup)
        layers_markup.append(f'<g id="layer-{index}-{html.escape(layer["name"].lower().replace(" ", "-"))}">{markup}</g>')

    defs_block = f"<defs>{''.join(defs)}</defs>" if defs else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        f'viewBox="0 0 {width} {height}" role="img" aria-label="{html.escape(render_plan["title"])}">'
        f"{defs_block}"
        f"{''.join(layers_markup)}"
        "</svg>"
    )


def render_with_draftsman(
    render_plan: dict[str, Any],
    model: str = DEFAULT_GEMINI_MODEL,
) -> dict[str, Any]:
    prompt = build_draftsman_prompt(render_plan)
    retry_note = ""

    for attempt in range(2):
        response = gemini_generate(
            parts=[{"text": "\n\n".join(part for part in [prompt, retry_note] if part)}],
            model=model,
            temperature=0.28 if attempt == 0 else 0.18,
            max_output_tokens=14336,
            response_mime_type="text/plain",
        )
        try:
            svg = extract_svg_from_text(response["text"])
            return {
                "model": response["model"],
                "source": response["source"],
                "svg": svg,
            }
        except ValueError:
            if "<rect" in response["text"] or "<g" in response["text"] or "<path" in response["text"]:
                wrapped_svg = (
                    f'<svg width="{render_plan["canvas"]["width"]}" height="{render_plan["canvas"]["height"]}" '
                    f'viewBox="0 0 {render_plan["canvas"]["width"]} {render_plan["canvas"]["height"]}" '
                    f'xmlns="http://www.w3.org/2000/svg">\n{response["text"].strip()}\n</svg>'
                )
                return {
                    "model": response["model"],
                    "source": response["source"],
                    "svg": wrapped_svg,
                }
            retry_note = (
                "Your previous answer was invalid because it did not include one complete SVG document. "
                "Return exactly one compact SVG document with opening and closing <svg> tags and no commentary."
            )

    raise ValueError("Could not find a complete <svg> document in the response.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Compile a render plan and generate SVG outputs.")
    parser.add_argument("survey", help="Path to the survey JSON")
    parser.add_argument("art_plan", help="Path to the art-director JSON")
    parser.add_argument("--output-plan", required=True, help="Where to write the compiled render-plan JSON")
    parser.add_argument("--output-svg", required=True, help="Where to write the deterministic SVG")
    parser.add_argument("--long-side", type=int, default=960, help="Longest side of the output canvas")
    parser.add_argument("--model", default=DEFAULT_GEMINI_MODEL, help="Gemini model for draftsman runs")
    parser.add_argument("--draftsman-svg", help="Optional path for the Gemini-written SVG")
    parser.add_argument("--draftsman-meta", help="Optional metadata path for the Gemini-written SVG")
    args = parser.parse_args()

    survey = extract_json_from_text(Path(args.survey).read_text(encoding="utf-8"))
    art_plan = extract_json_from_text(Path(args.art_plan).read_text(encoding="utf-8"))
    render_plan = compile_render_plan(survey, art_plan, long_side=args.long_side)
    save_json(Path(args.output_plan).expanduser().resolve(), render_plan)
    Path(args.output_svg).expanduser().resolve().write_text(render_taste_engine_svg(render_plan), encoding="utf-8")

    if args.draftsman_svg:
        draftsman = render_with_draftsman(render_plan, model=args.model)
        Path(args.draftsman_svg).expanduser().resolve().write_text(draftsman["svg"], encoding="utf-8")
        if args.draftsman_meta:
            save_json(
                Path(args.draftsman_meta).expanduser().resolve(),
                {
                    "model": draftsman["model"],
                    "source": draftsman["source"],
                    "promptPreview": build_draftsman_prompt(render_plan)[:4000],
                },
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

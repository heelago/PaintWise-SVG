#!/usr/bin/env python3

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageFilter

from common import clamp, clamp_percent, ensure_dir, prepare_image_asset, rgb_to_hex, save_json, simplify_ratio, text_seed


def resize_image(image: Image.Image, max_side: int) -> Image.Image:
    if max(image.size) <= max_side:
        return image.copy()
    scale = max_side / max(image.size)
    new_size = (max(1, int(round(image.width * scale))), max(1, int(round(image.height * scale))))
    return image.resize(new_size, Image.Resampling.LANCZOS)


def initialize_centroids(pixels: np.ndarray, cluster_count: int, rng: np.random.Generator) -> np.ndarray:
    centroids = [pixels[rng.integers(0, len(pixels))]]
    while len(centroids) < cluster_count:
        existing = np.stack(centroids)
        distances = np.min(np.sum((pixels[:, None, :] - existing[None, :, :]) ** 2, axis=2), axis=1)
        total = float(np.sum(distances))
        if total <= 0:
            centroids.append(pixels[rng.integers(0, len(pixels))])
            continue
        probabilities = distances / total
        selected_index = int(rng.choice(len(pixels), p=probabilities))
        centroids.append(pixels[selected_index])
    return np.stack(centroids)


def kmeans_palette(image: Image.Image, cluster_count: int, seed: int) -> tuple[list[str], np.ndarray, list[dict[str, Any]]]:
    analysis_image = resize_image(image, max_side=240)
    pixels = np.asarray(analysis_image, dtype=np.float32).reshape(-1, 3)
    rng = np.random.default_rng(seed)
    if len(pixels) > 32000:
        sample_indices = rng.choice(len(pixels), size=32000, replace=False)
        sample = pixels[sample_indices]
    else:
        sample = pixels

    centroids = initialize_centroids(sample, cluster_count, rng)

    for _ in range(18):
        distances = np.sum((sample[:, None, :] - centroids[None, :, :]) ** 2, axis=2)
        labels = np.argmin(distances, axis=1)
        next_centroids = []
        for cluster_index in range(cluster_count):
            members = sample[labels == cluster_index]
            if len(members) == 0:
                next_centroids.append(sample[rng.integers(0, len(sample))])
                continue
            next_centroids.append(np.mean(members, axis=0))
        updated = np.stack(next_centroids)
        if np.allclose(updated, centroids, atol=0.8):
            centroids = updated
            break
        centroids = updated

    full_distances = np.sum((pixels[:, None, :] - centroids[None, :, :]) ** 2, axis=2)
    full_labels = np.argmin(full_distances, axis=1)
    counts = np.bincount(full_labels, minlength=cluster_count)
    order = np.argsort(-counts)
    ordered_centroids = centroids[order]

    remap = np.empty(cluster_count, dtype=np.int32)
    for mapped_index, original_index in enumerate(order):
        remap[original_index] = mapped_index
    ordered_labels = remap[full_labels].reshape(analysis_image.height, analysis_image.width)
    palette = [rgb_to_hex(color) for color in ordered_centroids]
    total_pixels = float(len(pixels))
    palette_stats = [
        {
            "color": palette[index],
            "share": round(float(counts[order[index]]) / total_pixels, 4),
        }
        for index in range(cluster_count)
    ]
    return palette, ordered_labels, palette_stats


def dominant_colors(indices: np.ndarray, palette: list[str], limit: int = 3) -> list[dict[str, Any]]:
    if indices.size == 0:
        return []
    counts = np.bincount(indices.reshape(-1), minlength=len(palette))
    order = np.argsort(-counts)
    total = float(np.sum(counts)) or 1.0
    results = []
    for index in order[:limit]:
        if counts[index] == 0:
            continue
        results.append(
            {
                "color": palette[index],
                "share": round(float(counts[index]) / total, 4),
            }
        )
    return results


def build_grid(label_map: np.ndarray, palette: list[str], columns: int, rows: int) -> list[dict[str, Any]]:
    cells = []
    height, width = label_map.shape
    for row in range(rows):
        y_start = int(round(row * height / rows))
        y_end = int(round((row + 1) * height / rows))
        for column in range(columns):
            x_start = int(round(column * width / columns))
            x_end = int(round((column + 1) * width / columns))
            cell = label_map[y_start:y_end, x_start:x_end]
            if cell.size == 0:
                color_index = 0
            else:
                counts = np.bincount(cell.reshape(-1), minlength=len(palette))
                color_index = int(np.argmax(counts))
            cells.append(
                {
                    "x": column,
                    "y": row,
                    "xPct": clamp_percent(column * 100 / columns),
                    "yPct": clamp_percent(row * 100 / rows),
                    "wPct": clamp_percent(100 / columns),
                    "hPct": clamp_percent(100 / rows),
                    "color": palette[color_index],
                }
            )
    return cells


def detect_horizon(image: Image.Image) -> dict[str, Any]:
    blurred = resize_image(image, max_side=280).convert("L").filter(ImageFilter.GaussianBlur(radius=2))
    gray = np.asarray(blurred, dtype=np.float32) / 255.0
    row_gradient = np.abs(np.diff(gray, axis=0)).mean(axis=1)
    if row_gradient.size == 0:
        return {"yPercent": 50.0, "confidence": 0.0}

    kernel = np.ones(9, dtype=np.float32) / 9.0
    smoothed = np.convolve(row_gradient, kernel, mode="same")
    start = int(len(smoothed) * 0.15)
    end = max(start + 1, int(len(smoothed) * 0.85))
    horizon_index = int(np.argmax(smoothed[start:end]) + start)
    baseline = float(np.mean(smoothed[start:end])) or 1e-6
    peak = float(smoothed[horizon_index])
    confidence = clamp((peak - baseline) / (baseline * 3.5), 0.0, 1.0)
    y_percent = clamp_percent((horizon_index / max(1, gray.shape[0] - 1)) * 100)
    return {"yPercent": y_percent, "confidence": round(confidence, 3)}


def find_components(mask: np.ndarray, saliency: np.ndarray) -> list[dict[str, Any]]:
    height, width = mask.shape
    visited = np.zeros_like(mask, dtype=bool)
    components: list[dict[str, Any]] = []

    for y in range(height):
        for x in range(width):
            if not mask[y, x] or visited[y, x]:
                continue
            stack = [(x, y)]
            visited[y, x] = True
            points = []
            total_saliency = 0.0

            while stack:
                current_x, current_y = stack.pop()
                points.append((current_x, current_y))
                total_saliency += float(saliency[current_y, current_x])

                for neighbor_x, neighbor_y in (
                    (current_x - 1, current_y),
                    (current_x + 1, current_y),
                    (current_x, current_y - 1),
                    (current_x, current_y + 1),
                ):
                    if neighbor_x < 0 or neighbor_y < 0 or neighbor_x >= width or neighbor_y >= height:
                        continue
                    if visited[neighbor_y, neighbor_x] or not mask[neighbor_y, neighbor_x]:
                        continue
                    visited[neighbor_y, neighbor_x] = True
                    stack.append((neighbor_x, neighbor_y))

            xs = [point[0] for point in points]
            ys = [point[1] for point in points]
            touches_border = min(xs) == 0 or min(ys) == 0 or max(xs) == width - 1 or max(ys) == height - 1
            components.append(
                {
                    "x0": min(xs),
                    "y0": min(ys),
                    "x1": max(xs),
                    "y1": max(ys),
                    "area": len(points),
                    "meanSaliency": total_saliency / max(1, len(points)),
                    "touchesBorder": touches_border,
                }
            )

    return components


def detect_subject_candidate(image: Image.Image, label_map: np.ndarray, palette: list[str]) -> dict[str, Any] | None:
    analysis_image = resize_image(image, max_side=120)
    rgb = np.asarray(analysis_image, dtype=np.float32)
    blurred = np.asarray(analysis_image.filter(ImageFilter.GaussianBlur(radius=7)), dtype=np.float32)
    diff = np.linalg.norm(rgb - blurred, axis=2)
    gray = np.asarray(analysis_image.convert("L"), dtype=np.float32) / 255.0
    grad_y, grad_x = np.gradient(gray)
    edge = np.sqrt(grad_x**2 + grad_y**2)
    diff = (diff - diff.min()) / (diff.max() - diff.min() + 1e-6)
    edge = (edge - edge.min()) / (edge.max() - edge.min() + 1e-6)
    saliency = 0.58 * diff + 0.42 * edge
    threshold = float(np.quantile(saliency, 0.89))
    mask = saliency >= threshold
    components = find_components(mask, saliency)
    if not components:
        return None

    total_pixels = analysis_image.width * analysis_image.height
    best_component = None
    best_score = -1.0
    for component in components:
        area_ratio = component["area"] / max(1, total_pixels)
        if area_ratio < 0.003 or area_ratio > 0.45:
            continue
        center_x = (component["x0"] + component["x1"]) / 2 / max(1, analysis_image.width - 1)
        center_y = (component["y0"] + component["y1"]) / 2 / max(1, analysis_image.height - 1)
        center_bias = 1.0 - min(1.0, abs(center_x - 0.5) * 1.3 + abs(center_y - 0.58) * 0.9)
        border_penalty = 0.82 if component["touchesBorder"] else 1.0
        score = component["meanSaliency"] * (area_ratio ** 0.45) * max(0.12, center_bias) * border_penalty
        if score > best_score:
            best_score = score
            best_component = component

    if not best_component:
        return None

    scale_x = label_map.shape[1] / analysis_image.width
    scale_y = label_map.shape[0] / analysis_image.height
    x0 = int(max(0, np.floor(best_component["x0"] * scale_x)))
    y0 = int(max(0, np.floor(best_component["y0"] * scale_y)))
    x1 = int(min(label_map.shape[1], np.ceil((best_component["x1"] + 1) * scale_x)))
    y1 = int(min(label_map.shape[0], np.ceil((best_component["y1"] + 1) * scale_y)))
    region = label_map[y0:y1, x0:x1]

    return {
        "x": clamp_percent(best_component["x0"] * 100 / analysis_image.width),
        "y": clamp_percent(best_component["y0"] * 100 / analysis_image.height),
        "w": clamp_percent((best_component["x1"] - best_component["x0"] + 1) * 100 / analysis_image.width),
        "h": clamp_percent((best_component["y1"] - best_component["y0"] + 1) * 100 / analysis_image.height),
        "confidence": round(clamp(best_score * 3.5, 0.0, 1.0), 3),
        "colors": dominant_colors(region, palette, limit=3),
    }


def build_row_bands(label_map: np.ndarray, palette: list[str]) -> list[dict[str, Any]]:
    row_indices = []
    for row in range(label_map.shape[0]):
        counts = np.bincount(label_map[row], minlength=len(palette))
        row_indices.append(int(np.argmax(counts)))

    bands = []
    start = 0
    current = row_indices[0]
    for row, color_index in enumerate(row_indices[1:], start=1):
        if color_index == current:
            continue
        bands.append((start, row, current))
        start = row
        current = color_index
    bands.append((start, len(row_indices), current))

    results = []
    height = label_map.shape[0]
    for start, end, color_index in bands:
        results.append(
            {
                "yStartPct": clamp_percent(start * 100 / height),
                "yEndPct": clamp_percent(end * 100 / height),
                "color": palette[color_index],
            }
        )
    return results


def analyze_image(
    source_path: Path,
    working_dir: Path,
    palette_size: int = 7,
    grid_columns: int = 12,
    grid_rows: int = 12,
) -> tuple[dict[str, Any], dict[str, Any]]:
    asset = prepare_image_asset(source_path, working_dir)
    image = asset["image"]
    seed = text_seed(str(source_path))

    palette, label_map, palette_stats = kmeans_palette(image, cluster_count=palette_size, seed=seed)
    horizon = detect_horizon(image)
    subject_candidate = detect_subject_candidate(image, label_map, palette)
    midpoint = label_map.shape[0] // 2

    survey = {
        "sourceImage": asset["sourcePath"],
        "normalizedImage": asset["normalizedRelativePath"],
        "width": asset["width"],
        "height": asset["height"],
        "aspectRatio": simplify_ratio(asset["width"], asset["height"]),
        "palette": palette,
        "paletteStats": palette_stats,
        "horizonY": f"{horizon['yPercent']}%",
        "horizon": horizon,
        "grid": {
            "cols": grid_columns,
            "rows": grid_rows,
            "cells": build_grid(label_map, palette, columns=grid_columns, rows=grid_rows),
        },
        "bands": build_row_bands(label_map, palette),
        "regions": {
            "top": dominant_colors(label_map[:midpoint], palette),
            "bottom": dominant_colors(label_map[midpoint:], palette),
            "center": dominant_colors(label_map[midpoint // 2 : midpoint + midpoint // 2], palette),
        },
        "subjectCandidate": subject_candidate,
    }

    return survey, asset


def main() -> int:
    parser = argparse.ArgumentParser(description="Analyze one image into survey JSON for the algorithmic painter pipeline.")
    parser.add_argument("image", help="Path to the source image")
    parser.add_argument("--output", required=True, help="Where to write the survey JSON")
    parser.add_argument("--palette-size", type=int, default=7, help="Number of quantized palette colors")
    parser.add_argument("--grid-cols", type=int, default=12, help="Grid column count")
    parser.add_argument("--grid-rows", type=int, default=12, help="Grid row count")
    args = parser.parse_args()

    output_path = Path(args.output).expanduser().resolve()
    working_dir = ensure_dir(output_path.parent)
    survey, _asset = analyze_image(
        Path(args.image),
        working_dir=working_dir,
        palette_size=args.palette_size,
        grid_columns=args.grid_cols,
        grid_rows=args.grid_rows,
    )
    save_json(output_path, survey)
    print(output_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

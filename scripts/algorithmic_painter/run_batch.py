#!/usr/bin/env python3

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
from typing import Any

from art_director import plan_layers
from common import DEFAULT_GEMINI_MODEL, ROOT, SUPPORTED_EXTENSIONS, ensure_dir, relative_to_root, save_json, slugify
from renderers import build_draftsman_prompt, compile_render_plan, render_taste_engine_svg, render_with_draftsman
from surveyor import analyze_image


DEFAULT_INPUT_DIR = Path("/Users/heelagoren/Downloads/paintwise/test-images")


def discover_images(input_dir: Path) -> list[Path]:
    images = []
    for path in sorted(input_dir.iterdir()):
        if path.is_file() and path.suffix.lower() in SUPPORTED_EXTENSIONS:
            images.append(path.resolve())
    return images


def build_summary_markdown(run_dir: Path, rows: list[dict[str, Any]]) -> str:
    lines = [
        "# Algorithmic Painter Batch Run",
        "",
        f"- Run directory: `{run_dir}`",
        f"- Image count: `{len(rows)}`",
        "",
        "| Image | Art Director | Draftsman | Folder |",
        "| --- | --- | --- | --- |",
    ]
    for row in rows:
        lines.append(
            f"| {row['image']} | {row['artDirectorMode']} | {row['draftsmanStatus']} | `{row['folder']}` |"
        )
    lines.append("")
    return "\n".join(lines)


def build_gallery_html(run_dir: Path, rows: list[dict[str, Any]]) -> str:
    cards = []
    for row in rows:
        draftsman_panel = ""
        if row.get("draftsmanSvg"):
            draftsman_panel = (
                f'<div class="panel"><h3>Draftsman Gemini</h3><img src="{row["draftsmanSvg"]}" alt="Draftsman SVG" /></div>'
            )
        cards.append(
            f"""
            <section class="card">
              <h2>{row["image"]}</h2>
              <p>Art director: <strong>{row["artDirectorMode"]}</strong> | Draftsman: <strong>{row["draftsmanStatus"]}</strong></p>
              <div class="grid">
                <div class="panel"><h3>Normalized Source</h3><img src="{row["normalizedImage"]}" alt="Source image" /></div>
                <div class="panel"><h3>Taste Engine</h3><img src="{row["tasteSvg"]}" alt="Taste engine SVG" /></div>
                {draftsman_panel}
              </div>
            </section>
            """
        )
    return f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Algorithmic Painter Results</title>
    <style>
      body {{
        font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        margin: 0;
        padding: 32px;
        background: #f2efe9;
        color: #1d1a17;
      }}
      h1 {{
        margin-top: 0;
      }}
      .card {{
        background: rgba(255, 255, 255, 0.9);
        border: 1px solid rgba(0, 0, 0, 0.08);
        border-radius: 20px;
        padding: 20px;
        margin-bottom: 24px;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.08);
      }}
      .grid {{
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
        gap: 18px;
      }}
      .panel {{
        background: #fcfbf8;
        border-radius: 16px;
        padding: 12px;
        border: 1px solid rgba(0, 0, 0, 0.07);
      }}
      img {{
        display: block;
        width: 100%;
        height: auto;
        border-radius: 12px;
        background: white;
      }}
    </style>
  </head>
  <body>
    <h1>Algorithmic Painter Results</h1>
    <p>Standalone experiment run generated from <code>{run_dir}</code>.</p>
    {''.join(cards)}
  </body>
</html>
"""


def run_batch(
    input_dir: Path,
    output_root: Path,
    palette_size: int,
    grid_size: int,
    long_side: int,
    model: str,
    skip_gemini: bool,
) -> Path:
    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    run_dir = ensure_dir(output_root / f"algorithmic-painter-output-{timestamp}")
    image_paths = discover_images(input_dir)
    if not image_paths:
        raise RuntimeError(f"No supported images found in {input_dir}")

    summary_rows = []
    for image_path in image_paths:
        slug = slugify(image_path.stem)
        image_dir = ensure_dir(run_dir / slug)
        survey, asset = analyze_image(
            image_path,
            working_dir=image_dir,
            palette_size=palette_size,
            grid_columns=grid_size,
            grid_rows=grid_size,
        )
        survey_path = image_dir / "01-surveyor.json"
        save_json(survey_path, survey)

        art_plan = plan_layers(
            survey=survey,
            normalized_image_path=Path(asset["normalizedPath"]),
            model=model,
            allow_remote=not skip_gemini,
        )
        art_plan_path = image_dir / "02-art-director.json"
        save_json(art_plan_path, art_plan)

        render_plan = compile_render_plan(survey, art_plan, long_side=long_side)
        render_plan_path = image_dir / "03-render-plan.json"
        save_json(render_plan_path, render_plan)

        taste_svg_path = image_dir / "taste-engine.svg"
        taste_svg_path.write_text(render_taste_engine_svg(render_plan), encoding="utf-8")

        draftsman_status = "skipped"
        draftsman_svg_relative = ""
        draftsman_meta_path = image_dir / "draftsman-meta.json"
        draftsman_prompt_path = image_dir / "draftsman-prompt.txt"
        draftsman_prompt_path.write_text(build_draftsman_prompt(render_plan), encoding="utf-8")

        if not skip_gemini:
            try:
                draftsman = render_with_draftsman(render_plan, model=model)
                draftsman_svg_path = image_dir / "draftsman-gemini.svg"
                draftsman_svg_path.write_text(draftsman["svg"], encoding="utf-8")
                save_json(
                    draftsman_meta_path,
                    {
                        "model": draftsman["model"],
                        "source": draftsman["source"],
                    },
                )
                draftsman_status = f"ok ({draftsman['model']})"
                draftsman_svg_relative = relative_to_root(draftsman_svg_path)
            except Exception as error:
                save_json(image_dir / "draftsman-error.json", {"error": str(error)})
                draftsman_status = "error"

        summary_rows.append(
            {
                "image": image_path.name,
                "artDirectorMode": art_plan.get("mode", "unknown"),
                "draftsmanStatus": draftsman_status,
                "folder": relative_to_root(image_dir),
                "normalizedImage": f"{slug}/source-normalized.png",
                "tasteSvg": f"{slug}/taste-engine.svg",
                "draftsmanSvg": f"{slug}/draftsman-gemini.svg" if draftsman_svg_relative else "",
            }
        )

    save_json(run_dir / "summary.json", {"rows": summary_rows})
    (run_dir / "summary.md").write_text(build_summary_markdown(run_dir, summary_rows), encoding="utf-8")
    (run_dir / "index.html").write_text(build_gallery_html(run_dir, summary_rows), encoding="utf-8")
    return run_dir


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the isolated algorithmic painter pipeline over a directory of images.")
    parser.add_argument(
        "--input-dir",
        default=str(DEFAULT_INPUT_DIR),
        help="Directory containing source images",
    )
    parser.add_argument(
        "--output-root",
        default=str(ROOT),
        help="Root directory where the new batch folder will be created",
    )
    parser.add_argument("--palette-size", type=int, default=7, help="Number of palette colors for the survey stage")
    parser.add_argument("--grid-size", type=int, default=12, help="Grid size for both rows and columns")
    parser.add_argument("--long-side", type=int, default=960, help="Longest side of the generated SVG canvas")
    parser.add_argument("--model", default=DEFAULT_GEMINI_MODEL, help="Gemini model for optional remote stages")
    parser.add_argument("--skip-gemini", action="store_true", help="Run only local deterministic stages")
    args = parser.parse_args()

    run_dir = run_batch(
        input_dir=Path(args.input_dir).expanduser().resolve(),
        output_root=Path(args.output_root).expanduser().resolve(),
        palette_size=args.palette_size,
        grid_size=args.grid_size,
        long_side=args.long_side,
        model=args.model,
        skip_gemini=args.skip_gemini,
    )
    print(run_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

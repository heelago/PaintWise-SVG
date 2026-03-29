#!/usr/bin/env python3

import argparse
import base64
import json
import mimetypes
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
PRESET_DIR = ROOT / "prompt-presets"
DEFAULT_SERVER_URL = "http://127.0.0.1:4173"


def main() -> int:
    args = parse_args()
    image_path = Path(args.image).expanduser().resolve()
    if not image_path.exists():
        print(f"Image not found: {image_path}", file=sys.stderr)
        return 1

    presets = load_presets()
    if not presets:
        print("No prompt presets found.", file=sys.stderr)
        return 1

    selected_presets = resolve_selected_presets(presets, args.presets)
    if not selected_presets:
        print("No matching presets selected.", file=sys.stderr)
        return 1

    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    run_dir = Path(args.output_dir or ROOT / "batch-runs").expanduser().resolve() / (
        f"{timestamp}-{slugify(image_path.stem)}"
    )
    run_dir.mkdir(parents=True, exist_ok=True)

    started_server = False
    server_process = None
    server_log_path = run_dir / "server.log"
    server_url = args.server_url or DEFAULT_SERVER_URL

    try:
        if args.reuse_server:
            health = get_health(server_url)
            if health is None:
                print(
                    f"Server is not reachable at {server_url}.",
                    file=sys.stderr,
                )
                return 1
        else:
            port = args.port or find_free_port()
            server_url = f"http://127.0.0.1:{port}"
            server_log = server_log_path.open("w", encoding="utf-8")
            env = os.environ.copy()
            env["PORT"] = str(port)
            server_process = subprocess.Popen(
                ["node", "server.js"],
                cwd=str(ROOT),
                stdout=server_log,
                stderr=subprocess.STDOUT,
                text=True,
                env=env,
            )
            started_server = True
            health = wait_for_health(server_url, timeout_seconds=args.server_timeout)

        if health is None:
            print("Paintscape server did not become ready.", file=sys.stderr)
            return 1

        if not health.get("configured"):
            print(
                "Server is reachable but GEMINI_API_KEY is not configured for it.",
                file=sys.stderr,
            )
            return 1

        mime_type = detect_mime_type(image_path)
        width, height = detect_dimensions(image_path)
        data_url = build_data_url(image_path, mime_type)

        summary_rows = []
        for preset in selected_presets:
            preset_dir = run_dir / preset["version"]
            preset_dir.mkdir(parents=True, exist_ok=True)

            request_id = f"batch-{preset['version']}-{int(time.time() * 1000)}"
            payload = {
                "filename": image_path.name,
                "mimeType": mime_type,
                "dataUrl": data_url,
                "width": width,
                "height": height,
                "requestId": request_id,
                "requestMode": "upload",
                "colorAnalysis": None,
                "promptPreset": preset["version"],
            }

            result = run_preset_request(server_url, payload)
            if result["ok"]:
                body = result["body"]
                json_path = preset_dir / "result.json"
                svg_path = preset_dir / "study.svg"
                json_path.write_text(
                    json.dumps(body, indent=2, ensure_ascii=False) + "\n",
                    encoding="utf-8",
                )
                svg_path.write_text(build_svg_document(body), encoding="utf-8")
                summary_rows.append(
                    {
                        "preset": preset["version"],
                        "label": preset["label"],
                        "status": "ok",
                        "painter_ready": bool(body.get("pipeline", {}).get("painterReady")),
                        "layers": len(body.get("layers") or []),
                        "title": body.get("title") or "",
                        "json": str(json_path),
                        "svg": str(svg_path),
                    }
                )
            else:
                error_path = preset_dir / "error.json"
                error_path.write_text(
                    json.dumps(result, indent=2, ensure_ascii=False) + "\n",
                    encoding="utf-8",
                )
                summary_rows.append(
                    {
                        "preset": preset["version"],
                        "label": preset["label"],
                        "status": f"error {result['status']}",
                        "painter_ready": False,
                        "layers": 0,
                        "title": result.get("error") or "",
                        "json": str(error_path),
                        "svg": "",
                    }
                )

        write_summary(run_dir, image_path, server_url, selected_presets, summary_rows)
        print_summary(run_dir, summary_rows)
        return 0
    finally:
        if started_server and server_process and not args.keep_server:
            shutdown_process(server_process)


def parse_args():
    parser = argparse.ArgumentParser(
        description=(
            "Run several Paintscape prompt presets against one image without using the UI. "
            "By default this isolates prompt effects by sending colorAnalysis=null."
        )
    )
    parser.add_argument("image", help="Path to the source image")
    parser.add_argument(
        "--presets",
        nargs="*",
        default=[],
        help="Preset ids to run. Defaults to every preset in prompt-presets.",
    )
    parser.add_argument(
        "--output-dir",
        default=str(ROOT / "batch-runs"),
        help="Directory where run artifacts will be written",
    )
    parser.add_argument(
        "--reuse-server",
        action="store_true",
        help="Reuse an already-running Paintscape server instead of starting a fresh one",
    )
    parser.add_argument(
        "--keep-server",
        action="store_true",
        help="Leave the spawned server running after the batch finishes",
    )
    parser.add_argument(
        "--server-timeout",
        type=int,
        default=20,
        help="Seconds to wait for a spawned server to become healthy",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=0,
        help="Explicit port for the fresh spawned server. Defaults to a random free port.",
    )
    parser.add_argument(
        "--server-url",
        default="",
        help="Server URL to use with --reuse-server. Defaults to http://127.0.0.1:4173.",
    )
    return parser.parse_args()


def load_presets():
    presets = []
    for filename in sorted(PRESET_DIR.glob("*.json")):
        payload = json.loads(filename.read_text(encoding="utf-8"))
        presets.append(
            {
                "version": clean_text(payload.get("version")) or filename.stem,
                "label": clean_text(payload.get("label")) or filename.stem,
                "family": clean_text(payload.get("family")),
                "file": filename,
            }
        )
    return presets


def resolve_selected_presets(presets, requested):
    if not requested:
        return presets

    selected = []
    lookup = {}
    for preset in presets:
        for key in [preset["version"], preset["label"], preset["file"].stem]:
            if key:
                lookup[key.lower()] = preset

    for query in requested:
        preset = lookup.get(query.lower())
        if not preset:
            raise SystemExit(f'Unknown preset "{query}".')
        if preset not in selected:
            selected.append(preset)

    return selected


def get_health(server_url):
    try:
        with urllib.request.urlopen(
            f"{server_url.rstrip('/')}/api/health", timeout=2
        ) as response:
            return json.loads(response.read().decode("utf-8"))
    except Exception:
        return None


def wait_for_health(server_url, timeout_seconds):
    started = time.time()
    while time.time() - started < timeout_seconds:
        health = get_health(server_url)
        if health and health.get("ok"):
            return health
        time.sleep(0.5)
    return None


def find_free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        sock.listen(1)
        return sock.getsockname()[1]


def run_preset_request(server_url, payload):
    request = urllib.request.Request(
        f"{server_url.rstrip('/')}/api/deconstruct",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "Cache-Control": "no-store"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=600) as response:
            return {
                "ok": True,
                "status": response.status,
                "body": json.loads(response.read().decode("utf-8")),
            }
    except urllib.error.HTTPError as error:
        body_text = error.read().decode("utf-8", errors="replace")
        try:
            body = json.loads(body_text)
        except json.JSONDecodeError:
            body = {"error": body_text}
        return {
            "ok": False,
            "status": error.code,
            "error": body.get("error") or "Request failed.",
            "body": body,
        }
    except Exception as error:
        return {
            "ok": False,
            "status": 0,
            "error": str(error),
            "body": {},
        }


def detect_mime_type(image_path):
    mime_type, _ = mimetypes.guess_type(str(image_path))
    return mime_type or {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
    }.get(image_path.suffix.lower(), "application/octet-stream")


def build_data_url(image_path, mime_type):
    encoded = base64.b64encode(image_path.read_bytes()).decode("ascii")
    return f"data:{mime_type};base64,{encoded}"


def detect_dimensions(image_path):
    try:
        completed = subprocess.run(
            ["sips", "-g", "pixelWidth", "-g", "pixelHeight", str(image_path)],
            check=True,
            capture_output=True,
            text=True,
        )
    except Exception:
        return 0, 0

    width = 0
    height = 0
    for line in completed.stdout.splitlines():
        if "pixelWidth:" in line:
            width = int(line.split(":", 1)[1].strip())
        elif "pixelHeight:" in line:
            height = int(line.split(":", 1)[1].strip())
    return width, height


def build_svg_document(payload):
    canvas = payload.get("canvas") or {}
    width = int(canvas.get("width") or 1000)
    height = int(canvas.get("height") or 1000)
    background = canvas.get("background") or "#ffffff"
    defs = canvas.get("defs") or ""
    layer_markup = []
    for layer in sorted(payload.get("layers") or [], key=lambda item: item.get("order") or 0):
        markup = layer.get("markup") or ""
        if not markup:
            continue
        opacity = layer.get("opacity")
        blend = layer.get("blend") or "normal"
        attrs = []
        if isinstance(opacity, (int, float)):
            attrs.append(f'opacity="{opacity}"')
        if blend:
            attrs.append(f'style="mix-blend-mode: {blend}"')
        attr_text = f" {' '.join(attrs)}" if attrs else ""
        layer_markup.append(
            f'<g id="layer-{layer.get("order") or layer.get("id") or "x"}"{attr_text}>{markup}</g>'
        )

    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        f'viewBox="0 0 {width} {height}">\n'
        f"<defs>{defs}</defs>\n"
        f'<rect width="{width}" height="{height}" fill="{background}" />\n'
        + "\n".join(layer_markup)
        + "\n</svg>\n"
    )


def write_summary(run_dir, image_path, server_url, presets, rows):
    lines = [
        f"# Prompt Batch Run",
        "",
        f"- Image: `{image_path}`",
        f"- Server: `{server_url}`",
        f"- Presets: {', '.join(preset['version'] for preset in presets)}",
        "",
        "| Preset | Label | Status | Painter Ready | Layers | Title |",
        "| --- | --- | --- | --- | ---: | --- |",
    ]

    for row in rows:
        lines.append(
            f"| `{row['preset']}` | {escape_pipes(row['label'])} | {escape_pipes(row['status'])} | "
            f"{'yes' if row['painter_ready'] else 'no'} | {row['layers']} | {escape_pipes(row['title'])} |"
        )

    (run_dir / "summary.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def print_summary(run_dir, rows):
    print(f"Artifacts written to: {run_dir}")
    for row in rows:
        suffix = f" -> {row['svg']}" if row.get("svg") else f" -> {row['json']}"
        print(
            f"{row['preset']}: {row['status']}, painterReady={str(row['painter_ready']).lower()}, "
            f"layers={row['layers']}{suffix}"
        )


def shutdown_process(process):
    try:
        process.terminate()
        process.wait(timeout=5)
    except Exception:
        try:
            process.kill()
        except Exception:
            pass


def clean_text(value):
    return value.strip() if isinstance(value, str) else ""


def slugify(value):
    cleaned = "".join(char.lower() if char.isalnum() else "-" for char in value)
    return "-".join(part for part in cleaned.split("-") if part) or "image"


def escape_pipes(value):
    return clean_text(value).replace("|", "\\|")


if __name__ == "__main__":
    raise SystemExit(main())

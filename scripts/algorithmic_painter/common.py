#!/usr/bin/env python3

from __future__ import annotations

import base64
import hashlib
import json
import math
import mimetypes
import os
import re
import shutil
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3-flash-preview")
SUPPORTED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}


def slugify(value: str) -> str:
    text = re.sub(r"[^a-zA-Z0-9]+", "-", value.strip().lower()).strip("-")
    return text or "untitled"


def prettify_stem(value: str) -> str:
    text = re.sub(r"[_-]+", " ", value.strip())
    text = re.sub(r"\s+", " ", text).strip()
    return text.title() or "Untitled"


def ensure_dir(path: Path) -> Path:
    path.mkdir(parents=True, exist_ok=True)
    return path


def save_json(path: Path, payload: Any) -> None:
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def simplify_ratio(width: int, height: int) -> str:
    divisor = math.gcd(max(1, int(width)), max(1, int(height)))
    return f"{width // divisor}:{height // divisor}"


def clamp(value: float, lower: float, upper: float) -> float:
    return max(lower, min(upper, value))


def clamp_percent(value: float) -> float:
    return round(clamp(float(value), 0.0, 100.0), 2)


def rgb_to_hex(rgb: Any) -> str:
    red, green, blue = [int(round(clamp(float(channel), 0, 255))) for channel in rgb[:3]]
    return f"#{red:02X}{green:02X}{blue:02X}"


def hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    value = hex_color.strip().lstrip("#")
    if len(value) != 6:
        raise ValueError(f"Expected 6-digit hex color, received {hex_color!r}")
    return tuple(int(value[index : index + 2], 16) for index in (0, 2, 4))


def relative_to_root(path: Path) -> str:
    try:
        return str(path.resolve().relative_to(ROOT))
    except ValueError:
        return str(path.resolve())


def text_seed(text: str) -> int:
    digest = hashlib.sha1(text.encode("utf-8")).digest()
    return int.from_bytes(digest[:8], "big", signed=False)


def sniff_mime_type(path: Path) -> str:
    mime, _ = mimetypes.guess_type(path.name)
    return mime or "application/octet-stream"


def _convert_with_ffmpeg(source_path: Path, output_path: Path) -> Path:
    ffmpeg_path = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
    if not Path(ffmpeg_path).exists():
        raise RuntimeError("ffmpeg is not available for HEIC conversion.")
    ensure_dir(output_path.parent)
    completed = subprocess.run(
        [
            ffmpeg_path,
            "-y",
            "-i",
            str(source_path),
            "-frames:v",
            "1",
            str(output_path),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if completed.returncode != 0:
        stderr = completed.stderr.strip() or completed.stdout.strip() or "ffmpeg conversion failed"
        raise RuntimeError(stderr)
    if not output_path.exists():
        raise RuntimeError("ffmpeg reported success but did not produce an output image.")
    return output_path


def _convert_with_sips(source_path: Path, output_path: Path) -> Path:
    ensure_dir(output_path.parent)
    completed = subprocess.run(
        [
            "/usr/bin/sips",
            "-s",
            "format",
            "png",
            str(source_path),
            "--out",
            str(output_path),
        ],
        capture_output=True,
        text=True,
        check=False,
        env={**os.environ, "TMPDIR": "/tmp/"},
    )
    if completed.returncode != 0:
        stderr = completed.stderr.strip() or completed.stdout.strip() or "sips conversion failed"
        raise RuntimeError(stderr)
    return output_path


def prepare_image_asset(source_path: Path, working_dir: Path) -> dict[str, Any]:
    source_path = source_path.expanduser().resolve()
    ensure_dir(working_dir)
    normalized_path = working_dir / "source-normalized.png"

    try:
        image = Image.open(source_path)
        image = ImageOps.exif_transpose(image).convert("RGB")
    except Exception:
        converted_path = working_dir / f"{slugify(source_path.stem)}-converted.png"
        if source_path.suffix.lower() in {".heic", ".heif"}:
            try:
                _convert_with_ffmpeg(source_path, converted_path)
            except Exception:
                _convert_with_sips(source_path, converted_path)
        else:
            _convert_with_sips(source_path, converted_path)
        image = Image.open(converted_path)
        image = ImageOps.exif_transpose(image).convert("RGB")

    image.save(normalized_path, format="PNG")
    return {
        "sourcePath": str(source_path),
        "normalizedPath": str(normalized_path),
        "normalizedRelativePath": relative_to_root(normalized_path),
        "mimeType": "image/png",
        "width": image.width,
        "height": image.height,
        "image": image,
    }


def load_gemini_credentials() -> dict[str, str]:
    direct_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if direct_key:
        return {"key": direct_key, "source": "environment"}

    candidate_files = [
        (ROOT / ".env.local", ".env.local"),
        (ROOT / ".env", ".env"),
        (Path.home() / ".zshrc", "~/.zshrc"),
        (Path.home() / ".zprofile", "~/.zprofile"),
    ]
    pattern = re.compile(r"""^\s*export\s+GEMINI_API_KEY=['"]?([^'"\s]+)['"]?\s*$|^\s*GEMINI_API_KEY=['"]?([^'"\s]+)['"]?\s*$""")

    for file_path, source_name in candidate_files:
        if not file_path.exists():
            continue
        for line in file_path.read_text(encoding="utf-8", errors="ignore").splitlines():
            matched = pattern.match(line)
            if not matched:
                continue
            key = (matched.group(1) or matched.group(2) or "").strip()
            if key:
                return {"key": key, "source": source_name}

    return {"key": "", "source": ""}


def build_gemini_image_part(image_path: Path) -> dict[str, Any]:
    mime_type = sniff_mime_type(image_path)
    encoded = base64.b64encode(image_path.read_bytes()).decode("ascii")
    return {
        "inlineData": {
            "mimeType": mime_type,
            "data": encoded,
        }
    }


def extract_response_text(payload: dict[str, Any]) -> str:
    parts = payload.get("candidates") or []
    if not parts:
        return ""
    content_parts = parts[0].get("content", {}).get("parts") or []
    collected = []
    for part in content_parts:
        if part.get("text"):
            collected.append(part["text"])
    return "\n".join(collected).strip()


def resolve_gemini_api_version(model: str) -> str:
    normalized = (model or "").strip().lower()
    if normalized.startswith("gemini-3"):
        return "v1beta"
    return "v1"


def gemini_generate(
    parts: list[dict[str, Any]],
    model: str = DEFAULT_GEMINI_MODEL,
    temperature: float = 0.25,
    max_output_tokens: int = 8192,
    response_mime_type: str | None = None,
) -> dict[str, Any]:
    credentials = load_gemini_credentials()
    if not credentials["key"]:
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    generation_config: dict[str, Any] = {
        "temperature": temperature,
        "maxOutputTokens": max_output_tokens,
    }

    payload = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": generation_config,
    }
    api_version = resolve_gemini_api_version(model)

    request = urllib.request.Request(
        url=f"https://generativelanguage.googleapis.com/{api_version}/models/{urllib.parse.quote(model)}:generateContent",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": credentials["key"],
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=180) as response:
            raw = response.read().decode("utf-8")
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8", errors="ignore")
        try:
            error_payload = json.loads(body)
            message = error_payload.get("error", {}).get("message") or body
        except json.JSONDecodeError:
            message = body or str(error)
        raise RuntimeError(f"Gemini request failed with HTTP {error.code}: {message}") from error
    except urllib.error.URLError as error:
        raise RuntimeError(f"Gemini request failed: {error}") from error

    response_payload = json.loads(raw)
    text = extract_response_text(response_payload)
    if not text:
        raise RuntimeError("Gemini returned an empty response.")

    return {
        "model": model,
        "source": credentials["source"],
        "text": text,
        "raw": response_payload,
    }


def extract_json_from_text(text: str) -> Any:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```[a-zA-Z0-9_-]*\n", "", cleaned)
        cleaned = re.sub(r"\n```$", "", cleaned)

    decoder = json.JSONDecoder()
    for index, character in enumerate(cleaned):
        if character not in "[{":
            continue
        try:
            payload, _ = decoder.raw_decode(cleaned[index:])
            return payload
        except json.JSONDecodeError:
            continue

    raise ValueError("Could not extract a JSON payload from the response.")


def extract_svg_from_text(text: str) -> str:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```[a-zA-Z0-9_-]*\n", "", cleaned)
        cleaned = re.sub(r"\n```$", "", cleaned)
        cleaned = cleaned.strip()

    start = cleaned.find("<svg")
    if start != -1:
        end = cleaned.rfind("</svg>")
        if end == -1:
            return (cleaned[start:].strip() + "\n</svg>").strip()
        return cleaned[start : end + len("</svg>")].strip()
    raise ValueError("Could not find a complete <svg> document in the response.")

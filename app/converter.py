"""Adaptive ffmpeg GIF conversion and image resizing tailored for WeChat stickers."""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any, Callable

from PIL import Image

from app.config import get_ffmpeg_path, get_ffprobe_path

INVALID_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f]+')


def _subprocess_kwargs() -> dict[str, Any]:
    if sys.platform == "win32":
        return {"creationflags": subprocess.CREATE_NO_WINDOW}
    return {}


def sanitize_filename(name: str, max_len: int = 80) -> str:
    cleaned = INVALID_CHARS.sub("_", (name or "media").strip())
    cleaned = cleaned.strip(". ")
    if not cleaned:
        cleaned = "media"
    return cleaned[:max_len]


def unique_output_path(directory: Path, stem: str, ext: str) -> Path:
    """Return a non-colliding output path inside directory."""
    safe_stem = sanitize_filename(stem)
    safe_ext = ext.lstrip(".").lower() or "bin"
    candidate = directory / f"{safe_stem}.{safe_ext}"
    counter = 2
    while candidate.exists():
        candidate = directory / f"{safe_stem}_{counter}.{safe_ext}"
        counter += 1
    return candidate


def probe_video_dimensions(input_path: Path) -> tuple[int, int, float]:
    """Return (width, height, duration_sec) using ffprobe if available."""
    ffprobe = get_ffprobe_path()
    if not ffprobe:
        return 0, 0, 0.0
    try:
        cmd = [
            ffprobe,
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height:format=duration",
            "-of",
            "csv=p=0:s=,",
            str(input_path),
        ]
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=15,
            **_subprocess_kwargs(),
        )
        lines = [line.strip() for line in proc.stdout.splitlines() if line.strip()]
        width = height = 0
        duration = 0.0
        if lines:
            parts = lines[0].split(",")
            if len(parts) >= 2 and parts[0].isdigit() and parts[1].isdigit():
                width, height = int(parts[0]), int(parts[1])
        if len(lines) >= 2:
            try:
                duration = float(lines[1].split(",")[0])
            except ValueError:
                duration = 0.0
        return width, height, duration
    except Exception:
        return 0, 0, 0.0


def _clamp01(value: float | None, default: float = 0.5) -> float:
    if value is None:
        return default
    try:
        return max(0.0, min(1.0, float(value)))
    except (TypeError, ValueError):
        return default


def _build_scale_filter(
    width: int,
    square_mode: str,
    *,
    src_w: int = 0,
    src_h: int = 0,
    crop_x: float = 0.5,
    crop_y: float = 0.5,
) -> str:
    cx_f = _clamp01(crop_x, 0.5)
    cy_f = _clamp01(crop_y, 0.5)
    if square_mode == "crop":
        if src_w > 0 and src_h > 0:
            side = min(src_w, src_h)
            cx = int(round((src_w - side) * cx_f))
            cy = int(round((src_h - side) * cy_f))
            return f"crop={side}:{side}:{cx}:{cy},scale={width}:{width}:flags=lanczos"
        return (
            f"crop='min(iw,ih)':'min(iw,ih)':'(iw-min(iw,ih))*{cx_f:.4f}':'(ih-min(iw,ih))*{cy_f:.4f}',"
            f"scale={width}:{width}:flags=lanczos"
        )
    if square_mode == "pad":
        return (
            f"scale={width}:{width}:force_original_aspect_ratio=decrease:flags=lanczos,"
            f"pad={width}:{width}:(ow-iw)/2:(oh-ih)/2:color=white"
        )
    return f"scale='min({width},iw)':-1:flags=lanczos"


def _build_ladder(
    target_width: int,
    target_fps: int,
    max_bytes: int,
    source_width: int,
) -> list[tuple[int, int, int, str]]:
    """Build smooth descending (width, fps, max_colors, dither) attempts to preserve sharpness under max_bytes."""
    base_w = target_width
    if source_width > 0:
        base_w = min(target_width, source_width)
    if max_bytes <= 0:
        return [(base_w, target_fps, 256, "sierra2_4a")]

    raw_steps = [
        (base_w, target_fps, 256, "bayer:bayer_scale=3"),
        (base_w, target_fps, 128, "bayer:bayer_scale=4"),
        (min(base_w, 260), max(9, target_fps - 1), 128, "bayer:bayer_scale=4"),
        (min(base_w, 240), max(9, target_fps - 2), 128, "bayer:bayer_scale=4"),
        (min(base_w, 240), max(8, target_fps - 3), 96, "bayer:bayer_scale=4"),
        (min(base_w, 240), max(7, target_fps - 4), 80, "bayer:bayer_scale=5"),
        (min(base_w, 220), 8, 80, "bayer:bayer_scale=5"),
        (min(base_w, 220), 7, 64, "bayer:bayer_scale=5"),
        (min(base_w, 220), 6, 56, "bayer:bayer_scale=5"),
        (min(base_w, 200), 7, 56, "bayer:bayer_scale=5"),
        (min(base_w, 180), 6, 48, "bayer:bayer_scale=5"),
        (min(base_w, 160), 6, 40, "none"),
        (min(base_w, 140), 5, 32, "none"),
    ]
    deduped: list[tuple[int, int, int, str]] = []
    for w, fps, colors, dither in raw_steps:
        w = max(96, int(w // 2 * 2))
        key = (w, fps, colors, dither)
        if key not in deduped:
            deduped.append(key)
    return deduped


def convert_video_to_gif(
    input_path: Path,
    output_path: Path,
    *,
    target_width: int = 320,
    target_fps: int = 12,
    max_bytes: int = 1_000_000,
    square_mode: str = "crop",
    crop_x: float = 0.5,
    crop_y: float = 0.5,
    max_seconds: int = 10,
    on_attempt: Callable[[int, int, str], None] | None = None,
) -> dict[str, Any]:
    """Convert a video/MP4 file into a looping GIF using ffmpeg palettegen/paletteuse."""
    ffmpeg = get_ffmpeg_path()
    if not ffmpeg:
        raise RuntimeError("未找到 ffmpeg，无法转换为 GIF")

    src_w, src_h, src_dur = probe_video_dimensions(input_path)
    if square_mode == "crop" and src_w > 0 and src_h > 0:
        cap_w = min(src_w, src_h)
    elif square_mode == "pad":
        cap_w = 0
    else:
        cap_w = src_w
    ladder = _build_ladder(
        target_width=target_width,
        target_fps=target_fps,
        max_bytes=max_bytes,
        source_width=cap_w,
    )

    clip_duration = max_seconds if (max_seconds > 0 and (src_dur == 0 or src_dur > max_seconds)) else 0
    best_tmp: Path | None = None
    best_size = 10**12
    best_meta: tuple[int, int, int] = (target_width, target_fps, 256)
    tmp_files: list[Path] = []
    try:
        for idx, (width, fps, colors, dither) in enumerate(ladder, start=1):
            if on_attempt:
                on_attempt(idx, len(ladder), f"{width}px · {fps}fps · {colors}色")

            tmp_out = output_path.with_name(f".{output_path.stem}.try{idx}.gif")
            tmp_files.append(tmp_out)

            scale_expr = _build_scale_filter(
                width,
                square_mode,
                src_w=src_w,
                src_h=src_h,
                crop_x=crop_x,
                crop_y=crop_y,
            )
            stats_mode = "diff" if max_bytes > 0 else "full"
            palette_opts = f"max_colors={colors}:stats_mode={stats_mode}"
            vf = (
                f"fps={fps},{scale_expr},split[s0][s1];"
                f"[s0]palettegen={palette_opts}[p];"
                f"[s1][p]paletteuse=dither={dither}"
            )
            cmd = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error"]
            if clip_duration > 0:
                cmd += ["-t", str(clip_duration)]
            cmd += ["-i", str(input_path), "-vf", vf, "-loop", "0", str(tmp_out)]

            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=120,
                **_subprocess_kwargs(),
            )
            if proc.returncode != 0 or not tmp_out.is_file():
                err = (proc.stderr or "ffmpeg 转换失败").strip()
                if idx == len(ladder) and best_tmp is None:
                    raise RuntimeError(err)
                continue

            size = tmp_out.stat().st_size
            if size < best_size:
                if best_tmp and best_tmp.exists():
                    try:
                        best_tmp.unlink()
                    except OSError:
                        pass
                best_tmp = tmp_out
                best_size = size
                best_meta = (width, fps, colors)
            else:
                try:
                    tmp_out.unlink()
                except OSError:
                    pass

            if max_bytes <= 0 or size <= max_bytes:
                break

        if best_tmp is None or not best_tmp.is_file():
            raise RuntimeError("GIF 转换未生成有效文件")

        if output_path.exists():
            output_path.unlink()
        os.replace(best_tmp, output_path)

        out_w, out_h = best_meta[0], 0
        try:
            with Image.open(output_path) as im:
                out_w, out_h = im.size
        except Exception:
            pass

        final_size = output_path.stat().st_size
        return {
            "path": str(output_path),
            "size_bytes": final_size,
            "width": out_w,
            "height": out_h,
            "fps": best_meta[1],
            "colors": best_meta[2],
            "size_warning": bool(max_bytes > 0 and final_size > max_bytes),
            "trimmed_seconds": clip_duration if clip_duration > 0 and src_dur > max_seconds else 0,
        }
    finally:
        for tmp in tmp_files:
            if tmp.exists() and tmp != output_path:
                try:
                    tmp.unlink()
                except OSError:
                    pass


def _apply_square_pil(
    img: Image.Image,
    *,
    square_mode: str,
    target_width: int,
    crop_x: float = 0.5,
    crop_y: float = 0.5,
    upscale: bool = True,
) -> Image.Image:
    w, h = img.size
    cx_f = _clamp01(crop_x, 0.5)
    cy_f = _clamp01(crop_y, 0.5)
    if square_mode == "crop":
        side = min(w, h)
        left = int(round((w - side) * cx_f))
        top = int(round((h - side) * cy_f))
        img = img.crop((left, top, left + side, top + side))
        if upscale and side != target_width:
            img = img.resize((target_width, target_width), Image.Resampling.LANCZOS)
        elif not upscale and side > target_width:
            img = img.resize((target_width, target_width), Image.Resampling.LANCZOS)
        return img
    if square_mode == "pad":
        out_side = target_width if upscale else min(target_width, max(w, h))
        canvas = Image.new("RGBA", (out_side, out_side), (255, 255, 255, 255))
        copy = img.copy()
        copy.thumbnail((out_side, out_side), Image.Resampling.LANCZOS)
        ox = (out_side - copy.width) // 2
        oy = (out_side - copy.height) // 2
        canvas.alpha_composite(copy, (ox, oy))
        return canvas
    if w > target_width:
        new_h = max(1, int(round(h * (target_width / w))))
        return img.resize((target_width, new_h), Image.Resampling.LANCZOS)
    return img


def convert_photo_to_square_image(
    input_path: Path,
    output_path: Path,
    *,
    square_mode: str = "crop",
    crop_x: float = 0.5,
    crop_y: float = 0.5,
) -> dict[str, Any]:
    """Crop or pad a static photo to 1:1 while preserving its original image format."""
    ext = output_path.suffix.lower().lstrip(".")
    with Image.open(input_path) as raw:
        w, h = raw.size
        target_side = min(w, h) if square_mode == "crop" else max(w, h)
        img = _apply_square_pil(
            raw.convert("RGBA"),
            square_mode=square_mode,
            target_width=target_side,
            crop_x=crop_x,
            crop_y=crop_y,
            upscale=False,
        )
        if ext in {"jpg", "jpeg"}:
            rgb = Image.new("RGB", img.size, (255, 255, 255))
            rgb.paste(img, mask=img.split()[-1])
            rgb.save(output_path, format="JPEG", quality=93, optimize=True)
        elif ext == "webp":
            img.save(output_path, format="WEBP", quality=92)
        else:
            img.save(output_path, format="PNG", optimize=True)
        return {
            "path": str(output_path),
            "size_bytes": output_path.stat().st_size,
            "width": img.width,
            "height": img.height,
        }


def convert_photo_to_gif(
    input_path: Path,
    output_path: Path,
    *,
    target_width: int = 320,
    max_bytes: int = 1_000_000,
    square_mode: str = "crop",
    crop_x: float = 0.5,
    crop_y: float = 0.5,
) -> dict[str, Any]:
    """Convert a static image into a clean GIF suitable for WeChat stickers."""
    with Image.open(input_path) as img:
        img = _apply_square_pil(
            img.convert("RGBA"),
            square_mode=square_mode,
            target_width=target_width,
            crop_x=crop_x,
            crop_y=crop_y,
            upscale=True,
        )

        rgb = Image.new("RGB", img.size, (255, 255, 255))
        rgb.paste(img, mask=img.split()[-1])

        tmp_best: Path | None = None
        best_size = 10**12
        for colors in (256, 128, 64, 32):
            quantized = rgb.quantize(colors=colors, method=Image.Quantize.MEDIANCUT)
            tmp_out = output_path.with_name(f".{output_path.stem}.c{colors}.gif")
            quantized.save(tmp_out, format="GIF", optimize=True)
            size = tmp_out.stat().st_size
            if size < best_size:
                if tmp_best and tmp_best.exists():
                    tmp_best.unlink(missing_ok=True)
                tmp_best = tmp_out
                best_size = size
            else:
                tmp_out.unlink(missing_ok=True)
            if max_bytes <= 0 or size <= max_bytes:
                break

        if tmp_best is None:
            raise RuntimeError("图片转 GIF 失败")
        os.replace(tmp_best, output_path)
        return {
            "path": str(output_path),
            "size_bytes": output_path.stat().st_size,
            "width": rgb.width,
            "height": rgb.height,
            "size_warning": bool(max_bytes > 0 and output_path.stat().st_size > max_bytes),
        }

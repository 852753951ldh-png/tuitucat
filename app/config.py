"""Application configuration and tool path resolution."""

from __future__ import annotations

import json
import os
import shutil
import sys
import threading
from pathlib import Path
from typing import Any

if getattr(sys, "frozen", False):
    BASE_DIR = Path(sys.executable).resolve().parent
    RESOURCE_DIR = Path(getattr(sys, "_MEIPASS", BASE_DIR))
else:
    BASE_DIR = Path(__file__).resolve().parent.parent
    RESOURCE_DIR = BASE_DIR

CONFIG_PATH = BASE_DIR / "config.json"
HISTORY_PATH = BASE_DIR / "history.json"
PARSE_HISTORY_PATH = BASE_DIR / "parse_history.json"
JOBS_HISTORY_PATH = BASE_DIR / "jobs.json"
DEFAULT_DOWNLOAD_DIR = BASE_DIR / "downloads"

_config_lock = threading.Lock()

DEFAULT_CONFIG: dict[str, Any] = {
    "download_dir": str(DEFAULT_DOWNLOAD_DIR),
    "proxy": "",
    "cookies_source": "none",  # none | edge | chrome | file
    "cookies_file": "",
    "concurrency": 3,
    "max_gif_seconds": 10,
    "default_preset": "wechat_1m",  # wechat_1m | wechat_500k | hd_gif | original | gif_and_mp4
    "default_width": 320,
    "default_fps": 12,
    "square_mode": "crop",  # crop (1:1) | keep | pad
    "photo_to_gif": False,
    "folder_by_date": True,
    "subfolder_per_tweet": False,
    "skip_extracted": True,
    "parse_concurrency": 4,
}


def find_executable(name: str, env_var: str | None = None) -> str | None:
    """Find an executable via env var override, portable tools/ dir, or PATH."""
    if env_var:
        override = str(os.environ.get(env_var) or "").strip()
        if override:
            candidate = Path(override)
            if candidate.is_file():
                return str(candidate)
    exe_names = [f"{name}.exe", name] if os.name == "nt" else [name]
    for folder in (BASE_DIR / "tools", BASE_DIR / "bin", BASE_DIR):
        for exe_name in exe_names:
            candidate = folder / exe_name
            if candidate.is_file():
                return str(candidate)
    return shutil.which(name)


def get_ytdlp_path() -> str | None:
    return find_executable("yt-dlp", "YTDLP_PATH")


def get_ffmpeg_path() -> str | None:
    return find_executable("ffmpeg", "FFMPEG_PATH")


def get_ffprobe_path() -> str | None:
    return find_executable("ffprobe", "FFPROBE_PATH")


def load_config() -> dict[str, Any]:
    """Load config merged with defaults."""
    with _config_lock:
        cfg = dict(DEFAULT_CONFIG)
        if CONFIG_PATH.is_file():
            try:
                raw = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    for key in DEFAULT_CONFIG:
                        if key in raw:
                            cfg[key] = raw[key]
            except Exception:
                pass
        cfg["concurrency"] = max(1, min(8, int(cfg.get("concurrency") or 3)))
        cfg["parse_concurrency"] = max(1, min(8, int(cfg.get("parse_concurrency") or 4)))
        cfg["max_gif_seconds"] = max(2, min(60, int(cfg.get("max_gif_seconds") or 10)))
        cfg["default_width"] = max(120, min(1080, int(cfg.get("default_width") or 320)))
        cfg["default_fps"] = max(5, min(24, int(cfg.get("default_fps") or 12)))
        if cfg.get("cookies_source") not in {"none", "edge", "chrome", "file"}:
            cfg["cookies_source"] = "none"
        if cfg.get("square_mode") not in {"keep", "crop", "pad"}:
            cfg["square_mode"] = "crop"
        if cfg.get("default_preset") not in {
            "wechat_1m",
            "wechat_500k",
            "hd_gif",
            "original",
            "gif_and_mp4",
        }:
            cfg["default_preset"] = "wechat_1m"
        if not str(cfg.get("download_dir") or "").strip():
            cfg["download_dir"] = str(DEFAULT_DOWNLOAD_DIR)
        return cfg


def save_config(updates: dict[str, Any]) -> dict[str, Any]:
    """Update and persist config to disk."""
    current = load_config()
    with _config_lock:
        for key in DEFAULT_CONFIG:
            if key in updates and updates[key] is not None:
                current[key] = updates[key]
        CONFIG_PATH.write_text(
            json.dumps(current, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    return load_config()


def ensure_download_dir(path_str: str | None = None) -> Path:
    """Resolve and create the target download directory."""
    target = Path(path_str or load_config()["download_dir"]).expanduser()
    if not target.is_absolute():
        target = (BASE_DIR / target).resolve()
    target.mkdir(parents=True, exist_ok=True)
    return target

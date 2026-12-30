"""In-memory media registry, persistent download/parse history, and batch job runner."""

from __future__ import annotations

import hashlib
import json
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any
from urllib.parse import urlparse, urlunparse

from app.config import (
    HISTORY_PATH,
    JOBS_HISTORY_PATH,
    PARSE_HISTORY_PATH,
    ensure_download_dir,
    get_ytdlp_path,
    load_config,
)
from app.converter import (
    convert_photo_to_gif,
    convert_photo_to_square_image,
    convert_video_to_gif,
    sanitize_filename,
    unique_output_path,
)
from app.parser import X_STATUS_PATTERN, _build_ytdlp_common_args, build_httpx_client

PRESET_SETTINGS: dict[str, dict[str, Any]] = {
    "wechat_1m": {"to_gif": True, "keep_original": False, "max_bytes": 1_000_000},
    "wechat_500k": {"to_gif": True, "keep_original": False, "max_bytes": 500_000},
    "hd_gif": {"to_gif": True, "keep_original": False, "max_bytes": 0},
    "original": {"to_gif": False, "keep_original": True, "max_bytes": 0},
    "gif_and_mp4": {"to_gif": True, "keep_original": True, "max_bytes": 1_000_000},
}


def _subprocess_kwargs() -> dict[str, Any]:
    if sys.platform == "win32":
        return {"creationflags": subprocess.CREATE_NO_WINDOW}
    return {}


def _short_hash(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8", errors="ignore")).hexdigest()[:16]


def canonical_parse_key(url: str) -> str:
    """Return a stable deduplication key for any tweet or web URL."""
    clean = (url or "").strip()
    x_match = X_STATUS_PATTERN.match(clean)
    if x_match:
        return f"x:{x_match.group(2)}"
    parsed = urlparse(clean)
    return urlunparse((parsed.scheme.lower(), parsed.netloc.lower(), parsed.path, "", parsed.query, ""))


def _format_date(ts: int) -> str:
    if not ts:
        return time.strftime("%Y-%m-%d")
    return time.strftime("%Y-%m-%d", time.localtime(ts))


def _format_datetime(ts: int) -> str:
    if not ts:
        return ""
    return time.strftime("%Y-%m-%d %H:%M", time.localtime(ts))


class MediaRegistry:
    """Thread-safe bounded registry so preview proxy endpoints only serve parsed URLs."""

    def __init__(self, max_items: int = 3000) -> None:
        self._lock = threading.Lock()
        self._items: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._max_items = max_items

    def register(self, item: dict[str, Any]) -> str:
        item_id = uuid.uuid4().hex[:16]
        stored = dict(item)
        stored["item_id"] = item_id
        with self._lock:
            self._items[item_id] = stored
            while len(self._items) > self._max_items:
                self._items.popitem(last=False)
        return item_id

    def get(self, item_id: str) -> dict[str, Any] | None:
        with self._lock:
            item = self._items.get(item_id)
            return dict(item) if item else None


class HistoryStore:
    """Persists downloaded media URLs and local output metadata."""

    def __init__(self, path: Path) -> None:
        self._path = path
        self._lock = threading.Lock()
        self._entries: dict[str, dict[str, Any]] = {}
        self._load()

    def _load(self) -> None:
        if not self._path.is_file():
            return
        try:
            raw = json.loads(self._path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                self._entries = raw
        except Exception:
            self._entries = {}

    def _save_locked(self) -> None:
        if len(self._entries) > 3000:
            items = sorted(self._entries.items(), key=lambda kv: kv[1].get("ts", 0), reverse=True)[:3000]
            self._entries = dict(items)
        try:
            self._path.write_text(json.dumps(self._entries, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass

    def has(self, media_url: str) -> bool:
        with self._lock:
            return media_url in self._entries

    def record(
        self,
        media_url: str,
        output_path: str,
        preset: str,
        *,
        author_handle: str = "",
        tweet_id: str = "",
        media_type: str = "",
        width: int = 0,
        height: int = 0,
        size_bytes: int = 0,
        filename: str = "",
    ) -> None:
        with self._lock:
            self._entries[media_url] = {
                "path": output_path,
                "preset": preset,
                "ts": int(time.time()),
                "author_handle": author_handle,
                "tweet_id": tweet_id,
                "media_type": media_type,
                "width": width,
                "height": height,
                "size_bytes": size_bytes,
                "filename": filename or Path(output_path).name,
            }
            self._save_locked()

    def list_entries(self, limit: int = 160) -> list[dict[str, Any]]:
        with self._lock:
            pairs = sorted(self._entries.items(), key=lambda kv: kv[1].get("ts", 0), reverse=True)[:limit]
        results: list[dict[str, Any]] = []
        for media_url, entry in pairs:
            raw_path = str(entry.get("path") or "")
            file_path = Path(raw_path) if raw_path else None
            exists = bool(file_path and file_path.is_file())
            ext = file_path.suffix.lower().lstrip(".") if file_path else ""
            size_bytes = int(entry.get("size_bytes") or 0)
            if exists and size_bytes <= 0 and file_path is not None:
                try:
                    size_bytes = file_path.stat().st_size
                except OSError:
                    size_bytes = 0
            ts = int(entry.get("ts") or 0)
            filename = str(entry.get("filename") or (file_path.name if file_path else ""))
            is_gif = ext == "gif"
            is_image = ext in {"gif", "jpg", "jpeg", "png", "webp"}
            entry_id = _short_hash(media_url)
            results.append(
                {
                    "entry_id": entry_id,
                    "filename": filename,
                    "path": raw_path,
                    "exists": exists,
                    "preset": str(entry.get("preset") or ""),
                    "ts": ts,
                    "date": _format_date(ts),
                    "time_text": _format_datetime(ts),
                    "author_handle": str(entry.get("author_handle") or ""),
                    "tweet_id": str(entry.get("tweet_id") or ""),
                    "media_type": str(entry.get("media_type") or ("gif" if is_gif else "photo" if is_image else "video")),
                    "width": int(entry.get("width") or 0),
                    "height": int(entry.get("height") or 0),
                    "size_bytes": size_bytes,
                    "is_gif": is_gif,
                    "is_image": is_image,
                    "file_url": f"/api/history-file/{entry_id}" if exists else "",
                }
            )
        return results

    def find_file(self, entry_id: str) -> Path | None:
        with self._lock:
            for media_url, entry in self._entries.items():
                if _short_hash(media_url) == entry_id:
                    raw_path = str(entry.get("path") or "")
                    if not raw_path:
                        return None
                    path = Path(raw_path).resolve()
                    return path if path.is_file() else None
        return None

    def is_known_file(self, filepath: str) -> bool:
        target = Path(filepath).resolve()
        with self._lock:
            for entry in self._entries.values():
                raw = str(entry.get("path") or "")
                if raw:
                    try:
                        if Path(raw).resolve() == target:
                            return True
                    except OSError:
                        pass
        return False

    def delete_entry(self, entry_id: str) -> bool:
        with self._lock:
            for media_url in list(self._entries.keys()):
                if _short_hash(media_url) == entry_id:
                    del self._entries[media_url]
                    self._save_locked()
                    return True
        return False

    def count(self) -> int:
        with self._lock:
            return len(self._entries)

    def clear(self) -> None:
        with self._lock:
            self._entries = {}
            self._save_locked()


class ParseHistoryStore:
    """Persists successfully extracted links so duplicate URLs are skipped and history stays rich."""

    def __init__(self, path: Path, max_entries: int = 240) -> None:
        self._path = path
        self._max_entries = max_entries
        self._lock = threading.Lock()
        self._entries: dict[str, dict[str, Any]] = {}
        self._load()

    def _load(self) -> None:
        if not self._path.is_file():
            return
        try:
            raw = json.loads(self._path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                self._entries = raw
        except Exception:
            self._entries = {}

    def _save_locked(self) -> None:
        if len(self._entries) > self._max_entries:
            items = sorted(self._entries.items(), key=lambda kv: kv[1].get("parsed_at", 0), reverse=True)[: self._max_entries]
            self._entries = dict(items)
        try:
            self._path.write_text(json.dumps(self._entries, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass

    def has_key(self, key: str) -> bool:
        with self._lock:
            return key in self._entries

    def get_by_key(self, key: str) -> dict[str, Any] | None:
        with self._lock:
            item = self._entries.get(key)
            return json.loads(json.dumps(item)) if item else None

    def get_by_hash(self, key_hash: str) -> dict[str, Any] | None:
        with self._lock:
            for key, entry in self._entries.items():
                if _short_hash(key) == key_hash:
                    return json.loads(json.dumps(entry))
        return None

    def record(self, group: dict[str, Any]) -> dict[str, Any]:
        key = canonical_parse_key(str(group.get("canonical_url") or group.get("input_url") or ""))
        if not key:
            key = canonical_parse_key(str(group.get("input_url") or ""))
        now = int(time.time())
        raw_items = group.get("items") or []
        stored_items: list[dict[str, Any]] = []
        for item in raw_items:
            stored_items.append(
                {
                    "index": int(item.get("index") or 1),
                    "media_type": str(item.get("media_type") or "photo"),
                    "media_url": str(item.get("media_url") or ""),
                    "webpage_url": str(item.get("webpage_url") or ""),
                    "use_ytdlp_download": bool(item.get("use_ytdlp_download")),
                    "thumb_url": str(item.get("thumb_url") or ""),
                    "width": item.get("width"),
                    "height": item.get("height"),
                    "duration": item.get("duration"),
                    "ext": str(item.get("ext") or ""),
                    "tweet_id": str(item.get("tweet_id") or group.get("tweet_id") or ""),
                    "author_handle": str(item.get("author_handle") or group.get("author_handle") or ""),
                    "alt_text": str(item.get("alt_text") or ""),
                    "source": str(item.get("source") or ""),
                }
            )
        record = {
            "key": key,
            "key_hash": _short_hash(key),
            "input_url": str(group.get("input_url") or ""),
            "canonical_url": str(group.get("canonical_url") or group.get("input_url") or ""),
            "platform": str(group.get("platform") or "x"),
            "tweet_id": str(group.get("tweet_id") or ""),
            "author_name": str(group.get("author_name") or "未知作者"),
            "author_handle": str(group.get("author_handle") or ""),
            "avatar_url": str(group.get("avatar_url") or ""),
            "text": str(group.get("text") or ""),
            "source_note": str(group.get("source_note") or ""),
            "parser": str(group.get("parser") or ""),
            "parsed_at": now,
            "date": _format_date(now),
            "time_text": _format_datetime(now),
            "items": stored_items,
        }
        with self._lock:
            self._entries[key] = record
            self._save_locked()
        return record

    def list_recent(self, limit: int = 100) -> list[dict[str, Any]]:
        with self._lock:
            entries = sorted(self._entries.values(), key=lambda e: e.get("parsed_at", 0), reverse=True)[:limit]
            return [json.loads(json.dumps(e)) for e in entries]

    def delete_by_hash(self, key_hash: str) -> bool:
        with self._lock:
            for key in list(self._entries.keys()):
                if _short_hash(key) == key_hash:
                    del self._entries[key]
                    self._save_locked()
                    return True
        return False

    def count(self) -> int:
        with self._lock:
            return len(self._entries)

    def clear(self) -> None:
        with self._lock:
            self._entries = {}
            self._save_locked()


def _download_http_file(url: str, dest: Path, proxy: str, on_progress: Any) -> None:
    with build_httpx_client(proxy=proxy, timeout=60.0) as client:
        with client.stream("GET", url) as resp:
            resp.raise_for_status()
            total = int(resp.headers.get("content-length") or 0)
            written = 0
            with dest.open("wb") as fh:
                for chunk in resp.iter_bytes(chunk_size=65536):
                    if not chunk:
                        continue
                    fh.write(chunk)
                    written += len(chunk)
                    if total > 0:
                        on_progress(min(55, int(written * 55 / total)))


def _download_with_ytdlp(url: str, dest_dir: Path, stem: str, cfg: dict[str, Any]) -> Path:
    ytdlp = get_ytdlp_path()
    if not ytdlp:
        raise RuntimeError("未找到 yt-dlp")
    template = str(dest_dir / f"{sanitize_filename(stem)}.%(ext)s")
    cmd = [
        ytdlp,
        "--no-warnings",
        "--no-playlist",
        "-f",
        "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
        "--merge-output-format",
        "mp4",
        "-o",
        template,
        *_build_ytdlp_common_args(cfg),
        url,
    ]
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=180,
        **_subprocess_kwargs(),
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "yt-dlp 下载失败").strip().splitlines()
        raise RuntimeError(err[-1] if err else "yt-dlp 下载失败")
    matches = sorted(dest_dir.glob(f"{sanitize_filename(stem)}.*"), key=lambda p: p.stat().st_mtime, reverse=True)
    if not matches:
        raise RuntimeError("yt-dlp 未产出文件")
    return matches[0]


def _infer_ext(item: dict[str, Any]) -> str:
    ext = str(item.get("ext") or "").lower().lstrip(".")
    if ext:
        return ext
    path = urlparse(str(item.get("media_url") or "")).path.lower()
    for candidate in ("mp4", "webm", "jpg", "jpeg", "png", "webp", "gif"):
        if path.endswith(f".{candidate}"):
            return "jpg" if candidate == "jpeg" else candidate
    return "mp4" if item.get("media_type") in {"gif", "video"} else "jpg"


class JobManager:
    """Runs batch download + conversion jobs in background threads with JSON persistence."""

    def __init__(self, registry: MediaRegistry, history: HistoryStore, jobs_path: Path | None = None) -> None:
        self._registry = registry
        self._history = history
        self._jobs_path = jobs_path
        self._lock = threading.Lock()
        self._jobs: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._load_jobs()

    def _load_jobs(self) -> None:
        if not self._jobs_path or not self._jobs_path.is_file():
            return
        try:
            raw = json.loads(self._jobs_path.read_text(encoding="utf-8"))
            if isinstance(raw, list):
                for job in raw[-25:]:
                    if not isinstance(job, dict) or not job.get("job_id"):
                        continue
                    if job.get("status") == "running":
                        job["status"] = "done_with_errors"
                        for task in job.get("tasks") or []:
                            if task.get("status") not in {"done", "error"}:
                                task["status"] = "error"
                                task["stage_text"] = "上次未完成"
                                task["error"] = "程序关闭前任务尚未完成"
                    self._jobs[str(job["job_id"])] = job
        except Exception:
            pass

    def _save_jobs_locked(self) -> None:
        if not self._jobs_path:
            return
        try:
            snapshot = []
            for job in list(self._jobs.values())[-25:]:
                opts = dict(job.get("options") or {})
                # Avoid persisting proxy/cookie paths inside jobs.json.
                for sensitive in ("proxy", "cookies_source", "cookies_file"):
                    opts.pop(sensitive, None)
                snapshot.append({**job, "options": opts})
            self._jobs_path.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass

    def clear_jobs(self) -> None:
        with self._lock:
            kept = OrderedDict((k, v) for k, v in self._jobs.items() if v.get("status") == "running")
            self._jobs = kept
            self._save_jobs_locked()

    def create_job(self, item_ids: list[str], options: dict[str, Any]) -> dict[str, Any]:
        cfg = load_config()
        preset = str(options.get("preset") or cfg["default_preset"])
        preset_cfg = PRESET_SETTINGS.get(preset, PRESET_SETTINGS["wechat_1m"])

        target_width = int(options.get("width") or cfg["default_width"])
        target_fps = int(options.get("fps") or cfg["default_fps"])
        square_mode = str(options.get("square_mode") or cfg["square_mode"])
        if square_mode not in {"keep", "crop", "pad"}:
            square_mode = "crop"
        raw_crop_map = options.get("crop_map") or {}
        crop_map: dict[str, dict[str, float]] = {}
        if isinstance(raw_crop_map, dict):
            for k, v in raw_crop_map.items():
                if isinstance(v, dict):
                    try:
                        cx = max(0.0, min(1.0, float(v.get("x", 0.5))))
                        cy = max(0.0, min(1.0, float(v.get("y", 0.5))))
                        crop_map[str(k)] = {"x": cx, "y": cy}
                    except (TypeError, ValueError):
                        pass
        photo_to_gif = bool(options.get("photo_to_gif", cfg["photo_to_gif"]))
        folder_by_date = bool(options.get("folder_by_date", cfg.get("folder_by_date", True)))
        subfolder_per_tweet = bool(options.get("subfolder_per_tweet", cfg["subfolder_per_tweet"]))
        max_seconds = max(2, min(60, int(options.get("max_gif_seconds") or cfg["max_gif_seconds"])))
        base_download_dir = ensure_download_dir(options.get("download_dir") or cfg["download_dir"])
        date_folder_name = time.strftime("%Y-%m-%d")
        display_dir = str(base_download_dir / date_folder_name) if folder_by_date else str(base_download_dir)

        tasks: list[dict[str, Any]] = []
        for item_id in item_ids:
            media = self._registry.get(item_id)
            if not media:
                continue
            tasks.append(
                {
                    "task_id": uuid.uuid4().hex[:12],
                    "item_id": item_id,
                    "media_type": media["media_type"],
                    "author_handle": media.get("author_handle") or "x",
                    "tweet_id": media.get("tweet_id") or "item",
                    "index": media.get("index") or 1,
                    "status": "queued",  # queued | downloading | converting | done | error
                    "progress": 0,
                    "stage_text": "排队中",
                    "output_path": "",
                    "extra_path": "",
                    "filename": "",
                    "size_bytes": 0,
                    "width": 0,
                    "height": 0,
                    "size_warning": False,
                    "trimmed_seconds": 0,
                    "error": "",
                    "is_gif_output": False,
                    "is_image_output": False,
                }
            )

        if not tasks:
            raise ValueError("没有有效的待下载项（请重新解析链接后再试）")

        job_id = uuid.uuid4().hex[:12]
        job_options = {
            "preset": preset,
            "to_gif": preset_cfg["to_gif"],
            "keep_original": preset_cfg["keep_original"],
            "max_bytes": preset_cfg["max_bytes"],
            "width": max(120, min(1080, target_width)),
            "fps": max(5, min(24, target_fps)),
            "square_mode": square_mode,
            "crop_map": crop_map,
            "photo_to_gif": photo_to_gif,
            "folder_by_date": folder_by_date,
            "date_folder": date_folder_name,
            "subfolder_per_tweet": subfolder_per_tweet,
            "max_gif_seconds": max_seconds,
            "download_dir": str(base_download_dir),
            "proxy": cfg["proxy"],
            "cookies_source": cfg["cookies_source"],
            "cookies_file": cfg["cookies_file"],
            "concurrency": cfg["concurrency"],
        }
        job = {
            "job_id": job_id,
            "created_at": int(time.time()),
            "date": date_folder_name,
            "preset": preset,
            "download_dir": display_dir,
            "status": "running",
            "options": job_options,
            "tasks": tasks,
        }
        with self._lock:
            self._jobs[job_id] = job
            while len(self._jobs) > 25:
                self._jobs.popitem(last=False)
            self._save_jobs_locked()

        threading.Thread(target=self._run_job, args=(job_id, [t["task_id"] for t in tasks]), daemon=True).start()
        return self.get_job(job_id) or {}

    def retry_failed(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                raise KeyError("任务不存在")
            retry_ids = []
            for task in job["tasks"]:
                if task["status"] == "error":
                    task["status"] = "queued"
                    task["progress"] = 0
                    task["stage_text"] = "等待重试"
                    task["error"] = ""
                    retry_ids.append(task["task_id"])
            if not retry_ids:
                return self._serialize_job_locked(job)
            job["status"] = "running"
            self._save_jobs_locked()

        threading.Thread(target=self._run_job, args=(job_id, retry_ids), daemon=True).start()
        return self.get_job(job_id) or {}

    def _run_job(self, job_id: str, task_ids: list[str]) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            concurrency = max(1, min(6, int(job["options"].get("concurrency") or 3)))

        with ThreadPoolExecutor(max_workers=concurrency) as pool:
            futures = [pool.submit(self._run_task, job_id, tid) for tid in task_ids]
            for fut in futures:
                try:
                    fut.result()
                except Exception:
                    pass

        with self._lock:
            job = self._jobs.get(job_id)
            if job:
                has_err = any(t["status"] == "error" for t in job["tasks"])
                all_done = all(t["status"] in {"done", "error"} for t in job["tasks"])
                if all_done:
                    job["status"] = "done_with_errors" if has_err else "done"
                self._save_jobs_locked()

    def _update_task(self, job_id: str, task_id: str, **fields: Any) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            for task in job["tasks"]:
                if task["task_id"] == task_id:
                    task.update(fields)
                    return

    def _run_task(self, job_id: str, task_id: str) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            task = next((t for t in job["tasks"] if t["task_id"] == task_id), None)
            if not task:
                return
            item_id = task["item_id"]
            opts = dict(job["options"])

        media = self._registry.get(item_id)
        if not media:
            self._update_task(job_id, task_id, status="error", stage_text="已过期", error="媒体缓存已过期，请从提取历史重新载入")
            return

        out_dir = Path(opts["download_dir"])
        if opts.get("folder_by_date", True):
            date_sub = sanitize_filename(str(opts.get("date_folder") or time.strftime("%Y-%m-%d")))
            out_dir = out_dir / date_sub
        if opts.get("subfolder_per_tweet"):
            out_dir = out_dir / sanitize_filename(f"{media.get('author_handle', 'x')}_{media.get('tweet_id', 'post')}")
        out_dir.mkdir(parents=True, exist_ok=True)

        stem = f"{media.get('author_handle', 'x')}_{media.get('tweet_id', 'post')}_{int(media.get('index') or 1):02d}"
        m_type = media["media_type"]
        orig_ext = _infer_ext(media)
        use_ytdlp = bool(media.get("use_ytdlp_download"))
        proxy = str(opts.get("proxy") or "")

        self._update_task(job_id, task_id, status="downloading", progress=5, stage_text="正在采收原文件...")

        try:
            with tempfile.TemporaryDirectory(prefix="xgif_") as tmp_dir_str:
                tmp_dir = Path(tmp_dir_str)
                if use_ytdlp:
                    src_file = _download_with_ytdlp(
                        str(media.get("webpage_url") or media["media_url"]),
                        tmp_dir,
                        stem,
                        opts,
                    )
                    orig_ext = src_file.suffix.lstrip(".").lower() or orig_ext
                else:
                    src_file = tmp_dir / f"{sanitize_filename(stem)}.{orig_ext}"
                    _download_http_file(
                        str(media["media_url"]),
                        src_file,
                        proxy,
                        lambda pct: self._update_task(job_id, task_id, progress=pct),
                    )

                final_path: Path
                extra_path = ""
                size_warning = False
                trimmed_seconds = 0
                out_w = int(media.get("width") or 0)
                out_h = int(media.get("height") or 0)
                is_gif_out = False
                is_img_out = False

                crop_pos = (opts.get("crop_map") or {}).get(item_id) or {}
                crop_x = float(crop_pos.get("x", 0.5))
                crop_y = float(crop_pos.get("y", 0.5))

                if m_type in {"gif", "video"} and opts["to_gif"]:
                    self._update_task(job_id, task_id, status="converting", progress=62, stage_text="正在生成动图...")
                    gif_path = unique_output_path(out_dir, stem, "gif")
                    conv = convert_video_to_gif(
                        src_file,
                        gif_path,
                        target_width=opts["width"],
                        target_fps=opts["fps"],
                        max_bytes=opts["max_bytes"],
                        square_mode=opts["square_mode"],
                        crop_x=crop_x,
                        crop_y=crop_y,
                        max_seconds=opts["max_gif_seconds"],
                        on_attempt=lambda i, total, desc: self._update_task(
                            job_id,
                            task_id,
                            progress=min(95, 60 + int(i * 35 / max(1, total))),
                            stage_text=f"压制第 {i} 档（{desc}）",
                        ),
                    )
                    final_path = Path(conv["path"])
                    out_w, out_h = conv["width"], conv["height"]
                    size_warning = bool(conv["size_warning"])
                    trimmed_seconds = int(conv.get("trimmed_seconds") or 0)
                    is_gif_out = True
                    is_img_out = True

                    if opts["keep_original"]:
                        orig_dest = unique_output_path(out_dir, f"{stem}_orig", orig_ext)
                        orig_dest.write_bytes(src_file.read_bytes())
                        extra_path = str(orig_dest)

                elif m_type == "photo" and opts["photo_to_gif"] and opts["to_gif"]:
                    self._update_task(job_id, task_id, status="converting", progress=70, stage_text="正在转换图片为动图...")
                    gif_path = unique_output_path(out_dir, stem, "gif")
                    conv = convert_photo_to_gif(
                        src_file,
                        gif_path,
                        target_width=opts["width"],
                        max_bytes=opts["max_bytes"],
                        square_mode=opts["square_mode"],
                        crop_x=crop_x,
                        crop_y=crop_y,
                    )
                    final_path = Path(conv["path"])
                    out_w, out_h = conv["width"], conv["height"]
                    size_warning = bool(conv["size_warning"])
                    is_gif_out = True
                    is_img_out = True
                    if opts["keep_original"]:
                        orig_dest = unique_output_path(out_dir, f"{stem}_orig", orig_ext)
                        orig_dest.write_bytes(src_file.read_bytes())
                        extra_path = str(orig_dest)
                elif m_type == "photo" and opts["to_gif"] and opts["square_mode"] in {"crop", "pad"}:
                    final_path = unique_output_path(out_dir, stem, orig_ext)
                    conv = convert_photo_to_square_image(
                        src_file,
                        final_path,
                        square_mode=opts["square_mode"],
                        crop_x=crop_x,
                        crop_y=crop_y,
                    )
                    out_w, out_h = conv["width"], conv["height"]
                    is_img_out = True
                    is_gif_out = orig_ext == "gif"
                else:
                    final_path = unique_output_path(out_dir, stem, orig_ext)
                    final_path.write_bytes(src_file.read_bytes())
                    is_img_out = m_type == "photo" or orig_ext in {"jpg", "jpeg", "png", "webp", "gif"}
                    is_gif_out = orig_ext == "gif"

                final_size = final_path.stat().st_size
                self._history.record(
                    str(media["media_url"]),
                    str(final_path),
                    opts["preset"],
                    author_handle=str(media.get("author_handle") or ""),
                    tweet_id=str(media.get("tweet_id") or ""),
                    media_type=m_type,
                    width=out_w,
                    height=out_h,
                    size_bytes=final_size,
                    filename=final_path.name,
                )
                done_text = "已收纳"
                if size_warning:
                    done_text = "已收纳（略超目标体积）"
                elif trimmed_seconds:
                    done_text = f"已收纳（已截取前 {trimmed_seconds} 秒）"
                self._update_task(
                    job_id,
                    task_id,
                    status="done",
                    progress=100,
                    stage_text=done_text,
                    output_path=str(final_path),
                    extra_path=extra_path,
                    filename=final_path.name,
                    size_bytes=final_size,
                    width=out_w,
                    height=out_h,
                    size_warning=size_warning,
                    trimmed_seconds=trimmed_seconds,
                    is_gif_output=is_gif_out,
                    is_image_output=is_img_out,
                )
        except Exception as exc:
            self._update_task(
                job_id,
                task_id,
                status="error",
                progress=0,
                stage_text="失败",
                error=str(exc),
            )

    def _serialize_job_locked(self, job: dict[str, Any]) -> dict[str, Any]:
        tasks = [dict(t) for t in job["tasks"]]
        done_count = sum(1 for t in tasks if t["status"] == "done")
        error_count = sum(1 for t in tasks if t["status"] == "error")
        ts = int(job.get("created_at") or 0)
        return {
            "job_id": job["job_id"],
            "created_at": ts,
            "date": str(job.get("date") or _format_date(ts)),
            "time_text": _format_datetime(ts),
            "preset": job["preset"],
            "download_dir": job["download_dir"],
            "status": job["status"],
            "total": len(tasks),
            "done": done_count,
            "errors": error_count,
            "tasks": tasks,
        }

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return self._serialize_job_locked(job) if job else None

    def list_jobs(self) -> list[dict[str, Any]]:
        with self._lock:
            return [self._serialize_job_locked(job) for job in reversed(self._jobs.values())]

    def find_task_file(self, job_id: str, task_id: str) -> Path | None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return None
            task = next((t for t in job["tasks"] if t["task_id"] == task_id), None)
            if not task or not task.get("output_path"):
                return None
            path = Path(task["output_path"])
            return path if path.is_file() else None

    def is_known_output_file(self, filepath: str) -> bool:
        target = Path(filepath).resolve()
        with self._lock:
            for job in self._jobs.values():
                for task in job["tasks"]:
                    for key in ("output_path", "extra_path"):
                        val = task.get(key)
                        if val:
                            try:
                                if Path(val).resolve() == target:
                                    return True
                            except OSError:
                                pass
        return self._history.is_known_file(str(target))


media_registry = MediaRegistry()
history_store = HistoryStore(HISTORY_PATH)
parse_history_store = ParseHistoryStore(PARSE_HISTORY_PATH)
job_manager = JobManager(media_registry, history_store, JOBS_HISTORY_PATH)

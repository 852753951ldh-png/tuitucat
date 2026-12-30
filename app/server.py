"""FastAPI server providing parsing, safe media proxying, download jobs, and static UI."""

from __future__ import annotations

import mimetypes
import os
import subprocess
import time
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.config import (
    BASE_DIR,
    RESOURCE_DIR,
    ensure_download_dir,
    get_ffmpeg_path,
    get_ytdlp_path,
    load_config,
    save_config,
)
from app.jobs import (
    canonical_parse_key,
    history_store,
    job_manager,
    media_registry,
    parse_history_store,
)
from app.parser import USER_AGENT, build_httpx_client, extract_urls, parse_single_url

STATIC_DIR = RESOURCE_DIR / "static"

# Optional native dialog hooks wired by main.py when running inside pywebview.
native_hooks: dict[str, Callable[..., str | None]] = {}

LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}
UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}

app = FastAPI(title="推图猫 - 推特动图批量下载器", docs_url=None, redoc_url=None)


def _extract_hostname(header_val: str) -> str:
    raw = (header_val or "").strip()
    if not raw:
        return ""
    if "://" in raw:
        return (urlparse(raw).hostname or "").lower()
    return (urlparse(f"http://{raw}").hostname or "").lower()


@app.middleware("http")
async def localhost_origin_guard(request: Request, call_next: Any) -> Response:
    """Block DNS-rebinding and cross-site browser requests against the local API."""
    host_name = _extract_hostname(request.headers.get("host", ""))
    if host_name and host_name not in LOCAL_HOSTS and host_name != "testserver":
        return JSONResponse(status_code=403, content={"detail": "仅允许本机访问"})

    if request.method in UNSAFE_METHODS:
        sec_fetch = (request.headers.get("sec-fetch-site") or "").lower()
        if sec_fetch == "cross-site":
            return JSONResponse(status_code=403, content={"detail": "拒绝跨站请求"})
        origin = request.headers.get("origin", "")
        if origin:
            origin_host = _extract_hostname(origin)
            if origin_host not in LOCAL_HOSTS:
                return JSONResponse(status_code=403, content={"detail": "拒绝非本机来源请求"})

    return await call_next(request)


class ParseRequest(BaseModel):
    text: str = ""
    urls: list[str] = Field(default_factory=list)
    skip_duplicates: bool = True
    force: bool = False


class LoadHistoryRequest(BaseModel):
    key_hashes: list[str] = Field(default_factory=list)


class EntryIdRequest(BaseModel):
    entry_id: str = ""


class DownloadRequest(BaseModel):
    item_ids: list[str] = Field(default_factory=list)
    preset: str | None = None
    width: int | None = None
    fps: int | None = None
    square_mode: str | None = None
    crop_map: dict[str, dict[str, float]] = Field(default_factory=dict)
    photo_to_gif: bool | None = None
    folder_by_date: bool | None = None
    subfolder_per_tweet: bool | None = None
    max_gif_seconds: int | None = None
    download_dir: str | None = None


class PathRequest(BaseModel):
    path: str = ""


class OpenUrlRequest(BaseModel):
    url: str = ""


class ConfigUpdateRequest(BaseModel):
    download_dir: str | None = None
    proxy: str | None = None
    cookies_source: str | None = None
    cookies_file: str | None = None
    concurrency: int | None = None
    parse_concurrency: int | None = None
    max_gif_seconds: int | None = None
    default_preset: str | None = None
    default_width: int | None = None
    default_fps: int | None = None
    square_mode: str | None = None
    photo_to_gif: bool | None = None
    folder_by_date: bool | None = None
    subfolder_per_tweet: bool | None = None
    skip_extracted: bool | None = None


def _config_response(cfg: dict[str, Any], include_desktop: bool = False) -> dict[str, Any]:
    out = {
        **cfg,
        "ytdlp_path": get_ytdlp_path() or "",
        "ffmpeg_path": get_ffmpeg_path() or "",
        "history_count": history_store.count(),
        "parse_history_count": parse_history_store.count(),
        "today_folder": time.strftime("%Y-%m-%d"),
    }
    if include_desktop:
        out["desktop_mode"] = "choose_folder" in native_hooks
    return out


@app.get("/api/health")
def api_health() -> dict[str, Any]:
    return {
        "ok": True,
        "ytdlp": bool(get_ytdlp_path()),
        "ffmpeg": bool(get_ffmpeg_path()),
        "history_count": history_store.count(),
        "parse_history_count": parse_history_store.count(),
    }


@app.get("/api/config")
def api_get_config() -> dict[str, Any]:
    return _config_response(load_config(), include_desktop=True)


@app.post("/api/config")
def api_update_config(body: ConfigUpdateRequest) -> dict[str, Any]:
    updates = body.model_dump(exclude_none=True)
    if "download_dir" in updates and updates["download_dir"].strip():
        ensure_download_dir(updates["download_dir"].strip())
    cfg = save_config(updates)
    return _config_response(cfg)


@app.post("/api/extract-urls")
def api_extract_urls(body: ParseRequest) -> dict[str, Any]:
    urls = extract_urls(body.text)
    return {"urls": urls, "count": len(urls)}


def _register_group_response(group: dict[str, Any]) -> dict[str, Any]:
    registered_items = []
    for item in group.get("items") or []:
        item_id = media_registry.register(item)
        registered_items.append(
            {
                "item_id": item_id,
                "index": item["index"],
                "media_type": item["media_type"],
                "width": item.get("width"),
                "height": item.get("height"),
                "duration": item.get("duration"),
                "ext": item.get("ext"),
                "alt_text": item.get("alt_text") or "",
                "thumb_url": f"/api/thumb/{item_id}",
                "preview_url": f"/api/preview/{item_id}",
                "downloaded": history_store.has(str(item["media_url"])),
            }
        )
    avatar_endpoint = ""
    if group.get("avatar_url"):
        avatar_id = media_registry.register(
            {
                "media_type": "photo",
                "media_url": group["avatar_url"],
                "thumb_url": group["avatar_url"],
            }
        )
        avatar_endpoint = f"/api/thumb/{avatar_id}"
    key = str(group.get("key") or canonical_parse_key(str(group.get("canonical_url") or group.get("input_url") or "")))
    return {
        "ok": True,
        "key": key,
        "key_hash": group.get("key_hash") or "",
        "input_url": group.get("input_url") or "",
        "canonical_url": group.get("canonical_url") or group.get("input_url") or "",
        "platform": group.get("platform") or "x",
        "tweet_id": group.get("tweet_id") or "",
        "author_name": group.get("author_name") or "未知作者",
        "author_handle": group.get("author_handle") or "",
        "avatar_url": avatar_endpoint,
        "text": group.get("text") or "",
        "source_note": group.get("source_note") or "",
        "parser": group.get("parser") or "",
        "date": group.get("date") or time.strftime("%Y-%m-%d"),
        "time_text": group.get("time_text") or "",
        "items": registered_items,
    }


@app.post("/api/parse")
def api_parse(body: ParseRequest) -> dict[str, Any]:
    raw_urls = list(body.urls) if body.urls else extract_urls(body.text)
    if not raw_urls:
        raise HTTPException(status_code=400, detail="没有识别到有效链接，请粘贴推特/X 推文链接")

    unique_urls: list[str] = []
    seen_batch: set[str] = set()
    for url in raw_urls:
        key = canonical_parse_key(url)
        if key not in seen_batch:
            seen_batch.add(key)
            unique_urls.append(url)

    skipped: list[dict[str, str]] = []
    to_parse: list[str] = []
    should_skip = bool(body.skip_duplicates and not body.force)
    for url in unique_urls:
        key = canonical_parse_key(url)
        if should_skip and parse_history_store.has_key(key):
            existing = parse_history_store.get_by_key(key) or {}
            skipped.append(
                {
                    "url": url,
                    "key_hash": str(existing.get("key_hash") or ""),
                    "author_name": str(existing.get("author_name") or ""),
                    "author_handle": str(existing.get("author_handle") or ""),
                }
            )
        else:
            to_parse.append(url)

    if not to_parse:
        return {
            "results": [],
            "skipped": skipped,
            "summary": {
                "links": len(unique_urls),
                "succeeded": 0,
                "failed": 0,
                "skipped": len(skipped),
                "total_items": 0,
                "total_gifs": 0,
                "parse_history_count": parse_history_store.count(),
            },
        }

    cfg = load_config()
    max_workers = min(len(to_parse), cfg["parse_concurrency"])

    def _run_one(url: str) -> dict[str, Any]:
        try:
            group = parse_single_url(url, cfg)
            saved = parse_history_store.record(group)
            return _register_group_response(saved)
        except Exception as exc:
            return {
                "ok": False,
                "input_url": url,
                "error": str(exc),
                "items": [],
            }

    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        results = list(pool.map(_run_one, to_parse))

    total_items = sum(len(r["items"]) for r in results if r["ok"])
    total_gifs = sum(1 for r in results if r["ok"] for i in r["items"] if i["media_type"] == "gif")
    return {
        "results": results,
        "skipped": skipped,
        "summary": {
            "links": len(unique_urls),
            "succeeded": sum(1 for r in results if r["ok"]),
            "failed": sum(1 for r in results if not r["ok"]),
            "skipped": len(skipped),
            "total_items": total_items,
            "total_gifs": total_gifs,
            "parse_history_count": parse_history_store.count(),
        },
    }


def _stream_upstream_media(url: str, range_header: str | None = None, cache_seconds: int = 3600) -> Response:
    cfg = load_config()
    proxy = str(cfg.get("proxy") or "").strip()
    headers = {"User-Agent": USER_AGENT}
    if range_header:
        headers["Range"] = range_header

    client = build_httpx_client(proxy=proxy, timeout=30.0)
    try:
        req = client.build_request("GET", url, headers=headers)
        upstream = client.send(req, stream=True)
    except Exception as exc:
        client.close()
        raise HTTPException(status_code=502, detail=f"预览加载失败：{exc}") from exc

    if upstream.status_code >= 400:
        status_code = upstream.status_code
        upstream.close()
        client.close()
        raise HTTPException(status_code=status_code, detail="上游媒体暂不可访问")

    resp_headers: dict[str, str] = {"Cache-Control": f"public, max-age={cache_seconds}"}
    for key in ("content-length", "content-range", "accept-ranges"):
        val = upstream.headers.get(key)
        if val:
            resp_headers[key.title()] = val
    media_type = upstream.headers.get("content-type") or mimetypes.guess_type(urlparse(url).path)[0] or "application/octet-stream"

    def _iter_and_close():
        try:
            for chunk in upstream.iter_bytes(chunk_size=65536):
                yield chunk
        finally:
            upstream.close()
            client.close()

    return StreamingResponse(
        _iter_and_close(),
        status_code=upstream.status_code,
        media_type=media_type,
        headers=resp_headers,
    )


@app.get("/api/thumb/{item_id}")
def api_thumb(item_id: str) -> Response:
    media = media_registry.get(item_id)
    if not media:
        raise HTTPException(status_code=404, detail="缩略图不存在")
    target = str(media.get("thumb_url") or media.get("media_url") or "")
    if not target.startswith(("http://", "https://")):
        raise HTTPException(status_code=404, detail="无可用缩略图")
    return _stream_upstream_media(target)


@app.get("/api/preview/{item_id}")
def api_preview(item_id: str, request: Request) -> Response:
    media = media_registry.get(item_id)
    if not media:
        raise HTTPException(status_code=404, detail="预览不存在")
    target = str(media.get("media_url") or "")
    if not target.startswith(("http://", "https://")):
        raise HTTPException(status_code=404, detail="无可用预览")
    return _stream_upstream_media(target, range_header=request.headers.get("range"))


@app.post("/api/download")
def api_start_download(body: DownloadRequest) -> dict[str, Any]:
    if not body.item_ids:
        raise HTTPException(status_code=400, detail="请至少勾选一张动图、图片或视频")
    try:
        return job_manager.create_job(body.item_ids, body.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/jobs")
def api_list_jobs() -> dict[str, Any]:
    return {"jobs": job_manager.list_jobs()}


@app.get("/api/jobs/{job_id}")
def api_get_job(job_id: str) -> dict[str, Any]:
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="任务不存在")
    return job


@app.post("/api/jobs/{job_id}/retry")
def api_retry_job(job_id: str) -> dict[str, Any]:
    try:
        return job_manager.retry_failed(job_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="任务不存在") from exc


@app.get("/api/result-file/{job_id}/{task_id}")
def api_result_file(job_id: str, task_id: str) -> FileResponse:
    path = job_manager.find_task_file(job_id, task_id)
    if not path:
        raise HTTPException(status_code=404, detail="文件不存在")
    return FileResponse(path)


@app.post("/api/open-folder")
def api_open_folder(body: PathRequest) -> dict[str, Any]:
    raw = body.path.strip()
    if not raw:
        folder = ensure_download_dir()
    else:
        configured = ensure_download_dir().resolve()
        candidate = Path(raw).expanduser()
        if not candidate.is_absolute():
            candidate = (BASE_DIR / candidate).resolve()
        else:
            candidate = candidate.resolve()
        if candidate == configured:
            folder = configured
        elif candidate.is_dir():
            folder = candidate
        else:
            raise HTTPException(status_code=404, detail="目标目录不存在，请先在设置中保存")
    try:
        if os.name == "nt":
            os.startfile(str(folder))  # type: ignore[attr-defined]
        else:
            subprocess.Popen(["xdg-open", str(folder)])
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"打开目录失败：{exc}") from exc
    return {"ok": True, "path": str(folder)}


@app.post("/api/reveal-file")
def api_reveal_file(body: PathRequest) -> dict[str, Any]:
    raw = body.path.strip()
    if not raw:
        raise HTTPException(status_code=400, detail="缺少文件路径")
    target = Path(raw).resolve()
    download_root = ensure_download_dir().resolve()
    allowed = job_manager.is_known_output_file(str(target))
    if not allowed:
        try:
            target.relative_to(download_root)
            allowed = True
        except ValueError:
            allowed = False
    if not allowed or not target.exists():
        raise HTTPException(status_code=404, detail="文件不存在或不在下载目录中")
    if os.name == "nt":
        subprocess.Popen(["explorer.exe", f"/select,{target}"])
    else:
        subprocess.Popen(["xdg-open", str(target.parent)])
    return {"ok": True}


@app.post("/api/choose-folder")
def api_choose_folder(body: PathRequest) -> dict[str, Any]:
    initial = body.path.strip() or load_config()["download_dir"]
    hook = native_hooks.get("choose_folder")
    if hook:
        chosen = hook(initial)
        return {"ok": True, "path": chosen or ""}
    # Browser fallback using tkinter folder dialog.
    try:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        selected = filedialog.askdirectory(initialdir=initial, title="选择保存目录")
        root.destroy()
        return {"ok": True, "path": selected or ""}
    except Exception:
        return {"ok": False, "path": "", "message": "请在输入框中直接粘贴文件夹路径"}


@app.post("/api/choose-cookies-file")
def api_choose_cookies_file() -> dict[str, Any]:
    hook = native_hooks.get("choose_file")
    if hook:
        chosen = hook()
        return {"ok": True, "path": chosen or ""}
    try:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        selected = filedialog.askopenfilename(
            title="选择 cookies.txt 文件",
            filetypes=[("Cookies TXT", "*.txt"), ("All files", "*.*")],
        )
        root.destroy()
        return {"ok": True, "path": selected or ""}
    except Exception:
        return {"ok": False, "path": ""}


@app.post("/api/open-url")
def api_open_url(body: OpenUrlRequest) -> dict[str, Any]:
    parsed = urlparse(body.url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise HTTPException(status_code=400, detail="无效链接")
    webbrowser.open(body.url.strip())
    return {"ok": True}


@app.post("/api/jobs/clear")
def api_clear_jobs() -> dict[str, Any]:
    job_manager.clear_jobs()
    return {"ok": True}


@app.get("/api/parse-history")
def api_list_parse_history() -> dict[str, Any]:
    records = parse_history_store.list_recent(limit=120)
    out = []
    for rec in records:
        items = rec.get("items") or []
        avatar_endpoint = ""
        if rec.get("avatar_url"):
            avatar_id = media_registry.register(
                {
                    "media_type": "photo",
                    "media_url": rec["avatar_url"],
                    "thumb_url": rec["avatar_url"],
                }
            )
            avatar_endpoint = f"/api/thumb/{avatar_id}"
        thumbs = []
        for it in items[:4]:
            tid = media_registry.register(it)
            thumbs.append({"thumb_url": f"/api/thumb/{tid}", "media_type": it.get("media_type") or "photo"})
        downloaded_cnt = sum(1 for it in items if history_store.has(str(it.get("media_url") or "")))
        out.append(
            {
                "key_hash": rec.get("key_hash") or "",
                "canonical_url": rec.get("canonical_url") or "",
                "author_name": rec.get("author_name") or "未知作者",
                "author_handle": rec.get("author_handle") or "",
                "avatar_url": avatar_endpoint,
                "text": rec.get("text") or "",
                "date": rec.get("date") or "",
                "time_text": rec.get("time_text") or "",
                "parsed_at": int(rec.get("parsed_at") or 0),
                "total": len(items),
                "gif_count": sum(1 for it in items if it.get("media_type") == "gif"),
                "video_count": sum(1 for it in items if it.get("media_type") == "video"),
                "photo_count": sum(1 for it in items if it.get("media_type") == "photo"),
                "downloaded_count": downloaded_cnt,
                "thumbs": thumbs,
            }
        )
    return {"records": out, "count": parse_history_store.count()}


@app.post("/api/parse-history/load")
def api_load_parse_history(body: LoadHistoryRequest) -> dict[str, Any]:
    groups = []
    for key_hash in body.key_hashes:
        rec = parse_history_store.get_by_hash(key_hash)
        if rec:
            groups.append(_register_group_response(rec))
    return {"results": groups}


@app.delete("/api/parse-history/{key_hash}")
def api_delete_parse_history(key_hash: str) -> dict[str, Any]:
    ok = parse_history_store.delete_by_hash(key_hash)
    return {"ok": ok, "count": parse_history_store.count()}


@app.post("/api/parse-history/clear")
def api_clear_parse_history() -> dict[str, Any]:
    parse_history_store.clear()
    return {"ok": True, "count": 0}


@app.get("/api/download-history")
def api_list_download_history() -> dict[str, Any]:
    items = history_store.list_entries(limit=160)
    return {
        "items": items,
        "count": history_store.count(),
        "existing_count": sum(1 for x in items if x["exists"]),
    }


@app.get("/api/history-file/{entry_id}")
def api_history_file(entry_id: str) -> FileResponse:
    path = history_store.find_file(entry_id)
    if not path:
        raise HTTPException(status_code=404, detail="文件不存在或已移动")
    return FileResponse(path)


@app.post("/api/download-history/delete")
def api_delete_download_history(body: EntryIdRequest) -> dict[str, Any]:
    ok = history_store.delete_entry(body.entry_id.strip())
    return {"ok": ok, "count": history_store.count()}


@app.post("/api/history/clear")
def api_clear_history() -> dict[str, Any]:
    history_store.clear()
    return {"ok": True, "history_count": 0}


@app.exception_handler(httpx.HTTPError)
def _httpx_err_handler(_request: Request, exc: httpx.HTTPError) -> JSONResponse:
    return JSONResponse(status_code=502, content={"detail": f"网络请求失败：{exc}"})


if STATIC_DIR.is_dir():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")

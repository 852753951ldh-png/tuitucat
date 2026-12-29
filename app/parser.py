"""Multi-platform media URL extraction and parsing (X/Twitter first, yt-dlp fallback)."""

from __future__ import annotations

import json
import re
import subprocess
import sys
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import httpx

from app.config import get_ytdlp_path

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

URL_PATTERN = re.compile(r"https?://(?:(?!https?://)[^\s<>\"'\]）)】」』，。；！？、])+", re.IGNORECASE)
BARE_X_PATTERN = re.compile(
    r"(?<![A-Za-z0-9:/._-])((?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx|fixvx)\.com/[A-Za-z0-9_]+/status/\d+[^\s<>\"'\]）)】」』，。；！？、]*)",
    re.IGNORECASE,
)
X_STATUS_PATTERN = re.compile(
    r"^https?://(?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx|fixvx)\.com/([^/?#]+)/status/(\d+)",
    re.IGNORECASE,
)
SHORT_LINK_HOSTS = {"t.co", "bit.ly", "tinyurl.com"}
TRAILING_PUNCT = ".,;:!?)]}\"'>”’。，；！？）、】」』"


def _subprocess_kwargs() -> dict[str, Any]:
    if sys.platform == "win32":
        return {"creationflags": subprocess.CREATE_NO_WINDOW}
    return {}


def build_httpx_client(proxy: str = "", timeout: float = 20.0) -> httpx.Client:
    """Create an httpx Client respecting explicit proxy or system env proxy."""
    kwargs: dict[str, Any] = {
        "headers": {"User-Agent": USER_AGENT},
        "timeout": httpx.Timeout(timeout, connect=10.0),
        "follow_redirects": True,
        "trust_env": True,
    }
    clean_proxy = (proxy or "").strip()
    if clean_proxy:
        kwargs["proxy"] = clean_proxy
        kwargs["trust_env"] = False
    return httpx.Client(**kwargs)


def extract_urls(raw_text: str) -> list[str]:
    """Extract and deduplicate URLs from messy multi-line share text, preserving appearance order."""
    if not raw_text:
        return []
    spans: list[tuple[int, str]] = []
    for match in URL_PATTERN.finditer(raw_text):
        url = match.group(0).rstrip(TRAILING_PUNCT)
        if url:
            spans.append((match.start(), url))
    for match in BARE_X_PATTERN.finditer(raw_text):
        bare = match.group(1).rstrip(TRAILING_PUNCT)
        if bare:
            spans.append((match.start(), f"https://{bare}"))
    spans.sort(key=lambda item: item[0])

    seen_keys: set[str] = set()
    result: list[str] = []
    for _pos, url in spans:
        x_match = X_STATUS_PATTERN.match(url)
        if x_match:
            key = f"x:{x_match.group(2)}"
        else:
            parsed = urlparse(url)
            if not parsed.netloc:
                continue
            key = urlunparse((parsed.scheme.lower(), parsed.netloc.lower(), parsed.path, "", parsed.query, ""))
        if key not in seen_keys:
            seen_keys.add(key)
            result.append(url)
    return result


def resolve_short_url(url: str, client: httpx.Client) -> str:
    """Expand known short links like t.co before classifying."""
    host = (urlparse(url).hostname or "").lower()
    if host not in SHORT_LINK_HOSTS:
        return url
    try:
        resp = client.head(url, follow_redirects=True, timeout=10.0)
        if resp.url and str(resp.url).startswith("http"):
            return str(resp.url)
    except Exception:
        pass
    try:
        resp = client.get(url, follow_redirects=True, timeout=10.0)
        if resp.url and str(resp.url).startswith("http"):
            return str(resp.url)
    except Exception:
        pass
    return url


def _twimg_photo_url(url: str, name: str = "orig") -> str:
    """Return high-res or small thumbnail variant for standard pbs.twimg.com media URLs."""
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host != "pbs.twimg.com" or "/media/" not in parsed.path:
        return url
    query = dict(parse_qsl(parsed.query, keep_blank_values=True))
    # Avoid touching URLs that might carry signature params.
    if any(k.lower() in {"token", "signature", "sig", "expires"} for k in query):
        return url
    if "format" not in query:
        ext = parsed.path.rsplit(".", 1)[-1].lower() if "." in parsed.path else ""
        if ext in {"jpg", "jpeg", "png", "webp"}:
            query["format"] = "jpg" if ext == "jpeg" else ext
    query["name"] = name
    return urlunparse((parsed.scheme, parsed.netloc, parsed.path, parsed.params, urlencode(query), ""))


def _pick_fx_video_url(media: dict[str, Any]) -> str:
    """Select the best MP4 URL from an fxtwitter video/gif media object."""
    formats = media.get("formats") or []
    best_url = ""
    best_score = -1
    if isinstance(formats, list):
        for fmt in formats:
            if not isinstance(fmt, dict):
                continue
            f_url = str(fmt.get("url") or "")
            if not f_url:
                continue
            container = str(fmt.get("container") or "").lower()
            content_type = str(fmt.get("type") or "").lower()
            if "mp4" in container or "mp4" in content_type or f_url.split("?")[0].lower().endswith(".mp4"):
                bitrate = int(fmt.get("bitrate") or 0)
                if bitrate >= best_score:
                    best_score = bitrate
                    best_url = f_url
    return best_url or str(media.get("url") or "")


def _parse_fx_media_items(media_obj: dict[str, Any], tweet_id: str, author_handle: str) -> list[dict[str, Any]]:
    """Extract normalized media list preserving original tweet order."""
    raw_items: list[dict[str, Any]] = []
    if isinstance(media_obj.get("all"), list) and media_obj["all"]:
        raw_items = media_obj["all"]
    else:
        for photo in media_obj.get("photos") or []:
            if isinstance(photo, dict):
                raw_items.append({**photo, "type": "photo"})
        for video in media_obj.get("videos") or []:
            if isinstance(video, dict):
                item_type = str(video.get("type") or "video").lower()
                raw_items.append({**video, "type": item_type})

    results: list[dict[str, Any]] = []
    for idx, entry in enumerate(raw_items, start=1):
        if not isinstance(entry, dict):
            continue
        m_type = str(entry.get("type") or "").lower()
        raw_url = str(entry.get("url") or "")
        if not raw_url:
            continue

        if m_type == "photo":
            media_type = "photo"
            dl_url = _twimg_photo_url(raw_url, "orig")
            thumb_url = _twimg_photo_url(raw_url, "medium")
            ext = "jpg"
            parsed_path = urlparse(raw_url).path.lower()
            for candidate_ext in ("png", "webp", "jpg", "jpeg"):
                if parsed_path.endswith(f".{candidate_ext}"):
                    ext = "jpg" if candidate_ext == "jpeg" else candidate_ext
                    break
            duration = None
        elif m_type == "gif" or "/tweet_video/" in raw_url:
            media_type = "gif"
            dl_url = _pick_fx_video_url(entry)
            thumb_url = str(entry.get("thumbnail_url") or "")
            ext = "mp4"
            duration = entry.get("duration")
        else:
            media_type = "video"
            dl_url = _pick_fx_video_url(entry)
            thumb_url = str(entry.get("thumbnail_url") or "")
            ext = "mp4"
            duration = entry.get("duration")

        try:
            duration_val = round(float(duration), 2) if duration is not None else None
        except (TypeError, ValueError):
            duration_val = None

        width = int(entry.get("width") or 0) or None
        height = int(entry.get("height") or 0) or None
        results.append(
            {
                "index": idx,
                "media_type": media_type,
                "media_url": dl_url,
                "thumb_url": thumb_url or (dl_url if media_type == "photo" else ""),
                "width": width,
                "height": height,
                "duration": duration_val,
                "ext": ext,
                "tweet_id": tweet_id,
                "author_handle": author_handle,
                "alt_text": str(entry.get("altText") or "").strip(),
                "source": "fxtwitter",
            }
        )
    return results


def parse_via_fxtwitter(screen_name: str, tweet_id: str, client: httpx.Client) -> dict[str, Any]:
    """Fetch structured tweet metadata and all media via FixTweet's public JSON API."""
    api_url = f"https://api.fxtwitter.com/{screen_name}/status/{tweet_id}"
    resp = client.get(api_url)
    if resp.status_code == 404:
        raise ValueError("推文不存在、已删除或暂不可访问")
    if resp.status_code != 200:
        raise RuntimeError(f"fxtwitter 接口返回 HTTP {resp.status_code}")
    data = resp.json()
    tweet = data.get("tweet")
    if not isinstance(tweet, dict) or tweet.get("type") == "tombstone":
        msg = tweet.get("message") if isinstance(tweet, dict) else data.get("message")
        raise ValueError(msg or "推文不可访问（可能需要登录或已删除）")

    author = tweet.get("author") or {}
    author_name = str(author.get("name") or screen_name or "未知作者")
    author_handle = str(author.get("screen_name") or screen_name or "unknown")
    avatar_url = str(author.get("avatar_url") or "")
    text = str(tweet.get("text") or "").strip()
    canonical_url = str(tweet.get("url") or f"https://x.com/{author_handle}/status/{tweet_id}")

    source_note = ""
    media_obj = tweet.get("media") or {}
    items = _parse_fx_media_items(media_obj, tweet_id, author_handle)

    if not items and isinstance(tweet.get("quote"), dict):
        quote = tweet["quote"]
        q_media = quote.get("media") or {}
        q_author = (quote.get("author") or {}).get("screen_name") or author_handle
        q_id = str(quote.get("id") or tweet_id)
        items = _parse_fx_media_items(q_media, q_id, q_author)
        if items:
            source_note = f"来自引用推文 @{q_author}"

    return {
        "input_url": canonical_url,
        "canonical_url": canonical_url,
        "platform": "x",
        "tweet_id": tweet_id,
        "author_name": author_name,
        "author_handle": author_handle,
        "avatar_url": avatar_url,
        "text": text,
        "source_note": source_note,
        "parser": "fxtwitter",
        "items": items,
    }


def _build_ytdlp_common_args(cfg: dict[str, Any]) -> list[str]:
    args: list[str] = []
    proxy = str(cfg.get("proxy") or "").strip()
    if proxy:
        args += ["--proxy", proxy]
    cookies_source = str(cfg.get("cookies_source") or "none")
    if cookies_source in {"edge", "chrome"}:
        args += ["--cookies-from-browser", cookies_source]
    elif cookies_source == "file":
        cookies_file = str(cfg.get("cookies_file") or "").strip()
        if cookies_file:
            args += ["--cookies", cookies_file]
    return args


def _pick_ytdlp_media_url(entry: dict[str, Any]) -> tuple[str, str]:
    """Pick the best downloadable URL and extension from a yt-dlp entry."""
    direct = str(entry.get("url") or "")
    ext = str(entry.get("ext") or "mp4").lower()
    formats = entry.get("formats") or []
    if isinstance(formats, list) and formats:
        mp4_progressive = []
        mp4_video = []
        for fmt in formats:
            if not isinstance(fmt, dict) or not fmt.get("url"):
                continue
            f_ext = str(fmt.get("ext") or "").lower()
            proto = str(fmt.get("protocol") or "").lower()
            if "m3u8" in proto or "dash" in proto:
                continue
            score = (
                1 if f_ext == "mp4" else 0,
                int(fmt.get("height") or 0),
                float(fmt.get("tbr") or fmt.get("vbr") or 0),
            )
            if fmt.get("vcodec") != "none" and fmt.get("acodec") not in (None, "none"):
                mp4_progressive.append((score, fmt))
            elif fmt.get("vcodec") != "none":
                mp4_video.append((score, fmt))
        pool = mp4_progressive or mp4_video
        if pool:
            pool.sort(key=lambda pair: pair[0], reverse=True)
            best = pool[0][1]
            return str(best["url"]), str(best.get("ext") or "mp4").lower()
    return direct, ext


def parse_via_ytdlp(url: str, cfg: dict[str, Any], is_x: bool = False, tweet_id: str = "") -> dict[str, Any]:
    """Fallback parser using yt-dlp JSON metadata extraction (also supports 1000+ other sites)."""
    ytdlp = get_ytdlp_path()
    if not ytdlp:
        raise RuntimeError("未找到 yt-dlp，请确认已安装并在 PATH 中")

    cmd = [ytdlp, "-J", "--no-warnings", "--no-playlist", *_build_ytdlp_common_args(cfg), url]
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=50,
        **_subprocess_kwargs(),
    )
    if proc.returncode != 0 or not proc.stdout.strip():
        err = (proc.stderr or proc.stdout or "yt-dlp 解析失败").strip().splitlines()
        msg = err[-1] if err else "yt-dlp 解析失败"
        raise RuntimeError(msg)

    info = json.loads(proc.stdout)
    entries = info.get("entries") if isinstance(info.get("entries"), list) else [info]
    entries = [e for e in entries if isinstance(e, dict)]

    uploader = str(info.get("uploader") or info.get("channel") or info.get("extractor_key") or "未知作者")
    uploader_id = str(info.get("uploader_id") or info.get("extractor") or "").lstrip("@")
    title = str(info.get("description") or info.get("title") or "").strip()
    platform_id = tweet_id or str(info.get("id") or "media")

    items: list[dict[str, Any]] = []
    for idx, entry in enumerate(entries, start=1):
        media_url, ext = _pick_ytdlp_media_url(entry)
        thumb_url = str(entry.get("thumbnail") or "")
        duration = entry.get("duration")
        try:
            duration_val = round(float(duration), 2) if duration is not None else None
        except (TypeError, ValueError):
            duration_val = None

        is_gif = False
        if "/tweet_video/" in media_url or ext == "gif":
            is_gif = True
        elif is_x and duration_val is not None and duration_val <= 20:
            acodec = str(entry.get("acodec") or "none").lower()
            if acodec == "none":
                is_gif = True

        # For non-X sites requiring yt-dlp download muxing (e.g., HLS/DASH), store original webpage_url too.
        webpage_url = str(entry.get("webpage_url") or url)
        use_ytdlp_download = (not media_url) or ("m3u8" in media_url) or (not is_x)

        items.append(
            {
                "index": idx,
                "media_type": "gif" if is_gif else "video",
                "media_url": media_url or webpage_url,
                "webpage_url": webpage_url,
                "use_ytdlp_download": use_ytdlp_download,
                "thumb_url": thumb_url,
                "width": int(entry.get("width") or 0) or None,
                "height": int(entry.get("height") or 0) or None,
                "duration": duration_val,
                "ext": "mp4" if ext not in {"jpg", "jpeg", "png", "webp", "gif", "webm"} else ext,
                "tweet_id": str(entry.get("id") or platform_id),
                "author_handle": uploader_id or uploader,
                "alt_text": "",
                "source": "yt-dlp",
            }
        )

    return {
        "input_url": url,
        "canonical_url": str(info.get("webpage_url") or url),
        "platform": "x" if is_x else str(info.get("extractor_key") or "web").lower(),
        "tweet_id": platform_id,
        "author_name": uploader,
        "author_handle": uploader_id or uploader,
        "avatar_url": "",
        "text": title,
        "source_note": "由 yt-dlp 解析",
        "parser": "yt-dlp",
        "items": items,
    }


def parse_single_url(raw_url: str, cfg: dict[str, Any]) -> dict[str, Any]:
    """Parse one URL into a normalized tweet/media group dict."""
    parsed_input = urlparse((raw_url or "").strip())
    if parsed_input.scheme.lower() not in {"http", "https"} or not parsed_input.netloc:
        raise ValueError("仅支持有效的 http:// 或 https:// 链接")
    proxy = str(cfg.get("proxy") or "").strip()
    with build_httpx_client(proxy=proxy, timeout=20.0) as client:
        url = resolve_short_url(raw_url, client)
        x_match = X_STATUS_PATTERN.match(url)
        if x_match:
            screen_name, tweet_id = x_match.group(1), x_match.group(2)
            fx_group: dict[str, Any] | None = None
            fx_err: str | None = None
            try:
                fx_group = parse_via_fxtwitter(screen_name, tweet_id, client)
                fx_group["input_url"] = raw_url
                if fx_group["items"]:
                    return fx_group
            except Exception as exc:
                fx_err = str(exc)

            # Fallback to yt-dlp (great when cookies are needed for age-restricted/NSFW posts).
            try:
                group = parse_via_ytdlp(url, cfg, is_x=True, tweet_id=tweet_id)
                group["input_url"] = raw_url
                return group
            except Exception as ytdlp_err:
                if fx_group is not None:
                    # Tweet exists and was fetched cleanly, it simply has no downloadable media.
                    return fx_group
                if fx_err:
                    raise RuntimeError(f"解析失败：{fx_err}（备用 yt-dlp：{ytdlp_err}）") from ytdlp_err
                raise RuntimeError("这条推文没有找到可下载的图片、GIF 或视频") from ytdlp_err

        # Non-X link: use yt-dlp directly.
        group = parse_via_ytdlp(url, cfg, is_x=False)
        group["input_url"] = raw_url
        return group

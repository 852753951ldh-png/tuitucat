"""Entry point for 推图猫 (TuituCat) - X/Twitter batch GIF & media downloader."""

from __future__ import annotations

import argparse
import socket
import sys
import threading
import time
import traceback
import webbrowser
from pathlib import Path

import uvicorn

if not getattr(sys, "frozen", False):
    _src_root = Path(__file__).resolve().parent
    if str(_src_root) not in sys.path:
        sys.path.insert(0, str(_src_root))

from app.config import BASE_DIR, RESOURCE_DIR, ensure_download_dir
from app.server import app, native_hooks

LOG_PATH = BASE_DIR / "app.log"
ICON_PATH = RESOURCE_DIR / "static" / "logo.ico"


def _log(msg: str) -> None:
    try:
        ts = time.strftime("%Y-%m-%d %H:%M:%S")
        with LOG_PATH.open("a", encoding="utf-8") as fh:
            fh.write(f"[{ts}] {msg}\n")
    except Exception:
        pass


def _find_free_port(host: str = "127.0.0.1") -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind((host, 0))
        return int(sock.getsockname()[1])


def _wait_for_server(host: str, port: int, timeout: float = 12.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.5):
                return
        except OSError:
            time.sleep(0.08)


def main() -> int:
    parser = argparse.ArgumentParser(description="推图猫 - 推特动图采收小栈")
    parser.add_argument("--browser", action="store_true", help="强制使用系统浏览器打开")
    parser.add_argument("--port", type=int, default=0, help="指定监听端口（默认自动选择）")
    parser.add_argument("--no-open", action="store_true", help="仅启动本地服务，不打开窗口")
    args = parser.parse_args()

    ensure_download_dir()
    host = "127.0.0.1"
    port = args.port or _find_free_port(host)
    url = f"http://{host}:{port}"

    # log_config=None avoids uvicorn trying to inspect sys.stdout.isatty() in --noconsole builds.
    config = uvicorn.Config(
        app,
        host=host,
        port=port,
        log_level="warning",
        access_log=False,
        log_config=None,
    )
    server = uvicorn.Server(config)
    server_thread = threading.Thread(target=server.run, daemon=True)
    server_thread.start()
    _wait_for_server(host, port)
    _log(f"Server started at {url} (frozen={getattr(sys, 'frozen', False)})")

    if args.no_open:
        try:
            while server_thread.is_alive():
                time.sleep(0.5)
        except KeyboardInterrupt:
            pass
        server.should_exit = True
        return 0

    if not args.browser:
        try:
            import webview

            window = webview.create_window(
                "推图猫 · 推特动图采收小栈",
                url,
                width=1260,
                height=840,
                min_size=(920, 620),
                text_select=True,
                background_color="#F6F6F2",
            )

            def _choose_folder(initial: str = "") -> str | None:
                res = window.create_file_dialog(
                    webview.FileDialog.FOLDER,
                    directory=initial or str(BASE_DIR),
                )
                if res and len(res) > 0:
                    return str(res[0])
                return None

            def _choose_file() -> str | None:
                res = window.create_file_dialog(
                    webview.FileDialog.OPEN,
                    file_types=("Cookies 文件 (*.txt)", "所有文件 (*.*)"),
                )
                if res and len(res) > 0:
                    return str(res[0])
                return None

            native_hooks["choose_folder"] = _choose_folder
            native_hooks["choose_file"] = _choose_file
            start_kwargs: dict[str, object] = {"gui": "edgechromium"}
            if ICON_PATH.is_file():
                start_kwargs["icon"] = str(ICON_PATH)
            webview.start(**start_kwargs)
            server.should_exit = True
            return 0
        except Exception as exc:
            _log(f"pywebview fallback to browser: {exc}\n{traceback.format_exc()}")

    webbrowser.open(url)
    if sys.stdout is not None:
        print(f"推图猫已启动：{url}（关闭此窗口可退出程序）")
    try:
        while server_thread.is_alive():
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    server.should_exit = True
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        _log(f"Fatal error: {exc}\n{traceback.format_exc()}")
        raise

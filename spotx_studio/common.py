"""Shared constants and helpers: SpotX upstream paths, local Spotify paths, fetch."""

from __future__ import annotations

import ctypes
import json
import os
from pathlib import Path

UPSTREAM_RAW = "https://raw.githubusercontent.com/SpotX-Official/SpotX/main"
UPSTREAM_MIRROR = "https://spotx-official.github.io/SpotX/"
UPSTREAM_API = "https://api.github.com/repos/SpotX-Official/SpotX/contents/"

UA = {"User-Agent": "spotx-studio/0.1"}


def appdata() -> Path:
    return Path(os.environ.get("APPDATA", str(Path.home() / "AppData/Roaming")))


def spotify_dir() -> Path:
    return appdata() / "Spotify"


def xpui_spa_path() -> Path:
    return spotify_dir() / "Apps" / "xpui.spa"


def spotify_version() -> str | None:
    """File version of Spotify.exe, e.g. '1.2.94.583'."""
    exe = spotify_dir() / "Spotify.exe"
    if not exe.exists():
        return None
    try:
        size = ctypes.windll.version.GetFileVersionInfoSizeW(str(exe), 0)
        if not size:
            return None
        buf = ctypes.create_string_buffer(size)
        ctypes.windll.version.GetFileVersionInfoW(str(exe), 0, size, buf)
        translate = ctypes.c_void_p()
        count = ctypes.c_uint()
        ctypes.windll.version.VerQueryValueW(buf, "\\VarFileInfo\\Translation", ctypes.byref(translate), ctypes.byref(count))
        if not count.value or not translate.value:
            return None
        for i in range(count.value // 4):
            lang = ctypes.c_uint16.from_address(translate.value + 4 * i).value
            cp = ctypes.c_uint16.from_address(translate.value + 4 * i + 2).value
            out = ctypes.c_void_p()
            key = "\\StringFileInfo\\%04x%04x\\FileVersion" % (lang, cp)
            if ctypes.windll.version.VerQueryValueW(buf, key, ctypes.byref(out), None) and out.value:
                return ctypes.wstring_at(out.value)
        return None
    except Exception:
        return None


def fetch_text(url: str, timeout: int = 30) -> str:
    import requests

    r = requests.get(url, timeout=timeout, headers=UA)
    r.raise_for_status()
    return r.text


def fetch_json(url: str, timeout: int = 30) -> dict:
    return json.loads(fetch_text(url, timeout))


def version_tuple(v: str) -> tuple[int, ...]:
    parts = []
    for p in v.split("."):
        try:
            parts.append(int(p))
        except ValueError:
            break
    return tuple(parts)

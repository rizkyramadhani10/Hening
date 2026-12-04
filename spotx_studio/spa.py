"""Read/patch xpui.spa (a zip archive) safely, with backup and restore."""

from __future__ import annotations

import os
import re
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

MARKER = "// Patched by SpotX Studio"


def open_spa(path: Path) -> zipfile.ZipFile:
    return zipfile.ZipFile(path, "r")


def read_entry(zf: zipfile.ZipFile, name: str) -> str | None:
    try:
        return zf.read(name).decode("utf-8", "replace")
    except KeyError:
        return None


def spa_entries(path: Path) -> list[str]:
    with open_spa(path) as zf:
        return zf.namelist()


def write_spa_atomically(path: Path, edits: dict[str, str | None]) -> None:
    """Rewrite the archive atomically. edits: name -> new text (None = delete)."""
    tmp = path.with_suffix(".spa.tmp")
    with zipfile.ZipFile(path, "r") as src, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as dst:
        for item in src.infolist():
            if item.filename in edits:
                new = edits[item.filename]
                if new is None:
                    continue
                dst.writestr(item.filename, new.encode("utf-8"))
            else:
                dst.writestr(item, src.read(item.filename))
        for name, new in edits.items():
            if new is not None and name not in src.namelist():
                dst.writestr(name, new.encode("utf-8"))
    os.replace(tmp, path)


def detect_original(spa: Path) -> bool:
    """True if xpui.js has no SpotX / Studio marker."""
    with open_spa(spa) as zf:
        js = read_entry(zf, "xpui.js")
    if js is None:
        return False
    return "Patched by SpotX" not in js and MARKER not in js


def is_patched(spa: Path) -> bool:
    return not detect_original(spa)


def has_backup(spa: Path) -> bool:
    return (spa.parent / "xpui.bak").exists()


def ensure_backup(spa: Path) -> Path | None:
    """Keep the original untouched copy at Apps/xpui.bak (SpotX's own backup name)."""
    bak = spa.parent / "xpui.bak"
    if not bak.exists():
        shutil.copy2(spa, bak)
    return bak


def restore_from_backup(spa: Path) -> bool:
    bak = spa.parent / "xpui.bak"
    if not bak.exists():
        return False
    shutil.copy2(bak, spa)
    return True


def main_js_name(zf: zipfile.ZipFile) -> str | None:
    if "xpui.js" in zf.namelist():
        return "xpui.js"
    if "xpui-snapshot.js" in zf.namelist():
        return "xpui-snapshot.js"
    return None


def kill_spotify() -> int:
    import subprocess

    try:
        out = subprocess.run(
            ["tasklist", "/FI", "IMAGENAME eq Spotify.exe", "/NH"],
            capture_output=True, text=True, timeout=20,
        ).stdout.lower()
        if "spotify.exe" not in out:
            return 0
        subprocess.run(["taskkill", "/F", "/IM", "Spotify.exe"], capture_output=True, timeout=20)
        subprocess.run(["taskkill", "/F", "/IM", "SpotifyLauncher.exe"], capture_output=True, timeout=20)
        return 1
    except Exception:
        return -1

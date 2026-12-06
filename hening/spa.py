"""Read/patch xpui.spa (a zip archive) safely, with backup and restore."""

from __future__ import annotations

import os
import re
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

MARKER = "// Patched by Hening"
LEGACY_MARKERS = ("Patched by SpotX Studio", "Patched by SpotX")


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
    """True if the runtime entry (xpui.js or, in 1.3.x, xpui-snapshot.js) has no marker."""
    with open_spa(spa) as zf:
        for name in ("xpui.js", "xpui-snapshot.js"):
            js = read_entry(zf, name)
            if js is not None:
                return not any(m in js for m in (MARKER,) + LEGACY_MARKERS)
    return False


def is_patched(spa: Path) -> bool:
    return not detect_original(spa)


RECAP_TAG = "/* hening-wrapped */"


def has_recap(spa: Path) -> bool:
    """True if the Wrapped script block is attached to the runtime entry."""
    with open_spa(spa) as zf:
        name = main_js_name(zf)
        if name is None:
            return False
        js = read_entry(zf, name)
        return bool(js) and RECAP_TAG in js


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

    nowin = getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0
    try:
        from . import native

        if not native._pid():
            return 0
    except Exception:
        pass
    try:
        subprocess.run(
            ["taskkill", "/F", "/IM", "Spotify.exe"],
            capture_output=True, timeout=15, creationflags=nowin,
        )
        subprocess.run(
            ["taskkill", "/F", "/IM", "SpotifyLauncher.exe"],
            capture_output=True, timeout=15, creationflags=nowin,
        )
        return 1
    except Exception:
        return -1

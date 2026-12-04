"""Load SpotX patches.json (with local cache + mirror fallback) and build the
ForcedExp enable/disable/custom sets exactly like SpotX's run.ps1 does."""

from __future__ import annotations

import json
import os
import time
from pathlib import Path

from .common import UPSTREAM_RAW, UPSTREAM_MIRROR, fetch_text, version_tuple

CACHE_DIR = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "spotx-studio"
CACHE_FILE = CACHE_DIR / "patches.json"
CACHE_TTL = 6 * 3600


def load_patches(force: bool = False) -> dict:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    if not force and CACHE_FILE.exists() and time.time() - CACHE_FILE.stat().st_mtime < CACHE_TTL:
        try:
            return json.loads(CACHE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    last = None
    for base in (UPSTREAM_RAW, UPSTREAM_MIRROR):
        try:
            txt = fetch_text(f"{base}/patches/patches.json", timeout=25)
            data = json.loads(txt.lstrip("\ufeff"))
            CACHE_FILE.write_text(txt, encoding="utf-8")
            return data
        except Exception as e:  # noqa: BLE001
            last = e
    if CACHE_FILE.exists():
        return json.loads(CACHE_FILE.read_text(encoding="utf-8"))
    raise RuntimeError(f"cannot load patches.json: {last}")


def in_version(patch: dict, ver: tuple[int, ...]) -> bool:
    v = patch.get("version") or {}
    if not ver:
        return True
    try:
        fr = version_tuple(v.get("fr", "0")) if v.get("fr") else (0,)
        to = v.get("to")
        return (fr <= ver) and (not to or version_tuple(to) >= ver)
    except Exception:
        return False


# --- experiment sets -------------------------------------------------------

def exp_sets(patches: dict, opts: dict, ver: tuple[int, ...]) -> dict:
    """Return {'enable': [...], 'disable': [...], 'custom': [(name, value)]}."""
    o = patches["others"]
    enable = {k: dict(v) for k, v in o.get("EnableExp", {}).items()}
    disable = {k: dict(v) for k, v in o.get("DisableExp", {}).items()}
    custom = {k: dict(v) for k, v in o.get("CustomExp", {}).items()}

    def move(name, src, dst):
        if name in src:
            dst[name] = src.pop(name)

    # mirror run.ps1 ForcedExp logic
    if ver and ver <= (1, 2, 56, 502):
        move("HomeCarousels", enable, disable)
    move("SearchSuggestions", enable, disable)
    move("NewOverlayScrollbars", enable, disable)
    move("PeekNpv", enable, disable)
    if opts.get("podcasts_off"):
        move("HomePin", enable, disable)
    if ver in ((1, 2, 37, 701), (1, 2, 38, 720)):
        move("DevicePickerSidePanel", enable, disable)
    if ver and ver >= (1, 2, 41, 434) and opts.get("lyrics_block"):
        move("Lyrics", enable, disable)
    enable.pop("RightSidebarLyrics", None)
    if "LyricsVariationsInNPV" in custom:
        custom["LyricsVariationsInNPV"]["value"] = "CONTROL"
    if ver and ver >= (1, 3, 1) and "SkipNextTooltip" in custom:
        custom["SkipNextTooltip"]["value"] = "compact"
    if ver == (1, 2, 30, 1135):
        move("QueueOnRightPanel", enable, disable)
    if ver and ver <= (1, 2, 50, 335) and not opts.get("plus"):
        move("Plus", enable, disable)
        move("AlignedCurationSavedIn", enable, disable)
    if not opts.get("topsearchbar"):
        move("GlobalNavBar", enable, disable)
        custom["GlobalNavBar"]["value"] = "control"
        if ver and ver <= (1, 2, 45, 454):
            move("RecentSearchesDropdown", enable, disable)
    if ver and ver <= (1, 2, 50, 335) and not opts.get("funnyprogressBar"):
        move("HeBringsNpb", enable, disable)
    if ver and ver <= (1, 2, 62, 580) and not opts.get("newFullscreenMode"):
        move("ImprovedCinemaMode", enable, disable)
        move("ImprovedCinemaModeCanvas", enable, disable)
    if opts.get("homesub_off"):
        move("HomeSubfeeds", enable, disable)
    if opts.get("rightsidebarcolor"):
        pass
    if not opts.get("rightsidebarcolor"):
        enable.pop("RightSidebarColors", None)
    if not opts.get("premium"):
        for n in ("RemoteDownloads", "Magpie", "MagpiePrompting", "MagpieScheduling",
                  "MagpieCuration", "MagpieAudiobookRows"):
            enable.pop(n, None)
    if opts.get("exp_spotify"):
        for k in list(custom):
            if k not in ("LyricsUpsell", "LyricsVariationsInNPV"):
                custom.pop(k)
        for k in list(enable):
            if k not in ("BrowseViaPathfinder", "HomeViaGraphQLV2"):
                enable.pop(k)
    # version filter
    for grp in (enable, disable, custom):
        for k in list(grp):
            if not in_version(grp[k], ver):
                grp.pop(k)
    return {
        "enable": [v["name"] for v in enable.values()],
        "disable": [v["name"] for v in disable.values()],
        "custom": [(v["name"], v["value"]) for v in custom.values()],
    }


# --- helper JS/CSS ---------------------------------------------------------

def helper_files(opts: dict) -> list[tuple[str, str]]:
    """(archive path, remote url) of optional helper files to inject."""
    out = []
    if opts.get("hide_sections"):
        out.append(("spotx-helper/sectionBlock.js", "/js-helper/sectionBlock.js"))
    return out

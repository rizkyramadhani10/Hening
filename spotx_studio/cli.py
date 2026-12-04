"""Interactive CLI wizard for SpotX Studio: pick tweaks, apply, restore."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from . import __version__
from . import own
from . import spa
from .common import spotify_version, xpui_spa_path

STATE_FILE = Path.home() / ".spotx-studio.json"


def _print_logo() -> None:
    print()
    print("  ____  _  __  ___  _    _    __     ___   ____")
    print(" / ___|| |/ / / _ \\| |  | |   \\ \\   / (_) |  _ \\  ___   _ __")
    print(" \\___ \\| ' / | |_| | |__| |___ \\ \\ / /  | | | | | / _ \\ | '__|")
    print("  ___) | . \\ |  _  |  __  |___|  \\ V /   | | | | ||  __/| |")
    print(" |____/|_|\\_\\|_| |_|_|  |_|       \\_/    |_| |_| \\___||_|")
    print()


def _ask(label: str, current: bool) -> bool:
    while True:
        ans = input(f"  {label} [{'Y/n' if current else 'y/N'}] ").strip().lower()
        if ans == "":
            return current
        if ans in ("y", "yes"):
            return True
        if ans in ("n", "no"):
            return False
        print("    y/n saja.")


def _ask_num(label: str, current: int) -> int:
    while True:
        ans = input(f"  {label} [{current}] ").strip().lower()
        if ans == "":
            return current
        if ans.isdigit():
            return int(ans)
        print("    angka saja.")


def load_state() -> dict:
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_state(state: dict) -> None:
    STATE_FILE.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")


def _read_layout_files() -> dict:
    """Entry names of the live xpui.spa, for layout detection."""
    with spa.open_spa(xpui_spa_path()) as zf:
        return dict.fromkeys(zf.namelist())


def _status() -> None:
    spa_path = xpui_spa_path()
    ver = spotify_version()
    patched = "PATCHED" if spa.is_patched(spa_path) else "ORI"
    layout = own.detect_layout(_read_layout_files())
    print(f"  Spotify  : {'TIDAK DITEMUKAN' if not ver else ver}   ({patched}, layout {layout})")
    print(f"  xpui.spa : {spa_path}")
    bak = "xpui.bak ADA" if spa.has_backup(spa_path) else "BELUM ada (dibuat otomatis saat apply)"
    print(f"  backup   : {bak}")


def wizard(prev: dict, layout: str) -> dict:
    o: dict = {}
    print("\n  === PENGATURAN UMUM ===")
    o["no_ads"] = _ask("Tanpa iklan?", prev.get("no_ads", True))
    o["cache_size_mb"] = _ask_num(
        "Batas cache (MB, 0 = biarkan default Spotify)", int(prev.get("cache_size_mb", 0) or 0)
    )
    o["rc"] = {}

    if layout == "split":
        # 1.3.x: the remote-config registry is a native module, presets do not apply.
        print("\n  === FITUR TERSEMBUNYI (remote-config presets) ===")
        print("    Spotify 1.3.x: registry remote-config sudah pindah ke modul native.")
        print("    Preset fitur tersembunyi hanya berlaku untuk 1.2.x, dilewati.")
        print("\n  --- Ringkasan ---")
        print(f"    no_ads = {o['no_ads']}")
        print(f"    cache_size_mb = {o['cache_size_mb']}")
        return o

    print("\n  === FITUR TERSEMBUNYI (remote-config presets) ===")
    print("    (nilai dipaksa menang atas server Spotify)")
    rc: dict = {}
    prev_rc = prev.get("rc") or {}
    for name, default in own.RC_PRESETS.items():
        rc[name] = _ask(name, bool(prev_rc.get(name, default)))
    debug = "enableDebugTools"
    rc[debug] = _ask(debug + "  (OFF = disarankan)", bool(prev_rc.get(debug, False)))
    rc[own.RC_LYRICS_ENUM] = own.RC_LYRICS_NPV
    o["rc"] = rc

    print("\n  --- Ringkasan ---")
    for k, v in o.items():
        if k == "rc":
            on = [n for n, val in v.items() if val not in (False, "", None)]
            print(f"    rc aktif ({len(on)}): {', '.join(on)}")
        elif v not in (False, 0, "", None):
            print(f"    {k} = {v}")
    return o


def main() -> int:
    _print_logo()
    ver = spotify_version()
    if not ver:
        print("  Spotify tidak ditemukan. Install dari spotify.com (bukan Microsoft Store).")
        return 1
    print(f"  Spotify {ver} | SpotX Studio v{__version__}")
    _status()
    prev = load_state()
    print("\n  1. Apply tweaks (wizard)")
    print("  2. Restore ke Spotify ORI (dari backup)")
    print("  3. Keluar")
    while True:
        c = input("\n  Pilih [1/2/3, default 1]: ").strip() or "1"
        if c in ("1", "2", "3"):
            break
    if c == "3":
        return 0
    if c == "2":
        spa.restore_from_backup(xpui_spa_path())
        print("  Selesai. Spotify sudah ORI (dari xpui.bak).")
        return 0
    o = wizard(prev, own.detect_layout(_read_layout_files()))
    print("\n  Spotify HARUS tertutup. Tutup dulu, lalu tekan Enter...")
    input()
    log: list[str] = []
    try:
        res = own.apply_all(o, log, ver)
    except Exception as e:  # noqa: BLE001 - user-facing message
        print(f"  GAGAL: {e}")
        return 1
    save_state(o)
    print("  Apply selesai.")
    ws = res.get("warnings") or log
    if ws:
        print(f"  {len(ws)} patch tidak cocok (dilewati):")
        for w in ws:
            print(f"    - {w}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

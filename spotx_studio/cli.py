"""Interactive CLI wizard for SpotX Studio: pick tweaks, apply, restore."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from . import __version__
from . import apply as A
from . import patches as P
from . import spa
from .common import spotify_version, version_tuple, xpui_spa_path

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


def _ask_str(label: str, current: str) -> str:
    """Text prompt; '-' clears, empty keeps. Rejects y/n/angka as accidental booleans."""
    while True:
        ans = input(f"  {label} [{current or 'kosong'}] ('-' = hapus) ").strip()
        if ans == "-":
            return ""
        if ans == "":
            return current
        if ans.lower() in ("y", "n", "yes", "no"):
            print("    ini teks (URL/ID), bukan y/n. '-' untuk hapus.")
            continue
        return ans


def _ask_num(label: str, current: int) -> int:
    while True:
        ans = input(f"  {label} MB [{current}] ").strip()
        if ans == "":
            return current
        if ans.isdigit():
            return int(ans)
        print("    angka saja.")


def _ask_choice(label: str, options: list[str], current: str) -> str:
    print(f"  {label}:")
    for i, o in enumerate(options, 1):
        mark = "*" if o == current else " "
        print(f"    {mark} {i:2d}. {o}")
    while True:
        ans = input(f"    pilih nomor [{'kosong' if not current else 'enter = keep'}] ").strip()
        if ans == "":
            return current
        if ans.isdigit() and 1 <= int(ans) <= len(options):
            return options[int(ans) - 1]
        print("    nomor di list saja.")


def load_state() -> dict:
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_state(state: dict) -> None:
    STATE_FILE.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")


def _status() -> None:
    spa_path = xpui_spa_path()
    ver = spotify_version()
    print(f"  Spotify  : {'TIDAK DITEMUKAN' if not ver else ver}   ({'PATCHED' if spa.is_patched(spa_path) else 'ORI'})")
    print(f"  xpui.spa : {spa_path}")
    print(f"  backup   : {'xpui.bak ADA' if spa.has_backup(spa_path) else 'BELUM ada (dibuat otomatis saat apply)'}")


def wizard(prev: dict) -> dict:
    o: dict = {}
    print("\n  === TWEAK: PENGATURAN UMUM ===")
    o["premium"] = _ask("Akun Premium? (y = skip patch iklan)", prev.get("premium", False))
    if not o["premium"]:
        o["cache_limit"] = _ask_num("Batas cache (MB, 0 = default)", int(prev.get("cache_limit", 0) or 0))
    else:
        o["cache_limit"] = 0
    print("\n  === TWEAK: TAMPILAN ===")
    o["exp_spotify"] = _ask("Eksperimen: hanya yang Spotify-set (y) atau penuh (n)?", prev.get("exp_spotify", False))
    o["topsearchbar"] = _ask("Search bar di atas (GlobalNavBar)?", prev.get("topsearchbar", False))
    o["new_theme"] = _ask("Theme baru (RightSidebar + NavAlt)?", prev.get("new_theme", True))
    o["rightsidebar_off"] = _ask("Matikan RightSidebar?", prev.get("rightsidebar_off", False))
    o["rightsidebarcolor"] = _ask("Warna RightSidebar mengikuti artwork?", prev.get("rightsidebarcolor", False))
    o["homesub_off"] = _ask("Matikan subfeed Home (HomeSubfeeds)?", prev.get("homesub_off", False))
    o["podcasts_off"] = _ask("Matikan podcast di Home/sidebar?", prev.get("podcasts_off", False))
    o["adsections_off"] = _ask("Matikan section iklan Home?", prev.get("adsections_off", False))
    o["canvashome_off"] = _ask("Matikan canvas Home?", prev.get("canvashome_off", False))
    print("\n  === TWEAK: LIRIK & PLAYER ===")
    o["lyrics_block"] = _ask("Blokir lirik upsell (dipaksa versi gratis)?", prev.get("lyrics_block", False))
    lyrics_themes = ["", "default", "red", "orange", "yellow", "spotify", "blue", "purple", "strawberry", "pumpkin", "sandbar", "radium", "oceano", "royal", "github", "discord", "drot", "forest", "fresh", "zing", "pinkle", "krux", "blueberry", "postlight", "relish", "turquoise", "lavender"]
    print("    (pilih warna lirik, nomor 1 = tetap / tanpa tema)")
    o["lyrics_stat"] = _ask_choice("Warna lirik (themes dari SpotX)", lyrics_themes, prev.get("lyrics_stat", ""))
    o["devtools"] = _ask("Buka DevTools (F12) di Spotify?", prev.get("devtools", False))
    o["plus"] = _ask("Tampilkan tombol Plus (tab bar)?", prev.get("plus", False))
    o["funnyprogressBar"] = _ask("Progress bar lucu (HeBringsNpb)?", prev.get("funnyprogressBar", False))
    o["newFullscreenMode"] = _ask("Mode fullscreen baru (ImprovedCinemaMode)?", prev.get("newFullscreenMode", False))
    print("\n  === TWEAK: LAIN-LAIN ===")
    o["hide_col_icon_off"] = _ask("Sembunyikan ikon Collaborators di playlist?", prev.get("hide_col_icon_off", False))
    o["sendversion_off"] = _ask("Jangan kirim versi (checkVersion.js off)?", prev.get("sendversion_off", False))
    o["ru"] = _ask("Mode RU (offrujs)?", prev.get("ru", False))
    o["goofy_url"] = _ask_str("URL Goofy history (kosong = off)", prev.get("goofy_url", ""))
    o["goofy_id"] = _ask_str("ID Goofy (kosong = off)", prev.get("goofy_id", ""))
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
    o = wizard(prev)
    print("\n  --- Ringkasan ---")
    for k, v in o.items():
        if v not in (False, 0, "", None):
            if k == "cache_limit" and not o["premium"]:
                print(f"    {k} = {v}")
            elif k != "cache_limit":
                print(f"    {k} = {v}")
    print("\n  Spotify HARUS tertutup. Tutup dulu, lalu tekan Enter...")
    input()
    log: list[str] = []
    try:
        A.apply_all(o, log, ver)
    except A.ApplyError as e:
        print(f"  GAGAL: {e}")
        return 1
    save_state(o)
    print("  Apply selesai.")
    if log:
        print(f"  {len(log)} patch tidak cocok (dilewati):")
        for w in log:
            print(f"    - {w}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

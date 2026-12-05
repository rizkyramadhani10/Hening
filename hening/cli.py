"""Interactive CLI wizard for Hening: pick tweaks, apply, restore."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from . import __version__
from . import own
from . import spa
from .common import spotify_dir, spotify_version, xpui_spa_path

STATE_FILE = Path.home() / ".hening.json"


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
    recap = "YA" if spa.has_recap(spa_path) else "TIDAK"
    layout = own.detect_layout(_read_layout_files())
    print(f"  Spotify  : {'TIDAK DITEMUKAN' if not ver else ver}   ({patched}, layout {layout})")
    gates = own.verify_gates(spa_path)
    got, total = len(gates["present"]), gates["total"]
    print(f"  Iklan    : {got}/{total} gate terpasang" + ("  (lengkap)" if gates["ok"] else "  (BELUM lengkap)"))
    if gates["missing"]:
        print(f"             belum kena: {', '.join(gates['missing'])}")
    print(f"  Wrapped  : {recap} (rekap dengar lokal)")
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
    o["recap"] = _ask("Panel Wrapped lokal (rekap dengar di perangkat ini)?", prev.get("recap", True))

    if layout == "split":
        # 1.3.x: the remote-config registry is a native module, presets do not apply.
        print("\n  === FITUR TERSEMBUNYI (remote-config presets) ===")
        print("    Spotify 1.3.x: registry remote-config sudah pindah ke modul native.")
        print("    Preset fitur tersembunyi hanya berlaku untuk 1.2.x, dilewati.")
        print("\n  --- Ringkasan ---")
        print(f"    no_ads = {o['no_ads']}")
        print(f"    recap = {o['recap']}")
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


def main(argv: list[str] | None = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(prog="hening", description="Hening: Spotify desktop tanpa iklan (Windows)")
    ap.add_argument(
        "cmd",
        nargs="?",
        default="wizard",
        choices=[
            "wizard",
            "gui",
            "status",
            "versions",
            "update",
            "native",
            "shortcuts",
            "restore",
        ],
        help="wizard (default) | gui | status | versions | update | native | shortcuts | restore",
    )
    ap.add_argument("--remote", action="store_true", help="untuk 'versions': tanya server")
    ap.add_argument("--on", action="store_true", help="untuk 'update': nyalakan auto-update lagi")
    ap.add_argument("--block", action="store_true", help="untuk 'update': matikan auto-update")
    ap.add_argument("--off", action="store_true", help="untuk 'shortcuts': lepas pemasangan")
    ns = ap.parse_args(argv)

    if ns.cmd == "gui":
        from . import gui

        return gui.main()
    if ns.cmd == "versions":
        from . import versions

        ap2 = ["versions"]
        if ns.remote:
            ap2.append("--remote")
        import sys as _s

        old = _s.argv
        _s.argv = ap2
        try:
            return versions.main()
        finally:
            _s.argv = old
    if ns.cmd == "update":
        from . import update as upd

        action = "unblock" if ns.on else ("block" if ns.block else "status")
        return upd.main([action])
    if ns.cmd == "shortcuts":
        from . import shortcuts as sc

        action = "uninstall" if ns.off else "install"
        out: list[str] = []
        if action == "install":
            sc.install(out)
        else:
            sc.uninstall(out)
        for line in out:
            print(f"  {line}")
        st = sc.status()
        print(f"  terpasang: {'ya' if st['installed'] else 'tidak'} ({st['count']} shortcut)")
        return 0

    if ns.cmd == "native":
        from . import native as nat

        if not nat._pid():
            print("  Spotify tidak berjalan. Buka Spotify dulu.")
            return 1
        built = nat.build_plan()
        s = built["sites"]
        print(f"  DLL: {nat._dll_path()}")
        print(f"  slot predicate rva : {hex(s['slots']['rva']) if s['slots'] else 'tidak ketemu'}")
        print(f"  slot enum          : {s['slots']['enum'] if s['slots'] else '-'}")
        print(f"  update site        : {hex(s['update']['rva']) if s['update'] else 'tidak ketemu'}")
        print(f"  gabo site          : {len(s['gabo'])}")
        log: list[str] = []
        res = nat.apply(log=log)
        for w in log:
            print(f"    - {w}")
        print(f"  Terpasang: {len(res['applied'])} site | slot={res['state'].get('slots')}")
        return 0 if res["ok"] else 1

    _print_logo()
    ver = spotify_version()
    if not ver:
        print("  Spotify tidak ditemukan. Install dari spotify.com (bukan Microsoft Store).")
        return 1
    print(f"  Spotify {ver} | Hening v{__version__}")
    _status()
    if ns.cmd == "status":
        return 0
    if ns.cmd == "restore":
        killed = spa.kill_spotify()
        if killed:
            print(f"  Spotify ditutup ({killed} proses).")
        ok = spa.restore_from_backup(xpui_spa_path())
        print("  Selesai. Spotify sudah ORI (dari xpui.bak)." if ok else "  Tidak ada xpui.bak untuk dipulihkan.")
        return 0
    prev = load_state()
    print("\n  1. Apply tweaks (wizard)")
    print("  2. Restore ke Spotify ORI (dari backup)")
    print("  3. Matikan / nyalakan auto-update")
    print("  4. Keluar")
    while True:
        try:
            c = input("\n  Pilih [1/2/3/4, default 1]: ").strip() or "1"
        except EOFError:
            return 0
        if c in ("1", "2", "3", "4"):
            break
    if c == "4":
        return 0
    if c == "2":
        spa.restore_from_backup(xpui_spa_path())
        print("  Selesai. Spotify sudah ORI (dari xpui.bak).")
        return 0
    if c == "3":
        from . import update as upd

        print("\n  1. Matikan auto-update\n  2. Nyalakan lagi\n  3. Cek status")
        k = input("  Pilih [1/2/3, default 3]: ").strip() or "3"
        if k == "1":
            print("  Terkunci:", ", ".join(upd.block()) or "tidak ada")
        elif k == "2":
            print("  Dibuka:", ", ".join(upd.unblock()) or "tidak ada")
        st = upd.status()
        print("  Auto-update:", "MATI" if st["blocked"] else "AKTIF")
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
    gates = own.verify_gates()
    got, total = len(gates["present"]), gates["total"]
    if gates["ok"]:
        print(f"  Gate iklan terpasang: {got}/{total} (lengkap).")
    else:
        print(f"  PERINGATAN: cuma {got}/{total} gate iklan terpasang.")
        if gates["missing"]:
            print("  Belum kena: " + ", ".join(gates["missing"]))
    ws = res.get("warnings") or log
    if ws:
        print(f"  {len(ws)} catatan:")
        for w in ws:
            print(f"    - {w}")

    # Native layer needs a live process. Relaunch and patch before ads appear.
    from . import native

    print("\n  Membuka Spotify untuk patch native...")
    import subprocess as _sp
    import time as _t

    try:
        _sp.Popen([str(spotify_dir() / "Spotify.exe")], close_fds=True)
    except Exception as e:  # noqa: BLE001
        print(f"  Gagal membuka Spotify: {e}")
        return 1
    for _ in range(40):
        _t.sleep(0.5)
        if native._pid():
            break
    if not native._pid():
        print("  Spotify tidak terdeteksi. Buka manual lalu jalankan: hening native")
        return 1
    nlog: list[str] = []
    try:
        nres = native.apply(log=nlog)
    except Exception as e:  # noqa: BLE001
        print(f"  Patch native gagal: {e}")
        return 1
    for w in nlog:
        print(f"    - {w}")
    if nres.get("ok"):
        print(f"  Patch native: {len(nres['applied'])} site, slot={nres['state'].get('slots')}")
    else:
        print("  Patch native: 0 site. DLL versi lain?")
    return 0


if __name__ == "__main__":
    sys.exit(main())

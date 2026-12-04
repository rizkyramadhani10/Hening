"""Blokir auto-update Spotify Desktop (Windows) tanpa admin.

Spotify 1.3.x memperbarui dirinya dari dalam proses: Spotify.dll polling
``spclient.wg.spotify.com/desktop-update/v2/update`` lalu menimpa file biner
di %APPDATA%\\Spotify (folder milik user, tanpa task terjadwal, tanpa folder
Update). Cara mematikannya tanpa admin: beri ACE deny "Write" pada file biner
utama supaya updater tidak bisa menimpanya. Login, streaming, dan prefs tidak
tersentuh karena Spotify hanya menulis ke file lain di folder yang sama.

Reversibel penuh lewat ``unblock()`` (menghapus ACE deny).
"""

from __future__ import annotations

import os
import re
import subprocess

from .common import spotify_dir

# File yang harus tidak bisa ditimpa supaya update gagal terpasang.
LOCKED = ("Spotify.exe", "Spotify.dll", "SpotifyLauncher.exe", "libcef.dll", "chrome_elf.dll")

_icacls = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "icacls.exe")


def _user() -> str:
    return os.environ.get("USERDOMAIN", "") + "\\" + os.environ.get("USERNAME", "user")


def _deny_args(user: str) -> str:
    # W = tulis (timpa in-place), D = hapus/rename (geser file lama jadi .bak)
    return f"{user}:(W,D)"


def _run(args: list[str]) -> tuple[int, str]:
    p = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return p.returncode, (p.stdout or "") + (p.stderr or "")


def _targets() -> list[str]:
    base = spotify_dir()
    out = []
    for n in LOCKED:
        p = os.path.join(base, n)
        if os.path.isfile(p):
            out.append(p)
    return out


def _has_deny(path: str) -> bool:
    rc, out = _run([_icacls, path])
    if rc != 0:
        return False
    # icacls menulis ACE deny sebagai "(DENY)(W)" atau "(DENY)(W,D)".
    return re.search(r"\(DENY\)\([^)]*\bW\b", out) is not None


def status() -> dict:
    """Kembalikan {'blocked': bool, 'locked': [nama file terkunci], 'missing': [nama file tidak ada]}."""
    locked, missing = [], []
    base = spotify_dir()
    for n in LOCKED:
        p = os.path.join(base, n)
        if not os.path.isfile(p):
            missing.append(n)
        elif _has_deny(p):
            locked.append(n)
    return {"blocked": bool(locked), "locked": locked, "missing": missing}


def block() -> list[str]:
    """Beri ACE deny Write pada biner Spotify. Kembalikan daftar file yang dikunci."""
    user = _user()
    done = []
    for p in _targets():
        if _has_deny(p):
            done.append(os.path.basename(p))
            continue
        rc, _ = _run([_icacls, p, "/deny", _deny_args(user)])
        if rc == 0:
            done.append(os.path.basename(p))
    return done


def unblock() -> list[str]:
    """Hapus ACE deny Write. Kembalikan daftar file yang dibuka kembali."""
    user = _user()
    done = []
    for p in _targets():
        if not _has_deny(p):
            continue
        _run([_icacls, p, "/remove:d", user])
        if _has_deny(p):
            _run([_icacls, p, "/remove", user])
        if not _has_deny(p):
            done.append(os.path.basename(p))
    return done


def main(argv: list[str] | None = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(prog="hening update", description="Blokir/buka auto-update Spotify (tanpa admin)")
    ap.add_argument("action", choices=["status", "block", "unblock"], nargs="?", default="status")
    ns = ap.parse_args(argv)
    if ns.action == "block":
        print("Terkunci:", ", ".join(block()) or "tidak ada")
    elif ns.action == "unblock":
        print("Dibuka:", ", ".join(unblock()) or "tidak ada")
    st = status()
    print("Auto-update:", "MATI (terblokir)" if st["blocked"] else "AKTIF (default Spotify)")
    if st["missing"]:
        print("Tidak ditemukan:", ", ".join(st["missing"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Blokir auto-update Spotify Desktop (Windows) tanpa admin.

Mekanisme mengikuti SpotX: yang dikunci bukan biner Spotify, melainkan folder
staging tempat updater menaruh unduhannya, yaitu ``%LOCALAPPDATA%\\Spotify\\Update``.
Updater butuh folder itu untuk menyiapkan file baru sebelum mengganti biner.
Beri ACE deny Write+Delete kepada user pada folder itu, dan updater gagal di
tahap menyiapkan unduhan, sebelum menyentuh satu pun file Spotify.

Kenapa bukan ACL di file biner: mengunci ``Spotify.exe`` dengan deny W atau D
membuat Windows menolak CreateProcess ("Windows cannot access the specified
device, path, or file"), karena loader membuka file dengan hak yang tersaring
oleh ACE itu. Folder staging tidak pernah dibuka oleh loader, jadi Spotify tetap
start normal.

Kalau folder ``Update`` belum ada (Spotify 1.3.x tidak membuatnya sampai ada
update), folder dibuat kosong lebih dulu, lalu dikunci. Ini juga yang dipakai
``Unlock-Folder`` di SpotX.

Reversibel penuh lewat ``unblock()``.
"""

from __future__ import annotations

import os
import re
import subprocess

_icacls = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "icacls.exe")


def staging_dir() -> str:
    """Folder staging updater: %LOCALAPPDATA%\\Spotify\\Update."""
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser(r"~\AppData\Local")
    return os.path.join(base, "Spotify", "Update")


def _user() -> str:
    return os.environ.get("USERDOMAIN", "") + "\\" + os.environ.get("USERNAME", "user")


def _run(args: list[str]) -> tuple[int, str]:
    p = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return p.returncode, (p.stdout or "") + (p.stderr or "")


def _has_deny(path: str) -> bool:
    rc, out = _run([_icacls, path])
    if rc != 0:
        return False
    return re.search(r"\(DENY\)", out) is not None


def status() -> dict:
    """{'blocked': bool, 'path': str, 'exists': bool}."""
    p = staging_dir()
    exists = os.path.isdir(p)
    return {"blocked": exists and _has_deny(p), "path": p, "exists": exists}


def block() -> list[str]:
    """Buat (kalau perlu) dan kunci folder staging. Kembalikan path yang dikunci."""
    p = staging_dir()
    try:
        os.makedirs(p, exist_ok=True)
    except OSError as e:
        return [f"gagal membuat {p}: {e}"]
    if _has_deny(p):
        return [p]
    rc, out = _run([_icacls, p, "/deny", f"{_user()}:(W,D)"])
    if rc == 0 and _has_deny(p):
        return [p]
    return [f"gagal mengunci {p}: {out.strip()[:200]}"]


def unblock() -> list[str]:
    """Hapus ACE deny pada folder staging. Kembalikan path yang dibuka."""
    p = staging_dir()
    if not os.path.isdir(p):
        return []
    if not _has_deny(p):
        return []  # tidak ada yang perlu dibuka
    user = _user()
    _run([_icacls, p, "/remove:d", user])
    if _has_deny(p):
        _run([_icacls, p, "/remove", user])
    return [] if _has_deny(p) else [p]


def main(argv: list[str] | None = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(prog="hening update", description="Blokir/buka auto-update Spotify (tanpa admin)")
    ap.add_argument("action", choices=["status", "block", "unblock"], nargs="?", default="status")
    ns = ap.parse_args(argv)
    if ns.action == "block":
        for line in block():
            print("Dikunci:", line)
    elif ns.action == "unblock":
        done = unblock()
        print("Dibuka:", ", ".join(done) if done else "tidak ada yang terkunci")
    st = status()
    print("Auto-update:", "MATI (terblokir)" if st["blocked"] else "AKTIF (default Spotify)")
    print("Folder staging:", st["path"], "(ada)" if st["exists"] else "(belum ada)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

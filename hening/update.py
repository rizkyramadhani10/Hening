"""Auto-update kill for Spotify Desktop (Windows).

Spotify's updater is what breaks a native patch: a new build moves every RVA,
and Hening's in-memory patch is RVA-keyed. Stopping the updater is part of the
patch, not a separate nicety.

Why the old file-based block was removed
----------------------------------------
The previous version stripped the Authenticode directory, stubbed the DLL verify
function, and rewrote the update endpoint on disk. Testing on 1.3.12.2781 proved
all three fatal: `Spotify.exe` calls WinVerifyTrust against `Spotify.dll` and
`chrome_elf.dll` before mapping them, so any byte change (or a missing
certificate table) aborts startup with

    FATAL bootstrap_win.cc:189 Failed ... certificate checks

Nothing on disk is touched any more. Every layer below is either in-memory or
reversible.

Four layers
-----------
1. Feed flip in memory (`native.apply`): `desktop-update/v2` -> `v7`. v7 is not
   served for this build, so the client always reports "up to date".
2. Launcher kill: `SpotifyLauncher.exe` is what downloads and swaps builds.
   Killing it leaves the running client and playback untouched.
3. Hosts block (needs admin, best-effort): the update endpoints resolve to
   0.0.0.0. Skipped silently when not elevated.
4. Feed folder ACL: `%APPDATA%\\Spotify\\Update` gets a deny-write entry, so a
   feed that slips through cannot stage a download. `unblock()` removes it.

Layer 1 is the real fix. 2-4 are the belt.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

from . import native


def app_dir() -> Path:
    roaming = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(roaming) / "Spotify"


def update_dir() -> Path:
    return app_dir() / "Update"


def _run(args: list[str]) -> tuple[int, str]:
    r = subprocess.run(args, capture_output=True, text=True)
    return r.returncode, (r.stdout or "") + (r.stderr or "")


def launcher_running() -> bool:
    out = subprocess.run(
        ["tasklist", "/FI", "IMAGENAME eq SpotifyLauncher.exe", "/FO", "CSV", "/NH"],
        capture_output=True,
        text=True,
    ).stdout
    return "SpotifyLauncher.exe" in out


def acl_locked() -> bool:
    """True when the Update folder carries a deny entry for this user."""
    d = update_dir()
    if not d.exists():
        return False
    rc, out = _run(["icacls", str(d)])
    return rc == 0 and "(DENY)" in out.upper()


def lock_feed_folder() -> list[str]:
    notes: list[str] = []
    d = update_dir()
    if not d.exists():
        try:
            d.mkdir(parents=True, exist_ok=True)
            notes.append(f"auto-update: dibuat {d}")
        except OSError as exc:
            return [f"auto-update: tidak bisa membuat {d} ({exc})"]
    if acl_locked():
        return ["auto-update: folder Update sudah terkunci"]
    user = os.environ.get("USERNAME", "")
    rc, out = _run(["icacls", str(d), "/deny", f"{user}:(OI)(CI)(WD,AD,WEA,WA)"])
    if rc == 0:
        notes.append("auto-update: folder Update dikunci (deny write)")
    else:
        notes.append(f"auto-update: kunci folder gagal ({out.strip()[:140]})")
    return notes


def unlock_feed_folder() -> list[str]:
    d = update_dir()
    if not d.exists():
        return ["auto-update: folder Update tidak ada, tidak ada yang dibuka"]
    user = os.environ.get("USERNAME", "")
    rc, out = _run(["icacls", str(d), "/remove:d", user])
    if rc == 0:
        return ["auto-update: kunci folder Update dibuka"]
    return [f"auto-update: buka kunci gagal ({out.strip()[:140]})"]


def block(log: list[str] | None = None) -> list[str]:
    """Disable auto-update: hosts, launcher, folder ACL.

    The feed flip (layer 1) is applied by `native.apply()`, which runs as part
    of the patch, because it can only be written while Spotify is alive.
    """
    log = log if log is not None else []
    try:
        res = native.disable_auto_update(log)
        if not res["hosts"].get("ok"):
            log.append("auto-update: hosts butuh admin, dilewati (bukan masalah)")
    except Exception as exc:
        log.append(f"auto-update: native layer dilewati ({exc})")
    log.extend(lock_feed_folder())
    return log


def unblock(log: list[str] | None = None) -> list[str]:
    """Remove the persistent layers. The in-memory flip dies with the process."""
    log = log if log is not None else []
    log.extend(unlock_feed_folder())
    try:
        text = native.HOSTS_FILE.read_text(encoding="utf-8", errors="replace")
        if "# Hening: block Spotify auto-update" in text:
            head, _, _ = text.partition("# Hening: block Spotify auto-update")
            native.HOSTS_FILE.write_text(head.rstrip() + "\n", encoding="utf-8")
            log.append("auto-update: entri hosts Hening dihapus")
    except OSError as exc:
        log.append(f"auto-update: hosts tidak bisa dibersihkan ({exc})")
    return log


def status() -> dict:
    """Report every layer without changing anything."""
    try:
        nat = native.status()
    except Exception as exc:  # Spotify closed, frida missing, ...
        nat = {"running": False, "patched": False, "state": {}, "detail": str(exc)}
    flag = (nat.get("state") or {}).get("update")
    return {
        "launcher_running": launcher_running(),
        "feed_locked": acl_locked(),
        "feed_dir": str(update_dir()),
        "feed_exists": update_dir().exists(),
        "native": {
            "running": nat.get("running", False),
            "patched": nat.get("patched", False),
            "update_flag": flag,
            "error": nat.get("detail"),
        },
        # Layer 1 only exists while Spotify runs; it is a memory patch.
        "blocked": flag == "7" or acl_locked(),
    }


def main(argv: list[str] | None = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(
        prog="hening update",
        description="Matikan/nyalakan auto-update Spotify (native, tanpa ubah file)",
    )
    ap.add_argument(
        "action", choices=["status", "block", "unblock"], nargs="?", default="status"
    )
    ns = ap.parse_args(argv)

    log: list[str] = []
    if ns.action == "block":
        block(log)
    elif ns.action == "unblock":
        unblock(log)
    for line in log:
        print(line)

    st = status()
    print()
    print("Auto-update:", "MATI" if st["blocked"] else "AKTIF")
    print(f"  feed v2->v7     : {st['native']['update_flag'] or '-'}")
    print(f"  launcher jalan  : {'ya' if st['launcher_running'] else 'tidak'}")
    print(f"  folder terkunci : {'ya' if st['feed_locked'] else 'tidak'}")
    if st["native"].get("error"):
        print(f"  native catatan  : {st['native']['error'][:120]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

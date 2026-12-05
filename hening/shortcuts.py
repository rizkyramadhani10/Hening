"""Install/uninstall: make every Spotify shortcut start through Hening.

Why shortcut rewriting and not an autostart agent
-------------------------------------------------
An autostart agent is a resident process: it polls, it burns CPU, and under
pythonw each `tasklist` flashes a console window. The user rejected that, and
rightly. There is a better place to hook: the shortcut the user already clicks.

Rewriting the .lnk means:
  - nothing runs until Spotify is actually launched
  - the launcher exits in ~1.2 s and leaves no process behind
  - no polling, no timer, no service, no window
  - "one click, forever" from the user's side, which is the whole ask

The launcher itself (hening/launch.py) spawns Spotify suspended, patches, and
resumes, so the patch is in place before the first instruction runs.

Coverage
--------
Desktop, Start menu, and the taskbar pin. The taskbar pin is the one users
actually click, so it must be included or the install looks broken. Each
original target is saved to `%APPDATA%\\Hening\\shortcuts.json` first, so
`uninstall` restores the exact prior state.

COM note
--------
WScript.Shell is driven through PowerShell rather than pywin32: pywin32 is a
compiled wheel that is not present in this interpreter, and pulling a build
toolchain in for three .lnk edits is not worth it. PowerShell is guaranteed on
Windows and this runs once, at install time, so a brief window is irrelevant.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0
STATE_NAME = "shortcuts.json"


def _state_path() -> Path:
    from .agent import log_dir

    return log_dir() / STATE_NAME


def _launcher_target() -> tuple[str, str]:
    """(exe, arguments) that the shortcut should point at."""
    exe = Path(sys.executable)
    pythonw = exe.with_name("pythonw.exe")
    exe = pythonw if pythonw.exists() else exe
    root = Path(__file__).resolve().parent.parent
    # A tiny launcher script with the repo root baked in, because the shortcut
    # has no working directory and `-m hening.launch` would not resolve.
    d = _state_path().parent
    d.mkdir(parents=True, exist_ok=True)
    boot = d / "launch_spotify.py"
    boot.write_text(
        "import sys\n"
        f"sys.path.insert(0, {str(root)!r})\n"
        "from hening.launch import main\n"
        "raise SystemExit(main())\n",
        encoding="utf-8",
    )
    return str(exe), f'"{boot}"'


def _ps(script: str) -> tuple[int, str]:
    r = subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
        capture_output=True,
        text=True,
        creationflags=NOWIN,
    )
    return r.returncode, (r.stdout or "") + (r.stderr or "")


def _find_shortcuts() -> list[Path]:
    env = os.path.expandvars
    pats = [
        env(r"%APPDATA%\Microsoft\Windows\Start Menu\Programs\Spotify.lnk"),
        env(r"%APPDATA%\Microsoft\Windows\Start Menu\Programs\**\Spotify*.lnk"),
        env(r"%USERPROFILE%\Desktop\Spotify*.lnk"),
        env(r"%PUBLIC%\Desktop\Spotify*.lnk"),
        env(
            r"%APPDATA%\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Spotify*.lnk"
        ),
    ]
    seen: dict[str, Path] = {}
    for pat in pats:
        for p in Path().glob(pat) if False else _glob(pat):
            seen[str(p).lower()] = p
    return sorted(seen.values())


def _glob(pattern: str) -> list[Path]:
    import glob as g

    return [Path(x) for x in g.glob(pattern, recursive=True)]


def _read_lnk(path: Path) -> dict | None:
    ps = (
        "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('"
        + str(path).replace("'", "''")
        + "');"
        "Write-Output ($s.TargetPath + \"`n\" + $s.Arguments + \"`n\" + "
        "$s.WorkingDirectory + \"`n\" + $s.IconLocation)"
    )
    rc, out = _ps(ps)
    if rc != 0:
        return None
    parts = out.replace("\r\n", "\n").split("\n")
    while len(parts) < 4:
        parts.append("")
    return {
        "target": parts[0].strip(),
        "args": parts[1].strip(),
        "cwd": parts[2].strip(),
        "icon": parts[3].strip(),
    }


def _write_lnk(path: Path, target: str, args: str, cwd: str, icon: str) -> bool:
    def q(s: str) -> str:
        return s.replace("'", "''")

    ps = (
        "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('"
        + q(str(path))
        + "');"
        f"$s.TargetPath='{q(target)}';"
        f"$s.Arguments='{q(args)}';"
        f"$s.WorkingDirectory='{q(cwd)}';"
        f"$s.IconLocation='{q(icon)}';"
        "$s.Save()"
    )
    rc, _ = _ps(ps)
    return rc == 0


def installed() -> bool:
    p = _state_path()
    if not p.exists():
        return False
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return False
    return bool(data.get("wired"))


def install(log: list[str] | None = None) -> list[str]:
    log = log if log is not None else []
    from .common import spotify_dir

    # Migrate away from the retired resident-agent design. An old install left
    # an HKCU Run value and a Startup .vbs that would keep launching a polling
    # process next to this launcher. Removing them here means an upgrade is a
    # single click, not a manual cleanup.
    try:
        from . import agent as ag

        if ag.status().get("installed"):
            ag.remove(log)
            log.append("shortcut: autostart agent lama dicabut")
    except Exception as exc:
        log.append(f"shortcut: cek agent lama dilewati ({exc})")

    exe, args = _launcher_target()
    log.append(f"shortcut: launcher {exe} {args}")

    shorts = _find_shortcuts()
    if not shorts:
        log.append("shortcut: tidak ada .lnk Spotify ditemukan")
        return log

    state: dict = {"wired": True, "items": {}}
    if _state_path().exists():
        try:
            state = json.loads(_state_path().read_text(encoding="utf-8"))
            state["wired"] = True
        except Exception:
            pass
    items = state.setdefault("items", {})

    sp_icon = str(spotify_dir() / "Spotify.exe")
    for lnk in shorts:
        key = str(lnk).lower()
        if key not in items:
            before = _read_lnk(lnk)
            if before is None:
                log.append(f"shortcut: gagal baca {lnk.name}")
                continue
            items[key] = {"path": str(lnk), "before": before}
        if _write_lnk(lnk, exe, args, str(spotify_dir()), f"{sp_icon},0"):
            log.append(f"shortcut: {lnk.parent.name}\\{lnk.name} -> Hening")
        else:
            log.append(f"shortcut: gagal tulis {lnk.name}")

    _state_path().write_text(json.dumps(state, indent=1), encoding="utf-8")
    log.append(f"shortcut: {len(items)} shortcut terpasang, state {_state_path()}")
    return log


def uninstall(log: list[str] | None = None) -> list[str]:
    log = log if log is not None else []
    p = _state_path()
    if not p.exists():
        log.append("shortcut: tidak ada state, tidak ada yang dipulihkan")
        return log
    try:
        state = json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        log.append("shortcut: state rusak, dilewati")
        return log
    for item in (state.get("items") or {}).values():
        path = Path(item["path"])
        b = item.get("before") or {}
        if not b.get("target"):
            continue
        if _write_lnk(
            path,
            b.get("target", ""),
            b.get("args", ""),
            b.get("cwd", ""),
            b.get("icon", ""),
        ):
            log.append(f"shortcut: {path.name} dipulihkan")
        else:
            log.append(f"shortcut: gagal pulihkan {path.name}")
    state["wired"] = False
    p.write_text(json.dumps(state, indent=1), encoding="utf-8")
    return log


def status() -> dict:
    p = _state_path()
    if not p.exists():
        return {"installed": False, "count": 0, "state": str(p)}
    try:
        state = json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return {"installed": False, "count": 0, "state": str(p)}
    # `items` is kept after an uninstall on purpose: it holds the original
    # shortcut targets that a re-install and the undo both need. It therefore
    # must not be reported as an active wiring, or the status line claims the
    # shortcuts are still pointed at Hening when they are not.
    wired = bool(state.get("wired"))
    return {
        "installed": wired,
        "count": len(state.get("items") or {}) if wired else 0,
        "state": str(p),
    }


def main(argv: list[str] | None = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(prog="hening shortcuts")
    ap.add_argument("action", choices=["install", "uninstall", "status"], nargs="?", default="status")
    ns = ap.parse_args(argv)
    out: list[str] = []
    if ns.action == "install":
        install(out)
    elif ns.action == "uninstall":
        uninstall(out)
    for line in out:
        print(line)
    st = status()
    print(f"  terpasang: {'ya' if st['installed'] else 'tidak'} ({st['count']} shortcut)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

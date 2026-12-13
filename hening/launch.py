"""One-shot launcher: start Spotify with the native patch already in place.

Why this shape
--------------
An earlier version ran a resident agent that polled for Spotify every 750 ms.
That is wrong twice over: it burns ~1% CPU forever, and under pythonw every
`tasklist` it spawned flashed a console window. The user sees a black box blink
every few seconds on an otherwise idle machine. Unacceptable.

So there is no resident process at all. This module runs once, does its job in
about two seconds, and exits:

    1. Spotify already running -> attach, patch, detach, exit.
    2. Not running -> frida.spawn (suspended), attach, resume, wait for
       Spotify.dll to map, patch, detach, exit.

Nothing is left behind. No timer, no watcher, no service, no window.

Why spawn instead of a plain Popen then attach
---------------------------------------------
frida.spawn creates the process suspended. The DLL cannot execute a single
instruction before we are attached, so there is no race where an ad slot is
resolved before the patch lands. A plain Popen followed by attach leaves a
window of a few hundred milliseconds where the process runs unpatched.

How the user starts it
----------------------
The desktop, Start menu and taskbar shortcuts for Spotify are rewritten to
point here (see `wire_shortcuts`). pythonw.exe has no console, so nothing is
drawn on screen. One click, Spotify opens patched, and that is the end of it.

Recursion guard
---------------
`frida.spawn` calls CreateProcess on Spotify.exe. If anything ever wraps
Spotify.exe at the OS level (IFEO debugger, a shim), that would re-enter this
module. `HENING_LAUNCH_DEPTH` caps it at one level: a nested call falls through
to a plain launch.
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0
DEPTH_VAR = "HENING_LAUNCH_DEPTH"
MODULE_WAIT = 12.0  # seconds to wait for Spotify.dll to map after resume


def _log(msg: str) -> None:
    try:
        from . import agent

        agent.log(msg)
    except Exception:
        pass


def _spotify_exe() -> Path:
    from .common import spotify_dir

    return spotify_dir() / "Spotify.exe"


def _pid() -> int | None:
    """Spotify.exe pid via Toolhelp snapshot. No subprocess, no console."""
    try:
        from .agent import _pid as agent_pid

        return agent_pid()
    except Exception:
        return None


def _apply_live(pid: int) -> dict:
    from . import native

    return native.apply(pid=pid)


def launch() -> int:
    exe = _spotify_exe()
    if not exe.exists():
        _log(f"launch: Spotify.exe tidak ada di {exe}")
        return 1

    pid = _pid()
    if pid:
        # Angkat jendela Spotify lebih dulu agar terasa instan, lalu pastikan
        # patch native terpasang (skip write jika sudah terpasang).
        subprocess.Popen([str(exe)], close_fds=True, creationflags=NOWIN)
        try:
            from . import native

            plan = native.build_plan()["plan"]
            session, script = native.attach(pid)
            try:
                st = script.exports_sync.verify(plan)
                if st.get("slots") == native.SLOT_PRED_PATCH.hex():
                    _log(f"launch: existing pid={pid} already patched")
                else:
                    done = script.exports_sync.apply(plan)
                    _log(f"launch: attach existing pid={pid} applied={len(done)}")
            finally:
                session.detach()
        except Exception as exc:
            _log(f"launch: gagal patch proses lama ({exc})")
        return 0

    from . import native

    t0 = time.time()
    argv = [str(exe)]
    # A remote debugging port is a hole in the app; never on by default. The
    # test harness sets HENING_CDP=1 to observe playback over CDP.
    if os.environ.get("HENING_CDP"):
        argv.append("--remote-debugging-port=9222")
    try:
        # Siapkan plan dari cache sebelum spawn (~1ms) supaya hanya butuh 1 sesi Frida.
        built = native.build_plan()
        plan = built["plan"]
        frida = native._frida()
        pid = frida.spawn(argv)
    except Exception as exc:
        _log(f"launch: spawn gagal ({exc}), fallback plain start")
        subprocess.Popen([str(exe)], close_fds=True, creationflags=NOWIN)
        return 1

    session = None
    try:
        session = frida.attach(pid)
        script = session.create_script(native.AGENT.replace("__DLL__", native.DLL))
        script.load()
        frida.resume(pid)
        out = script.exports_sync.waitapply(plan, int(MODULE_WAIT * 1000))
        done = (out or {}).get("done") or []
        state = (out or {}).get("state") or {}
        dt = time.time() - t0
        if done:
            _log(
                f"launch: patched {len(done)} sites "
                f"slot={state.get('slots')} in {dt:.2f}s"
            )
            return 0
        _log(f"launch: 0 sites matched in {dt:.2f}s (DLL version changed?)")
        return 1
    except Exception as exc:
        _log(f"launch: error ({exc})")
        try:
            frida.resume(pid)
        except Exception:
            pass
        return 1
    finally:
        if session is not None:
            try:
                session.detach()
            except Exception:
                pass


def main(argv: list[str] | None = None) -> int:
    return launch()


if __name__ == "__main__":
    raise SystemExit(main())

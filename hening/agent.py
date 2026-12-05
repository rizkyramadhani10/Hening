"""Hening agent: keeps the native patch applied for the life of the machine.

Why this exists
---------------
The native patch writes to `Spotify.dll` *in memory*. That is the only way to
do it: `Spotify.exe` calls WinVerifyTrust on the DLL before mapping it, so any
byte change on disk aborts startup with FATAL bootstrap_win.cc:189. Proved by
stripping the certificate table, stubbing the verify function and rewriting the
update endpoint; all three died.

The cost of that choice is that the patch dies when Spotify exits. SpotX looks
permanent because it only edits `xpui.spa`, a JS bundle, which needs no
signature. Its DLL patches do not exist for 1.3.x, which is exactly why ads
still get through there.

This agent closes the gap. Install it once; it starts at logon, waits for
Spotify, and applies the patch within about a second of the process appearing.
From the user's side the install is one click and the patch is permanent.

Design
------
- Single instance, enforced with a named mutex, so a manual run and the
  scheduled task cannot fight over the same Frida session.
- Idle cost is one `tasklist` call per second when Spotify is closed, and one
  byte read per 20 s when it is open and already patched.
- Re-applies after a Spotify restart, after a crash, and after the user signs
  out and back in.
- Writes a small rotating log to %APPDATA%\\Hening\\agent.log so a failure is
  diagnosable without a console.
"""

from __future__ import annotations

import ctypes
import os
import subprocess
import sys
import time
from pathlib import Path

MUTEX_NAME = "Global\\HeningAgentSingleton"
LOG_MAX = 256 * 1024
POLL_CLOSED = 1.0  # seconds between process checks while Spotify is down
POLL_OPEN = 3.0  # idle check while Spotify is up and patched
SLICE = 0.75  # wake granularity; 6.7ms scan per tick is ~0.9% CPU

# Cached kernel32 handle and the PROCESSENTRY32W type, built once on first use.
_K32: tuple | None = None


def log_dir() -> Path:
    base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(base) / "Hening"


def log_path() -> Path:
    return log_dir() / "agent.log"


def log(msg: str) -> None:
    try:
        d = log_dir()
        d.mkdir(parents=True, exist_ok=True)
        p = log_path()
        if p.exists() and p.stat().st_size > LOG_MAX:
            p.unlink(missing_ok=True)
        stamp = time.strftime("%Y-%m-%d %H:%M:%S")
        with open(p, "a", encoding="utf-8") as f:
            f.write(f"{stamp}  {msg}\n")
    except OSError:
        pass


def acquire_mutex() -> bool:
    """True when this process owns the singleton mutex."""
    try:
        k32 = ctypes.windll.kernel32
        k32.CreateMutexW(None, False, MUTEX_NAME)
        return k32.GetLastError() != 183  # ERROR_ALREADY_EXISTS
    except Exception:
        return True  # not Windows: run anyway rather than refuse to work


def _pid() -> int | None:
    """Find Spotify.exe without spawning a process.

    native._pid() shells out to tasklist, which costs tens of milliseconds and,
    under pythonw, flashes a console window. The agent polls several times a
    second, so both matter. A Toolhelp snapshot is one syscall pair, microseconds,
    and no window. The WinDLL handle is cached: loading it per call was 6.7 ms.
    """
    global _K32
    try:
        if _K32 is None:
            import ctypes
            from ctypes import wintypes

            k = ctypes.WinDLL("kernel32", use_last_error=True)

            class PROCESSENTRY32W(ctypes.Structure):
                _fields_ = [
                    ("dwSize", wintypes.DWORD),
                    ("cntUsage", wintypes.DWORD),
                    ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.POINTER(ctypes.c_ulong)),
                    ("th32ModuleID", wintypes.DWORD),
                    ("cntThreads", wintypes.DWORD),
                    ("th32ParentProcessID", wintypes.DWORD),
                    ("pcPriClassBase", ctypes.c_long),
                    ("dwFlags", wintypes.DWORD),
                    ("szExeFile", wintypes.WCHAR * 260),
                ]

            k.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
            k.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
            k.Process32FirstW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
            k.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
            k.CloseHandle.argtypes = [wintypes.HANDLE]
            _K32 = (k, ctypes, wintypes, PROCESSENTRY32W)

        k, ctypes, wintypes, PROCESSENTRY32W = _K32
        TH32CS_SNAPPROCESS = 0x00000002
        INVALID = ctypes.c_void_p(-1).value
        snap = k.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
        if not snap or snap == INVALID:
            return None
        try:
            e = PROCESSENTRY32W()
            e.dwSize = ctypes.sizeof(PROCESSENTRY32W)
            if not k.Process32FirstW(snap, ctypes.byref(e)):
                return None
            while True:
                if e.szExeFile.lower() == "spotify.exe":
                    return int(e.th32ProcessID)
                if not k.Process32NextW(snap, ctypes.byref(e)):
                    return None
        finally:
            k.CloseHandle(snap)
    except Exception:
        from . import native

        return native._pid()


def _apply_once() -> str:
    """Return a short status string for the log."""
    from . import native

    try:
        st = native.status()
    except Exception as exc:
        return f"status failed: {exc}"
    if st.get("patched"):
        return "already patched"
    try:
        res = native.apply()
    except Exception as exc:
        return f"apply failed: {exc}"
    if res.get("ok"):
        return f"patched {len(res['applied'])} sites slot={res['state'].get('slots')}"
    return "apply matched 0 sites (DLL version changed?)"

def run(once: bool = False) -> int:
    if not acquire_mutex():
        log("another agent instance is already running, exiting")
        return 0
    log(f"agent start pid={os.getpid()} exe={sys.executable}")
    last_pid: int | None = None
    last_check = 0.0
    while True:
        pid = _pid()
        now = time.monotonic()
        if pid:
            if pid != last_pid:
                # A new process: the memory patch died with the old one, so
                # apply immediately instead of waiting for the idle timer.
                log(f"spotify detected pid={pid}, patching")
                msg = _apply_once()
                log(msg)
                last_pid = pid
                last_check = now
                if once:
                    return 0
            elif now - last_check >= POLL_OPEN:
                # Same process: confirm the bytes are still there. A crash and
                # relaunch inside POLL_OPEN is caught by the pid change above.
                msg = _apply_once()
                if msg != "already patched":
                    log(msg)
                last_check = now
        else:
            if last_pid is not None:
                log("spotify closed")
                last_pid = None
            if once:
                log("spotify not running, nothing to do")
                return 1
        time.sleep(SLICE)


# --------------------------------------------------------------------------
# Install / remove / status (logon autostart, no admin required)
# --------------------------------------------------------------------------
#
# A scheduled task with /SC ONLOGON needs elevation, which would put a UAC
# prompt in front of a one-click install. Two user-level hooks do the same job
# and never prompt:
#   1. HKCU\...\Run value, the canonical per-user autostart.
#   2. A .vbs in the Startup folder, which survives Run-key cleaners.
# The mutex makes the duplicate harmless: the second copy exits immediately.

RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
RUN_VALUE = "HeningAgent"
LAUNCHER_NAME = "agent_launch.py"


def _pythonw() -> str:
    exe = Path(sys.executable)
    cand = exe.with_name("pythonw.exe")
    return str(cand if cand.exists() else exe)


def _write_launcher() -> Path:
    """A standalone launcher, because autostart runs with an unknown cwd.

    `pythonw -m hening.agent` fails there: the package is not on sys.path and
    there is no working directory. A launcher with the repo root baked in is
    the only reliable form.
    """
    root = Path(__file__).resolve().parent.parent
    d = log_dir()
    d.mkdir(parents=True, exist_ok=True)
    p = d / LAUNCHER_NAME
    body = (
        "import sys\n"
        f"sys.path.insert(0, {str(root)!r})\n"
        "from hening.agent import run\n"
        "raise SystemExit(run(once=False))\n"
    )
    p.write_text(body, encoding="utf-8")
    return p


def _task_cmd() -> str:
    return f'"{_pythonw()}" "{_write_launcher()}"'


def _startup_dir() -> Path:
    appdata = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(appdata) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup"


def _startup_vbs() -> Path:
    return _startup_dir() / "HeningAgent.vbs"


def _run_key_set() -> bool:
    try:
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_READ
        ) as k:
            winreg.QueryValueEx(k, RUN_VALUE)
            return True
    except OSError:
        return False


def installed() -> bool:
    return _run_key_set() or _startup_vbs().exists()


def install(log: list[str] | None = None) -> list[str]:
    log = log if log is not None else []
    cmd = _task_cmd()
    launcher = _write_launcher()
    log.append(f"agent: launcher ditulis {launcher}")

    # 1. HKCU Run key.
    try:
        import winreg

        with winreg.CreateKeyEx(
            winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE
        ) as k:
            winreg.SetValueEx(k, RUN_VALUE, 0, winreg.REG_SZ, cmd)
        log.append("agent: autostart HKCU\\Run terpasang (start saat login)")
    except OSError as exc:
        log.append(f"agent: gagal tulis Run key ({exc})")

    # 2. Startup folder shortcut, no console window.
    try:
        sd = _startup_dir()
        sd.mkdir(parents=True, exist_ok=True)
        vbs = _startup_vbs()
        vbs.write_text(
            'Set s = CreateObject("WScript.Shell")\r\n'
            f's.Run "{cmd.replace(chr(34), chr(34) * 2)}", 0, False\r\n',
            encoding="utf-8",
        )
        log.append(f"agent: Startup shortcut terpasang {vbs.name}")
    except OSError as exc:
        log.append(f"agent: gagal tulis Startup ({exc})")

    if not installed():
        log.append("agent: TIDAK terpasang, cek izin folder profil")
        return log

    # Start it now so the user does not have to sign out to get protection.
    try:
        subprocess.Popen(
            [_pythonw(), str(launcher)],
            cwd=str(Path(__file__).resolve().parent.parent),
            close_fds=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        log.append("agent: dijalankan sekarang")
    except OSError as exc:
        log.append(f"agent: gagal start sekarang ({exc})")
    return log


def remove(log: list[str] | None = None) -> list[str]:
    log = log if log is not None else []
    try:
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE
        ) as k:
            winreg.DeleteValue(k, RUN_VALUE)
        log.append("agent: Run key dihapus")
    except OSError:
        log.append("agent: Run key memang tidak ada")
    vbs = _startup_vbs()
    if vbs.exists():
        vbs.unlink(missing_ok=True)
        log.append("agent: Startup shortcut dihapus")
    log.append("agent: patch tidak lagi otomatis setelah Spotify ditutup")
    return log


def status() -> dict:
    from . import native

    # Is an agent alive? Try the mutex: if it is already owned, another
    # instance is running. No process listing, no console window.
    running = False
    try:
        import ctypes

        k32 = ctypes.windll.kernel32
        h = k32.CreateMutexW(None, False, MUTEX_NAME)
        running = k32.GetLastError() == 183  # ERROR_ALREADY_EXISTS
        if h:
            k32.CloseHandle(h)
    except Exception:
        running = False
    try:
        nat = native.status()
    except Exception as exc:
        nat = {"running": False, "patched": False, "detail": str(exc)}
    return {
        "installed": installed(),
        "running": running,
        "log": str(log_path()),
        "spotify": nat,
    }


def main(argv: list[str] | None = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(prog="hening agent", description="Patch native otomatis")
    ap.add_argument(
        "action", choices=["run", "once", "install", "remove", "status"], nargs="?", default="status"
    )
    ns = ap.parse_args(argv)
    if ns.action == "run":
        return run(once=False)
    if ns.action == "once":
        return run(once=True)
    out: list[str] = []
    if ns.action == "install":
        install(out)
    elif ns.action == "remove":
        remove(out)
    for line in out:
        print(line)
    st = status()
    print(f"  terpasang : {'ya' if st['installed'] else 'tidak'}")
    print(f"  berjalan  : {'ya' if st['running'] else 'tidak'}")
    sp = st["spotify"]
    print(f"  spotify   : {'jalan' if sp.get('running') else 'mati'}")
    print(f"  patch     : {'terpasang' if sp.get('patched') else 'belum'}")
    print(f"  log       : {st['log']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

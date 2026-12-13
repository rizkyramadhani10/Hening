"""Cek versi Spotify terbaru (dari loadspot) dan status patch lokal.

Semua pakai stdlib (urllib), tanpa dependency. Sumber versi:
``https://loadspot.vercel.app/versions.json``. Worker-nya kadang 503; ada retry
dan cache lokal supaya GUI tidak menggantung.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request

from . import spa, common

try:  # own imports zipfile + the gate table; keep versions usable if it breaks
    from . import own as _own
except Exception:  # pragma: no cover
    _own = None

VERSIONS_URL = "https://loadspot.vercel.app/versions.json"
RECOMMENDED_VERSION = "1.3.12.2781"
CACHE_MAX_AGE = 6 * 3600  # detik
TIMEOUT = 20


def _cache_path() -> str:
    return os.path.join(os.path.expanduser("~"), ".hening-versions.json")


def _http_json(url: str) -> dict | list:
    req = urllib.request.Request(url, headers={"User-Agent": "hening/1.0"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        return json.loads(r.read().decode("utf-8"))


def _parse_versions(raw) -> tuple[list[str], dict[str, dict]]:
    """loadspot mengirim dict {versi: {fullversion, win:{x64:{url,date,size}}, ...}}.

    Kembalikan (daftar versi terbaru-dulu, dict detail).
    """
    if isinstance(raw, dict):
        # bentuk nyata: {"1.3.12.2781": {"fullversion": ..., "win": {...}}}
        if any(isinstance(v, dict) for v in raw.values()):
            detail = {k: v for k, v in raw.items() if isinstance(v, dict)}
            try:
                keys = sorted(detail, key=common.version_tuple, reverse=True)
            except Exception:
                keys = list(detail)
            return keys, detail
        # bentuk pembungkus: {"versions": [...]}
        items = raw.get("versions") or raw.get("items") or []
    else:
        items = raw
    vs, detail = [], {}
    for it in items or []:
        if isinstance(it, str):
            vs.append(it)
        elif isinstance(it, dict):
            v = it.get("version") or it.get("name") or it.get("tag")
            if v:
                vs.append(str(v))
                detail[str(v)] = it
    return vs, detail


def fetch_versions(force: bool = False) -> dict:
    """Kembalikan {'ok': bool, 'versions': [...], 'source': 'net'|'cache', 'error': str|None}.

    ``versions`` = daftar string versi terbaru-dulu (max 20).
    """
    cache = _cache_path()
    if not force and os.path.isfile(cache):
        try:
            age = time.time() - os.path.getmtime(cache)
            if age < CACHE_MAX_AGE:
                d = json.loads(open(cache, encoding="utf-8").read())
                d["source"] = "cache"
                return d
        except Exception:
            pass

    last_err = None
    for attempt in range(3):
        try:
            raw = _http_json(VERSIONS_URL)
            vs, detail = _parse_versions(raw)
            vs = vs[:20]
            out = {"ok": bool(vs), "versions": vs, "detail": detail, "error": None, "ts": int(time.time())}
            try:
                open(cache, "w", encoding="utf-8").write(json.dumps(out))
            except Exception:
                pass
            out["source"] = "net"
            return out
        except Exception as e:
            last_err = f"{type(e).__name__}: {e}"
            time.sleep(1.5 * (attempt + 1))

    if os.path.isfile(cache):
        try:
            d = json.loads(open(cache, encoding="utf-8").read())
            d["source"] = "cache"
            d["error"] = last_err
            return d
        except Exception:
            pass
    return {"ok": False, "versions": [], "error": last_err, "source": "none"}


def compatible_installer(arch: str | None = None) -> dict:
    """Cari URL installer Spotify Windows yang kompatibel dengan Hening."""
    import platform

    if not arch:
        m = platform.machine().lower()
        arch = "arm64" if ("arm64" in m or "aarch64" in m) else "x64"

    d = fetch_versions(force=False)
    detail = d.get("detail") or {}
    if RECOMMENDED_VERSION not in detail:
        d = fetch_versions(force=True)
        detail = d.get("detail") or {}

    picks = [RECOMMENDED_VERSION] + [v for v in (d.get("versions") or []) if v != RECOMMENDED_VERSION]
    for ver in picks:
        info = detail.get(ver) or {}
        win = (info.get("win") or {}).get(arch) or {}
        url = win.get("url")
        if url:
            return {
                "ok": True,
                "version": ver,
                "recommended": ver == RECOMMENDED_VERSION,
                "arch": arch,
                "url": url,
                "size": int(win.get("size") or 0),
                "date": win.get("date") or "",
            }
    return {"ok": False, "error": d.get("error") or "URL installer tidak ditemukan."}


def download_installer(url: str, dest, on_progress=None):
    """Unduh installer ke ``dest`` secara streaming (stdlib urllib)."""
    from pathlib import Path

    dest_p = Path(dest)
    dest_p.parent.mkdir(parents=True, exist_ok=True)
    part = dest_p.with_suffix(dest_p.suffix + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": "hening/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        total = int(r.headers.get("Content-Length") or 0)
        got = 0
        with open(part, "wb") as fh:
            while True:
                chunk = r.read(65536)
                if not chunk:
                    break
                fh.write(chunk)
                got += len(chunk)
                if on_progress:
                    on_progress(got, total)
    part.replace(dest_p)
    return dest_p


def _layout_of(spa_path) -> str:
    """'split' (1.3.x) atau 'bundle' (1.2.x), atau 'unknown'."""
    from pathlib import Path

    try:
        with spa.open_spa(Path(spa_path)) as zf:
            names = set(zf.namelist())
        if any(n.startswith("dwp-") or n == "xpui-snapshot.js" for n in names):
            return "split"
        if "xpui.js" in names:
            return "bundle"
    except Exception:
        pass
    return "unknown"


def _inspect_spa(p, want_gates: bool) -> dict:
    """Satu kali buka xpui.spa untuk membaca layout, patched, recap, dan gates."""
    info = {
        "layout": "unknown",
        "patched": False,
        "recap": False,
        "gates": {"ok": False, "present": [], "missing": [], "total": 0},
        "error": None,
    }
    try:
        with spa.open_spa(p) as zf:
            names = set(zf.namelist())
            if any(n.startswith("dwp-") or n == "xpui-snapshot.js" for n in names):
                info["layout"] = "split"
            elif "xpui.js" in names:
                info["layout"] = "bundle"

            entry = "xpui.js" if "xpui.js" in names else ("xpui-snapshot.js" if "xpui-snapshot.js" in names else None)
            if entry is not None:
                entry_js = spa.read_entry(zf, entry) or ""
                info["patched"] = any(m in entry_js for m in (spa.MARKER,) + spa.LEGACY_MARKERS)
                info["recap"] = spa.RECAP_TAG in entry_js

            if want_gates and _own is not None:
                checks = _own.AD_GATE_CHECKS
                if entry is None:
                    info["gates"] = {"ok": False, "present": [], "missing": [c[0] for c in checks], "total": len(checks)}
                else:
                    blobs = [entry_js] + [
                        zf.read(n).decode("utf-8", "replace")
                        for n in names
                        if n.endswith(".js") and n != entry
                    ]
                    present, missing = [], []
                    for label, needle in checks:
                        (present if any(needle in b for b in blobs) else missing).append(label)
                    info["gates"] = {"ok": not missing, "present": present, "missing": missing, "total": len(checks)}
    except Exception as e:
        info["error"] = f"baca xpui.spa: {e}"
    return info


def report(check_remote: bool = False) -> dict:
    """Gabungan status lokal + (opsional) versi remote.

    Kunci: installed, latest, update_available, patched, backup, layout,
    remote_ok, remote_error, source.
    """
    p = common.xpui_spa_path()
    installed = common.spotify_version()
    insp = _inspect_spa(p, want_gates=True)
    out = {
        "installed": installed,
        "latest": None,
        "update_available": None,
        "patched": insp["patched"],
        "recap": insp["recap"],
        "backup": spa.has_backup(p),
        "layout": insp["layout"],
        "path": p,
        "remote_ok": False,
        "remote_error": insp["error"],
        "source": "none",
        "versions": [],
        "gates": insp["gates"],
    }

    if check_remote:
        d = fetch_versions(force=True)
        out["remote_ok"] = bool(d.get("ok"))
        out["remote_error"] = d.get("error")
        out["source"] = d.get("source", "none")
        out["versions"] = d.get("versions", [])
        if out["versions"]:
            out["latest"] = out["versions"][0]
            if installed:
                out["update_available"] = common.version_tuple(out["latest"]) > common.version_tuple(installed)
    return out


def main() -> int:
    import argparse

    ap = argparse.ArgumentParser(description="Cek versi Spotify + status patch")
    ap.add_argument("--remote", action="store_true", help="tanya server (default: cache saja)")
    ns = ap.parse_args()
    r = report(check_remote=ns.remote)
    print(f"Terpasang      : {r['installed'] or 'tidak terdeteksi'}")
    print(f"Layout bundle  : {r['layout']}")
    print(f"Sudah dipatch  : {'ya' if r['patched'] else 'belum'}")
    print(f"Wrapped lokal  : {'ya' if r['recap'] else 'belum'}")
    print(f"Backup ORI ada : {'ya' if r['backup'] else 'tidak'}")
    if ns.remote:
        if r["remote_ok"]:
            print(f"Terbaru        : {r['latest']}")
            print(f"Perlu update   : {'ya' if r['update_available'] else 'tidak'}")
        else:
            print(f"Terbaru        : gagal ({r['remote_error']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

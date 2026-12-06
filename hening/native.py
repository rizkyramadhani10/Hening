"""Native layer for Hening: patch Spotify.dll in memory, leave the file signed.

Why memory and not the file
---------------------------
Spotify 1.3.x ships a packed launcher (Spotify.exe) that verifies Spotify.dll
through WinVerifyTrust against a SHA1 allowlist before it maps the DLL. Any byte
change in the file aborts startup with

    FATAL bootstrap_win.cc:189 Failed ...Spotify.dll certificate checks:
    Certificate 0: WinVerifyTrust failed (-2146869232)

and zeroing the PE Certificate Table (the trick SpotX uses) makes it worse: the
file reports as unsigned and the check fails the same way. SpotX itself cannot
patch 1.3.x at all, its patch ranges stop at 1.2.93.

Patching the mapped image sidesteps the whole problem. The file on disk stays
byte-identical and Valid, the loader is happy, and the patch lands in private
pages after the DLL is mapped. Frida attaches to the live process and flips the
bytes; nothing is written to disk.

Patch sites (Spotify 1.3.12.2781, verified against a pristine DLL)
-------------------------------------------------------------------
block_slots     RVA 0x1419d7c + 0x0D  48 8B D9 -> EB 23 90
                Ad-slot predicate. Original reads two config bytes and falls
                through to "slot allowed". The jmp lands directly on the
                xor al,al / ret epilogue so the predicate always returns false,
                killing the gRPC ad-slot response at parse time.

block_gabo      RVA 0x1bebe78 / 0x1bec010 / 0x1bf7e70   gabo -> dodo
                Ad-service endpoint redirect.

block_update    RVA of "desktop-update/v2" + 15   v2 -> v7
                Update feed version bump; the v7 endpoint does not serve this
                build, so the updater reports "up to date" forever.

All three are discovered by signature, not by hardcoded offset, so a minor
Spotify build that keeps the same code shape still patches cleanly.
"""

from __future__ import annotations

import json
import re
import struct
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

# Every subprocess this module spawns is a console tool (tasklist, taskkill).
# When the caller is pythonw.exe there is no console to inherit, so Windows
# allocates one per call and the user sees a black window blink. CREATE_NO_WINDOW
# suppresses that. It must be applied at every call site, hence one constant.
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0

SPOTIFY_DIR = Path.home() / "AppData" / "Roaming" / "Spotify"
DLL = "Spotify.dll"

# Anchor string that only exists in the ad-slot mapper function.
SLOT_ANCHOR = b"slot_is_disabled"
UPDATE_ANCHOR = b"desktop-update/v2"
GABO = b"gabo"
DODO = b"dodo"

# Compact x64 predicate shape, straight out of SpotX's block_slots locator.
# 40 53                 push rbx
# 48 83 EC 20           sub  rsp,0x20
# 80 B9 D9 00 00 00 00  cmp  byte [rcx+0xd9],0
# 48 8B D9              mov  rbx,rcx          <-- patch site, +0x0D
# ...
# 48 83 C4 20 5B C3     add rsp,0x20 / pop rbx / ret
SLOT_PRED_PROLOGUE = bytes.fromhex("40534883EC2080B9D900000000")
SLOT_PRED_PATCH = bytes.fromhex("EB2390")
SLOT_PRED_ORIGINAL = bytes.fromhex("488BD9")

# x64 pattern that calls the predicate and branches on its return value:
#   E8 ?? ?? ?? ??   call predicate
#   84 C0            test al,al
#   75 ??            jne  (slot allowed)
#   BA ?? ?? ?? ??   mov  edx, <enum>
SLOT_CALL_A = re.compile(rb"\xe8....\x84\xc0\x75.\xba(....)", re.S)
SLOT_CALL_B = re.compile(rb"\xe8....\x84\xc0\x0f\x85....\xba(....)", re.S)


# --------------------------------------------------------------------------
# PE helpers
# --------------------------------------------------------------------------

def _pe_layout(raw: bytes) -> dict[str, Any]:
    """Minimal PE parse: section table + .pdata runtime function ranges."""
    e = struct.unpack_from("<I", raw, 0x3C)[0]
    if raw[e : e + 4] != b"PE\0\0":
        raise RuntimeError("not a PE file")
    nsec = struct.unpack_from("<H", raw, e + 6)[0]
    optsize = struct.unpack_from("<H", raw, e + 20)[0]
    opt = e + 24
    magic = struct.unpack_from("<H", raw, opt)[0]
    sections = []
    st = opt + optsize
    for i in range(nsec):
        b = st + i * 40
        name = raw[b : b + 8].rstrip(b"\0").decode("ascii", "replace")
        vsize, va, rsize, rawptr = struct.unpack_from("<IIII", raw, b + 8)
        sections.append(
            {"name": name, "va": va, "vsize": vsize, "rawptr": rawptr, "rawsize": rsize}
        )
    return {"magic": magic, "sections": sections, "sections_offset": st}


def _off_to_rva(secs: list[dict], off: int) -> int | None:
    for s in secs:
        if s["rawptr"] <= off < s["rawptr"] + s["rawsize"]:
            return s["va"] + (off - s["rawptr"])
    return None


def _rva_to_off(secs: list[dict], rva: int) -> int | None:
    for s in secs:
        span = max(s["vsize"], s["rawsize"])
        if s["va"] <= rva < s["va"] + span:
            d = rva - s["va"]
            if d < s["rawsize"]:
                return s["rawptr"] + d
    return None


def _pdata_ranges(raw: bytes, secs: list[dict]) -> list[tuple[int, int]]:
    pd = next((s for s in secs if s["name"] == ".pdata"), None)
    if not pd:
        return []
    body = raw[pd["rawptr"] : pd["rawptr"] + pd["rawsize"]]
    out = []
    for i in range(len(body) // 12):
        b, e, _u = struct.unpack_from("<III", body, i * 12)
        if b:
            out.append((b, e))
    out.sort()
    return out


def _fn_of(ranges: list[tuple[int, int]], starts: list[int], rva: int):
    import bisect

    i = bisect.bisect_right(starts, rva) - 1
    if i >= 0 and ranges[i][0] <= rva < ranges[i][1]:
        return ranges[i]
    return None


# --------------------------------------------------------------------------
# Locators: find every patch site by signature
# --------------------------------------------------------------------------

def locate(raw: bytes) -> dict[str, Any]:
    """Return patch sites for the given Spotify.dll image."""
    layout = _pe_layout(raw)
    secs = layout["sections"]
    text = next((s for s in secs if s["name"] == ".text"), None)
    if not text:
        raise RuntimeError("Spotify.dll has no .text section")

    ranges = _pdata_ranges(raw, secs)
    starts = [r[0] for r in ranges]

    result: dict[str, Any] = {"version_hint": None, "slots": None, "update": None, "gabo": []}

    # ---- block_slots -----------------------------------------------------
    anchor_off = raw.find(SLOT_ANCHOR)
    if anchor_off >= 0:
        anchor_rva = _off_to_rva(secs, anchor_off)
        if anchor_rva is None:
            raise RuntimeError("cannot map slot_is_disabled string to an RVA")
        # x64 rip-relative lea into the anchor string
        refs = []
        for m in re.finditer(rb"\x48[\x8d\x8b][\x05\x0d\x15\x1d\x25\x2d\x35\x3d]", raw):
            off = m.start()
            rva = _off_to_rva(secs, off)
            if rva is None:
                continue
            disp = int.from_bytes(raw[off + 3 : off + 7], "little", signed=True)
            if rva + 7 + disp == anchor_rva:
                refs.append(rva)
        for ref in refs:
            mapper = _fn_of(ranges, starts, ref)
            if not mapper:
                continue
            # Walk the mapper's compare chain to read the enum value that maps
            # to the anchor string. The chain is a run of `sub ecx,N / je rel8`.
            enum_val = _mapper_enum(raw, secs, mapper[0], mapper[1], anchor_rva)
            if enum_val is None:
                continue
            # Find the call site that feeds this enum into the predicate.
            for pat, kind in ((SLOT_CALL_A, "A"), (SLOT_CALL_B, "B")):
                for m in pat.finditer(raw):
                    if int.from_bytes(m.group(1), "little") != enum_val:
                        continue
                    call_off = m.start()
                    call_rva = _off_to_rva(secs, call_off)
                    if call_rva is None:
                        continue
                    caller = _fn_of(ranges, starts, call_rva)
                    if not caller:
                        continue
                    target = call_rva + 5 + int.from_bytes(
                        raw[call_off + 1 : call_off + 5], "little", signed=True
                    )
                    pred = _fn_of(ranges, starts, target)
                    if not pred or pred[0] != target:
                        continue
                    size = pred[1] - pred[0]
                    if not (0x20 <= size <= 0x100):
                        continue
                    pred_off = _rva_to_off(secs, pred[0])
                    if pred_off is None:
                        continue
                    body = raw[pred_off : pred_off + size]
                    # Optional endbr64 prefix
                    skip = 4 if body[:4] == bytes.fromhex("F30F1EFA") else 0
                    code = body[skip:]
                    patch_off = None
                    if code.startswith(SLOT_PRED_PROLOGUE):
                        # compact 0x3A shape: mov rbx,rcx sits at +0x0D
                        if code[0x0D : 0x10] == SLOT_PRED_ORIGINAL:
                            patch_off = pred_off + skip + 0x0D
                    elif code[0x0D : 0x10] == SLOT_PRED_PATCH:
                        patch_off = pred_off + skip + 0x0D
                    if patch_off is None:
                        continue
                    result["slots"] = {
                        "rva": pred[0],
                        "patch_rva": pred[0] + skip + 0x0D,
                        "enum": enum_val,
                        "caller_rva": caller[0],
                        "size": size,
                        "original": SLOT_PRED_ORIGINAL.hex(),
                        "patched": SLOT_PRED_PATCH.hex(),
                    }
                    break
                if result["slots"]:
                    break
            if result["slots"]:
                break

    # ---- block_update ----------------------------------------------------
    upd_off = raw.find(UPDATE_ANCHOR)
    if upd_off >= 0:
        # "desktop-update/v2" -> flip the trailing version digit
        v_off = upd_off + len(UPDATE_ANCHOR) - 1
        result["update"] = {
            "file_offset": v_off,
            "rva": _off_to_rva(secs, v_off),
            "from": raw[v_off : v_off + 1].decode("ascii", "replace"),
            "to": "7",
        }

    # ---- block_gabo ------------------------------------------------------
    for m in re.finditer(re.escape(GABO), raw):
        result["gabo"].append(
            {"file_offset": m.start(), "rva": _off_to_rva(secs, m.start())}
        )

    return result


def _mapper_enum(
    raw: bytes, secs: list[dict], start: int, end: int, anchor_rva: int
) -> int | None:
    """Read the switch value that selects the anchor string inside a mapper.

    The mapper is a jump-table switch lowered to a compare chain:

        mov  ecx, r8d          ; 41 8B C8
        sub  ecx, N            ; 83 E9 N
        je   case_N            ; 0F 84 rel32  or  74 rel8
        sub  ecx, 1
        je   case_N1
        ...

    Each `je` is taken when r8d equals the running total, so the enum value for
    a case is just the accumulated sum of the `sub` immediates up to that `je`.
    """
    off = _rva_to_off(secs, start)
    end_off = _rva_to_off(secs, end - 1)
    if off is None or end_off is None:
        return None
    body = raw[off : end_off + 1]

    # Locate the anchor load: lea rdx,[rip+X] whose target is the anchor.
    anchor_pos = None
    for m in re.finditer(rb"\x48\x8d\x15....", body):
        p = m.start()
        disp = int.from_bytes(body[p + 3 : p + 7], "little", signed=True)
        if start + p + 7 + disp == anchor_rva:
            anchor_pos = p
            break
    if anchor_pos is None:
        return None

    # The case block opens with xorps xmm0,xmm0 / movups [rdx],xmm0 a few bytes
    # before the `mov r8d, len` that precedes the lea. Take the nearest xorps.
    block_pos = body.rfind(b"\x0f\x57\xc0", 0, anchor_pos)
    if block_pos < 0:
        return None
    block_rva = start + block_pos

    # Walk every compare chain in the mapper and see which one branches here.
    for m in re.finditer(rb"\x41\x8b\xc8", body):
        pos = m.start() + 3
        total = 0
        while pos < len(body):
            if body[pos : pos + 2] == b"\x83\xe9":  # sub ecx, imm8
                total += body[pos + 2]
                pos += 3
                continue
            if body[pos : pos + 2] == b"\x83\xf9":  # cmp ecx, imm8 -> default
                break
            if body[pos] == 0x74:  # je rel8
                tgt = start + pos + 2 + int.from_bytes(body[pos + 1 : pos + 2], "little", signed=True)
                if tgt == block_rva:
                    return total
                pos += 2
                continue
            if body[pos : pos + 2] == b"\x0f\x84":  # je rel32
                tgt = start + pos + 6 + int.from_bytes(
                    body[pos + 2 : pos + 6], "little", signed=True
                )
                if tgt == block_rva:
                    return total
                pos += 6
                continue
            break
    return None


# --------------------------------------------------------------------------
# Frida agent
# --------------------------------------------------------------------------

AGENT = r"""
var MOD = null;
function mod() { if (!MOD) MOD = Process.getModuleByName("__DLL__"); return MOD; }

rpc.exports = {
  info: function () {
    var m = mod();
    return { base: m.base.toString(), size: m.size, path: m.path };
  },
  apply: function (plan) {
    var m = mod();
    var done = [];
    if (plan.slots) {
      var site = m.base.add(plan.slots.patch_rva);
      var before = Array.from(new Uint8Array(site.readByteArray(3)))
        .map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      Memory.protect(site, 16, 'rwx');
      site.writeByteArray(plan.slots.patched_bytes);
      var after = Array.from(new Uint8Array(site.readByteArray(3)))
        .map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      done.push({ name: 'block_slots', before: before, after: after, addr: site.toString() });
    }
    if (plan.update) {
      var u = m.base.add(plan.update.rva);
      var b0 = u.readU8();
      Memory.protect(u, 16, 'rwx');
      u.writeU8(plan.update.to_char);
      done.push({ name: 'block_update', before: String.fromCharCode(b0),
                  after: String.fromCharCode(u.readU8()), addr: u.toString() });
    }
    (plan.gabo || []).forEach(function (g) {
      var p = m.base.add(g.rva);
      var s = p.readUtf8String(4);
      Memory.protect(p, 16, 'rwx');
      p.writeUtf8String('dodo');
      done.push({ name: 'block_gabo', before: s, after: p.readUtf8String(4), addr: p.toString() });
    });
    return done;
  },
  verify: function (plan) {
    var m = mod();
    var out = {};
    if (plan.slots) {
      out.slots = Array.from(new Uint8Array(m.base.add(plan.slots.patch_rva).readByteArray(3)))
        .map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    }
    if (plan.update) out.update = String.fromCharCode(m.base.add(plan.update.rva).readU8());
    if (plan.gabo) out.gabo = plan.gabo.map(function (g) { return m.base.add(g.rva).readUtf8String(4); });
    return out;
  },
  // Counts how often the ad-slot predicate is consulted, so a caller can prove
  // the hook is live instead of trusting a byte comparison.
  waitapply: function (plan, timeoutMs) {
    var t0 = Date.now();
    var mappedAt = 0;
    return new Promise(function (resolve, reject) {
      function step() {
        var m = Process.findModuleByName('__DLL__');
        if (m) {
          if (!mappedAt) mappedAt = Date.now();
          // Tunggu ~450ms setelah Spotify.dll pertama kali dipetakan supaya
          // remapping/WinVerifyTrust awal selesai dan patch tidak tertimpa balik.
          if (Date.now() - mappedAt >= 450) {
            try {
              var done = rpc.exports.apply(plan);
              var state = rpc.exports.verify(plan);
              resolve({ done: done, state: state });
            } catch (e) { reject(e); }
            return;
          }
        }
        if (Date.now() - t0 > (timeoutMs || 12000)) {
          reject(new Error('__DLL__ not mapped'));
          return;
        }
        setTimeout(step, 25);
      }
      step();
    });
  },
  watch: function (plan, seconds) {
    var m = mod();
    var hits = 0;
    var p = m.base.add(plan.slots.rva);
    var l = Interceptor.attach(p, { onLeave: function () { hits++; } });
    return new Promise(function (resolve) {
      setTimeout(function () { l.detach(); resolve(hits); }, seconds * 1000);
    });
  }
};
"""


def _frida():
    try:
        import frida  # noqa: F401
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError(
            "frida is not installed. Run: uv pip install --system frida frida-tools"
        ) from exc
    import frida as _f

    return _f


def _pid() -> int | None:
    try:
        from .agent import _pid as agent_pid

        return agent_pid()
    except Exception:
        pass
    out = subprocess.run(
        ["tasklist", "/FI", "IMAGENAME eq Spotify.exe", "/FO", "CSV", "/NH"],
        capture_output=True,
        text=True,
        creationflags=NOWIN,
    ).stdout
    for line in out.splitlines():
        if "Spotify.exe" in line:
            parts = line.split('","')
            if len(parts) > 1:
                try:
                    return int(parts[1])
                except ValueError:
                    continue
    return None


def _dll_path() -> Path:
    p = SPOTIFY_DIR / DLL
    if not p.exists():
        raise RuntimeError(f"{p} not found")
    return p


def _plan_cache_path() -> Path:
    import os

    base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(base) / "Hening" / "plan_cache.json"


def build_plan() -> dict[str, Any]:
    """Locate every patch site in the on-disk DLL (cached by size + mtime_ns)."""
    p = _dll_path()
    st = p.stat()
    cache_p = _plan_cache_path()
    try:
        if cache_p.is_file():
            cached = json.loads(cache_p.read_text(encoding="utf-8"))
            if cached.get("size") == st.st_size and cached.get("mtime_ns") == st.st_mtime_ns:
                return {"plan": cached["plan"], "sites": cached["sites"]}
    except Exception:
        pass

    raw = p.read_bytes()
    sites = locate(raw)
    plan: dict[str, Any] = {}
    if sites["slots"]:
        plan["slots"] = {
            "rva": sites["slots"]["rva"],
            "patch_rva": sites["slots"]["patch_rva"],
            "caller_rva": sites["slots"]["caller_rva"],
            "patched_bytes": list(SLOT_PRED_PATCH),
        }
    if sites["update"]:
        plan["update"] = {
            "rva": sites["update"]["rva"],
            "to_char": ord(sites["update"]["to"]),
        }
    if sites["gabo"]:
        plan["gabo"] = [{"rva": g["rva"]} for g in sites["gabo"] if g["rva"]]
    try:
        cache_p.parent.mkdir(parents=True, exist_ok=True)
        cache_p.write_text(
            json.dumps({"size": st.st_size, "mtime_ns": st.st_mtime_ns, "plan": plan, "sites": sites}),
            encoding="utf-8",
        )
    except Exception:
        pass
    return {"plan": plan, "sites": sites}


def attach(pid: int | None = None):
    frida = _frida()
    pid = pid or _pid()
    if not pid:
        raise RuntimeError("Spotify is not running")
    session = frida.attach(pid)
    script = session.create_script(AGENT.replace("__DLL__", DLL))
    script.load()
    return session, script


def apply(pid: int | None = None, log: list[str] | None = None) -> dict[str, Any]:
    """Patch the live Spotify process. Nothing is written to disk."""
    log = log if log is not None else []
    built = build_plan()
    plan = built["plan"]
    if not plan.get("slots"):
        log.append("native: block_slots site not found, DLL shape changed")
    session, script = attach(pid)
    try:
        done = script.exports_sync.apply(plan)
        state = script.exports_sync.verify(plan)
    finally:
        session.detach()
    for d in done:
        log.append(f"native {d['name']}: {d['before']} -> {d['after']} @ {d['addr']}")
    return {"ok": bool(done), "applied": done, "state": state, "sites": built["sites"]}


def status() -> dict[str, Any]:
    """Report patch state without changing anything."""
    pid = _pid()
    if not pid:
        return {"running": False, "patched": False, "detail": "Spotify not running"}
    built = build_plan()
    plan = built["plan"]
    session, script = attach(pid)
    try:
        state = script.exports_sync.verify(plan)
        info = script.exports_sync.info()
    finally:
        session.detach()
    want = SLOT_PRED_PATCH.hex()
    return {
        "running": True,
        "pid": pid,
        "base": info["base"],
        "slots": state.get("slots"),
        "patched": state.get("slots") == want,
        "state": state,
        "sites": built["sites"],
    }


# --------------------------------------------------------------------------
# Auto-update kill
# --------------------------------------------------------------------------

UPDATE_HOSTS = [
    "spclient.wg.spotify.com",
    "upgrade.spotify.com",
    "updates.spotify.com",
    "download.spotify.com",
]

HOSTS_FILE = Path("C:/Windows/System32/drivers/etc/hosts")


def block_update_hosts(log: list[str] | None = None) -> dict[str, Any]:
    """Add update hosts to the hosts file. Needs admin; reports if it cannot."""
    log = log if log is not None else []
    try:
        text = HOSTS_FILE.read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        log.append(f"auto-update: cannot read hosts file ({exc})")
        return {"ok": False, "reason": str(exc)}
    added = []
    for host in UPDATE_HOSTS:
        if host in text:
            continue
        added.append(host)
    if not added:
        log.append("auto-update: hosts already blocked")
        return {"ok": True, "added": []}
    block = "\n# Hening: block Spotify auto-update\n" + "\n".join(
        f"0.0.0.0 {h}" for h in added
    ) + "\n"
    try:
        with open(HOSTS_FILE, "a", encoding="utf-8") as f:
            f.write(block)
    except OSError as exc:
        log.append(f"auto-update: hosts write failed, need admin ({exc})")
        return {"ok": False, "reason": str(exc), "pending": added}
    log.append(f"auto-update: blocked {', '.join(added)}")
    return {"ok": True, "added": added}


def kill_launcher(pid: int | None = None) -> bool:
    """Kill SpotifyLauncher.exe, the process that re-spawns and updates."""
    r = subprocess.run(
        ["taskkill", "/F", "/IM", "SpotifyLauncher.exe"],
        capture_output=True,
        text=True,
        creationflags=NOWIN,
    )
    return r.returncode == 0


def disable_auto_update(log: list[str] | None = None) -> dict[str, Any]:
    """Belt and braces: hosts block plus launcher kill plus the in-memory
    desktop-update/v2 -> v7 flip that apply() performs."""
    log = log if log is not None else []
    res = {"hosts": block_update_hosts(log), "launcher": kill_launcher()}
    log.append(f"auto-update: launcher killed={res['launcher']}")
    return res

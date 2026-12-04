"""Blokir auto-update Spotify Desktop (Windows), tanpa admin.

Mekanisme ini hasil membedah biner Spotify 1.3.12 dan mengikuti apa yang
dilakukan SpotX. Ada tiga lapis:

1. Signature Authenticode dibuang dari tiga biner yang ikut diverifikasi:
   Spotify.dll, Spotify.exe, chrome_elf.dll. Caranya: DataDirectory[4]
   (Security) di optional header PE dinolkan. Spotify memanggil WinVerifyTrust
   pada ketiganya saat start; kalau signature masih utuh tapi isi biner sudah
   berubah, verifikasi gagal dan proses keluar dengan 0x80000003
   (STATUS_BREAKPOINT). Nol-kan direktori security supaya tidak ada yang
   diverifikasi.

2. Fungsi verifikasi di Spotify.dll di-stub. Fungsi itu ditemukan lewat anchor
   string "Check failed: sep_pos != std::wstring::npos." lalu satu LEA yang
   menunjuk string itu; batas fungsi diambil dari .pdata (RUNTIME_FUNCTION),
   bukan heuristik prolog. Prolog ditimpa dengan ``mov eax,1; ret`` sehingga
   fungsi mengembalikan "OK" tanpa memeriksa apa pun.

3. Endpoint update diubah dari /v2/update ke /v7/update (1 byte, panjang sama).
   v2 melayani update, v7 di server Spotify menjawab 404, jadi unduhan update
   tidak pernah terjadi.

Tanpa admin, tanpa layanan latar, tanpa mengubah host file. Reversibel penuh:
``unblock()`` menulis ulang byte asli dari cache di folder data Hening.

Catatan penting: mem-patch hanya sebagian (misal cuma v2->v7, atau cuma strip
signature satu biner) membuat Spotify gagal start. Ketiga lapis harus
dipasang bersama.
"""

from __future__ import annotations

import os
import struct
import subprocess
from pathlib import Path

# ---------------------------------------------------------------- lokasi


def app_dir() -> Path:
    """Folder instalasi Spotify (Roaming, per-user)."""
    roaming = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(roaming) / "Spotify"


def cache_dir() -> Path:
    """Folder cache Hening, dipakai menyimpan salinan biner asli."""
    base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    d = Path(base) / "Hening" / "bin"
    d.mkdir(parents=True, exist_ok=True)
    return d


TARGETS = ("Spotify.dll", "Spotify.exe", "chrome_elf.dll")
V2 = b"/v2/update"
V7 = b"/v7/update"
ANCHOR = b"Check failed: sep_pos != std::wstring::npos."
STUB = b"\xb8\x01\x00\x00\x00\xc3"  # mov eax,1 ; ret


# ---------------------------------------------------------------- PE


class PEFile:
    """Pembaca PE minimal: cukup untuk optional header dan section table."""

    def __init__(self, data: bytes):
        self.data = data
        if data[:2] != b"MZ":
            raise ValueError("bukan file PE (MZ tidak ada)")
        e_lfanew = struct.unpack_from("<I", data, 0x3C)[0]
        if data[e_lfanew:e_lfanew + 4] != b"PE\0\0":
            raise ValueError("PE signature tidak ada")
        coff = e_lfanew + 4
        self.nsec = struct.unpack_from("<H", data, coff + 2)[0]
        self.opt_size = struct.unpack_from("<H", data, coff + 16)[0]
        self.opt = coff + 20
        self.magic = struct.unpack_from("<H", data, self.opt)[0]
        self.dd_off = self.opt + (112 if self.magic == 0x20B else 96)
        self.sec_off = self.opt + self.opt_size
        self.sections = []
        for i in range(self.nsec):
            o = self.sec_off + i * 40
            name = data[o:o + 8].rstrip(b"\0").decode("ascii", "replace")
            vsize, vaddr, rawsize, rawptr = struct.unpack_from("<IIII", data, o + 8)
            self.sections.append(
                {"name": name, "vsize": vsize, "vaddr": vaddr,
                 "rawsize": rawsize, "rawptr": rawptr}
            )

    def security_dir_offset(self) -> int:
        """Offset file dari DataDirectory[4] (Security/Certificate Table)."""
        return self.dd_off + 4 * 8

    def sec(self, name: str) -> dict:
        for s in self.sections:
            if s["name"] == name:
                return s
        raise KeyError(name)

    def rva_to_off(self, rva: int) -> int | None:
        for s in self.sections:
            span = max(s["vsize"], s["rawsize"])
            if s["vaddr"] <= rva < s["vaddr"] + span:
                delta = rva - s["vaddr"]
                if delta >= s["rawsize"]:
                    return None
                return s["rawptr"] + delta
        return None

    def off_to_rva(self, off: int) -> int | None:
        for s in self.sections:
            if s["rawptr"] <= off < s["rawptr"] + s["rawsize"]:
                return s["vaddr"] + (off - s["rawptr"])
        return None


def _pdata_functions(pe: PEFile) -> list[tuple[int, int, int]]:
    """Daftar RUNTIME_FUNCTION (begin_rva, end_rva, unwind_rva) dari .pdata."""
    d = pe.data
    try:
        pdata = pe.sec(".pdata")
    except KeyError:
        return []
    base = pdata["rawptr"]
    count = pdata["rawsize"] // 12
    out = []
    for i in range(count):
        o = base + i * 12
        begin, end, unwind = struct.unpack_from("<III", d, o)
        if begin and end and end > begin:
            out.append((begin, end, unwind))
    return out


def _function_containing(funcs: list[tuple[int, int, int]], rva: int) -> int | None:
    for begin, end, _ in funcs:
        if begin <= rva < end:
            return begin
    return None


def _find_lea_ref(pe: PEFile, target_rva: int) -> int | None:
    """Offset file dari LEA yang menunjuk target_rva, di dalam .text.

    Bentuk yang dicari: REX.W + 8D + ModRM(mod=00, rm=101) + disp32.
    """
    d = pe.data
    try:
        text = pe.sec(".text")
    except KeyError:
        return None
    lo = text["rawptr"]
    hi = lo + text["rawsize"]
    i = lo
    while i < hi - 7:
        if d[i] in (0x48, 0x4C) and d[i + 1] == 0x8D:
            modrm = d[i + 2]
            if (modrm & 0xC7) == 0x05:
                disp = struct.unpack_from("<i", d, i + 3)[0]
                insn_rva = pe.off_to_rva(i)
                if insn_rva is not None and insn_rva + 7 + disp == target_rva:
                    return i
        i += 1
    return None


# ---------------------------------------------------------------- operasi


def _plan(data: bytes, name: str) -> tuple[bytearray, list[str]]:
    """Hitung byte yang perlu diubah untuk satu biner. Tidak menulis apa pun."""
    out = bytearray(data)
    notes: list[str] = []
    pe = PEFile(data)

    # lapis 1: buang signature
    sd = pe.security_dir_offset()
    rva, size = struct.unpack_from("<II", out, sd)
    if rva or size:
        struct.pack_into("<II", out, sd, 0, 0)
        notes.append(f"signature dibuang (dir[4] 0x{rva:X}/{size} dinolkan)")
    else:
        notes.append("signature sudah kosong")

    # lapis 2: stub fungsi verifikasi (hanya Spotify.dll)
    if name == "Spotify.dll":
        anchor_off = data.find(ANCHOR)
        if anchor_off < 0:
            notes.append("anchor verifikasi tidak ditemukan, lapis 2 dilewati")
        else:
            anchor_rva = pe.off_to_rva(anchor_off)
            ref = _find_lea_ref(pe, anchor_rva) if anchor_rva is not None else None
            if ref is None:
                notes.append("LEA ke anchor tidak ditemukan, lapis 2 dilewati")
            else:
                ref_rva = pe.off_to_rva(ref)
                begin = _function_containing(_pdata_functions(pe), ref_rva)
                if begin is None:
                    notes.append("batas fungsi tidak ditemukan di .pdata, lapis 2 dilewati")
                else:
                    foff = pe.rva_to_off(begin)
                    if foff is None:
                        notes.append("offset fungsi tidak dapat dipetakan, lapis 2 dilewati")
                    elif bytes(out[foff:foff + 6]) == STUB:
                        notes.append("fungsi verifikasi sudah di-stub")
                    else:
                        out[foff:foff + 6] = STUB
                        notes.append(f"fungsi verifikasi di-stub @0x{foff:X}")

        # lapis 3: endpoint update
        i = bytes(out).find(V2)
        if i >= 0:
            out[i + 2:i + 3] = b"7"
            notes.append(f"endpoint update v2 -> v7 @0x{i + 2:X}")
        elif bytes(out).find(V7) >= 0:
            notes.append("endpoint sudah v7")
        else:
            notes.append("string endpoint update tidak ditemukan")

    return out, notes


def _is_patched(data: bytes, name: str) -> bool:
    try:
        pe = PEFile(data)
    except ValueError:
        return False
    sd = pe.security_dir_offset()
    rva, size = struct.unpack_from("<II", data, sd)
    sig_gone = rva == 0 and size == 0
    if name != "Spotify.dll":
        return sig_gone
    has_v7 = V2 not in data and V7 in data
    return sig_gone and has_v7


def _backup(name: str, data: bytes) -> Path | None:
    """Simpan salinan asli sekali saja. Tidak menimpa yang sudah ada.

    Kalau biner saat ini sudah terpatch (misalnya sisa alat lain), salinan itu
    bukan asli; jangan dipakai sebagai sumber pemulihan.
    """
    p = cache_dir() / (name + ".orig")
    if p.exists():
        return p
    if _is_patched(data, name):
        return None
    p.write_bytes(data)
    return p


def _stop_spotify() -> bool:
    """Hentikan Spotify supaya file bisa ditulis. True kalau tadinya jalan."""
    running = False
    try:
        r = subprocess.run(
            ["powershell", "-NoProfile", "-Command",
             "@(Get-Process Spotify -ErrorAction SilentlyContinue).Count"],
            capture_output=True, text=True, timeout=30,
        )
        running = (r.stdout or "").strip() not in ("", "0")
    except (OSError, subprocess.SubprocessError):
        pass
    if running:
        subprocess.run(
            ["powershell", "-NoProfile", "-Command",
             "Get-Process Spotify -ErrorAction SilentlyContinue | Stop-Process -Force"],
            capture_output=True, timeout=30,
        )
    return running


def status() -> dict:
    """{'blocked': bool, 'files': [(nama, patched, error)], 'path': str}."""
    base = app_dir()
    files = []
    for name in TARGETS:
        p = base / name
        if not p.is_file():
            files.append((name, False, "tidak ada"))
            continue
        try:
            files.append((name, _is_patched(p.read_bytes(), name), ""))
        except OSError as e:
            files.append((name, False, f"tidak terbaca: {e}"))
    ok = [patched for _, patched, err in files if err == ""]
    blocked = bool(ok) and all(ok)
    return {"blocked": blocked, "files": files, "path": str(base)}


def block() -> list[str]:
    """Pasang ketiga lapis patch. Kembalikan daftar catatan."""
    base = app_dir()
    if not (base / "Spotify.exe").is_file():
        return [f"Spotify tidak ditemukan di {base}"]
    notes: list[str] = []
    was_running = _stop_spotify()
    if was_running:
        notes.append("Spotify dihentikan sementara")
    for name in TARGETS:
        p = base / name
        if not p.is_file():
            notes.append(f"{name}: tidak ada, dilewati")
            continue
        try:
            data = p.read_bytes()
        except OSError as e:
            notes.append(f"{name}: tidak terbaca ({e})")
            continue
        bak = _backup(name, data)
        if bak is None:
            notes.append(f"{name}: sudah terpatch tapi tidak ada salinan asli di cache")
            notes.append(f"  {name}: untuk bisa dibalikkan, pasang ulang Spotify dulu")
            continue
        new, sub = _plan(data, name)
        if bytes(new) != data:
            try:
                p.write_bytes(bytes(new))
                notes.append(f"{name}: ditulis")
            except OSError as e:
                notes.append(f"{name}: gagal tulis ({e})")
                continue
        else:
            notes.append(f"{name}: sudah sesuai")
        notes.extend(f"  {name}: {s}" for s in sub)
    return notes


def unblock() -> list[str]:
    """Kembalikan biner ke isi asli dari cache Hening."""
    base = app_dir()
    notes: list[str] = []
    was_running = _stop_spotify()
    if was_running:
        notes.append("Spotify dihentikan sementara")
    restored = 0
    for name in TARGETS:
        orig = cache_dir() / (name + ".orig")
        if not orig.is_file():
            continue
        try:
            (base / name).write_bytes(orig.read_bytes())
            restored += 1
            notes.append(f"{name}: dikembalikan")
        except OSError as e:
            notes.append(f"{name}: gagal dikembalikan ({e})")
    if restored == 0:
        notes.append("tidak ada salinan asli di cache; pasang ulang Spotify untuk bersih total")
    return notes


def main(argv: list[str] | None = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(
        prog="hening update",
        description="Matikan/nyalakan auto-update Spotify tanpa admin",
    )
    ap.add_argument("action", choices=["status", "block", "unblock"], nargs="?", default="status")
    ns = ap.parse_args(argv)

    if ns.action == "block":
        for line in block():
            print(line)
    elif ns.action == "unblock":
        for line in unblock():
            print(line)

    st = status()
    print()
    print("Auto-update:", "MATI (terblokir)" if st["blocked"] else "AKTIF (default Spotify)")
    for name, patched, err in st["files"]:
        state = "terpatch" if patched else ("?" if err else "asli")
        print(f"  {name:16} {state}{('  ' + err) if err else ''}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

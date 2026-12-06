<div align="center">

<img src="assets/logo.png" alt="Hening" width="150"/>

# Hening

**Buat Spotify Desktop Windows sunyi: bebas iklan dua lapis (UI + memori DLL), versi terkunci, Wrapped lokal dengan foto asli, 4 tema dinamis, Makna Lagu (Genius), dan visualizer lirik — tanpa proses latar permanen.**

[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)](https://www.python.org)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)](#mulai-cepat)
[![Spotify](https://img.shields.io/badge/Spotify-1.2.x%20%7C%201.3.x-1ED760?logo=spotify&logoColor=white)](#arsitektur)
[![Frida](https://img.shields.io/badge/native%20patch-Frida%20in--memory-EF5350)](#arsitektur)
[![Zero Background](https://img.shields.io/badge/background%20process-0%20(one--shot)-22C55E)](#one-shot-launcher)
[![Offline First](https://img.shields.io/badge/privacy-100%25%20local%20state-6366F1)](#privasi--pemulihan)

</div>

---

## Ini apa

**Hening** adalah utilitas patch Spotify Desktop untuk Windows dengan mesin patch sendiri (hasil *reverse-engineering* `xpui.spa` dan `Spotify.dll`), tanpa `patches.json` pihak ketiga dan tanpa layanan latar yang terus menyala.

Tiga lapisan bekerja bersama dalam satu klik tombol **Pasang semua**:

1. **Lapis UI (`xpui.spa`)** — menutup semua gerbang iklan di bundle (`split` 1.3.x dan `bundle` 1.2.x) serta menyematkan UI Wrapped, tema dinamis, Makna Lagu, dan visualizer lirik.
2. **Lapis Native (`Spotify.dll`)** — mem-patch *ad-slot predicate* (`block_slots`), endpoint iklan (`gabo → dodo`), dan feed update (`v2 → v7`) langsung di memori saat start. Berkas DLL asli di disk tetap utuh dan lolos *WinVerifyTrust*.
3. **One-Shot Shortcut Launcher** — mengarahkan shortcut Desktop, Start Menu, dan Taskbar ke `hening.launch`. Saat Spotify dibuka, launcher menambal memori (~1 detik) lalu langsung keluar.

---

## Fitur

- **Bebas iklan penuh** — menangani slot audio/in-stream, preroll, now-playing bar, hingga kartu sponsor beranda (`62/62` gate terverifikasi pada `1.3.12.2781`).
- **One-shot, 0 proses latar** — memakai `frida.spawn` + cache RVA `plan_cache.json` (`~1ms` setelah launch pertama) dalam satu sesi Frida; langsung mengangkat jendela bila Spotify sudah terbuka di tray.
- **Kunci auto-update tanpa admin** — memutus pembaruan otomatis lewat tiga lapis patch biner (`DataDirectory[4]`, stub verifikasi, dan endpoint `/v7/update`), lengkap dengan cadangan pemulihan.
- **Wrapped lokal 1 layar** — menghitung menit dengar per hari, grafik equalizer 24 jam, *Artis teratas*, *Lagu teratas*, dan *Runtutan* di `localStorage` (`hening.recap.v2`) lengkap dengan foto artis & cover album.
- **4 Tema dinamis + partikel** — *Magenta Silk*, *Violet Grid*, *Sapphire Crystal*, dan *Emerald Wave* (aset `.webp` terkompresi ~350 KB total), lengkap dengan pill `✦ Wrapped ✦`, background Beranda & bottom player, pewarnaan aksen Spotify, dan partikel progress bar audio.
- **Makna Lagu (`✦ Makna`)** — mengambil ringkasan & latar belakang lagu langsung dari Genius API (`api.genius.com`) tanpa backend dan tanpa AI, di-cache lokal per lagu.
- **Visualizer halaman lirik** — efek *ripples* konsentris dan partikel bokeh tipis yang menyatu dengan warna latar cover Spotify, otomatis berhenti saat pause atau kembali ke Beranda.

---

## Mulai cepat

**Syarat:** Windows 10/11, Python 3.10+, dan Spotify Desktop dari `spotify.com` (bukan Microsoft Store).

```powershell
git clone https://github.com/rizkyramadhani10/Hening.git
cd Hening
python -m venv .venv
.venv\Scripts\activate
pip install -e .
pip install frida
```

Buka antarmuka grafis (**GUI**):

```powershell
hening gui
# atau klik Hening.bat
```

Lalu tekan **Pasang semua** — Hening menutup Spotify sebentar, menambal `xpui.spa`, menyalakan Spotify dengan patch memori aktif, dan menautkan shortcut supaya patch otomatis aktif tiap kali Spotify dibuka.

### Perintah CLI

| Perintah | Fungsi |
|---|---|
| `hening` | Wizard interaktif (simpan preferensi di `~/.hening.json`) |
| `hening gui` | Buka jendela GUI Tkinter (status asinkron, tidak membeku) |
| `hening status` | Cek versi terpasang, layout bundle, gate iklan, Wrapped, dan cadangan |
| `hening native` | Terapkan patch memori `Spotify.dll` ke Spotify yang sedang jalan |
| `hening shortcuts` / `--off` | Pasang atau lepas *shortcut wiring* ke one-shot launcher |
| `hening update --block` / `--on` | Matikan atau nyalakan lagi auto-update Spotify |
| `hening restore` | Pulihkan `xpui.spa` asli dari `xpui.bak` |

---

## Wrapped lokal, Tema & Makna Lagu

| Fitur | Cara Pakai | Penyimpanan Lokal |
|---|---|---|
| **Wrapped** | Klik pill **`✦ Wrapped ✦`** di baris filter Beranda | `hening.recap.v2` |
| **Ganti Tema** | Klik 4 titik warna di dalam panel Wrapped (*Pink / Purple / Blue / Green*) | `hening.theme.v1` |
| **Makna Lagu** | Klik tombol **`✦ Makna`** di sebelah ikon mic lirik | `hening.meaning.v1` |
| **Visualizer Lirik** | Otomatis muncul di halaman lirik bawaan Spotify | Tanpa penyimpanan |

> **Token Genius untuk Makna Lagu:** Letakkan Client Access Token gratis dari [genius.com/api-clients](https://genius.com/api-clients) di `D:\genius_secret.txt` atau `%APPDATA%\Hening\genius_token.txt` sebelum patch (ditanam hanya ke bundle lokal, tidak pernah masuk git), atau tempel sekali langsung di dalam panel `✦ Makna`.

---

## Arsitektur

```text
Klik Shortcut Spotify ──▶ hening.launch (1 sesi Frida, ~1s, lalu keluar)
                                │
             ┌──────────────────┴──────────────────┐
             ▼                                     ▼
     Spotify.dll (Memori)                   xpui.spa (Disk, dari xpui.bak)
   • block_slots  (488bd9 → eb2390)       • Patch gate iklan (1.2.x & 1.3.x)
   • block_gabo   (gabo → dodo)           • recap.js (Wrapped, Tema, Makna, Viz)
   • block_update (v2 → v7)               • Aset .webp (~350 KB total)
```

### Struktur Direktori

```text
hening/
  hening/
    gui.py        # GUI Tkinter dengan refresh status asinkron
    cli.py        # Antarmuka CLI & wizard
    own.py        # Mesin patch xpui.spa & embed aset .webp tema
    spa.py        # Baca/tulis arsip xpui.spa & cadangan xpui.bak
    native.py     # Patch in-memory Spotify.dll + cache plan_cache.json
    launch.py     # One-shot launcher (single Frida session, 0 proses latar)
    shortcuts.py  # Pengelola shortcut Desktop / Start Menu / Taskbar
    update.py     # Pemblokir auto-update biner Spotify
    versions.py   # Pemeriksa status lokal & versi server (single-pass inspect)
    assets/
      recap.js    # UI Wrapped, 4 tema, partikel, Makna Lagu, & visualizer lirik
  assets/
    logo.png      # Logo Hening
    pills/webp/   # Aset pill Wrapped (.webp)
    themes/       # Aset main_bg & bottom_player terkompresi (.webp)
```

---

## Privasi & Pemulihan

- **100% lokal:** Hening tidak memiliki server sendiri dan tidak mengirim data dengar ke mana pun. Seluruh statistik Wrapped, tema, dan cache tersimpan lokal di perangkat Anda.
- **Pemulihan instan:** Setiap apply dimulai dari `xpui.bak` (salinan asli `xpui.spa` saat patch pertama). Untuk mengembalikan Spotify seperti semula, tekan **Lepas semua patch** di GUI atau jalankan `hening shortcuts --off` lalu `hening restore`.

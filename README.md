# Hening

Utilitas Windows untuk membuat **Spotify Desktop** bebas iklan, terkunci versinya, ringan, dan dilengkapi **Wrapped lokal**, **tema dinamis**, **Makna Lagu (Genius)**, serta **visualizer lirik halus** — tanpa proses latar permanen dan tanpa mengunggah data pribadi ke mana pun.

---

## Fitur Utama

1. **Penghilang Iklan Dua Lapis (UI + Native Memori)**
   - **Lapis UI (`xpui.spa`):** Menambal langsung gerbang iklan di bundle Spotify (`split` 1.3.x dan `bundle` 1.2.x) dengan mesin patch sendiri, otomatis mencadangkan `xpui.bak` sebelum mengubah apa pun.
   - **Lapis Native (`Spotify.dll` di memori):** Mematikan `block_slots`, endpoint iklan `gabo → dodo`, dan feed update `v2 → v7` langsung di memori lewat Frida saat start — file DLL asli di disk tetap utuh dan bertanda tangan valid (*WinVerifyTrust* tetap lolos).
   - **One-Shot Shortcut Launcher (`hening shortcuts`):** Shortcut Desktop, Start Menu, dan Taskbar diarahkan ke `hening.launch`. Saat Spotify diklik, launcher menambal memori dalam ~1 detik lalu langsung keluar (*0 proses latar*).

2. **Kunci Auto-Update (`hening update --block`)**
   - Mematikan pembaruan otomatis Spotify tanpa hak administrator melalui patch tiga lapis biner + pemulihan satu klik (`--on`).

3. **Wrapped Lokal**
   - Menghitung menit dengar per hari, jam favorit (grafik equalizer 24 jam), *Artis teratas*, *Lagu teratas*, dan *Runtutan* — disimpan lokal di `localStorage` (`hening.recap.v2`).
   - **Foto Asli & Cover Album:** Menangkap cover lagu langsung dari DOM pemutaran (`0` request tambahan) serta melengkapi data historis lewat Pathfinder (`userTopContent` + fallback `searchArtists`/`searchTracks`).
   - **Tuntas 1 Layar:** Layout tetap terkunci tanpa scroll vertikal, dilengkapi filter **Semua** & **Tahun ini**.

4. **4 Tema Dinamis + Partikel Progress Bar**
   - Pilihan tema langsung di dalam panel Wrapped: **Magenta Silk** (`pink`), **Violet Grid** (`purple`), **Sapphire Crystal** (`blue`), dan **Emerald Wave** (`green`).
   - Mengubah pill `✦ Wrapped ✦`, background utama Beranda (`main_bg`), bottom player bar (`bottom_player`), warna aksen bawaan Spotify (liked checkmark, shuffle/repeat, tombol play, slider), serta partikel halus yang mengikuti ujung progress bar audio saat lagu diputar.
   - Semua aset tema memakai `.webp` terkompresi (~350 KB total di dalam `xpui.spa`) dan animasi otomatis dijeda saat jendela diminimize.

5. **Makna Lagu (`✦ Makna`)**
   - Tombol `✦ Makna` di sebelah ikon mic lirik membuka panel cerita/makna lagu langsung dari **Genius API** (`api.genius.com`), lengkap dengan cache lokal per lagu di `localStorage` (`hening.meaning.v1`).
   - Mendukung token otomatis saat patch (`D:\genius_secret.txt` atau `%APPDATA%\Hening\genius_token.txt`) maupun input token sekali tempel di UI.

6. **Visualizer Halaman Lirik Bawaan**
   - Saat halaman lirik bawaan Spotify dibuka, menampilkan efek *ripples* konsentris dan partikel bokeh tipis yang menyatu dengan warna latar cover Spotify, otomatis berhenti saat pause atau kembali ke Beranda.

---

## Syarat & Instalasi

- **OS:** Windows 10/11
- **Python:** 3.10+
- **Spotify:** Spotify Desktop dari `spotify.com` (bukan versi Microsoft Store)
- **Dependensi Native:** `frida` (untuk patch `Spotify.dll` di memori dan one-shot launcher)

```bash
git clone <repo-url>
cd hening
python -m venv .venv
.venv\Scripts\activate
pip install -e .
pip install frida
```

---

## Cara Pakai

### GUI (disarankan untuk pemakaian harian)

```bash
hening gui
# atau klik Hening.bat
```

Cukup tekan **Pasang semua** — Hening akan menambal `xpui.spa`, menambal memori `Spotify.dll`, dan memasang *shortcut wiring* sehingga setiap kali Spotify dibuka lewat shortcut biasa, seluruh patch aktif sejak detik pertama.

### CLI

```bash
hening                # wizard interaktif
hening status         # cek versi terpasang, layout, status patch, Wrapped, dan cadangan
hening gui            # buka antarmuka grafis
hening native         # terapkan patch memori ke Spotify yang sedang berjalan
hening shortcuts      # arahkan shortcut Spotify ke one-shot launcher
hening shortcuts --off# kembalikan shortcut ke Spotify asli
hening update --block # matikan auto-update Spotify
hening update --on    # nyalakan auto-update lagi
hening restore        # pulihkan xpui.spa asli dari xpui.bak
```

---

## Struktur Proyek

```text
hening/
  hening/
    gui.py        # Antarmuka grafis Tkinter (refresh asinkron)
    cli.py        # Antarmuka CLI & wizard
    own.py        # Mesin patch xpui.spa (1.2.x & 1.3.x) + embed aset Wrapped & tema
    spa.py        # Pembaca/penulis arsip zip xpui.spa & backup xpui.bak
    native.py     # Patch in-memory Spotify.dll via Frida + cache plan RVA
    launch.py     # One-shot launcher (single Frida session, 0 proses latar)
    shortcuts.py  # Pengelola shortcut Desktop / Start Menu / Taskbar
    update.py     # Pemblokir auto-update biner Spotify
    versions.py   # Pemeriksa versi lokal & remote (single-pass inspect)
    assets/
      recap.js    # Skrip UI Wrapped, tema, partikel, Makna Lagu, & visualizer lirik
  assets/
    pills/webp/   # Aset pill Wrapped (.webp)
    themes/       # Aset main_bg & bottom_player terkompresi (.webp)
```

---

## Catatan Pemulihan & Privasi

- Seluruh statistik Wrapped, pilihan tema, cache lirik/makna lagu, dan token Genius tersimpan **hanya di perangkat lokal** (`localStorage` Spotify & `%APPDATA%\Hening`).
- Untuk kembali ke Spotify standar sepenuhnya: tekan **Lepas semua patch** di GUI, atau jalankan `hening shortcuts --off` diikuti `hening restore`.

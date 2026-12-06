<div align="center">

<img src="assets/logo.png" alt="Hening" width="150"/>

# Hening

**Spotify Desktop Windows bebas iklan, ringan, terkunci versinya, dengan Wrapped lokal, tema dinamis, dan Makna Lagu.**

[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)](https://www.python.org)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)](#mulai-cepat)
[![Spotify](https://img.shields.io/badge/Spotify-1.2.x%20%7C%201.3.x-1ED760?logo=spotify&logoColor=white)](#fitur)
[![Zero Background](https://img.shields.io/badge/background%20process-0%20(one--shot)-22C5E4)](#mulai-cepat)
[![Local Only](https://img.shields.io/badge/data-100%25%20local-6366F1)](#catatan--disclaimer)

</div>

---

> [!WARNING]
> **DO AT YOUR OWN RISK.** Hening adalah proyek independen dan **tidak berafiliasi, disponsori, atau terkait dengan Spotify maupun Genius**. Penggunaan alat ini memodifikasi berkas aplikasi lokal dan memori proses di perangkat Anda sendiri — segala risiko (termasuk perubahan kompatibilitas update atau pelanggaran ToS layanan) sepenuhnya menjadi tanggung jawab pengguna.

---

## Fitur

- **Bebas Iklan Penuh** (UI + in-memory DLL)
- **One-Shot Launcher** (tanpa proses latar permanen, otomatis lewat shortcut)
- **Kunci Auto-Update** tanpa hak administrator
- **Wrapped Lokal** (waktu dengar, jam favorit, top artis & lagu beserta foto asli)
- **4 Tema Dinamis** (*Pink, Purple, Blue, Green* + partikel progress bar)
- **Makna Lagu** langsung dari Genius API
- **Visualizer Halaman Lirik** (ripples & partikel lembut mengikuti warna cover)
- **GUI & CLI** dengan cadangan pemulihan instan (`xpui.bak`)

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

*(Opsional)* Untuk fitur **Makna Lagu**, salin `.env.example` menjadi `.env` lalu isi `GENIUS_ACCESS_TOKEN` dari [genius.com/api-clients](https://genius.com/api-clients):

```powershell
copy .env.example .env
```

Jalankan GUI dan klik **Pasang semua**:

```powershell
hening gui
# atau klik Hening.bat
```

### Perintah CLI

```text
hening                  # wizard interaktif
hening gui              # buka GUI
hening status           # cek status patch & versi
hening shortcuts        # pasang launcher ke shortcut (--off untuk lepas)
hening update --block   # matikan auto-update (--on untuk nyalakan)
hening restore          # kembalikan Spotify ke asli
```

---

## Catatan & Disclaimer

- Seluruh statistik Wrapped, tema, dan token tersimpan **100% lokal** di perangkat Anda.
- Untuk mengembalikan Spotify seperti semula kapan saja, klik **Lepas semua patch** di GUI atau jalankan `hening shortcuts --off` lalu `hening restore`.

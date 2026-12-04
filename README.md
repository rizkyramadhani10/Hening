# SpotX Studio

Wizard CLI interaktif untuk mem-patch Spotify Desktop (Windows) berbasis [SpotX-Official/SpotX](https://github.com/SpotX-Official/SpotX) `patches.json`.

Apa yang dilakukan: membaca `patches.json` dari SpotX, lalu menerapkan `match/replace` regex ke dalam `xpui.spa` (zip berisi `xpui.js` + `index.html`) — dengan urutan dan semantik yang sama seperti `run.ps1` SpotX. Setiap apply **selalu dimulai dari backup asli** (`Apps/xpui.bak`), lalu menerapkan ulang seluruh set opsi, jadi mematikan tweak benar-benar menghapusnya.

## Install

```bash
pip install -e .
spotx-studio
```

Butuh: Windows, Python 3.10+, Spotify Desktop **dari spotify.com** (bukan Microsoft Store), koneksi internet saat pertama kali (cache `patches.json` 6 jam di `%LOCALAPPDATA%\spotx-studio\patches.json`).

## Alur

1. Jalankan `spotx-studio`, pilih `1` (Apply).
2. Jawab pertanyaan wizard (enter = keep pilihan sebelumnya, tersimpan di `~/.spotx-studio.json`).
3. Tutup Spotify, tekan Enter → apply → buka Spotify.

Menu `2` = restore ke ORI (dari `xpui.bak`).

## Opsi wizard

| Opsi | Efek |
|---|---|
| Akun Premium | Skip semua patch iklan/upsell (`free` + `mock`/`upgradeButton`) |
| Batas cache (MB) | `product_state` cache limit, clamp 500–20000 |
| Eksperimen penuh/Spotify-set | `ForcedExp`: enable/disable/custom experiments |
| Search bar atas | GlobalNavBar experiment |
| Theme baru | RightSidebar + NavAlt experiments |
| Matikan RightSidebar / warna artwork | `RightSidebar`/`RightSidebarColors` experiments |
| HomeSubfeeds / podcasts / adsections / canvas | `sectionBlock.js` helper + experiments |
| Lirik upsell + tema warna lirik | `lyrics-color` CSS helper dari SpotX |
| DevTools | Patch `xpui-routes-desktop-settings.js` |
| Plus, funny progress bar, fullscreen baru | Experiments |
| Collaborators icon | Patch `xpui-routes-playlist.js` |
| Jangan kirim versi | `checkVersion.js` helper off |
| Mode RU / Goofy history | `offrujs` / `goofyHistory.js` |

Setiap patch yang regex-nya tidak cocok dengan versi Spotify kamu dilewati dan dilaporkan, bukan error — persis perilaku SpotX.

## Struktur

- `spotx_studio/common.py` — path Spotify, baca versi `Spotify.exe` via Win32 version API, fetch upstream + mirror fallback
- `spotx_studio/spa.py` — baca/tulis `xpui.spa` atomik, backup/restore, kill Spotify
- `spotx_studio/patches.py` — cache `patches.json` (6h TTL, mirror fallback), parser structure
- `spotx_studio/apply.py` — urutan apply + semantik `run.ps1` (ForcedExp builder, VariousJs, helper injection)
- `spotx_studio/cli.py` — wizard interaktif, state `~/.spotx-studio.json`

## Catatan

- `patches.json` SpotX menjangkau Spotify ~1.2.5x; pada 1.2.94.583 patch inti (ForcedExp experiments, sentry, banner, dan sebagianya) cocok, beberapa patch lama (`product_state` cache, `mock`, `upgradeButton`, `emptyblock`, `Collaborators`) tidak — di SpotX aslini pun sama.
- Spotify auto-update menimpa `xpui.spa`, jalankan ulang `spotx-studio` setelah update.
- Backup `xpui.bak` berisi ORI; jangan dihapus kalau mau restore.

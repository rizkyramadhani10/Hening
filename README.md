# SpotX Studio

Wizard CLI interaktif untuk mem-patch Spotify Desktop (Windows) dengan **mesin patch sendiri** (reverse-engineered dari `xpui.js` 1.2.94.583). Tidak ada unduhan `patches.json`, tidak ada dependensi pihak ketiga, semua offline.

## Install

```bash
pip install -e .
spotx-studio
```

Butuh: Windows, Python 3.10+ (stdlib saja), Spotify Desktop **dari spotify.com** (bukan Microsoft Store).

## Alur

1. Jalankan `spotx-studio`, pilih `1` (Apply).
2. Jawab pertanyaan wizard (enter = keep pilihan sebelumnya, tersimpan di `~/.spotx-studio.json`).
3. Tutup Spotify, tekan Enter → apply → buka Spotify.

Menu `2` = restore ke ORI (dari `xpui.bak`).

## Yang dipatch

| Opsi | Cara |
|---|---|
| Tanpa iklan | `adsCoreConnector.getAd` di `xpui.js` dibuat selalu `return Promise.resolve(void 0)`. Semua pemanggil sudah menangani `undefined` (`"No ad available for slot"`), jadi tidak ada iklan audio/display yang pernah di-load. |
| Fitur tersembunyi (remote-config) | Di fungsi fetch overrides (`cA`), map `globalThis.__spotx_rc` di-merge **setelah** nilai server, sebelum `Vk.fromJSON`. `fromJSON` dibungkus try/catch dengan fallback ke objek server-only, jadi key yang tidak dikenal di versi lain tidak pernah mengosongkan config. |
| Seed overrides | Entry baru `spotx-studio/overrides.js` di dalam `.spa`, di-load lewat `<script>` yang disisipkan sebelum script pertama `index.html` (berjalan sebelum `xpui.js`). |
| Batas cache | Belum ada patch (0 = default Spotify). |

Setiap apply **selalu dimulai dari backup asli** (`Apps/xpui.bak`), jadi mematikan tweak benar-benar menghapusnya. Anchor yang tidak cocok dilewati dan dilaporkan, bukan error.

## Preset remote-config (semua terverifikasi ada di registry 1.2.94.583)

`hideUpgradeCTA`, `disablePremiumOnlyModal`, `enableSleepTimer`, `enablePeekNpv`, `enableFullscreenMode`, `enableFullscreenLibrary`, `enableNewRecentsPage`, `enableListeningStatsModal`, `enableTasteProfilePage`, `enableAlbumSortByReleaseDate`, `enableYlxReverseSorting`, `enableYlxGroupByLabels`, `enableYlxMultiSelect`, `enableTracklistColumnsSorting`, `enableKeyNotationToggle`, `enableCamelotKeyBadge`, `enableExclusiveModeSetting`, `enableTrackChangeNotificationsToggle`, `enableShareActionBarButton` (ON); `enableLyricsUpsell`, `enableInAppMessaging`, `enableHpto` (OFF). Enum `enableLyricsVariationsInNPV=ALWAYS_VISIBLE`. `enableDebugTools` opsional, default OFF.

## Struktur

- `spotx_studio/own.py` — mesin patch: anchor regex, builder merge remote-config, `apply_all`
- `spotx_studio/spa.py` — baca/tulis `xpui.spa` atomik, backup/restore, deteksi marker
- `spotx_studio/common.py` — path Spotify, baca versi `Spotify.exe` via Win32 version API
- `spotx_studio/cli.py` — wizard interaktif, state `~/.spotx-studio.json`

## Catatan

- Anchor diturunkan dari `xpui.js` Spotify 1.2.94.583. Regex ditulis longgar (nama variabel minifier bebas), tapi perubahan bentuk kode di versi baru bisa membuatnya tidak cocok; apply tetap aman karena berbasis backup ORI.
- Spotify auto-update menimpa `xpui.spa`, jalankan ulang `spotx-studio` setelah update.
- Backup `xpui.bak` berisi ORI; jangan dihapus kalau mau restore.

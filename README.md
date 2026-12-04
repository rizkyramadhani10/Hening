# SpotX Studio

Wizard CLI interaktif untuk mem-patch Spotify Desktop (Windows) dengan **mesin patch sendiri** (reverse-engineered dari bundle `xpui.spa`). Tidak ada unduhan `patches.json`, tidak ada dependensi pihak ketiga, semua offline.

Dua layout yang didukung, dideteksi otomatis saat apply:

| Layout | Versi | Bentuk bundle |
|---|---|---|
| bundle | 1.2.x (divalidasi di 1.2.94.583) | satu `xpui.js` |
| split | 1.3.x (divalidasi di 1.3.12.2781) | ~198 chunk `dwp-*` + `xpui-snapshot.js` |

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

### Tanpa iklan

- **1.3.x (split)**: inti iklan (`adsCoreConnector`, modul 82763) dan store home-ad (modul 90934) sudah jadi modul native (C++), tidak ada definisinya di JS. Patch dipasang di sisi konsumen JS, satu per permukaan iklan:
  - `dwp-now-playing-bar.js`: 2x `getSlot(STREAM_SLOT_ID)` dipotong jadi `i([])` dan `subscribeToSlot(STREAM_SLOT_ID)` diganti stub `{unsubscribe(){}}` (iklan audio antar lagu).
  - `xpui-routes-playlist.js`: `fetchSlot(PREROLL_SLOT_ID)` jadi `Promise.resolve({})` (preroll playlist).
  - `home-ads-container.js`: store `fetchAndSetHomeAd/homeAd` diganti no-op dan `undefined`, jadi banner HPTO render `null`.
- **1.2.x (bundle)**: `adsCoreConnector.getAd` di `xpui.js` dibuat selalu `return Promise.resolve(void 0)`. Semua pemanggil sudah menangani `undefined` (`"No ad available for slot"`), jadi tidak ada iklan audio/display yang pernah di-load.

### Fitur tersembunyi (remote-config) — hanya 1.2.x

Di fungsi fetch overrides (`cA`), map `globalThis.__spotx_rc` di-merge **setelah** nilai server, sebelum `Vk.fromJSON`. `fromJSON` dibungkus try/catch dengan fallback ke objek server-only, jadi key yang tidak dikenal di versi lain tidak pernah mengosongkan config.

Seed overrides: entry baru `spotx-studio/overrides.js` di dalam `.spa`, di-load lewat `<script>` yang disisipkan sebelum script pertama `index.html` (berjalan sebelum `xpui.js`).

Di 1.3.x registry remote-config juga sudah pindah ke modul native, dan chunk UI utama tidak lagi membacanya per nama; wizard melewati preset di layout split.

| Opsi lain | Cara |
|---|---|
| Batas cache | Belum ada patch (0 = default Spotify). |

Setiap apply **selalu dimulai dari backup asli** (`Apps/xpui.bak`), jadi mematikan tweak benar-benar menghapusnya. Anchor yang tidak cocok dilewati dan dilaporkan, bukan error.

## Preset remote-config 1.2.x (semua terverifikasi ada di registry 1.2.94.583)

`hideUpgradeCTA`, `disablePremiumOnlyModal`, `enableSleepTimer`, `enablePeekNpv`, `enableFullscreenMode`, `enableFullscreenLibrary`, `enableNewRecentsPage`, `enableListeningStatsModal`, `enableTasteProfilePage`, `enableAlbumSortByReleaseDate`, `enableYlxReverseSorting`, `enableYlxGroupByLabels`, `enableYlxMultiSelect`, `enableTracklistColumnsSorting`, `enableKeyNotationToggle`, `enableCamelotKeyBadge`, `enableExclusiveModeSetting`, `enableTrackChangeNotificationsToggle`, `enableShareActionBarButton` (ON); `enableLyricsUpsell`, `enableInAppMessaging`, `enableHpto` (OFF). Enum `enableLyricsVariationsInNPV=ALWAYS_VISIBLE`. `enableDebugTools` opsional, default OFF.

## Struktur

- `spotx_studio/own.py` — mesin patch: deteksi layout, anchor regex per layout, builder merge remote-config, `apply_all`
- `spotx_studio/spa.py` — baca/tulis `xpui.spa` atomik, backup/restore, deteksi marker (`xpui.js` atau `xpui-snapshot.js`)
- `spotx_studio/common.py` — path Spotify, baca versi `Spotify.exe` via Win32 version API
- `spotx_studio/cli.py` — wizard interaktif, state `~/.spotx-studio.json`

## Catatan

- Anchor diturunkan dari Spotify 1.2.94.583 (bundle) dan 1.3.12.2781 (split). Regex ditulis longgar (nama variabel minifier bebas), tapi perubahan bentuk kode di versi baru bisa membuatnya tidak cocok; apply tetap aman karena berbasis backup ORI.
- `xpui.bak` dibuat dari versi yang terpasang saat apply pertama. Setelah Spotify besar-besaran berganti layout (mis. 1.2 ke 1.3), hapus `xpui.bak` lama dulu, kalau tidak apply akan menyalin versi lama ke atas yang baru.
- Spotify auto-update menimpa `xpui.spa`, jalankan ulang `spotx-studio` setelah update.
- Backup `xpui.bak` berisi ORI; jangan dihapus kalau mau restore.

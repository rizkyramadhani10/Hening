# Hening

Membuat Spotify Desktop (Windows) sunyi: iklan hilang, versi tidak berubah sendiri di belakang layar. Mesin patch sendiri, hasil reverse-engineering bundle `xpui.spa`. Tanpa `patches.json` pihak lain, tanpa dependensi, semuanya offline.

Ada dua cara pakai: **jendela (GUI) untuk orang awam**, dan **CLI** untuk yang suka terminal.

## Cara pakai untuk orang awam

```bash
pip install -e .
hening gui
```

Jendela Hening menampilkan empat fakta dan satu tombol untuk tiap tindakan:

| Yang terlihat | Artinya |
|---|---|
| Spotify terpasang | versi yang ada di komputer ini |
| Versi terbaru | versi terbaru di internet (setelah tombol periksa) |
| Status iklan | sudah dihilangkan atau masih muncul |
| Auto-update | aktif (Spotify bisa update sendiri) atau dimatikan |

Tombol:

1. **Hilangkan iklan sekarang**: menutup Spotify, mengubah file, selesai.
2. **Matikan auto-update Spotify**: mengunci folder staging updater supaya Spotify tidak bisa memperbarui dirinya. Bisa dinyalakan lagi kapan saja.
3. **Kembalikan ke Spotify asli**: memulihkan dari cadangan otomatis.
4. **Periksa versi terbaru di internet**: membandingkan versi terpasang dengan server.
5. **Buka folder Spotify**: membuka lokasi file di Explorer.

Tidak ada unggahan. Tidak perlu hak administrator.

## CLI

```bash
hening              # wizard interaktif (apply / restore / auto-update)
hening status       # versi, layout, status patch, ada-tidaknya cadangan
hening versions     # versi terpasang vs terbaru (tambah --remote untuk tanya server)
hening update         # status auto-update
hening update --block # matikan auto-update
hening update --on    # nyalakan auto-update lagi
hening restore      # pulihkan Spotify asli
```

Menu `1` di wizard memakai jawaban tersimpan di `~/.hening.json` (Enter = pakai pilihan lama).

## Yang dipatch

Dua layout dideteksi otomatis saat apply:

| Layout | Versi | Bentuk bundle |
|---|---|---|
| bundle | 1.2.x (divalidasi di 1.2.94.583) | satu `xpui.js` |
| split | 1.3.x (divalidasi di 1.3.12.2781) | ~198 chunk `dwp-*` + `xpui-snapshot.js` |

### Layout split (1.3.x)

Inti iklan ada di modul native, jadi yang dipatch adalah titik konsumennya di JavaScript:

| Permukaan | File | Tindakan |
|---|---|---|
| Now-playing bar | `dwp-now-playing-bar.js` | `getSlot` mengembalikan kosong (2 tempat), `subscribeToSlot` jadi stub |
| Halaman playlist | `xpui-routes-playlist.js` | `fetchSlot(PREROLL)` tidak dipanggil |
| Beranda | `home-ads-container.js` | `setHomeAd` tidak menyimpan apa pun |

`1052.js` (video playlist bersponsor) sengaja dibiarkan; bisa ditambahkan nanti.

### Layout bundle (1.2.x)

`getAd` dinetralkan, lalu remote-config preset digabung menang atas nilai server lewat `hening/overrides.js`.

## Auto-update

Spotify 1.3.x memperbarui dirinya dari dalam proses: `Spotify.dll` memanggil `spclient.wg.spotify.com/desktop-update/v2/update` lalu menimpa biner di `%APPDATA%\Spotify`. Tidak ada task terjadwal. Jejaknya adalah file `.bak` di folder itu.

Hening mematikannya tanpa admin dengan cara yang sama seperti SpotX: yang dikunci bukan biner Spotify, melainkan folder staging unduhan, yaitu `%LOCALAPPDATA%\Spotify\Update`. Updater menyiapkan file baru di folder itu sebelum mengganti biner, jadi deny `W,D` di folder tersebut membuat update gagal di tahap awal, sebelum satu pun file Spotify tersentuh. Folder dibuat kalau belum ada, lalu dikunci lewat `icacls`.

Kenapa bukan ACL di file biner: mengunci `Spotify.exe` dengan deny `W` atau `D` membuat Windows menolak membukanya (`Windows cannot access the specified device, path, or file`) karena loader meminta hak yang sama. Spotify lalu tidak bisa dibuka sama sekali. Folder staging tidak pernah dibuka oleh loader, jadi aman.

`hening update --on` (atau tombol di GUI) menghapus ACE-nya lagi. Login, streaming, dan setelan tidak pernah tersentuh.

## Cadangan dan pemulihan

Saat apply pertama, `xpui.spa` asli disalin ke `xpui.bak`. Setiap apply selalu dimulai dari `xpui.bak`, jadi hasilnya tidak menumpuk. Kalau Spotify memperbarui layout-nya, hapus `xpui.bak` lama lalu apply ulang.

## Syarat

Windows, Python 3.10+ (stdlib saja), Spotify Desktop dari spotify.com (bukan Microsoft Store).

## Status uji

- 1.3.12.2781: live-apply, iklan hilang, dikonfirmasi pemilik mesin.
- 1.2.94.583: apply pada salinan bundle (E2E), bukan live.
- Auto-update: kunci folder staging diuji pada folder nyata. `block` menolak tulis dan rename di dalamnya, `unblock` membukanya kembali. Spotify tetap bisa dibuka (7 proses) dengan kunci aktif. Deny pada file biner sengaja ditinggalkan karena memblokir `CreateProcess`.
- GUI: dibangun, seluruh tombol punya aksi, status berubah dua arah tanpa error.

# Hening

Membuat Spotify Desktop (Windows) sunyi: iklan hilang, versi tidak berubah sendiri di belakang layar. Mesin patch sendiri, hasil reverse-engineering bundle `xpui.spa`. Tanpa `patches.json` pihak lain, tanpa dependensi, semuanya offline.

Ada dua cara pakai: **jendela (GUI) untuk orang awam**, dan **CLI** untuk yang suka terminal.

## Cara pakai untuk orang awam

```bash
pip install -e .
hening gui
```

Jendela Hening menampilkan lima fakta dan satu tombol untuk tiap tindakan:

| Yang terlihat | Artinya |
|---|---|
| Spotify terpasang | versi yang ada di komputer ini |
| Versi terbaru | versi terbaru di internet (setelah tombol periksa) |
| Status iklan | sudah dihilangkan atau masih muncul |
| Wrapped lokal | panel rekap dengar aktif atau belum terpasang |
| Auto-update | aktif (Spotify bisa update sendiri) atau dimatikan |

Tombol:

1. **Hilangkan iklan sekarang**: menutup Spotify, mengubah file, selesai. Kalau iklan sudah hilang tapi Wrapped belum ada, labelnya berubah jadi **Pasang Wrapped sekarang**.
2. **Matikan auto-update Spotify**: mengunci folder staging updater supaya Spotify tidak bisa memperbarui dirinya. Bisa dinyalakan lagi kapan saja.
3. **Kembalikan ke Spotify asli**: memulihkan dari cadangan otomatis.
4. **Periksa versi terbaru di internet**: membandingkan versi terpasang dengan server.
5. **Buka folder Spotify**: membuka lokasi file di Explorer.

Tidak ada unggahan. Tidak perlu hak administrator.

## CLI

```bash
hening              # wizard interaktif (apply / restore / auto-update)
hening status       # versi, layout, status patch, status Wrapped, ada-tidaknya cadangan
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

## Wrapped lokal

Panel rekap dengar yang dihitung di komputer sendiri, tanpa mengirim apa pun ke Spotify. Dipasang bersama patch iklan (satu paket, setelan `recap` di `~/.hening.json`).

Cara pakai: buka Spotify, di baris filter Home/Search klik chip kelima **Wrapped** (setelah All / Music / Podcasts / Audiobooks). Kalau baris filter tidak ditemukan, pill hijau **Wrapped** muncul di kiri bawah layar.

Isi panel:

| Bagian | Isi |
|---|---|
| total waktu dengar | akumulasi menit sejak fitur dipasang |
| Artis teratas | tiga artis dengan menit terbanyak |
| Lagu teratas | tiga lagu dengan menit terbanyak |
| Jam favorit | jam dengan menit terbanyak, plus grafik 24 jam |
| Runtutan | hari beruntun dengar dan jumlah hari aktif |

Dua rentang: **Semua** dan **Tahun ini**. Tombol **Hapus data** mengosongkan semuanya.

Cara menghitung: skrip membaca posisi pemutaran di now playing bar tiap detik dan menambah selisihnya. Status jeda dibaca dari tombol play/pause, jadi musik yang dijeda tidak dihitung. Data disimpan di `localStorage` kunci `hening.recap.v2`, bentuknya per hari:

```
{ version: 2, since, days:{YYYY-MM-DD:menit}, hours:{hari:{jam:menit}},
  artists:{hari:{nama:menit}}, tracks:{hari:{"artis · judul":menit}} }
```

Daftar "Putar terakhir" di bagian bawah panel memakai Pathfinder, panggilan yang memang dilakukan aplikasi Spotify sendiri; kalau gagal, bagian itu hanya menampilkan pesan dan angka Wrapped tetap utuh.

Menghapus data: tombol di panel, atau `localStorage.removeItem("hening.recap.v2")` di DevTools.

## Auto-update

Spotify 1.3.x memperbarui dirinya dari dalam proses: `Spotify.dll` memanggil `spclient.wg.spotify.com/desktop-update/v2/update` lalu menimpa biner di `%APPDATA%\Spotify`. Tidak ada task terjadwal. Jejaknya adalah file `.bak` di folder itu.

Hening mematikannya tanpa admin dengan tiga patch biner yang harus dipasang bersama:

1. **Signature Authenticode dibuang** dari `Spotify.dll`, `Spotify.exe`, dan `chrome_elf.dll`. Caranya `DataDirectory[4]` (Security) di optional header PE dinolkan. Spotify memanggil `WinVerifyTrust` pada ketiga file saat start; kalau signature masih ada tapi isi sudah berubah, verifikasi gagal dan proses keluar dengan `0x80000003` (`STATUS_BREAKPOINT`). Ini alasan patch satu byte pun sudah cukup membuat Spotify tidak bisa dibuka.
2. **Fungsi verifikasi di `Spotify.dll` di-stub** jadi `mov eax,1; ret`. Fungsi ditemukan lewat anchor string `Check failed: sep_pos != std::wstring::npos.` lalu satu instruksi `lea` yang menunjuk string itu; batas fungsi diambil dari `.pdata` (`RUNTIME_FUNCTION`), bukan tebakan prolog.
3. **Endpoint update diubah** dari `/v2/update` ke `/v7/update` (satu byte, panjang sama). v2 melayani update, v7 dijawab 404 oleh server Spotify, jadi unduhan tidak pernah terjadi.

`hening update --on` (atau tombol di GUI) menulis ulang byte asli dari cache di `%LOCALAPPDATA%\Hening\bin`. Login, streaming, dan setelan tidak pernah tersentuh.

Kalau Spotify diperbarui (auto-update dinyalakan lagi), versi barunya belum tentu cocok dengan offset patch ini; `hening update --block` akan melaporkan lapis mana yang dilewati karena anchor tidak ditemukan.

## Cadangan dan pemulihan

Saat apply pertama, `xpui.spa` asli disalin ke `xpui.bak`. Setiap apply selalu dimulai dari `xpui.bak`, jadi hasilnya tidak menumpuk. Kalau Spotify memperbarui layout-nya, hapus `xpui.bak` lama lalu apply ulang.

## Syarat

Windows, Python 3.10+ (stdlib saja), Spotify Desktop dari spotify.com (bukan Microsoft Store).

## Status uji

- 1.3.12.2781: live-apply, iklan hilang, dikonfirmasi pemilik mesin.
- 1.2.94.583: apply pada salinan bundle (E2E), bukan live.
- Auto-update: tiga lapis patch diuji di binari live 1.3.12.2781. Dengan `block` aktif: Spotify jalan 7 proses, window "Spotify" muncul, `v2` 0x dan `v7` 1x di `Spotify.dll`, ketiga biner tanpa signature. `unblock` mengembalikan byte asli dari cache dan status kembali "AKTIF". Versi lain: lapis yang anchor-nya tidak ditemukan dilaporkan dan dilewati, tidak memaksa.
- GUI: dibangun, seluruh tombol punya aksi, status berubah dua arah tanpa error (lima baris fakta termasuk Wrapped).
- Wrapped 1.3.12.2781: live, chip kelima muncul di baris filter, akumulasi menit terbukti (12 detik putar jadi 0,167 menit), jeda tidak dihitung, data selamat setelah Spotify ditutup dan dibuka lagi, panel `role=dialog` bisa dibuka dari chip dan ditutup dengan Escape atau tombol tutup. Smoke test Node (DOM shim): 31/31 lolos.

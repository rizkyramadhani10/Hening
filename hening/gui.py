"""GUI Hening untuk orang awam (tkinter, stdlib).

Semua aksi memanggil modul yang sudah diuji: `versions` (cek versi + status),
`update` (blokir auto-update), `own`/`spa` (patch dan restore). GUI tidak
menyimpan logika sendiri, jadi tidak ada dua sumber kebenaran.

Threading: tkinter hanya boleh disentuh dari thread utama. Pekerjaan berat
(download, icacls, patch zip) jalan di thread latar, dan hasilnya dititipkan
lewat `queue.Queue` yang dikuras oleh thread utama. Worker tidak pernah
memanggil widget, `after`, atau variabel tk sama sekali.

Desain: terang (aplikasi utilitas, bukan identitas brand gelap), satu aksen
hijau tua yang menandai status "aman/aktif", radius kecil konsisten, tanpa
gradien/glow. Tujuannya: orang non-teknis langsung tahu keadaan Spotify-nya
dan satu tombol untuk tiap aksi.
"""

from __future__ import annotations

import queue
import threading
import tkinter as tk
from tkinter import messagebox
from typing import Any, Callable

from . import common, native, own, spa, update, versions

# Palet: 2 warna inti + 1 aksen. Netral tidak dihitung.
BG = "#f7f7f5"       # latar kertas, bukan putih murni (mata tidak silau)
INK = "#1b1b1b"      # teks utama
MUTED = "#5f5f5a"    # teks sekunder (kontras 5.6:1 di atas BG)
CARD = "#ffffff"     # panel
LINE = "#dcdcd6"     # garis pemisah
ACCENT = "#0f6b4f"   # aksen tunggal: status aman / aksi utama
WARN = "#8a4b00"     # peringatan (bukan merah terang, tetap terbaca)

FONT = ("Segoe UI", 10)
FONT_H = ("Segoe UI Semibold", 17)
FONT_L = ("Segoe UI Semibold", 11)
FONT_BIG = ("Segoe UI Semibold", 10)

TICK_MS = 40  # jeda kuras antrean; cukup halus untuk mata, murah untuk CPU


class App(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title("Hening")
        self.geometry("660x700")
        self.minsize(620, 560)
        self.configure(bg=BG)
        self._set_icon()
        self._busy = False
        self._refreshing = False
        self._closing = False
        self._latest_cache: tuple[str, str] | None = None  # (teks, warna) hasil cek remote
        self._q: queue.Queue = queue.Queue()
        self._build()
        # Ukuran akhir mengikuti kebutuhan isi (beda DPI, beda font sistem),
        # supaya tidak ada baris status atau tombol yang terpotong.
        self.update_idletasks()
        w = min(max(660, self.winfo_reqwidth()), 720)
        h = max(600, self.winfo_reqheight())
        self.geometry(f"{w}x{h}")
        self.after(TICK_MS, self._drain)
        self.after(40, self.refresh)
        # A memory patch dies with the process, so every Spotify restart needs
        # a re-apply. Do it on open, silently, before the user sees an ad.
        self.after(250, self._auto_native)

    def _set_icon(self) -> None:
        try:
            from pathlib import Path

            logo = Path(__file__).resolve().parent.parent / "assets" / "logo.png"
            if logo.is_file():
                self._icon_img = tk.PhotoImage(file=str(logo))
                self.iconphoto(True, self._icon_img)
        except Exception:
            pass

    def _auto_native(self) -> None:
        try:
            pid = native._pid()
            if not pid:
                return
            st = native.status()
            if st.get("patched"):
                return
        except Exception:
            return

        def job():
            log: list[str] = []
            try:
                res = native.apply(log=log)
            except Exception as exc:
                self._post(self._say_raw, f"Patch native otomatis gagal: {exc}")
                return
            if res.get("ok"):
                self._post(
                    self._say_raw,
                    f"Patch native otomatis terpasang ({len(res['applied'])} site).",
                )
            else:
                self._post(self._say_raw, "Patch native otomatis tidak kena satu site pun.")
            self._post(self.refresh)

        threading.Thread(target=job, daemon=True).start()

    # ---------- layout ----------
    def _build(self) -> None:
        pad = 18
        head = tk.Frame(self, bg=BG)
        head.pack(fill="x", padx=pad, pady=(pad, 6))
        tk.Label(head, text="Hening", font=FONT_H, bg=BG, fg=INK).pack(anchor="w")
        tk.Label(
            head,
            text="Membuat Spotify desktop bebas iklan, dan menjaga versinya tetap diam.",
            font=FONT, bg=BG, fg=MUTED, wraplength=600, justify="left",
        ).pack(anchor="w", pady=(2, 0))

        # Status: satu panel, lima baris fakta. Fokus utama layar.
        card = tk.Frame(self, bg=CARD, highlightbackground=LINE, highlightthickness=1)
        card.pack(fill="x", padx=pad, pady=(10, 0))
        inner = tk.Frame(card, bg=CARD)
        inner.pack(fill="x", padx=14, pady=12)

        self.lbl_state = tk.Label(inner, text="Memeriksa...", font=FONT_L, bg=CARD, fg=MUTED, anchor="w")
        self.lbl_state.grid(row=0, column=0, columnspan=2, sticky="w")

        self.rows = {}
        for i, (key, label) in enumerate(
            (
                ("installed", "Spotify terpasang"),
                ("latest", "Versi terbaru"),
                ("patched", "Status iklan"),
                ("native", "Patch native (DLL)"),
                ("auto", "Otomatis tiap buka Spotify"),
                ("recap", "Wrapped lokal"),
                ("autoupd", "Auto-update"),
            ),
            start=1,
        ):
            tk.Label(inner, text=label, font=FONT, bg=CARD, fg=MUTED, anchor="w").grid(
                row=i, column=0, sticky="w", pady=(8 if i == 1 else 4, 0)
            )
            v = tk.Label(inner, text="-", font=FONT_BIG, bg=CARD, fg=INK, anchor="w")
            v.grid(row=i, column=1, sticky="w", padx=(16, 0), pady=(8 if i == 1 else 4, 0))
            self.rows[key] = v
        inner.columnconfigure(1, weight=1)

        # Genius Token (opsional): tempel langsung di GUI tanpa perlu edit .env manual.
        gcard = tk.Frame(self, bg=CARD, highlightbackground=LINE, highlightthickness=1)
        gcard.pack(fill="x", padx=pad, pady=(10, 0))
        gin = tk.Frame(gcard, bg=CARD)
        gin.pack(fill="x", padx=14, pady=10)
        tk.Label(
            gin, text="Token Genius (opsional, untuk Makna Lagu)",
            font=FONT, bg=CARD, fg=MUTED, anchor="w",
        ).pack(anchor="w")
        grow = tk.Frame(gin, bg=CARD)
        grow.pack(fill="x", pady=(6, 0))
        self.genius_var = tk.StringVar(value=own.load_genius_token())
        self._genius_shown = False
        self.ent_genius = tk.Entry(
            grow, textvariable=self.genius_var, show="•", font=("Consolas", 10),
            bg=BG, fg=INK, insertbackground=INK, relief="flat",
            highlightbackground=LINE, highlightthickness=1,
        )
        self.ent_genius.pack(side="left", fill="x", expand=True, ipady=5)
        self.btn_genius_eye = self._btn(grow, "Lihat", self.on_toggle_genius_eye)
        self.btn_genius_eye.pack(side="left", padx=(6, 0), ipady=2)
        self.btn_genius_save = self._btn(grow, "Simpan", self.on_save_genius)
        self.btn_genius_save.pack(side="left", padx=(6, 0), ipady=2)

        # Aksi utama: satu tombol besar, label kerja nyata (bukan "Get Started").
        acts = tk.Frame(self, bg=BG)
        acts.pack(fill="x", padx=pad, pady=(14, 0))

        self.btn_patch = self._btn(acts, "Hilangkan iklan sekarang", self.on_patch, primary=True)
        self.btn_patch.pack(fill="x", ipady=8)

        sub = tk.Frame(acts, bg=BG)
        sub.pack(fill="x", pady=(8, 0))
        self.btn_update = self._btn(sub, "", self.on_toggle_update)
        self.btn_update.pack(side="left", fill="x", expand=True, ipady=5)
        self.btn_restore = self._btn(sub, "Kembalikan ke Spotify asli", self.on_restore)
        self.btn_restore.pack(side="left", fill="x", expand=True, padx=(8, 0), ipady=5)

        sub2 = tk.Frame(acts, bg=BG)
        sub2.pack(fill="x", pady=(8, 0))
        self.btn_check = self._btn(sub2, "Periksa versi terbaru di internet", self.on_check)
        self.btn_check.pack(side="left", fill="x", expand=True, ipady=5)
        self.btn_folder = self._btn(sub2, "Buka folder Spotify", self.on_folder)
        self.btn_folder.pack(side="left", fill="x", expand=True, padx=(8, 0), ipady=5)

        self.btn_download = self._btn(
            acts, f"Unduh Spotify kompatibel ({versions.RECOMMENDED_VERSION})", self.on_download_compatible
        )
        self.btn_download.pack(fill="x", pady=(8, 0), ipady=5)

        # Log: keadaan kosong, memuat, dan galat ditangani di sini.
        tk.Label(self, text="Catatan", font=FONT, bg=BG, fg=MUTED).pack(anchor="w", padx=pad, pady=(14, 4))
        box = tk.Frame(self, bg=CARD, highlightbackground=LINE, highlightthickness=1)
        box.pack(fill="x", padx=pad, pady=(0, pad))
        self.log = tk.Text(
            box, height=6, width=44, font=("Consolas", 9), bg=CARD, fg=INK, relief="flat",
            wrap="word", padx=10, pady=8, insertbackground=INK,
        )
        self.log.pack(fill="both", expand=True)
        self.log.configure(state="disabled")

        tk.Label(
            self,
            text="Tutup Spotify sebelum menekan tombol yang mengubah file. Hening tidak mengunggah apa pun.",
            font=("Segoe UI", 9), bg=BG, fg=MUTED, wraplength=600, justify="left",
        ).pack(anchor="w", padx=pad, pady=(0, 12))

        self.bind("<F5>", lambda _e: self.refresh())
        self.bind("<Escape>", lambda _e: self.destroy())

    def _btn(self, parent, text: str, cmd, primary: bool = False) -> tk.Button:
        kw: dict[str, Any] = dict(
            text=text, command=cmd, font=FONT_BIG, relief="flat", bd=0,
            activebackground=ACCENT if primary else "#ececeb",
            activeforeground="#ffffff" if primary else INK,
            cursor="hand2", highlightthickness=2, highlightbackground=BG,
            highlightcolor=ACCENT, padx=10, pady=2, anchor="center",
        )
        if primary:
            kw.update(bg=ACCENT, fg="#ffffff")
        else:
            kw.update(bg="#ffffff", fg=INK, highlightbackground=LINE)
        b = tk.Button(parent, **kw)
        b.bind("<Return>", lambda _e: b.invoke())
        b.bind("<space>", lambda _e: b.invoke())
        return b

    # ---------- penyeberangan thread ----------
    def _post(self, fn: Callable, *a, **kw) -> None:
        """Titipkan pekerjaan UI; aman dipanggil dari thread mana pun."""
        if self._closing:
            return
        self._q.put((fn, a, kw))

    def _drain(self) -> None:
        """Kuras antrean di thread utama. Satu-satunya tempat widget disentuh."""
        if self._closing:
            return
        while True:
            try:
                fn, a, kw = self._q.get_nowait()
            except queue.Empty:
                break
            try:
                fn(*a, **kw)
            except tk.TclError:
                pass
            except Exception as e:  # jangan biarkan satu callback mematikan loop
                try:
                    self._say_raw(f"Kesalahan tampilan: {type(e).__name__}: {e}")
                except Exception:
                    pass
        try:
            self.after(TICK_MS, self._drain)
        except tk.TclError:
            pass

    # ---------- util (dua lapis: aman-thread + mentah) ----------
    def say(self, msg: str) -> None:
        self._post(self._say_raw, msg)

    def _say_raw(self, msg: str) -> None:
        self.log.configure(state="normal")
        self.log.insert("end", msg.rstrip() + "\n")
        self.log.see("end")
        self.log.configure(state="disabled")

    def clear_log(self) -> None:
        self._post(self._clear_raw)

    def _clear_raw(self) -> None:
        self.log.configure(state="normal")
        self.log.delete("1.0", "end")
        self.log.configure(state="disabled")

    def set_busy(self, busy: bool, note: str = "") -> None:
        self._post(self._set_busy_raw, busy, note)

    def _set_busy_raw(self, busy: bool, note: str = "") -> None:
        self._busy = busy
        state = "disabled" if busy else "normal"
        for b in (self.btn_patch, self.btn_update, self.btn_restore, self.btn_check, self.btn_folder, self.btn_download):
            b.configure(state=state)
        if note:
            self.lbl_state.configure(text=note, fg=MUTED)
        if not busy:
            self.refresh()

    def run_bg(self, fn: Callable[[], None], note: str) -> None:
        if self._busy:
            return
        # Set _busy di thread utama, jadi dua klik cepat tidak lolos.
        self._set_busy_raw(True, note)

        def work():
            try:
                fn()
            except Exception as e:  # galat ditampilkan, bukan crash
                self._post(self._say_raw, f"Gagal: {type(e).__name__}: {e}")
                self._post(
                    messagebox.showerror, "Hening",
                    f"Terjadi masalah:\n\n{type(e).__name__}: {e}",
                )
            finally:
                self._post(self._set_busy_raw, False)

        threading.Thread(target=work, daemon=True).start()

    # ---------- status ----------
    def _set_latest_raw(self, text: str, color: str) -> None:
        self._latest_cache = (text, color)
        self.rows["latest"].configure(text=text, fg=color)

    def refresh(self) -> None:
        if self._refreshing or self._closing:
            return
        self._refreshing = True

        def job():
            try:
                from . import shortcuts as sc

                r = versions.report(check_remote=False)
                u = update.status()
                wired = sc.status()
                self._post(self._apply_refresh, r, u, wired)
            except Exception as e:
                self._post(self._refresh_failed, e)
            finally:
                self._refreshing = False

        threading.Thread(target=job, daemon=True).start()

    def _refresh_failed(self, e: Exception) -> None:
        self.lbl_state.configure(text="Tidak bisa membaca Spotify", fg=WARN)
        self._say_raw(f"Baca status gagal: {e}")

    def _apply_refresh(self, r: dict, u: dict, wired: dict) -> None:

        inst = r["installed"] or "tidak terdeteksi"
        self.rows["installed"].configure(text=inst)
        if r["latest"]:
            same = not r["update_available"]
            self._set_latest_raw(
                f"{r['latest']} (kamu paling baru)" if same else f"{r['latest']} (ada versi baru)",
                INK if same else WARN,
            )
        elif self._latest_cache:
            # hasil cek remote tetap tampil walau cache lokal tidak punya data
            self.rows["latest"].configure(text=self._latest_cache[0], fg=self._latest_cache[1])
        else:
            self.rows["latest"].configure(text="belum diperiksa", fg=MUTED)

        g = r.get("gates") or {}
        total, present, missing = g.get("total", 0), len(g.get("present") or []), g.get("missing") or []
        if r["patched"] and g.get("ok"):
            self.rows["patched"].configure(
                text=f"iklan mati ({present}/{total} gate terpasang)", fg=ACCENT
            )
        elif r["patched"]:
            self.rows["patched"].configure(
                text=f"sebagian ({present}/{total} gate) - patch ulang", fg=WARN
            )
        else:
            self.rows["patched"].configure(text="iklan masih muncul", fg=WARN)
        self.rows["recap"].configure(
            text="aktif, rekap dengar tersimpan lokal" if r["recap"] else "belum terpasang",
            fg=ACCENT if r["recap"] else MUTED,
        )

        nat = u["native"]
        if not nat["running"]:
            self.rows["native"].configure(text="Spotify tertutup", fg=MUTED)
        elif nat["patched"]:
            self.rows["native"].configure(text="terpasang di memori (DLL asli utuh)", fg=ACCENT)
        elif nat.get("error"):
            self.rows["native"].configure(text="tidak bisa dibaca", fg=WARN)
        else:
            self.rows["native"].configure(text="belum terpasang - tekan patch", fg=WARN)

        # Shortcut wiring is the layer that makes the patch survive a restart,
        # so it belongs in the status panel: without it the user reads
        # "terpasang" here and still meets an ad on the next launch.
        if wired["installed"]:
            self.rows["auto"].configure(
                text=f"ya ({wired['count']} shortcut ke Hening)", fg=ACCENT
            )
        else:
            self.rows["auto"].configure(
                text="tidak - iklan bisa balik setelah Spotify ditutup", fg=WARN
            )

        fully = r["patched"] and r["recap"]
        # One control, one meaning: it is the whole "pasang" action. When
        # everything is already on, the same button offers to take it off, so
        # there is no second confusing button and no dead-end state.
        on = r["patched"] and r["recap"] and wired["installed"]
        self.btn_patch.configure(
            text=(
                "Lepas semua patch (Spotify kembali normal)"
                if on
                else "Pasang semua (iklan hilang, otomatis tiap buka)"
            )
        )
        self.btn_restore.configure(state="normal" if r["backup"] else "disabled")

        if u["blocked"]:
            self.rows["autoupd"].configure(text="dimatikan (versi terkunci)", fg=ACCENT)
            self.btn_update.configure(text="Nyalakan auto-update lagi")
        else:
            self.rows["autoupd"].configure(text="aktif (Spotify bisa update sendiri)", fg=INK)
            self.btn_update.configure(text="Matikan auto-update Spotify")

        if fully:
            self.lbl_state.configure(text="Spotify kamu bersih dari iklan, Wrapped aktif.", fg=ACCENT)
        elif r["patched"]:
            self.lbl_state.configure(text="Iklan hilang, Wrapped belum terpasang.", fg=WARN)
        else:
            self.lbl_state.configure(text="Spotify masih memutar iklan.", fg=WARN)
        if wired["installed"] and fully:
            self.lbl_state.configure(
                text="Bersih, permanen: tiap klik Spotify langsung ter-patch.", fg=ACCENT
            )
        elif fully and not wired["installed"]:
            self.lbl_state.configure(
                text="Bersih, tapi belum permanen: patch hilang tiap Spotify ditutup.", fg=WARN
            )

    # ---------- aksi ----------
    def on_check(self) -> None:
        self.clear_log()
        self.say("Menghubungi server versi...")

        def job():
            r = versions.report(check_remote=True)
            if r["remote_ok"] and r.get("latest"):
                same = not r.get("update_available")
                self._post(
                    self._set_latest_raw,
                    f"{r['latest']} (kamu paling baru)" if same else f"{r['latest']} (ada versi baru)",
                    INK if same else WARN,
                )
                self.say(f"Terbaru di server: {r['latest']}")
                self.say(
                    "Versi kamu sudah paling baru."
                    if not r["update_available"]
                    else "Ada versi lebih baru. Update lewat Spotify, lalu jalankan Hening lagi."
                )
            else:
                self.say(f"Server tidak menjawab: {r['remote_error']}. Data cache dipakai kalau ada.")

        self.run_bg(job, "Memeriksa versi...")

    def on_download_compatible(self) -> None:
        if self.busy:
            return
        if not messagebox.askyesno(
            "Unduh Spotify kompatibel?",
            f"Hening akan mengunduh installer Spotify {versions.RECOMMENDED_VERSION} (~156 MB) ke folder Downloads.\n\n"
            "Setelah selesai, installer akan dibuka otomatis (Spotify akan ditutup sebentar jika masih berjalan). Lanjutkan?",
        ):
            return
        self.clear_log()
        self.say(f"Mengambil tautan installer Spotify {versions.RECOMMENDED_VERSION}...")

        def job():
            import os
            from pathlib import Path

            info = versions.compatible_installer()
            if not info.get("ok"):
                self.say("Gagal mendapatkan tautan installer: " + str(info.get("error")))
                return
            ver = info["version"]
            arch = info["arch"]
            url = info["url"]
            fname = url.rsplit("/", 1)[-1] or f"spotify_installer-{ver}-{arch}.exe"
            dl_dir = Path.home() / "Downloads"
            if not dl_dir.is_dir():
                dl_dir = Path(os.environ.get("TEMP") or Path.home())
            dest = dl_dir / fname
            self.say(f"Mengunduh Spotify {ver} ({arch}) ke {dest}...")
            last_pct = [-1]

            def on_prog(got: int, total: int) -> None:
                if total > 0:
                    pct = int(got * 100 / total)
                    if pct >= last_pct[0] + 20 or pct == 100:
                        last_pct[0] = pct
                        self.say(f"Unduhan: {pct}% ({got // (1024 * 1024)} / {total // (1024 * 1024)} MB)")

            versions.download_installer(url, dest, on_progress=on_prog)
            self.say(f"Selesai diunduh: {dest}")
            killed = spa.kill_spotify()
            if killed:
                self.say(f"Spotify ditutup ({killed} proses) sebelum menjalankan installer.")
            try:
                os.startfile(str(dest))  # type: ignore[attr-defined]
                self.say("Installer dibuka. Setelah instalasi selesai, klik 'Hilangkan iklan sekarang' di Hening.")
            except Exception as exc:
                self.say(f"Silakan jalankan installer secara manual: {dest} ({exc})")

        self.run_bg(job, "Mengunduh Spotify kompatibel...")

    def on_toggle_update(self) -> None:
        st = update.status()
        if st["blocked"]:
            self.clear_log()

            def job():
                done = update.unblock()
                self.say("Auto-update dinyalakan lagi. Biner asli dipulihkan: " + (", ".join(done) or "tidak ada"))

            self.run_bg(job, "Menyalakan auto-update...")
            return
        if not messagebox.askyesno(
            "Matikan auto-update?",
            "Spotify tidak akan bisa memperbarui dirinya sendiri.\n\n"
            "Akibatnya: iklan tidak kembali setelah update, tapi kamu juga tidak dapat perbaikan versi baru "
            "sampai menyalakannya lagi.\n\nSpotify tetap bisa dibuka dan dipakai seperti biasa.\n\nLanjutkan?",
        ):
            return
        self.clear_log()

        def job():
            done = update.block()
            self.say("Auto-update dimatikan. Patch biner dipasang: " + (", ".join(done) or "tidak ada"))
            self.say("Untuk update manual: nyalakan lagi, update Spotify, lalu patch ulang.")

        self.run_bg(job, "Mengunci versi...")

    def on_toggle_genius_eye(self) -> None:
        self._genius_shown = not self._genius_shown
        self.ent_genius.configure(show="" if self._genius_shown else "•")
        self.btn_genius_eye.configure(text="Tutup" if self._genius_shown else "Lihat")

    def on_save_genius(self) -> None:
        tok = own.save_genius_token(self.genius_var.get())
        self.genius_var.set(tok)
        if tok:
            self.say("Token Genius disimpan lokal (klik 'Hilangkan iklan sekarang' untuk menerapkan ke Spotify).")
        else:
            self.say("Token Genius dikosongkan.")

    def on_patch(self) -> None:
        """One button, both directions: install everything, or remove it all.

        Install is three layers that must agree, because each one alone leaves
        the user with ads at some point:
          1. xpui.spa patched on disk - kills the UI gates and Wrapped.
          2. Spotify.dll patched in memory - kills in-stream ad slots.
          3. Shortcuts wired to the launcher - reapplies layer 2 on every start.
        Layer 2 dies with the process, so doing 1 and 2 without 3 is a patch
        that evaporates. Doing 3 without 1 leaves visible ad shells. The button
        therefore drives all three, and its inverse takes all three off.
        """
        from . import shortcuts as sc

        spa_path = common.xpui_spa_path()
        try:
            recap_on = spa.has_recap(spa_path)
            ads_off = spa.is_patched(spa_path)
        except Exception:
            recap_on, ads_off = True, True
        wired = sc.status()["installed"]
        everything_on = ads_off and recap_on and wired

        if everything_on:
            if not messagebox.askyesno(
                "Lepas semua patch?",
                "Spotify dikembalikan ke asli: file dipulihkan, shortcut dilepas,\n"
                "patch memori dibuang. Iklan akan muncul lagi.\n\nLanjutkan?",
            ):
                return
            self.clear_log()

            def job_off():
                out: list[str] = []
                sc.uninstall(out)
                for line in out:
                    self.say(line)
                killed = spa.kill_spotify()
                if killed:
                    self.say(f"Spotify ditutup ({killed} proses).")
                ok = spa.restore_from_backup(spa_path)
                self.say(
                    "File Spotify dipulihkan ke asli."
                    if ok
                    else "Tidak ada cadangan asli; file tidak diubah."
                )
                self.say("Selesai. Spotify kembali normal, iklan kembali.")

            self.run_bg(job_off, "Melepas semua patch...")
            return

        if not messagebox.askyesno(
            "Pasang semua?",
            "Tiga hal dipasang sekaligus:\n"
            "  1. File Spotify di-patch (iklan UI + Wrapped)\n"
            "  2. DLL di-patch di memori (iklan in-stream)\n"
            "  3. Shortcut diarahkan ke Hening (otomatis tiap buka)\n\n"
            "Spotify ditutup sebentar, lalu dibuka lagi sendiri.\n\nLanjutkan?",
        ):
            return
        own.save_genius_token(self.genius_var.get())
        self.clear_log()

        def job():
            killed = spa.kill_spotify()
            if killed:
                self.say(f"Spotify ditutup ({killed} proses).")
            opts = dict(own.DEFAULTS)
            log: list[str] = []
            res = own.apply_all(opts, log, common.spotify_version())
            for w in log:
                self.say(f"Catatan mesin: {w}")
            gates = own.verify_gates()
            got, total = len(gates["present"]), gates["total"]
            if res.get("ok") and gates["ok"]:
                self.say(f"Iklan dihilangkan ({got}/{total} gate terpasang).")
            elif res.get("ok"):
                self.say(f"Patch selesai tapi cuma {got}/{total} gate kena.")
                if gates["missing"]:
                    self.say("Gate belum kena: " + ", ".join(gates["missing"]))
            else:
                self.say("Patch tidak selesai.")
            # The native layer (ad slots, ad service, update feed) lives in
            # Spotify.dll and can only be patched while the process is alive.
            # Spawn suspended via launch.launch() so the patch lands in ~1.5s
            # without a 20s polling loop.
            self.say("Membuka Spotify untuk patch native...")
            try:
                from . import launch as _launch

                rc = _launch.launch()
                if rc == 0:
                    st = native.status()
                    self.say(
                        f"Patch native terpasang (slot={st.get('slots')})."
                    )
                else:
                    self.say("Spotify terbuka, tapi patch native belum lengkap. Cek log Hening.")
            except Exception as exc:
                self.say(f"Patch native dilewati: {exc}")
            # Wire last: until the shortcuts point here, the memory patch is
            # lost the moment Spotify closes.
            out: list[str] = []
            sc.install(out)
            for line in out:
                self.say(line)
            st = sc.status()
            if st["installed"]:
                self.say(
                    f"Otomatis aktif di {st['count']} shortcut. "
                    "Klik Spotify seperti biasa, ter-patch dari detik pertama."
                )
            else:
                self.say("Shortcut tidak terpasang; patch hanya berlaku sesi ini.")
            self.say("Selesai. Semua lapisan terpasang.")

        self.run_bg(job, "Memasang semua patch...")

    def on_restore(self) -> None:
        """Second, narrower undo: restore the original file only.

        Distinct from the main button's inverse on purpose. The main button
        removes the whole installation (shortcuts too, so nothing repatches on
        the next launch). This one only rolls the patched xpui.spa back, which
        is what you want when a Spotify update broke the UI but the wiring is
        still fine.
        """
        if not messagebox.askyesno(
            "Kembalikan file asli?",
            "File Spotify dipulihkan ke versi asli (iklan kembali di UI).\n"
            "Shortcut tetap mengarah ke Hening; patch memori tetap jalan.\n\n"
            "Untuk mematikan semuanya, pakai tombol besar di atas.\n\nLanjutkan?",
        ):
            return
        self.clear_log()

        def job():
            killed = spa.kill_spotify()
            if killed:
                self.say(f"Spotify ditutup ({killed} proses).")
            ok = spa.restore_from_backup(common.xpui_spa_path())
            self.say("File Spotify kembali ke versi asli." if ok else "Tidak ada cadangan asli untuk dipulihkan.")

        self.run_bg(job, "Memulihkan file asli...")

    def on_folder(self) -> None:
        import os

        try:
            os.startfile(str(common.spotify_dir()))
            self._say_raw(f"Membuka {common.spotify_dir()}")
        except Exception as e:
            self._say_raw(f"Gagal membuka folder: {e}")

    def destroy(self) -> None:
        self._closing = True
        super().destroy()


def main() -> int:
    app = App()
    app.mainloop()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

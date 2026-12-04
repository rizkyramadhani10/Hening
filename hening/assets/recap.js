/* Hening Wrapped: hitung waktu dengar sendiri, tampilkan rekap di dalam Spotify.
   Tidak ada proses latar, tidak ada port, tidak ada request selain API internal
   Spotify yang sudah dipakai aplikasi ini sendiri.

   Data versi 2, dikunci per hari supaya filter rentang ("Semua" / "Tahun ini")
   benar-benar memfilter, bukan memperkirakan:
     { version: 2, since: ISO,
       days:    { "YYYY-MM-DD": menit },
       hours:   { "YYYY-MM-DD": { "0".."23": menit } },
       artists: { "YYYY-MM-DD": { nama: menit } },
       tracks:  { "YYYY-MM-DD": { "artis - judul": menit } } } */
(function () {
  "use strict";

  var KEY = "hening.recap.v2";
  var OLD_KEY = "hening.recap.v1";
  var CHIP_ID = "hening-wrapped-chip";
  var PANEL_ID = "hening-wrapped-panel";

  if (window.__heningWrappedLoaded) return;
  window.__heningWrappedLoaded = true;

  // ---------- penyimpanan ----------
  function emptyState() {
    return { version: 2, since: new Date().toISOString(), days: {}, hours: {}, artists: {}, tracks: {} };
  }

  function load() {
    var s = emptyState();
    try {
      var raw = window.localStorage.getItem(KEY);
      if (!raw) return s;
      var d = JSON.parse(raw);
      if (!d || typeof d !== "object" || d.version !== 2) return s;
      if (d.since) s.since = d.since;
      if (d.days && typeof d.days === "object") s.days = d.days;
      if (d.hours && typeof d.hours === "object") s.hours = d.hours;
      if (d.artists && typeof d.artists === "object") s.artists = d.artists;
      if (d.tracks && typeof d.tracks === "object") s.tracks = d.tracks;
    } catch (e) {}
    return s;
  }

  var state = load();

  var saveTimer = null;
  function save() {
    if (saveTimer) return;
    saveTimer = window.setTimeout(function () {
      saveTimer = null;
      try {
        window.localStorage.setItem(KEY, JSON.stringify(state));
      } catch (e) {}
    }, 3000);
  }

  function dayKey(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" + m : m) + "-" + (day < 10 ? "0" + day : day);
  }

  // ---------- pengamatan pemutaran ----------
  // Sumber kebenaran: penghitung waktu di now playing bar, format "00:12 / 03:45".
  // Selama angka posisi maju, audio sedang jalan. Tidak bergantung bahasa UI.
  var last = { pos: -1, at: 0 };

  function readTimes() {
    // Build 1.3.12: posisi dan durasi ada di dua elemen terpisah.
    var pEl = document.querySelector('[data-testid="playback-position"]');
    var dEl = document.querySelector('[data-testid="playback-duration"]');
    if (pEl) {
      var pTxt = (pEl.textContent || "").trim();
      if (/^\d+:\d{2}$/.test(pTxt)) {
        var dTxt = dEl ? (dEl.textContent || "").trim() : "";
        return { pos: clockToSec(pTxt), dur: /^\d+:\d{2}$/.test(dTxt) ? clockToSec(dTxt) : 0 };
      }
    }
    // Build lama: satu elemen "00:12 / 03:45".
    var el = document.querySelector('[data-testid="npb-playback-time"]');
    if (!el) return null;
    var txt = (el.textContent || "").trim();
    var m = /^(\d+):(\d{2})\s*\/\s*(\d+):(\d{2})/.exec(txt);
    if (m) {
      return {
        pos: parseInt(m[1], 10) * 60 + parseInt(m[2], 10),
        dur: parseInt(m[3], 10) * 60 + parseInt(m[4], 10)
      };
    }
    return null;
  }

  function clockToSec(t) {
    var m = /^(\d+):(\d{2})$/.exec(t);
    if (!m) return 0;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  // Tombol play/pause memberi tahu status tanpa menebak dari gerak posisi.
  // "Play" = sedang jeda, "Pause" = sedang jalan. null = tidak diketahui.
  function isPlaying() {
    var b = document.querySelector('[data-testid="control-button-playpause"]') ||
            document.querySelector('[data-testid="play-button"]');
    if (!b) return null;
    var lbl = (b.getAttribute("aria-label") || "").toLowerCase();
    if (!lbl) return null;
    if (lbl.indexOf("pause") >= 0) return true;
    if (lbl.indexOf("play") >= 0) return false;
    return null;
  }

  function readMeta() {
    // Judul dari tautan lagu, artis dari baris kedua; dua-duanya di now playing bar.
    var title = "";
    var lEl = document.querySelector('[data-testid="context-item-link"]');
    if (lEl) title = (lEl.textContent || "").trim();
    if (!title) {
      var tEl = document.querySelector('[data-testid="context-item-info-title"]');
      if (tEl) title = (tEl.textContent || "").trim();
    }
    if (!title) {
      var ms = window.navigator.mediaSession;
      var md = ms && ms.metadata;
      if (!md) return null;
      title = (md.title || "").trim();
      if (!title) return null;
      return { title: title, artist: (md.artist || "").trim() };
    }

    var artist = "";
    var aEl = document.querySelector('[data-testid="now-playing-widget-v2-byline"]') ||
              document.querySelector('[data-testid="context-item-info-second-row"]');
    if (aEl) artist = (aEl.textContent || "").trim();
    if (artist === title) artist = "";
    return { title: title, artist: artist };
  }

  function bump(obj, key, minutes) {
    obj[key] = (obj[key] || 0) + minutes;
  }

  function add(ms) {
    var minutes = ms / 60000;
    if (!(minutes > 0)) return;
    var now = new Date();
    var dk = dayKey(now);

    bump(state.days, dk, minutes);
    if (!state.hours[dk]) state.hours[dk] = {};
    bump(state.hours[dk], String(now.getHours()), minutes);

    var meta = readMeta();
    if (meta && meta.title) {
      if (!state.artists[dk]) state.artists[dk] = {};
      if (!state.tracks[dk]) state.tracks[dk] = {};
      if (meta.artist) bump(state.artists[dk], meta.artist, minutes);
      bump(state.tracks[dk], meta.artist ? meta.artist + " \u00b7 " + meta.title : meta.title, minutes);
    }
    save();
  }

  function tick() {
    var t = readTimes();
    if (!t) return;
    var now = Date.now();
    var playing = isPlaying();
    // Kalau tombol jelas bilang sedang jeda, jangan hitung apa pun.
    if (playing === false) {
      last.pos = t.pos;
      last.at = now;
      return;
    }
    if (last.pos >= 0 && t.pos > last.pos) {
      var dt = (t.pos - last.pos) * 1000;
      var gap = last.at ? now - last.at : 1000;
      if (dt > 8000) dt = 1000;   // lompatan besar, hampir pasti seek
      if (gap > 8000) dt = 1000;  // jendela sempat tidur (minimize)
      if (dt > 0) add(dt);
    }
    last.pos = t.pos;
    last.at = now;
  }

  // ---------- agregasi ----------
  function inRange(dk, range) {
    if (range === "year") return dk.indexOf(String(new Date().getFullYear()) + "-") === 0;
    return true;
  }

  function aggregate(range) {
    var out = { minutes: 0, days: 0, artists: {}, tracks: {}, hours: {}, since: null };
    for (var dk in state.days) {
      if (!Object.prototype.hasOwnProperty.call(state.days, dk)) continue;
      if (!inRange(dk, range)) continue;
      var m = state.days[dk] || 0;
      out.minutes += m;
      if (m > 0) out.days++;
      if (!out.since || dk < out.since) out.since = dk;

      var h = state.hours[dk] || {};
      for (var k in h) if (Object.prototype.hasOwnProperty.call(h, k)) bump(out.hours, k, h[k]);

      var a = state.artists[dk] || {};
      for (var ak in a) if (Object.prototype.hasOwnProperty.call(a, ak)) bump(out.artists, ak, a[ak]);

      var tr = state.tracks[dk] || {};
      for (var tk in tr) if (Object.prototype.hasOwnProperty.call(tr, tk)) bump(out.tracks, tk, tr[tk]);
    }
    return out;
  }

  function topList(obj, n) {
    var arr = [];
    for (var k in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) arr.push([k, obj[k] || 0]);
    }
    arr.sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
    return arr.slice(0, n);
  }

  function fmtMin(m) {
    m = m || 0;
    if (m > 0 && m < 1) return "kurang dari 1 mnt";
    m = Math.round(m);
    if (m < 60) return m + " mnt";
    var h = Math.floor(m / 60), r = m % 60;
    if (h < 24) return h + " jam " + r + " mnt";
    var d = Math.floor(h / 24);
    return d + " hari " + (h % 24) + " jam";
  }

  function streak() {
    var n = 0, d = new Date();
    if ((state.days[dayKey(d)] || 0) <= 0) d.setDate(d.getDate() - 1);
    for (var guard = 0; guard < 3650; guard++) {
      if ((state.days[dayKey(d)] || 0) <= 0) break;
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }

  function peakHour(hours) {
    var best = null, bestV = 0;
    for (var h in hours) {
      if (Object.prototype.hasOwnProperty.call(hours, h) && hours[h] > bestV) { bestV = hours[h]; best = h; }
    }
    if (best === null || bestV <= 0) return null;
    var hh = parseInt(best, 10);
    return { hour: hh, text: (hh < 10 ? "0" + hh : hh) + ":00", minutes: bestV };
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  // ---------- gaya ----------
  var cssInjected = false;
  function injectCss() {
    if (cssInjected || document.getElementById("hening-wrapped-css")) return;
    cssInjected = true;
    var s = document.createElement("style");
    s.id = "hening-wrapped-css";
    s.textContent = [
      "#" + PANEL_ID + "{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.65)}",
      "#" + PANEL_ID + " .hw-box{position:relative;width:min(560px,92vw);max-height:86vh;overflow:auto;background:#121212;color:#fff;border-radius:8px;padding:24px;box-shadow:0 16px 48px rgba(0,0,0,.6);font-family:'Spotify Mix UI',Segoe UI,sans-serif}",
      "#" + PANEL_ID + " h2{margin:0 0 4px;font-size:28px;line-height:1.1;letter-spacing:-.02em}",
      "#" + PANEL_ID + " .hw-sub{color:#b3b3b3;font-size:12px;margin-bottom:18px;line-height:1.5}",
      "#" + PANEL_ID + " button{font-family:inherit;cursor:pointer}",
      "#" + PANEL_ID + " .hw-tabs{display:flex;gap:8px;margin-bottom:18px}",
      "#" + PANEL_ID + " .hw-tab{background:#1f1f1f;color:#eaeaea;border:1px solid #333;border-radius:999px;padding:6px 14px;font-size:13px}",
      "#" + PANEL_ID + " .hw-tab[aria-pressed='true']{background:#fff;color:#111;border-color:#fff;font-weight:600}",
      "#" + PANEL_ID + " .hw-close{position:absolute;top:12px;right:16px;background:none;border:0;color:#b3b3b3;font-size:22px;line-height:1;padding:4px 8px}",
      "#" + PANEL_ID + " .hw-close:hover{color:#fff}",
      "#" + PANEL_ID + " .hw-hero{font-size:44px;font-weight:700;letter-spacing:-.03em;margin:6px 0 2px;line-height:1.05}",
      "#" + PANEL_ID + " .hw-hero-cap{color:#b3b3b3;font-size:12px;margin-bottom:20px}",
      "#" + PANEL_ID + " .hw-row{display:flex;align-items:baseline;gap:10px;padding:6px 0;font-size:14px}",
      "#" + PANEL_ID + " .hw-rank{color:#6a6a6a;width:18px;flex:0 0 18px;font-variant-numeric:tabular-nums}",
      "#" + PANEL_ID + " .hw-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      "#" + PANEL_ID + " .hw-val{color:#b3b3b3;font-size:12px;flex:0 0 auto;font-variant-numeric:tabular-nums}",
      "#" + PANEL_ID + " .hw-bar{height:3px;background:#1f1f1f;border-radius:2px;margin:0 0 8px 28px}",
      "#" + PANEL_ID + " .hw-bar>i{display:block;height:100%;background:#1ed760;border-radius:2px}",
      "#" + PANEL_ID + " h3{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#b3b3b3;margin:20px 0 8px;font-weight:600}",
      "#" + PANEL_ID + " .hw-empty{color:#8a8a8a;font-size:13px;padding:8px 0;line-height:1.5}",
      "#" + PANEL_ID + " .hw-foot{margin-top:22px;padding-top:14px;border-top:1px solid #262626;display:flex;justify-content:space-between;align-items:center;gap:12px;color:#8a8a8a;font-size:11px;flex-wrap:wrap}",
      "#" + PANEL_ID + " .hw-reset{background:none;border:1px solid #3a3a3a;color:#b3b3b3;border-radius:999px;padding:4px 10px;font-size:11px}",
      "#" + PANEL_ID + " .hw-reset:hover{border-color:#f15e6c;color:#f15e6c}",
      "#" + PANEL_ID + " .hw-hour{display:flex;align-items:flex-end;gap:2px;height:44px;margin-top:6px}",
      "#" + PANEL_ID + " .hw-hour>span{flex:1;background:#333;border-radius:1px 1px 0 0;min-height:2px}",
      "#" + PANEL_ID + " .hw-hour>span.on{background:#1ed760}",
      "#" + PANEL_ID + " .hw-hours-cap{display:flex;justify-content:space-between;color:#6a6a6a;font-size:10px;margin-top:4px}",
      "#" + PANEL_ID + " .hw-tab:focus-visible,#" + PANEL_ID + " .hw-close:focus-visible,#" + PANEL_ID + " .hw-reset:focus-visible{outline:2px solid #1ed760;outline-offset:2px}",
      "#" + CHIP_ID + "{display:inline-flex;align-items:center}",
      "#" + CHIP_ID + ":focus-visible{outline:2px solid #1ed760;outline-offset:2px}",
      "#hening-wrapped-fly{position:fixed;left:16px;bottom:88px;z-index:2147482000;background:#1ed760;color:#0b0b0b;border:0;border-radius:999px;padding:8px 16px;font:600 13px 'Spotify Mix UI',Segoe UI,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.5);cursor:pointer}",
      "#hening-wrapped-fly:hover{background:#1fdf64}",
      "#hening-wrapped-fly:focus-visible{outline:2px solid #fff;outline-offset:2px}"
    ].join("\n");
    document.head.appendChild(s);
  }

  // ---------- isi panel ----------
  var currentRange = "all";

  function buildRows(list, emptyText) {
    if (!list.length) return '<div class="hw-empty">' + esc(emptyText || "Belum ada data. Putar beberapa lagu dulu.") + '</div>';
    var max = list[0][1] || 1;
    var html = "";
    for (var i = 0; i < list.length; i++) {
      var name = list[i][0], val = list[i][1];
      var w = Math.max(2, Math.round(val / max * 100));
      html += '<div class="hw-row"><span class="hw-rank">' + (i + 1) + '</span>' +
        '<span class="hw-name" title="' + esc(name) + '">' + esc(name) + '</span>' +
        '<span class="hw-val">' + esc(fmtMin(val)) + '</span></div>' +
        '<div class="hw-bar"><i style="width:' + w + '%"></i></div>';
    }
    return html;
  }

  var apiTop = null;      // hasil userTopContent (4 minggu terakhir), null = belum dapat
  var apiTried = false;

  function apiSectionHtml() {
    if (!apiTried) return '<div class="hw-empty">Memuat daftar dari Spotify...</div>';
    if (!apiTop || (!apiTop.artists.length && !apiTop.tracks.length)) {
      return '<div class="hw-empty">Spotify tidak mengirim daftar teratas. Biasanya karena sesi belum siap, akun belum login penuh, atau akun gratis.</div>';
    }
    var html = '<h3>Teratas di Spotify, 4 minggu terakhir</h3>';
    var i;
    if (apiTop.artists.length) {
      for (i = 0; i < Math.min(5, apiTop.artists.length); i++) {
        html += '<div class="hw-row"><span class="hw-rank">' + (i + 1) + '</span><span class="hw-name">' +
          esc(apiTop.artists[i].name) + '</span><span class="hw-val">artis</span></div>';
      }
    }
    if (apiTop.tracks.length) {
      for (i = 0; i < Math.min(5, apiTop.tracks.length); i++) {
        var t = apiTop.tracks[i];
        html += '<div class="hw-row"><span class="hw-rank">' + (i + 1) + '</span><span class="hw-name" title="' +
          esc(t.name) + '">' + esc(t.name) + '</span><span class="hw-val">' + esc(t.artist || "lagu") + '</span></div>';
      }
    }
    return html;
  }

  function renderPanel(box) {
    var agg = aggregate(currentRange);
    var peak = peakHour(agg.hours);
    var sinceTxt = "sejak fitur dipasang";
    if (agg.since) {
      var p = agg.since.split("-");
      sinceTxt = "dari " + p[2] + "/" + p[1] + "/" + p[0];
    }

    var hourMax = 1, hh;
    for (hh = 0; hh < 24; hh++) hourMax = Math.max(hourMax, agg.hours[String(hh)] || 0);
    var hourBars = "";
    for (hh = 0; hh < 24; hh++) {
      var v = agg.hours[String(hh)] || 0;
      var pct = v > 0 ? Math.max(6, Math.round(v / hourMax * 100)) : 2;
      var on = peak && peak.hour === hh ? " on" : "";
      hourBars += '<span class="' + on.trim() + '" style="height:' + pct + '%"></span>';
    }

    box.innerHTML =
      '<button class="hw-close" type="button" aria-label="Tutup rekap">\u00d7</button>' +
      '<h2>Wrapped</h2>' +
      '<div class="hw-sub">Dihitung di perangkat ini ' + esc(sinceTxt) + '. Angka milikmu, disimpan lokal.</div>' +
      '<div class="hw-tabs" role="group" aria-label="Rentang waktu">' +
        '<button class="hw-tab" type="button" data-range="all" aria-pressed="' + (currentRange === "all") + '">Semua</button>' +
        '<button class="hw-tab" type="button" data-range="year" aria-pressed="' + (currentRange === "year") + '">Tahun ' + new Date().getFullYear() + '</button>' +
      '</div>' +
      '<div class="hw-hero">' + esc(fmtMin(agg.minutes)) + '</div>' +
      '<div class="hw-hero-cap">total waktu dengar</div>' +
      '<h3>Artis teratas</h3>' + buildRows(topList(agg.artists, 5), "Belum ada data artis di rentang ini.") +
      '<h3>Lagu teratas</h3>' + buildRows(topList(agg.tracks, 5), "Belum ada data lagu di rentang ini.") +
      '<h3>Jam favorit</h3>' +
      (peak
        ? '<div class="hw-row"><span class="hw-name">Paling sering jam ' + esc(peak.text) + '</span><span class="hw-val">' + esc(fmtMin(peak.minutes)) + '</span></div>'
        : '<div class="hw-empty">Belum ada data di rentang ini.</div>') +
      '<div class="hw-hour" aria-hidden="true">' + hourBars + '</div>' +
      '<div class="hw-hours-cap"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>' +
      '<h3>Runtutan</h3>' +
      '<div class="hw-row"><span class="hw-name">Hari beruntun dengar</span><span class="hw-val">' + streak() + ' hari</span></div>' +
      '<div class="hw-row"><span class="hw-name">Hari aktif</span><span class="hw-val">' + agg.days + ' hari</span></div>' +
      apiSectionHtml() +
      '<div class="hw-foot"><span>Data lokal, tidak dikirim ke mana pun.</span>' +
        '<button class="hw-reset" type="button">Hapus data</button></div>';

    box.querySelector(".hw-close").addEventListener("click", closePanel);
    var tabs = box.querySelectorAll(".hw-tab");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener("click", function (ev) {
        currentRange = ev.currentTarget.getAttribute("data-range");
        renderPanel(box);
      });
    }
    box.querySelector(".hw-reset").addEventListener("click", function () {
      if (!window.confirm("Hapus semua data rekap di perangkat ini?")) return;
      state = emptyState();
      try {
        window.localStorage.removeItem(KEY);
        window.localStorage.removeItem(OLD_KEY);
      } catch (e) {}
      save();
      renderPanel(box);
    });
  }

  function openPanel() {
    if (document.getElementById(PANEL_ID)) return;
    injectCss();
    var wrap = document.createElement("div");
    wrap.id = PANEL_ID;
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-label", "Rekap dengar");
    var box = document.createElement("div");
    box.className = "hw-box";
    wrap.appendChild(box);
    wrap.addEventListener("click", function (e) { if (e.target === wrap) closePanel(); });
    document.body.appendChild(wrap);
    renderPanel(box);
    loadApiOnce(box);
    var closeBtn = box.querySelector(".hw-close");
    if (closeBtn) closeBtn.focus();
    window.__heningWrappedEsc = function (e) { if (e.key === "Escape") closePanel(); };
    document.addEventListener("keydown", window.__heningWrappedEsc, true);
  }

  function closePanel() {
    var el = document.getElementById(PANEL_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    if (window.__heningWrappedEsc) {
      document.removeEventListener("keydown", window.__heningWrappedEsc, true);
      window.__heningWrappedEsc = null;
    }
  }

  // ---------- chip di bar filter Home ----------
  var chipObserver = null;

  function chipRow() {
    var scroller = document.querySelector(".skZ4mdJF4e0hK0sAJpuj");
    if (scroller && scroller.querySelector("button")) return scroller;
    var byLabel = document.querySelector('button[aria-label="All"]');
    if (byLabel) {
      var p = byLabel.parentNode;
      for (var i = 0; i < 3 && p; i++) {
        if (p.querySelectorAll("button").length >= 3) return p;
        p = p.parentNode;
      }
    }
    return null;
  }

  function ensureChip() {
    if (document.getElementById(CHIP_ID)) return;
    var row = chipRow();
    if (!row) return;

    // Donor: chip asli yang sudah dirender React, supaya kelas dan gayanya identik.
    var donor = null;
    var btns = row.querySelectorAll("button");
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].textContent.trim() === "All") continue;
      if (btns[i].getAttribute("aria-label")) { donor = btns[i]; break; }
    }
    if (!donor) return;

    var chip = donor.cloneNode(true);
    chip.id = CHIP_ID;
    chip.setAttribute("aria-label", "Wrapped, rekap dengar");
    chip.removeAttribute("data-testid");
    chip.removeAttribute("aria-pressed");
    chip.removeAttribute("aria-checked");
    chip.removeAttribute("aria-expanded");
    chip.removeAttribute("disabled");
    chip.removeAttribute("data-active");
    var kids = chip.querySelectorAll("span");
    for (var k = kids.length - 1; k >= 0; k--) kids[k].parentNode.removeChild(kids[k]);
    chip.textContent = "Wrapped";
    chip.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      openPanel();
    });

    var holder = document.createElement("div");
    holder.setAttribute("data-hening", "wrapped");
    holder.style.display = "inline-flex";
    holder.appendChild(chip);

    var lastWrapper = null;
    for (var j = 0; j < btns.length; j++) {
      var w = btns[j].parentNode;
      if (w && w.parentNode === row) lastWrapper = w;
    }
    if (lastWrapper) row.insertBefore(holder, lastWrapper.nextSibling);
    else row.appendChild(holder);
  }

  function watchChips() {
    if (chipObserver) return;
    var root = document.querySelector(".xCEkyVpabf3oVGmFQVej") || document.body;
    var pending = null;
    chipObserver = new MutationObserver(function () {
      if (document.getElementById(CHIP_ID)) return;
      if (pending) return;
      pending = window.setTimeout(function () { pending = null; ensureChip(); }, 200);
    });
    chipObserver.observe(root, { childList: true, subtree: true });
  }

  // ---------- API internal: artis dan lagu teratas ----------
  var token = null;
  var realFetch = window.fetch;
  if (typeof realFetch === "function") {
    window.fetch = function (input, init) {
      try {
        var url = typeof input === "string" ? input : (input && input.url) || "";
        if (url.indexOf("api-partner.spotify.com") >= 0 || url.indexOf("spclient") >= 0) {
          var h = (init && init.headers) || (input && input.headers);
          if (h && typeof h.get === "function") {
            var a = h.get("Authorization") || h.get("authorization");
            if (a && a.indexOf("Bearer ") === 0) token = a.slice(7);
          } else if (h && typeof h === "object") {
            var a2 = h.Authorization || h.authorization;
            if (a2 && String(a2).indexOf("Bearer ") === 0) token = String(a2).slice(7);
          }
        }
      } catch (e) {}
      return realFetch.apply(this, arguments);
    };
  }

  var TOP_HASH = "61b7353d3625780022dbc63d459eb64cd609e7e5e2a820f9160d65030efe2e15";

  function fetchTop(timeRange) {
    if (!token) return Promise.resolve(null);
    var body = {
      variables: {
        includeTopArtists: true,
        topArtistsInput: { offset: 0, limit: 20, sortBy: "AFFINITY", timeRange: timeRange },
        includeTopTracks: true,
        topTracksInput: { offset: 0, limit: 20, sortBy: "AFFINITY", timeRange: timeRange }
      },
      operationName: "userTopContent",
      extensions: { persistedQuery: { version: 1, sha256Hash: TOP_HASH } }
    };
    return realFetch("https://api-partner.spotify.com/pathfinder/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify(body)
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var p = j && j.data && j.data.me && j.data.me.profile;
      if (!p) return null;
      var out = { artists: [], tracks: [] };
      var ta = p.topArtists, tt = p.topTracks;
      if (ta && ta.items) {
        for (var i = 0; i < ta.items.length; i++) {
          var d = ta.items[i] && ta.items[i].data;
          if (d && d.name) out.artists.push({ name: d.name, uri: d.uri });
        }
      }
      if (tt && tt.items) {
        for (var k = 0; k < tt.items.length; k++) {
          var t = tt.items[k] && tt.items[k].data;
          if (!t || !t.name) continue;
          var who = (t.artists && t.artists.items && t.artists.items[0] && t.artists.items[0].profile && t.artists.items[0].profile.name) || "";
          out.tracks.push({ name: t.name, artist: who, uri: t.uri });
        }
      }
      return out;
    }).catch(function () { return null; });
  }

  function loadApiOnce(box) {
    if (apiTried) return;
    apiTried = true;
    fetchTop("SHORT_TERM").then(function (res) {
      apiTop = res;
      if (document.getElementById(PANEL_ID)) renderPanel(box);
    });
  }

  // Jalan lain kalau chip tidak bisa dipasang. tick diekspos untuk pengujian.
  window.__heningWrapped = {
    open: openPanel,
    close: closePanel,
    state: function () { return state; },
    top: fetchTop,
    tick: tick
  };

  // ---------- boot ----------
  var FLY_ID = "hening-wrapped-fly";

  // Jaring pengaman: kalau bar filter Home tidak pernah muncul (layout beda,
  // update Spotify, atau halaman lain), tetap ada satu jalan masuk ke panel.
  function ensureFly() {
    if (document.getElementById(FLY_ID) || document.getElementById(CHIP_ID)) return;
    if (document.getElementById(PANEL_ID)) return;
    injectCss();
    var b = document.createElement("button");
    b.id = FLY_ID;
    b.type = "button";
    b.textContent = "Wrapped";
    b.setAttribute("aria-label", "Buka rekap dengar");
    b.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      openPanel();
    });
    document.body.appendChild(b);
  }

  function boot() {
    try {
      window.setInterval(tick, 1000);
      var tries = 0;
      ensureChip();
      watchChips();
      var iv = window.setInterval(function () {
        tries++;
        ensureChip();
        if (document.getElementById(CHIP_ID) || tries > 240) window.clearInterval(iv);
      }, 500);
      // 90 detik tanpa chip berarti jalur chip gagal; pasang tombol cadangan.
      window.setTimeout(function () {
        if (!document.getElementById(CHIP_ID)) ensureFly();
      }, 90000);
    } catch (e) {
      if (window.console) window.console.warn("Hening wrapped:", e);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

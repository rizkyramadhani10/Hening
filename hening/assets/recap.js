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
    var P = "#" + PANEL_ID;
    s.textContent = [
      // Satu layar, tanpa gulir: tinggi dipatok ke viewport dan semua baris
      // memakai minmax(0,...) supaya isi kartu memotong diri sendiri, bukan
      // mendorong panel jadi panjang ke bawah.
      P + "{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(0,0,0,.74)}",
      P + " .hw-box{position:relative;box-sizing:border-box;display:grid;grid-template-rows:auto auto auto;gap:12px;width:min(1040px,96vw);max-height:min(92vh,760px);background:#0b0b0b;color:#fff;border:1px solid #1f1f1f;border-radius:18px;padding:20px 22px;box-shadow:0 24px 70px rgba(0,0,0,.7);font-family:'Spotify Mix UI',Segoe UI,sans-serif;overflow:hidden}",
      // Satu-satunya glow di panel, dipakai sebagai tanda identitas Wrapped
      // (rujukan desainnya memang begitu), bukan hiasan di semua elemen.
      P + " .hw-box::before{content:'';position:absolute;right:-150px;top:-170px;width:400px;height:400px;border-radius:50%;background:radial-gradient(circle,rgba(30,215,96,.16),rgba(30,215,96,0) 70%);pointer-events:none}",
      P + " button{font-family:inherit;cursor:pointer}",
      P + " .hw-top{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.15fr);gap:14px;min-height:0}",
      P + " .hw-id{display:flex;flex-direction:column;min-width:0;padding-top:2px}",
      P + " .hw-brand{color:#b3b3b3;font-size:11px;letter-spacing:.02em}",
      P + " h2{margin:2px 0 0;line-height:.92;letter-spacing:-.045em;font-weight:800}",
      P + " .hw-word{display:block;font-size:clamp(30px,4.4vw,52px)}",
      P + " .hw-year{display:block;color:#1ed760;font-size:clamp(34px,5.2vw,62px)}",
      P + " .hw-sub{color:#8f8f8f;font-size:11.5px;line-height:1.5;margin-top:auto;padding-top:10px}",
      P + " .hw-tabs{display:flex;gap:7px;margin-top:12px}",
      P + " .hw-tab{background:#1c1c1c;color:#eaeaea;border:1px solid #2e2e2e;border-radius:999px;padding:5px 13px;font-size:12px}",
      P + " .hw-tab[aria-pressed='true']{background:#fff;color:#111;border-color:#fff;font-weight:600}",
      P + " .hw-close{position:absolute;top:8px;right:10px;display:flex;align-items:center;justify-content:center;width:34px;height:34px;background:none;border:0;color:#9a9a9a;font-size:22px;line-height:1;border-radius:9px;z-index:2}",
      P + " .hw-close:hover{color:#fff}",
      P + " .hw-hero{position:relative;display:flex;flex-direction:column;gap:8px;min-width:0;background:#121212;border-radius:16px;padding:15px 18px;overflow:hidden}",
      P + " .hw-hero-lab{display:flex;align-items:center;gap:7px;color:#a7a7a7;font-size:12px}",
      P + " .hw-hero-lab svg{flex:0 0 auto;width:14px;height:14px}",
      P + " .hw-hero-val{font-size:clamp(24px,3.2vw,40px);font-weight:700;letter-spacing:-.03em;line-height:1.06;text-wrap:balance}",
      // Batang equalizer ini bukan hiasan: 24 batang = menit dengar per jam,
      // jadi grafiknya sekaligus menjawab "kapan aku paling sering dengar".
      P + " .hw-eq{margin-top:auto;display:flex;align-items:flex-end;gap:3px;height:52px}",
      P + " .hw-eq span{flex:1;background:#262626;border-radius:2px;min-height:3px}",
      P + " .hw-eq span.on{background:#1ed760}",
      P + " .hw-eq-cap{display:flex;justify-content:space-between;color:#8a8a8a;font-size:10px;margin-top:2px}",
      P + " .hw-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px;min-height:0}",
      P + " .hw-card{display:flex;flex-direction:column;min-height:0;min-width:0;background:#121212;border-radius:16px;padding:14px 15px;overflow:hidden}",
      P + " .hw-card-h{display:flex;align-items:center;gap:8px;flex:0 0 auto}",
      P + " .hw-card-h svg{flex:0 0 auto;width:15px;height:15px}",
      P + " .hw-card-h h3{margin:0;font-size:12.5px;font-weight:600;color:#fff;letter-spacing:0}",
      P + " .hw-list{list-style:none;margin:9px 0 0;padding:0;display:flex;flex-direction:column;justify-content:space-between;gap:3px;flex:1;min-height:0;overflow:hidden}",
      P + " .hw-list li{display:flex;align-items:center;gap:9px;min-height:0;font-size:13px;line-height:1.2}",
      P + " .hw-rank{flex:0 0 12px;color:#8a8a8a;font-size:11px;font-variant-numeric:tabular-nums}",
      P + " .hw-art{flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:#282828;color:#a7a7a7;font-size:10px;font-weight:700;text-transform:uppercase;overflow:hidden}",
      P + " .hw-art.sq{border-radius:5px}",
      P + " .hw-name{flex:1;min-width:0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.25}",
      P + " .hw-val{flex:0 0 auto;color:#9a9a9a;font-size:11px;font-variant-numeric:tabular-nums}",
      P + " .hw-stat{display:flex;align-items:center;gap:8px;padding:6px 0;font-size:12.5px;min-width:0}",
      P + " .hw-stat svg{flex:0 0 auto;width:14px;height:14px}",
      P + " .hw-stat b{margin-left:auto;flex:0 0 auto;background:#1e1e1e;border-radius:999px;padding:3px 10px;font-size:11px;font-weight:600;color:#eaeaea}",
      P + " .hw-sep{height:1px;background:#1e1e1e;margin:10px 0 8px;flex:0 0 auto}",
      P + " .hw-mini-cap{color:#8a8a8a;font-size:10.5px;line-height:1.4;margin-bottom:7px}",
      P + " .hw-thumbs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px;margin-top:auto}",
      P + " .hw-thumbs i{display:flex;align-items:center;justify-content:center;aspect-ratio:1/1;border-radius:5px;background:#242424;color:#8a8a8a;font-size:10px;font-style:normal;font-weight:700;text-transform:uppercase;overflow:hidden}",
      P + " .hw-empty{color:#8a8a8a;font-size:12px;line-height:1.5;padding:6px 0}",
      P + " .hw-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;color:#8a8a8a;font-size:10.5px;border-top:1px solid #1c1c1c;padding-top:9px}",
      P + " .hw-reset{background:none;border:1px solid #333;color:#9a9a9a;border-radius:999px;padding:7px 13px;font-size:10.5px;line-height:1.2;min-height:30px}",
      P + " .hw-reset:hover{border-color:#f15e6c;color:#f15e6c}",
      P + " .hw-tab:focus-visible," + P + " .hw-close:focus-visible," + P + " .hw-reset:focus-visible{outline:2px solid #1ed760;outline-offset:2px}",
      // Layar sempit atau pendek: baru boleh menggulir, karena di layar normal
      // panel memang dikunci satu tampilan.
      "@media (max-width:860px){" +
        "#" + PANEL_ID + " .hw-box{width:96vw;padding:16px}" +
        "#" + PANEL_ID + " .hw-top{grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:12px}" +
        "#" + PANEL_ID + " .hw-hero{padding:13px 14px}" +
        "#" + PANEL_ID + " .hw-hero-val{font-size:30px}" +
        "#" + PANEL_ID + " .hw-eq{height:34px;gap:2px}" +
        "#" + PANEL_ID + " .hw-cards{grid-template-columns:1fr 1fr;gap:10px}" +
        "#" + PANEL_ID + " .hw-card:last-child{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;column-gap:16px;align-items:start}" +
        "#" + PANEL_ID + " .hw-card:last-child .hw-card-h{grid-column:1/-1}" +
        "#" + PANEL_ID + " .hw-card{padding:13px 14px}" +
        "#" + PANEL_ID + " .hw-sep,#" + PANEL_ID + " .hw-mini-cap{display:none}" +
        "#" + PANEL_ID + " .hw-thumbs{grid-column:1/-1;max-width:330px;margin-top:10px}" +
        "#" + PANEL_ID + " .hw-word{font-size:34px}}" +
      "@media (max-height:620px){#" + PANEL_ID + " .hw-eq{height:34px}" +
        "#" + PANEL_ID + " .hw-word{font-size:26px}" +
        "#" + PANEL_ID + " .hw-year{font-size:30px}}",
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

  var ICON = {
    clock: '<svg viewBox="0 0 16 16" fill="none" stroke="#a7a7a7" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.6V8l2.4 1.5"/></svg>',
    spark: '<svg viewBox="0 0 16 16" fill="#1ed760" aria-hidden="true"><path d="M8 1.2l1.5 4.1 4.1 1.5-4.1 1.5L8 12.4 6.5 8.3 2.4 6.8l4.1-1.5z"/></svg>',
    note: '<svg viewBox="0 0 16 16" fill="#1ed760" aria-hidden="true"><path d="M13 2.2v8.4a2.3 2.3 0 1 1-1.5-2.15V4.4L7 5.4v6.1a2.3 2.3 0 1 1-1.5-2.15V4.2z"/></svg>',
    cal: '<svg viewBox="0 0 16 16" fill="none" stroke="#1ed760" stroke-width="1.3" aria-hidden="true"><rect x="2.2" y="3.4" width="11.6" height="10.2" rx="2"/><path d="M2.2 6.6h11.6M5.6 2v2.4M10.4 2v2.4"/></svg>',
    flame: '<svg viewBox="0 0 16 16" fill="#1ed760" aria-hidden="true"><path d="M8 1.4s3.4 3 3.4 6.2A3.4 3.4 0 0 1 8 11a3.4 3.4 0 0 1-3.4-3.4C4.6 4.4 8 1.4 8 1.4z"/><path d="M6.6 14.4h2.8" stroke="#1ed760" stroke-width="1.3"/></svg>'
  };

  function initials(s) {
    var parts = String(s).split(/[\s·]+/).filter(function (x) { return x; });
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2);
    return (parts[0][0] + parts[1][0]);
  }

  // Satu baris daftar: peringkat, keping inisial (bukan gambar palsu), nama,
  // dan nilai menit di kanan.
  function buildRows(list, emptyText, square) {
    if (!list.length) return '<div class="hw-empty">' + esc(emptyText || "Belum ada data di rentang ini.") + '</div>';
    var html = "";
    for (var i = 0; i < list.length; i++) {
      var raw = String(list[i][0]);
      var name = raw, sub = "";
      var dot = raw.indexOf(" \u00b7 ");
      if (dot > 0) { sub = raw.slice(0, dot); name = raw.slice(dot + 3); }
      html += '<li><span class="hw-rank">' + (i + 1) + '</span>' +
        '<span class="hw-art' + (square ? " sq" : "") + '">' + esc(initials(name)) + '</span>' +
        '<span class="hw-name" title="' + esc(name) + '">' + esc(name) +
          (sub ? ' <span style="color:#8a8a8a">' + esc(sub) + '</span>' : "") + '</span>' +
        '<span class="hw-val">' + esc(fmtMin(list[i][1])) + '</span></li>';
    }
    return '<ul class="hw-list">' + html + '</ul>';
  }

  var apiTop = null;      // hasil userTopContent (4 minggu terakhir), null = belum dapat
  var apiTried = false;

  function apiThumbsHtml() {
    if (!apiTried) return '<div class="hw-empty">Memuat dari Spotify...</div>';
    if (!apiTop || !apiTop.tracks.length) {
      return '<div class="hw-empty">Spotify tidak mengirim daftar teratas. Biasanya sesi belum siap atau akun gratis.</div>';
    }
    var html = '<div class="hw-thumbs">';
    for (var i = 0; i < Math.min(5, apiTop.tracks.length); i++) {
      var t = apiTop.tracks[i];
      html += '<i title="' + esc(t.artist + " - " + t.name) + '">' + esc(initials(t.name)) + '</i>';
    }
    return html + '</div>';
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

    var totalTxt = fmtMin(agg.minutes);
    var words = totalTxt.split(" ");
    var heroHtml = words.length > 2
      ? esc(words.slice(0, -2).join(" ")) + "<br>" + esc(words.slice(-2).join(" "))
      : esc(totalTxt);

    box.innerHTML =
      '<button class="hw-close" type="button" aria-label="Tutup rekap">\u00d7</button>' +
      '<div class="hw-top">' +
        '<div class="hw-id">' +
          '<div class="hw-brand">Spotify</div>' +
          '<h2><span class="hw-word">Wrapped</span><span class="hw-year">' + new Date().getFullYear() + '</span></h2>' +
          '<div class="hw-sub">Dihitung di perangkat ini ' + esc(sinceTxt) + '.<br>Angka milikmu, disimpan lokal.</div>' +
          '<div class="hw-tabs" role="group" aria-label="Rentang waktu">' +
            '<button class="hw-tab" type="button" data-range="all" aria-pressed="' + (currentRange === "all") + '">Semua</button>' +
            '<button class="hw-tab" type="button" data-range="year" aria-pressed="' + (currentRange === "year") + '">Tahun ' + new Date().getFullYear() + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="hw-hero">' +
          '<div class="hw-hero-lab">' + ICON.clock + '<span>Total waktu dengar</span></div>' +
          '<div class="hw-hero-val">' + heroHtml + '</div>' +
          '<div class="hw-eq" aria-hidden="true">' + hourBars + '</div>' +
          '<div class="hw-eq-cap"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="hw-cards">' +
        '<div class="hw-card"><div class="hw-card-h">' + ICON.spark + '<h3>Artis teratas</h3></div>' +
          buildRows(topList(agg.artists, 4), "Belum ada data artis di rentang ini.", false) + '</div>' +
        '<div class="hw-card"><div class="hw-card-h">' + ICON.note + '<h3>Lagu teratas</h3></div>' +
          buildRows(topList(agg.tracks, 4), "Belum ada data lagu di rentang ini.", true) + '</div>' +
        '<div class="hw-card"><div class="hw-card-h">' + ICON.flame + '<h3>Runtutan</h3></div>' +
          '<div class="hw-stat">' + ICON.cal + '<span>Hari beruntun dengar</span><b>' + streak() + ' hari</b></div>' +
          '<div class="hw-stat">' + ICON.flame + '<span>Hari aktif</span><b>' + agg.days + ' hari</b></div>' +
          '<div class="hw-stat">' + ICON.clock + '<span>Jam favorit</span><b>' + (peak ? esc(peak.text) : "—") + '</b></div>' +
          '<div class="hw-sep"></div>' +
          '<div class="hw-mini-cap">Teratas di Spotify, 4 minggu terakhir</div>' +
          apiThumbsHtml() +
        '</div>' +
      '</div>' +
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

  // Fokus harus berputar di dalam dialog. Tanpa ini Tab bisa keluar ke shell
  // Spotify di belakang overlay, dan pengguna keyboard kehilangan jejak.
  function trapTab(e, box) {
    if (e.key !== "Tab") return;
    var f = box.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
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
    window.__heningWrappedEsc = function (e) {
      if (e.key === "Escape") closePanel();
      else trapTab(e, box);
    };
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

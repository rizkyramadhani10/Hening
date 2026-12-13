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
  var THEME_KEY = "hening.theme.v1";
  var CHIP_ID = "hening-wrapped-chip";
  var ZEN_CHIP_ID = "hening-zen-chip";
  var ZEN_OVERLAY_ID = "hening-zen-overlay";
  var ZEN_BTN_ID = "hening-zen-btn";
  var ZEN_KEY = "hening_zen_home_v1";
  var PANEL_ID = "hening-wrapped-panel";

  var THEMES = {
    pink: {
      name: "Magenta Silk",
      pill: "/hening/pills/pills-red.webp",
      mainBg: "/hening/main_bg/red_main_bg.webp",
      bottomBg: "/hening/bottom/red_bottom.webp",
      bg: "#1d0b17", surface: "#2c1223", border: "#803262", cardBorder: "#542140",
      accent: "#ff6eb4", glow: "rgba(255,110,180,.28)",
      wash: "#731e50", shellBg: "#150810", shellElevated: "#240f1d", shellHighlight: "#331629", shellSidebar: "#1b0b15"
    },
    purple: {
      name: "Violet Grid",
      pill: "/hening/pills/pils-pink.webp",
      mainBg: "/hening/main_bg/pink_main_bg.webp",
      bottomBg: "/hening/bottom/pink_bottom.webp",
      bg: "#150b24", surface: "#211238", border: "#6e3fb8", cardBorder: "#48287a",
      accent: "#b57bff", glow: "rgba(181,123,255,.28)",
      wash: "#4c1d95", shellBg: "#10081c", shellElevated: "#1b0f2e", shellHighlight: "#271742", shellSidebar: "#140b24"
    },
    blue: {
      name: "Sapphire Crystal",
      pill: "/hening/pills/pills-blue.webp",
      mainBg: "/hening/main_bg/blue_main_bg.webp",
      bottomBg: "/hening/bottom/blue_bottom.webp",
      bg: "#091428", surface: "#112240", border: "#2c5aa0", cardBorder: "#1e3d6e",
      accent: "#60a5fa", glow: "rgba(96,165,250,.28)",
      wash: "#1b3f8b", shellBg: "#070f1f", shellElevated: "#0e1d36", shellHighlight: "#162a4d", shellSidebar: "#0a1529"
    },
    green: {
      name: "Emerald Wave",
      pill: "/hening/pills/pills-green.webp",
      mainBg: "/hening/main_bg/green_main_bg.webp",
      bottomBg: "/hening/bottom/green_bottom.webp",
      bg: "#081912", surface: "#102b20", border: "#207050", cardBorder: "#164d37",
      accent: "#34d399", glow: "rgba(52,211,153,.28)",
      wash: "#0a5e40", shellBg: "#06120d", shellElevated: "#0c2219", shellHighlight: "#133325", shellSidebar: "#081811"
    },
    auto: {
      name: "Chameleon (Ikut Cover)",
      pill: "/hening/pills/pills-blue.webp",
      mainBg: "",
      bottomBg: "",
      bg: "#101218", surface: "#181c26", border: "#3d465c", cardBorder: "#293040",
      accent: "#7dd3fc", glow: "rgba(125,211,252,.28)",
      wash: "#23304d", shellBg: "#0b0d12", shellElevated: "#141822", shellHighlight: "#1e2433", shellSidebar: "#0e1118"
    }
  };

  var chameleonCache = {};
  var lastChameleonUrl = "";

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
  }

  function hslStr(h, s, l) { return "hsl(" + h + "," + s + "%," + l + "%)"; }
  function hslaStr(h, s, l, a) { return "hsla(" + h + "," + s + "%," + l + "%," + a + ")"; }

  function buildChameleonTheme(h, s, isMono) {
    var sat = isMono ? Math.min(8, Math.max(0, Math.round(s))) : Math.max(46, Math.min(88, Math.round(s)));
    var accSat = isMono ? sat : Math.max(72, sat);
    var accLum = isMono ? 84 : 68;
    var pillRot = Math.round((h - 222 + 360) % 360);
    var pillSat = isMono ? Math.max(4, Math.round(s * 2)) : Math.max(70, Math.min(130, Math.round(s * 1.15 + 35)));
    return {
      name: "Chameleon (Ikut Cover)",
      pill: "/hening/pills/pills-blue.webp",
      pillFilter: isMono ? ("saturate(" + pillSat + "%) brightness(1.06)") : ("hue-rotate(" + pillRot + "deg) saturate(" + pillSat + "%)"),
      mainBgCss: "radial-gradient(ellipse 85% 65% at 82% 85%," + hslaStr(h, sat, isMono ? 34 : 44, isMono ? ".26" : ".42") + " 0%,transparent 65%),radial-gradient(ellipse 70% 55% at 14% 12%," + hslaStr((h + 24) % 360, sat, isMono ? 28 : 38, isMono ? ".18" : ".28") + " 0%,transparent 65%)",
      bottomBgCss: "linear-gradient(105deg," + hslaStr(h, sat, isMono ? 24 : 32, isMono ? ".42" : ".52") + " 0%," + hslStr(h, Math.min(45, sat), 9) + " 48%," + hslaStr((h + 20) % 360, sat, isMono ? 26 : 36, isMono ? ".36" : ".44") + " 100%)",
      bg: hslStr(h, Math.min(44, sat), 9),
      surface: hslStr(h, Math.min(42, sat), 14),
      border: hslStr(h, Math.min(55, sat), 34),
      cardBorder: hslStr(h, Math.min(48, sat), 24),
      accent: hslStr(h, accSat, accLum),
      glow: hslaStr(h, accSat, isMono ? 76 : 64, isMono ? ".20" : ".30"),
      wash: hslStr(h, Math.min(60, sat), 26),
      shellBg: hslStr(h, Math.min(42, sat), 7),
      shellElevated: hslStr(h, Math.min(40, sat), 12),
      shellHighlight: hslStr(h, Math.min(42, sat), 17),
      shellSidebar: hslStr(h, Math.min(42, sat), 9)
    };
  }

  function sampleCoverColor(url) {
    if (!url || chameleonCache[url]) {
      if (url && chameleonCache[url] && currentTheme === "auto") applyThemeVars(chameleonCache[url]);
      return;
    }
    try {
      var im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = function () {
        try {
          var cv = document.createElement("canvas");
          cv.width = 12; cv.height = 12;
          var ctx = cv.getContext("2d");
          ctx.drawImage(im, 0, 0, 12, 12);
          var data = ctx.getImageData(0, 0, 12, 12).data;
          var bins = [];
          for (var b = 0; b < 12; b++) bins.push({ w: 0, sin: 0, cos: 0, s: 0 });
          var sumS = 0, nPix = data.length / 4;
          for (var i = 0; i < data.length; i += 4) {
            var hsl = rgbToHsl(data[i], data[i + 1], data[i + 2]);
            sumS += hsl[1];
            if (hsl[1] < 14 || hsl[2] < 10 || hsl[2] > 90) continue;
            var lumPen = 1 - Math.abs(hsl[2] - 50) / 60;
            var wt = hsl[1] * Math.max(0.2, lumPen);
            var idx = Math.floor(((hsl[0] + 15) % 360) / 30);
            var rad = hsl[0] * Math.PI / 180;
            bins[idx].w += wt;
            bins[idx].sin += Math.sin(rad) * wt;
            bins[idx].cos += Math.cos(rad) * wt;
            bins[idx].s += hsl[1] * wt;
          }
          var avgS = nPix ? (sumS / nPix) : 0;
          var bestIdx = -1, bestW = 0, totalW = 0;
          for (var j = 0; j < 12; j++) {
            totalW += bins[j].w;
            if (bins[j].w > bestW) { bestW = bins[j].w; bestIdx = j; }
          }
          var pal;
          if (avgS < 13 || bestIdx < 0 || totalW < 60) {
            pal = buildChameleonTheme(210, avgS, true);
          } else {
            var win = bins[bestIdx];
            var domH = Math.round((Math.atan2(win.sin, win.cos) * 180 / Math.PI + 360) % 360);
            var domS = Math.round(win.s / win.w);
            pal = buildChameleonTheme(domH, domS, false);
          }
          chameleonCache[url] = pal;
          if (currentTheme === "auto") applyThemeVars(pal);
        } catch (e) {}
      };
      im.src = url;
    } catch (e) {}
  }

  function syncChameleon() {
    if (currentTheme !== "auto") return;
    var u = readArt();
    if (!u || u === lastChameleonUrl) return;
    lastChameleonUrl = u;
    sampleCoverColor(u);
  }

  function loadTheme() {
    try {
      var t = window.localStorage.getItem(THEME_KEY);
      if (t && THEMES[t]) return t;
    } catch (e) {}
    return "pink";
  }

  var currentTheme = loadTheme();

  function applyThemeVars(t) {
    var r = document.documentElement.style;
    r.setProperty("--hw-bg", t.bg);
    r.setProperty("--hw-surface", t.surface);
    r.setProperty("--hw-border", t.border);
    r.setProperty("--hw-card-border", t.cardBorder);
    r.setProperty("--hw-accent", t.accent);
    r.setProperty("--hw-glow", t.glow);
    r.setProperty("--hw-wash", t.wash);
    r.setProperty("--hw-shell-bg", t.shellBg);
    r.setProperty("--hw-shell-elevated", t.shellElevated);
    r.setProperty("--hw-shell-highlight", t.shellHighlight);
    r.setProperty("--hw-shell-sidebar", t.shellSidebar);
    r.setProperty("--hw-pill-img", "url('" + t.pill + "')");
    r.setProperty("--hw-pill-filter", t.pillFilter || "brightness(1)");
    r.setProperty("--hw-main-img", t.mainBgCss || (t.mainBg ? "url('" + t.mainBg + "')" : "none"));
    r.setProperty("--hw-bottom-img", t.bottomBgCss || (t.bottomBg ? "url('" + t.bottomBg + "')" : "none"));
    r.setProperty("--background-base", t.shellBg, "important");
    r.setProperty("--background-elevated-base", t.shellElevated, "important");
    r.setProperty("--background-elevated-highlight", t.shellHighlight, "important");
    r.setProperty("--background-tinted-base", "rgba(255,255,255,.08)", "important");
    r.setProperty("--spice-main", t.shellBg, "important");
    r.setProperty("--spice-sidebar", t.shellSidebar, "important");
    r.setProperty("--essential-bright-accent", t.accent, "important");
    r.setProperty("--background-bright-accent", t.accent, "important");
    r.setProperty("--text-bright-accent", t.accent, "important");
    r.setProperty("--essential-positive", t.accent, "important");
    r.setProperty("--text-positive", t.accent, "important");
    r.setProperty("--background-positive", t.accent, "important");
    r.setProperty("--is-active-fg-color", t.accent, "important");
    r.setProperty("--spice-button", t.accent, "important");
    r.setProperty("--spice-button-active", t.accent, "important");
  }

  function setTheme(id) {
    if (!THEMES[id]) return;
    currentTheme = id;
    if (id === "auto") lastChameleonUrl = "";
    try { window.localStorage.setItem(THEME_KEY, id); } catch (e) {}
    applyThemeCss();
    if (id === "auto") syncChameleon();
    var p = document.getElementById(PANEL_ID);
    if (p) {
      var dots = p.querySelectorAll(".hw-dot");
      for (var i = 0; i < dots.length; i++) {
        dots[i].setAttribute("aria-pressed", dots[i].getAttribute("data-theme") === id ? "true" : "false");
      }
    }
  }

  function applyThemeCss() {
    var t = THEMES[currentTheme] || THEMES.pink;
    applyThemeVars(t);
    if (document.getElementById("hening-theme-css")) return;
    var s = document.createElement("style");
    s.id = "hening-theme-css";
    s.textContent = [
      // Transisi halus supaya pergantian tema terasa mengalir, tidak mendadak
      ".main-view-container,[data-testid='now-playing-bar'],.XvuTwlgQRqJ5NnVLN9ZH,.LiEjwLua6RNBCvlysAT2,#" + CHIP_ID + "{transition:background-color .55s ease,color .45s ease,border-color .55s ease,box-shadow .55s ease,filter .35s ease}",
      ".LiEjwLua6RNBCvlysAT2,.XvuTwlgQRqJ5NnVLN9ZH{background-color:var(--hw-shell-bg) !important}",
      ".main-view-container{background-color:var(--hw-shell-bg) !important;background-image:var(--hw-main-img) !important;background-size:cover !important;background-position:center top !important;background-repeat:no-repeat !important}",
      "[data-testid='now-playing-bar']{background-color:var(--hw-shell-bg) !important;background-image:var(--hw-bottom-img) !important;background-size:cover !important;background-position:center !important;background-repeat:no-repeat !important;border-radius:10px !important;border-top:1px solid rgba(255,255,255,.10) !important}",
      // Biarkan main_bg menembus mulus tanpa garis potong dari header Home Spotify
      ".kMaYBahSBLOnErF7DLR2,.C7cZi_r4kXJXHQfCIkc0,.abaOKiBFYzK4MTa3XHD9{background-color:transparent !important;--background-base-high-contrast:transparent !important;background-image:none !important}",
      // Header sticky Home saat di-scroll ikut warna tema aktif, bukan warna kartu shortcut Spotify
      ".xCEkyVpabf3oVGmFQVej,.dtglbjFWIMhmwHwayh7P{background-color:var(--hw-shell-bg) !important;background-image:var(--hw-bottom-img,none) !important;background-size:cover !important;background-position:center !important}",
      ".xCEkyVpabf3oVGmFQVej.dtglbjFWIMhmwHwayh7P:after{background-color:rgba(0,0,0,.25) !important}",
      // Kartu shortcut di Home sedikit tembus pandang tanpa backdrop-filter berat agar scroll tetap 60fps
      "[data-testid='home-page'] [data-testid='shortcut-card'],.Z35BWOA10YGn5uc9YgAp{background-color:rgba(255,255,255,.075) !important;border:1px solid rgba(255,255,255,.09) !important;transition:background-color .2s ease,border-color .2s ease}",
      "[data-testid='home-page'] [data-testid='shortcut-card']:hover,.Z35BWOA10YGn5uc9YgAp:hover{background-color:rgba(255,255,255,.13) !important;border-color:rgba(255,255,255,.20) !important}",
      // Ubah seluruh aksen hijau bawaan Spotify (play button, checkmark, shuffle/repeat, progress & volume bar)
      ".encore-dark-theme,.encore-bright-accent-set{--essential-bright-accent:var(--hw-accent) !important;--background-bright-accent:var(--hw-accent) !important;--text-bright-accent:var(--hw-accent) !important;--essential-positive:var(--hw-accent) !important;--text-positive:var(--hw-accent) !important;--is-active-fg-color:var(--hw-accent) !important}",
      ".encore-bright-accent-set{--background-base:var(--hw-accent) !important;--background-highlight:var(--hw-accent) !important;--background-press:var(--hw-accent) !important}",
      "[data-testid='now-playing-bar'] button[aria-checked='true'],[data-testid='now-playing-bar'] button[aria-checked='mixed'],[data-testid='now-playing-bar'] button[aria-pressed='true'],[data-testid='now-playing-bar'] button[data-active='true']{color:var(--hw-accent) !important}",
      "[data-testid='now-playing-bar'] button[aria-checked='true'] svg,[data-testid='now-playing-bar'] button[aria-checked='mixed'] svg,[data-testid='now-playing-bar'] button[aria-pressed='true'] svg,[data-testid='now-playing-bar'] button[data-active='true'] svg,[data-testid='now-playing-bar'] [data-encore-id='icon'][style*='1ed760'],[data-testid='now-playing-bar'] [style*='30, 215, 96']{color:var(--hw-accent) !important;fill:var(--hw-accent) !important}",
      "[data-testid='now-playing-bar'] button[aria-checked='true']::after,[data-testid='now-playing-bar'] button[aria-pressed='true']::after,[data-testid='now-playing-bar'] button[data-active='true']::after{background-color:var(--hw-accent) !important}",
      ".f42lbbUT05gjuREF86Hw{--is-active-fg-color:var(--hw-accent) !important;position:relative}",
      ".f42lbbUT05gjuREF86Hw:hover .qZF4mfP5FsbcWwCdfwH9,.mqxKTlEZSgZ7waDd3Kl7:hover .qZF4mfP5FsbcWwCdfwH9{background-color:var(--hw-accent) !important}",
      "[data-testid='playback-progressbar'] .qZF4mfP5FsbcWwCdfwH9{background:linear-gradient(90deg,rgba(255,255,255,.72) 0%,var(--hw-accent) 100%) !important}",
      // Partikel yang mengikuti ujung progress bar saat audio berjalan
      "@keyframes hwPbFloat{0%{transform:translate(0,0) scale(1);opacity:.95}100%{transform:translate(-14px,-11px) scale(.2);opacity:0}}",
      "@keyframes hwPbFloat2{0%{transform:translate(0,0) scale(.9);opacity:.85}100%{transform:translate(-10px,9px) scale(.2);opacity:0}}",
      "#hw-pb-fx{position:absolute;top:50%;left:var(--progress-bar-transform,0%);width:0;height:0;pointer-events:none;z-index:4;opacity:0;transition:opacity .25s ease}",
      "#hw-pb-fx.playing{opacity:1}",
      "#hw-pb-fx .hw-pb-glow{position:absolute;left:-6px;top:-6px;width:12px;height:12px;border-radius:50%;background:radial-gradient(circle,var(--hw-accent),transparent 70%);filter:blur(2px)}",
      "#hw-pb-fx i{position:absolute;left:-2px;top:-2px;width:4px;height:4px;border-radius:50%;background:var(--hw-accent);box-shadow:0 0 6px var(--hw-accent);animation:hwPbFloat 1.1s ease-out infinite}",
      "#hw-pb-fx i.p2{width:3px;height:3px;animation-name:hwPbFloat2;animation-duration:1.35s;animation-delay:.35s}",
      "#hw-pb-fx i.p3{width:3px;height:3px;animation-duration:1.55s;animation-delay:.7s}",
      // Efek ambient ringan (tanpa filter:blur/drop-shadow berat): hanya composited transform & opacity
      "@keyframes hwBreath{0%,100%{transform:translate3d(0,0,0) scale(1);opacity:.48}50%{transform:translate3d(-20px,14px,0) scale(1.1);opacity:.78}}",
      "@keyframes hwTwinkle{0%,100%{transform:translate3d(0,0,0) scale(.75) rotate(0deg);opacity:.18}50%{transform:translate3d(0,-7px,0) scale(1.12) rotate(12deg);opacity:.88}}",
      "#hening-ambient{position:absolute;inset:0;pointer-events:none;z-index:0;overflow:hidden}",
      ".main-view-container{position:relative}",
      ".hw-orb{position:absolute;border-radius:50%;background:radial-gradient(circle,var(--hw-glow) 0%,transparent 65%);animation:hwBreath 14s ease-in-out infinite;will-change:transform,opacity}",
      ".hw-orb.o1{width:480px;height:480px;right:4%;top:8%}",
      ".hw-orb.o2{width:360px;height:360px;left:18%;bottom:14%;animation-duration:18s;animation-delay:-6s;opacity:.35}",
      ".hw-sp{position:absolute;color:var(--hw-accent);animation:hwTwinkle 6s ease-in-out infinite;will-change:transform,opacity}",
      "body.hw-paused .hw-orb,body.hw-paused .hw-sp,body.hw-paused #hw-pb-fx i,body.hw-amb-off .hw-orb,body.hw-amb-off .hw-sp{animation-play-state:paused}",
      "@media (prefers-reduced-motion:reduce){.hw-orb,.hw-sp,#hw-pb-fx i{animation:none}}",
      "#" + CHIP_ID + "{position:relative;display:inline-flex;align-items:center;justify-content:center;width:112px;height:32px;padding:0;border-radius:999px;border:1px solid rgba(255,255,255,.22);background-color:var(--hw-surface);background-image:var(--hw-pill-img);background-size:100% 100%;background-position:center;background-repeat:no-repeat;box-shadow:0 2px 12px var(--hw-glow);filter:var(--hw-pill-filter,brightness(1))}",
      "#" + CHIP_ID + ":hover{filter:var(--hw-pill-filter,brightness(1)) brightness(1.14);transform:translateY(-1px)}",
      // Zen Clean Home & Fullscreen Zen Player Overlay
      "[data-hening-zen='hide']{display:none !important}",
      "body.hw-zen-open [data-testid='now-playing-bar']{position:relative !important;z-index:2147482400 !important}",
      "#" + ZEN_CHIP_ID + ",#" + ZEN_BTN_ID + "{display:inline-flex;align-items:center;gap:5px;height:32px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:rgba(255,255,255,.88);font:600 13px 'Spotify Mix UI',Segoe UI,sans-serif;cursor:pointer;transition:background-color .2s ease,color .2s ease,border-color .2s ease,transform .15s ease}",
      "#" + ZEN_BTN_ID + "{height:26px;padding:0 9px;margin-right:4px;font-size:11px}",
      "#" + ZEN_CHIP_ID + ":hover,#" + ZEN_BTN_ID + ":hover{background:rgba(255,255,255,.16);border-color:var(--hw-accent);color:var(--hw-accent);transform:translateY(-1px)}",
      "#" + ZEN_CHIP_ID + " svg,#" + ZEN_BTN_ID + " svg{width:13px;height:13px;flex:0 0 auto}",
      "#" + ZEN_OVERLAY_ID + "{position:fixed;inset:0 0 88px 0;z-index:2147482200;display:flex;flex-direction:column;background-color:var(--hw-shell-bg,#070b09);background-image:radial-gradient(circle at 28% 50%,var(--hw-glow,rgba(30,215,96,.24)) 0%,transparent 52%),var(--hw-main-img,none);background-size:cover;background-position:center;color:#fff;font-family:'Spotify Mix UI',Segoe UI,sans-serif;overflow:hidden;opacity:0;transform:scale(.985) translateY(10px);transition:opacity .36s cubic-bezier(.22,1,.36,1),transform .36s cubic-bezier(.22,1,.36,1)}",
      "#" + ZEN_OVERLAY_ID + ".open{opacity:1;transform:scale(1) translateY(0)}",
      "@keyframes hzDrift{0%,100%{transform:translate3d(0,22px,0) scale(1);opacity:.30}50%{transform:translate3d(24px,-38px,0) scale(1.14);opacity:.52}}",
      "@keyframes hzRipple{0%{transform:translate3d(-50%,-42%,0) scale(.55);opacity:.26}100%{transform:translate3d(-50%,-62%,0) scale(1.85);opacity:0}}",
      "@keyframes hzRise{0%{transform:translate3d(0,105vh,0) scale(.75);opacity:0}12%{opacity:.85}85%{opacity:.65}100%{transform:translate3d(0,-18vh,0) scale(1.1);opacity:0}}",
      ".hz-fx{position:absolute;inset:0;pointer-events:none;z-index:0;overflow:hidden}",
      ".hz-orb{position:absolute;border-radius:50%;background:radial-gradient(circle,var(--hw-glow,rgba(30,215,96,.3)) 0%,transparent 68%);animation:hzDrift 15s ease-in-out infinite;will-change:transform,opacity}",
      ".hz-orb.o1{width:560px;height:560px;left:-6%;top:-10%}",
      ".hz-orb.o2{width:480px;height:480px;right:-4%;bottom:-12%;animation-duration:19s;animation-delay:-7s}",
      ".hz-orb.o3{width:380px;height:380px;left:42%;top:18%;opacity:.22;animation-duration:23s;animation-delay:-11s}",
      ".hz-ring{position:absolute;width:320px;height:320px;border-radius:50%;border:1px solid var(--hw-accent,#1ed760);animation:hzRipple 8s cubic-bezier(.2,.6,.3,1) infinite;will-change:transform,opacity}",
      ".hz-pt{position:absolute;top:0;width:3px;height:3px;border-radius:50%;background:var(--hw-accent,#fff);box-shadow:0 0 8px var(--hw-accent,#fff);animation:hzRise 8s linear infinite;will-change:transform,opacity}",
      ".hz-streak{position:absolute;top:0;width:1.5px;height:38px;border-radius:999px;background:linear-gradient(to bottom,var(--hw-accent,#fff),transparent);opacity:.45;animation:hzRise 5.5s linear infinite;will-change:transform,opacity}",
      "body.hw-paused .hz-fx *{animation-play-state:paused}",
      "@media (prefers-reduced-motion:reduce){.hz-fx *{animation:none}}",
      ".hz-top{position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;padding:14px 156px 12px 66px;flex:0 0 auto}",
      ".hz-pill{position:relative;z-index:10;-webkit-app-region:no-drag;display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.09);color:#fff;font:600 13px 'Spotify Mix UI',Segoe UI,sans-serif;cursor:pointer;transition:background .18s ease,border-color .18s ease}",
      ".hz-pill:hover{background:rgba(255,255,255,.16);border-color:var(--hw-accent)}",
      ".hz-pill *,.hz-ico *{pointer-events:none}",
      ".hz-pill svg{width:14px;height:14px;color:var(--hw-accent)}",
      ".hz-actions{position:relative;z-index:10;-webkit-app-region:no-drag;display:flex;align-items:center;gap:8px}",
      ".hz-ico{position:relative;z-index:10;-webkit-app-region:no-drag;display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 11px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.07);color:rgba(255,255,255,.84);font:600 12px 'Spotify Mix UI',Segoe UI,sans-serif;cursor:pointer;transition:background .18s ease,color .18s ease,border-color .18s ease}",
      ".hz-ico:hover,.hz-ico[aria-pressed='true']{background:rgba(255,255,255,.15);border-color:var(--hw-accent);color:var(--hw-accent)}",
      ".hz-ico svg{width:15px;height:15px}",
      ".hz-stage{position:relative;z-index:2;flex:1;min-height:0;display:grid;grid-template-columns:minmax(260px,340px) 1px minmax(340px,470px);align-items:center;justify-content:center;gap:48px;padding:12px 48px 28px 84px}",
      "@media (max-width:860px){.hz-stage{grid-template-columns:1fr;gap:22px;padding:10px 24px}.hz-div{display:none}.hz-art{width:200px !important;height:200px !important}}",
      ".hz-left{display:flex;flex-direction:column;align-items:flex-start;justify-self:end;width:290px;max-width:100%;min-width:0}",
      ".hz-art{width:290px;height:290px;border-radius:16px;object-fit:cover;background:rgba(255,255,255,.06);box-shadow:0 24px 70px rgba(0,0,0,.68),0 0 70px var(--hw-glow);border:1px solid rgba(255,255,255,.12);transition:transform .35s ease}",
      ".hz-title{margin-top:20px;font-size:25px;font-weight:800;letter-spacing:-.02em;line-height:1.18;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".hz-artist{margin-top:4px;font-size:15px;color:rgba(255,255,255,.68);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".hz-sub-btns{display:flex;align-items:center;gap:12px;margin-top:14px}",
      ".hz-sub-btn{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:rgba(255,255,255,.82);font:600 12px 'Spotify Mix UI',Segoe UI,sans-serif;cursor:pointer}",
      ".hz-sub-btn:hover{background:rgba(255,255,255,.14);border-color:var(--hw-accent);color:var(--hw-accent)}",
      ".hz-div{width:1px;height:320px;background:linear-gradient(to bottom,transparent,rgba(255,255,255,.16),transparent)}",
      ".hz-lyrics{height:380px;overflow-y:auto;padding:120px 8px;scrollbar-width:none;-webkit-mask-image:linear-gradient(to bottom,transparent 0%,#000 18%,#000 82%,transparent 100%);mask-image:linear-gradient(to bottom,transparent 0%,#000 18%,#000 82%,transparent 100%)}",
      ".hz-lyrics::-webkit-scrollbar{display:none}",
      ".hz-line{font-size:22px;font-weight:600;line-height:1.48;color:rgba(255,255,255,.38);margin:0 0 18px;transition:color .28s ease,transform .28s ease,text-shadow .28s ease;transform-origin:left center}",
      ".hz-line.on{font-size:28px;font-weight:800;color:var(--hw-accent,#1ed760);text-shadow:0 0 26px var(--hw-glow);transform:scale(1.02)}",
      ".hz-line.past{color:rgba(255,255,255,.52)}",
      ".hz-ly-empty{font-size:16px;color:rgba(255,255,255,.52);line-height:1.6}",
      // Tombol & panel Makna Lagu (Genius API)
      "#hening-meaning-btn{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 9px;margin-right:4px;border-radius:999px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.07);color:rgba(255,255,255,.86);font:600 11px 'Spotify Mix UI',Segoe UI,sans-serif;cursor:pointer;transition:background .15s ease,border-color .15s ease,color .15s ease}",
      "#hening-meaning-btn:hover,#hening-meaning-btn[aria-expanded='true']{background:rgba(255,255,255,.14);border-color:var(--hw-accent);color:var(--hw-accent)}",
      "#hening-meaning-btn svg{width:13px;height:13px;flex:0 0 auto}",
      "#hening-meaning-panel{position:fixed;right:18px;bottom:92px;z-index:2147482500;width:min(410px,92vw);max-height:min(62vh,520px);display:flex;flex-direction:column;background-color:var(--hw-bg,#120a10);background-image:linear-gradient(160deg,rgba(10,10,16,.52) 0%,rgba(8,8,14,.92) 70%),var(--hw-main-img,none);background-size:cover;background-position:center;color:#fff;border:1px solid var(--hw-border,#4a4a4a);border-radius:18px;box-shadow:0 22px 60px rgba(0,0,0,.78),inset 0 1px 0 rgba(255,255,255,.1);font-family:'Spotify Mix UI',Segoe UI,sans-serif;overflow:hidden;animation:hwPopIn .22s cubic-bezier(.2,.9,.3,1)}",
      ".hm-head{display:flex;align-items:center;gap:11px;padding:14px 16px 11px;border-bottom:1px solid rgba(255,255,255,.09)}",
      ".hm-art{width:40px;height:40px;border-radius:8px;object-fit:cover;background:rgba(255,255,255,.08);flex:0 0 auto;border:1px solid rgba(255,255,255,.14)}",
      ".hm-meta{flex:1;min-width:0}",
      ".hm-tag{font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--hw-accent,#1ed760)}",
      ".hm-title{font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}",
      ".hm-artist{font-size:12px;color:rgba(255,255,255,.6);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".hm-close{width:28px;height:28px;border-radius:999px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.06);color:rgba(255,255,255,.72);font-size:18px;line-height:1;cursor:pointer;flex:0 0 auto}",
      ".hm-close:hover{background:rgba(255,255,255,.14);color:#fff}",
      ".hm-body{padding:13px 16px;overflow-y:auto;font-size:13px;line-height:1.58;color:rgba(255,255,255,.88)}",
      ".hm-body p{margin:0 0 10px}",
      ".hm-body p:last-child{margin-bottom:0}",
      ".hm-muted{color:rgba(255,255,255,.56);font-size:12.5px;line-height:1.5}",
      ".hm-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 16px;border-top:1px solid rgba(255,255,255,.09);font-size:11px;color:rgba(255,255,255,.55)}",
      ".hm-link{color:var(--hw-accent,#1ed760);text-decoration:none;font-weight:600}",
      ".hm-link:hover{text-decoration:underline}",
      ".hm-tok-in{width:100%;box-sizing:border-box;margin-top:8px;padding:7px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:rgba(0,0,0,.35);color:#fff;font-size:12px}",
      ".hm-tok-btn{margin-top:8px;padding:6px 12px;border-radius:999px;border:0;background:var(--hw-accent,#1ed760);color:#0b0b0b;font-weight:700;font-size:11.5px;cursor:pointer}",
      // Visualizer tipis di halaman lirik bawaan (mengikuti warna latar cover Spotify)
      "@keyframes hwLyRipple{0%{transform:translate(-50%,-50%) scale(.32);opacity:0}25%{opacity:.38}100%{transform:translate(-50%,-50%) scale(1.5);opacity:0}}",
      "@keyframes hwLyFloat{0%{transform:translate3d(0,20px,0) scale(.78);opacity:0}25%{opacity:.52}75%{opacity:.42}100%{transform:translate3d(16px,-52px,0) scale(1.12);opacity:0}}",
      "@keyframes hwLyPulse{0%,100%{transform:translate(-50%,-50%) scale(.92);opacity:.25}50%{transform:translate(-50%,-50%) scale(1.1);opacity:.48}}",
      "#hw-lyrics-viz{position:fixed;pointer-events:none;z-index:5;overflow:hidden}",
      ".hw-ly-glow{position:absolute;left:74%;top:48%;width:540px;height:540px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.065) 0%,transparent 65%);animation:hwLyPulse 9s ease-in-out infinite;will-change:transform,opacity}",
      ".hw-ly-glow.g2{left:22%;top:58%;width:440px;height:440px;animation-duration:12s;animation-delay:-4s}",
      ".hw-ly-rp{position:absolute;left:74%;top:48%;width:500px;height:500px;border-radius:50%;border:1px solid rgba(255,255,255,.20);box-shadow:0 0 18px rgba(255,255,255,.06);background:radial-gradient(circle,rgba(255,255,255,.03) 0%,transparent 65%);animation:hwLyRipple 10s ease-out infinite;will-change:transform,opacity}",
      ".hw-ly-rp.r2{width:680px;height:680px;animation-duration:13s;animation-delay:-4s}",
      ".hw-ly-rp.r3{left:22%;top:58%;width:440px;height:440px;animation-duration:14s;animation-delay:-7s}",
      ".hw-ly-rp.r4{left:22%;top:58%;width:600px;height:600px;animation-duration:16s;animation-delay:-2s}",
      ".hw-ly-pt{position:absolute;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.78) 0%,rgba(255,255,255,.18) 55%,rgba(255,255,255,0) 75%);box-shadow:0 0 6px rgba(255,255,255,.22);animation:hwLyFloat 10s ease-in-out infinite;will-change:transform,opacity}",
      "body.hw-paused .hw-ly-rp,body.hw-paused .hw-ly-pt,body.hw-paused .hw-ly-glow,#hw-lyrics-viz.paused .hw-ly-rp,#hw-lyrics-viz.paused .hw-ly-pt,#hw-lyrics-viz.paused .hw-ly-glow{animation-play-state:paused}",
      "@media (prefers-reduced-motion:reduce){.hw-ly-rp,.hw-ly-pt,.hw-ly-glow{animation:none}}"
    ].join("\n");
    document.head.appendChild(s);
  }

  if (window.__heningWrappedLoaded) return;
  window.__heningWrappedLoaded = true;

  // ---------- penyimpanan ----------
  function emptyState() {
    return {
      version: 2, since: new Date().toISOString(),
      days: {}, hours: {}, artists: {}, tracks: {}, plays: {},
      // Peta nama -> URL gambar, dikumpulkan dari lagu yang benar-benar diputar.
      // Tidak ada request tambahan: URL-nya sudah ada di now playing bar.
      art: {}
    };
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
      if (d.plays && typeof d.plays === "object") s.plays = d.plays;
      if (d.art && typeof d.art === "object") s.art = d.art;
    } catch (e) {}
    return s;
  }

  var state = load();

  var saveTimer = null;
  function flushSave() {
    if (saveTimer) { window.clearTimeout(saveTimer); saveTimer = null; }
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {}
  }
  function save() {
    if (saveTimer) return;
    saveTimer = window.setTimeout(flushSave, 3000);
  }

  function dayKey(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" + m : m) + "-" + (day < 10 ? "0" + day : day);
  }

  // ---------- pengamatan pemutaran ----------
  // Sumber kebenaran: penghitung waktu di now playing bar, format "00:12 / 03:45".
  // Selama angka posisi maju, audio sedang jalan. Tidak bergantung bahasa UI.
  var last = { pos: -1, dur: 0, at: 0, key: "", artist: "", title: "", playing: false };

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

  // Cover untuk lagu yang sedang diputar. Diambil dari elemen gambar yang sudah
  // ada di halaman, jadi nol request dan nol biaya: Spotify sendiri yang memuat.
  function readArt() {
    // 1) mediaSession: sumber paling rapi, tidak bergantung struktur DOM.
    try {
      var ms = window.navigator.mediaSession;
      var md = ms && ms.metadata;
      if (md && md.artwork && md.artwork.length) {
        var best = "", bestW = 0;
        for (var i = 0; i < md.artwork.length; i++) {
          var a = md.artwork[i];
          if (!a || !a.src) continue;
          var w = parseInt(String(a.sizes || "").split("x")[0], 10) || 0;
          if (w >= 64 && w > bestW) { bestW = w; best = a.src; }
        }
        if (!best) best = md.artwork[md.artwork.length - 1].src;
        if (best) return best;
      }
    } catch (e) {}

    // 2) DOM now playing bar: pilih gambar terbesar yang sudah termuat.
    var sel = ['[data-testid="cover-art-image"]',
               '[data-testid="now-playing-widget"] img[src*="i.scdn.co"]',
               '[data-testid="context-item-image"]',
               '[data-testid="now-playing-bar"] img[src*="i.scdn.co"]'];
    for (var s = 0; s < sel.length; s++) {
      var els = document.querySelectorAll(sel[s]);
      var pick = "", pickW = 0;
      for (var j = 0; j < els.length; j++) {
        var el = els[j];
        var src = el.currentSrc || el.src || "";
        if (!src || src.indexOf("i.scdn.co") < 0) continue;
        var nw = el.naturalWidth || 0;
        if (nw > pickW) { pickW = nw; pick = src; }
      }
      if (pick) return pick;
    }
    return "";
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

  var lastMetaKey = "";
  var stableTicks = 0;
  var sessionTrackKey = "";
  var sessionTrackMs = 0;
  var sessionCounted = false;

  function addForMeta(ms, meta, allowArt) {
    var minutes = ms / 60000;
    if (!(minutes > 0)) return;
    var now = new Date();
    var dk = dayKey(now);

    bump(state.days, dk, minutes);
    if (!state.hours[dk]) state.hours[dk] = {};
    bump(state.hours[dk], String(now.getHours()), minutes);

    if (meta && meta.title) {
      if (!state.artists[dk]) state.artists[dk] = {};
      if (!state.tracks[dk]) state.tracks[dk] = {};
      if (!state.plays[dk]) state.plays[dk] = {};
      if (meta.artist) bump(state.artists[dk], meta.artist, minutes);
      var tkey = meta.artist ? meta.artist + " \u00b7 " + meta.title : meta.title;
      if (tkey === lastMetaKey) stableTicks++;
      else { lastMetaKey = tkey; stableTicks = 1; }
      bump(state.tracks[dk], tkey, minutes);
      if (tkey !== sessionTrackKey) {
        sessionTrackKey = tkey;
        sessionTrackMs = 0;
        sessionCounted = false;
      }
      sessionTrackMs += ms;
      if (sessionTrackMs >= 15000 && !sessionCounted) {
        sessionCounted = true;
        bump(state.plays[dk], tkey, 1);
      }
      // Simpan cover sekali per nama. Tunggu 2 tick beruntun pada lagu yang sama
      // supaya DOM cover art sudah berganti setelah perpindahan lagu.
      if (!state.art[tkey] && (allowArt || stableTicks >= 2)) {
        var cover = readArt();
        if (cover) state.art[tkey] = cover;
      }
    }
    save();
  }

  function add(ms, allowArt) {
    addForMeta(ms, readMeta(), allowArt);
  }

  function tick() {
    var t = readTimes();
    if (!t) return;
    var now = Date.now();
    var playing = isPlaying();
    var meta = readMeta();
    var tkey = meta && meta.title ? (meta.artist ? meta.artist + " \u00b7 " + meta.title : meta.title) : "";

    // Kalau tombol jelas bilang sedang jeda, jangan hitung apa pun.
    if (playing === false) {
      last.pos = t.pos;
      last.dur = t.dur;
      last.at = now;
      last.key = tkey;
      last.artist = (meta && meta.artist) || "";
      last.title = (meta && meta.title) || "";
      last.playing = false;
      var fx0 = document.getElementById("hw-pb-fx");
      if (fx0) fx0.classList.remove("playing");
      return;
    }
    var fx1 = ensurePbFx();
    if (fx1) {
      if (playing === true || (last.pos >= 0 && t.pos > last.pos)) fx1.classList.add("playing");
    }
    syncLyricsViz(playing);
    syncChameleon();
    syncZenHome();
    if (document.getElementById(MEANING_PANEL_ID)) {
      if (tkey && tkey !== lastMeaningKey) openMeaningPanel();
    }

    if (last.pos >= 0 && last.at > 0) {
      var gap = Math.max(0, now - last.at);
      var sameTrack = !tkey || !last.key || tkey === last.key;
      if (sameTrack && last.pos > 15 && t.pos < 5) {
        sessionTrackMs = 0;
        sessionCounted = false;
      }
      if (sameTrack && t.pos > last.pos) {
        var dt = (t.pos - last.pos) * 1000;
        if (dt <= 8000 && gap <= 8000) {
          addForMeta(dt, meta, false);
        } else if (Math.abs(dt - gap) <= 6000) {
          // Jendela sempat minimize/tidur dan timer ter-throttle: posisi lagu maju
          // sejalan dengan waktu nyata, jadi hitung durasi penuhnya.
          addForMeta(dt, meta, false);
        } else {
          // Seek manual: hitung maksimal 1 detik
          addForMeta(1000, meta, false);
        }
      } else if (!sameTrack && last.playing && gap > 1500 && gap <= 3600000) {
        // Berganti lagu saat jendela diminimize/tidur: bagi ke sisa lagu lama,
        // awal lagu baru, dan sisa waktu ke total dengar.
        var tailMs = last.dur > last.pos ? Math.min(gap, (last.dur - last.pos) * 1000) : 0;
        var headMs = Math.min(Math.max(0, gap - tailMs), t.pos * 1000);
        var remMs = Math.max(0, gap - tailMs - headMs);
        if (tailMs > 0) addForMeta(tailMs, { artist: last.artist, title: last.title }, true);
        if (headMs > 0) addForMeta(headMs, meta, false);
        if (remMs > 0) addForMeta(remMs, null, false);
      }
    }
    last.pos = t.pos;
    last.dur = t.dur;
    last.at = now;
    last.key = tkey;
    last.artist = (meta && meta.artist) || "";
    last.title = (meta && meta.title) || "";
    last.playing = true;
  }

  // ---------- agregasi ----------
  function inRange(dk, range) {
    if (range === "year") return dk.indexOf(String(new Date().getFullYear()) + "-") === 0;
    return true;
  }

  function aggregate(range) {
    var out = { minutes: 0, days: 0, artists: {}, tracks: {}, plays: {}, hours: {}, since: null };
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

      var pl = (state.plays && state.plays[dk]) || {};
      for (var pk in pl) if (Object.prototype.hasOwnProperty.call(pl, pk)) bump(out.plays, pk, pl[pk]);
    }
    return out;
  }

  function topTracksList(agg, n) {
    var seen = {}, arr = [], k;
    for (k in agg.plays) if (Object.prototype.hasOwnProperty.call(agg.plays, k)) seen[k] = true;
    for (k in agg.tracks) if (Object.prototype.hasOwnProperty.call(agg.tracks, k)) seen[k] = true;
    for (k in seen) {
      arr.push([k, agg.plays[k] || 0, agg.tracks[k] || 0]);
    }
    arr.sort(function (a, b) {
      return (b[1] - a[1]) || (b[2] - a[2]) || (a[0] < b[0] ? -1 : 1);
    });
    return arr.slice(0, n);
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
  function injectCss() {
    // Selalu ganti lembar gaya lama. Kalau hanya "return bila sudah ada",
    // panel bisa memakai CSS versi sebelumnya setelah Hening diperbarui,
    // dan elemen baru seperti .hw-art img tidak punya aturan sama sekali.
    var old = document.getElementById("hening-wrapped-css");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var s = document.createElement("style");
    s.id = "hening-wrapped-css";
    var P = "#" + PANEL_ID;
    s.textContent = [
      // Satu layar, tanpa gulir: tinggi dipatok ke viewport dan semua baris
      // memakai minmax(0,...) supaya isi kartu memotong diri sendiri, bukan
      // mendorong panel jadi panjang ke bawah.
      P + "{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(0,0,0,.78)}",
      "@keyframes hwPopIn{from{opacity:0;transform:scale(.96) translateY(8px)}to{opacity:1;transform:scale(1) translateY(0)}}",
      P + " .hw-box{position:relative;box-sizing:border-box;display:grid;grid-template-rows:auto auto auto;gap:14px;width:min(1040px,96vw);max-height:min(92vh,760px);background-color:var(--hw-bg,#0b0b0b);background-image:linear-gradient(155deg,rgba(8,8,14,.42) 0%,rgba(8,8,14,.86) 62%,rgba(6,6,10,.95) 100%),var(--hw-main-img,none);background-size:cover;background-position:center;color:#fff;border:1px solid var(--hw-border,#4a4a4a);border-radius:20px;padding:22px 24px;box-shadow:0 28px 80px rgba(0,0,0,.8),inset 0 1px 0 rgba(255,255,255,.1);font-family:'Spotify Mix UI',Segoe UI,sans-serif;overflow:hidden;animation:hwPopIn .26s cubic-bezier(.2,.9,.3,1);transition:background-color .55s ease,border-color .55s ease}",
      P + " .hw-box::before{content:'';position:absolute;right:-140px;top:-160px;width:440px;height:440px;border-radius:50%;background:radial-gradient(circle,var(--hw-glow,rgba(30,215,96,.2)),transparent 70%);pointer-events:none}",
      P + " button{font-family:inherit;cursor:pointer}",
      P + " .hw-top{position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.15fr);gap:14px;min-height:0}",
      P + " .hw-id{display:flex;flex-direction:column;min-width:0;padding-top:2px}",
      P + " .hw-brand{color:rgba(255,255,255,.62);font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase}",
      P + " h2{margin:4px 0 0;line-height:.92;letter-spacing:-.045em;font-weight:800}",
      P + " .hw-word{display:block;font-size:clamp(30px,4.4vw,52px)}",
      P + " .hw-year{display:block;color:var(--hw-accent,#1ed760);font-size:clamp(34px,5.2vw,62px);text-shadow:0 0 28px var(--hw-glow,transparent)}",
      P + " .hw-sub{color:rgba(255,255,255,.58);font-size:11.5px;line-height:1.5;margin-top:auto;padding-top:10px}",
      P + " .hw-controls{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:12px;flex-wrap:wrap}",
      P + " .hw-tabs{display:flex;gap:7px}",
      P + " .hw-tab{background:rgba(255,255,255,.06);color:#eaeaea;border:1px solid rgba(255,255,255,.12);border-radius:999px;padding:5px 14px;font-size:12px;transition:background .15s ease,border-color .15s ease}",
      P + " .hw-tab:hover{background:rgba(255,255,255,.12)}",
      P + " .hw-tab[aria-pressed='true']{background:#fff;color:#111;border-color:#fff;font-weight:600}",
      P + " .hw-dots{display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:999px;padding:4px 8px}",
      P + " .hw-dot{width:14px;height:14px;border-radius:50%;border:2px solid rgba(255,255,255,.25);padding:0;transition:transform .14s ease,border-color .14s ease}",
      P + " .hw-dot:hover{transform:scale(1.18)}",
      P + " .hw-dot[aria-pressed='true']{border-color:#fff;transform:scale(1.18);box-shadow:0 0 0 2px rgba(255,255,255,.22)}",
      P + " .hw-close{position:absolute;top:10px;right:12px;display:flex;align-items:center;justify-content:center;width:32px;height:32px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);color:rgba(255,255,255,.7);font-size:20px;line-height:1;border-radius:999px;z-index:2;transition:background .15s ease,color .15s ease}",
      P + " .hw-close:hover{background:rgba(255,255,255,.14);color:#fff}",
      P + " .hw-hero{position:relative;display:flex;flex-direction:column;gap:8px;min-width:0;background:rgba(14,14,22,.64);border:1px solid rgba(255,255,255,.11);border-radius:16px;padding:15px 18px;box-shadow:inset 0 1px 0 rgba(255,255,255,.08);overflow:hidden;transition:background-color .55s ease,border-color .55s ease}",
      P + " .hw-hero-lab{display:flex;align-items:center;gap:7px;color:rgba(255,255,255,.68);font-size:12px}",
      P + " .hw-hero-lab svg{flex:0 0 auto;width:14px;height:14px;color:var(--hw-accent)}",
      P + " .hw-hero-val{font-size:clamp(24px,3.2vw,40px);font-weight:800;letter-spacing:-.03em;line-height:1.06;text-wrap:balance}",
      P + " .hw-eq{margin-top:auto;display:flex;align-items:flex-end;gap:3px;height:52px}",
      P + " .hw-eq span{flex:1;background:rgba(255,255,255,.12);border-radius:3px 3px 2px 2px;min-height:3px;transition:height .3s ease,background .3s ease}",
      P + " .hw-eq span.has{background:color-mix(in srgb,var(--hw-accent,#1ed760) 42%,rgba(255,255,255,.15))}",
      P + " .hw-eq span.on{background:var(--hw-accent,#1ed760);box-shadow:0 0 12px var(--hw-glow,transparent)}",
      P + " .hw-eq-cap{display:flex;justify-content:space-between;color:rgba(255,255,255,.45);font-size:10px;margin-top:2px}",
      P + " .hw-cards{position:relative;z-index:1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px;min-height:0}",
      P + " .hw-card{position:relative;display:flex;flex-direction:column;min-height:0;min-width:0;background:rgba(14,14,22,.6);border:1px solid rgba(255,255,255,.1);border-radius:16px;padding:14px 15px;box-shadow:inset 0 1px 0 rgba(255,255,255,.07);overflow:hidden;transition:background-color .55s ease,border-color .55s ease}",
      P + " .hw-card::before{content:'';position:absolute;top:0;left:15px;width:26px;height:3px;border-radius:0 0 3px 3px;background:var(--hw-accent,#1ed760);box-shadow:0 2px 10px var(--hw-glow,transparent)}",
      P + " .hw-card-h{display:flex;align-items:center;gap:8px;flex:0 0 auto}",
      P + " .hw-card-h svg{flex:0 0 auto;width:15px;height:15px;color:var(--hw-accent,#1ed760)}",
      P + " .hw-card-h h3{margin:0;font-size:12.5px;font-weight:600;color:#fff;letter-spacing:0}",
      P + " .hw-list{list-style:none;margin:9px 0 0;padding:0;display:flex;flex-direction:column;justify-content:space-between;gap:2px;flex:1;min-height:0;overflow:hidden}",
      P + " .hw-list li{display:flex;align-items:center;gap:9px;min-height:0;font-size:13px;line-height:1.2;padding:3px 5px;margin:0 -5px;border-radius:9px;transition:background .15s ease}",
      P + " .hw-list li:hover{background:rgba(255,255,255,.06)}",
      P + " .hw-list li:first-child .hw-rank{color:var(--hw-accent,#1ed760);font-weight:700}",
      P + " .hw-rank{flex:0 0 12px;color:rgba(255,255,255,.45);font-size:11px;font-variant-numeric:tabular-nums}",
      P + " .hw-art{position:relative;flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:50%;background:rgba(255,255,255,.08);color:#d0d0d0;font-size:10px;font-weight:700;text-transform:uppercase;overflow:hidden;border:1px solid rgba(255,255,255,.16)}",
      P + " .hw-art img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;border-radius:inherit}",
      P + " .hw-art-i{font-style:normal}",
      P + " .hw-art.has-img .hw-art-i{visibility:hidden}",
      P + " .hw-art.sq{border-radius:6px}",
      P + " .hw-name{flex:1;min-width:0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.25;overflow-wrap:anywhere}",
      P + " .hw-sub2{color:rgba(255,255,255,.52)}",
      P + " .hw-val{flex:0 0 auto;color:rgba(255,255,255,.58);font-size:11px;font-variant-numeric:tabular-nums}",
      P + " .hw-stat{display:flex;align-items:center;gap:8px;padding:6px 0;font-size:12.5px;min-width:0}",
      P + " .hw-stat svg{flex:0 0 auto;width:14px;height:14px;color:var(--hw-accent,#1ed760)}",
      P + " .hw-stat b{margin-left:auto;flex:0 0 auto;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.08);border-radius:999px;padding:3px 10px;font-size:11px;font-weight:600;color:#fff}",
      P + " .hw-sep{height:1px;background:rgba(255,255,255,.1);margin:8px 0 7px;flex:0 0 auto}",
      P + " .hw-mini-cap{color:rgba(255,255,255,.5);font-size:10.5px;line-height:1.4;margin-bottom:7px}",
      P + " .hw-thumbs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin-top:auto}",
      P + " .hw-thumbs i{position:relative;display:flex;align-items:center;justify-content:center;aspect-ratio:1/1;border-radius:7px;background:rgba(255,255,255,.06);color:#8a8a8a;font-size:10px;font-style:normal;font-weight:700;text-transform:uppercase;overflow:hidden;border:1px solid rgba(255,255,255,.12);transition:transform .16s ease,border-color .16s ease}",
      P + " .hw-thumbs i:hover{transform:scale(1.07);border-color:var(--hw-accent)}",
      P + " .hw-thumbs i img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}",
      P + " .hw-thumbs i b{font-weight:700}",
      P + " .hw-thumbs i.has-img b{visibility:hidden}",
      P + " .hw-empty{color:#8a8a8a;font-size:12px;line-height:1.5;padding:6px 0}",
      P + " .hw-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;color:#8a8a8a;font-size:10.5px;border-top:1px solid #2c2c2c;padding-top:9px}",
      P + " .hw-foot-acts{display:flex;align-items:center;gap:8px}",
      P + " .hw-poster-btn{background:var(--hw-accent,#1ed760);border:0;color:#0b0b0d;border-radius:999px;padding:7px 14px;font-size:11px;font-weight:700;line-height:1.2;min-height:30px;cursor:pointer;transition:filter .15s ease,transform .15s ease}",
      P + " .hw-poster-btn:hover{filter:brightness(1.1);transform:translateY(-1px)}",
      "#hening-poster-modal{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.78);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:20px;font-family:'Spotify Mix UI',Segoe UI,sans-serif;animation:hwPopIn .2s ease}",
      ".hp-box{background:#12141a;border:1px solid rgba(255,255,255,.14);border-radius:18px;padding:16px;display:flex;flex-direction:column;align-items:center;gap:12px;max-height:92vh;max-width:92vw;box-shadow:0 24px 70px rgba(0,0,0,.8)}",
      ".hp-sizes{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:center}",
      ".hp-sz{background:rgba(255,255,255,.07);color:rgba(255,255,255,.82);border:1px solid rgba(255,255,255,.12);border-radius:999px;padding:5px 12px;font-size:11.5px;font-weight:600;cursor:pointer;transition:background .15s ease,color .15s ease}",
      ".hp-sz:hover{background:rgba(255,255,255,.14)}",
      ".hp-sz[aria-pressed='true']{background:#fff;color:#111;border-color:#fff}",
      ".hp-cv{max-height:68vh;max-width:86vw;width:auto;height:auto;border-radius:12px;box-shadow:0 12px 36px rgba(0,0,0,.6);background:#0a0a0e}",
      ".hp-acts{display:flex;align-items:center;gap:10px}",
      ".hp-dl{background:var(--hw-accent,#1ed760);color:#0b0b0d;border:0;border-radius:999px;padding:9px 20px;font-size:12.5px;font-weight:700;cursor:pointer}",
      ".hp-dl:hover{filter:brightness(1.1)}",
      ".hp-close{background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:9px 16px;font-size:12.5px;cursor:pointer}",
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
    clock: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.6V8l2.4 1.5"/></svg>',
    spark: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.2l1.5 4.1 4.1 1.5-4.1 1.5L8 12.4 6.5 8.3 2.4 6.8l4.1-1.5z"/></svg>',
    note: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M13 2.2v8.4a2.3 2.3 0 1 1-1.5-2.15V4.4L7 5.4v6.1a2.3 2.3 0 1 1-1.5-2.15V4.2z"/></svg>',
    cal: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><rect x="2.2" y="3.4" width="11.6" height="10.2" rx="2"/><path d="M2.2 6.6h11.6M5.6 2v2.4M10.4 2v2.4"/></svg>',
    flame: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.4s3.4 3 3.4 6.2A3.4 3.4 0 0 1 8 11a3.4 3.4 0 0 1-3.4-3.4C4.6 4.4 8 1.4 8 1.4z"/><path d="M6.6 14.4h2.8" stroke="currentColor" stroke-width="1.3"/></svg>'
  };

  function initials(s) {
    var parts = String(s).split(/[\s\u00b7\-–—\/()\[\]]+/).filter(function (x) {
      return x && /[A-Za-z0-9]/.test(x);
    });
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2);
    return (parts[0][0] + parts[1][0]);
  }

  // Spotify mengirim beberapa ukuran; ambil yang paling kecil tapi masih tajam
  // (>=64px) supaya tidak menarik file 640px untuk kotak 32px.
  function pickArt(sources) {
    if (!sources || !sources.length) return "";
    var best = "", bestH = 1e9;
    for (var i = 0; i < sources.length; i++) {
      var s = sources[i];
      if (!s || !s.url) continue;
      var h = s.height || 0;
      if (h >= 64 && h < bestH) { bestH = h; best = s.url; }
    }
    if (!best) best = sources[0].url || "";
    return best ? best.replace(/^https:\/\/i\.scdn\.co\//, "https://i.scdn.co/") : "";
  }

  function artKey(s) { return String(s).toLowerCase().replace(/\s+/g, " ").trim(); }

  // Nama di rekap lokal dan nama di API tidak selalu identik: ada akhiran
  // "- Remastered", "(feat. X)", "(Extended Version)", dll. Buat beberapa
  // bentuk kunci supaya pencocokan gambar tidak gagal karena itu.
  function nameVariants(s) {
    var raw = artKey(s), out = [raw];
    var cut = raw.split(" - ")[0];
    if (cut !== raw) out.push(cut);
    var noParen = raw.replace(/\s*\([^)]*\)/g, "").replace(/\s*\[[^\]]*\]/g, "").trim();
    if (noParen && noParen !== raw) out.push(noParen);
    var noFeat = raw.replace(/\s*feat\..*$/, "").replace(/\s*ft\..*$/, "").trim();
    if (noFeat && noFeat !== raw) out.push(noFeat);
    return out;
  }

  function lookupArt(pool, name) {
    var keys = nameVariants(name);
    for (var i = 0; i < keys.length; i++) if (pool[keys[i]]) return pool[keys[i]];
    // pencocokan longgar terakhir: awalan nama yang sama
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      if (k.length < 4) continue;
      for (var p2 in pool) {
        if (p2.indexOf(k) === 0 || k.indexOf(p2) === 0) return pool[p2];
      }
    }
    return "";
  }

  // Peta nama -> URL gambar dari userTopContent. Dipakai untuk menambal foto
  // asli ke daftar yang menitnya dihitung lokal.
  var artMap = { artists: {}, tracks: {} };

  function buildArtMap() {
    artMap = { artists: {}, tracks: {} };
    if (!apiTop) return;
    var i;
    for (i = 0; i < apiTop.artists.length; i++) {
      var a = apiTop.artists[i];
      if (a.art) artMap.artists[artKey(a.name)] = a.art;
    }
    for (i = 0; i < apiTop.tracks.length; i++) {
      var t = apiTop.tracks[i];
      if (t.art) {
        artMap.tracks[artKey(t.name)] = t.art;
        if (t.artist) artMap.tracks[artKey(t.artist + " \u00b7 " + t.name)] = t.art;
      }
    }
  }

  // Isi state.art untuk data lama yang tercatat sebelum cover ikut disimpan.
  // Sumbernya peta dari API (satu kali, saat panel pertama dibuka); kalau tidak
  // ada di sana, biarkan inisial. Tidak ada request baru di sini.
  function backfillArt() {
    if (!state.art) state.art = {};
    var added = 0, dk, k, url;
    for (dk in state.artists) {
      for (k in state.artists[dk]) {
        if (state.art[k]) continue;
        url = lookupArt(artMap.artists, k);
        if (url) { state.art[k] = url; added++; }
      }
    }
    for (dk in state.tracks) {
      for (k in state.tracks[dk]) {
        if (state.art[k]) continue;
        var dot = k.indexOf(" \u00b7 ");
        var nm = dot > 0 ? k.slice(dot + 3) : k;
        url = lookupArt(artMap.tracks, nm) || lookupArt(artMap.tracks, k);
        if (url) { state.art[k] = url; added++; }
      }
    }
    if (added) save();
    return added;
  }

  // Foto asli kalau ada URL; inisial cuma cadangan saat gambar gagal dimuat.
  // Inisial disembunyikan lewat .has-img supaya tidak menumpuk di atas foto.
  function artHtml(url, initialsTxt, square) {
    var cls = "hw-art" + (square ? " sq" : "") + (url ? " has-img" : "");
    if (!url) return '<span class="' + cls + '"><i class="hw-art-i">' + esc(initialsTxt) + '</i></span>';
    return '<span class="' + cls + '"><img src="' + esc(url) + '" alt="" loading="lazy" ' +
      'onerror="this.parentNode.classList.remove(\'has-img\'); this.remove()">' +
      '<i class="hw-art-i">' + esc(initialsTxt) + '</i></span>';
  }

  function artistTrackFallback(artistName) {
    if (!state.art || !artistName) return "";
    var pref = artKey(artistName) + " \u00b7 ";
    for (var k in state.art) {
      if (!Object.prototype.hasOwnProperty.call(state.art, k) || !state.art[k]) continue;
      if (artKey(k).indexOf(pref) === 0) return state.art[k];
    }
    return "";
  }

  // Satu baris daftar: peringkat, foto/inisial, nama, dan nilai menit di kanan.
  function buildRows(list, emptyText, square, which) {
    if (!list.length) return '<div class="hw-empty">' + esc(emptyText || "Belum ada data di rentang ini.") + '</div>';
    var html = "";
    for (var i = 0; i < list.length; i++) {
      var raw = String(list[i][0]);
      var name = raw, sub = "";
      // Nama tersimpan sebagai "Artis \u00b7 Lagu" untuk lagu.
      var dot = raw.indexOf(" \u00b7 ");
      if (dot > 0) { sub = raw.slice(0, dot); name = raw.slice(dot + 3); }
      // Urutan sumber gambar:
      // 1) cover/foto yang sudah tersimpan di state.art untuk item ini,
      // 2) peta API (lagu untuk lagu, artis untuk artis),
      // 3) cadangan lintas-entitas (lagu -> foto artis; artis -> cover lagunya),
      // 4) inisial.
      var pool = which === "tracks" ? artMap.tracks : artMap.artists;
      var url = (state.art && state.art[raw]) || (state.art && state.art[name]) || "";
      if (!url) url = lookupArt(pool, name) || (which === "tracks" ? lookupArt(pool, raw) : "");
      if (!url && which === "tracks" && sub) {
        url = (state.art && state.art[sub]) || lookupArt(artMap.artists, sub) || "";
      }
      if (!url && which === "artists") url = artistTrackFallback(name);
      var valTxt = which === "tracks"
        ? (list[i][1] > 0 ? (list[i][1] + " kali") : fmtMin(list[i][2]))
        : fmtMin(list[i][1]);
      html += '<li><span class="hw-rank">' + (i + 1) + '</span>' +
        artHtml(url, initials(name), square) +
        '<span class="hw-name" title="' + esc(raw) + '">' + esc(name) +
          (sub ? '<span class="hw-sub2"> ' + esc(sub) + '</span>' : "") + '</span>' +
        '<span class="hw-val">' + esc(valTxt) + '</span></li>';
    }
    return '<ul class="hw-list">' + html + '</ul>';
  }

  var apiTop = null;      // hasil userTopContent (4 minggu terakhir), null = belum dapat
  var apiTried = false;
  var apiLoading = false;

  function apiThumbsHtml() {
    if (apiLoading || (!apiTried && !apiTop)) return '<div class="hw-empty">Memuat dari Spotify...</div>';
    if (!apiTop || !apiTop.tracks.length) {
      return '<div class="hw-empty">Spotify tidak mengirim daftar teratas. Biasanya sesi belum siap atau akun gratis.</div>';
    }
    var html = '<div class="hw-thumbs">';
    for (var i = 0; i < Math.min(5, apiTop.tracks.length); i++) {
      var t = apiTop.tracks[i];
      var tip = esc(t.artist + " - " + t.name);
      var ini = esc(initials(t.name));
      var lurl = (state.art && (state.art[t.artist + " \u00b7 " + t.name] || state.art[t.name])) || t.art || "";
      html += lurl
        ? '<i class="has-img" title="' + tip + '"><img src="' + esc(lurl) + '" alt="" loading="lazy" ' +
          'onerror="this.parentNode.classList.remove(\'has-img\'); this.remove()">' +
          '<b>' + ini + '</b></i>'
        : '<i title="' + tip + '"><b>' + ini + '</b></i>';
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
      var pct = v > 0 ? Math.max(8, Math.round(v / hourMax * 100)) : 3;
      var cls = (peak && peak.hour === hh) ? "on" : (v > 0 ? "has" : "");
      hourBars += '<span class="' + cls + '" style="height:' + pct + '%"></span>';
    }

    var totalTxt = fmtMin(agg.minutes);
    var words = totalTxt.split(" ");
    var heroHtml = words.length > 2
      ? esc(words.slice(0, -2).join(" ")) + "<br>" + esc(words.slice(-2).join(" "))
      : esc(totalTxt);

    var dotsHtml = "";
    var tKeys = ["pink", "purple", "blue", "green", "auto"];
    for (var ti = 0; ti < tKeys.length; ti++) {
      var tk = tKeys[ti];
      var bgStyle = tk === "auto"
        ? "conic-gradient(#ff6eb4,#b57bff,#60a5fa,#34d399,#ff6eb4)"
        : THEMES[tk].accent;
      dotsHtml += '<button class="hw-dot" type="button" data-theme="' + tk + '" aria-label="Tema ' + esc(THEMES[tk].name) + '" title="' + esc(THEMES[tk].name) + '" aria-pressed="' + (currentTheme === tk) + '" style="background:' + bgStyle + '"></button>';
    }

    box.innerHTML =
      '<button class="hw-close" type="button" aria-label="Tutup rekap">\u00d7</button>' +
      '<div class="hw-top">' +
        '<div class="hw-id">' +
          '<div class="hw-brand">Spotify</div>' +
          '<h2><span class="hw-word">Wrapped</span><span class="hw-year">Personal</span></h2>' +
          '<div class="hw-sub">Dihitung di perangkat ini ' + esc(sinceTxt) + '.<br>Angka milikmu, disimpan lokal.</div>' +
          '<div class="hw-controls">' +
            '<div class="hw-tabs" role="group" aria-label="Rentang waktu">' +
              '<button class="hw-tab" type="button" data-range="all" aria-pressed="' + (currentRange === "all") + '">Semua</button>' +
              '<button class="hw-tab" type="button" data-range="year" aria-pressed="' + (currentRange === "year") + '">Tahun ' + new Date().getFullYear() + '</button>' +
            '</div>' +
            '<div class="hw-dots" role="group" aria-label="Pilih tema">' + dotsHtml + '</div>' +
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
          buildRows(topList(agg.artists, 4), "Belum ada data artis di rentang ini.", false, "artists") + '</div>' +
        '<div class="hw-card"><div class="hw-card-h">' + ICON.note + '<h3>Lagu teratas</h3></div>' +
          buildRows(topTracksList(agg, 4), "Belum ada data lagu di rentang ini.", true, "tracks") + '</div>' +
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
        '<div class="hw-foot-acts">' +
          '<button class="hw-poster-btn" type="button">Buat Poster</button>' +
          '<button class="hw-reset" type="button">Hapus data</button>' +
        '</div></div>';

    box.querySelector(".hw-close").addEventListener("click", closePanel);
    var tabs = box.querySelectorAll(".hw-tab");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener("click", function (ev) {
        currentRange = ev.currentTarget.getAttribute("data-range");
        renderPanel(box);
        if (apiTop) fillMissingVisibleArt(box);
      });
    }
    var dots = box.querySelectorAll(".hw-dot");
    for (var d = 0; d < dots.length; d++) {
      dots[d].addEventListener("click", function (ev) {
        setTheme(ev.currentTarget.getAttribute("data-theme"));
      });
    }
    box.querySelector(".hw-poster-btn").addEventListener("click", function () {
      openPosterModal(agg);
    });
    box.querySelector(".hw-reset").addEventListener("click", function () {
      if (!window.confirm("Hapus semua data rekap di perangkat ini?")) return;
      state = emptyState();
      searchedMissing = {};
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

  function posterRoundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function loadPosterImg(url) {
    return new Promise(function (resolve) {
      if (!url) return resolve(null);
      var im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = function () { resolve(im); };
      im.onerror = function () { resolve(null); };
      im.src = url;
    });
  }

  function resolvePosterTracks(agg, limit) {
    limit = limit || 10;
    var list = topTracksList(agg, limit);
    var items = [], seen = {}, i;
    for (i = 0; i < list.length; i++) {
      var raw = String(list[i][0]);
      var dot = raw.indexOf(" \u00b7 ");
      var sub = dot > 0 ? raw.slice(0, dot) : "";
      var name = dot > 0 ? raw.slice(dot + 3) : raw;
      var url = (state.art && (state.art[raw] || state.art[name])) || lookupArt(artMap.tracks, name) || lookupArt(artMap.tracks, raw) || "";
      if (!url && sub) url = (state.art && state.art[sub]) || lookupArt(artMap.artists, sub) || "";
      items.push({ title: name, artist: sub || "Spotify", art: hiResArt(url), plays: list[i][1] || 0, minutes: list[i][2] || 0 });
      seen[name.toLowerCase()] = true;
    }
    if (items.length < limit && apiTop && apiTop.tracks) {
      for (i = 0; i < apiTop.tracks.length && items.length < limit; i++) {
        var t = apiTop.tracks[i];
        if (!t || !t.name || seen[t.name.toLowerCase()]) continue;
        seen[t.name.toLowerCase()] = true;
        items.push({ title: t.name, artist: t.artist || "Spotify", art: hiResArt(t.art || ""), plays: 0, minutes: 0 });
      }
    }
    return items;
  }

  function makeCardCanvas(item, img) {
    var w = 420, h = 520, r = 26;
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var g = c.getContext("2d");
    posterRoundRect(g, 0, 0, w, h, r);
    g.clip();
    g.fillStyle = "rgba(22,24,30,0.92)";
    g.fillRect(0, 0, w, h);
    if (img) {
      g.drawImage(img, 0, 0, w, 404);
      var grad = g.createLinearGradient(0, 290, 0, 420);
      grad.addColorStop(0, "rgba(18,20,26,0)");
      grad.addColorStop(1, "rgba(22,24,30,0.96)");
      g.fillStyle = grad;
      g.fillRect(0, 290, w, 130);
    } else {
      g.fillStyle = "#242834";
      g.fillRect(0, 0, w, 404);
    }
    g.fillStyle = "rgba(255,255,255,0.08)";
    g.fillRect(0, 404, w, h - 404);
    g.textAlign = "center";
    g.fillStyle = "#ffffff";
    g.font = "700 26px 'Spotify Mix UI','Segoe UI',sans-serif";
    var ttl = item.title.length > 22 ? item.title.slice(0, 21) + "\u2026" : item.title;
    g.fillText(ttl, w / 2, 448, w - 36);
    g.fillStyle = "rgba(255,255,255,0.72)";
    g.font = "500 20px 'Spotify Mix UI','Segoe UI',sans-serif";
    var art = item.artist.length > 26 ? item.artist.slice(0, 25) + "\u2026" : item.artist;
    g.fillText(art, w / 2, 482, w - 36);
    posterRoundRect(g, 1.5, 1.5, w - 3, h - 3, r - 1);
    g.strokeStyle = "rgba(255,255,255,0.34)";
    g.lineWidth = 3;
    g.stroke();
    return c;
  }

  function drawSkewCard(ctx, card, cx, cy, targetW, targetH, tiltSide) {
    var slices = 30, sw = card.width / slices, dw = targetW / slices;
    for (var i = 0; i < slices; i++) {
      var u = i / (slices - 1);
      var factor = tiltSide < 0 ? (0.86 + 0.14 * u) : (tiltSide > 0 ? (1 - 0.14 * u) : 1);
      var sh = targetH * factor;
      var dx = cx - targetW / 2 + i * dw;
      var dy = cy - sh / 2;
      ctx.drawImage(card, i * sw, 0, sw, card.height, dx, dy, dw + 0.6, sh);
    }
  }

  var POSTER_SIZES = {
    "9:16": { label: "9:16 Story", w: 1080, h: 1920 },
    "4:5":  { label: "4:5 Feed",   w: 1080, h: 1350 },
    "1:1":  { label: "1:1 Square", w: 1080, h: 1080 },
    "16:9": { label: "16:9 Wide",  w: 1920, h: 1080 }
  };

  function drawSparkle4(ctx, x, y, r, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(255,255,255," + alpha + ")";
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(0, 0, r, 0);
    ctx.quadraticCurveTo(0, 0, 0, r);
    ctx.quadraticCurveTo(0, 0, -r, 0);
    ctx.quadraticCurveTo(0, 0, 0, -r);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function makeGrainPattern(ctx) {
    var g = document.createElement("canvas");
    g.width = 128; g.height = 128;
    var gx = g.getContext("2d");
    var imgd = gx.createImageData(128, 128);
    var d = imgd.data;
    for (var i = 0; i < d.length; i += 4) {
      var v = (Math.random() * 255) | 0;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 10;
    }
    gx.putImageData(imgd, 0, 0);
    return ctx.createPattern(g, "repeat");
  }

  var POSTER_STYLES = {
    "coverflow":     { label: "Coverflow" },
    "receipt-white": { label: "Struk Putih" },
    "receipt-navy":  { label: "Struk Gelap" }
  };

  function spotifyLogoPath() {
    return new Path2D("M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z");
  }

  function readSpotifyUser() {
    try {
      var u = document.querySelector('[data-testid="user-widget-link"]');
      var nm = u && (u.getAttribute("aria-label") || u.textContent || "").trim();
      if (nm) return nm.toUpperCase().slice(0, 18);
    } catch (e) {}
    return "HENING";
  }

  function renderReceiptToCanvas(cv, allItems, sizeKey, darkMode) {
    var sz = POSTER_SIZES[sizeKey] || POSTER_SIZES["9:16"];
    var W = sz.w, H = sz.h;
    cv.width = W; cv.height = H;
    cv.style.aspectRatio = W + " / " + H;
    var ctx = cv.getContext("2d");
    var items = allItems.slice(0, 10);
    var sc = Math.min(W / 1080, H / 1350);

    loadPosterImg(items[0] && items[0].art).then(function (bgImg) {
      // Latar belakang studio lembut
      ctx.fillStyle = darkMode ? "#090b12" : "#eceef2";
      ctx.fillRect(0, 0, W, H);
      if (darkMode && bgImg) {
        ctx.save();
        ctx.filter = "blur(90px) saturate(1.25)";
        ctx.globalAlpha = 0.55;
        ctx.drawImage(bgImg, -100, -100, W + 200, H + 200);
        ctx.restore();
      }

      // Kertas struk di tengah dengan efek kusut & gerigi tepi
      var pw = 660 * sc, ph = Math.min(H - 90 * sc, 1210 * sc);
      var px = (W - pw) / 2, py = (H - ph) / 2;
      var tooth = Math.max(3, 5 * sc);

      function tracePaper() {
        var cols = Math.max(24, Math.round(pw / (tooth * 2)));
        var step = pw / cols;
        ctx.beginPath();
        ctx.moveTo(px, py + tooth);
        for (var c = 0; c < cols; c++) {
          ctx.lineTo(px + (c + 0.5) * step, py);
          ctx.lineTo(px + (c + 1) * step, py + tooth);
        }
        ctx.lineTo(px + pw, py + ph - tooth);
        for (var c2 = cols; c2 > 0; c2--) {
          ctx.lineTo(px + (c2 - 0.5) * step, py + ph);
          ctx.lineTo(px + (c2 - 1) * step, py + ph - tooth);
        }
        ctx.closePath();
      }

      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.rotate(-0.012);
      ctx.translate(-W / 2, -H / 2);

      ctx.save();
      ctx.shadowColor = darkMode ? "rgba(0,0,0,0.72)" : "rgba(0,0,0,0.26)";
      ctx.shadowBlur = 46 * sc;
      ctx.shadowOffsetY = 20 * sc;
      ctx.fillStyle = darkMode ? "#1c2444" : "#f6f5f0";
      tracePaper();
      ctx.fill();
      ctx.restore();

      // Tekstur kertas kusut, lipatan, & serat
      ctx.save();
      tracePaper();
      ctx.clip();
      var facets = [
        [0, 0, 0.55, 0.45, 0.10, 0.08],
        [1, 0.1, 0.35, 0.65, 0.08, 0.11],
        [0.15, 0.5, 0.95, 0.85, 0.09, 0.09],
        [0.85, 0.35, 0.1, 0.9, 0.07, 0.10],
        [0.4, 0, 0.7, 1, 0.06, 0.07]
      ];
      for (var fi = 0; fi < facets.length; fi++) {
        var f = facets[fi];
        var fg = ctx.createLinearGradient(px + f[0] * pw, py + f[1] * ph, px + f[2] * pw, py + f[3] * ph);
        var hiA = darkMode ? f[4] * 0.9 : f[4] * 1.15;
        var shA = darkMode ? f[5] * 1.9 : f[5] * 1.25;
        fg.addColorStop(0, "rgba(255,255,255," + hiA + ")");
        fg.addColorStop(0.46, "rgba(255,255,255,0)");
        fg.addColorStop(0.52, "rgba(0,0,0," + shA + ")");
        fg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = fg;
        ctx.fillRect(px, py, pw, ph);
      }
      // Lipatan horizontal khas struk terlipat
      var folds = [0.33, 0.67];
      for (var fl = 0; fl < folds.length; fl++) {
        var fy = py + ph * folds[fl];
        var hg = ctx.createLinearGradient(px, fy - 14 * sc, px, fy + 18 * sc);
        hg.addColorStop(0, "rgba(0,0,0,0)");
        hg.addColorStop(0.46, darkMode ? "rgba(0,0,0,0.24)" : "rgba(0,0,0,0.11)");
        hg.addColorStop(0.52, darkMode ? "rgba(255,255,255,0.10)" : "rgba(255,255,255,0.55)");
        hg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = hg;
        ctx.fillRect(px, fy - 14 * sc, pw, 32 * sc);
      }
      // Vignet tipis di pinggir kertas
      var ev = ctx.createRadialGradient(W / 2, H / 2, pw * 0.28, W / 2, H / 2, ph * 0.68);
      ev.addColorStop(0, "rgba(0,0,0,0)");
      ev.addColorStop(1, darkMode ? "rgba(0,0,0,0.22)" : "rgba(0,0,0,0.09)");
      ctx.fillStyle = ev;
      ctx.fillRect(px, py, pw, ph);
      var pat = makeGrainPattern(ctx);
      if (pat) { ctx.fillStyle = pat; ctx.fillRect(px, py, pw, ph); }

      var ink = darkMode ? "rgba(242,245,255,0.92)" : "rgba(26,26,30,0.88)";
      var muted = darkMode ? "rgba(210,220,245,0.72)" : "rgba(50,50,56,0.72)";
      var padX = 48 * sc, lx = px + padX, rx = px + pw - padX, y = py + 76 * sc;

      // Judul struk
      ctx.fillStyle = ink;
      ctx.textAlign = "center";
      ctx.font = "800 " + Math.round(46 * sc) + "px 'Spotify Mix UI','Segoe UI',sans-serif";
      ctx.fillText("RECEIPTIFY", W / 2, y);
      y += 38 * sc;
      ctx.font = "600 " + Math.round(20 * sc) + "px 'Consolas','Courier New',monospace";
      ctx.fillStyle = muted;
      ctx.fillText(currentRange === "year" ? ("YEAR " + new Date().getFullYear()) : "ALL TIME · TOP " + items.length, W / 2, y);

      y += 44 * sc;
      ctx.textAlign = "left";
      ctx.fillStyle = ink;
      ctx.font = "600 " + Math.round(18 * sc) + "px 'Consolas','Courier New',monospace";
      ctx.fillText("ORDER #0001 FOR " + readSpotifyUser(), lx, y);
      y += 24 * sc;
      var nowStr = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).toUpperCase();
      ctx.fillText(nowStr, lx, y);

      function dashLine(yy) {
        ctx.save();
        ctx.strokeStyle = muted;
        ctx.lineWidth = 1.6 * sc;
        ctx.setLineDash([5 * sc, 4 * sc]);
        ctx.beginPath(); ctx.moveTo(lx, yy); ctx.lineTo(rx, yy); ctx.stroke();
        ctx.restore();
      }

      y += 18 * sc; dashLine(y);
      y += 22 * sc;
      ctx.fillText("QTY", lx, y);
      ctx.fillText("ITEM", lx + 56 * sc, y);
      ctx.textAlign = "right";
      ctx.fillText("AMT", rx, y);
      y += 10 * sc; dashLine(y);

      var rowStep = Math.min(54 * sc, (ph - 470 * sc) / Math.max(1, items.length));
      var totalPlays = 0, totalMin = 0;
      y += 28 * sc;
      ctx.font = "600 " + Math.round(17 * sc) + "px 'Consolas','Courier New',monospace";
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        totalPlays += it.plays || 0;
        totalMin += it.minutes || 0;
        var qty = (i + 1 < 10 ? "0" : "") + (i + 1);
        var label = (it.title + " - " + it.artist).toUpperCase();
        if (label.length > 30) label = label.slice(0, 29) + "\u2026";
        var amt = it.plays > 0 ? (it.plays + "x") : (it.minutes > 0 ? (Math.max(1, Math.round(it.minutes)) + "m") : "TOP");
        ctx.textAlign = "left";
        ctx.fillStyle = ink;
        ctx.fillText(qty, lx, y);
        ctx.fillText(label, lx + 56 * sc, y, pw - padX * 2 - 120 * sc);
        ctx.textAlign = "right";
        ctx.fillText(amt, rx, y);
        y += rowStep;
      }

      y -= rowStep * 0.35;
      dashLine(y);
      y += 24 * sc;
      ctx.textAlign = "left"; ctx.fillText("ITEM COUNT:", lx, y);
      ctx.textAlign = "right"; ctx.fillText(String(items.length), rx, y);
      y += 24 * sc;
      ctx.textAlign = "left"; ctx.fillText("TOTAL:", lx, y);
      ctx.textAlign = "right"; ctx.fillText(totalPlays > 0 ? (totalPlays + " PLAYS") : (Math.round(totalMin) + " MIN"), rx, y);
      y += 12 * sc; dashLine(y);

      y += 26 * sc;
      ctx.textAlign = "left";
      ctx.fillText("CARD #: **** **** **** " + new Date().getFullYear(), lx, y);
      y += 22 * sc;
      ctx.fillText("AUTH CODE: HENING", lx, y);
      y += 22 * sc;
      ctx.fillText("CARDHOLDER: " + readSpotifyUser(), lx, y);

      y += 38 * sc;
      ctx.textAlign = "center";
      ctx.font = "700 " + Math.round(19 * sc) + "px 'Consolas','Courier New',monospace";
      ctx.fillText("THANK YOU FOR VISITING!", W / 2, y);

      // Barcode deterministik
      y += 18 * sc;
      var bw = 360 * sc, bh = 58 * sc, bx = (W - bw) / 2;
      ctx.fillStyle = ink;
      for (var bi = 0; bi < 64; bi++) {
        var barW = ((bi * 7 + 3) % 4 + 1) * 1.4 * sc;
        var gapW = ((bi * 5 + 2) % 3 + 1) * 1.5 * sc;
        if (bx + barW > (W + bw) / 2) break;
        if (bi % 2 === 0 || bi % 5 === 0) ctx.fillRect(bx, y, barW, bh);
        bx += barW + gapW;
      }
      y += bh + 22 * sc;
      ctx.font = "600 " + Math.round(16 * sc) + "px 'Consolas','Courier New',monospace";
      ctx.fillStyle = muted;
      ctx.fillText("hening · wrapped lokal", W / 2, y);

      // Logo Spotify asli di bawah struk
      y += 36 * sc;
      var lSize = 30 * sc;
      ctx.fillStyle = ink;
      ctx.save();
      ctx.translate(W / 2 - 66 * sc, y - lSize / 2);
      ctx.scale(lSize / 24, lSize / 24);
      ctx.fill(spotifyLogoPath());
      ctx.restore();
      ctx.textAlign = "left";
      ctx.font = "700 " + Math.round(24 * sc) + "px 'Spotify Mix UI','Segoe UI',sans-serif";
      ctx.fillText("Spotify", W / 2 - 28 * sc, y + 8 * sc);
      ctx.restore();
      ctx.restore();
    });
  }

  function renderPosterToCanvas(cv, allItems, sizeKey) {
    var items = allItems.slice(0, 5);
    var sz = POSTER_SIZES[sizeKey] || POSTER_SIZES["9:16"];
    var W = sz.w, H = sz.h;
    cv.width = W; cv.height = H;
    cv.style.aspectRatio = W + " / " + H;
    var ctx = cv.getContext("2d");
    var sc = Math.min(W / 1080, H / 1080);
    var cx = W / 2, cy = H / 2;

    Promise.all(items.map(function (it) { return loadPosterImg(it.art); })).then(function (imgs) {
      ctx.fillStyle = "#0b0d12";
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.filter = "blur(96px) saturate(1.45)";
      if (imgs[0]) ctx.drawImage(imgs[0], -140, -80, W + 280, H + 160);
      if (imgs[1]) { ctx.globalAlpha = 0.42; ctx.drawImage(imgs[1], -240, H * 0.18, W * 0.72, W * 0.72); }
      if (imgs[2]) { ctx.globalAlpha = 0.42; ctx.drawImage(imgs[2], W * 0.45, H * 0.25, W * 0.72, W * 0.72); }
      ctx.restore();

      var vig = ctx.createRadialGradient(cx, cy, 120 * sc, cx, cy, Math.max(W, H) * 0.72);
      vig.addColorStop(0, "rgba(10,12,18,0.18)");
      vig.addColorStop(1, "rgba(6,8,12,0.84)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);

      // Hiasan: cincin cahaya halus, bintang 4-sudut, & bokeh tipis
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy - 36 * sc, 370 * sc, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.045)";
      ctx.beginPath(); ctx.arc(cx, cy - 36 * sc, 490 * sc, 0, Math.PI * 2); ctx.stroke();
      var sp = [
        [0.14, 0.20, 14, 0.55], [0.85, 0.22, 16, 0.60], [0.18, 0.78, 12, 0.45],
        [0.84, 0.74, 15, 0.50], [0.28, 0.31, 8, 0.38], [0.74, 0.30, 9, 0.42]
      ];
      for (var si = 0; si < sp.length; si++) {
        drawSparkle4(ctx, W * sp[si][0], H * sp[si][1], sp[si][2] * sc, sp[si][3]);
      }
      var pat = makeGrainPattern(ctx);
      if (pat) { ctx.fillStyle = pat; ctx.fillRect(0, 0, W, H); }
      ctx.restore();

      // Logo Spotify resmi (SVG Path2D 24x24) di atas stack
      var logoY = cy - 348 * sc;
      ctx.save();
      ctx.fillStyle = "rgba(255,255,255,0.78)";
      var lSize = 40 * sc;
      ctx.save();
      ctx.translate(cx - 90 * sc, logoY - lSize / 2);
      ctx.scale(lSize / 24, lSize / 24);
      ctx.fill(spotifyLogoPath());
      ctx.restore();
      ctx.font = "700 " + Math.round(31 * sc) + "px 'Spotify Mix UI','Segoe UI',sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("Spotify", cx - 40 * sc, logoY + 11 * sc);
      ctx.restore();

      // Coverflow 5 kartu (belakang ke depan)
      var cards = items.map(function (it, idx) { return makeCardCanvas(it, imgs[idx]); });
      var cardY = cy - 42 * sc;
      var slots = [
        { idx: 4, cx: cx + 308 * sc, cy: cardY, w: 220 * sc, h: 318 * sc, tilt: 1 },
        { idx: 3, cx: cx - 308 * sc, cy: cardY, w: 220 * sc, h: 318 * sc, tilt: -1 },
        { idx: 2, cx: cx + 194 * sc, cy: cardY, w: 290 * sc, h: 400 * sc, tilt: 1 },
        { idx: 1, cx: cx - 194 * sc, cy: cardY, w: 290 * sc, h: 400 * sc, tilt: -1 },
        { idx: 0, cx: cx,            cy: cardY, w: 390 * sc, h: 486 * sc, tilt: 0 }
      ];
      for (var s = 0; s < slots.length; s++) {
        var sl = slots[s];
        if (!cards[sl.idx]) continue;
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.58)";
        ctx.shadowBlur = (sl.idx === 0 ? 44 : 26) * sc;
        ctx.shadowOffsetY = 16 * sc;
        if (sl.tilt === 0) ctx.drawImage(cards[sl.idx], sl.cx - sl.w / 2, sl.cy - sl.h / 2, sl.w, sl.h);
        else drawSkewCard(ctx, cards[sl.idx], sl.cx, sl.cy, sl.w, sl.h, sl.tilt);
        ctx.restore();
      }

      // Bar player kaca di bawah kartu
      var bw = 900 * sc, bh = 112 * sc;
      var bx = cx - bw / 2, by = cy + 266 * sc;
      ctx.save();
      posterRoundRect(ctx, bx, by, bw, bh, bh / 2);
      ctx.fillStyle = "rgba(255,255,255,0.11)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.24)";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Ikon kiri: << || >>
      ctx.fillStyle = "rgba(255,255,255,0.88)";
      ctx.fillRect(bx + 128 * sc, by + 42 * sc, 7 * sc, 28 * sc);
      ctx.fillRect(bx + 141 * sc, by + 42 * sc, 7 * sc, 28 * sc);
      ctx.beginPath(); ctx.moveTo(bx + 52 * sc, by + 56 * sc); ctx.lineTo(bx + 70 * sc, by + 44 * sc); ctx.lineTo(bx + 70 * sc, by + 68 * sc); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(bx + 70 * sc, by + 56 * sc); ctx.lineTo(bx + 88 * sc, by + 44 * sc); ctx.lineTo(bx + 88 * sc, by + 68 * sc); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(bx + 214 * sc, by + 56 * sc); ctx.lineTo(bx + 196 * sc, by + 44 * sc); ctx.lineTo(bx + 196 * sc, by + 68 * sc); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(bx + 232 * sc, by + 56 * sc); ctx.lineTo(bx + 214 * sc, by + 44 * sc); ctx.lineTo(bx + 214 * sc, by + 68 * sc); ctx.closePath(); ctx.fill();

      // Mini card tengah di player bar
      var mx = bx + 280 * sc, my = by + 16 * sc, mw = 342 * sc, mh = 80 * sc;
      posterRoundRect(ctx, mx, my, mw, mh, 18 * sc);
      ctx.fillStyle = "rgba(10,12,18,0.68)";
      ctx.fill();
      if (imgs[0]) {
        ctx.save();
        posterRoundRect(ctx, mx + 12 * sc, my + 12 * sc, 56 * sc, 56 * sc, 10 * sc);
        ctx.clip();
        ctx.drawImage(imgs[0], mx + 12 * sc, my + 12 * sc, 56 * sc, 56 * sc);
        ctx.restore();
      }
      var top0 = items[0] || { title: "Top Track", artist: "Spotify" };
      ctx.textAlign = "left";
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 " + Math.round(18 * sc) + "px 'Spotify Mix UI','Segoe UI',sans-serif";
      ctx.fillText(top0.title.length > 20 ? top0.title.slice(0, 19) + "\u2026" : top0.title, mx + 80 * sc, my + 34 * sc, 205 * sc);
      ctx.fillStyle = "rgba(255,255,255,0.68)";
      ctx.font = "500 " + Math.round(15 * sc) + "px 'Spotify Mix UI','Segoe UI',sans-serif";
      ctx.fillText(top0.artist.length > 24 ? top0.artist.slice(0, 23) + "\u2026" : top0.artist, mx + 80 * sc, my + 55 * sc, 205 * sc);
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.fillRect(mx + 80 * sc, my + 66 * sc, 236 * sc, 3 * sc);
      ctx.fillStyle = "rgba(255,255,255,0.88)";
      ctx.fillRect(mx + 80 * sc, my + 66 * sc, 116 * sc, 3 * sc);

      // Ikon kanan sederhana (queue/connect/speaker)
      ctx.fillStyle = "rgba(255,255,255,0.78)";
      ctx.fillRect(bx + 690 * sc, by + 46 * sc, 22 * sc, 3 * sc);
      ctx.fillRect(bx + 690 * sc, by + 55 * sc, 22 * sc, 3 * sc);
      ctx.fillRect(bx + 690 * sc, by + 64 * sc, 16 * sc, 3 * sc);
      ctx.beginPath(); ctx.arc(bx + 770 * sc, by + 56 * sc, 11 * sc, 0, Math.PI * 2); ctx.strokeStyle = "rgba(255,255,255,0.78)"; ctx.lineWidth = 2.4 * sc; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx + 822 * sc, by + 50 * sc); ctx.lineTo(bx + 832 * sc, by + 50 * sc); ctx.lineTo(bx + 842 * sc, by + 42 * sc); ctx.lineTo(bx + 842 * sc, by + 70 * sc); ctx.lineTo(bx + 832 * sc, by + 62 * sc); ctx.lineTo(bx + 822 * sc, by + 62 * sc); ctx.closePath(); ctx.fill();
      ctx.restore();

      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,255,255,0.48)";
      ctx.font = "500 " + Math.round(21 * sc) + "px 'Spotify Mix UI','Segoe UI',sans-serif";
      ctx.fillText("Hening \u00b7 Top " + items.length + " Lagu Teratas", cx, Math.min(H - 54 * sc, by + bh + 92 * sc));
    });
  }

  function drawPoster(cv, items, styleKey, sizeKey) {
    if (styleKey === "receipt-white") renderReceiptToCanvas(cv, items, sizeKey, false);
    else if (styleKey === "receipt-navy") renderReceiptToCanvas(cv, items, sizeKey, true);
    else renderPosterToCanvas(cv, items, sizeKey);
  }

  function openPosterModal(agg) {
    var ex = document.getElementById("hening-poster-modal");
    if (ex && ex.parentNode) ex.parentNode.removeChild(ex);
    var items = resolvePosterTracks(agg, 10);
    if (!items.length) return;
    var curStyle = "coverflow";
    var curSize = "9:16";
    var stHtml = "";
    for (var stk in POSTER_STYLES) {
      stHtml += '<button class="hp-sz hp-st" type="button" data-st="' + stk + '" aria-pressed="' + (stk === curStyle) + '">' + esc(POSTER_STYLES[stk].label) + '</button>';
    }
    var szHtml = "";
    for (var sk in POSTER_SIZES) {
      szHtml += '<button class="hp-sz hp-sr" type="button" data-sz="' + sk + '" aria-pressed="' + (sk === curSize) + '">' + esc(POSTER_SIZES[sk].label) + '</button>';
    }
    var wrap = document.createElement("div");
    wrap.id = "hening-poster-modal";
    wrap.innerHTML =
      '<div class="hp-box">' +
        '<div class="hp-sizes" role="group" aria-label="Pilih gaya poster">' + stHtml + '</div>' +
        '<div class="hp-sizes" role="group" aria-label="Pilih ukuran poster">' + szHtml + '</div>' +
        '<canvas class="hp-cv"></canvas>' +
        '<div class="hp-acts">' +
          '<button class="hp-dl" type="button">Unduh PNG</button>' +
          '<button class="hp-close" type="button">Tutup</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
    var cv = wrap.querySelector(".hp-cv");
    drawPoster(cv, items, curStyle, curSize);
    var stBtns = wrap.querySelectorAll(".hp-st");
    for (var si = 0; si < stBtns.length; si++) {
      stBtns[si].addEventListener("click", function (ev) {
        curStyle = ev.currentTarget.getAttribute("data-st") || "coverflow";
        for (var k = 0; k < stBtns.length; k++) {
          stBtns[k].setAttribute("aria-pressed", stBtns[k].getAttribute("data-st") === curStyle ? "true" : "false");
        }
        drawPoster(cv, items, curStyle, curSize);
      });
    }
    var szBtns = wrap.querySelectorAll(".hp-sr");
    for (var bi = 0; bi < szBtns.length; bi++) {
      szBtns[bi].addEventListener("click", function (ev) {
        curSize = ev.currentTarget.getAttribute("data-sz") || "9:16";
        for (var k = 0; k < szBtns.length; k++) {
          szBtns[k].setAttribute("aria-pressed", szBtns[k].getAttribute("data-sz") === curSize ? "true" : "false");
        }
        drawPoster(cv, items, curStyle, curSize);
      });
    }
    wrap.querySelector(".hp-close").addEventListener("click", function () {
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    });
    wrap.addEventListener("click", function (ev) {
      if (ev.target === wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
    });
    wrap.querySelector(".hp-dl").addEventListener("click", function () {
      try {
        var a = document.createElement("a");
        a.download = "hening-" + curStyle + "-" + curSize.replace(":", "x") + ".png";
        a.href = cv.toDataURL("image/png");
        a.click();
      } catch (e) {}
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
    buildArtMap();
    backfillArt();
    renderPanel(box);
    loadApiOnce(box);
    if (apiTop) fillMissingVisibleArt(box);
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

  // ---------- Visualizer tipis di halaman lirik bawaan ----------
  function isMainLyricsVisible() {
    var btn = document.querySelector('[data-testid="lyrics-button"]');
    if (!btn) return false;
    var active = btn.getAttribute("aria-pressed") === "true" || btn.getAttribute("data-active") === "true";
    return active && !!document.querySelector('[data-testid="lyrics-line"]');
  }

  function syncVizBounds(v) {
    v.style.left = "0px";
    v.style.top = "64px";
    v.style.width = "100%";
    v.style.height = "calc(100vh - 152px)";
  }

  function ensureLyricsViz() {
    var show = isMainLyricsVisible();
    var ex = document.getElementById("hw-lyrics-viz");
    if (!show) {
      if (ex && ex.parentNode) ex.parentNode.removeChild(ex);
      return null;
    }
    if (ex && ex.isConnected) { syncVizBounds(ex); return ex; }
    var v = document.createElement("div");
    v.id = "hw-lyrics-viz";
    v.setAttribute("aria-hidden", "true");
    syncVizBounds(v);
    var pts = [
      [10, 22, 8, 9.5, 0], [16, 48, 6, 11, -2.4], [24, 76, 9, 10, -4.1],
      [32, 30, 5, 12, -6.2], [41, 64, 7, 10.5, -1.8], [48, 18, 6, 11.5, -5.0],
      [56, 84, 8, 12, -3.5], [63, 42, 6, 9.5, -7.1], [69, 68, 10, 10, -2.0],
      [75, 28, 7, 11, -5.6], [81, 56, 11, 9, -1.1], [87, 36, 8, 10.5, -4.4],
      [92, 72, 6, 12, -6.8], [14, 86, 7, 11.5, -3.1], [37, 88, 6, 13, -7.9],
      [60, 16, 7, 10.5, -4.9], [78, 82, 9, 11, -0.7], [89, 18, 6, 12.5, -8.3]
    ];
    var html = '<div class="hw-ly-glow"></div><div class="hw-ly-glow g2"></div>' +
      '<div class="hw-ly-rp"></div><div class="hw-ly-rp r2"></div><div class="hw-ly-rp r3"></div><div class="hw-ly-rp r4"></div>';
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      html += '<span class="hw-ly-pt" style="left:' + p[0] + '%;top:' + p[1] + '%;width:' + p[2] + 'px;height:' + p[2] + 'px;animation-duration:' + p[3] + 's;animation-delay:' + p[4] + 's"></span>';
    }
    v.innerHTML = html;
    document.body.appendChild(v);
    return v;
  }

  function syncLyricsViz(playing) {
    var v = ensureLyricsViz();
    if (v) v.classList.toggle("paused", playing === false);
    if (document.body) {
      document.body.classList.toggle("hw-amb-off", !!v || !!document.getElementById(PANEL_ID));
    }
  }

  // ---------- Makna Lagu (Genius API langsung, tanpa backend & tanpa AI) ----------
  var MEANING_PANEL_ID = "hening-meaning-panel";
  var MEANING_BTN_ID = "hening-meaning-btn";
  var MEANING_CACHE_KEY = "hening.meaning.v1";
  var GENIUS_TOK_KEY = "hening.genius.token";
  var lastMeaningKey = "";

  function getGeniusToken() {
    if (window.__heningGeniusToken) return String(window.__heningGeniusToken);
    try { return window.localStorage.getItem(GENIUS_TOK_KEY) || ""; } catch (e) { return ""; }
  }

  function readMeaningCache() {
    try {
      var raw = window.localStorage.getItem(MEANING_CACHE_KEY);
      var d = raw ? JSON.parse(raw) : {};
      return d && typeof d === "object" ? d : {};
    } catch (e) { return {}; }
  }

  function writeMeaningCache(key, val) {
    try {
      var c = readMeaningCache();
      c[key] = val;
      var keys = Object.keys(c);
      if (keys.length > 60) delete c[keys[0]];
      window.localStorage.setItem(MEANING_CACHE_KEY, JSON.stringify(c));
    } catch (e) {}
  }

  function cleanSearchTitle(s) {
    return String(s || "").split(" - ")[0].replace(/\s*\([^)]*\)/g, "").replace(/\s*\[[^\]]*\]/g, "").trim() || String(s || "");
  }

  function fetchGeniusMeaning(artist, title) {
    var tok = getGeniusToken();
    if (!tok) return Promise.resolve({ noToken: true });
    var key = artKey((artist ? artist + " · " : "") + title);
    var cache = readMeaningCache();
    if (cache[key]) return Promise.resolve(cache[key]);

    var q = cleanSearchTitle(title) + (artist ? " " + artist.split(",")[0].trim() : "");
    return realFetch("https://api.genius.com/search?q=" + encodeURIComponent(q) + "&access_token=" + encodeURIComponent(tok))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var hits = j && j.response && j.response.hits;
        if (!hits || !hits.length) return { empty: true };
        var wantA = artist ? artKey(artist.split(",")[0]) : "";
        var pick = hits[0].result;
        if (wantA) {
          for (var i = 0; i < Math.min(5, hits.length); i++) {
            var res = hits[i] && hits[i].result;
            var pa = res && res.primary_artist && artKey(res.primary_artist.name || "");
            if (pa && (pa.indexOf(wantA) >= 0 || wantA.indexOf(pa) >= 0)) { pick = res; break; }
          }
        }
        if (!pick || !pick.id) return { empty: true };
        return realFetch("https://api.genius.com/songs/" + pick.id + "?text_format=plain&access_token=" + encodeURIComponent(tok))
          .then(function (r2) { return r2.ok ? r2.json() : null; })
          .then(function (sdata) {
            var song = sdata && sdata.response && sdata.response.song;
            if (!song) return { empty: true };
            var desc = (song.description && song.description.plain) || "";
            if (!desc || desc === "?" || desc.indexOf("hasn't been added") >= 0) desc = "";
            var out = {
              title: song.title || title,
              artist: (song.primary_artist && song.primary_artist.name) || artist,
              desc: desc.trim(),
              url: song.url || "",
              release: song.release_date_for_display || ""
            };
            writeMeaningCache(key, out);
            return out;
          });
      })
      .catch(function () { return { err: true }; });
  }

  function renderMeaningBody(panel, meta, data) {
    var body = panel.querySelector(".hm-body");
    var foot = panel.querySelector(".hm-foot");
    if (!body || !foot) return;
    if (data && data.loading) {
      body.innerHTML = '<div class="hm-muted">Mencari makna lagu di Genius...</div>';
      foot.innerHTML = '<span>Genius API</span>';
      return;
    }
    if (data && data.noToken) {
      body.innerHTML = '<div class="hm-muted">Masukkan Genius Client Access Token sekali saja (disimpan lokal di perangkat ini):</div>' +
        '<input class="hm-tok-in" type="password" placeholder="Paste Client Access Token">' +
        '<button class="hm-tok-btn" type="button">Simpan &amp; Muat</button>';
      foot.innerHTML = '<a class="hm-link" href="https://genius.com/api-clients" target="_blank" rel="noopener">Buat token gratis ↗</a>';
      body.querySelector(".hm-tok-btn").addEventListener("click", function () {
        var val = (body.querySelector(".hm-tok-in").value || "").trim();
        if (!val) return;
        try { window.localStorage.setItem(GENIUS_TOK_KEY, val); } catch (e) {}
        loadMeaningInto(panel, meta);
      });
      return;
    }
    if (!data || data.err) {
      body.innerHTML = '<div class="hm-muted">Gagal menghubungi Genius. Cek koneksi atau token kamu.</div>';
      foot.innerHTML = '<span>Genius API</span>';
      return;
    }
    if (data.empty || !data.desc) {
      body.innerHTML = '<div class="hm-muted">Belum ada catatan makna untuk lagu ini di Genius.</div>';
      foot.innerHTML = data.url ? '<a class="hm-link" href="' + esc(data.url) + '" target="_blank" rel="noopener">Cek halaman Genius ↗</a>' : '<span>Genius</span>';
      return;
    }
    var paras = data.desc.split(/\n{2,}/).filter(function (x) { return x.trim(); });
    var html = "";
    for (var i = 0; i < paras.length; i++) html += "<p>" + esc(paras[i].trim()) + "</p>";
    body.innerHTML = html;
    foot.innerHTML = '<span>' + (data.release ? 'Rilis ' + esc(data.release) : 'Sumber: Genius') + '</span>' +
      (data.url ? '<a class="hm-link" href="' + esc(data.url) + '" target="_blank" rel="noopener">Baca di Genius ↗</a>' : "");
  }

  function loadMeaningInto(panel, meta) {
    renderMeaningBody(panel, meta, { loading: true });
    fetchGeniusMeaning(meta.artist, meta.title).then(function (res) {
      if (!document.getElementById(MEANING_PANEL_ID)) return;
      renderMeaningBody(panel, meta, res);
    });
  }

  function closeMeaningPanel() {
    var el = document.getElementById(MEANING_PANEL_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    var btn = document.getElementById(MEANING_BTN_ID);
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  function openMeaningPanel() {
    var meta = readMeta();
    var ex = document.getElementById(MEANING_PANEL_ID);
    if (!ex) {
      ex = document.createElement("div");
      ex.id = MEANING_PANEL_ID;
      ex.setAttribute("role", "dialog");
      ex.setAttribute("aria-label", "Makna lagu");
      document.body.appendChild(ex);
    }
    var btn = document.getElementById(MEANING_BTN_ID);
    if (btn) btn.setAttribute("aria-expanded", "true");
    if (!meta || !meta.title) {
      ex.innerHTML = '<div class="hm-head"><div class="hm-meta"><div class="hm-tag">Makna Lagu</div><div class="hm-title">Belum ada lagu diputar</div></div>' +
        '<button class="hm-close" type="button" aria-label="Tutup">\u00d7</button></div>' +
        '<div class="hm-body"><div class="hm-muted">Putar satu lagu dulu untuk melihat ceritanya.</div></div><div class="hm-foot"><span>Genius</span></div>';
      ex.querySelector(".hm-close").addEventListener("click", closeMeaningPanel);
      return;
    }
    var key = (meta.artist ? meta.artist + " · " : "") + meta.title;
    lastMeaningKey = key;
    var art = readArt() || (state.art && (state.art[key] || state.art[meta.title])) || "";
    ex.innerHTML =
      '<div class="hm-head">' +
        (art ? '<img class="hm-art" src="' + esc(art) + '" alt="">' : '<div class="hm-art"></div>') +
        '<div class="hm-meta"><div class="hm-tag">Makna Lagu</div>' +
          '<div class="hm-title">' + esc(meta.title) + '</div>' +
          '<div class="hm-artist">' + esc(meta.artist || "Artis") + '</div></div>' +
        '<button class="hm-close" type="button" aria-label="Tutup">\u00d7</button>' +
      '</div>' +
      '<div class="hm-body"></div><div class="hm-foot"></div>';
    ex.querySelector(".hm-close").addEventListener("click", closeMeaningPanel);
    loadMeaningInto(ex, meta);
  }

  function toggleMeaningPanel() {
    if (document.getElementById(MEANING_PANEL_ID)) closeMeaningPanel();
    else openMeaningPanel();
  }

  function ensureMeaningBtn() {
    var lyricsBtn = document.querySelector('[data-testid="lyrics-button"]');
    if (!lyricsBtn || !lyricsBtn.parentNode) return;
    if (!document.getElementById(ZEN_BTN_ID)) {
      var zb = document.createElement("button");
      zb.id = ZEN_BTN_ID;
      zb.type = "button";
      zb.setAttribute("aria-label", "Zen Mode");
      zb.title = "Buka Zen Mode (Pemutar Fokus + Lirik)";
      zb.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M13.5 2.5C8.5 2.5 4.2 5.2 2.5 10c-.2.6-.3 1.2-.3 1.8l1.3 1.3c.6 0 1.2-.1 1.8-.3 4.8-1.7 7.5-6 7.5-10.3h.7zm-9 8.7c1.2-2.7 3.4-4.7 6.2-5.8-1.1 2.8-3.1 5-5.8 6.2l-.4-.4z"/></svg><span>Zen</span>';
      zb.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        toggleZenMode();
      });
      lyricsBtn.parentNode.insertBefore(zb, lyricsBtn);
    }
    if (!document.getElementById(MEANING_BTN_ID)) {
      var b = document.createElement("button");
      b.id = MEANING_BTN_ID;
      b.type = "button";
      b.setAttribute("aria-label", "Makna lagu");
      b.setAttribute("aria-expanded", "false");
      b.title = "Makna lagu (Genius)";
      b.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1l1.6 4.4L14 7l-4.4 1.6L8 13l-1.6-4.4L2 7l4.4-1.6z"/></svg><span>Makna</span>';
      b.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        toggleMeaningPanel();
      });
      lyricsBtn.parentNode.insertBefore(b, lyricsBtn);
    }
  }

  // ---------- Zen Clean Home & Fullscreen Zen Mode ----------
  var zenHome = (function () {
    try { return window.localStorage.getItem(ZEN_KEY) !== "0"; } catch (e) { return true; }
  })();
  var zenLyricsCache = {};
  var zenLastKey = "";
  var zenLastIdx = -2;
  var zenTimer = null;
  var sleepEndAt = 0;
  var sleepIv = null;

  function isZenTargetText(txt) {
    if (!txt) return false;
    var s = String(txt).toLowerCase();
    return /\b(podcasts?|episodes?|audiobooks?|merch|concerts?|live events?)\b/.test(s) ||
      s.indexOf("buku audio") !== -1 || s.indexOf("siniar") !== -1;
  }

  function syncZenHome() {
    var rows = [];
    var r0 = chipRow();
    if (r0) rows.push(r0);
    var lib = document.querySelector("nav");
    if (lib) rows.push(lib);
    for (var ri = 0; ri < rows.length; ri++) {
      var row = rows[ri];
      var btns = row.querySelectorAll("button");
      for (var i = 0; i < btns.length; i++) {
        var b = btns[i];
        if (b.id === CHIP_ID || b.id === ZEN_CHIP_ID) continue;
        var lbl = ((b.textContent || "") + " " + (b.getAttribute("aria-label") || "")).trim().toLowerCase();
        if (/\b(podcasts?|audiobooks?)\b/.test(lbl)) {
          var target = (ri === 0 && b.parentNode && b.parentNode !== row) ? b.parentNode : b;
          if (zenHome) target.setAttribute("data-hening-zen", "hide");
          else target.removeAttribute("data-hening-zen");
        }
      }
    }
    var home = document.querySelector('[data-testid="home-page"]');
    if (home) {
      var secs = home.querySelectorAll("section");
      for (var j = 0; j < secs.length; j++) {
        var sec = secs[j];
        var h = sec.querySelector("h2, h1");
        var txt = (sec.getAttribute("aria-label") || "") + " " + (h ? h.textContent : "");
        if (zenHome && isZenTargetText(txt)) sec.setAttribute("data-hening-zen", "hide");
        else sec.removeAttribute("data-hening-zen");
      }
    }
  }

  function parseLrc(lrc) {
    if (!lrc) return [];
    var lines = String(lrc).split(/\r?\n/), out = [];
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/);
      if (!m) continue;
      var sec = parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + (m[3] ? parseInt(m[3].padEnd(3, "0").slice(0, 3), 10) / 1000 : 0);
      var txt = (m[4] || "").trim();
      if (txt) out.push({ t: sec, text: txt });
    }
    return out;
  }

  function hiResArt(url) {
    try {
      var ms = window.navigator.mediaSession;
      var aw = ms && ms.metadata && ms.metadata.artwork;
      if (aw && aw.length) {
        var bestSrc = "", bestW = 0;
        for (var i = 0; i < aw.length; i++) {
          var w = parseInt(String(aw[i].sizes || "0").split("x")[0], 10) || 0;
          if (aw[i].src && w >= bestW) { bestW = w; bestSrc = aw[i].src; }
        }
        if (bestSrc) url = bestSrc;
      }
    } catch (e) {}
    if (!url) return "";
    return String(url).replace(/ab67616d0000(4851|11eb|1e02)/g, "ab67616d0000b273");
  }

  var zenSmoothBase = -1;
  var zenSmoothAt = 0;

  function smoothPos() {
    var tm = readTimes();
    if (!tm) return 0;
    if (tm.pos !== zenSmoothBase) {
      zenSmoothBase = tm.pos;
      zenSmoothAt = Date.now();
    }
    if (isPlaying() === false) return tm.pos;
    var extra = Math.min(0.95, Math.max(0, (Date.now() - zenSmoothAt) / 1000));
    return tm.pos + extra;
  }

  function fetchZenLyrics(meta, key, dur) {
    if (zenLyricsCache[key]) return Promise.resolve(zenLyricsCache[key]);
    var qArtist = encodeURIComponent(meta.artist || "");
    var qTitle = encodeURIComponent(meta.title || "");
    var url = "https://lrclib.net/api/get?artist_name=" + qArtist + "&track_name=" + qTitle +
      (dur > 0 ? "&duration=" + Math.round(dur) : "");
    return fetch(url).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (d && (d.syncedLyrics || d.plainLyrics)) return d;
      return fetch("https://lrclib.net/api/search?q=" + encodeURIComponent((meta.artist ? meta.artist + " " : "") + meta.title))
        .then(function (r2) { return r2.ok ? r2.json() : []; })
        .then(function (arr) { return Array.isArray(arr) && arr.length ? arr[0] : null; });
    }).then(function (d) {
      var res = { synced: d && d.syncedLyrics ? parseLrc(d.syncedLyrics) : [], plain: (d && d.plainLyrics) || "" };
      zenLyricsCache[key] = res;
      return res;
    }).catch(function () { return { synced: [], plain: "" }; });
  }

  function renderZenLyrics(box, data) {
    var lyEl = box.querySelector(".hz-lyrics");
    if (!lyEl) return;
    zenLastIdx = -2;
    if (data.synced && data.synced.length) {
      var html = "";
      for (var i = 0; i < data.synced.length; i++) {
        html += '<div class="hz-line" data-idx="' + i + '" data-t="' + data.synced[i].t + '">' + esc(data.synced[i].text) + '</div>';
      }
      lyEl.innerHTML = html;
      syncZenLyricLine();
    } else if (data.plain) {
      var lines = String(data.plain).split(/\r?\n/), phtml = "";
      for (var j = 0; j < lines.length; j++) {
        if (lines[j].trim()) phtml += '<div class="hz-line past">' + esc(lines[j]) + '</div>';
      }
      lyEl.innerHTML = phtml || '<div class="hz-ly-empty">Lirik tidak tersedia.</div>';
    } else {
      lyEl.innerHTML = '<div class="hz-ly-empty">Lirik tersinkron tidak tersedia untuk lagu ini.</div>';
    }
  }

  function syncZenLyricLine() {
    var ov = document.getElementById(ZEN_OVERLAY_ID);
    if (!ov) return;
    var lines = ov.querySelectorAll(".hz-line[data-t]");
    if (!lines.length) return;
    var pos = smoothPos();
    var active = -1;
    for (var i = 0; i < lines.length; i++) {
      if (parseFloat(lines[i].getAttribute("data-t")) <= pos + 0.45) active = i;
      else break;
    }
    if (active === zenLastIdx) return;
    zenLastIdx = active;
    for (var j = 0; j < lines.length; j++) {
      lines[j].classList.toggle("on", j === active);
      lines[j].classList.toggle("past", j < active);
    }
    if (active >= 0 && lines[active]) {
      try { lines[active].scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
    }
  }

  function updateSleepBadge() {
    var sb = document.getElementById("hz-sleep-btn");
    if (!sb) return;
    if (!sleepEndAt) {
      sb.setAttribute("aria-pressed", "false");
      sb.querySelector("span").textContent = "Timer";
      return;
    }
    var left = Math.max(0, Math.ceil((sleepEndAt - Date.now()) / 60000));
    sb.setAttribute("aria-pressed", "true");
    sb.querySelector("span").textContent = left + "m";
  }

  function cycleSleepTimer() {
    var mins = !sleepEndAt ? 15 : (sleepEndAt - Date.now() <= 16 * 60000 ? 30 : (sleepEndAt - Date.now() <= 31 * 60000 ? 60 : 0));
    if (sleepIv) { window.clearInterval(sleepIv); sleepIv = null; }
    if (!mins) {
      sleepEndAt = 0;
      updateSleepBadge();
      return;
    }
    sleepEndAt = Date.now() + mins * 60000;
    updateSleepBadge();
    sleepIv = window.setInterval(function () {
      if (!sleepEndAt) return;
      if (Date.now() >= sleepEndAt) {
        sleepEndAt = 0;
        window.clearInterval(sleepIv);
        sleepIv = null;
        if (isPlaying() === true) {
          var pb = document.querySelector('[data-testid="control-button-playpause"]');
          if (pb) pb.click();
        }
      }
      updateSleepBadge();
    }, 10000);
  }

  function syncZenOverlay() {
    var ov = document.getElementById(ZEN_OVERLAY_ID);
    if (!ov) return;
    var meta = readMeta();
    var key = meta && meta.title ? ((meta.artist ? meta.artist + " \u00b7 " : "") + meta.title) : "";
    if (key && key !== zenLastKey) {
      zenLastKey = key;
      zenSmoothBase = -1;
      var art = hiResArt(readArt() || (state.art && (state.art[key] || state.art[meta.title])) || "");
      var img = ov.querySelector(".hz-art");
      if (img && art) img.src = art;
      var tEl = ov.querySelector(".hz-title");
      var aEl = ov.querySelector(".hz-artist");
      if (tEl) tEl.textContent = meta.title || "Tidak ada lagu";
      if (aEl) aEl.textContent = meta.artist || "Spotify";
      var lyEl = ov.querySelector(".hz-lyrics");
      if (lyEl) lyEl.innerHTML = '<div class="hz-ly-empty">Memuat lirik...</div>';
      var tm0 = readTimes();
      fetchZenLyrics(meta, key, tm0 ? tm0.dur : 0).then(function (data) {
        if (zenLastKey === key && document.getElementById(ZEN_OVERLAY_ID)) renderZenLyrics(ov, data);
      });
    }
    syncZenLyricLine();
  }

  var zenClosingTimer = null;

  function closeZenMode() {
    var ov = document.getElementById(ZEN_OVERLAY_ID);
    if (zenTimer) { window.clearInterval(zenTimer); zenTimer = null; }
    zenLastKey = "";
    if (window.__heningZenEsc) {
      document.removeEventListener("keydown", window.__heningZenEsc, true);
      window.__heningZenEsc = null;
    }
    if (!ov) return;
    ov.classList.remove("open");
    if (zenClosingTimer) window.clearTimeout(zenClosingTimer);
    zenClosingTimer = window.setTimeout(function () {
      zenClosingTimer = null;
      var cur = document.getElementById(ZEN_OVERLAY_ID);
      if (cur && !cur.classList.contains("open") && cur.parentNode) cur.parentNode.removeChild(cur);
      if (document.body && !document.getElementById(ZEN_OVERLAY_ID)) document.body.classList.remove("hw-zen-open");
    }, 360);
  }

  function openZenMode() {
    if (zenClosingTimer) { window.clearTimeout(zenClosingTimer); zenClosingTimer = null; }
    var existing = document.getElementById(ZEN_OVERLAY_ID);
    if (existing) {
      if (existing.classList.contains("open")) return;
      if (existing.parentNode) existing.parentNode.removeChild(existing);
    }
    if (document.body) document.body.classList.add("hw-zen-open");
    var ov = document.createElement("div");
    ov.id = ZEN_OVERLAY_ID;
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-label", "Zen Mode");
    var tOrder = ["pink", "purple", "blue", "green", "auto"];
    var pts = [
      [8, 1.2, 7.5, 3], [14, 4.8, 9.2, 2], [21, 2.5, 6.4, 4], [29, 6.1, 8.8, 3],
      [37, 0.7, 10.4, 2], [44, 3.9, 7.1, 3], [53, 5.4, 8.3, 4], [61, 1.8, 9.6, 2],
      [68, 4.3, 6.8, 3], [76, 2.9, 10.1, 2], [83, 6.6, 7.7, 4], [91, 3.3, 8.9, 3],
      [18, 7.4, 11.2, 2], [49, 8.1, 9.5, 3], [72, 0.4, 7.9, 3], [95, 5.1, 10.6, 2]
    ];
    var streaks = [
      [11, 0.9, 4.6, 34], [26, 2.7, 5.2, 46], [42, 1.5, 4.3, 30],
      [58, 3.8, 5.6, 48], [74, 0.4, 4.9, 38], [88, 2.2, 5.1, 42]
    ];
    var rings = [
      [31, 50, 340, 0, 8.5], [31, 50, 340, 4.2, 8.5],
      [69, 46, 300, 1.8, 9.5], [69, 46, 300, 6.5, 9.5],
      [16, 76, 220, 3.1, 10.5], [84, 26, 240, 5.0, 11.0]
    ];
    var ptHtml = "";
    for (var pi = 0; pi < pts.length; pi++) {
      ptHtml += '<i class="hz-pt" style="left:' + pts[pi][0] + '%;width:' + pts[pi][3] + 'px;height:' + pts[pi][3] + 'px;animation-delay:-' + pts[pi][1] + 's;animation-duration:' + pts[pi][2] + 's"></i>';
    }
    for (var si = 0; si < streaks.length; si++) {
      ptHtml += '<i class="hz-streak" style="left:' + streaks[si][0] + '%;height:' + streaks[si][3] + 'px;animation-delay:-' + streaks[si][1] + 's;animation-duration:' + streaks[si][2] + 's"></i>';
    }
    var ringHtml = "";
    for (var ri = 0; ri < rings.length; ri++) {
      ringHtml += '<div class="hz-ring" style="left:' + rings[ri][0] + '%;top:' + rings[ri][1] + '%;width:' + rings[ri][2] + 'px;height:' + rings[ri][2] + 'px;animation-delay:-' + rings[ri][3] + 's;animation-duration:' + rings[ri][4] + 's"></div>';
    }
    ov.innerHTML =
      '<div class="hz-fx" aria-hidden="true">' +
        '<div class="hz-orb o1"></div><div class="hz-orb o2"></div><div class="hz-orb o3"></div>' +
        ringHtml + ptHtml +
      '</div>' +
      '<div class="hz-top">' +
        '<button class="hz-pill" type="button" id="hz-exit-btn" title="Keluar Zen Mode (Esc)">' +
          '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M13.5 2.5C8.5 2.5 4.2 5.2 2.5 10c-.2.6-.3 1.2-.3 1.8l1.3 1.3c.6 0 1.2-.1 1.8-.3 4.8-1.7 7.5-6 7.5-10.3h.7zm-9 8.7c1.2-2.7 3.4-4.7 6.2-5.8-1.1 2.8-3.1 5-5.8 6.2l-.4-.4z"/></svg>' +
          '<span>Zen Mode \u00d7</span>' +
        '</button>' +
        '<div class="hz-actions">' +
          '<button class="hz-ico" type="button" id="hz-sleep-btn" aria-pressed="false" title="Sleep Timer (15m / 30m / 60m)">' + ICON.clock + '<span>Timer</span></button>' +
          '<button class="hz-ico" type="button" id="hz-theme-btn" title="Ganti Tema">' + ICON.spark + '<span>Tema</span></button>' +
        '</div>' +
      '</div>' +
      '<div class="hz-stage">' +
        '<div class="hz-left">' +
          '<img class="hz-art" src="" alt="">' +
          '<div class="hz-title">Memuat...</div>' +
          '<div class="hz-artist">Spotify</div>' +
          '<div class="hz-sub-btns">' +
            '<button class="hz-sub-btn" type="button" id="hz-meaning-btn">\u2726 Makna Lagu</button>' +
          '</div>' +
        '</div>' +
        '<div class="hz-div" aria-hidden="true"></div>' +
        '<div class="hz-lyrics"><div class="hz-ly-empty">Memuat lirik...</div></div>' +
      '</div>';
    document.body.appendChild(ov);
    window.requestAnimationFrame(function () {
      var cur = document.getElementById(ZEN_OVERLAY_ID);
      if (cur) cur.classList.add("open");
    });
    ov.querySelector("#hz-exit-btn").addEventListener("click", closeZenMode);
    ov.querySelector("#hz-sleep-btn").addEventListener("click", cycleSleepTimer);
    ov.querySelector("#hz-theme-btn").addEventListener("click", function () {
      var idx = (tOrder.indexOf(currentTheme) + 1) % tOrder.length;
      setTheme(tOrder[idx]);
    });
    ov.querySelector("#hz-meaning-btn").addEventListener("click", toggleMeaningPanel);
    updateSleepBadge();
    syncZenOverlay();
    zenTimer = window.setInterval(syncZenOverlay, 100);
    window.__heningZenEsc = function (e) {
      if (e.key === "Escape") closeZenMode();
    };
    document.addEventListener("keydown", window.__heningZenEsc, true);
  }

  function toggleZenMode() {
    if (document.getElementById(ZEN_OVERLAY_ID)) closeZenMode();
    else openZenMode();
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
    var row = chipRow();
    if (!row) return;
    if (!document.getElementById(CHIP_ID)) {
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
      chip.textContent = "";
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

    if (!document.getElementById(ZEN_CHIP_ID)) {
      var zb = document.createElement("button");
      zb.id = ZEN_CHIP_ID;
      zb.type = "button";
      zb.setAttribute("aria-label", "Zen Mode");
      zb.title = "Buka Zen Mode (Pemutar Fokus + Lirik)";
      zb.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M13.5 2.5C8.5 2.5 4.2 5.2 2.5 10c-.2.6-.3 1.2-.3 1.8l1.3 1.3c.6 0 1.2-.1 1.8-.3 4.8-1.7 7.5-6 7.5-10.3h.7zm-9 8.7c1.2-2.7 3.4-4.7 6.2-5.8-1.1 2.8-3.1 5-5.8 6.2l-.4-.4z"/></svg><span>Zen Mode</span>';
      zb.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        toggleZenMode();
      });
      var zHolder = document.createElement("div");
      zHolder.setAttribute("data-hening", "zen");
      zHolder.style.display = "inline-flex";
      zHolder.appendChild(zb);
      var wrapEl = document.getElementById(CHIP_ID);
      var wrapHolder = wrapEl && wrapEl.parentNode && wrapEl.parentNode.parentNode === row ? wrapEl.parentNode : null;
      if (wrapHolder) row.insertBefore(zHolder, wrapHolder.nextSibling);
      else row.appendChild(zHolder);
    }
    syncZenHome();
  }

  function watchChips() {
    if (chipObserver) return;
    var root = document.querySelector(".xCEkyVpabf3oVGmFQVej") || document.body;
    var pending = null;
    chipObserver = new MutationObserver(function () {
      var hasLy = isMainLyricsVisible();
      var hasViz = !!document.getElementById("hw-lyrics-viz");
      if (document.getElementById(CHIP_ID) && document.getElementById(ZEN_CHIP_ID) && document.getElementById("hening-ambient") && document.getElementById(MEANING_BTN_ID) && hasLy === hasViz) return;
      if (pending) return;
      pending = window.setTimeout(function () { pending = null; ensureChip(); ensureAmbient(); ensureMeaningBtn(); ensureLyricsViz(); }, 350);
    });
    chipObserver.observe(root, { childList: true, subtree: true });
  }

  // ---------- API internal: artis dan lagu teratas ----------
  var token = null;

  function setToken(t) {
    if (!t) return;
    var wasEmpty = !token;
    token = t;
    // Kalau panel sudah dibuka sebelum token tertangkap, langsung picu muat ulang.
    if (wasEmpty && !apiTop && !apiLoading) {
      apiTried = false;
      var live = document.getElementById(PANEL_ID);
      if (live) loadApiOnce(live.querySelector(".hw-box"));
    }
  }

  // Spotify kadang memakai XHR, bukan fetch. Hook dua-duanya.
  (function hookXhr() {
    try {
      var open = XMLHttpRequest.prototype.open;
      var setH = XMLHttpRequest.prototype.setRequestHeader;
      XMLHttpRequest.prototype.open = function (m, u) {
        try { this.__heningUrl = String(u || ""); } catch (e) {}
        return open.apply(this, arguments);
      };
      XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
        try {
          var u = this.__heningUrl || "";
          if (u.indexOf("api-partner.spotify.com") >= 0 || u.indexOf("spclient") >= 0) {
            if (String(k).toLowerCase() === "authorization" && String(v).indexOf("Bearer ") === 0) {
              setToken(String(v).slice(7));
            }
          }
        } catch (e) {}
        return setH.apply(this, arguments);
      };
    } catch (e) {}
  })();

  var realFetch = window.fetch;
  if (typeof realFetch === "function") {
    window.fetch = function (input, init) {
      try {
        var url = typeof input === "string" ? input : (input && input.url) || "";
        if (url.indexOf("api-partner.spotify.com") >= 0 || url.indexOf("spclient") >= 0) {
          var h = (init && init.headers) || (input && input.headers);
          if (h && typeof h.get === "function") {
            var a = h.get("Authorization") || h.get("authorization");
            if (a && a.indexOf("Bearer ") === 0) setToken(a.slice(7));
          } else if (h && typeof h === "object") {
            var a2 = h.Authorization || h.authorization;
            if (a2 && String(a2).indexOf("Bearer ") === 0) setToken(String(a2).slice(7));
          }
        }
      } catch (e) {}
      return realFetch.apply(this, arguments);
    };
  }

  var TOP_HASH = "61b7353d3625780022dbc63d459eb64cd609e7e5e2a820f9160d65030efe2e15";
  var SEARCH_ARTISTS_HASH = "7bf95d754fdbe32c8b161fbbe54d1ae50974900df4dce4c8f1afcbcad153224d";
  var SEARCH_TRACKS_HASH = "b02683192a98dde7966b5e6655a79eeb62713eab703eda9902c932818dd52751";
  var extraTermsDone = false;
  var searchedMissing = {};

  function mergeArtMap(res) {
    if (!res) return;
    var i;
    for (i = 0; i < (res.artists || []).length; i++) {
      var a = res.artists[i];
      if (a.art && !artMap.artists[artKey(a.name)]) artMap.artists[artKey(a.name)] = a.art;
    }
    for (i = 0; i < (res.tracks || []).length; i++) {
      var t = res.tracks[i];
      if (t.art) {
        if (!artMap.tracks[artKey(t.name)]) artMap.tracks[artKey(t.name)] = t.art;
        if (t.artist && !artMap.tracks[artKey(t.artist + " \u00b7 " + t.name)]) {
          artMap.tracks[artKey(t.artist + " \u00b7 " + t.name)] = t.art;
        }
      }
    }
  }

  function searchArt(kind, query, hintArtist) {
    if (!token || !query) return Promise.resolve("");
    var isTrack = kind === "tracks";
    var body = {
      variables: {
        searchTerm: query,
        offset: 0,
        limit: 5,
        numberOfTopResults: 5,
        includeAudiobooks: false,
        includePreReleases: false,
        includeAlbumPreReleases: false
      },
      operationName: isTrack ? "searchTracks" : "searchArtists",
      extensions: { persistedQuery: { version: 1, sha256Hash: isTrack ? SEARCH_TRACKS_HASH : SEARCH_ARTISTS_HASH } }
    };
    return realFetch("https://api-partner.spotify.com/pathfinder/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify(body)
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var sv = j && j.data && j.data.searchV2;
      if (!sv) return "";
      var items = isTrack ? (sv.tracksV2 && sv.tracksV2.items) : (sv.artists && sv.artists.items);
      if (!items || !items.length) return "";
      var fallback = "";
      var wantArtist = hintArtist ? artKey(hintArtist) : "";
      for (var i = 0; i < items.length; i++) {
        var d = isTrack
          ? ((items[i] && items[i].item && items[i].item.data) || (items[i] && items[i].data))
          : (items[i] && (items[i].data || items[i]));
        if (!d) continue;
        var src = isTrack
          ? (d.albumOfTrack && d.albumOfTrack.coverArt && d.albumOfTrack.coverArt.sources)
          : (d.visuals && d.visuals.avatarImage && d.visuals.avatarImage.sources);
        var url = pickArt(src);
        if (!url) continue;
        if (!fallback) fallback = url;
        if (!isTrack) {
          var aname = artKey((d.profile && d.profile.name) || d.name || "");
          if (aname && aname === artKey(query)) return url;
        } else if (wantArtist) {
          var tArtist = artKey((d.artists && d.artists.items && d.artists.items[0] &&
            d.artists.items[0].profile && d.artists.items[0].profile.name) || "");
          if (tArtist && (tArtist.indexOf(wantArtist) >= 0 || wantArtist.indexOf(tArtist) >= 0)) return url;
        }
      }
      return fallback;
    }).catch(function () { return ""; });
  }

  function cleanTrackQuery(raw) {
    var dot = raw.indexOf(" \u00b7 ");
    var artist = dot > 0 ? raw.slice(0, dot) : "";
    var title = dot > 0 ? raw.slice(dot + 3) : raw;
    title = title.split(" - ")[0].replace(/\s*\([^)]*\)/g, "").replace(/\s*\[[^\]]*\]/g, "").trim() || title;
    return { q: (artist ? title + " " + artist : title), artist: artist };
  }

  function fillMissingVisibleArt(box) {
    if (!token) return;
    var agg = aggregate(currentRange);
    var artists = topList(agg.artists, 4);
    var tracks = topList(agg.tracks, 4);
    var jobs = [];

    function collectMissing() {
      var m = [];
      for (var i = 0; i < artists.length; i++) {
        var ak = String(artists[i][0]);
        if (state.art[ak] || lookupArt(artMap.artists, ak) || searchedMissing["a:" + ak]) continue;
        m.push({ kind: "artists", key: ak, q: ak, hint: "" });
      }
      for (var j = 0; j < tracks.length; j++) {
        var tk = String(tracks[j][0]);
        var dot = tk.indexOf(" \u00b7 ");
        var nm = dot > 0 ? tk.slice(dot + 3) : tk;
        if (state.art[tk] || state.art[nm] || lookupArt(artMap.tracks, nm) || lookupArt(artMap.tracks, tk) || searchedMissing["t:" + tk]) continue;
        var cq = cleanTrackQuery(tk);
        m.push({ kind: "tracks", key: tk, q: cq.q, hint: cq.artist });
      }
      return m;
    }

    var missing = collectMissing();
    if (!missing.length) return;

    var prep = (!extraTermsDone)
      ? (extraTermsDone = true, Promise.all([fetchTop("MEDIUM_TERM"), fetchTop("LONG_TERM")]).then(function (rs) {
          var changed = false;
          for (var i = 0; i < rs.length; i++) {
            if (rs[i]) { mergeArtMap(rs[i]); changed = true; }
          }
          if (changed && backfillArt()) {
            var live = document.getElementById(PANEL_ID);
            if (live) renderPanel(live.querySelector(".hw-box") || box);
          }
        }))
      : Promise.resolve();

    prep.then(function () {
      var rest = collectMissing();
      if (!rest.length) return;
      for (var i = 0; i < rest.length; i++) {
        (function (item) {
          searchedMissing[(item.kind === "artists" ? "a:" : "t:") + item.key] = true;
          jobs.push(searchArt(item.kind, item.q, item.hint).then(function (url) {
            if (url) { state.art[item.key] = url; return 1; }
            return 0;
          }));
        })(rest[i]);
      }
      return Promise.all(jobs).then(function (hits) {
        var any = false;
        for (var k = 0; k < hits.length; k++) if (hits[k]) any = true;
        if (any) {
          save();
          var live = document.getElementById(PANEL_ID);
          if (live) renderPanel(live.querySelector(".hw-box") || box);
        }
      });
    });
  }

  function fetchTop(timeRange) {
    if (!token) return Promise.resolve(null);
    var body = {
      variables: {
        includeTopArtists: true,
        topArtistsInput: { offset: 0, limit: 50, sortBy: "AFFINITY", timeRange: timeRange },
        includeTopTracks: true,
        topTracksInput: { offset: 0, limit: 50, sortBy: "AFFINITY", timeRange: timeRange }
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
          if (!d) continue;
          // Artis menaruh nama di profile.name, bukan name langsung.
          var nm = (d.profile && d.profile.name) || d.name;
          if (!nm) continue;
          var av = d.visuals && d.visuals.avatarImage;
          out.artists.push({ name: nm, uri: d.uri, art: pickArt(av && av.sources) });
        }
      }
      if (tt && tt.items) {
        for (var k = 0; k < tt.items.length; k++) {
          var t = tt.items[k] && tt.items[k].data;
          if (!t || !t.name) continue;
          var who = (t.artists && t.artists.items && t.artists.items[0] && t.artists.items[0].profile && t.artists.items[0].profile.name) || "";
          var cv = t.albumOfTrack && t.albumOfTrack.coverArt;
          out.tracks.push({ name: t.name, artist: who, uri: t.uri, art: pickArt(cv && cv.sources) });
        }
      }
      return out;
    }).catch(function () { return null; });
  }

  // Token kadang belum tertangkap saat panel dibuka (hook fetch baru dipasang,
  // atau belum ada request api-partner sejak halaman dimuat). Coba lagi beberapa
  // kali, berhenti begitu dapat; tidak ada timer permanen.
  function loadApiOnce(box) {
    if (apiLoading || (apiTried && apiTop)) return;
    if (apiTried && !token) return;
    apiLoading = true;
    var tries = 0;
    (function attempt() {
      tries++;
      fetchTop("SHORT_TERM").then(function (res) {
        if (res && (res.tracks.length || res.artists.length)) {
          apiTop = res;
          apiLoading = false;
          apiTried = true;
          buildArtMap();
          backfillArt();
          var live = document.getElementById(PANEL_ID);
          if (live) renderPanel(live.querySelector(".hw-box") || box);
          fillMissingVisibleArt(box);
          return;
        }
        if (tries < 6) { window.setTimeout(attempt, 2500); return; }
        apiTop = res;
        apiLoading = false;
        apiTried = !!token;
        buildArtMap();
        backfillArt();
        var last = document.getElementById(PANEL_ID);
        if (last) renderPanel(last.querySelector(".hw-box") || box);
        if (token) fillMissingVisibleArt(box);
      });
    })();
  }

  // Jalan lain kalau chip tidak bisa dipasang. tick diekspos untuk pengujian.
  window.__heningWrapped = {
    open: openPanel,
    close: closePanel,
    state: function () { return state; },
    top: fetchTop,
    backfill: function () { buildArtMap(); return backfillArt(); },
    readArt: readArt,
    readMeta: readMeta,
    addForTest: function (ms) { add(ms, true); return state.art || {}; },
    artMap: function () { return { state: state.art || {}, api: artMap }; },
    tick: tick,
    // Dipakai harness pengujian untuk menyuntik token hasil tangkapan CDP.
    useToken: function (t) { setToken(t); return !!token; },
    _tok: function () { return token; },
    tokenLen: function () { return token ? token.length : 0; },
    loadTop: function () { apiTried = false; apiLoading = false; loadApiOnce(document.querySelector(".hw-box")); },
    theme: function (id) { if (id) setTheme(id); return currentTheme; },
    meaning: openMeaningPanel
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

  var pbFxEl = null;

  function ensurePbFx() {
    if (pbFxEl && pbFxEl.isConnected) return pbFxEl;
    pbFxEl = document.getElementById("hw-pb-fx");
    if (pbFxEl) return pbFxEl;
    var track = document.querySelector('[data-testid="playback-progressbar"] .f42lbbUT05gjuREF86Hw');
    if (!track) return null;
    var fx = document.createElement("span");
    fx.id = "hw-pb-fx";
    fx.setAttribute("aria-hidden", "true");
    fx.innerHTML = '<span class="hw-pb-glow"></span><i></i><i class="p2"></i><i class="p3"></i>';
    track.appendChild(fx);
    pbFxEl = fx;
    return fx;
  }

  function ensureAmbient() {
    if (document.getElementById("hening-ambient")) return;
    var host = document.querySelector(".main-view-container");
    if (!host) return;
    var wrap = document.createElement("div");
    wrap.id = "hening-ambient";
    wrap.setAttribute("aria-hidden", "true");
    var pts = [
      [86, 12, 16, 5.2, 0], [92, 22, 10, 6.8, -1.4], [74, 18, 12, 7.4, -2.8],
      [88, 56, 15, 6.1, -0.9], [79, 68, 11, 8.0, -3.5], [94, 74, 9, 5.6, -2.1],
      [62, 42, 10, 7.2, -4.2], [28, 78, 11, 8.5, -1.8]
    ];
    var html = '<div class="hw-orb o1"></div><div class="hw-orb o2"></div>';
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      html += '<svg class="hw-sp" style="left:' + p[0] + '%;top:' + p[1] + '%;width:' + p[2] + 'px;height:' + p[2] + 'px;animation-duration:' + p[3] + 's;animation-delay:' + p[4] + 's" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0.5l1.6 5.4L15 7.5l-5.4 1.6L8 14.5l-1.6-5.4L1 7.5l5.4-1.6z"/></svg>';
    }
    wrap.innerHTML = html;
    host.insertBefore(wrap, host.firstChild);
  }

  function boot() {
    try {
      applyThemeCss();
      if (currentTheme === "auto") syncChameleon();
      document.addEventListener("visibilitychange", function () {
        if (document.body) document.body.classList.toggle("hw-paused", document.hidden);
        if (document.hidden) flushSave();
      });
      window.addEventListener("pagehide", flushSave);
      window.addEventListener("beforeunload", flushSave);
      window.setInterval(tick, 1000);
      var tries = 0;
      ensureChip();
      ensureAmbient();
      ensureMeaningBtn();
      watchChips();
      var iv = window.setInterval(function () {
        tries++;
        ensureChip();
        ensureAmbient();
        ensureMeaningBtn();
        if ((document.getElementById(CHIP_ID) && document.getElementById("hening-ambient") && document.getElementById(MEANING_BTN_ID)) || tries > 240) window.clearInterval(iv);
      }, 250);
      // 90 detik tanpa chip berarti jalur chip gagal; pasang tombol cadangan.
      window.setTimeout(function () {
        if (!document.getElementById(CHIP_ID)) ensureFly();
      }, 90000);
    } catch (e) {
      if (window.console) window.console.warn("Hening wrapped:", e);
    }
  }

  try { if (document.head) { applyThemeCss(); if (currentTheme === "auto") syncChameleon(); } } catch (e) {}
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

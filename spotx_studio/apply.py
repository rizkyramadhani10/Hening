"""Apply SpotX patches to xpui.spa, following run.ps1's real order and semantics.

Design rule: every apply starts from the clean backup (Apps/xpui.bak) and re-applies
the full option set, so turning a switch off really removes that patch.
Regex engine: Python `re` with IGNORECASE to mimic PowerShell's `-replace` (.NET,
case-insensitive, replace-all). Backrefs: `$1` -> `\\1`.
"""

from __future__ import annotations

import re
import zipfile

from . import patches as P
from . import spa
from .common import version_tuple, xpui_spa_path

DEFAULTS: dict = {
    "premium": False, "cache_limit": 0, "exp_spotify": False, "topsearchbar": False,
    "new_theme": True, "rightsidebar_off": False, "rightsidebarcolor": False,
    "homesub_off": False, "podcasts_off": False, "adsections_off": False,
    "canvashome_off": False, "lyrics_block": False, "lyrics_stat": "",
    "devtools": False, "plus": False, "funnyprogressBar": False,
    "newFullscreenMode": False, "hide_col_icon_off": False, "sendversion_off": False,
    "ru": False, "goofy_url": "", "goofy_id": "",
}


class ApplyError(RuntimeError):
    pass


def _regex_replace_all(text: str, pattern: str, repl: str) -> tuple[str, int]:
    """PowerShell `-replace` semantics: .NET regex, case-insensitive, all occurrences,
    `$1` backrefs. Returns (new_text, number of substitutions)."""
    py_repl = re.sub(r"\$(\d+)", r"\\\1", repl)
    new, n = re.subn(pattern, py_repl, text, flags=re.IGNORECASE)
    return new, n


def build_forced_exp(patches: dict, opts: dict, ver: tuple[int, ...]) -> dict:
    """Reproduce run.ps1 'ForcedExp' block; returns the patch dict with populated lists."""
    o = patches["others"]
    enable = {k: dict(v) for k, v in o["EnableExp"].items()}
    disable = {k: dict(v) for k, v in o["DisableExp"].items()}
    custom = {k: dict(v) for k, v in o["CustomExp"].items()}

    def move(name, src, dst):
        if name in src:
            dst[name] = src.pop(name)

    if ver <= (1, 2, 56, 502):
        move("HomeCarousels", enable, disable)
    move("SearchSuggestions", enable, disable)
    move("NewOverlayScrollbars", enable, disable)
    move("PeekNpv", enable, disable)
    if opts.get("podcasts_off"):
        move("HomePin", enable, disable)
    if ver in ((1, 2, 37, 701), (1, 2, 38, 720)):
        move("DevicePickerSidePanel", enable, disable)
    if ver >= (1, 2, 41, 434) and opts.get("lyrics_block"):
        move("Lyrics", enable, disable)
    enable.pop("RightSidebarLyrics", None)
    if "LyricsVariationsInNPV" in custom:
        custom["LyricsVariationsInNPV"]["value"] = "CONTROL"
    if ver >= (1, 3, 1) and "SkipNextTooltip" in custom:
        custom["SkipNextTooltip"]["value"] = "compact"
    if ver == (1, 2, 30, 1135):
        move("QueueOnRightPanel", enable, disable)
    if ver <= (1, 2, 50, 335) and not opts.get("plus"):
        move("Plus", enable, disable)
        move("AlignedCurationSavedIn", enable, disable)
    if not opts.get("topsearchbar"):
        move("GlobalNavBar", enable, disable)
        if "GlobalNavBar" in custom:
            custom["GlobalNavBar"]["value"] = "control"
        if ver <= (1, 2, 45, 454):
            move("RecentSearchesDropdown", enable, disable)
    if ver <= (1, 2, 50, 335) and not opts.get("funnyprogressBar"):
        move("HeBringsNpb", enable, disable)
    if ver <= (1, 2, 62, 580) and not opts.get("newFullscreenMode"):
        move("ImprovedCinemaMode", enable, disable)
        move("ImprovedCinemaModeCanvas", enable, disable)
    if opts.get("homesub_off"):
        move("HomeSubfeeds", enable, disable)
    if not opts.get("new_theme") and ver <= (1, 2, 13, 661):
        for n in ("RightSidebar", "LeftSidebar"):
            move(n, enable, disable)
        for n in ("NavAlt", "NavAlt2"):
            custom.pop(n, None)
        for n in ("RightSidebarLyrics", "RightSidebarCredits", "RightSidebar", "LeftSidebar", "RightSidebarColors"):
            enable.pop(n, None)
    else:
        if opts.get("rightsidebar_off") and ver < (1, 2, 24, 756):
            move("RightSidebar", enable, disable)
        elif not opts.get("rightsidebarcolor"):
            enable.pop("RightSidebarColors", None)
    if not opts.get("premium"):
        for n in ("RemoteDownloads", "Magpie", "MagpiePrompting", "MagpieScheduling",
                  "MagpieCuration", "MagpieAudiobookRows"):
            enable.pop(n, None)
    if opts.get("exp_spotify"):
        for k in list(custom):
            if k not in ("LyricsUpsell", "LyricsVariationsInNPV"):
                custom.pop(k)
        for k in list(enable):
            if k not in ("BrowseViaPathfinder", "HomeViaGraphQLV2"):
                enable.pop(k)
    for grp in (enable, disable, custom):
        for k in list(grp):
            v = grp[k].get("version") or {}
            fr = v.get("fr") or ""
            to = v.get("to") or ""
            fr_ok = version_tuple(fr) <= ver if fr else False
            to_ok = version_tuple(to) >= ver if to else True
            if not (fr_ok and to_ok):
                grp.pop(k)

    def names(g):
        return [g[k]["name"] for k in g]

    def custom_str(g):
        return ",".join(f"{{name:'{g[k]['name']}',value:'{g[k]['value']}'}}" for k in g)

    fe = dict(o["ForcedExp"])
    fe["replace"] = (fe["replace"]
                     .replace("enable:[]", "enable:[" + ",".join(f"'{x}'" for x in names(enable)) + "]")
                     .replace("disable:[]", "disable:[" + ",".join(f"'{x}'" for x in names(disable)) + "]")
                     .replace("custom:[]", "custom:[" + custom_str(custom) + "]"))
    return fe


def build_various(patches: dict, opts: dict, ver: tuple[int, ...]) -> list[dict]:
    """Reproduce run.ps1 'VariousofXpui-js' block; returns ordered list of patch dicts."""
    v = patches["VariousJs"]
    order = list(v.keys())
    keep = {k: dict(val) for k, val in v.items()}
    if opts.get("premium"):
        for n in ("mock", "upgradeButton", "upgradeMenu"):
            keep.pop(n, None)
    if opts.get("topsearchbar") or ver not in ((1, 2, 45, 451), (1, 2, 45, 454)):
        keep.pop("fixTitlebarHeight", None)
    if not opts.get("lyrics_block"):
        keep.pop("lyrics-block", None)
    else:
        keep.pop("lyrics-old-on", None)
    if not opts.get("devtools"):
        keep.pop("dev-tools", None)
    elif ver >= (1, 2, 35, 663):
        d = keep["dev-tools"]
        keep["dev-tools"] = {**d, "match": d["match"][1], "replace": d["replace"][1]}
        # the other two patterns target the settings route file, applied separately
        keep["__devtools_extra"] = {"match": [d["match"][0], d["match"][2]],
                                    "replace": [d["replace"][0], d["replace"][2]],
                                    "version": {"fr": "1.2.35", "to": ""}}
    if opts.get("goofy_url") and opts.get("goofy_id"):
        g = keep["goofyhistory"]
        keep["goofyhistory"] = {**g, "replace": g["replace"].replace("{0}", f'"{opts["goofy_url"]}"').replace("{1}", f'"{opts["goofy_id"]}"')}
    else:
        keep.pop("goofyhistory", None)
    if not opts.get("ru"):
        keep.pop("offrujs", None)
    adds = ""
    if not opts.get("premium") or opts.get("cache_limit"):
        if not opts.get("premium"):
            adds += v["product_state"]["add"]
        if opts.get("cache_limit"):
            cl = max(500, min(20000, int(opts["cache_limit"])))
            add2 = v["product_state"]["add2"].replace("{0}", str(cl))
            if adds:
                add2 = "," + add2
            adds += add2
        keep["product_state"] = {**v["product_state"], "replace": v["product_state"]["replace"].replace("{0}", f"{{pairs:{{{adds}}}}}")}
    else:
        keep.pop("product_state", None)
    return [dict(name=k, **keep[k]) for k in order if k in keep]


def apply_regex_patch(text: str, patch: dict, label: str, log: list[str]) -> str:
    """One Helper iteration: `match` may be str or list; same-length `replace`."""
    if patch.get("disable") is True:
        return text
    m, r = patch.get("match"), patch.get("replace")
    if m is None or r is None:
        return text
    patterns = m if isinstance(m, list) else [m]
    repls = r if isinstance(r, list) else [r]
    for i, pat in enumerate(patterns):
        new, n = _regex_replace_all(text, pat, repls[i])
        if n:
            text = new
        else:
            log.append(f"no match: {label} {i}" if len(patterns) > 1 else f"no match: {label}")
    return text


def patch_version_ok(patch: dict, ver: tuple[int, ...]) -> bool:
    if patch.get("disable") is True:
        return False
    v = patch.get("version") or {}
    fr, to = v.get("fr") or "", v.get("to") or ""
    fr_ok = version_tuple(fr) <= ver if fr else False
    to_ok = version_tuple(to) >= ver if to else True
    return fr_ok and to_ok


def inject_tag(html: str, kind: str, path: str) -> str:
    """Mimic run.ps1 `injection`: js -> before first <script, defer; css -> before </head>."""
    if kind == "script":
        if f'src="/{path}"' in html:
            return html
        tag = f'<script defer="defer" src="/{path}"></script>'
        i = html.find("<script")
        return html[:i] + tag + html[i:] if i >= 0 else html
    if f'href="/{path}"' in html:
        return html
    tag = f'<link href="/{path}" rel="stylesheet">'
    i = html.find("</head>")
    return html[:i] + tag + html[i:] if i >= 0 else html


def apply_all(opts: dict, log: list[str], spotify_exe_version: str | None) -> dict:
    """Full apply. Always starts from the clean backup, then re-applies every option."""
    patches = P.load_patches()
    ver = version_tuple(spotify_exe_version or "0")
    o = patches["others"]
    spa_path = xpui_spa_path()
    if not spa_path.exists():
        raise ApplyError(f"xpui.spa not found: {spa_path}")
    spa.ensure_backup(spa_path)
    spa.restore_from_backup(spa_path)
    tmp = spa_path.with_suffix(".spa.tmp")
    with zipfile.ZipFile(spa_path) as src, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as dst:
        files = {n: src.read(n) for n in src.namelist()}
        idx = files["index.html"].decode("utf-8", "replace")
        xpui = files["xpui.js"].decode("utf-8", "replace")

        def inject_script(path: str, content: str) -> None:
            nonlocal idx
            files[path] = content.encode("utf-8")
            idx = inject_tag(idx, "script", path)

        # 1. OffadsonFullscreen: every entry under patches.json.free (free accounts)
        if not opts.get("premium"):
            for name, fp in patches.get("free", {}).items():
                if patch_version_ok(fp, ver):
                    xpui = apply_regex_patch(xpui, fp, f"free.{name}", log)
        # 2. ForcedExp + marker line
        xpui = apply_regex_patch(xpui, build_forced_exp(patches, opts, ver), "ForcedExp", log)
        xpui += "\n" + o["byspotx"]["add"].replace("SpotX", "SpotX Studio")
        # 3. VariousofXpui-js
        devtools_extra = None
        for p in build_various(patches, opts, ver):
            if p["name"] == "__devtools_extra":
                devtools_extra = p
                continue
            if patch_version_ok(p, ver):
                xpui = apply_regex_patch(xpui, p, f"VariousJs.{p['name']}", log)
        files["xpui.js"] = xpui.encode("utf-8")

        # 4. helper injections
        if not opts.get("sendversion_off"):
            inject_script("spotx-helper/checkVersion.js", P.fetch_text(P.UPSTREAM_RAW + "/js-helper/checkVersion.js"))
        if opts.get("podcasts_off") or opts.get("adsections_off") or opts.get("canvashome_off"):
            args = [v for f, v in (("podcasts_off", "'podcast'"), ("adsections_off", "'section'"), ("canvashome_off", "'canvas'")) if opts.get(f)]
            calltype = "'all'" if len(args) == 3 else "[" + ", ".join(args) + "]"
            js = P.fetch_text(P.UPSTREAM_RAW + "/js-helper/sectionBlock.js").replace("sectionBlock(data, '')", f"sectionBlock(data, {calltype})")
            inject_script("spotx-helper/sectionBlock.js", js)
        if opts.get("goofy_url") and opts.get("goofy_id"):
            inject_script("spotx-helper/goofyHistory.js", P.fetch_text(P.UPSTREAM_RAW + "/js-helper/goofyHistory.js"))
        if opts.get("lyrics_stat") and o.get("themelyrics", {}).get("theme", {}).get(opts["lyrics_stat"]):
            th = o["themelyrics"]["theme"][opts["lyrics_stat"]]
            rules = P.fetch_text(P.UPSTREAM_RAW + "/css-helper/lyrics-color/rules.css")
            colors = P.fetch_text(P.UPSTREAM_RAW + "/css-helper/lyrics-color/colors.css")
            for k, kk in (("past", "pasttext"), ("current", "current"), ("next", "next"),
                         ("hover", "hover"), ("background", "background"), ("musixmatch", "maxmatch")):
                colors = colors.replace("{{" + k + "}}", str(th.get(kk, "")))
            files["spotx-helper/lyrics-color/rules.css"] = rules.encode()
            files["spotx-helper/lyrics-color/colors.css"] = colors.encode()
            idx = inject_tag(idx, "link", "spotx-helper/lyrics-color/rules.css")
        if devtools_extra is not None:
            fn = "xpui-routes-desktop-settings.js"
            if fn in files:
                files[fn] = apply_regex_patch(files[fn].decode("utf-8", "replace"), devtools_extra, "Dev", log).encode()
        if not opts.get("hide_col_icon_off") and not opts.get("exp_spotify"):
            fn = "xpui-routes-playlist.js"
            if fn in files:
                files[fn] = apply_regex_patch(files[fn].decode("utf-8", "replace"), o["collaboration"], "Collaborators", log).encode()
        files["index.html"] = idx.encode("utf-8")
        for n, b in files.items():
            dst.writestr(n, b)
    tmp.replace(spa_path)
    return {"ok": True, "warnings": log}

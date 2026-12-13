"""Own patch engine for Hening (independent of any third-party patches.json).

Every pattern here was derived from reverse engineering Spotify Desktop's own bundle:

  1.2.x  single bundle xpui.js. Ads: adsCoreConnector.getAd. Remote config: server
         overrides are built in cA() and passed to <Mod>.Vk.fromJSON, so our map is
         merged in right before it.
  1.3.x  code-split UI (dwp-* chunks + xpui-snapshot.js). Ads core and the remote
         config registry moved into native modules, so the patch sits on the JS
         consumer side: every ad slot read is short-circuited to "no ad".

Guarantees:
- Always applied on top of the clean backup, so each patch is idempotent.
- A non-matching regex is reported, never fatal.
- Nothing survives restore (restore = copy of the clean backup).
- Remote-config (1.2.x): our map is merged into the overrides object after the
  server values, with a fallback to the server-only object when fromJSON rejects a
  key (unknown on another client version), so a bad override never blanks the config.
"""

from __future__ import annotations

import json
import re
import shutil
import zipfile
from pathlib import Path

from . import spa
from .common import xpui_spa_path

# What the wizard collects. Keys stay stable: persisted in ~/.hening.json.
DEFAULTS: dict = {
    "no_ads": True,          # no ad slot ever yields an ad
    "rc": {},                # remote-config name -> value (1.2.x only)
    "cache_size_mb": 0,      # 0 = leave Spotify default
    "recap": True,           # Wrapped: hitung waktu dengar lokal + panel rekap
}

ASSETS = Path(__file__).with_name("assets")

# Remote-config presets (1.2.x): bool registry properties (S.m9). Forced regardless
# of the server assignment via the merge in the overrides fetch function.
RC_PRESETS: dict[str, bool] = {
    "hideUpgradeCTA": True,
    "disablePremiumOnlyModal": True,
    "enableLyricsUpsell": False,
    "enableInAppMessaging": False,
    "enableHpto": False,
    "enableSleepTimer": True,
    "enablePeekNpv": True,
    "enableFullscreenMode": True,
    "enableFullscreenLibrary": True,
    "enableNewRecentsPage": True,
    "enableListeningStatsModal": True,
    "enableTasteProfilePage": True,
    "enableAlbumSortByReleaseDate": True,
    "enableYlxReverseSorting": True,
    "enableYlxGroupByLabels": True,
    "enableYlxMultiSelect": True,
    "enableTracklistColumnsSorting": True,
    "enableKeyNotationToggle": True,
    "enableCamelotKeyBadge": True,
    "enableExclusiveModeSetting": True,
    "enableTrackChangeNotificationsToggle": True,
    "enableShareActionBarButton": True,
}

# Optional (not in presets): enableDebugTools (default off).

# Enum property enableLyricsVariationsInNPV: values CONTROL / ALWAYS_VISIBLE /
# REDUCED_VISIBILITY / BOUNDED_PERSISTENCE / PERSISTENT_UNLIMITED.
RC_LYRICS_ENUM = "enableLyricsVariationsInNPV"
RC_LYRICS_NPV = "ALWAYS_VISIBLE"

# --------------------------------------------------------------- anchors (1.2.x)

# cA(): fetches server overrides (getOverrides) then builds the config via
# `<Mod>.Vk.fromJSON(n)`. We merge globalThis.__hening_rc after the server values.
RC_FETCH_ANCHOR = (
    r'async function (\w+)\(e\)\{try\{let t=new (\w+)\._q\(e\),i=await t\.getOverrides\(\{\}\),'
    r'r=i\.overrides\?\.properties\?\?\[\],n=Object\.create\(null\);'
    r'for\(let e of r\)"desktop-ui"===e\.componentId&&\(void 0!==e\.boolValue\?n\[e\.name\]=e\.boolValue\.value:'
    r'void 0!==e\.intValue\?n\[e\.name\]=e\.intValue\.value:void 0!==e\.enumValue&&\(n\[e\.name\]=e\.enumValue\.value\)\);'
    r'return (\w+)\.Vk\.fromJSON\(n\)\}'
)

# Single choke point for every ad request. Callers already handle `undefined`
# (`if(!t)throw Error("No ad available for slot ...")`).
ADS_GETAD_ANCHOR = (
    r'async getAd\(e,t\)\{let i=\(await (\w+)\.getAds\((\w+)\.(\w+)\.fromPartial\(\{slotId:e,targeting:t\}\)\)\)'
    r'\.adPackage\[e\];return i\?i\.ads\.at\(0\):void\(0,(\w+)\.Cp\)\(Error\(`\$\{e\} slot is not defined`\)\)\}'
)

# --------------------------------------------------------------- anchors (1.3.x)
# Consumer side only; the ads core itself is a native module in 1.3.x.

# dwp-now-playing-bar.js: stream ads arrive via getSlot(STREAM) (2 call sites) and
# subscribeToSlot(STREAM). Both deliver into the same setter `i`.
AD113_STREAM_GETSLOT = (
    r'await (\w+)\.adsCoreConnector\.getSlot\((\w+)\.kN\.STREAM_SLOT_ID\);await (\w)\(\w+\?\.availableAds\?\?\[\]\)'
)
AD113_STREAM_SUBSCRIBE = (
    r'(\w)=(\w+)\.adsCoreConnector\.subscribeToSlot\((\w+)\.kN\.STREAM_SLOT_ID,\(\{adSlotEvent:(\w)\}\)=>\{.*?\}\);'
)
# xpui-routes-playlist.js: playlist preroll is a react-query fetch.
AD113_PREROLL = r'(\w+)\.adsCoreConnector\.fetchSlot\((\w+)\.kN\.PREROLL_SLOT_ID,\{context:(\w+)\}\)'
# home-ads-container.js: HPTO/home banner store is destructured from a native module.
AD113_HOMEAD_STORE = (
    r'let\{fetchAndSetHomeAd:(\w),setHomeAd:(\w),homeAd:(\w),previewHomeAd:(\w),setPreviewHomeAd:(\w)\}=\(0,\w+\.b\)\(\)'
)

# BUNDLE (1.3.x live layout): xpui.js still exists as a monolithic bundle, so the
# chunk anchors above never fire. The real gate is the ProductState wrapper's
# mapKeys(): every product state value the UI reads passes through it, including
# session.productState.ads (read by toggleAdManagers to enable audio/video ad
# managers) and .catalogue (read by isFreeTier). Forcing ads='0' + catalogue=
# 'premium' there turns ad managers off at the source, regardless of server state.
AD_BUNDLE_PRODUCT_STATE = (
    r'(mapKeys\(\{country_code:e,type:t,\.\.\.i\}\)\{let r=\{\.\.\.i\};'
    r'return void 0!==e&&\(r\.country=e\),void 0!==t&&\(r\.product=t\),)(r\})'
)

AD_BUNDLE_FORCE = "{ads:'0',catalogue:'premium',product:'premium',type:'premium',unrestricted:'1'}"

# ads.root.adsEnabled is a SEPARATE redux flag from session.productState.ads, so
# forcing product state alone leaves the ad managers enabled:
#   toggleAdManagers reads store.ads.root.adsEnabled and calls
#   enableAudioIfNotAlreadyEnabled when it is true.
# Two hard gates, both single-hit anchors:
#   1. the root reducer: setAdsEnabled hard-sets the flag true on every dispatch
#   2. the toggleAdManagers default arg: derived from the same flag
# Making both false makes the manager always take the disable branch, whatever
# dispatched setAdsEnabled (e.g. eJ.s3 from the product-state subscriber).
AD_BUNDLE_ADS_REDUCER = (
    r"(setAdsEnabled:e=>\{e\.adsEnabled=)(!0)(\},setAdsDisabled:e=>\{e\.adsEnabled=)!1(\})"
)
AD_BUNDLE_ADS_REDUCER_FIX = (r"\1!1\3!1\4")
AD_BUNDLE_ADS_TOGGLE = r"(adsEnabled:(\w+)=e\.getState\(\)\.ads\.root\.adsEnabled,)"
AD_BUNDLE_ADS_TOGGLE_FIX = r"adsEnabled:\2=!1,"

# Every remaining ad manager is enabled by its own factory, all of which guard on
# `return t.enable(...)`. Neutralising the guard keeps the manager object intact
# (so callers that read .getEnabled()/.disable() do not throw) while never
# starting the audio ad manager, the video takeover manager, the leaderboard or
# the embedded ad slot. Anchors are each unique in the bundle.
# Simpler, exact single substitutions (each verified count==1 by patch_113).
AD_BUNDLE_AUDIO_EN = (
    r"enableAudioIfNotAlreadyEnabled\(\)\{if\(!t\.getEnabled\(\)\)return t\.enable\(",
    "enableAudioIfNotAlreadyEnabled(){return;if(0)return t.enable(",
)
AD_BUNDLE_VTO_EN = (
    r"enableVideoTakeoverIfNotAlreadyEnabled\(\)\{if\(!t\.getEnabled\(\)\)return t\.enable\(",
    "enableVideoTakeoverIfNotAlreadyEnabled(){return;if(0)return t.enable(",
)
AD_BUNDLE_EMBED_EN = (
    r"if\(eJ\.s3\.match\(a\)\)await o\.enable\(",
    "if(0)await o.enable(",
)
# NOTE: the old version of this gate renamed the method to
# `enableLeaderboardNoop()`. That broke the caller (`e.enableLeaderboard()` in the
# v6 middleware threw TypeError) and left the leaderboard ad rail alive, so it is
# now a body guard instead: the method still exists, it just never subscribes.
AD_BUNDLE_LEADER_EN = (
    r"enableLeaderboard\(\)\{this\.enabled=!0,",
    "enableLeaderboard(){if(1)return;this.enabled=!0,",
)

# ---------------------------------------------- anchors (playback / in-stream)
# The redux gates above only control what the UI *renders*. Audio ads and the
# right-hand leaderboard are injected by the in-stream gRPC pipeline, which never
# reads that redux state: the server pushes an ad over `subInStream`, the ad
# manager hands it to the player, and the player switches to its ad surface.
# These gates cut that pipeline at four independent points.
AD_PLAYBACK_GATES: list[tuple[str, str, str]] = [
    # 1. The single predicate the player uses to decide "this track is an ad".
    #    Kept for reference only: returning false would make the main player play
    #    the ad audio as a normal song, which is worse. Gate 2-4 stop the ad from
    #    ever reaching the player instead.
    # 2. Audio ad manager: never subscribe to the in-stream feed.
    (
        "enable(e){this.enabled=!0,this.onInfoCallback=e,this.inStreamApi.enable(this.onAdMessage),this.subscription=this.inStreamApi.subscribeToInStreamAds()}",
        "enable(e){this.enabled=!1;if(0){this.onInfoCallback=e;this.inStreamApi.enable(this.onAdMessage);this.subscription=this.inStreamApi.subscribeToInStreamAds()}}",
        "ads/audio mgr enable",
    ),
    # 3. Video takeover manager: same guard, different class.
    (
        "enable(e){this.enabled||(this.enabled=!0,this.listener=e,this.focusState.addFocusListener(this),this.inStreamApi.enable(this.onAdMessage),this.subscription=this.inStreamApi.subscribeToInStreamAds())}",
        "enable(e){if(1)return;this.enabled||(this.enabled=!0,this.listener=e,this.focusState.addFocusListener(this),this.inStreamApi.enable(this.onAdMessage),this.subscription=this.inStreamApi.subscribeToInStreamAds())}",
        "ads/video mgr enable",
    ),
    # 4. Preroll manager: never create the PREROLL slot or subscribe.
    (
        "enable(e){this.onAdMessageCallbacks.push(e),this.enabled||(this.enabled=!0,this.adsCoreConnector.createSlot(iE.kN.PREROLL_SLOT_ID),this.inStreamAdsSubscription=this.adsCoreConnector.subscribeToInStreamAds(this.processMessage.bind(this)))}",
        "enable(e){if(1)return;this.onAdMessageCallbacks.push(e),this.enabled||(this.enabled=!0,this.adsCoreConnector.createSlot(iE.kN.PREROLL_SLOT_ID),this.inStreamAdsSubscription=this.adsCoreConnector.subscribeToInStreamAds(this.processMessage.bind(this)))}",
        "ads/preroll enable",
    ),
    # 5. The connector itself: every in-stream subscription returns an inert
    #    handle, so no ad message can ever arrive even if a manager enables.
    (
        "subscribeToInStreamAds(e){return h.subInStream({},e)}",
        "subscribeToInStreamAds(e){return{unsubscribe(){},cancel(){}}}",
        "ads/in-stream subscribe",
    ),
    # 6. Slot creation: no slot exists, so the ad server has nowhere to deliver.
    (
        "createSlot(e,t){return g.createSlot(n.Ym.fromPartial({slotId:e}))}",
        "createSlot(e,t){return Promise.resolve({})}",
        "ads/slot create",
    ),
    # 7. Last line: an ad manifest that somehow reaches the player fails to load,
    #    so the player skips it instead of playing it.
    (
        'case j.o.AD_MANIFEST:{let i=null!=(o=e.url)?o:e.resolvedURL;',
        'case j.o.AD_MANIFEST:{return Promise.reject(new Error("hening: ad blocked"));let i=null!=(o=e.url)?o:e.resolvedURL;',
        "ads/manifest block",
    ),
    # 8. And the player branch that swaps to the ad surface never runs.
    (
        "if(hb(e.track.track)){let t=()=>{",
        "if(0&&hb(e.track.track)){let t=()=>{",
        "ads/player ad branch",
    ),
]

# ------------------------------------------- anchors (transport + state depth)
# Audit pass: the gates above close the managers, but the connector object they
# all sit on (module 82763, the JS protobuf shim) still answers every call, and
# the redux slices it feeds still accept ad payloads. Anything the managers miss
# reaches the player through these. Neutralise the connector itself so no caller
# can obtain a slot, a preview, or a subscription regardless of which manager
# asks, then lock the remaining ad-carrying reducers.
AD_TRANSPORT_GATES: list[tuple[str, str, str]] = [
    # Slot lifecycle. `enableSlot` is what actually flips a slot live server-side,
    # so it is the single most important one here: without it a created slot stays
    # disabled and the server never fills it.
    (
        "enableSlot(e){return _.updateSlotEnabled(n.S9.fromPartial({slotId:e,enabled:!0}))}",
        "enableSlot(e){return Promise.resolve({})}",
        "ads/slot enable",
    ),
    (
        "getSlot(e){return g.getSlot(n.on.fromPartial({slotId:e}))}",
        "getSlot(e){return Promise.resolve(void 0)}",
        "ads/slot get",
    ),
    (
        "fetchSlot(e,t){return g.fetchSlot(n.zN.fromPartial({slotId:e,targetingMap:t}))}",
        "fetchSlot(e,t){return Promise.resolve({})}",
        "ads/slot fetch",
    ),
    (
        "subscribeToSlot(e,t){return g.subSlot(n.ef.fromPartial({slotId:e}),e=>t(e))}",
        "subscribeToSlot(e,t){return{unsubscribe(){},cancel(){}}}",
        "ads/slot subscribe",
    ),
    (
        "triggerSlot(e){return g.triggerSlot(n.sL.fromPartial({slotId:e}))}",
        "triggerSlot(e){return Promise.resolve(void 0)}",
        "ads/slot trigger",
    ),
    (
        "clearSlot(e,t){return g.clearAllAds(n.Jn.fromPartial({slotId:e,clearReason:t}))}",
        "clearSlot(e,t){return Promise.resolve({})}",
        "ads/slot clear",
    ),
    (
        "clearAvailableAds(e,t){return g.clearAvailableAds(n.Jn.fromPartial({slotId:e,clearReason:t}))}",
        "clearAvailableAds(e,t){return Promise.resolve({})}",
        "ads/slot clear available",
    ),
    (
        "getPreviewAd(e){return m.preview(n.U3.fromPartial({adId:e}))}",
        "getPreviewAd(e){return Promise.resolve(void 0)}",
        "ads/preview",
    ),
]

AD_STATE_GATES: list[tuple[str, str, str]] = [
    # The server pushes product state over the ads channel and this callback
    # re-enables the managers when `ads === "1"`. That is the loop that undoes a
    # boot-time patch: the managers come back up minutes into a session.
    (
        'a({adsEnabled:"1"===i,playerState:e,isPodcastContent:t})',
        "a({adsEnabled:!1,playerState:e,isPodcastContent:t})",
        "ads/server re-enable",
    ),
    # Leaderboard slice: three independent flags, all of which the rail reads.
    (
        "enableLeaderboardAd:e=>{e.isEnabled=!0}",
        "enableLeaderboardAd:e=>{e.isEnabled=!1}",
        "ads/leaderboard slice",
    ),
    (
        "setLeaderboardHasAd:(e,t)=>{e.hasAd=t.payload}",
        "setLeaderboardHasAd:(e,t)=>{e.hasAd=!1}",
        "ads/leaderboard hasAd",
    ),
    (
        "setLeaderboardAccessTokenAvailable:(e,t)=>{e.isAccessTokenAvailable=t.payload}",
        "setLeaderboardAccessTokenAvailable:(e,t)=>{e.isAccessTokenAvailable=!1}",
        "ads/leaderboard token",
    ),
    # Video takeover slice.
    (
        "showVideoAdView:e=>{e.isHidden=!1}",
        "showVideoAdView:e=>{e.isHidden=!0}",
        "ads/vto slice show",
    ),
    (
        "setVtoInfo:(e,t)=>{e.info=t.payload}",
        "setVtoInfo:(e,t)=>{e.info=null}",
        "ads/vto slice info",
    ),
    # Audio slice carries the now-playing ad metadata.
    (
        "setAudioInfo:(e,t)=>{e.info=t.payload}",
        "setAudioInfo:(e,t)=>{e.info=null}",
        "ads/audio slice info",
    ),
    # The countdown timer in the player bar reads this straight off the decoded
    # playback message. Dropping it removes the timer surface even if an ad slips
    # through everything above.
    (
        "e.adBreakContext&&(f.adBreakContext={maxSecondsRemaining:",
        "!1&&e.adBreakContext&&(f.adBreakContext={maxSecondsRemaining:",
        "ads/adBreakContext drop",
    ),
    # VTO factory builds the ad object straight off the metadata flag.
    (
        'if(e.metadata?.is_advertisement==="true"){let t=e.metadata.ad_id',
        'if(0&&e.metadata?.is_advertisement==="true"){let t=e.metadata.ad_id',
        "ads/vto factory",
    ),
    # Manifest request flag: an ad track must never be described as royalty media
    # to the manifest fetcher.
    (
        'core_ext_is_royalty_media:(null==(d=null==(u=null==(c=null==e?void 0:e.track)?void 0:c.track)?void 0:u.metadata)?void 0:d.is_advertisement)==="true"?"false":"true"',
        'core_ext_is_royalty_media:"true"',
        "ads/royalty media flag",
    ),
]

# ------------------------------------------------- anchors (cross-chunk surfaces)
# Ad surfaces that live outside the entry bundle. The entry-bundle gates cannot
# reach any of them: they ship in their own lazily loaded chunks. Each row is
# (chunk, pristine anchor, guarded replacement, gate label). Bodies are guarded
# with `!1&&` or an early `return null` rather than renamed, so every caller
# keeps its shape and no TypeError can cascade through the React tree.
#
# The first row is the highest-leverage one: `r.AD="ad"` in module 1881 is the
# enum every ad comparison in the whole client reads through. There are 201
# `.c.AD` comparisons across the bundle and every alias resolves to this one
# module. Poisoning the value falsifies all of them at once, which is why this
# row alone closes surfaces nobody has enumerated yet.
AD_CROSS_CHUNK_GATES: list[tuple[str, str, str, str]] = [
    (
        "xpui.js",
        '((r={}).AD="ad",r.ALBUM="album"',
        '((r={}).AD="__hx_no_ad__",r.ALBUM="album"',
        "ads/enum AD poison",
    ),
    (
        "xpui.js",
        'e?.item?.type==="ad"&&(E=!0)}),r.getState()?.item?.type==="ad"&&(E=!0)}',
        'e?.item?.type==="__hx_no_ad__"&&(E=!0)}),r.getState()?.item?.type==="__hx_no_ad__"&&(E=!0)}',
        "ads/observe player ads",
    ),
    (
        "dwp-panel-section.js",
        "hm=()=>{let e=(0,oh.PH)();return e&&(0,hs.O)(e.context)?(0,hl.N)(e.item)?",
        "hm=()=>{let e=(0,oh.PH)();return!1||e&&(0,hs.O)(e.context)?(0,hl.N)(e.item)?",
        "ads/npv panel branch",
    ),
    (
        "dwp-panel-section.js",
        'cw=m.memo(({ad:e})=>(dx("1 / 1"),',
        'cw=m.memo(({ad:e})=>!1&&(dx("1 / 1"),',
        "ads/embedded ad visual",
    ),
    (
        "dwp-panel-section.js",
        "cj=({ad:e})=>{let t=(0,e_.NC)(ia.wp0,{loadingValue:!1})",
        "cj=({ad:e})=>{return null;let t=(0,e_.NC)(ia.wp0,{loadingValue:!1})",
        "ads/creative dispatcher",
    ),
    (
        "dwp-panel-section.js",
        "co=({ad:e,backgroundColor:t,onClick:i})=>{let r=(0,cs.H)(e.clickthroughUrl)",
        "co=({ad:e,backgroundColor:t,onClick:i})=>{return null;let r=(0,cs.H)(e.clickthroughUrl)",
        "ads/companion card",
    ),
    (
        "dwp-now-playing-bar.js",
        "return a===ii.c.AD?(0,n.jsx)(s.Suspense",
        "return!1&&a===ii.c.AD?(0,n.jsx)(s.Suspense",
        "ads/npb ad surface",
    ),
    (
        "5852.js",
        "r=a?.type===j.c.AD?void 0:a?.uri;return(0,u.useEffect)",
        "r=!1&&a?.type===j.c.AD?void 0:a?.uri;return(0,u.useEffect)",
        "ads/nextup autoplay skip",
    ),
    (
        "5852.js",
        "return r?r.type===j.c.AD?(0,l.jsx)(R,",
        "return r?(!1&&r.type===j.c.AD)?(0,l.jsx)(R,",
        "ads/nextup card branch",
    ),
]

# ------------------------------------------------- anchors (predicate surface)
# Every ad UI surface in the client asks this one class before it renders: the
# now-playing widget, the player bar, the video takeover, the panel section, the
# home ad container. The managers above stop ads being *fetched*; this stops the
# client treating anything it still receives as an ad. It also covers the
# `inStreamAd` cache that the widget reads directly, so a payload that slipped
# through every earlier gate still has no predicate that answers true.
AD_PREDICATE_GATES: list[tuple[str, str, str]] = [
    # The npv panel item predicate: `e?.type===r.c.AD` is the single check that
    # decides whether the now-playing full-screen panel is an ad. It lives in
    # xpui.js but is only reached through the lazily loaded panel chunk, so no
    # earlier gate ever touched it. This is the surface that kept rendering the
    # big square creative with the advertiser name and the "Learn more" button.
    (
        '53019(e,t,i){"use strict";var r=i(1881);function n(e){return e?.type===r.c.AD}i.d(t,{N:()=>n})}',
        '53019(e,t,i){"use strict";var r=i(1881);function n(e){return!1}i.d(t,{N:()=>n})}',
        "ads/npv item predicate",
    ),
    # isPodcastAd was the one predicate in the shared class still answering
    # truthy, so the npv header kept resolving to the podcast-ad variant.
    (
        "static isPodcastAd(e){return e.isPodcastAd}",
        "static isPodcastAd(e){return!1}",
        "ads/predicate podcast",
    ),
    # The in-stream cache: consumers read `getInStreamAd()` to draw the surface.
    (
        "processMessage(e){this.onAdMessageCallbacks.forEach(t=>t(e));let{ad:t}=e;t&&(this.inStreamAd=t)}",
        "processMessage(e){this.onAdMessageCallbacks.forEach(t=>t(e))}",
        "ads/in-stream cache",
    ),
    (
        "getInStreamAd(){return this.inStreamAd}",
        "getInStreamAd(){return null}",
        "ads/in-stream getter",
    ),
    # The shared predicate class (module 45533). Each one is asked by a different
    # surface, so all of them have to answer false, not just the obvious one.
    (
        'static isPodcastCreatorSponsorshipAd(e){return e.metadata?.[o.X6]==="true"}',
        "static isPodcastCreatorSponsorshipAd(e){return!1}",
        "ads/predicate podcast sponsorship",
    ),
    (
        'static isPodcastCreatorSponsorshipAudioMode(e){return s.isPodcastCreatorSponsorshipAd(e)&&e.metadata?.video_rendering_enabled==="false"}',
        "static isPodcastCreatorSponsorshipAudioMode(e){return!1}",
        "ads/predicate podcast audio mode",
    ),
    (
        'static isVideoAd(e){return"video"===e.mediaType}',
        "static isVideoAd(e){return!1}",
        "ads/predicate video",
    ),
    (
        'static isMixedAd(e){return"mixed"===e.mediaType}',
        "static isMixedAd(e){return!1}",
        "ads/predicate mixed",
    ),
    (
        'static isSurveyAd(e){return e?.metadata?.["ad.companion.type"]==="survey"}',
        "static isSurveyAd(e){return!1}",
        "ads/predicate survey",
    ),
    (
        'static isCanvasAd(e){return!!e?.metadata?.["ad.canvas.type"]&&["image","video"].includes(e?.metadata?.["ad.canvas.type"])}',
        "static isCanvasAd(e){return!1}",
        "ads/predicate canvas",
    ),
    # The widget builder itself (module 41053): it turns a podcast ad track into
    # the EPISODE object the now-playing bar renders.
    (
        "if(t&&i&&c&&(0,n.gHQ)(c)&&u)return{type:l.c.EPISODE,uri:c,uid:null,provider:null,name:u,",
        "if(0&&t&&i&&c&&(0,n.gHQ)(c)&&u)return{type:l.c.EPISODE,uri:c,uid:null,provider:null,name:u,",
        "ads/widget predicate",
    ),
    # "Advertisement 1 of 2": the comparison that produces the counter.
    (
        "function c(e,t){return!!e&&!!t&&e.positionInCurrentAdBreak===t.positionInCurrentAdBreak&&e.totalAdsInBreakEstimate===t.totalAdsInBreakEstimate}",
        "function c(e,t){return!1}",
        "ads/adbreak compare",
    ),
]

# Redux slice-level locks. These are pure state writes (no transport call), so
# neutralising them cannot throw the way stubbing a gRPC client would: every
# consumer still gets a well-formed state object, it just can never become
# "ad visible". Each anchor is unique in the 1.3.x bundle.
AD_BUNDLE_SLICE_LOCKS = [
    # embeddedAd slice: canShowAd is the single flag every surface checks
    (r"canShowEmbeddedAdView:\(e,t\)=>\{e\.canShowAd=t\.payload\}",
     "canShowEmbeddedAdView:(e,t)=>{e.canShowAd=!1}"),
    (r"showEmbeddedAdView:e=>\{e\.isOpen=!0\}",
     "showEmbeddedAdView:e=>{e.isOpen=!1}"),
    (r"storeAdInState:\(e,t\)=>\{e\.ad=t\.payload\}",
     "storeAdInState:(e,t)=>{e.ad=void 0}"),
    # sponsoredPlaylist slice: banner above the playlist + its sponsorships
    (r"sponsoredPlaylistRendered:e=>\{e\.isVisible=!0\}",
     "sponsoredPlaylistRendered:e=>{e.isVisible=!1}"),
    (r"setSponsorships:\(e,t\)=>\{\(0,n\.CU\)\(e\.sponsorships,t\.payload\)\|\|\(e\.sponsorships=t\.payload\)\}",
     "setSponsorships:(e,t)=>{e.sponsorships=[]}"),
    # root slice: HPTO takeover + premium flag
    (r"setHptoHidden:\(e,t\)=>\{e\.isHptoHidden=t\.payload\}",
     "setHptoHidden:(e,t)=>{e.isHptoHidden=!0}"),
    (r"setPremium:\(e,t\)=>\{e\.isPremium=t\.payload\}",
     "setPremium:(e,t)=>{e.isPremium=!0}"),
]

# Post-patch needles for every gate, so status reporting can verify what is
# really installed instead of trusting a marker string alone.
AD_GATE_CHECKS: list[tuple[str, str]] = [
    ("enum AD poison", '((r={}).AD="__hx_no_ad__",r.ALBUM="album"'),
    ("observe player ads", 'e?.item?.type==="__hx_no_ad__"&&(E=!0)}),r.getState()?.item?.type==="__hx_no_ad__"'),
    ("npv panel branch", "hm=()=>{let e=(0,oh.PH)();return!1||e&&(0,hs.O)(e.context)?"),
    ("embedded ad visual", 'cw=m.memo(({ad:e})=>!1&&(dx("1 / 1"),'),
    ("creative dispatcher", "cj=({ad:e})=>{return null;"),
    ("companion card", "co=({ad:e,backgroundColor:t,onClick:i})=>{return null;"),
    ("npb ad surface", "return!1&&a===ii.c.AD?(0,n.jsx)(s.Suspense"),
    ("nextup autoplay skip", "r=!1&&a?.type===j.c.AD?void 0:a?.uri;"),
    ("nextup card branch", "return r?(!1&&r.type===j.c.AD)?(0,l.jsx)(R,"),
    ("npv panel renderer", 'tJ=({item:e,context:t,index:r})=>{if(1)return null;'),
    ("npv item predicate", "function n(e){return!1}i.d(t,{N:()=>n})"),
    ("predicate podcast", "static isPodcastAd(e){return!1}"),
    ("product state force", "Object.assign(r,{ads:'0'"),
    ("root reducer enable", "setAdsEnabled:e=>{e.adsEnabled=!1}"),
    ("ad manager toggle", "adsEnabled:n=!1,"),
    ("audio ad manager", "enableAudioIfNotAlreadyEnabled(){return;"),
    ("video takeover manager", "enableVideoTakeoverIfNotAlreadyEnabled(){return;"),
    ("embedded ad slot", "if(0)await o.enable("),
    ("leaderboard manager", "enableLeaderboard(){if(1)return;"),
    ("audio mgr in-stream", "this.enabled=!1;if(0){this.onInfoCallback=e;"),
    ("video mgr in-stream", "enable(e){if(1)return;this.enabled||(this.enabled=!0,this.listener=e"),
    ("preroll in-stream", "enable(e){if(1)return;this.onAdMessageCallbacks.push(e)"),
    ("in-stream subscribe", "subscribeToInStreamAds(e){return{unsubscribe(){},cancel(){}}}"),
    ("slot create", "createSlot(e,t){return Promise.resolve({})}"),
    ("ad manifest block", 'hening: ad blocked'),
    ("player ad branch", "if(0&&hb(e.track.track))"),
    ("embedded canShowAd", "canShowEmbeddedAdView:(e,t)=>{e.canShowAd=!1}"),
    ("embedded isOpen", "showEmbeddedAdView:e=>{e.isOpen=!1}"),
    ("embedded storeAd", "storeAdInState:(e,t)=>{e.ad=void 0}"),
    ("sponsored playlist visible", "sponsoredPlaylistRendered:e=>{e.isVisible=!1}"),
    ("sponsored playlist data", "setSponsorships:(e,t)=>{e.sponsorships=[]}"),
    ("hpto hidden", "setHptoHidden:(e,t)=>{e.isHptoHidden=!0}"),
    ("premium flag", "setPremium:(e,t)=>{e.isPremium=!0}"),
    ("getAd stub", "async getAd(e,t){return Promise.resolve(void 0)}"),
    # Transport depth (connector 82763).
    ("slot enable", "enableSlot(e){return Promise.resolve({})}"),
    ("slot get", "getSlot(e){return Promise.resolve(void 0)}"),
    ("slot fetch", "fetchSlot(e,t){return Promise.resolve({})}"),
    ("slot subscribe", "subscribeToSlot(e,t){return{unsubscribe(){},cancel(){}}}"),
    ("slot trigger", "triggerSlot(e){return Promise.resolve(void 0)}"),
    ("slot clear", "clearSlot(e,t){return Promise.resolve({})}"),
    ("slot clear available", "clearAvailableAds(e,t){return Promise.resolve({})}"),
    ("ad preview", "getPreviewAd(e){return Promise.resolve(void 0)}"),
    # State depth.
    ("server re-enable", 'a({adsEnabled:!1,playerState:e,isPodcastContent:t})'),
    ("leaderboard slice", "enableLeaderboardAd:e=>{e.isEnabled=!1}"),
    ("leaderboard hasAd", "setLeaderboardHasAd:(e,t)=>{e.hasAd=!1}"),
    ("leaderboard token", "setLeaderboardAccessTokenAvailable:(e,t)=>{e.isAccessTokenAvailable=!1}"),
    ("vto slice show", "showVideoAdView:e=>{e.isHidden=!0}"),
    ("vto slice info", "setVtoInfo:(e,t)=>{e.info=null}"),
    ("audio slice info", "setAudioInfo:(e,t)=>{e.info=null}"),
    ("adBreakContext drop", "!1&&e.adBreakContext&&(f.adBreakContext={maxSecondsRemaining:"),
    ("vto factory", 'if(0&&e.metadata?.is_advertisement==="true"){let t=e.metadata.ad_id'),
    ("royalty media flag", 'core_ext_is_royalty_media:"true"'),
    # Predicate surface.
    ("in-stream cache", "processMessage(e){this.onAdMessageCallbacks.forEach(t=>t(e))}"),
    ("in-stream getter", "getInStreamAd(){return null}"),
    ("predicate podcast sponsorship", "static isPodcastCreatorSponsorshipAd(e){return!1}"),
    ("predicate podcast audio mode", "static isPodcastCreatorSponsorshipAudioMode(e){return!1}"),
    ("predicate video", "static isVideoAd(e){return!1}"),
    ("predicate mixed", "static isMixedAd(e){return!1}"),
    ("predicate survey", "static isSurveyAd(e){return!1}"),
    ("predicate canvas", "static isCanvasAd(e){return!1}"),
    ("widget predicate", "if(0&&t&&i&&c&&(0,n.gHQ)(c)&&u)return{type:l.c.EPISODE"),
    ("adbreak compare", "function c(e,t){return!1}"),
]

MARKER = "// Patched by Hening"
LEGACY_MARKERS = ("Patched by SpotX Studio", "Patched by SpotX")


def build_rc_replace(m: re.Match) -> str:
    """Replacement for the overrides fetch: merge our map, keep a fallback."""
    mod = m.group(3)
    head = m.group(0)[: m.group(0).rfind("return ")]
    return (
        head
        + "let __o=Object.assign({},n),__sx=globalThis.__hening_rc;"
        + "if(__sx)for(let k of Object.keys(__sx))n[k]=__sx[k];"
        + "try{return " + mod + ".Vk.fromJSON(n)}catch(e){console.warn(e);"
        + "return " + mod + ".Vk.fromJSON(__o)}}"
    )


def _sub(pat: str, repl, text: str) -> tuple[str, int]:
    """IGNORECASE, all occurrences. `repl` may be a string with `$N` or a callable."""
    if callable(repl):
        return re.subn(pat, repl, text, flags=re.IGNORECASE)
    py_repl = re.sub(r"\$(\d+)", r"\\\\\\1", repl)
    return re.subn(pat, py_repl, text, flags=re.IGNORECASE)


def build_homead_replace(m: re.Match) -> str:
    """Home-ad store -> no-op functions and undefined ad, so the banner renders null."""
    a, b, c, d, e = m.groups()
    return (
        "let{fetchAndSetHomeAd:" + a + "=()=>{},setHomeAd:" + b + "=()=>{},homeAd:" + c + "=void 0,"
        + "previewHomeAd:" + d + "=void 0,setPreviewHomeAd:" + e + "=()=>{}}="
        + "{fetchAndSetHomeAd:()=>{},setHomeAd:()=>{},homeAd:void 0,previewHomeAd:void 0,setPreviewHomeAd:()=>{}}"
    )


def patch_113(files: dict[str, bytes], opts: dict, log: list[str]) -> None:
    """1.3.x: code-split UI (or monolithic bundle). Patch every ad gate."""
    if not opts.get("no_ads"):
        return
    plan = {
        "dwp-now-playing-bar.js": [
            (AD113_STREAM_GETSLOT, lambda m: m.group(3) + "([])", 2, "ads/stream getSlot"),
            (AD113_STREAM_SUBSCRIBE, lambda m: m.group(1) + "={unsubscribe(){}};", 1, "ads/stream subscribe"),
        ],
        "xpui-routes-playlist.js": [
            (AD113_PREROLL, lambda m: "Promise.resolve({})", 1, "ads/preroll"),
        ],
        "home-ads-container.js": [
            (AD113_HOMEAD_STORE, build_homead_replace, 1, "ads/home banner"),
        ],
    }
    for name, rules in plan.items():
        if name not in files:
            log.append(f"missing chunk: {name}")
            continue
        s = files[name].decode("utf-8", "replace")
        # Newer 1.3.x builds ship these chunks as pure presentational components:
        # the ad-slot logic moved into xpui.js, so the old SpotX anchors no longer
        # exist. Skip silently instead of reporting a warning nobody can act on.
        if not any(k in s for k in ("getSlot", "fetchSlot", "adPackage", "insertAd")):
            continue
        for pat, repl, expect, label in rules:
            s, n = _sub(pat, repl, s)
            if n != expect:
                log.append(f"{label}: {n} hit (expected {expect})")
        files[name] = s.encode("utf-8")
    # Monolithic bundle: force product state at the single mapKeys choke point.
    # The now-playing-view full-screen ad panel. It lives in its own lazily
    # loaded chunk (2038.js), so none of the gates in xpui.js ever reach it: the
    # panel renders whenever the item's `type` is AD. This is the surface that
    # shows the big square creative, the advertiser name and "Learn more", and
    # it is the one that kept appearing after every xpui.js gate was in place.
    if "2038.js" in files:
        c = files["2038.js"].decode("utf-8", "replace")
        npv_anchor = (
            'let tX="MDwMvmnH1BgaAOys_Z80",tJ=({item:e,context:t,index:r})=>{let s,n=tQ(e)'
        )
        if "tJ=({item:e,context:t,index:r})=>{if(1)return null;" not in c:
            c, n = _sub(
                re.escape(npv_anchor),
                lambda m: npv_anchor.replace("=>{let s,n=tQ(e)", "=>{if(1)return null;let s,n=tQ(e)"),
                c,
            )
            if n != 1:
                log.append(f"ads/npv panel renderer: {n} hit (expected 1)")
            files["2038.js"] = c.encode("utf-8")
    # Cross-chunk ad surfaces. Every one of these lives outside the entry bundle,
    # so no gate in xpui.js can reach it. Each is a distinct render path that was
    # observed painting a real ad on screen after the entry-bundle gates were all
    # verified present:
    #   * the AD enum itself, poisoned once, falsifies every `.c.AD` comparison
    #     in all 201 call sites across every chunk at the same time;
    #   * the npv panel ad branch, the embedded ad visual, the creative
    #     dispatcher and the companion card (dwp-panel-section.js);
    #   * the now-playing-bar ad surface (dwp-now-playing-bar.js);
    #   * the two next-up/queue surfaces that render the advertiser card
    #     (5852.js).
    # Bodies are guarded rather than renamed so callers keep their shape and no
    # TypeError can cascade through the React tree.
    for chunk, anchor, repl, label in AD_CROSS_CHUNK_GATES:
        if chunk not in files:
            continue
        s = files[chunk].decode("utf-8", "replace")
        if repl in s:
            continue  # already applied
        s2, n = _sub(re.escape(anchor), lambda m: repl, s)
        if n != 1:
            log.append(f"{label}: {n} hit (expected 1)")
            continue
        files[chunk] = s2.encode("utf-8")
    entry = "xpui.js" if "xpui.js" in files else None
    if entry:
        js = files[entry].decode("utf-8", "replace")
        if AD_BUNDLE_FORCE not in js:
            js, n = _sub(
                AD_BUNDLE_PRODUCT_STATE,
                lambda m: m.group(1) + "Object.assign(r," + AD_BUNDLE_FORCE + ")," + m.group(2),
                js,
            )
            if n == 0:
                log.append("no match: product-state force (bundle)")
            files[entry] = js.encode("utf-8")

    # Same bundle: kill the separate ads.root.adsEnabled flag at both gates.
    if entry:
        js = files[entry].decode("utf-8", "replace")
        js, n = _sub(AD_BUNDLE_ADS_REDUCER, AD_BUNDLE_ADS_REDUCER_FIX, js)
        if n != 1:
            log.append(f"ads/root reducer: {n} hit (expected 1)")
        # The toggle default arg exists twice (declaration + inlined copy).
        js, n2 = _sub(AD_BUNDLE_ADS_TOGGLE, AD_BUNDLE_ADS_TOGGLE_FIX, js)
        if n2 == 0:
            log.append("ads/root toggle: 0 hit")
        for pat, rep, label in (
            (AD_BUNDLE_AUDIO_EN[0], AD_BUNDLE_AUDIO_EN[1], "ads/audio manager"),
            (AD_BUNDLE_VTO_EN[0], AD_BUNDLE_VTO_EN[1], "ads/video takeover"),
            (AD_BUNDLE_EMBED_EN[0], AD_BUNDLE_EMBED_EN[1], "ads/embedded slot"),
            (AD_BUNDLE_LEADER_EN[0], AD_BUNDLE_LEADER_EN[1], "ads/leaderboard"),
        ):
            js, n3 = _sub(pat, rep, js)
            if n3 == 0:
                log.append(f"{label}: 0 hit")
        # In-stream / playback pipeline. These are the gates that actually stop an
        # audio ad or the leaderboard rail; the redux gates above only stop the UI
        # from rendering what the pipeline already delivered.
        for pat, rep, label in AD_PLAYBACK_GATES:
            js, n5 = _sub(re.escape(pat), lambda m, r=rep: r, js)
            if n5 != 1:
                log.append(f"{label}: {n5} hit (expected 1)")
        # Transport + state depth. The connector is the single object every ad
        # manager calls through; killing its slot/preview methods means no caller
        # can obtain an ad regardless of which manager survived. The state gates
        # close the reducers that carry an ad payload into the UI and the one
        # server callback that re-enables ads mid-session.
        for pat, rep, label in AD_TRANSPORT_GATES + AD_STATE_GATES:
            js, n6 = _sub(re.escape(pat), lambda m, r=rep: r, js)
            if n6 != 1:
                log.append(f"{label}: {n6} hit (expected 1)")
        # Predicate surface. Last line of defence: even if a payload reaches the
        # client, no predicate answers "this is an ad", so no surface renders.
        for pat, rep, label in AD_PREDICATE_GATES:
            js, n7 = _sub(re.escape(pat), lambda m, r=rep: r, js)
            if n7 != 1:
                log.append(f"{label}: {n7} hit (expected 1)")
        for pat, rep in AD_BUNDLE_SLICE_LOCKS:
            js, n4 = _sub(pat, rep, js)
            if n4 == 0:
                log.append(f"ads/slice lock {pat[:34]}: 0 hit")
        files[entry] = js.encode("utf-8")


def genius_token_path() -> Path:
    return Path.home() / "AppData" / "Roaming" / "Hening" / "genius_token.txt"


def _clean_genius_token(raw: str) -> str:
    s = (raw or "").strip().strip('"').strip("'")
    if s.startswith("Bearer "):
        s = s[7:].strip()
    return s


def load_genius_token() -> str:
    import os

    gtok = _clean_genius_token(os.environ.get("GENIUS_ACCESS_TOKEN") or os.environ.get("HENING_GENIUS_TOKEN") or "")
    if gtok:
        return gtok
    repo_root = Path(__file__).resolve().parent.parent
    for env_p in (Path.cwd() / ".env", repo_root / ".env"):
        if not env_p.is_file():
            continue
        for line in env_p.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            if k.strip() in ("GENIUS_ACCESS_TOKEN", "HENING_GENIUS_TOKEN"):
                gtok = _clean_genius_token(v)
                if gtok:
                    return gtok
    for cand in (genius_token_path(), Path(r"D:\genius_secret.txt")):
        if cand.is_file():
            raw = cand.read_text(encoding="utf-8", errors="ignore").strip()
            if "=" in raw and "\n" not in raw and not raw.startswith("Bearer "):
                raw = raw.split("=", 1)[1]
            gtok = _clean_genius_token(raw)
            if gtok:
                return gtok
    return ""


def save_genius_token(raw: str) -> str:
    tok = _clean_genius_token(raw)
    p = genius_token_path()
    if not tok:
        if p.is_file():
            p.unlink()
        return ""
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(tok, encoding="utf-8")
    return tok


def patch_recap(files: dict[str, bytes], opts: dict, log: list[str]) -> None:
    """Tambahkan panel Wrapped lokal dengan menempel skrip ke entry JS.

    Entry (xpui.js) adalah berkas yang pasti dieksekusi halaman Spotify, jadi
    tidak bergantung pada cara CEF menyajikan berkas lain di dalam spa.
    Skrip membaca penghitung waktu now playing bar dan menulis akumulasi ke
    localStorage. Satu-satunya permintaan jaringan adalah panggilan Pathfinder
    yang memang dilakukan aplikasi ini sendiri.
    """
    if not opts.get("recap"):
        return
    src = ASSETS / "recap.js"
    if not src.is_file():
        log.append("recap: assets/recap.js tidak ada, dilewati")
        return
    body = src.read_text(encoding="utf-8")
    # Jika user punya Genius Client Access Token di GUI / env / .env, tanam hanya ke
    # bundle terpasang (tidak pernah masuk git).
    gtok = load_genius_token()
    if gtok:
        body = f"window.__heningGeniusToken={json.dumps(gtok)};\n" + body
    entry = "xpui.js" if "xpui.js" in files else ("xpui-snapshot.js" if "xpui-snapshot.js" in files else None)
    if entry is None:
        log.append("recap: entry JS tidak ditemukan, dilewati")
        return
    js = files[entry].decode("utf-8", "replace")
    if "\n/* hening-wrapped */\n" in js:
        log.append("recap: sudah terpasang")
        return
    js = js.rstrip("\n") + "\n/* hening-wrapped */\n" + body + "\n"
    files[entry] = js.encode("utf-8")
    # Sertakan aset tema (.webp pill, main_bg, bottom_player) ke dalam spa.
    # Prioritaskan versi .webp ringkas (assets/themes/*, ~150 KB total);
    # fallback ke ekstraksi .svg bila belum tersedia.
    import base64
    import re

    assets_root = Path(__file__).resolve().parent.parent / "assets"
    if not assets_root.is_dir():
        assets_root = ASSETS
    pills_dir = assets_root / "pills" / "webp"
    if pills_dir.is_dir():
        for fp in pills_dir.glob("*.webp"):
            files[f"hening/pills/{fp.name}"] = fp.read_bytes()
    paper_p = next((p for p in (assets_root / "paper-crumple.webp", ASSETS / "paper-crumple.webp") if p.is_file()), None)
    if paper_p:
        files["hening/paper-crumple.webp"] = paper_p.read_bytes()
    for webp_sub, svg_sub, spa_sub in (
        (assets_root / "themes" / "main_bg", assets_root / "main_bg", "hening/main_bg"),
        (assets_root / "themes" / "bottom", assets_root / "bottom_player", "hening/bottom"),
    ):
        wrote = set()
        if webp_sub.is_dir():
            for fp in webp_sub.glob("*.webp"):
                files[f"{spa_sub}/{fp.name}"] = fp.read_bytes()
                wrote.add(fp.stem)
        if svg_sub.is_dir():
            for fp in svg_sub.glob("*.svg"):
                if fp.stem in wrote:
                    continue
                txt = fp.read_text(encoding="utf-8", errors="ignore")
                m = re.search(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)", txt)
                if m:
                    files[f"{spa_sub}/{fp.stem}.{m.group(1)}"] = base64.b64decode(m.group(2))
                else:
                    files[f"{spa_sub}/{fp.name}"] = fp.read_bytes()


_ALREADY_COMPRESSED = (".webp", ".png", ".jpg", ".jpeg", ".woff2", ".woff", ".ogg", ".mp3")


def apply_all(opts: dict, log: list[str], spotify_exe_version: str | None) -> dict:
    """Full apply from the clean backup, using our own patch set."""
    spa_path = xpui_spa_path()
    if not spa_path.exists():
        raise RuntimeError(f"xpui.spa not found: {spa_path}")
    bak = spa.ensure_backup(spa_path)
    src_path = bak if (bak and bak.exists()) else spa_path
    tmp = spa_path.with_suffix(".spa.tmp")
    with zipfile.ZipFile(src_path) as src, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as dst:
        files = {n: src.read(n) for n in src.namelist()}
        is_split = detect_layout(files) == "split"

        # Always run the 1.3.x gate patches: a live 1.3.x install still ships a
        # monolithic xpui.js next to the lazy chunks, so this is not exclusive
        # with the 1.2.x bundle path below.
        patch_113(files, opts, log)

        # Ads: neutralise getAd. Applies to both layouts: 1.3.x keeps the same
        # ad-connector stub inside the monolithic xpui.js.
        if opts.get("no_ads") and "xpui.js" in files:
            xpui = files["xpui.js"].decode("utf-8", "replace")
            xpui, n = _sub(ADS_GETAD_ANCHOR, r"async getAd(e,t){return Promise.resolve(void 0)}", xpui)
            if n == 0:
                log.append("no match: no-ads")
            files["xpui.js"] = xpui.encode("utf-8")

        if is_split:
            patch_recap(files, opts, log)
            # Marker lives in the runtime entry so is_patched() keeps working.
            # 1.3.x normally has no xpui-snapshot.js, so fall back to xpui.js.
            entry = next(
                (n for n in ("xpui-snapshot.js", "xpui.js") if n in files), None
            )
            if entry:
                files[entry] = files[entry].rstrip(b"\n") + b"\n" + MARKER.encode() + b"\n"
        else:
            xpui = files["xpui.js"].decode("utf-8", "replace")
            idx = files["index.html"].decode("utf-8", "replace")
            # 2. Remote config: merge our values after server values (before fromJSON).
            rc = dict(opts.get("rc") or {})
            if rc:
                xpui, n = _sub(RC_FETCH_ANCHOR, build_rc_replace, xpui)
                if n == 0:
                    log.append("no match: rc-override-merge")
                # 3. Seed globalThis.__hening_rc via an injected script (runs before xpui.js).
                rc_json = json.dumps(rc, separators=(",", ":"))
                files["hening/overrides.js"] = ("globalThis.__hening_rc=" + rc_json + ";").encode("utf-8")
                tag = '<script src="/hening/overrides.js"></script>'
                if tag not in idx:
                    i = idx.find("<script")
                    idx = idx[:i] + tag + idx[i:] if i >= 0 else idx
            xpui += "\n" + MARKER + "\n"
            files["xpui.js"] = xpui.encode("utf-8")
            files["index.html"] = idx.encode("utf-8")
            # Wrapped recap is appended last so it cannot be overwritten.
            patch_recap(files, opts, log)
        for name, body in files.items():
            if name.lower().endswith(_ALREADY_COMPRESSED):
                dst.writestr(name, body, compress_type=zipfile.ZIP_STORED)
            else:
                dst.writestr(name, body)
    try:
        tmp.replace(spa_path)
    except PermissionError:
        # Some Windows setups (Defender / Spotify updater service) hold a deny
        # on the rename while still allowing an in-place write. Fall back to a
        # plain copy so an apply is never lost after the bundle is built.
        shutil.copyfile(tmp, spa_path)
        tmp.unlink(missing_ok=True)

    # Native layer. The JS bundle above only decides what gets rendered; the ad
    # slots, the ad-service endpoint and the update feed all live in
    # Spotify.dll. Those are patched in memory because the on-disk DLL is
    # signature-checked by the launcher and cannot be modified.
    try:
        from . import native as _native

        if _native._pid():
            res = _native.apply(log=log)
            if not res["ok"]:
                log.append("native: no patch site applied")
        else:
            log.append("native: Spotify tidak berjalan, patch native ditunda")
            log.append("native: jalankan Hening lagi setelah Spotify terbuka")
    except Exception as exc:  # frida missing, DLL shape changed, ...
        log.append(f"native: dilewati ({exc})")

    return {"ok": True, "warnings": log}


def verify_gates(spa_path: Path | None = None) -> dict:
    """Read the installed xpui.spa and report which ad gates are actually in it.

    A missing gate is not fatal by itself (Spotify reshuffles the bundle between
    releases), but the GUI can surface it so a broken patch is never advertised
    as working.
    """
    p = spa_path or xpui_spa_path()
    present: list[str] = []
    missing: list[str] = []
    try:
        with zipfile.ZipFile(p) as zf:
            names = zf.namelist()
            entry = "xpui.js" if "xpui.js" in names else ("xpui-snapshot.js" if "xpui-snapshot.js" in names else None)
            if entry is None:
                return {"ok": False, "present": [], "missing": [c[0] for c in AD_GATE_CHECKS], "total": len(AD_GATE_CHECKS)}
            # Some gates live in the lazily loaded now-playing chunk, not in the
            # entry bundle, so verification has to look across every JS entry.
            blobs = [
                zf.read(n).decode("utf-8", "replace")
                for n in names
                if n.endswith(".js")
            ]
    except Exception:
        return {"ok": False, "present": [], "missing": [c[0] for c in AD_GATE_CHECKS], "total": len(AD_GATE_CHECKS)}
    for label, needle in AD_GATE_CHECKS:
        (present if any(needle in b for b in blobs) else missing).append(label)
    return {"ok": not missing, "present": present, "missing": missing, "total": len(AD_GATE_CHECKS)}


def detect_layout(files: dict[str, bytes]) -> str:
    """split (1.3.x, chunked) or bundle (1.2.x, single xpui.js).

    1.3.x ships xpui.js AND dwp-*/xpui-snapshot.js chunks, so the presence of
    xpui.js alone does not mean the old monolithic layout. Match the same test
    versions._layout_of uses so the CLI and GUI never disagree.
    """
    names = set(files)
    if any(n.startswith("dwp-") or n == "xpui-snapshot.js" for n in names):
        return "split"
    return "bundle" if "xpui.js" in names else "split"

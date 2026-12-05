// ==UserScript==
// @name         Hồ Đào Chess
// @namespace    hutao-chessonlybot
// @version      7.5
// @match        https://www.chess.com/play/computer
// @match        https://www.chess.com/play/computer/*
// @match        https://www.chess.com/play/computer?*
// @match        https://chess.com/play/computer*
// @run-at       document-idle
// @sandbox      JavaScript
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_openInTab
// @updateURL    https://raw.githubusercontent.com/nguyenlongco102-design/hu-tao-chess/main/ho-dao-chess.user.js
// @downloadURL  https://raw.githubusercontent.com/nguyenlongco102-design/hu-tao-chess/main/ho-dao-chess.user.js
// @connect      cdnjs.cloudflare.com
// @connect      cdn.jsdelivr.net
// @connect      *
// ==/UserScript==

(function () {
  "use strict";

  var SF10 = "https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js";
  var SF16_JS = "https://cdn.jsdelivr.net/npm/stockfish@16.0.0/src/stockfish-nnue-16-single.js";
  var SF16_WASM = "https://cdn.jsdelivr.net/npm/stockfish@16.0.0/src/stockfish-nnue-16-single.wasm";
  var SF19_JS = "https://github.com/nmrugg/stockfish.js/releases/download/v19.0.1/stockfish-19-lite-single.js";
  var SF19_WASM = "https://github.com/nmrugg/stockfish.js/releases/download/v19.0.1/stockfish-19-lite-single.wasm";
  var ENG = {
    sf10: { label: "Stockfish 10 (nhẹ / ổn định)", short: "SF10", js: SF10, wasm: null, fb: null, eloMin: 800, eloMax: 2800 },
    sf16: { label: "Stockfish 16 NNUE (mạnh)", short: "SF16 NNUE", js: SF16_JS, wasm: SF16_WASM, fb: "sf10", eloMin: 1320, eloMax: 3190 },
    sf19: { label: "Stockfish 19 (lite, mới nhất)", short: "SF19", js: SF19_JS, wasm: SF19_WASM, fb: "sf16", eloMin: 1320, eloMax: 3190 }
  };
  // "Cực hạn": bản Stockfish mới nhất (bản đầy đủ) tải về và lưu trong IndexedDB của trình duyệt
  ENG.max = { label: "Cực hạn (chưa tải)", short: "Cực hạn", js: null, wasm: null, fb: "sf19", eloMin: 1320, eloMax: 3190 };
  var maxMeta = null;
  try { maxMeta = JSON.parse(localStorage.getItem("hts_max_meta")); } catch (e) { maxMeta = null; }
  if (maxMeta && maxMeta.ver) { ENG.max.label = "Stockfish " + maxMeta.ver; ENG.max.short = "Stockfish " + maxMeta.ver; }
  else maxMeta = null;
  var ENG_ORDER = ["sf10", "sf16", "sf19"];
  function engOrder() { return maxMeta ? ENG_ORDER.concat(["max"]) : ENG_ORDER; }
  function idbOpen(cb) {
    try {
      var r = indexedDB.open("hts_engine", 1);
      r.onupgradeneeded = function () { r.result.createObjectStore("f"); };
      r.onsuccess = function () { cb(null, r.result); };
      r.onerror = function () { cb(r.error || new Error("IndexedDB lỗi")); };
    } catch (e) { cb(e); }
  }
  function idbGet(key, cb) {
    idbOpen(function (err, db) {
      if (err) return cb(err);
      var q = db.transaction("f", "readonly").objectStore("f").get(key);
      q.onsuccess = function () { cb(null, q.result); };
      q.onerror = function () { cb(q.error || new Error("đọc lỗi")); };
    });
  }
  function idbPut(key, val, cb) {
    idbOpen(function (err, db) {
      if (err) return cb(err);
      try {
        var tx = db.transaction("f", "readwrite");
        tx.objectStore("f").put(val, key);
        tx.oncomplete = function () { cb(null); };
        tx.onerror = tx.onabort = function () { cb(tx.error || new Error("không lưu được (hết dung lượng?)")); };
      } catch (e) { cb(e); }
    });
  }
  var START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
  var ELO_FLOOR = 250;   // Elo thấp nhất kéo được; dưới mức engine hỗ trợ thì bot tự đi yếu thêm (xem weakFrac)
  var THREAT_MIN = 120; // đe doạ chỉ hiện khi địch lợi >= 1.2 điểm, có chiếu hết, hoặc ăn quân lớn

  // ---------- Cài đặt ----------
  var KEY = "hts_cfg_v5";
  var DEF = {
    paused: false, mode: "auto", engine: "sf16",
    smart: false, elo: 1600, revMs: 300, gMax: 10,
    think: 3000, depth: 0, threatMs: 500,
    delayMin: 0, delayMax: 0, humanClick: false, delayOn: false,
    mistakeMax: 0, streakOn: false, streakMinOn: false, streakMin: 2, streakMaxOn: false, streakMax: 5, streakGoal: 0, winStreak: 0, sabo: "", oppCache: {}, smartPerPawn: 150,
    showBest: true, showThreat: true, showThink: true, showEval: true,
    autoBot: false, bgUrl: "", dim: 55, skipOn: true, skipMs: 5000,
    px: null, py: null, pw: null, ph: null,
    fx: null, fy: null, sx: null, sy: null, sw: null, sh: null,
    autoProbe: true, clickOn: true, clickList: [],
    anim: true, animSpeed: 100, sound: false, hotkeys: true, autoQueen: true,
    mfxOn: true, mfxDur: "med",
    secOpen: {},
    autoUpd: true, lastUpdChk: 0
  };
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { saved = {}; }
  if (saved && saved.mode === "hint") saved.mode = "study";
  var cfg = {};
  Object.keys(DEF).forEach(function (k) { cfg[k] = (k in saved) ? saved[k] : DEF[k]; });
  // bản cũ chưa có công tắc độ trễ: đang có độ trễ thì coi như đã bật
  if (!("delayOn" in saved)) cfg.delayOn = (+cfg.delayMax > 0);
  if (!cfg.oppCache || typeof cfg.oppCache !== "object") cfg.oppCache = {};
  // bản cũ: "Phá chuỗi thắng sau N ván" -> chuyển thành chuỗi thắng tối đa = N
  if (saved && +saved.streakBreak > 0 && !("streakMaxOn" in saved)) { cfg.streakMaxOn = true; cfg.streakMax = +saved.streakBreak; }
  // bản cũ chưa có công tắc tổng: đang bật thanh nào thì coi như đã bật kiểm soát
  if (!("streakOn" in saved)) cfg.streakOn = !!(cfg.streakMinOn || cfg.streakMaxOn);
  ["mistakeMax"].forEach(function (k) {
    var v = Math.round(+cfg[k]); cfg[k] = isFinite(v) ? Math.max(0, Math.min(10, v)) : 0;
  });
  [["streakMin", 2], ["streakMax", 5]].forEach(function (a) {
    var v = Math.round(+cfg[a[0]]); cfg[a[0]] = isFinite(v) ? Math.max(1, Math.min(20, v)) : a[1];
  });
  cfg.streakGoal = Math.max(0, Math.round(+cfg.streakGoal) || 0);
  cfg.winStreak = Math.max(0, Math.round(+cfg.winStreak) || 0);
  cfg.smartPerPawn = isFinite(+cfg.smartPerPawn) ? Math.max(0, Math.min(500, +cfg.smartPerPawn)) : 150;
  if (cfg.sabo !== "lose" && cfg.sabo !== "draw") cfg.sabo = "";
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} }

  // ---------- CSS ----------
  var CSS = [
    ".hts-root{position:fixed;right:12px;bottom:90px;z-index:2147483000;}",
    ".hts-fab{position:relative;width:54px;height:54px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#7a1d28,#2a070c 70%);border:2px solid #d9a441;box-shadow:0 0 0 3px #3a0b10,0 4px 14px #000b;touch-action:none;user-select:none;-webkit-tap-highlight-color:transparent;display:flex;align-items:center;justify-content:center;filter:grayscale(0) brightness(1);transition:filter .6s ease,border-color .5s ease,opacity .35s ease,scale .32s cubic-bezier(.34,1.56,.64,1)}",
    ".hts-fab:hover{scale:1.05}",
    ".hts-fab.lift{scale:1.12}",
    ".hts-fab.press{scale:.9;transition:filter .6s ease,border-color .5s ease,scale .12s ease-out}",
    ".hts-fab.st-clean{opacity:.58;border-color:#78c8ff}",
    ".hts-icon{width:34px;height:34px;pointer-events:none;will-change:transform}",
    ".hts-glow{position:absolute;left:-5px;top:-5px;right:-5px;bottom:-5px;border-radius:50%;pointer-events:none;opacity:0;transition:opacity .6s ease}",
    ".hts-glow::after{content:\"\";position:absolute;left:0;top:0;right:0;bottom:0;border-radius:50%}",
    ".g-idle::after{box-shadow:0 0 20px 3px #ff5a2a;animation:htsbreath 3.2s ease-in-out infinite}",
    ".g-think::after{box-shadow:0 0 24px 5px #ffb02e;animation:htsflick .6s ease-in-out infinite}",
    ".g-go::after{box-shadow:0 0 20px 4px #ffd36b;animation:htsbreath 1.5s ease-in-out infinite}",
    ".g-err::after{box-shadow:0 0 22px 5px #ff3b30;animation:htsflick .8s ease-in-out infinite}",
    ".st-idle .g-idle,.st-think .g-think,.st-go .g-go,.st-err .g-err{opacity:1}",
    ".hts-ring{position:absolute;left:-7px;top:-7px;right:-7px;bottom:-7px;border-radius:50%;pointer-events:none;opacity:0;transition:opacity .5s ease}",
    ".r-load{border:3px dashed #ff8a3d}",
    ".r-think{border:0;background:conic-gradient(from 0deg,rgba(255,90,42,0) 0%,rgba(255,90,42,.55) 45%,#ffd36b 98%,rgba(255,211,107,0) 100%);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 3px),#000 calc(100% - 2.4px));mask:radial-gradient(farthest-side,transparent calc(100% - 3px),#000 calc(100% - 2.4px))}",
    ".r-go{border:3px solid #ffd36b;animation:htspulse 1.3s ease-in-out infinite}",
    ".r-go::after{content:\"\";position:absolute;left:-3px;top:-3px;right:-3px;bottom:-3px;border-radius:50%;border:2px solid #ffd36b;animation:htsripple 1.3s ease-out infinite}",
    ".st-load .r-load,.st-think .r-think,.st-go .r-go{opacity:1}",
    ".hts-wave{position:absolute;left:-5px;top:-5px;right:-5px;bottom:-5px;border-radius:50%;border:2px solid #ff7043;box-shadow:0 0 10px #ff704388;opacity:0;pointer-events:none}",
    ".hts-badge{position:absolute;top:-6px;right:-6px;width:22px;height:22px;box-sizing:border-box;border-radius:50%;display:flex;align-items:center;justify-content:center;pointer-events:none;background:radial-gradient(circle at 35% 28%,#ffe08a,#ff9a1f 58%,#e0561c);border:2px solid #fff1d6;box-shadow:0 0 0 2px #3a0b10,0 2px 8px #000a,0 0 12px #ff9a2e88;opacity:0;visibility:hidden;transform:scale(0) rotate(-60deg);transition:transform .28s cubic-bezier(.6,0,.8,.3),opacity .22s ease .04s,visibility 0s linear .3s}",
    ".warn .hts-badge,.st-err .hts-badge{opacity:1;visibility:visible;transform:scale(1) rotate(0deg);transition:transform .62s cubic-bezier(.34,1.75,.5,1),opacity .12s ease,visibility 0s}",
    ".hts-badge::before{content:\"\";position:absolute;left:0;top:0;right:0;bottom:0;border-radius:50%;background:radial-gradient(circle at 35% 28%,#ff9d92,#f0433a 58%,#b3201a);opacity:0;transition:opacity .4s ease}",
    ".st-err .hts-badge::before{opacity:1}",
    ".hts-bang{position:relative;z-index:1;width:13px;height:13px;overflow:visible;filter:drop-shadow(0 .6px .4px rgba(110,25,0,.55))}",
    ".hts-bar,.hts-dot{fill:#fff;transform-box:fill-box}",
    ".hts-bar{transform-origin:50% 0}",
    ".hts-dot{transform-origin:50% 50%}",
    ".hts-bring{position:absolute;left:-2px;top:-2px;right:-2px;bottom:-2px;border-radius:50%;border:2px solid #ffb02e;opacity:0;pointer-events:none}",
    ".st-err .hts-bring{border-color:#ff5a4f}",
    ".warn .hts-bang,.st-err .hts-bang{animation:htsbang 1.9s cubic-bezier(.36,0,.2,1) .55s infinite}",
    ".warn .hts-bar,.st-err .hts-bar{animation:htsbar 1.9s ease-in-out .55s infinite}",
    ".warn .hts-dot,.st-err .hts-dot{animation:htsdot 1.9s ease-in-out .58s infinite}",
    ".warn .hts-bring,.st-err .hts-bring{animation:htsbring 1.9s cubic-bezier(.2,.6,.3,1) .55s infinite}",
    ".st-pause{filter:grayscale(1) brightness(.65)}",
    ".st-err{border-color:#ff3b30}",
    "@keyframes htsbreath{0%,100%{opacity:.35;transform:scale(.97)}50%{opacity:1;transform:scale(1.03)}}",
    "@keyframes htsflick{0%,100%{opacity:.55;transform:scale(.98)}50%{opacity:1;transform:scale(1.05)}}",
    "@keyframes htspulse{0%,100%{transform:scale(.96)}50%{transform:scale(1.07)}}",
    "@keyframes htsripple{0%{transform:scale(1);opacity:.6}100%{transform:scale(1.4);opacity:0}}",
    "@keyframes htsbang{0%,32%,100%{transform:rotate(0) scale(1)}5%{transform:rotate(-16deg) scale(1.22)}11%{transform:rotate(14deg) scale(1.22)}17%{transform:rotate(-9deg) scale(1.14)}23%{transform:rotate(5deg) scale(1.06)}28%{transform:rotate(-2deg) scale(1.02)}}",
    "@keyframes htsbar{0%,32%,100%{transform:scaleY(1)}6%{transform:scaleY(1.14)}13%{transform:scaleY(.94)}20%{transform:scaleY(1.06)}27%{transform:scaleY(1)}}",
    "@keyframes htsdot{0%,32%,100%{transform:translateY(0) scale(1)}5%{transform:translateY(-1.5px) scale(1.15)}11%{transform:translateY(0) scale(.9)}16%{transform:translateY(-.8px) scale(1.08)}21%{transform:translateY(0) scale(1)}}",
    "@keyframes htsbring{0%{transform:scale(1);opacity:.85}40%,100%{transform:scale(2.2);opacity:0}}",
    ".hts-panel{position:fixed;right:10px;bottom:160px;z-index:2147483000;width:min(310px,calc(100vw - 20px));max-height:64vh;display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;padding:12px;border-radius:14px;color:#f6e7d0;font:13px sans-serif;background:linear-gradient(160deg,#2e0a10,#120607);border:1.5px solid #d9a441;box-shadow:0 0 0 3px #4a1017,0 8px 28px #000a,0 0 18px #ff5a2a44}",
    ".hts-title{font:700 17px serif;color:#ffd36b;letter-spacing:1px}",
    ".hts-sub{font-size:11px;color:#f4a6c0;margin-bottom:2px}",
    ".hts-quote{font-size:11px;color:#c9a99a;font-style:italic;margin:2px 0 4px}",
    ".hts-div{height:1px;background:linear-gradient(90deg,transparent,#d9a441,transparent);margin:7px 0}",
    ".hts-status{color:#7dff9b;font:12px/16px monospace;height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".hts-eval{color:#ffb86b;font:12px/16px monospace;height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:2px 0}",
    ".hts-btn{display:block;width:100%;margin:3px 0;padding:8px 10px;border-radius:8px;border:1px solid #d9a44188;background:linear-gradient(#5a1620,#3a0d14);color:#ffe9c7;font:13px sans-serif;cursor:pointer}",
    ".hts-btn.on{background:linear-gradient(#e0b04c,#a8741c);color:#2a0a0e;font-weight:600}",
    ".hts-go{background:linear-gradient(#ff7a3d,#c0391b);color:#fff;font-weight:600}",
    ".hts-row{display:flex;gap:4px}",
    ".hts-row .hts-btn{margin:3px 0;padding:8px 3px;font-size:11.5px;line-height:1.2}",
    ".hts-sec summary{cursor:pointer;padding:7px 2px;color:#ffd36b;font-weight:600}",
    ".hts-panel input[type=range]{width:100%;accent-color:#d9a441}",
    ".hts-lab{font-size:12px;margin-top:6px}",
    ".hts-input{width:100%;box-sizing:border-box;background:#1b0a0d;border:1px solid #d9a44166;color:#fff;border-radius:6px;padding:7px;font-size:12px}",
    ".hts-probe{white-space:pre-wrap;font:11px monospace;color:#ffb199;max-height:90px;overflow:auto;margin:4px 0}",
    ".hts-legend{font-size:11px;line-height:1.5;color:#e9d3bd}",
    ".hts-streakbox{margin:3px 0 6px;padding:6px 8px;border-radius:10px;border:1px solid #d9a44166;background:#2a0a0e88}",
    ".hts-vxrow{display:flex;align-items:flex-end;gap:6px}",
    ".hts-vxrow>div:first-child{flex:1;min-width:0}",
    ".hts-vx{font-size:18px}",
    ".hts-vx.on{color:#8fe08f;border-color:#6fbf6f99}",
    ".hts-vx.off{color:#ff8a8a;border-color:#d9626299}",
    ".hts-head{display:flex;align-items:flex-start;gap:8px;cursor:move;touch-action:none;user-select:none;margin-bottom:2px}",
    ".hts-btnlist{max-height:190px;overflow-y:auto;margin:4px 0}",
    ".hts-btnlist .hts-btn{text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;padding:6px 8px}",
    ".hts-x{flex:none;width:36px;height:36px;border-radius:50%;border:1px solid #d9a441;background:#5a1620;color:#ffe9c7;font:700 17px/1 sans-serif;padding:0;cursor:pointer}",
    ".hts-body{overflow-y:auto;min-height:0;flex:1}",
    ".hts-step{display:flex;align-items:center;gap:6px}",
    ".hts-step input{flex:1;min-width:0}",
    ".hts-pm{flex:none;width:38px;height:34px;border-radius:8px;border:1px solid #d9a44188;background:linear-gradient(#5a1620,#3a0d14);color:#ffe9c7;font:700 19px/1 sans-serif;padding:0;cursor:pointer}",
    ".hts-panel{overscroll-behavior:contain;touch-action:none}",
    ".hts-body{overscroll-behavior:contain;touch-action:pan-y}",
    ".hts-btnlist{overscroll-behavior:contain}",
    ".hts-rs{position:absolute;z-index:6;touch-action:none}",
    ".hts-rs-n{left:18px;right:18px;top:0;height:12px;cursor:ns-resize}",
    ".hts-rs-s{left:18px;right:18px;bottom:0;height:12px;cursor:ns-resize}",
    ".hts-rs-e{top:18px;bottom:18px;right:0;width:12px;cursor:ew-resize}",
    ".hts-rs-w{top:18px;bottom:18px;left:0;width:12px;cursor:ew-resize}",
    ".hts-rs-nw,.hts-rs-ne,.hts-rs-sw,.hts-rs-se{width:18px;height:18px}",
    ".hts-rs-nw{left:0;top:0;cursor:nwse-resize}",
    ".hts-rs-se{right:0;bottom:0;cursor:nwse-resize}",
    ".hts-rs-ne{right:0;top:0;cursor:nesw-resize}",
    ".hts-rs-sw{left:0;bottom:0;cursor:nesw-resize}",
    ".hts-rs-nw::after,.hts-rs-ne::after,.hts-rs-sw::after,.hts-rs-se::after{content:'';position:absolute;width:8px;height:8px;border:0 solid #d9a441aa;pointer-events:none}",
    ".hts-rs-nw::after{left:6px;top:6px;border-left-width:2px;border-top-width:2px;border-top-left-radius:5px}",
    ".hts-rs-ne::after{right:6px;top:6px;border-right-width:2px;border-top-width:2px;border-top-right-radius:5px}",
    ".hts-rs-sw::after{left:6px;bottom:6px;border-left-width:2px;border-bottom-width:2px;border-bottom-left-radius:5px}",
    ".hts-rs-se::after{right:6px;bottom:6px;border-right-width:2px;border-bottom-width:2px;border-bottom-right-radius:5px}",
    ".hts-btn,.hts-pm{position:relative;overflow:hidden;z-index:0;-webkit-tap-highlight-color:transparent;transition:transform .16s cubic-bezier(.34,1.56,.64,1),filter .2s ease,color .3s ease}",
    ".hts-btn::before{content:\"\";position:absolute;left:0;top:0;right:0;bottom:0;background:linear-gradient(#e0b04c,#a8741c);opacity:0;transition:opacity .35s ease;z-index:-1;pointer-events:none}",
    ".hts-btn.on{background:linear-gradient(#5a1620,#3a0d14)}",
    ".hts-btn.on::before{opacity:1}",
    ".hts-btn:hover,.hts-pm:hover{filter:brightness(1.12)}",
    ".hts-btn:active{transform:scale(.97)}",
    ".hts-pm:active{transform:scale(.9)}",
    ".hts-sec summary{display:flex;align-items:center;gap:6px;list-style:none;user-select:none;transition:color .25s ease,transform .18s ease}",
    ".hts-sec summary::-webkit-details-marker{display:none}",
    ".hts-sec summary::before{content:\"\";flex:none;width:6px;height:6px;margin:0 3px 0 2px;border-right:2px solid #ffd36b;border-bottom:2px solid #ffd36b;transform:rotate(-45deg);transition:transform .34s cubic-bezier(.34,1.56,.64,1)}",
    ".hts-sec.is-open summary::before{transform:rotate(45deg)}",
    ".hts-sec summary:hover{color:#ffe9a8}",
    ".hts-sec summary:active{transform:translateX(2px)}",
    ".hts-ver{margin-top:10px;padding:8px 10px;border:1px solid #d9a44166;border-radius:8px;background:#2a070c88}",
    ".hts-ver-r{display:flex;align-items:center;gap:8px}",
    ".hts-ver-t{flex:1;color:#ffd36b;font-weight:600}",
    ".hts-ver .hts-ver-b{flex:none;width:34px;height:34px;padding:0;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center}",
    ".hts-ver-ic{display:inline-block;line-height:1;pointer-events:none}",
    ".hts-ver-b.spin .hts-ver-ic{animation:htsverspin .8s linear infinite}",
    "@keyframes htsverspin{to{transform:rotate(360deg)}}",
    ".hts-ver-m{margin-top:6px;font-size:12px;color:#e9d9b4}",
    ".hts-upd-ov{position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483645;background:#000a;display:flex;align-items:center;justify-content:center;padding:16px;animation:htsupdin .2s ease-out}",
    ".hts-upd-card{max-width:320px;width:100%;background:#2a070c;border:2px solid #d9a441;border-radius:12px;padding:14px;color:#f3e6c8;font:14px/1.45 -apple-system,'Segoe UI',Roboto,sans-serif;box-shadow:0 8px 28px #000a;animation:htsupdpop .26s cubic-bezier(.34,1.4,.64,1)}",
    ".hts-upd-t{font-weight:700;font-size:16px;color:#ffd36b;margin-bottom:6px}",
    ".hts-upd-b{display:flex;gap:8px;margin-top:12px}.hts-upd-b .hts-btn{flex:1}",
    "@keyframes htsupdin{from{opacity:0}to{opacity:1}}",
    "@keyframes htsupdpop{from{opacity:0;transform:scale(.9) translateY(10px)}to{opacity:1;transform:none}}",
    ".hts-ver>.hts-btn{margin-top:6px;width:100%}",
    ".hts-x{transition:transform .38s cubic-bezier(.34,1.56,.64,1),background-color .2s ease}",
    ".hts-x:hover{transform:rotate(90deg);background-color:#7a1d28}",
    ".hts-x:active{transform:rotate(90deg) scale(.86)}",
    ".hts-input{transition:border-color .25s ease,box-shadow .25s ease}",
    ".hts-input:focus{outline:none;border-color:#ffd36b;box-shadow:0 0 0 3px #d9a44133}",
    ".hts-body,.hts-btnlist{scroll-behavior:smooth}",
    ".hts-morph{contain:layout paint}",
    ".hts-study{position:fixed;z-index:2147483002;box-sizing:border-box;width:min(390px,calc(100vw - 24px));height:clamp(110px,18vh,190px);min-width:210px;min-height:110px;max-width:calc(100vw - 8px);max-height:70vh;overflow:hidden;padding:9px 11px 12px;border:1.5px solid #d9a441;border-radius:14px;color:#f6e7d0;background:linear-gradient(155deg,#2e0a10f5,#120607f5);box-shadow:0 5px 24px #000b,0 0 16px #ff5a2a33;font:13px/1.5 sans-serif;overscroll-behavior:contain;display:flex;flex-direction:column}",
    ".hts-study-head{display:flex;align-items:center;min-height:28px;margin-bottom:5px;padding-left:44px;cursor:move;touch-action:none;user-select:none}",
    ".hts-study-title{font:700 15px serif;color:#ffd36b;flex:1;min-width:0}",
    ".hts-study-text{white-space:pre-wrap;color:#f6e7d0;overflow:auto;min-height:0;flex:1;overscroll-behavior:contain;touch-action:pan-y}",
    ".hts-study-rs{position:absolute;z-index:3;touch-action:none}",
    ".hts-study-rs-n,.hts-study-rs-s{left:14px;right:14px;height:10px;cursor:ns-resize}",
    ".hts-study-rs-n{top:0}.hts-study-rs-s{bottom:0}",
    ".hts-study-rs-e,.hts-study-rs-w{top:14px;bottom:14px;width:10px;cursor:ew-resize}",
    ".hts-study-rs-e{right:0}.hts-study-rs-w{left:0}",
    ".hts-study-rs-nw,.hts-study-rs-ne,.hts-study-rs-sw,.hts-study-rs-se{width:16px;height:16px}",
    ".hts-study-rs-nw{left:0;top:0;cursor:nwse-resize}.hts-study-rs-ne{right:0;top:0;cursor:nesw-resize}",
    ".hts-study-rs-sw{left:0;bottom:0;cursor:nesw-resize}.hts-study-rs-se{right:0;bottom:0;cursor:nwse-resize}",
    ".hts-study{transform-origin:50% 42%;isolation:isolate;will-change:transform,opacity}",
    ".hts-study::before{content:\"\";position:absolute;left:-20%;top:-30%;right:-20%;bottom:-30%;background:radial-gradient(circle at 28% 18%,#ffd36b26,transparent 52%),radial-gradient(circle at 84% 88%,#ff5a2a1f,transparent 56%);pointer-events:none;z-index:0}",
    ".hts-study-head,.hts-study-text{position:relative;z-index:1}",
    ".hts-line{display:block;will-change:transform,opacity;transform-origin:0 50%}",
    ".hts-sweep{position:absolute;top:-25%;bottom:-25%;left:-70%;width:52%;pointer-events:none;z-index:4;background:linear-gradient(100deg,transparent 0%,#ffd36b00 22%,#ffd36b4d 48%,#fff3c48c 54%,#ffd36b00 80%,transparent 100%);filter:blur(1.5px);transform:skewX(-16deg)}",
    ".hts-spark{position:fixed;pointer-events:none;z-index:2147483060;opacity:0;border-radius:60% 40% 58% 42%;will-change:transform,opacity;box-shadow:0 0 7px #ffd36b66}",
    ".hts-morph-sheen{position:absolute;top:-30%;bottom:-30%;left:-70%;width:58%;pointer-events:none;background:linear-gradient(100deg,transparent 0%,#ffd36b00 20%,#ffd36b4d 48%,#fff3c47a 53%,#ffd36b00 82%,transparent 100%);filter:blur(1.2px);transform:skewX(-18deg);opacity:0}",
    ".hts-btn:hover,.hts-pm:hover{transform:translateY(-1px) scale(1.015)}",
    ".hts-btn:active{transform:translateY(0) scale(.955)}",
    ".hts-pm:active{transform:translateY(0) scale(.9)}"
  ].join("\n");

  // Menu + nút nằm trong Shadow DOM: CSS/JS của trang không chạm tới được, và các lệnh
  // tìm/bấm phần tử của script (document.querySelectorAll...) cũng không thấy menu.
  var host = document.createElement("div");
  host.id = "hts-host";
  host.style.cssText = "all:initial;position:fixed;left:0;top:0;width:0;height:0;overflow:visible;z-index:2147483647;";
  var uiRoot = host;
  try { if (host.attachShadow) uiRoot = host.attachShadow({ mode: "open" }); } catch (e) { uiRoot = host; }
  var st = document.createElement("style");
  st.textContent = CSS;
  uiRoot.appendChild(st);
  var st2 = document.createElement("style");
  st2.textContent = [
    ".hts-rng{flex:1;min-width:0;position:relative;padding:11px 0;touch-action:pan-y;cursor:pointer}",
    ".hts-rng input[type=range]{pointer-events:none;touch-action:pan-y;margin:0;display:block}",
    ".hts-choice{position:fixed;z-index:2147482600;box-sizing:border-box;display:none;padding:10px;border-radius:12px;border:1.5px solid #d9a441;background:linear-gradient(#3a0d14,#1e070b);color:#f6e7d0;font:13px/1.4 sans-serif;box-shadow:0 0 0 3px #4a1017,0 8px 26px #000b;overscroll-behavior:contain;max-height:60vh;overflow-y:auto;touch-action:pan-y}",
    ".hts-choice-t{font-weight:700;color:#ffd36b;margin-bottom:2px}",
    ".hts-choice-s{font-size:11.5px;color:#e9d3bd;margin-bottom:4px}",
    ".hts-choice .hts-btn{text-align:left;white-space:normal}",
    ".hts-choice .hts-btn.a{border-color:#22e578}",
    ".hts-choice .hts-btn.b{border-color:#3ea6ff}",
    ".hts-pbar{display:none;height:9px;border-radius:6px;background:#2a0a0e;border:1px solid #d9a44166;overflow:hidden;margin:5px 0}",
    ".hts-pbar.on{display:block}",
    ".hts-pfill{height:100%;width:0;background:linear-gradient(90deg,#a8741c,#ffe08a,#a8741c);background-size:200% 100%;animation:htspshim 1.1s linear infinite;transition:width .25s ease;box-shadow:0 0 8px #ffd36b99}",
    ".hts-pbar.ind .hts-pfill{width:38%}",
    ".hts-pbar.ind .hts-pfill{animation:htspshim 1.1s linear infinite,htspslide 1.2s ease-in-out infinite}",
    "@keyframes htspshim{0%{background-position:200% 0}100%{background-position:-200% 0}}",
    "@keyframes htspslide{0%{margin-left:-38%}100%{margin-left:100%}}",
    ".hts-cells{display:flex;gap:4px;margin:3px 0}",
    ".hts-cell{flex:1;box-sizing:border-box;margin:0;padding:7px 4px;border-radius:8px;border:1px solid #d9a44188;font:12px/1.3 inherit;text-align:center;color:#f6e7d0;background:linear-gradient(#3a0d14,#1e070b)}",
    ".hts-cell b{display:block;font-size:16px;color:#ffd36b}",
    "button.hts-cell{cursor:pointer;background:linear-gradient(#5a1620,#3a0d14);transition:transform .16s ease,filter .2s ease}",
    "button.hts-cell:active{transform:scale(.95);filter:brightness(1.25)}",
    ".hts-trash{flex:none;min-width:46px;margin:3px 0;padding:0 8px;border-radius:8px;border:1px solid #d9a44188;background:linear-gradient(#5a1620,#3a0d14);color:#f6e7d0;font-size:16px;cursor:pointer}",
    ".hts-trash:active{transform:scale(.94)}",
    // Màn cảm ứng: sau khi chạm, :hover bị "dính" làm nút phóng to 1.5% và tràn viền -> chỉ phóng to khi có chuột thật
    "@media (hover:none){.hts-btn:hover,.hts-pm:hover{transform:none;filter:none}.hts-btn:active{transform:scale(.97)}.hts-pm:active{transform:scale(.92)}}"
  ].join("\n");
  uiRoot.appendChild(st2);
  (document.documentElement || document.body).appendChild(host);

  // ---------- Trạng thái ----------
  var sf = null, ready = false, job = null, jobAt = 0, cancelAt = 0, cur = null;
  var engineGen = 0, engineTimer = 0, engineActive = "", blobUrls = [];
  var hasUciElo = false, uciEloMin = 1350, uciEloMax = 2850, eloLoaded = false;
  var inSearch = false, skipBest = 0, engineWarm = false, engSrc = null;   // inSearch: engine còn đang tìm nước; skipBest: số bestmove cũ cần bỏ; engineWarm: đã tìm xong ít nhất 1 lần
  var best = null, bestKey = "", threat = null, thinkMove = null;
  var studyPv = [], studyEnemyTurn = false, studyBox = null, studyTitle = null, studyText = null;
  var studyThreat = null, studySuppressed = false, studyDetached = false, studyClosing = false, studyEpoch = 0;
  var lastKey = "", lastTime = 0, oneShot = false, lastNext = 0, playTimer = 0;
  var forceTurn = 0, choiceDismissKey = "", choice = null, choiceOpt = null, choiceBox = null;
  var promoPending = null, promoLastClick = 0;
  var errUntil = 0, engineFail = false, waitMe = false, turnAt = 0, cleanView = false;
  var ovEl = null, ovSig = "";
  var mistakesMade = 0, overRecorded = false;   // số lần cố ý đi sai trong ván này; đã ghi kết quả ván hiện tại chưa
  var T = {
    castle: { K: 1, Q: 1, k: 1, q: 1 },
    prev: null, prevG: null, count: 0, pawns: "",
    half: 0, full: 1, hist: {}, moves: [], rep: 1
  };

  function getBoard() { return document.querySelector("wc-chess-board, chess-board"); }
  function sq(e) { var m = String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className).match(/square-(\d\d)/); return m ? m[1] : undefined; }
  function txt(x) { return (x.textContent || "").trim().replace(/\s+/g, " "); }
  function pieceCode(p) { var m = String(p.className).match(/(?:^|\s)([wb][pnbrqk])(?:\s|$)/); return m ? m[1] : ""; }
  function cloneGrid(g) { return g.map(function (r) { return r.slice(); }); }

  // ---------- Âm thanh thông báo (Web Audio API) ----------
  var audioCtx = null;
  function tone(freq, dur, delay, type, vol) {
    if (!cfg.sound) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
      var t0 = audioCtx.currentTime + (delay || 0);
      var osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol || 0.06, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(t0); osc.stop(t0 + dur + 0.02);
    } catch (e) {}
  }
  function soundBest() { tone(660, 0.11, 0, "triangle", 0.05); tone(880, 0.14, 0.08, "triangle", 0.05); }
  function soundThreat() { tone(440, 0.12, 0, "sawtooth", 0.04); tone(330, 0.18, 0.1, "sawtooth", 0.04); }

  // ---------- Giao diện ----------
  // Gán HTML an toàn: trang bật Trusted Types / CSP thì innerHTML ném lỗi làm script chết giữa chừng (menu không hiện)
  var ttPolicy = null;
  try { if (window.trustedTypes && window.trustedTypes.createPolicy) ttPolicy = window.trustedTypes.createPolicy("hts-ui-" + Math.random().toString(36).slice(2, 8), { createHTML: function (x) { return x; } }); } catch (e) { ttPolicy = null; }
  function setHTML(node, html) {
    html = String(html == null ? "" : html);
    if (!html) { while (node.firstChild) node.removeChild(node.firstChild); return; }
    try { node.innerHTML = ttPolicy ? ttPolicy.createHTML(html) : html; if (node.firstChild) return; } catch (e) {}
    try {
      var d = new DOMParser().parseFromString("<!doctype html><body>" + html, "text/html");
      while (node.firstChild) node.removeChild(node.firstChild);
      while (d.body.firstChild) node.appendChild(document.importNode(d.body.firstChild, true));
    } catch (e2) { try { node.textContent = html.replace(/<[^>]*>/g, " "); } catch (e3) {} }
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function mkBtn(text, fn, cls) {
    var b = el("button", "hts-btn" + (cls ? " " + cls : ""), text);
    b.onclick = function () { try { fn(); } catch (e) { showErr(e); } };
    return b;
  }

  var root = el("div", "hts-root");
  var fab = el("div", "hts-fab st-load");
  setHTML(fab, '<div class="hts-glow g-idle"></div><div class="hts-glow g-think"></div>' +
    '<div class="hts-glow g-go"></div><div class="hts-glow g-err"></div>' +
    '<div class="hts-ring r-load"></div><div class="hts-ring r-think"></div><div class="hts-ring r-go"></div>' +
    '<svg class="hts-icon" viewBox="0 0 48 48">' +
    '<g fill="#f7c6d6" stroke="#b4234a" stroke-width="1.3">' +
    '<circle cx="24" cy="15" r="7.5"/><circle cx="32.6" cy="21.2" r="7.5"/>' +
    '<circle cx="29.3" cy="31.3" r="7.5"/><circle cx="18.7" cy="31.3" r="7.5"/>' +
    '<circle cx="15.4" cy="21.2" r="7.5"/></g>' +
    '<circle cx="24" cy="24" r="4.2" fill="#ffd36b" stroke="#b4234a" stroke-width="1"/></svg>' +
    '<div class="hts-wave"></div>' +
    '<span class="hts-badge"><i class="hts-bring"></i>' +
    '<svg class="hts-bang" viewBox="0 0 16 16" aria-hidden="true">' +
    '<path class="hts-bar" d="M8 2.4c-1.05 0-1.85.85-1.78 1.9l.3 4.15c.05.65.6 1.1 1.48 1.1s1.43-.45 1.48-1.1l.3-4.15C9.85 3.25 9.05 2.4 8 2.4z"/>' +
    '<circle class="hts-dot" cx="8" cy="12.2" r="1.45"/></svg></span>');
  root.appendChild(fab);

  // ---------- Bộ xoay có quán tính ----------
  var iconEl = fab.querySelector(".hts-icon"), ringLoadEl = fab.querySelector(".r-load"), ringThinkEl = fab.querySelector(".r-think");
  var badgeEl = fab.querySelector(".hts-badge"), waveEl = fab.querySelector(".hts-wave");
  var SP_K = 42, SP_C = 8.4, SP_TAU = 0.42;
  var spinners = [], spinRaf = 0, spinT = 0;
  function Spinner(el, snap) {
    this.el = el; this.snap = snap || 0;
    this.a = 0; this.v = 0; this.want = 0; this.settle = false; this.rest = 0;
    spinners.push(this);
  }
  Spinner.prototype.softStop = function () {
    if (!this.snap) { this.settle = false; return; }
    this.settle = true;
    this.rest = Math.ceil((this.a + Math.max(this.v, 0) * 0.28) / this.snap - 1e-6) * this.snap;
  };
  Spinner.prototype.target = function (w) {
    if (w === this.want) return;
    this.want = w;
    if (w === 0) this.softStop(); else this.settle = false;
    spinWake();
  };
  Spinner.prototype.kick = function (imp) {
    this.v += imp;
    if (this.want === 0) this.softStop();
    spinWake();
  };
  Spinner.prototype.step = function (dt) {
    if (this.settle) {
      var acc = SP_K * (this.rest - this.a) - SP_C * this.v;
      this.v += acc * dt;
      this.a += this.v * dt;
      if (Math.abs(this.v) < 0.08 && Math.abs(this.rest - this.a) < 0.03) {
        this.a = this.rest % 360; this.v = 0; this.settle = false;
      }
    } else {
      this.v += (this.want - this.v) * (1 - Math.exp(-dt / SP_TAU));
      if (this.want === 0 && Math.abs(this.v) < 0.3) this.v = 0;
      this.a += this.v * dt;
    }
    if (this.a > 7200) { this.a -= 7200; this.rest -= 7200; }
    this.el.style.transform = "rotate(" + this.a.toFixed(2) + "deg)";
    return this.settle || this.v !== 0 || this.want !== 0;
  };
  function spinFrame(t) {
    spinRaf = 0;
    var dt = spinT ? Math.min(0.05, (t - spinT) / 1000) : 0.016, live = false, i;
    spinT = t;
    for (i = 0; i < spinners.length; i++) if (spinners[i].step(dt)) live = true;
    if (live) spinRaf = requestAnimationFrame(spinFrame); else spinT = 0;
  }
  function spinWake() { if (!spinRaf) { spinT = 0; spinRaf = requestAnimationFrame(spinFrame); } }
  var iconSpin = new Spinner(iconEl, 72), ringLoadSpin = new Spinner(ringLoadEl, 0), ringThinkSpin = new Spinner(ringThinkEl, 0);

  var panel = el("div", "hts-panel");
  panel.style.display = "none";
  var statusBox = el("div", "hts-status", "...");
  var evalBox = el("div", "hts-eval");
  studyBox = el("div", "hts-study");
  studyBox.style.display = "none";
  var studyHead = el("div", "hts-study-head");
  studyTitle = el("div", "hts-study-title", "📖 Chế độ học");
  studyText = el("div", "hts-study-text", "Đang chờ phân tích thế cờ...");
  studyHead.appendChild(studyTitle);
  studyBox.appendChild(studyHead); studyBox.appendChild(studyText);
  uiRoot.appendChild(studyBox);

  // Gắn nút lên trang NGAY, trước mọi thứ khác
  function mount() {
    if (!document.body) return;
    if (!host.isConnected) document.documentElement.appendChild(host);
    if (!root.isConnected) uiRoot.appendChild(root);
    if (!panel.isConnected) uiRoot.appendChild(panel);
    attachBoardObserver();
  }
  mount();

  var lastStatus = "";
  function status(t) {
    t = t || "...";
    if (t === lastStatus) return;
    lastStatus = t;
    statusBox.textContent = t;
  }
  function setText(n, t) {
    var f = n.firstChild;
    if (f && f.nodeType === 3) { if (f.nodeValue !== t) f.nodeValue = t; }
    else n.insertBefore(document.createTextNode(t), n.firstChild);
  }
  function showErr(e) {
    errUntil = Date.now() + 6000;
    status("LỖI: " + (e && e.message ? e.message : e));
    try { console.error("[Hồ Đào]", e); } catch (x) {}
  }
  function fail(msg) { errUntil = Date.now() + 4000; status(msg); }
  function safe(f) { return function () { try { return f.apply(this, arguments); } catch (e) { showErr(e); } }; }

  var syncs = [];
  function slider(label, min, max, step, key, onChange) {
    var wrap = el("div"), lab = el("div", "hts-lab"), row = el("div", "hts-step"), inp = el("input");
    var minus = el("button", "hts-pm", "\u2212"), plus = el("button", "hts-pm", "+");
    inp.type = "range"; inp.min = min; inp.max = max; inp.step = step;
    function show() { inp.value = cfg[key]; lab.textContent = label + ": " + cfg[key]; }
    function set(v) {
      var lo = +inp.min, hi = +inp.max;
      v = Math.min(hi, Math.max(lo, v));
      v = lo + Math.round((v - lo) / step) * step;
      cfg[key] = +v.toFixed(4); show(); save();
      if (onChange) onChange();
    }
    inp.oninput = function () { set(+inp.value); };
    minus.onclick = function () { set(cfg[key] - step); };
    plus.onclick = function () { set(cfg[key] + step); };
    syncs.push(show); show();
    // Thanh kéo: vuốt DỌC chỉ cuộn menu; chỉ vuốt NGANG mới đổi giá trị (chuột: bấm/kéo như thường)
    var rng = el("div", "hts-rng"), sd = null;
    rng.appendChild(inp);
    function sliderSpan() { return Math.max(40, inp.getBoundingClientRect().width - 16); }
    function absSet(x) {
      var r = inp.getBoundingClientRect(), t = (x - r.left - 8) / sliderSpan();
      set(+inp.min + Math.min(1, Math.max(0, t)) * (+inp.max - +inp.min));
    }
    rng.addEventListener("pointerdown", function (e) {
      sd = { id: e.pointerId, x: e.clientX, y: e.clientY, v0: +cfg[key], on: false, x0: 0, mouse: e.pointerType === "mouse" };
      if (sd.mouse) { sd.on = true; try { rng.setPointerCapture(e.pointerId); } catch (x) {} absSet(e.clientX); }
    });
    rng.addEventListener("pointermove", function (e) {
      if (!sd || e.pointerId !== sd.id) return;
      if (sd.mouse) { if (e.buttons) absSet(e.clientX); return; }
      var dx = e.clientX - sd.x, dy = e.clientY - sd.y;
      if (!sd.on) {
        if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { sd = null; return; }   // vuốt dọc: để menu cuộn
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.6) {
          sd.on = true; sd.x0 = e.clientX;
          try { rng.setPointerCapture(e.pointerId); } catch (x) {}
        } else return;
      }
      set(sd.v0 + (e.clientX - sd.x0) / sliderSpan() * (+inp.max - +inp.min));
    });
    function endSd() { sd = null; }
    rng.addEventListener("pointerup", endSd);
    rng.addEventListener("pointercancel", endSd);
    row.appendChild(minus); row.appendChild(rng); row.appendChild(plus);
    wrap.appendChild(lab); wrap.appendChild(row);
    return wrap;
  }
  function toggle(label, key, after) {
    var b = el("button", "hts-btn");
    b.onclick = function () { cfg[key] = !cfg[key]; save(); refresh(); if (after) after(); };
    syncs.push(function () { setText(b, label + ": " + (cfg[key] ? "BẬT" : "TẮT")); b.classList.toggle("on", !!cfg[key]); });
    return b;
  }
  function section(title, open, kids) {
    var sk = String(title);
    if (!cfg.secOpen || typeof cfg.secOpen !== "object") cfg.secOpen = {};
    if (Object.prototype.hasOwnProperty.call(cfg.secOpen, sk)) open = !!cfg.secOpen[sk];
    var d = el("details", "hts-sec" + (open ? " is-open" : "")), sum = el("summary", "", title), wrap = el("div", "hts-sec-in");
    var want = !!open, anim = null;
    d.open = !!open;
    kids.forEach(function (k) { wrap.appendChild(k); });
    d.appendChild(sum); d.appendChild(wrap);
    sum.addEventListener("click", function (e) {
      if (!animOn()) return;
      e.preventDefault();
      want = !want;
      d.classList.toggle("is-open", want);
      var from = wrap.getBoundingClientRect().height;
      if (anim) { anim.onfinish = anim.oncancel = null; anim.cancel(); anim = null; }
      if (want) d.open = true;
      var full = wrap.scrollHeight, to = want ? full : 0;
      wrap.style.overflow = "hidden";
      var mine = wrap.animate([
        { height: from + "px", opacity: full ? Math.min(1, from / full) : 0 },
        { height: to + "px", opacity: want ? 1 : 0 }
      ], { duration: (want ? 340 : 260) * speed(), easing: "cubic-bezier(.22,1,.36,1)", fill: "forwards" });
      anim = mine;
      mine.onfinish = function () {
        if (anim !== mine) return;
        anim = null; wrap.style.overflow = ""; d.open = want;
        try { mine.cancel(); } catch (x) {}
      };
    });
    d.addEventListener("toggle", function () {
      var st = anim ? want : d.open;
      d.classList.toggle("is-open", st);
      if (!cfg.secOpen || typeof cfg.secOpen !== "object") cfg.secOpen = {};
      if (cfg.secOpen[sk] !== st) { cfg.secOpen[sk] = st; save(); }
    });
    return d;
  }
  function divider() { return el("div", "hts-div"); }

  var MODES = ["auto", "manual", "study"];
  var MODE_NAME = { auto: "Tự đi", manual: "Bấm mới đi", study: "Gợi ý & Học" };
  function setPaused(p) {
    cfg.paused = !!p;
    if (cfg.paused) clearAll();
    save(); refresh();
  }
  function cycleMode() {
    cfg.mode = MODES[(MODES.indexOf(cfg.mode) + 1) % MODES.length];
    save(); lastKey = ""; clearAll(); refresh();
    if (cfg.mode === "study" && !cleanView) {
      studySuppressed = false; studyDetached = false;
      showStudyBox("📖 Gợi ý & Học", "Đang chờ phân tích thế cờ. Xanh lá: nước tốt nhất; xanh dương: kế hoạch tiếp diễn; đỏ: nước mạnh / đe doạ của đối thủ.");
    } else if (studyBox.style.display !== "none") hideStudyBox(false);
    else if (cfg.mode !== "study") restoreFlowerPosition();
  }
  function toggleCleanView() {
    cleanView = !cleanView;
    draw();
    if (cfg.mode === "study") {
      if (cleanView) {
        if (studyBox && studyBox.style.display !== "none") hideStudyBox(false);
      } else if (panel.style.display === "none") {
        studySuppressed = false;
        showStudyBox();
      } else {
        restoreFlowerPosition();
      }
    } else {
      restoreFlowerPosition();
    }
    updateFab();
    status(cleanView ? "đã ẩn gợi ý (nhấn H hoặc giữ hoa để hiện lại)" : "đã hiện lại gợi ý");
    refresh();
  }

  var pauseBtn = mkBtn("", function () { setPaused(!cfg.paused); });
  var modeBtn = mkBtn("", cycleMode);
  var moveBtn = mkBtn("Đi 1 nước ngay", function () { oneShot = true; lastKey = ""; tickSoon(); }, "hts-go");
  var recalcBtn = mkBtn("🔔 Đến lượt mình – đi ngay", function () {
    // Nhắc bot: "đến lượt tôi" -> bỏ qua việc nhận diện lượt, tính ngay nước tốt nhất (không dò đe doạ, không chờ) rồi đánh luôn
    forceTurn = Date.now() + 8000; choiceDismissKey = "";
    closeChoice(); clearAll(); cancelPlayTimer();
    oneShot = true; lastKey = "";
    status("nhắc lượt: đang tính nước tốt nhất...");
    tickSoon();
  }, "hts-go");
  var cleanBtn = mkBtn("", toggleCleanView);
  syncs.push(function () {
    setText(cleanBtn, cleanView ? "👁 Hiện lại mũi tên (H)" : "🙈 Ẩn nhanh gợi ý (H)");
    cleanBtn.classList.toggle("on", cleanView);
  });

  var engineBtn = mkBtn("", function () {
    var ord = engOrder();
    cfg.engine = ord[(ord.indexOf(cfg.engine) + 1) % ord.length];
    save(); refresh();
    clearAll(); lastKey = "";
    loadEngine(cfg.engine, false);
  });
  syncs.push(function () {
    var E = ENG[cfg.engine] || ENG.sf16;
    setText(engineBtn, "Engine: " + E.label + (cfg.engine === "max" ? "" : " · Elo " + ELO_FLOOR + "–" + E.eloMax));
    engineBtn.classList.toggle("on", cfg.engine !== "sf10");
  });

  var extremeBusy = false, maxMem = null, confirmYes = null, confirmNo = null;
  var extremeInfo = el("div", "hts-legend", "");
  var pbar = el("div", "hts-pbar"), pfill = el("div", "hts-pfill");
  pbar.appendChild(pfill);
  function pbarSet(pct) {
    pbar.classList.add("on");
    if (pct < 0) { pbar.classList.add("ind"); pfill.style.width = ""; }
    else { pbar.classList.remove("ind"); pfill.style.width = pct.toFixed(1) + "%"; }
  }
  function pbarOff() { pbar.classList.remove("on"); pbar.classList.remove("ind"); pfill.style.width = "0"; }
  // đo tốc độ tải: trả về % và chuỗi "đã tải/tổng MB · tốc độ · còn ~giây"
  function mkSpeed(totalHint) {
    var lt = Date.now(), ll = 0, sp = 0;
    return function (pg) {
      var now = Date.now(), loaded = (pg && pg.loaded) || 0, total = (pg && pg.total > 0) ? pg.total : (totalHint || 0);
      if (now - lt >= 400) {
        var inst = (loaded - ll) / (now - lt) * 1000;
        sp = sp ? sp * 0.6 + inst * 0.4 : inst; lt = now; ll = loaded;
      }
      var eta = (sp > 0 && total > loaded) ? Math.round((total - loaded) / sp) : -1;
      return {
        pct: total ? Math.min(100, loaded / total * 100) : -1,
        text: (loaded / 1048576).toFixed(1) + (total ? "/" + (total / 1048576).toFixed(1) : "") + " MB" +
              (sp ? " · " + (sp / 1048576).toFixed(2) + " MB/s" : "") + (eta >= 0 ? " · còn ~" + eta + "s" : "")
      };
    };
  }
  var confirmRow = el("div", "hts-row");
  confirmRow.style.display = "none";
  confirmRow.appendChild(mkBtn("✔ Đồng ý tải", function () { if (confirmYes) confirmYes(); }));
  confirmRow.appendChild(mkBtn("✖ Từ chối", function () { if (confirmNo) confirmNo(); }));

  var extremeBtn = mkBtn("⚡ Cực hạn: tải Stockfish mới nhất về làm engine chính", function () {
    if (extremeBusy) return;
    extremeBusy = true;
    confirmRow.style.display = "none";
    function say(msg) { setText(extremeInfo, msg); }
    function stop(msg) { extremeBusy = false; pbarOff(); confirmRow.style.display = "none"; setText(extremeInfo, "✖ " + msg); fail(msg); }
    function g(f) { return function () { try { return f.apply(this, arguments); } catch (e) { stop("lỗi ở bước này: " + (e && e.message || e)); } }; }
    function http(url, type, onprog, ok) {
      var d = {
        method: "GET", url: url, responseType: type || "text", timeout: 900000,
        onload: g(function (r) {
          if (r.status >= 400 || r.status === 0 && !(type === "arraybuffer" ? r.response : r.responseText)) stop("tải lỗi (mã " + r.status + "): " + url);
          else if (type === "arraybuffer" ? !r.response : !r.responseText) stop("tải về rỗng: " + url);
          else ok(r);
        }),
        onerror: function (r) { stop("không kết nối được: " + url + (r && r.error ? " (" + r.error + ")" : "")); },
        ontimeout: function () { stop("hết thời gian tải: " + url); }
      };
      if (onprog) d.onprogress = g(onprog);
      try { GM_xmlhttpRequest(d); } catch (e) { stop("không gửi được yêu cầu: " + (e.message || e)); }
    }
    function activate(note) {
      extremeBusy = false;
      cfg.engine = "max"; save(); refresh(); clearAll(); lastKey = "";
      loadEngine("max", false);
      if (note) setText(extremeInfo, note);
    }
    say("đang tìm phiên bản Stockfish mới nhất..."); pbarSet(-1);
    http("https://api.github.com/repos/nmrugg/stockfish.js/releases/latest", "text", null, function (r) {
      var ver = "", assets = [], url = {}, size = {}, i;
      try { var j = JSON.parse(r.responseText); ver = String(j.tag_name || "").replace(/^v/, ""); assets = j.assets || []; } catch (e) {}
      if (!/^\d+(\.\d+)*$/.test(ver)) return stop("không đọc được số phiên bản mới nhất từ GitHub");
      for (i = 0; i < assets.length; i++) { url[assets[i].name] = assets[i].browser_download_url; size[assets[i].name] = assets[i].size || 0; }
      var singles = Object.keys(url).filter(function (n) { return /-single\.js$/.test(n) && url[n.replace(/\.js$/, ".wasm")]; });
      var pick = singles.filter(function (n) { return n.indexOf("lite") < 0; })[0] || singles[0];
      if (!pick) return stop("không thấy bản chạy được trên trình duyệt trong bản " + ver);
      var wasmName = pick.replace(/\.js$/, ".wasm");
      var jsUrl = url[pick], wasmUrl = url[wasmName];
      var total = (size[pick] || 0) + (size[wasmName] || 0);
      if (maxMeta && maxMeta.ver === ver && !maxMem) {
        pbarOff(); activate("đã có sẵn bản mới nhất (" + ver + ")");
        return;
      }
      pbarOff();
      say("Phiên bản mới nhất: Stockfish " + ver + " (" + pick.replace(/\.js$/, "") + "). Dung lượng tải: " +
          (total ? "khoảng " + (total / 1048576).toFixed(1) + " MB" : "chưa rõ") + ". Bạn có muốn tải?");
      confirmRow.style.display = "flex";
      confirmNo = function () { confirmRow.style.display = "none"; extremeBusy = false; say("đã từ chối tải Stockfish " + ver + "."); };
      confirmYes = function () {
        confirmRow.style.display = "none";
        var spd = mkSpeed(size[wasmName]);
        pbarSet(0); say("đang bắt đầu tải Stockfish " + ver + "...");
        http(wasmUrl, "arraybuffer", function (pg) {
          var sp = spd(pg); pbarSet(sp.pct); say("Đang tải Stockfish " + ver + ": " + sp.text);
        }, function (wr) {
          pbarSet(-1); say("đã tải xong phần nặng, đang tải mã chạy engine...");
          http(jsUrl, "text", null, function (jr) {
            var rec = { ver: ver, js: jr.responseText, wasm: wr.response };
            maxMem = rec;                                   // dùng được ngay trong phiên này dù lưu lỗi
            maxMeta = { ver: ver };
            ENG.max.label = "Stockfish " + ver; ENG.max.short = "Stockfish " + ver;
            say("đang lưu vào trình duyệt..."); pbarSet(-1);
            var saved = false;
            try {
              idbPut("max", rec, function (err) {
                if (saved) return; saved = true;
                if (err) return activate("⚠ chạy được nhưng không lưu được (" + (err.message || err) + "): đóng trang là phải tải lại");
                try { localStorage.setItem("hts_max_meta", JSON.stringify({ ver: ver })); } catch (e) {}
                activate("✔ đã lưu Stockfish " + ver + " làm engine chính");
              });
            } catch (e) {
              saved = true;
              activate("⚠ chạy được nhưng không lưu được (" + (e.message || e) + "): đóng trang là phải tải lại");
            }
          });
        });
      };
    });
  });

  var engineRow = el("div", "hts-row");
  engineBtn.style.flex = "1";
  var trashBtn = el("button", "hts-trash", "🗑");
  var trashArm = 0, trashTimer = 0;
  function trashReset() { trashArm = 0; if (trashTimer) { clearTimeout(trashTimer); trashTimer = 0; } setText(trashBtn, "🗑"); }
  function deleteMax() {
    maxMem = null; maxMeta = null;
    try { localStorage.removeItem("hts_max_meta"); } catch (e) {}
    idbOpen(function (err, db) {
      if (err) return;
      try { db.transaction("f", "readwrite").objectStore("f")["delete"]("max"); } catch (e) {}
    });
    ENG.max.label = "Cực hạn (chưa tải)"; ENG.max.short = "Cực hạn";
    cfg.engine = "sf16"; save(); refresh(); clearAll(); lastKey = "";
    loadEngine("sf16", false);
    setText(extremeInfo, "đã xóa engine vừa tải, quay lại engine cài sẵn (Stockfish 16)");
  }
  trashBtn.onclick = function () {
    try {
      if (!trashArm) { trashArm = 1; setText(trashBtn, "Xóa?"); trashTimer = setTimeout(trashReset, 3000); return; }
      trashReset(); deleteMax();
    } catch (e) { showErr(e); }
  };
  syncs.push(function () { trashBtn.style.display = cfg.engine === "max" ? "block" : "none"; });
  engineRow.appendChild(engineBtn); engineRow.appendChild(trashBtn);

  var presetRow = el("div", "hts-row");
  function preset(name, t, thMs, zeroDelay) {
    var b = mkBtn(name, function () {
      cfg.elo = uciEloMax; cfg.think = t; cfg.depth = 0; cfg.threatMs = thMs;
      if (zeroDelay) { cfg.delayMin = 0; cfg.delayMax = 0; cfg.delayOn = false; }
      save(); refresh();
    });
    syncs.push(function () {
      b.classList.toggle("on", cfg.elo >= uciEloMax && cfg.depth === 0 && cfg.think === t);
    });
    return b;
  }
  presetRow.appendChild(preset("Cờ siêu chớp", 400, 200, true));
  presetRow.appendChild(preset("Cờ chớp", 1500, 400, false));
  presetRow.appendChild(preset("Không giới hạn", 15000, 600, false));

  // Thanh Elo của bot: giới hạn đổi theo engine đang chạy (engine báo UCI_Elo min/max; Stockfish 10 quy đổi 800-2800)
  var eloSlider = slider("Elo của bot", ELO_FLOOR, 3190, 50, "elo", function () {
    if (cfg.elo > uciEloMax - 25 && cfg.elo !== uciEloMax) { cfg.elo = uciEloMax; save(); syncs.forEach(function (f) { f(); }); }
  });
  var eloInput = eloSlider.querySelector("input");
  // Chơi thông minh: 2 ô trên một hàng. Trái = Elo đối thủ (bấm: giảm Elo bot), phải = Elo bot (bấm: tăng Elo bot)
  var oppCell = el("button", "hts-cell");
  var botCell = el("button", "hts-cell");
  var oppVal = el("b"), botVal = el("b");
  oppCell.appendChild(document.createTextNode("Elo đối thủ")); oppCell.appendChild(oppVal);
  botCell.appendChild(document.createTextNode("Elo bot")); botCell.appendChild(botVal);
  var smartRow = el("div", "hts-cells");
  var smartNote = el("div", "hts-legend",
    "Elo bot khởi điểm = Elo đối thủ + 100. Khi đối thủ đang hơn thế, Elo bot tăng ngay theo thanh quy đổi bên dưới (tối đa bằng giới hạn engine). " +
    "Bấm Elo đối thủ để giảm Elo bot 50, bấm Elo bot để tăng Elo bot 50.");
  smartRow.appendChild(oppCell); smartRow.appendChild(botCell);
  // Thanh quy đổi: đối thủ hơn thế 1 điểm (1 con Tốt) thì Elo bot tăng bao nhiêu
  var perPawnSlider = slider("Đối thủ hơn 1 điểm: Elo bot tăng", 0, 500, 10, "smartPerPawn");

  // đổi Elo bot theo giá trị đang hiệu lực (đã kẹp trong giới hạn) nên bấm ở đầu mút không bị cộng dồn ngầm
  function smartNudge(d) {
    smartSync();
    var base = smartBase() + smartBoost + smartDeficit;
    var now = clampN(base + smartManual, ELO_FLOOR, uciEloMax);
    smartManual = clampN(clampN(now + d, ELO_FLOOR, uciEloMax) - base, -SMART_CAP, SMART_CAP);
    smartElo = smartTarget(); showSmart();
  }
  oppCell.onclick = function () { try { smartNudge(-50); } catch (e) { showErr(e); } };
  botCell.onclick = function () { try { smartNudge(50); } catch (e) { showErr(e); } };

  var delayMinSlider = slider("Độ trễ tự đi tối thiểu (ms)", 0, 5000, 100, "delayMin", function () {
    if (cfg.delayMax < cfg.delayMin) { cfg.delayMax = cfg.delayMin; save(); refresh(); }
  });
  var delayMaxSlider = slider("Độ trễ tự đi tối đa (ms)", 0, 8000, 100, "delayMax", function () {
    if (cfg.delayMin > cfg.delayMax) { cfg.delayMin = cfg.delayMax; save(); refresh(); }
  });

  // ---- Mục "Antiban" ----
  var mistakeSlider = slider("Cố ý đi sai: tối đa mỗi ván (0 = tắt)", 0, 10, 1, "mistakeMax");
  var mistakeNote = el("div", "hts-legend",
    "Khi bạn đang thắng thế (hơn >= 3 điểm), bot thi thoảng đi một nước kém hơn nước tốt nhất 0–2 điểm " +
    "sao cho đối thủ vẫn chưa vào thế thắng. Tối đa số lần đã chọn trong mỗi ván.");
  // ---- Kiểm soát chuỗi thắng: bấm tiêu đề để mở 2 thanh (tối thiểu / tối đa), mỗi thanh có ô ✓/✕ để bật tắt ----
  function vxToggle(key) {
    var b = el("button", "hts-pm hts-vx");
    b.onclick = function () { cfg[key] = !cfg[key]; cfg.streakGoal = 0; save(); refresh(); };
    syncs.push(function () { var on = !!cfg[key]; setText(b, on ? "\u2713" : "\u2715"); b.classList.toggle("on", on); b.classList.toggle("off", !on); });
    return b;
  }
  function streakRow(label, onKey, valKey) {
    var row = el("div", "hts-vxrow");
    var sl = slider(label, 1, 20, 1, valKey, function () { cfg.streakGoal = 0; save(); });
    row.appendChild(sl); row.appendChild(vxToggle(onKey));
    syncs.push(function () { sl.style.opacity = cfg[onKey] ? "" : "0.5"; });
    return row;
  }
  var streakInfo = el("div", "hts-legend");
  var streakNote = el("div", "hts-legend",
    "\u2713 = bật, \u2715 = tắt. Chỉ bật tối đa: thắng đủ số ván đó liên tiếp thì ván kế tiếp bot cố ý thua hoặc hoà. " +
    "Bật cả hai: mỗi chuỗi bị ngắt ngẫu nhiên ở một mức nằm giữa tối thiểu và tối đa. Chỉ bật tối thiểu: ngắt đúng ở mức đó.");
  // Khung bấm: một nút, bấm vào mở/đóng khung chứa 2 thanh
  var streakBox = el("div", "hts-streakbox");
  [streakInfo, streakRow("Chuỗi thắng tối thiểu", "streakMinOn", "streakMin"), streakRow("Chuỗi thắng tối đa", "streakMaxOn", "streakMax"), streakNote]
    .forEach(function (k) { streakBox.appendChild(k); });
  // Công tắc BẬT/TẮT (không phải thư mục): BẬT thì hiện 2 thanh, TẮT thì ẩn và không ngắt chuỗi
  var streakBtn = el("button", "hts-btn");
  streakBtn.onclick = function () { cfg.streakOn = !cfg.streakOn; cfg.streakGoal = 0; save(); refresh(); };
  var streakSec = el("div");
  streakSec.appendChild(streakBtn); streakSec.appendChild(streakBox);
  syncs.push(function () {
    var cur = +cfg.winStreak || 0;
    try { var hasRes = gamesLoad().some(function (g) { return g.res; }); if (hasRes) cur = streakFromHistory(); } catch (e) {}
    var t = "Chuỗi thắng hiện tại: " + cur;
    if (cfg.streakOn && (cfg.streakMinOn || cfg.streakMaxOn) && cfg.streakGoal > 0) t += " \u00b7 sẽ ngắt ở: " + cfg.streakGoal;
    if (cfg.sabo) t += " \u00b7 ván này: cố ý " + (cfg.sabo === "draw" ? "hoà" : "thua");
    if (streakInfo.textContent !== t) streakInfo.textContent = t;
    setText(streakBtn, "\uD83D\uDD25 Kiểm soát chuỗi thắng\u00b7 hiện tại: " + cur);
    streakBtn.classList.toggle("on", !!cfg.streakOn);
    streakBox.style.display = cfg.streakOn ? "" : "none";
    
  });
  var delayWrap = el("div");
  delayWrap.appendChild(delayMinSlider); delayWrap.appendChild(delayMaxSlider);
  var delayShown = null, delayAnim = [];
  function applyDelayBox(animate) {
    var on = !!cfg.delayOn;
    delayAnim.forEach(function (a) { try { a.cancel(); } catch (e) {} });
    delayAnim = [];
    delayWrap.style.overflow = "";
    if (!animate || !animOn()) { delayWrap.style.display = on ? "" : "none"; return; }
    var kids = [delayMinSlider, delayMaxSlider], ease = "cubic-bezier(.22,1,.36,1)", dur = 340 * speed();
    delayWrap.style.display = "";
    var full = delayWrap.scrollHeight;
    if (!full) { delayWrap.style.display = on ? "" : "none"; return; }
    delayWrap.style.overflow = "hidden";
    var box = delayWrap.animate(on ? [{ height: "0px", opacity: 0 }, { height: full + "px", opacity: 1 }]
                                   : [{ height: full + "px", opacity: 1 }, { height: "0px", opacity: 0 }],
                                { duration: dur, easing: ease, fill: "both" });
    delayAnim.push(box);
    if (on) {
      kids.forEach(function (k, i) {
        delayAnim.push(k.animate([{ opacity: 0, transform: "translateY(-10px) scale(.97)" }, { opacity: 1, transform: "none" }],
                                 { duration: dur * 1.1, delay: 70 * i * speed(), easing: ease, fill: "backwards" }));
      });
    }
    box.onfinish = function () {
      delayWrap.style.overflow = "";
      delayWrap.style.display = on ? "" : "none";
      delayAnim.forEach(function (a) { try { a.cancel(); } catch (e) {} });
      delayAnim = [];
    };
  }
  syncs.push(function () {
    var on = !!cfg.delayOn;
    if (delayShown === on) return;
    var first = delayShown === null;
    delayShown = on;
    applyDelayBox(!first);
  });

  var legend = el("div", "hts-legend");
  setHTML(legend, "🟩 nước tốt nhất<br>🟦 lợi ích / biến tiếp diễn<br>🟥 nước mạnh / đe doạ của đối thủ<br>🟪 nước đi dự tính");

  var bgInput = el("input", "hts-input");
  bgInput.placeholder = "Dán link ảnh nền (jpg/png/webp)";
  bgInput.value = cfg.bgUrl;
  var bgRow = el("div", "hts-row");
  bgRow.appendChild(mkBtn("Áp dụng", function () { cfg.bgUrl = bgInput.value.trim(); save(); applyBg(); }));
  bgRow.appendChild(mkBtn("Xóa ảnh", function () { cfg.bgUrl = ""; bgInput.value = ""; save(); applyBg(); }));

  var probeBox = el("div", "hts-btnlist");
  var probeHint = el("div", "hts-legend", "Chạm vào một nút trong danh sách để bật/tắt TỰ BẤM khi nút đó xuất hiện.");
  var clickLast = {}, probeSig = "";
  function btnLabel(x) {
    return (txt(x) || x.getAttribute("aria-label") || x.getAttribute("title") || "").slice(0, 40);
  }
  function visibleButtons() {
    return [].slice.call(document.querySelectorAll("button,a,[role='button']"))
      .filter(function (x) {
        return x.getClientRects().length && btnLabel(x) &&
          !host.contains(x) && !root.contains(x) && !panel.contains(x) && (!studyBox || !studyBox.contains(x));
      });
  }
  function renderProbe(force) {
    var all = visibleButtons().map(btnLabel).concat(cfg.clickList)
      .filter(function (v, i, a) { return a.indexOf(v) === i; }).slice(0, 50);
    var sig = all.join("|") + "#" + cfg.clickList.join("|");
    if (!force && sig === probeSig) return;
    probeSig = sig;
    var keepTop = probeBox.scrollTop;
    setHTML(probeBox, "");
    if (!all.length) { probeBox.textContent = "(không thấy nút nào)"; return; }
    all.forEach(function (l) {
      var on = cfg.clickList.indexOf(l) >= 0;
      var b = el("button", "hts-btn" + (on ? " on" : ""), (on ? "\u2714 Tự bấm: " : "") + l);
      b.onclick = function () {
        var k = cfg.clickList.indexOf(l);
        if (k >= 0) cfg.clickList.splice(k, 1); else cfg.clickList.push(l);
        save(); renderProbe(true);
      };
      probeBox.appendChild(b);
    });
    probeBox.scrollTop = keepTop;
  }
  var probeBtn = mkBtn("Dò nút ngay", function () { renderProbe(true); });
  var resetBtn = mkBtn("Đặt lại theo dõi ván", function () {
    resetGameTrack();
    clearAll(); lastKey = "";
    if (sf) sf.postMessage("ucinewgame");
    status("đã đặt lại theo dõi ván");
  });

  var resetUiBtn = mkBtn("Khôi phục cỡ & vị trí UI", function () {
    cfg.px = null; cfg.py = null; cfg.pw = null; cfg.ph = null;
    cfg.fx = null; cfg.fy = null; cfg.sx = null; cfg.sy = null; cfg.sw = null; cfg.sh = null;
    save();
    panel.style.left = ""; panel.style.top = ""; panel.style.right = ""; panel.style.bottom = "";
    panel.style.width = ""; panel.style.height = ""; panel.style.maxHeight = "";
    if (studyBox) {
      delete studyBox.dataset.userPlaced;
      studyBox.style.left = ""; studyBox.style.top = ""; studyBox.style.width = ""; studyBox.style.height = "";
      positionStudyBox();
    }
    if (cfg.mode !== "study" || !studyBox || studyBox.style.display === "none") restoreFlowerPosition();
    status("đã khôi phục vị trí mặc định");
  });

  // Công cụ FEN / PGN / Sao lưu JSON
  function copyText(text, label) {
    if (!text) { fail("không có dữ liệu " + label); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        status("đã sao chép " + label);
      }, function () {
        fallbackCopy(text, label);
      });
    } else fallbackCopy(text, label);
  }
  function fallbackCopy(text, label) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      ta.remove();
      if (ok) status("đã sao chép " + label);
      else fail("không tự sao chép được " + label);
    } catch (e) { fail("không tự sao chép được " + label); }
  }
  function currentFen() {
    var board = getBoard();
    if (!board) return "";
    var b = readBoard(board);
    var white = isWhite(board), userTurn = myTurn(board, b, white);
    var stm = userTurn ? white : !white;
    var cs = castleStr(), ep = epSquare(board, b, stm);
    return b.place + " " + (stm ? "w" : "b") + " " + cs + " " + ep + " " + T.half + " " + T.full;
  }
  function readDomTokens() {
    var list = document.querySelector("wc-simple-move-list, .move-list");
    if (!list) return [];
    var nodes = [].slice.call(list.querySelectorAll(".node, [data-ply], .move-text-component"));
    return nodes.map(function (n) {
      var fig = n.querySelector("[data-figurine]");
      var pre = fig ? (fig.getAttribute("data-figurine") || "") : "";
      var t = txt(n).replace(/\s+/g, "");
      if (!t && !pre) return "";
      return (pre && t.indexOf(pre) !== 0) ? (pre + t) : t;
    }).filter(Boolean);
  }
  function readDomMoves() {
    var tokens = readDomTokens();
    if (!tokens.length) return "";
    var out = [], i;
    for (i = 0; i < tokens.length; i += 2) {
      out.push((Math.floor(i / 2) + 1) + ". " + tokens[i] + (tokens[i + 1] ? " " + tokens[i + 1] : ""));
    }
    return out.join(" ");
  }
  var cfgJsonInput = el("input", "hts-input");
  cfgJsonInput.placeholder = "Dán JSON cấu hình để nhập hoặc bấm Xuất";
  var copyFenBtn = mkBtn("Sao chép FEN", function () { copyText(currentFen(), "FEN"); });
  var copyMovesBtn = mkBtn("Sao chép nước đi", function () {
    var domM = readDomMoves();
    var m = domM || (T.moves.length ? T.moves.join(" ") : "");
    copyText(m, domM ? "nước đi (SAN)" : "nước đi (UCI)");
  });
  var copyRow = el("div", "hts-row");
  copyRow.appendChild(copyFenBtn); copyRow.appendChild(copyMovesBtn);

  var exportCfgBtn = mkBtn("Xuất JSON", function () {
    var j = JSON.stringify(cfg);
    cfgJsonInput.value = j;
    copyText(j, "cấu hình JSON");
  });
  var importCfgBtn = mkBtn("Nhập JSON", function () {
    var raw = cfgJsonInput.value.trim();
    if (!raw) { fail("chưa dán JSON cấu hình"); return; }
    try {
      var data = JSON.parse(raw);
      if (!data || typeof data !== "object") throw new Error("JSON không hợp lệ");
      var oldBg = cfg.bgUrl, oldEng = cfg.engine;
      Object.keys(DEF).forEach(function (k) {
        if (!(k in data)) return;
        if (k === "clickList") cfg[k] = Array.isArray(data[k]) ? data[k].slice(0, 100) : [];
        else if (k === "oppCache" || k === "secOpen") cfg[k] = (data[k] && typeof data[k] === "object") ? data[k] : {};
        else if (k === "sabo") cfg[k] = (data[k] === "lose" || data[k] === "draw") ? data[k] : "";
        else if (typeof DEF[k] === "boolean") cfg[k] = !!data[k];
        else if (typeof DEF[k] === "number") cfg[k] = isFinite(+data[k]) ? +data[k] : DEF[k];
        else if (DEF[k] === null) cfg[k] = (data[k] === null || isFinite(+data[k])) ? (data[k] === null ? null : +data[k]) : null;
        else cfg[k] = String(data[k]);
      });
      if (MODES.indexOf(cfg.mode) < 0) cfg.mode = "auto";
      if (!ENG[cfg.engine]) cfg.engine = "sf16";
      save(); bgInput.value = cfg.bgUrl; restorePanel(); restoreFlowerPosition(); refresh();
      if (cfg.bgUrl !== oldBg) applyBg(); else paintBg();
      if (cfg.engine !== oldEng) { clearAll(); lastKey = ""; loadEngine(cfg.engine, false); }
      renderProbe(true);
      status("đã nhập cấu hình thành công");
    } catch (e) { fail("JSON lỗi: " + e.message); }
  });
  var cfgRow = el("div", "hts-row");
  cfgRow.appendChild(exportCfgBtn); cfgRow.appendChild(importCfgBtn);

  var hotkeyLegend = el("div", "hts-legend",
    "Phím tắt: Space (đi 1 nước) · P (tạm dừng) · M (đổi chế độ) · H (ẩn/hiện gợi ý) · X (đóng menu). Giữ bông hoa 0.5s để ẩn/hiện nhanh.");

  var head = el("div");
  setHTML(head, '<div class="hts-title">胡桃 · Hồ Đào ❀</div><div class="hts-sub">Vãng Sinh Đường · Đường chủ đời thứ 77</div><div class="hts-quote">Ván này để Đường chủ lo~ ♪</div>');

  head.style.flex = "1";
  var closeBtn = el("button", "hts-x", "\u2715");
  closeBtn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  closeBtn.onclick = function () { setPanel(false); };
  var bar = el("div", "hts-head");
  bar.appendChild(head); bar.appendChild(closeBtn);
  panel.appendChild(bar);
  panel.appendChild(statusBox);
  panel.appendChild(evalBox);
  panel.appendChild(divider());

  var disclaimerText = el("div", "hts-legend",
    "Sản phẩm này được tạo ra và chia sẻ hoàn toàn vì mục đích học tập, nghiên cứu và giải trí cá nhân. " +
    "Tác giả không khuyến khích, không ủng hộ và không chịu bất kỳ trách nhiệm pháp lý hay thiệt hại nào phát sinh từ việc người dùng sử dụng bản mod này cho các mục đích vi phạm pháp luật, gian lận, phá hoại hoặc vi phạm điều khoản dịch vụ của bên thứ ba. " +
    "Mọi hành vi tải xuống và sử dụng đều do người dùng tự nguyện thực hiện và tự chịu hoàn toàn trách nhiệm.");
  var disclaimerSec = section("TUYÊN BỐ MIỄN TRỪ TRÁCH NHIỆM", false, [disclaimerText]);
  disclaimerSec.firstChild.style.fontWeight = "700";
  var creditBox = el("div", "hts-legend");
  creditBox.style.cssText = "margin-top:8px;text-align:center;user-select:text;";
  setHTML(creditBox, "tiktok: @nguyenlongco102<br>pls donate: zalopay 0393671885");

  // ===================== LỊCH SỬ VÁN ĐẤU & XEM LẠI =====================
  // Tự lưu ván (số ván tối đa tuỳ chỉnh, ván ghim không bị xoá và không tính vào giới hạn). Ván được dựng lại đầy đủ
  // từ bàn cờ + danh sách nước đi của trang nên không rơi nước dù bot/đối thủ đi nhanh hay vào giữa ván.
  // Xem lại bằng bàn cờ riêng, phân tích bằng engine riêng nên không làm gián đoạn bot đang chơi.
  var GKEY = "hts_games_v1";
  var CLS = {
    brilliant: { n: "Xuất sắc nhất", ic: "!!", col: "#1baca6" },
    great: { n: "Tuyệt vời", ic: "!", col: "#5c8bb0" },
    best: { n: "Tốt nhất", ic: "★", col: "#81b64c" },
    excellent: { n: "Rất tốt", ic: "✓", col: "#96bc4b" },
    good: { n: "Tốt", ic: "✓", col: "#a5b88a" },
    inaccuracy: { n: "Thiếu chính xác", ic: "?!", col: "#f7c631" },
    mistake: { n: "Sai lầm", ic: "?", col: "#e58f2a" },
    miss: { n: "Bỏ lỡ", ic: "✕", col: "#ff7769" },
    blunder: { n: "Sai nghiêm trọng", ic: "??", col: "#ca3431" }
  };
  var CLS_ORDER = ["brilliant", "great", "best", "excellent", "good", "inaccuracy", "mistake", "miss", "blunder"];
  var rvFxDelay = 0, rvKeyPly = "", rvKeyBadge = "", rvPrevWp = null, rvPrevCx = null, rvPrevPf = null, rvLastView = "", rvPinFx = null, rvFlipFx = false, rvClosing = false;
  var rvOv = null, rvR = null, rvPly = 0, rvFlip = false, rvView = "list", rvBusy = null, rvMsg = "", rvDel = 0;
  var rvWorker = null, rvBlobs = [], rvRun = 0;

  function gMax() { var v = Math.round(+cfg.gMax); return isFinite(v) ? Math.max(1, Math.min(500, v)) : 10; }
  function gamesLoad() { try { var a = JSON.parse(localStorage.getItem(GKEY)); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function gamesSorted(a) { return a.slice().sort(function (x, y) { return (y.t || 0) - (x.t || 0); }); }
  // giữ mọi ván ghim + gMax() ván mới nhất chưa ghim
  function gamesTrim(a) {
    var max = gMax(), n = 0;
    return gamesSorted(a).filter(function (g) { if (g.pin) return true; n++; return n <= max; });
  }
  // hết dung lượng localStorage: bỏ phần phân tích của ván cũ nhất (ưu tiên ván chưa ghim) thay vì mất cả ván
  function gamesSave(a, keepId) {
    var list = gamesSorted(a), i, v;
    for (;;) {
      try { localStorage.setItem(GKEY, JSON.stringify(list)); return true; } catch (e) {}
      v = null;
      for (i = list.length - 1; i >= 0 && !v; i--) if (list[i].rv && !list[i].pin && list[i].id !== keepId) v = list[i];
      for (i = list.length - 1; i >= 0 && !v; i--) if (list[i].rv && list[i].id !== keepId) v = list[i];
      if (!v) return false;
      delete v.rv;
    }
  }
  // chuỗi thắng hiện tại tính từ lịch sử: đếm các ván mới nhất có kết quả "win" liên tiếp (ván chưa có kết quả bị bỏ qua)
  function streakFromHistory() {
    var a = gamesSorted(gamesLoad()), n = 0, i;
    for (i = 0; i < a.length; i++) {
      if (!a[i].res) continue;
      if (a[i].res === "win") n++; else break;
    }
    return n;
  }
  // ghi kết quả (win/draw/lose) vào ván đang chơi trong lịch sử
  function markGameResult(r) {
    try {
      if (!T.gid) return;
      var a = gamesLoad(), i;
      for (i = 0; i < a.length; i++) if (a[i].id === T.gid) { a[i].res = r; gamesSave(a, a[i].id); return; }
    } catch (e) {}
  }
  function recordGame() {
    try {
      if (!T.fromStart || !T.gid || T.moves.length < 2) return;
      var a = gamesLoad(), i, rec = null, mv = T.moves.join(" ");
      for (i = 0; i < a.length; i++) if (a[i].id === T.gid) { rec = a[i]; break; }
      if (rec) {
        if (rec.mv.indexOf(mv) === 0) return;          // không có gì mới (hoặc ngắn hơn): tuyệt đối không ghi đè ván đã lưu
        rec.mv = mv; delete rec.rv; delete rec.acc;
      } else {
        var bd = getBoard();
        rec = { id: T.gid, t: T.gid, mv: mv, white: bd ? isWhite(bd) : true, opp: readOppElo() || null, eng: engineActive };
        a.push(rec);
      }
      gamesSave(gamesTrim(a), rec.id);
    } catch (e) {}
  }
  // TRACK-BEGIN
  // ---------- Theo dõi ván đầy đủ: không bao giờ rơi nước ----------
  function gridSame(x, y) {
    var r, c;
    for (r = 0; r < 8; r++) for (c = 0; c < 8; c++) if ((x[r][c] || "") !== (y[r][c] || "")) return false;
    return true;
  }
  // tìm chuỗi 1–3 nước hợp lệ đưa thế `st` tới đúng bàn cờ `target` (khi giữa 2 lần đọc có nhiều nước đi)
  function rvBridge(st, target, depth, want) {
    var L = rvLegal(st), i, n, sub;
    for (i = 0; i < L.length; i++) { n = rvMake(st, L[i]); if (gridSame(n.g, target) && (want === undefined || n.wtm === want)) return [rvUci(L[i])]; }
    if (depth > 1) for (i = 0; i < L.length; i++) {
      n = rvMake(st, L[i]); sub = rvBridge(n, target, depth - 1, want);
      if (sub) return [rvUci(L[i])].concat(sub);
    }
    return null;
  }
  function rvStateAfter(list) {
    var st = rvStart0(), k, m;
    for (k = 0; k < list.length; k++) { m = rvFind(st, list[k]); if (!m) return null; st = rvMake(st, m); }
    return st;
  }
  function rvNormSan(s) { return String(s).replace(/[+#!?]/g, "").replace(/=/g, "").replace(/0/g, "O").replace(/x/g, "").replace(/[\u2013\u2014]/g, "-"); }
  function rvSanFind(st, tok) {
    var legal = rvLegal(st), t = rvNormSan(tok), i;
    for (i = 0; i < legal.length; i++) if (rvNormSan(rvSan(st, legal[i], legal)) === t) return legal[i];
    return null;
  }
  // dựng cả ván từ danh sách nước (SAN) trên trang
  function domUci() {
    var toks = readDomTokens(), st = rvStart0(), out = [], k, m;
    if (!toks.length) return null;
    for (k = 0; k < toks.length; k++) {
      if (/^(1-0|0-1|1\/2-1\/2|\u00bd-\u00bd|\*)$/.test(toks[k])) break;
      m = rvSanFind(st, toks[k]);
      if (!m) return null;
      out.push(rvUci(m)); st = rvMake(st, m);
    }
    return { uci: out, st: st };
  }
  // vào giữa ván / tải lại trang / lỡ nước: lấy lại toàn bộ ván từ danh sách nước, chỉ nhận khi khớp bàn cờ hiện tại
  function adoptDom(g) {
    var r = domUci();
    if (!r || !r.uci.length || !gridSame(r.st.g, g)) return false;
    T.moves = r.uci; T.st = r.st; T.broken = false;
    if (!T.fromStart || !T.gid) {
      T.fromStart = true;
      var a = gamesLoad(), last = null, i, mv = T.moves.join(" ");
      for (i = 0; i < a.length; i++) if (!last || (a[i].t || 0) > (last.t || 0)) last = a[i];
      // tải lại trang giữa ván: nối tiếp ván đã lưu thay vì tạo bản trùng
      if (last && Date.now() - (last.t || 0) < 864e5 && (mv === last.mv || mv.indexOf(last.mv + " ") === 0)) T.gid = last.id;
      else T.gid = Date.now();
    }
    return true;
  }
  function trackMoves(g, dm, stmW) {
    var st = T.st, m, n, br, k;
    if (!st && T.fromStart) { st = rvStateAfter(T.moves); T.st = st; }
    if (st) {
      if (gridSame(st.g, g)) { T.broken = false; return; }                 // quay về đúng thế đã ghi (vd. xem lại nước cũ rồi thoát)
      if (dm) {
        m = rvFind(st, dm.uci);
        if (m) { n = rvMake(st, m); if (gridSame(n.g, g)) { T.moves.push(dm.uci); T.st = n; T.broken = false; return; } }
      }
      if (adoptDom(g)) return;                       // lỡ nhiều nước: danh sách nước của trang cho thứ tự chính xác
      br = rvBridge(st, g, 3, typeof stmW === "boolean" ? stmW : undefined);                       // không đọc được danh sách: dò chuỗi nước hợp lệ ngắn nhất
      if (br) {
        for (k = 0; k < br.length; k++) { st = rvMake(st, rvFind(st, br[k])); T.moves.push(br[k]); }
        T.st = st; T.broken = false; return;
      }
    }
    if (adoptDom(g)) return;
    if (st) T.broken = true;   // đang xem thế cũ / chưa khớp: giữ nguyên ván đã ghi, không ghi rác
  }
  // TRACK-END
  // RV-CORE-BEGIN
  // ---------- Lõi cờ nhỏ cho phần xem lại ván (nước hợp lệ, SAN, chiếu hết) ----------
  function rvStart0() {
    var g = [], rows = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR".split("/");
    rows.forEach(function (rw) {
      var a = [], k;
      for (k = 0; k < rw.length; k++) { var ch = rw.charAt(k); if (/\d/.test(ch)) { var z = +ch; while (z--) a.push(""); } else a.push(ch); }
      g.push(a);
    });
    return { g: g, wtm: true, cast: { K: 1, Q: 1, k: 1, q: 1 }, ep: null };
  }
  function rvPseudo(st) {
    var g = st.g, w = st.wtm, out = [], r, c, p, lp, i, rr, cc, x, d;
    function add(fr, fc, tr, tc, pr, fl) { out.push({ fr: fr, fc: fc, tr: tr, tc: tc, pr: pr || "", fl: fl || "" }); }
    function addP(fr, fc, tr, tc, fl) {
      if (tr === 0 || tr === 7) { "qrbn".split("").forEach(function (q) { add(fr, fc, tr, tc, q, fl); }); }
      else add(fr, fc, tr, tc, "", fl);
    }
    for (r = 0; r < 8; r++) for (c = 0; c < 8; c++) {
      p = g[r][c];
      if (!p || !isOwnPiece(p, w)) continue;
      lp = p.toLowerCase();
      if (lp === "p") {
        d = w ? -1 : 1; rr = r + d;
        if (rr >= 0 && rr < 8) {
          if (!g[rr][c]) {
            addP(r, c, rr, c, "");
            if (r === (w ? 6 : 1) && !g[r + 2 * d][c]) add(r, c, r + 2 * d, c, "", "dp");
          }
          for (i = -1; i <= 1; i += 2) {
            cc = c + i; if (cc < 0 || cc > 7) continue;
            x = g[rr][cc];
            if (x && !isOwnPiece(x, w)) addP(r, c, rr, cc, "");
            else if (!x && st.ep && st.ep.r === rr && st.ep.c === cc) add(r, c, rr, cc, "", "ep");
          }
        }
      } else if (lp === "n") {
        for (i = 0; i < 8; i++) {
          rr = r + STUDY_KNIGHT[i][0]; cc = c + STUDY_KNIGHT[i][1];
          if (rr < 0 || rr > 7 || cc < 0 || cc > 7) continue;
          x = g[rr][cc]; if (!x || !isOwnPiece(x, w)) add(r, c, rr, cc);
        }
      } else {
        var from = lp === "b" ? 4 : 0, to = lp === "r" ? 4 : 8;
        for (i = from; i < to; i++) {
          rr = r + STUDY_DIRS[i][0]; cc = c + STUDY_DIRS[i][1];
          while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
            x = g[rr][cc];
            if (x) { if (!isOwnPiece(x, w)) add(r, c, rr, cc); break; }
            add(r, c, rr, cc);
            if (lp === "k") break;
            rr += STUDY_DIRS[i][0]; cc += STUDY_DIRS[i][1];
          }
        }
        if (lp === "k" && r === (w ? 7 : 0) && c === 4 && !inCheck(g, w)) {
          var rk = w ? "R" : "r";
          if ((w ? st.cast.K : st.cast.k) && !g[r][5] && !g[r][6] && g[r][7] === rk &&
              !attackersOf(g, r, 5, !w).length && !attackersOf(g, r, 6, !w).length) add(r, 4, r, 6, "", "oo");
          if ((w ? st.cast.Q : st.cast.q) && !g[r][3] && !g[r][2] && !g[r][1] && g[r][0] === rk &&
              !attackersOf(g, r, 3, !w).length && !attackersOf(g, r, 2, !w).length) add(r, 4, r, 2, "", "ooo");
        }
      }
    }
    return out;
  }
  function rvMake(st, m) {
    var g = cloneGrid(st.g), w = st.wtm, p = g[m.fr][m.fc];
    g[m.fr][m.fc] = "";
    if (m.fl === "ep") g[m.fr][m.tc] = "";
    g[m.tr][m.tc] = m.pr ? (w ? m.pr.toUpperCase() : m.pr) : p;
    if (m.fl === "oo") { g[m.fr][5] = g[m.fr][7]; g[m.fr][7] = ""; }
    if (m.fl === "ooo") { g[m.fr][3] = g[m.fr][0]; g[m.fr][0] = ""; }
    var cs = { K: st.cast.K, Q: st.cast.Q, k: st.cast.k, q: st.cast.q };
    if (p === "K") { cs.K = 0; cs.Q = 0; }
    if (p === "k") { cs.k = 0; cs.q = 0; }
    if ((m.fr === 7 && m.fc === 7) || (m.tr === 7 && m.tc === 7)) cs.K = 0;
    if ((m.fr === 7 && m.fc === 0) || (m.tr === 7 && m.tc === 0)) cs.Q = 0;
    if ((m.fr === 0 && m.fc === 7) || (m.tr === 0 && m.tc === 7)) cs.k = 0;
    if ((m.fr === 0 && m.fc === 0) || (m.tr === 0 && m.tc === 0)) cs.q = 0;
    return { g: g, wtm: !w, cast: cs, ep: m.fl === "dp" ? { r: (m.fr + m.tr) / 2, c: m.fc } : null };
  }
  function rvLegal(st) {
    return rvPseudo(st).filter(function (m) { return !inCheck(rvMake(st, m).g, st.wtm); });
  }
  function rvUci(m) { return sqName(m.fr, m.fc) + sqName(m.tr, m.tc) + m.pr; }
  function rvFind(st, uci, legal) {
    var L = legal || rvLegal(st), i;
    for (i = 0; i < L.length; i++) if (rvUci(L[i]) === uci) return L[i];
    return null;
  }
  function rvSan(st, m, legal) {
    var p = st.g[m.fr][m.fc], lp = p.toLowerCase(), s;
    if (m.fl === "oo") s = "O-O";
    else if (m.fl === "ooo") s = "O-O-O";
    else {
      var capt = !!st.g[m.tr][m.tc] || m.fl === "ep";
      if (lp === "p") {
        s = capt ? String.fromCharCode(97 + m.fc) + "x" : "";
        s += sqName(m.tr, m.tc);
        if (m.pr) s += "=" + m.pr.toUpperCase();
      } else {
        s = lp.toUpperCase();
        var others = legal.filter(function (o) { return o !== m && st.g[o.fr][o.fc] === p && o.tr === m.tr && o.tc === m.tc; });
        if (others.length) {
          var sameF = others.some(function (o) { return o.fc === m.fc; }), sameR = others.some(function (o) { return o.fr === m.fr; });
          if (!sameF) s += String.fromCharCode(97 + m.fc);
          else if (!sameR) s += (8 - m.fr);
          else s += String.fromCharCode(97 + m.fc) + (8 - m.fr);
        }
        s += (capt ? "x" : "") + sqName(m.tr, m.tc);
      }
    }
    var n = rvMake(st, m);
    if (inCheck(n.g, n.wtm)) s += rvLegal(n).length ? "+" : "#";
    return s;
  }
  function rvPrepare(game) {
    var toks = String(game.mv || "").split(" ").filter(Boolean), st = rvStart0(), k;
    var R = { st: [st], mv: [], san: [], uci: [], g: game, n: 0, term: "", e: null };
    for (k = 0; k < toks.length; k++) {
      var legal = rvLegal(st), m = rvFind(st, toks[k], legal);
      if (!m) break;
      R.san.push(rvSan(st, m, legal)); R.mv.push(m); R.uci.push(toks[k]);
      st = rvMake(st, m); R.st.push(st);
    }
    R.n = R.mv.length;
    if (!rvLegal(R.st[R.n]).length) R.term = inCheck(R.st[R.n].g, R.st[R.n].wtm) ? "mate" : "stalemate";
    return R;
  }
  // RV-CORE-END

  // ---------- Phân tích bằng engine riêng ----------
  function rvKill() {
    rvRun++;
    if (rvWorker) { try { rvWorker.terminate(); } catch (e) {} rvWorker = null; }
    while (rvBlobs.length) { try { URL.revokeObjectURL(rvBlobs.pop()); } catch (e) {} }
  }
  // Mỗi vị trí lưu: [điểm cp (góc nhìn Trắng), chiếu hết (Trắng), nước tốt nhất, biến chính, cp nước nhì, chiếu hết nước nhì, nước nhì]
  function rvAnalyze(R, ms, onProg, onDone, onFail, opts) {
    opts = opts || {};
    var esrc = opts.src || engSrc;
    if (!esrc) { onFail("engine chưa tải xong, thử lại sau ít giây"); return; }
    rvKill();
    var run = rvRun, n = R.n, i = 0, out = [], lines = {}, w, timer = 0, started = false;
    try {
      var jsUrl = URL.createObjectURL(new Blob([esrc.js], { type: "application/javascript" }));
      rvBlobs.push(jsUrl);
      var wu = jsUrl;
      if (esrc.wasm) {
        var wurl = URL.createObjectURL(new Blob([esrc.wasm], { type: "application/wasm" }));
        rvBlobs.push(wurl); wu = jsUrl + "#" + encodeURIComponent(wurl);
      }
      w = new Worker(wu); rvWorker = w;
    } catch (e) { onFail("không tạo được engine phân tích: " + e.message); return; }
    function fail(m) { if (run !== rvRun) return; clearTimeout(timer); rvKill(); onFail(m); }
    function arm() { clearTimeout(timer); timer = setTimeout(function () { fail("engine phân tích không phản hồi"); }, ms + 20000 + (started ? 0 : (opts.init || 40000))); }
    function next() {
      if (run !== rvRun) return;
      if (i > n) { clearTimeout(timer); rvKill(); onDone(out); return; }
      onProg(i, n);
      if (i === n && R.term) {
        out.push([R.term === "mate" ? (R.st[n].wtm ? -10000 : 10000) : 0, null, "", "", null, null, ""]);
        i++; next(); return;
      }
      lines = {};
      w.postMessage("position startpos" + (i ? " moves " + R.uci.slice(0, i).join(" ") : ""));
      w.postMessage("go movetime " + ms);
      arm();
    }
    w.onerror = function (e) { fail("engine phân tích lỗi: " + (e && e.message ? e.message : "bị chặn")); };
    w.onmessage = function (ev) {
      if (run !== rvRun) return;
      var line = String(ev.data);
      if (line === "uciok") {
        w.postMessage("setoption name MultiPV value " + (opts.mpv || 2));
        w.postMessage("setoption name Skill Level value 20");
        w.postMessage("isready"); return;
      }
      if (line === "readyok") { if (!started) { started = true; w.postMessage("ucinewgame"); next(); } return; }
      if (line.indexOf("info") === 0) {
        if (/ (lowerbound|upperbound)/.test(line)) return;
        var sm = line.match(/ score (cp|mate) (-?\d+)/), pm = line.match(/ pv ((?:[a-h][1-8][a-h][1-8][qrbn]?\s*)+)/), mp = line.match(/ multipv (\d+)/), dp = line.match(/ depth (\d+)/);
        if (sm && pm) lines[mp ? +mp[1] : 1] = { cp: sm[1] === "cp" ? +sm[2] : null, mate: sm[1] === "mate" ? +sm[2] : null, pv: pm[1].trim().split(/\s+/), d: dp ? +dp[1] : 0 };
        return;
      }
      if (line.indexOf("bestmove") === 0) {
        var l1 = lines[1], l2 = lines[2], sg = (i % 2 === 0) ? 1 : -1;
        var bm = (line.match(/^bestmove ([a-h][1-8][a-h][1-8][qrbn]?)/) || [])[1] || "";
        if (!l1) out.push([0, null, bm, bm, null, null, ""]);
        else out.push([
          l1.mate === null ? sg * l1.cp : null, l1.mate !== null ? sg * l1.mate : null, l1.pv[0] || bm, l1.pv.slice(0, 6).join(" "),
          l2 && l2.mate === null ? sg * l2.cp : null, l2 && l2.mate !== null ? sg * l2.mate : null, l2 ? l2.pv[0] : "", l1.d || 0
        ]);
        i++; next();
      }
    };
    w.postMessage("uci");
    arm();
  }

  // ---------- Chấm điểm nước đi ----------
  function wpWhite(c, m) { if (m !== null && m !== undefined) return m > 0 ? 100 : 0; return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1); }
  function rvIsSac(R, i) {
    var st = R.st[i], mv = R.mv[i], w = st.wtm, p = st.g[mv.fr][mv.fc], lp = p.toLowerCase();
    if (lp === "p" || lp === "k") return false;
    var cap = st.g[mv.tr][mv.tc], cv = cap ? STUDY_VAL[cap.toLowerCase()] : 0;
    if (cv >= STUDY_VAL[lp]) return false;
    if (!isThreatened(R.st[i + 1].g, mv.tr, mv.tc, w)) return false;
    if (isThreatened(st.g, mv.fr, mv.fc, w)) return false;
    return true;
  }
  function rvClassify(R, E) {
    var n = R.n, i;
    R.e = E; R.cls = []; R.loss = []; R.wpb = [];
    for (i = 0; i <= n; i++) R.wpb[i] = wpWhite(E[i][0], E[i][1]);
    var sumW = 0, nW = 0, sumB = 0, nB = 0;
    R.cnt = { w: {}, b: {} };
    for (i = 0; i < n; i++) {
      var white = R.st[i].wtm, e0 = E[i];
      var b0 = white ? R.wpb[i] : 100 - R.wpb[i], a1 = white ? R.wpb[i + 1] : 100 - R.wpb[i + 1];
      var isBest = R.uci[i] === e0[2];
      var loss = isBest ? 0 : Math.max(0, b0 - a1), cls, prevLoss = i > 0 ? R.loss[i - 1] : 0;
      if (isBest) cls = "best";
      else if (loss <= 2) cls = "excellent";
      else if (loss <= 5) cls = "good";
      else if (loss <= 10) cls = "inaccuracy";
      else if (loss <= 20) cls = "mistake";
      else cls = "blunder";
      if ((cls === "inaccuracy" || cls === "mistake") && prevLoss >= 15 && loss >= 8) cls = "miss";
      if (isBest && (e0[4] !== null || e0[5] !== null)) {
        var w2 = wpWhite(e0[4], e0[5]); w2 = white ? w2 : 100 - w2;
        if (b0 - w2 >= 15 && b0 < 98) cls = "great";
      }
      if ((isBest || loss <= 2) && b0 <= 90 && a1 >= 45 && rvIsSac(R, i)) cls = "brilliant";
      R.cls[i] = cls; R.loss[i] = loss;
      var acc = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
      if (white) { sumW += acc; nW++; } else { sumB += acc; nB++; }
      var side = white ? R.cnt.w : R.cnt.b;
      side[cls] = (side[cls] || 0) + 1;
    }
    R.acc = { w: nW ? Math.round(sumW / nW * 10) / 10 : null, b: nB ? Math.round(sumB / nB * 10) / 10 : null };
  }

  // ---------- Giải thích ----------
  function rvEvTxt(e) {
    if (e[1] !== null) return (e[1] > 0 ? "Trắng" : "Đen") + " chiếu hết sau " + Math.abs(e[1]);
    if (Math.abs(e[0]) >= 9000) return e[0] > 0 ? "Trắng chiếu hết" : "Đen chiếu hết";
    var v = e[0] / 100; return (v > 0 ? "+" : "") + v.toFixed(2);
  }
  function rvEvShort(e) {
    if (e[1] !== null) return "#" + Math.abs(e[1]);
    if (Math.abs(e[0]) >= 9000) return "#";
    var v = e[0] / 100; return (v > 0 ? "+" : "") + v.toFixed(1);
  }
  function rvCap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function rvPvSan(st, pvStr, maxN, ply) {
    var toks = String(pvStr || "").split(" ").filter(Boolean), cur = st, out = [], k;
    var num = Math.floor(ply / 2) + 1;
    for (k = 0; k < toks.length && k < (maxN || 4); k++) {
      var legal = rvLegal(cur), m = rvFind(cur, toks[k], legal);
      if (!m) break;
      var s = rvSan(cur, m, legal);
      if (cur.wtm) out.push((num) + ". " + s); else { out.push((k === 0 ? num + "... " : "") + s); num++; }
      cur = rvMake(cur, m);
    }
    return out.join(" ");
  }
  function rvExplain(R, i) {
    var st = R.st[i], white = st.wtm, who = white ? "Trắng" : "Đen", lines = [], uciPlayed = R.uci[i];
    var mine = (!!R.g.white === white) ? "Bạn" : "Đối thủ";
    var step = applyStudyMove(st.g, uciPlayed, white), wasChk = inCheck(st.g, white);
    var intent = step ? describeFollowMove(st.g, step, white, wasChk) : R.san[i];
    if (!R.e) return { title: R.san[i], col: "#e8e6e3", lines: [
      "1. Mục đích trực tiếp: " + intent + ".",
      "2. Ý đồ chiến thuật / chiến lược: " + (step && step.cap ? "đổi quân và thay đổi tương quan lực lượng." : "cải thiện vị trí, phát triển quân và tạo sức ép."),
      "3. Phản hồi dự kiến của đối thủ: chưa có phân tích engine; bấm “Phân tích ván cờ” để xem nước đáp tốt nhất.",
      "4. Đánh giá rủi ro: " + (step && isThreatened(step.g, step.u.tr, step.u.tc, white) ? "quân vừa đi có thể bị tấn công." : "chưa thấy quân vừa đi bị đe doạ ngay.")
    ] };
    var cls = R.cls[i], C = CLS[cls], loss = R.loss[i], e0 = R.e[i], e1 = R.e[i + 1];
    var b0 = white ? R.wpb[i] : 100 - R.wpb[i], a1 = white ? R.wpb[i + 1] : 100 - R.wpb[i + 1];
    var bm = e0[2] ? rvFind(st, e0[2]) : null, bestSan = bm ? rvSan(st, bm, rvLegal(st)) : (e0[2] || "?");
    var direct = intent, strategy = "cải thiện vị trí quân và phối hợp thế trận";
    if (step) {
      if (step.cap) strategy = "ăn quân để thay đổi tương quan lực lượng";
      else if (step.castle) strategy = "nhập thành, đưa Vua tới nơi an toàn và kết nối Xe";
      else if (inCheck(step.g, !white)) strategy = "chiếu Vua, buộc đối thủ phải xử lý mối đe doạ";
      else if (/[nb]/i.test(step.moved) && (step.u.fr === (white ? 7 : 0))) strategy = "phát triển quân nhẹ và tăng kiểm soát trung tâm";
    }
    var response = "chưa xác định nước đáp tốt nhất";
    if (e1 && e1[2] && i + 1 < R.st.length) {
      var repMove = rvFind(R.st[i + 1], e1[2]);
      if (repMove) response = rvSan(R.st[i + 1], repMove, rvLegal(R.st[i + 1])) + " — engine chọn để duy trì thế tốt hoặc phản công";
    }
    var risk = step && isThreatened(step.g, step.u.tr, step.u.tc, white) ? "quân vừa đi đang bị tấn công; kiểm tra xem có đủ bảo vệ không" : "chưa thấy quân vừa đi bị tấn công ngay";
    lines.push("1. Mục đích trực tiếp: " + direct + ".");
    lines.push("2. Ý đồ chiến thuật / chiến lược: " + strategy + ".");
    lines.push("3. Phản hồi dự kiến của đối thủ: " + response + ".");
    lines.push("4. Đánh giá rủi ro: " + risk + ".");
    var bad = cls === "inaccuracy" || cls === "mistake" || cls === "miss" || cls === "blunder";
    if (cls === "brilliant") lines.push("Vì sao: thí quân nhưng engine vẫn thấy thế cờ tốt cho " + who + " — nước đi sâu, khó nhìn ra.");
    else if (cls === "great") {
      var w2 = wpWhite(e0[4], e0[5]); w2 = white ? w2 : 100 - w2;
      lines.push("Vì sao: gần như là nước duy nhất giữ được thế; nước tốt thứ hai kém hơn khoảng " + Math.round(b0 - w2) + "% cơ hội thắng.");
    }
    else if (cls === "best") lines.push("Vì sao: trùng với nước engine chọn.");
    else if (cls === "excellent" || cls === "good") lines.push(loss < 0.5 ? "Vì sao: điểm số gần như ngang nước engine chọn (" + bestSan + "), chỉ khác cách triển khai." : "Vì sao: gần bằng nước tốt nhất (chỉ kém " + loss.toFixed(1) + "%), engine hơi ưu tiên " + bestSan + ".");
    else {
      lines.push("Vì sao bị đánh giá “" + C.n + "”: mất khoảng " + Math.round(loss) + "% cơ hội thắng.");
      var rs = [];
      if (cls === "miss") rs.push("đối thủ vừa đi sai nhưng nước này không tận dụng được");
      if (e1[1] !== null && (white ? e1[1] < 0 : e1[1] > 0)) rs.push("cho phép đối thủ chiếu hết sau " + Math.abs(e1[1]) + " nước");
      if (step && !(step.cap && STUDY_VAL[step.cap.toLowerCase()] >= STUDY_VAL[step.landed.toLowerCase()]) && isThreatened(step.g, step.u.tr, step.u.tc, white)) {
        var hasDef = attackersOf(step.g, step.u.tr, step.u.tc, white).length > 0;
        rs.push(STUDY_NAME[step.landed.toLowerCase()] + " vừa đi tới " + step.u.toSq + " bị đe doạ" + (hasDef ? " và không đủ bảo vệ" : " mà không có quân bảo vệ"));
      }
      var rp = e1[2];
      if (rp && i + 1 < R.st.length) {
        var st1 = R.st[i + 1], rstep = applyStudyMove(st1.g, rp, !white);
        if (rstep) {
          var rm = rvFind(st1, rp), rsan = rm ? rvSan(st1, rm, rvLegal(st1)) : rp;
          if (rstep.cap) rs.push("đối thủ có thể đáp " + rsan + ", ăn " + STUDY_NAME[rstep.cap.toLowerCase()] + " tại " + rstep.u.toSq);
          else if (inCheck(rstep.g, white)) rs.push("đối thủ có thể đáp " + rsan + ", chiếu Vua");
        }
      }
      var bstep = bm ? applyStudyMove(st.g, e0[2], white) : null;
      if (e0[1] !== null && (white ? e0[1] > 0 : e0[1] < 0)) rs.push("bỏ lỡ đường chiếu hết sau " + Math.abs(e0[1]) + " nước bằng " + bestSan);
      else if (bstep && bstep.cap && STUDY_VAL[bstep.cap.toLowerCase()] >= 3) rs.push("bỏ lỡ cơ hội ăn " + STUDY_NAME[bstep.cap.toLowerCase()] + " bằng " + bestSan);
      if (!rs.length || (rs.length === 1 && cls === "miss")) rs.push("thế cờ xấu đi: nước này nhường quyền chủ động hoặc vị trí quân kém hơn nước engine chọn");
      rs.forEach(function (r) { lines.push("• " + rvCap(r)); });
    }
    if (cls !== "best" && cls !== "brilliant" && cls !== "great" && e0[2]) {
      lines.push("👉 Lẽ ra nên đi: " + bestSan + (e0[3] ? "  (biến chính: " + rvPvSan(st, e0[3], 4, i) + ")" : ""));
      var mm = e0[2].match(/^([a-h][1-8])([a-h][1-8])([qrbn]?)/);
      if (mm && bad) {
        var keep = studyThreat; studyThreat = null;
        try {
          var sc = e0[1] === null ? (white ? e0[0] : -e0[0]) : null, mt = e0[1] !== null ? (white ? e0[1] : -e0[1]) : null;
          var ex = buildStudyExplanation(st.g, white, mine === "Đối thủ", mm, e0[3] ? e0[3].split(" ") : [], sc, mt);
          ex.text.split("\n").slice(0, 4).forEach(function (l) { if (l) lines.push(l); });
        } catch (x) {} finally { studyThreat = keep; }
      }
    }
    return { title: R.san[i] + " — " + C.n, col: C.col, ic: C.ic, lines: lines };
  }

  // ---------- Vẽ bàn cờ / biểu đồ ----------
  var RV_GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
  function rvBoardSvg(R, ply, flip) {
    var st = R.st[ply], s = '<svg viewBox="0 0 80 80" class="hts-rv-svg">', r, c;
    function X(cc) { return (flip ? 7 - cc : cc) * 10; }
    function Y(rr) { return (flip ? 7 - rr : rr) * 10; }
    var last = ply > 0 ? R.mv[ply - 1] : null;
    for (r = 0; r < 8; r++) for (c = 0; c < 8; c++) {
      s += '<rect x="' + X(c) + '" y="' + Y(r) + '" width="10" height="10" fill="' + ((r + c) % 2 ? "#769656" : "#eeeed2") + '"/>';
      if (last && ((r === last.fr && c === last.fc) || (r === last.tr && c === last.tc)))
        s += '<rect x="' + X(c) + '" y="' + Y(r) + '" width="10" height="10" class="hts-rv-hl" fill="#f5f682" fill-opacity=".62"/>';
    }
    var colI = flip ? 7 : 0, rowI = flip ? 0 : 7;
    for (r = 0; r < 8; r++) s += '<text x="' + (X(colI) + 0.8) + '" y="' + (Y(r) + 2.9) + '" font-size="2.6" font-weight="700" fill="' + ((r + colI) % 2 ? "#eeeed2" : "#769656") + '">' + (8 - r) + '</text>';
    for (c = 0; c < 8; c++) s += '<text x="' + (X(c) + 9.3) + '" y="' + (Y(rowI) + 9.3) + '" font-size="2.6" font-weight="700" text-anchor="end" fill="' + ((rowI + c) % 2 ? "#eeeed2" : "#769656") + '">' + String.fromCharCode(97 + c) + '</text>';
    if (last && R.e) {
      var cl = R.cls[ply - 1];
      if (cl === "inaccuracy" || cl === "mistake" || cl === "miss" || cl === "blunder") {
        var bu = parseUciMove(R.e[ply - 1][2]);
        if (bu) {
          var x1 = X(bu.fc) + 5, y1 = Y(bu.fr) + 5, x2 = X(bu.tc) + 5, y2 = Y(bu.tr) + 5;
          var dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / L, uy = dy / L;
          var tx = x2 - ux * 1.2, ty = y2 - uy * 1.2, bx = tx - ux * 3.4, by = ty - uy * 3.4;
          s += '<g class="hts-rv-ar" fill="#81b64c" stroke="#81b64c" opacity=".88"><line class="hts-rv-al" data-len="' + Math.sqrt((bx - x1) * (bx - x1) + (by - y1) * (by - y1)).toFixed(2) + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + bx + '" y2="' + by + '" stroke-width="2.1" stroke-linecap="round"/>' +
               '<polygon class="hts-rv-ah" stroke="none" points="' + tx + ',' + ty + ' ' + (bx - uy * 2.3) + ',' + (by + ux * 2.3) + ' ' + (bx + uy * 2.3) + ',' + (by - ux * 2.3) + '"/></g>';
        }
      }
    }
    for (r = 0; r < 8; r++) for (c = 0; c < 8; c++) {
      var ch = st.g[r][c]; if (!ch) continue;
      var isW = ch === ch.toUpperCase();
      s += '<text data-pc="' + r + ',' + c + '" x="' + (X(c) + 5) + '" y="' + (Y(r) + 7.8) + '" font-size="8.6" text-anchor="middle" font-family="\'Segoe UI Symbol\',\'Noto Sans Symbols 2\',\'DejaVu Sans\',serif" fill="' + (isW ? "#fff" : "#1d1d1d") + '" stroke="' + (isW ? "#222" : "#cfcfcf") + '" stroke-width="' + (isW ? ".5" : ".22") + '" paint-order="stroke">' + RV_GLYPH[ch.toLowerCase()] + '\uFE0E</text>';
    }
    if (last && R.cls) {
      var C = CLS[R.cls[ply - 1]];
      s += '<g class="hts-rv-bdg"><circle cx="' + (X(last.tc) + 8.3) + '" cy="' + (Y(last.tr) + 1.7) + '" r="3.3" fill="' + C.col + '" stroke="#fff" stroke-width=".35"/>' +
           '<text x="' + (X(last.tc) + 8.3) + '" y="' + (Y(last.tr) + 2.95) + '" font-size="3.4" font-weight="800" text-anchor="middle" fill="#fff">' + C.ic + '</text></g>';
    }
    return s + '</svg>';
  }
  function rvGraphSvg(R, ply) {
    var n = R.n, W = 300, H = 56, i, pts = "M0," + H;
    for (i = 0; i <= n; i++) pts += " L" + (n ? i / n * W : 0).toFixed(1) + "," + (H * (1 - R.wpb[i] / 100)).toFixed(1);
    pts += " L" + W + "," + H + " Z";
    var cx = n ? ply / n * W : 0;
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" class="hts-rv-gr"><rect width="' + W + '" height="' + H + '" fill="#403d39"/><path d="' + pts + '" fill="#e8e6e3"/>' +
           '<line x1="0" y1="' + H / 2 + '" x2="' + W + '" y2="' + H / 2 + '" stroke="#81b64c" stroke-width=".8" stroke-dasharray="3 3"/>' +
           '<line x1="' + cx + '" y1="0" x2="' + cx + '" y2="' + H + '" stroke="#f7c631" stroke-width="1.6" class="hts-rv-cur"/></svg>';
  }

  // ---------- Giao diện ----------
  function rvOpen() {
    if (rvOv && rvClosing) rvCloseNow();
    if (rvOv) return;
    rvOv = el("div", "hts-rv");
    rvLastView = ""; rvKeyPly = ""; rvKeyBadge = ""; rvPrevWp = null; rvPrevCx = null; rvPrevPf = null;
    uiRoot.appendChild(rvOv);
    rvOv.addEventListener("click", rvClick);
    rvOv.addEventListener("change", function (e) {
      var t = e.target; if (t && t.getAttribute && t.getAttribute("data-a") === "gmin") rvSetMax(t.value);
    });
    window.addEventListener("keydown", rvKey, true);
    rvView = "list"; rvR = null; rvMsg = "";
    rvRender();
    rvAnim(rvOv, [{ opacity: 0, transform: "translateY(28px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 260 });
  }
  function rvClose() {
    if (!rvOv || rvClosing) return;
    if (rvFxOn()) {
      var done = false, fin = function () { if (done) return; done = true; rvCloseNow(); };
      rvClosing = true; rvOv.style.pointerEvents = "none";
      var an = rvAnim(rvOv, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(28px) scale(.98)" }], { duration: 210, easing: "cubic-bezier(0.4,0,1,1)", fill: "forwards" });
      if (an) { an.onfinish = fin; setTimeout(fin, 320); return; }
    }
    rvCloseNow();
  }
  function rvCloseNow() {
    rvClosing = false;
    rvKill(); rvBusy = null;
    window.removeEventListener("keydown", rvKey, true);
    if (rvOv) { rvOv.remove(); rvOv = null; }
    rvR = null; rvView = "list";
    syncs.forEach(function (f) { try { f(); } catch (e) {} });
  }
  function rvKey(e) {
    if (!rvOv || rvClosing) return;
    var k = e.key;
    if (k === "Escape") { rvClose(); e.preventDefault(); e.stopPropagation(); return; }
    if (rvView === "game" && rvR) {
      if (k === "ArrowLeft") rvGo(rvPly - 1);
      else if (k === "ArrowRight") rvGo(rvPly + 1);
      else if (k === "ArrowUp" || k === "Home") rvGo(0);
      else if (k === "ArrowDown" || k === "End") rvGo(rvR.n);
      else return;
      e.preventDefault(); e.stopPropagation();
    }
  }
  function rvGo(p) {
    if (!rvR) return;
    var prev = rvPly;
    rvPly = Math.max(0, Math.min(rvR.n, p));
    rvFxDelay = Math.abs(rvPly - prev) === 1 ? rvDurMs() : 0;
    rvRender();
    if (rvPly !== prev) { try { rvMoveFx(prev, rvPly); } catch (e) {} }
  }
  // Hiệu ứng trượt quân khi xem lại (chỉ khi đi/lùi đúng 1 nước): đường thẳng tâm→tâm,
  // easing cubic-bezier(0.2,0.8,0.2,1), quân đang đi nằm lớp trên cùng, không mờ/vệt/phóng to.
  // Nhập thành: Vua + Xe cùng bắt đầu, cùng thời lượng, cùng easing.
  function rvMoveFx(prev, ply) {
    if (!rvOv || !rvR || rvView !== "game" || Math.abs(ply - prev) !== 1) return;
    var d = rvDurMs(); if (d <= 0) return;
    var svg = rvOv.querySelector(".hts-rv-svg"); if (!svg) return;
    var fwd = ply > prev, m = rvR.mv[fwd ? prev : ply];
    if (!m) return;
    function X(c) { return (rvFlip ? 7 - c : c) * 10; }
    function Y(r) { return (rvFlip ? 7 - r : r) * 10; }
    var pend = [];
    // (rr,cc) = ô đích cuối cùng đang hiển thị; (sr,sc) = ô xuất phát của hiệu ứng
    function slide(rr, cc, sr, sc, pawn) {
      var real = svg.querySelector('text[data-pc="' + rr + "," + cc + '"]');
      if (!real) return;
      var ghost = real.cloneNode(true);
      ghost.removeAttribute("data-pc");
      if (pawn) ghost.textContent = RV_GLYPH.p + "\uFE0E";
      ghost.style.pointerEvents = "none";
      pend.push({ real: real, ghost: ghost, dx: X(sc) - X(cc), dy: Y(sr) - Y(rr) });
    }
    if (fwd) slide(m.tr, m.tc, m.fr, m.fc, !!m.pr);
    else slide(m.fr, m.fc, m.tr, m.tc, false);
    if (m.fl === "oo") { if (fwd) slide(m.fr, 5, m.fr, 7, false); else slide(m.fr, 7, m.fr, 5, false); }
    if (m.fl === "ooo") { if (fwd) slide(m.fr, 3, m.fr, 0, false); else slide(m.fr, 0, m.fr, 3, false); }
    // thêm ghost vào cuối SVG (= lớp trên cùng) và chạy cùng lúc
    pend.forEach(function (o) {
      o.real.style.opacity = "0";
      svg.appendChild(o.ghost);
    });
    pend.forEach(function (o) {
      function done() { if (o.ghost.parentNode) o.ghost.remove(); o.real.style.opacity = ""; }
      try {
        var an = o.ghost.animate(
          [{ transform: "translate(" + o.dx + "px," + o.dy + "px)" }, { transform: "translate(0px,0px)" }],
          { duration: d, easing: MF_EASE, fill: "forwards" });
        an.onfinish = done; an.oncancel = done;
      } catch (e) { done(); }
    });
  }
  function rvFmtDate(t) {
    var d = new Date(t), p = function (x) { return (x < 10 ? "0" : "") + x; };
    return p(d.getDate()) + "/" + p(d.getMonth() + 1) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function rvOpenGame(id) {
    var a = gamesLoad(), g = null, i;
    for (i = 0; i < a.length; i++) if (a[i].id === id) g = a[i];
    if (!g) return;
    var R = rvPrepare(g);
    if (g.rv && g.rv.e && g.rv.e.length === R.n + 1) { try { rvClassify(R, g.rv.e); R.rvi = g.rv; } catch (e) { R.e = null; } }
    rvR = R; rvPly = 0; rvFlip = !g.white; rvView = "game"; rvBusy = null; rvMsg = "";
    rvRender();
  }
  // ---------- Engine cho chế độ Chuyên gia (Stockfish mới nhất) ----------
  var rvExpSrc = null;
  function rvGm(url, type, onprog, ok, err) {
    try {
      GM_xmlhttpRequest({
        method: "GET", url: url, responseType: type, onprogress: onprog || undefined,
        onload: function (r) { if (r.status >= 400 || (type === "arraybuffer" ? !r.response : !r.responseText)) err("HTTP " + r.status); else ok(r); },
        onerror: function () { err("lỗi mạng"); }, ontimeout: function () { err("quá thời gian"); }
      });
    } catch (e) { err(e.message || String(e)); }
  }
  // ưu tiên: bản Cực hạn đã tải -> bản mới nhất (lite) lấy từ GitHub, lưu IndexedDB -> SF19 lite dự phòng
  function rvExpertSource(say, cb, fail, alive) {
    function use(s) { if (alive()) cb(s); }
    function bad(m) { if (alive()) fail(m); }
    function dl(ver, jsU, wU, canSave) {
      var t0 = Date.now(), last = 0;
      say("đang tải Stockfish " + ver + "...");
      rvGm(wU, "arraybuffer", function (pg) {
        if (!alive() || !pg || !pg.total) return;
        var now = Date.now(); if (now - last < 400) return; last = now;
        say("đang tải Stockfish " + ver + ": " + Math.round(pg.loaded / pg.total * 100) + "%");
      }, function (wr) {
        if (!alive()) return;
        say("đang tải mã engine...");
        rvGm(jsU, "text", null, function (jr) {
          var rec = { ver: ver, js: jr.responseText, wasm: wr.response };
          rvExpSrc = { js: rec.js, wasm: rec.wasm, label: "Stockfish " + ver + " (lite)", ver: ver };
          if (canSave) idbPut("exp", rec, function () {});
          use(rvExpSrc);
        }, function (m) { bad("không tải được mã engine (" + m + ")"); });
      }, function (m) { bad("không tải được Stockfish " + ver + " (" + m + ")"); });
    }
    function fallback() {
      if (!alive()) return;
      if (rvExpSrc) return use(rvExpSrc);
      idbGet("exp", function (err, rec) {
        if (!alive()) return;
        if (!err && rec && rec.js && rec.wasm) { rvExpSrc = { js: rec.js, wasm: rec.wasm, label: "Stockfish " + rec.ver + " (lite)", ver: rec.ver }; return use(rvExpSrc); }
        dl("19.0.1", SF19_JS, SF19_WASM, true);
      });
    }
    function viaGithub() {
      say("đang kiểm tra Stockfish mới nhất...");
      rvGm("https://api.github.com/repos/nmrugg/stockfish.js/releases/latest", "text", null, function (r) {
        if (!alive()) return;
        var ver = "", jsU = "", wU = "";
        try {
          var j = JSON.parse(r.responseText); ver = String(j.tag_name || "").replace(/^v/, "");
          (j.assets || []).forEach(function (x) {
            if (/lite-single\.js$/.test(x.name)) jsU = x.browser_download_url;
            if (/lite-single\.wasm$/.test(x.name)) wU = x.browser_download_url;
          });
        } catch (e) {}
        if (!(/^\d+(\.\d+)*$/.test(ver) && jsU && wU)) return fallback();
        if (rvExpSrc && rvExpSrc.ver === ver) return use(rvExpSrc);
        idbGet("exp", function (err, rec) {
          if (!alive()) return;
          if (!err && rec && rec.ver === ver && rec.js && rec.wasm) { rvExpSrc = { js: rec.js, wasm: rec.wasm, label: "Stockfish " + ver + " (lite)", ver: ver }; return use(rvExpSrc); }
          dl(ver, jsU, wU, true);
        });
      }, fallback);
    }
    if (maxMem) return use({ js: maxMem.js, wasm: maxMem.wasm, label: ENG.max.short + " (bản đầy đủ)" });
    if (maxMeta) {
      idbGet("max", function (err, rec) {
        if (!alive()) return;
        if (!err && rec && rec.js && rec.wasm) use({ js: rec.js, wasm: rec.wasm, label: ENG.max.short + " (bản đầy đủ)" });
        else viaGithub();
      });
    } else viaGithub();
  }
  function rvDoAnalyze() {
    var R = rvR; if (!R || rvBusy || !R.n) return;
    var ms = cfg.revMs || 300, lv = rvLvOf(ms), mpv = 2;
    rvKill();
    var my = rvRun;
    rvBusy = { i: 0, n: R.n, pre: lv.x ? "Đang chuẩn bị engine..." : "" }; rvMsg = "";
    function alive() { return rvRun === my && rvR === R && !!rvBusy; }
    function setPre(t) {
      if (!alive()) return;
      rvBusy.pre = t;
      var pt = rvOv && rvOv.querySelector(".hts-rv-pt"); if (pt) pt.textContent = t;
    }
    function failed(m) { if (rvR !== R || rvRun !== my) return; rvBusy = null; rvMsg = m; rvRender(); }
    function run(src, label) {
      if (!alive()) return;
      rvBusy.pre = "";
      rvAnalyze(R, ms, function (i, n) {
        if (rvR !== R || !rvBusy) return;
        rvBusy.i = i;
        var pf = rvOv && rvOv.querySelector(".hts-rv-pf"), pt = rvOv && rvOv.querySelector(".hts-rv-pt");
        if (pf) pf.style.width = Math.round(i / (n + 1) * 100) + "%";
        if (pt) pt.textContent = (lv.x ? "Chuyên gia · " : "") + "Đang phân tích " + i + "/" + n + "...";
      }, function (E) {
        if (rvR !== R) return;
        rvBusy = null;
        try {
          rvClassify(R, E);
          var ds = 0, dn = 0, q;
          for (q = 0; q < E.length; q++) if (E[q][7]) { ds += E[q][7]; dn++; }
          var rec = { ms: ms, e: E, eng: label || "" };
          if (dn) rec.d = Math.round(ds / dn);
          R.rvi = rec;
          var a = gamesLoad(), k;
          for (k = 0; k < a.length; k++) if (a[k].id === R.g.id) { a[k].rv = rec; a[k].acc = R.acc; }
          gamesSave(a, R.g.id);
        } catch (e) { rvMsg = "lỗi chấm điểm: " + (e && e.message || e); R.e = null; }
        rvRender();
      }, function (m) { if (rvR !== R) return; rvBusy = null; rvMsg = m; rvRender(); }, { src: src, mpv: mpv, init: lv.x ? 120000 : 40000, deep: !!lv.x });
    }
    if (lv.x) {
      rvExpertSource(setPre, run, failed, alive);
    } else {
      if (!engSrc) { rvBusy = null; rvMsg = "engine chưa tải xong, thử lại sau ít giây"; rvRender(); return; }
      run(engSrc, ENG[engineActive] ? ENG[engineActive].short : "");
    }
    rvRender();
  }
  function rvClick(e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-a]") : null;
    if (!t) return;
    var a = t.getAttribute("data-a"), v = t.getAttribute("data-v");
    try {
      if (a === "close") rvClose();
      else if (a === "back") { rvKill(); rvBusy = null; rvView = "list"; rvR = null; rvRender(); }
      else if (a === "open") rvOpenGame(+v);
      else if (a === "del") {
        if (rvDel !== +v) { rvDel = +v; rvRender(); setTimeout(function () { if (rvDel === +v) { rvDel = 0; if (rvOv && rvView === "list") rvRender(); } }, 3000); }
        else {
          var did = +v, card = t.closest ? t.closest(".hts-rv-card") : null, fin0 = false;
          var fin = function () { if (fin0) return; fin0 = true; var arr = gamesLoad().filter(function (g) { return g.id !== did; }); gamesSave(arr); rvDel = 0; rvRender(); };
          var an = null;
          if (card && rvFxOn()) {
            var h0 = card.offsetHeight;
            card.style.pointerEvents = "none"; card.style.overflow = "hidden";
            an = rvAnim(card, [
              { opacity: 1, transform: "translateX(0px)", height: h0 + "px" },
              { opacity: 0, transform: "translateX(-64px)", height: h0 + "px", offset: .5 },
              { opacity: 0, transform: "translateX(-64px)", height: "0px", paddingTop: "0px", paddingBottom: "0px", marginTop: "0px", marginBottom: "0px" }
            ], { duration: 400, fill: "forwards" });
          }
          if (an) { an.onfinish = fin; setTimeout(fin, 560); } else fin();
        }
      }
      else if (a === "ply") rvGo(+v);
      else if (a === "first") rvGo(0);
      else if (a === "prev") rvGo(rvPly - 1);
      else if (a === "next") rvGo(rvPly + 1);
      else if (a === "last") rvGo(rvR ? rvR.n : 0);
      else if (a === "flip") { rvFlip = !rvFlip; rvFlipFx = true; rvRender(); }
      else if (a === "analyze") rvDoAnalyze();
      else if (a === "stop") { rvKill(); rvBusy = null; rvMsg = "đã dừng phân tích"; rvRender(); }
      else if (a === "lv") { cfg.revMs = +v || 300; save(); rvMsg = ""; rvRender(); }
      else if (a === "pin") {
        var pa = gamesLoad(), pk, on = false;
        for (pk = 0; pk < pa.length; pk++) if (pa[pk].id === +v) { if (pa[pk].pin) delete pa[pk].pin; else pa[pk].pin = Date.now(); on = !!pa[pk].pin; }
        gamesSave(pa);
        if (rvR && rvR.g && rvR.g.id === +v) { if (on) rvR.g.pin = Date.now(); else delete rvR.g.pin; }
        rvPinFx = { id: +v, on: on };
        rvRender();
      }
      else if (a === "gm-") rvSetMax(gMax() - (gMax() > 20 ? 5 : 1));
      else if (a === "gm+") rvSetMax(gMax() + (gMax() >= 20 ? 5 : 1));
      else if (a === "graph" && rvR && rvR.e) {
        var r = t.getBoundingClientRect();
        rvGo(Math.round((e.clientX - r.left) / Math.max(1, r.width) * rvR.n));
      }
    } catch (x) { showErr(x); }
  }
  // ---------- Hiệu ứng giao diện lịch sử ----------
  var RV_EASE = "cubic-bezier(0.2,0.8,0.2,1)";
  function rvFxOn() { return !!(cfg.mfxOn && cfg.mfxDur !== "none"); }
  // quân đi trong màn xem lại chậm hơn bàn cờ chính khoảng 1.6 lần
  function rvDurMs() { var d = mfxDurMs(); return d > 0 ? Math.round(d * 1.6) : 0; }
  function rvAnim(node, kf, opt) {
    if (!node || !node.animate || !rvFxOn()) return null;
    try { opt = opt || {}; if (!opt.easing) opt.easing = RV_EASE; return node.animate(kf, opt); } catch (e) { return null; }
  }
  function rvCapCards() {
    if (!rvOv || rvView !== "list" || rvLastView !== "list") return null;
    var o = {};
    [].forEach.call(rvOv.querySelectorAll(".hts-rv-card"), function (c) { o[c.getAttribute("data-id")] = c.getBoundingClientRect().top; });
    return o;
  }
  function rvFxRun(oldPos) {
    if (!rvOv) return;
    var on = rvFxOn(), view = rvView, game = view === "game" && rvR, delay = rvFxDelay, prevView = rvLastView;
    var pin = rvPinFx, flipFx = rvFlipFx, entering = prevView !== view;
    rvFxDelay = 0; rvPinFx = null; rvFlipFx = false; rvLastView = view;
    rvOv.classList.toggle("nofx", !on);
    var svg = rvOv.querySelector(".hts-rv-svg");
    var key = game ? rvR.g.id + "|" + rvPly : "", plyChanged = key !== rvKeyPly;
    var bkey = game ? key + "|" + (rvR.cls && rvPly > 0 ? rvR.cls[rvPly - 1] : "") : "", bChanged = bkey !== rvKeyBadge;
    var wp = game && rvR.e ? rvR.wpb[rvPly] : 50;
    var cx = game && rvR.n ? rvPly / rvR.n * 300 : 0;
    var pf = rvOv.querySelector(".hts-rv-pf"), pfw = pf ? parseFloat(pf.style.width) || 0 : null;
    var prevWp = rvPrevWp, prevCx = rvPrevCx, prevPf = rvPrevPf;
    rvKeyPly = key; rvKeyBadge = bkey;
    rvPrevWp = game ? wp : null; rvPrevCx = game && rvOv.querySelector(".hts-rv-cur") ? cx : null; rvPrevPf = pfw;
    if (!on) return;
    var inn = rvOv.querySelector(".hts-rv-in"), i;
    // chuyển màn hình danh sách <-> ván đấu
    if (entering && prevView) rvAnim(inn, [{ opacity: 0, transform: "translateX(" + (view === "game" ? 30 : -30) + "px)" }, { opacity: 1, transform: "none" }], { duration: 250 });
    if (view === "list") {
      var cards = rvOv.querySelectorAll(".hts-rv-card");
      if (entering) {
        for (i = 0; i < cards.length; i++) rvAnim(cards[i], [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 280, delay: Math.min(i, 10) * 38, fill: "backwards" });
      } else if (oldPos) {
        // FLIP: thẻ trượt mượt tới vị trí mới (ghim / bỏ ghim / xóa)
        for (i = 0; i < cards.length; i++) {
          var id = cards[i].getAttribute("data-id"), r0 = oldPos[id];
          if (r0 === undefined) continue;
          var dy = r0 - cards[i].getBoundingClientRect().top;
          if (Math.abs(dy) > 1) rvAnim(cards[i], [{ transform: "translateY(" + dy + "px)" }, { transform: "translateY(0px)" }], { duration: 320 });
        }
      }
      if (rvDel) {
        var db = rvOv.querySelector('button.dg');
        rvAnim(db, [{ transform: "translateX(0)" }, { transform: "translateX(-5px)" }, { transform: "translateX(5px)" }, { transform: "translateX(-3px)" }, { transform: "translateX(0)" }], { duration: 300, easing: "ease-out" });
      }
      if (pin) {
        var card = rvOv.querySelector('.hts-rv-card[data-id="' + pin.id + '"]');
        if (card) {
          if (pin.on) {
            rvAnim(card, [{ background: "#6e5c1c", transform: "scale(1.03)" }, { background: "#312e2b", transform: "scale(1)" }], { duration: 750, delay: 140 });
            rvAnim(card.querySelector(".pinic"), [{ transform: "translateY(-18px) rotate(-50deg) scale(2)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 480, delay: 140, easing: "cubic-bezier(.34,1.56,.64,1)", fill: "backwards" });
          } else rvAnim(card, [{ opacity: .5, transform: "scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 320, delay: 140 });
        }
      }
      return;
    }
    if (!game || !svg) return;
    // nút ghim trong màn xem lại
    if (pin) {
      var pb = rvOv.querySelector('.hts-rv-h [data-a="pin"]');
      rvAnim(pb, pin.on ? [{ transform: "scale(1)" }, { transform: "scale(1.3) rotate(-8deg)" }, { transform: "scale(1)" }] : [{ transform: "scale(1)" }, { transform: "scale(.88)" }, { transform: "scale(1)" }], { duration: 440, easing: "cubic-bezier(.34,1.56,.64,1)" });
    }
    // lật bàn cờ
    if (flipFx) rvAnim(svg, [{ transform: "rotate(180deg)", opacity: .25 }, { transform: "rotate(0deg)", opacity: 1 }], { duration: 400 });
    // thanh đánh giá, con trỏ biểu đồ, thanh tiến độ phân tích
    if (prevWp !== null && prevWp !== wp) rvAnim(rvOv.querySelector(".hts-rv-ef"), [{ height: prevWp + "%" }, { height: wp + "%" }], { duration: 320 });
    var cur = rvOv.querySelector(".hts-rv-cur");
    if (cur && prevCx !== null && prevCx !== cx) rvAnim(cur, [{ transform: "translateX(" + (prevCx - cx) + "px)" }, { transform: "translateX(0px)" }], { duration: 320 });
    if (pf && prevPf !== null && prevPf < pfw) rvAnim(pf, [{ width: prevPf + "%" }, { width: pfw + "%" }], { duration: 240, easing: "linear" });
    if (plyChanged) {
      var hls = svg.querySelectorAll(".hts-rv-hl");
      for (i = 0; i < hls.length; i++) rvAnim(hls[i], [{ opacity: 0 }, { opacity: 1 }], { duration: 220, fill: "backwards" });
      rvAnim(rvOv.querySelector(".hts-rv-ex"), [{ opacity: 0, transform: "translateY(7px)" }, { opacity: 1, transform: "none" }], { duration: 240, delay: delay * 0.5, fill: "backwards" });
    }
    if (!bChanged) return;
    var dl = plyChanged ? delay : 0;
    // nhãn đánh giá nước đi: bật ra + sóng lan
    var bd = svg.querySelector(".hts-rv-bdg");
    if (bd) {
      bd.style.transformBox = "fill-box"; bd.style.transformOrigin = "center";
      rvAnim(bd, [{ opacity: 0, transform: "scale(.2)" }, { opacity: 1, transform: "scale(1.3)", offset: .6 }, { opacity: 1, transform: "scale(1)" }], { duration: 650, delay: dl, easing: "cubic-bezier(0.25,0.9,0.3,1)", fill: "backwards" });
      var c0 = bd.querySelector("circle");
      if (c0) {
        var ring = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        ring.setAttribute("cx", c0.getAttribute("cx")); ring.setAttribute("cy", c0.getAttribute("cy")); ring.setAttribute("r", c0.getAttribute("r"));
        ring.setAttribute("fill", "none"); ring.setAttribute("stroke", c0.getAttribute("fill")); ring.setAttribute("stroke-width", ".55");
        ring.style.pointerEvents = "none"; ring.style.transformBox = "fill-box"; ring.style.transformOrigin = "center";
        svg.appendChild(ring);
        var ra = rvAnim(ring, [{ opacity: 0, transform: "scale(1)" }, { opacity: .95, transform: "scale(1.25)", offset: .15 }, { opacity: 0, transform: "scale(2.8)" }], { duration: 850, delay: dl + 320, fill: "backwards" });
        if (ra) ra.onfinish = function () { if (ring.parentNode) ring.remove(); }; else ring.remove();
      }
    }
    // mũi tên xanh lá (nước nên đi): vẽ dần từ quân tới ô đích rồi hiện đầu mũi tên
    var al = svg.querySelector(".hts-rv-al"), ah = svg.querySelector(".hts-rv-ah");
    if (al) {
      var len = parseFloat(al.getAttribute("data-len")) || 10, da = len + " " + len, d2 = dl + 380;
      rvAnim(al, [{ strokeDasharray: da, strokeDashoffset: len, opacity: 0 }, { strokeDasharray: da, strokeDashoffset: len, opacity: 1, offset: .1 }, { strokeDasharray: da, strokeDashoffset: 0, opacity: 1 }], { duration: 600, delay: d2, fill: "backwards" });
      if (ah) {
        ah.style.transformBox = "fill-box"; ah.style.transformOrigin = "center";
        rvAnim(ah, [{ opacity: 0, transform: "scale(.3)" }, { opacity: 1, transform: "scale(1)" }], { duration: 320, delay: d2 + 480, fill: "backwards" });
      }
    }
  }
  function rvRender() {
    if (!rvOv) return;
    var fxOld = null; try { fxOld = rvCapCards(); } catch (e) {}
    var top = rvOv.scrollTop, ml = rvOv.querySelector(".hts-rv-ml"), mlTop = ml ? ml.scrollTop : -1;
    setHTML(rvOv, rvView === "game" && rvR ? rvGameHtml() : rvListHtml());
    rvOv.scrollTop = top;
    try { rvFxRun(fxOld); } catch (e) {}
    if (rvView === "game") {
      var ml2 = rvOv.querySelector(".hts-rv-ml"), on = rvOv.querySelector(".mb.on");
      if (ml2) {
        if (mlTop >= 0) ml2.scrollTop = mlTop;
        if (on) { var o = on.offsetTop - ml2.offsetTop; if (o < ml2.scrollTop || o > ml2.scrollTop + ml2.clientHeight - 30) ml2.scrollTop = Math.max(0, o - 60); }
      }
    }
  }
  function rvListHtml() {
    var a = gamesSorted(gamesLoad());
    var pins = a.filter(function (g) { return g.pin; }).sort(function (x, y) { return y.pin - x.pin; });
    var list = pins.concat(a.filter(function (g) { return !g.pin; }));
    var h = '<div class="hts-rv-in"><div class="hts-rv-h"><b>📜 Lịch sử ván đấu (' + a.length + (pins.length ? ' · 📌 ' + pins.length : '') + ')</b><button data-a="close">✕</button></div>';
    h += '<div class="hts-rv-cfg"><span>Số ván lưu tối đa<br><small>không tính ván đã ghim</small></span><button data-a="gm-">−</button>' +
         '<input type="number" inputmode="numeric" min="1" max="500" value="' + gMax() + '" data-a="gmin"><button data-a="gm+">+</button></div>';
    if (!a.length) h += '<div class="hts-rv-note">Chưa có ván nào. Ván được tự lưu sau 2 nước đầu (kể cả khi bạn vào giữa ván hoặc tải lại trang). Chỉ giữ ' + gMax() + ' ván gần nhất chưa ghim, ván cũ nhất tự bị xóa; ván ghim thì giữ mãi.</div>';
    list.forEach(function (g) {
      var nm = g.mv ? g.mv.split(" ").length : 0;
      h += '<div class="hts-rv-card' + (g.pin ? ' pin' : '') + '" data-id="' + g.id + '"><div class="hts-rv-ci">' + (g.pin ? '<span class="pinic">📌</span> ' : '') + '<b>' + rvFmtDate(g.t) + '</b> · ' + nm + ' nước<br>' +
        'Bạn cầm ' + (g.white ? "Trắng" : "Đen") + ' · Đối thủ ' + (g.opp ? g.opp + " Elo" : "?") +
        (g.acc ? '<br>Chính xác: Trắng ' + (g.acc.w === null ? "–" : g.acc.w) + '% · Đen ' + (g.acc.b === null ? "–" : g.acc.b) + '%' + (g.rv ? ' · ' + rvLvOf(g.rv.ms).n : '') : '<br><i>chưa phân tích</i>') +
        '</div><div class="hts-rv-cb"><button class="pri" data-a="open" data-v="' + g.id + '">Xem lại</button>' +
        '<button data-a="pin" data-v="' + g.id + '">' + (g.pin ? "Bỏ ghim" : "📌 Ghim") + '</button>' +
        '<button' + (rvDel === g.id ? ' class="dg"' : '') + ' data-a="del" data-v="' + g.id + '">' + (rvDel === g.id ? "Xóa?" : "Xóa") + '</button></div></div>';
    });
    return h + '</div>';
  }
  // ---------- Mức phân tích ----------
  var RV_LV = [{ n: "Nhanh", ms: 150 }, { n: "Chuẩn", ms: 300 }, { n: "Kỹ", ms: 800 }, { n: "Chuyên gia", ms: 6000, x: 1 }];
  function rvLvOf(ms) { ms = +ms || 300; return ms >= 5000 ? RV_LV[3] : ms >= 800 ? RV_LV[2] : ms >= 300 ? RV_LV[1] : RV_LV[0]; }
  function rvDur(s) { return s >= 90 ? "khoảng " + Math.round(s / 60) + " phút" : "khoảng " + Math.max(5, Math.round(s)) + " giây"; }
  function rvInfoHtml(i) {
    return '<div class="hts-rv-note">Đã phân tích: <b>' + rvLvOf(i.ms).n + '</b>' + (i.eng ? ' · ' + String(i.eng).replace(/&/g, "&amp;").replace(/</g, "&lt;") : '') + (i.d ? ' · độ sâu trung bình ' + i.d : '') + '</div>';
  }
  function rvSetMax(v) {
    v = Math.round(+v);
    if (!isFinite(v)) { rvRender(); return; }
    v = Math.max(1, Math.min(500, v));
    var a = gamesLoad(), un = a.filter(function (g) { return !g.pin; }).length;
    if (v < un && !window.confirm("Giảm xuống " + v + " ván sẽ xóa " + (un - v) + " ván cũ nhất chưa ghim. Tiếp tục?")) { rvRender(); return; }
    cfg.gMax = v; save();
    gamesSave(gamesTrim(a));
    rvRender();
  }
  function rvGameHtml() {
    var R = rvR, g = R.g, n = R.n, ply = rvPly, userW = !!g.white, i;
    var h = '<div class="hts-rv-in"><div class="hts-rv-h"><button data-a="back">←</button><b>Xem lại · ' + rvFmtDate(g.t) + '</b><button data-a="pin" data-v="' + g.id + '">' + (g.pin ? "📌 Đã ghim" : "📌 Ghim") + '</button><button data-a="close">✕</button></div>';
    function pl(sideW) {
      var me = sideW === userW, acc = R.acc ? R.acc[sideW ? "w" : "b"] : null;
      return '<div class="hts-rv-pl"><span>' + (sideW ? "⬜ Trắng" : "⬛ Đen") + ' · ' + (me ? "Bạn" : "Đối thủ" + (g.opp ? " (" + g.opp + ")" : "")) + '</span>' +
             (acc !== null && acc !== undefined ? '<b>' + acc + '%</b>' : '') + '</div>';
    }
    h += pl(rvFlip ? true : false);
    var wp = R.e ? R.wpb[ply] : 50, label = R.e ? rvEvShort(R.e[ply]) : "–";
    var fill = rvFlip ? "top:0;height:" + wp + "%" : "bottom:0;height:" + wp + "%";
    h += '<div class="hts-rv-bw"><div class="hts-rv-eb"><div class="hts-rv-ef" style="' + fill + '"></div><span class="hts-rv-ev" style="' + (rvFlip ? "top:2px;color:#222" : "bottom:2px;color:#222") + '">' + label + '</span></div>' +
         '<div class="hts-rv-bd">' + rvBoardSvg(R, ply, rvFlip) + '</div></div>';
    h += pl(rvFlip ? false : true);
    h += '<div class="hts-rv-nav"><button data-a="first">⏮</button><button data-a="prev">◀</button><button data-a="next">▶</button><button data-a="last">⏭</button><button data-a="flip">⇅</button></div>';
    // giải thích
    if (!n) h += '<div class="hts-rv-ex">Ván này chưa có nước đi hợp lệ để xem lại.</div>';
    else if (ply === 0) h += '<div class="hts-rv-ex"><div class="t">Thế cờ ban đầu</div><div>Bấm ▶ hoặc chọn một nước ở danh sách bên dưới. ' + (R.e ? "Mỗi nước sẽ có đánh giá, lý do và nước nên đi." : "Bấm “Phân tích ván cờ” để có đánh giá từng nước.") + '</div></div>';
    else {
      var ex; try { ex = rvExplain(R, ply - 1); } catch (x) { ex = { title: R.san[ply - 1], col: "#e8e6e3", lines: ["(không giải thích được nước này: " + (x && x.message || x) + ")"] }; }
      h += '<div class="hts-rv-ex"><div class="t" style="color:' + ex.col + '">' + (ex.ic ? '<i style="background:' + ex.col + '">' + ex.ic + '</i>' : '') + ex.title + '</div>';
      ex.lines.forEach(function (l) { h += '<div>' + l.replace(/&/g, "&amp;").replace(/</g, "&lt;") + '</div>'; });
      h += '</div>';
    }
    // điều khiển phân tích
    if (rvBusy) h += '<div class="hts-rv-an"><div class="hts-rv-pb"><div class="hts-rv-pf" style="width:' + Math.round(rvBusy.i / (rvBusy.n + 1) * 100) + '%"></div></div><div class="hts-rv-pt">' + (rvBusy.pre || ("Đang phân tích " + rvBusy.i + "/" + rvBusy.n + "...")) + '</div><button data-a="stop">Dừng</button></div>';
    else if (n) {
      var ms = cfg.revMs || 300, lv = rvLvOf(ms);
      h += '<div class="hts-rv-note" style="margin-bottom:2px">Độ kỹ phân tích</div><div class="hts-rv-lv">';
      RV_LV.forEach(function (L) { h += '<button data-a="lv" data-v="' + L.ms + '"' + (L === lv ? ' class="on' + (L.x ? ' xp' : '') + '"' : '') + '>' + (L.x ? "🎓 " : "") + L.n + '</button>'; });
      h += '</div><div class="hts-rv-an"><button class="pri" data-a="analyze">' + (R.e ? "🔄 Phân tích lại" : "🔍 Phân tích ván cờ") + '</button></div>';
      if (rvMsg) h += '<div class="hts-rv-note">⚠ ' + rvMsg + '</div>';
      if (R.e && R.rvi) h += rvInfoHtml(R.rvi);
      if (lv.x) h += '<div class="hts-rv-note">🎓 Chuyên gia: dùng Stockfish mới nhất (bản “Cực hạn” nếu bạn đã tải, nếu chưa thì tự lấy bản mới nhất rút gọn), mỗi nước tính ' + (ms / 1000) + ' giây, phân tích sâu · ' + rvDur(n * ms / 1000) + ' cho ván này. Lần đầu có thể phải tải engine.</div>';
      else if (!R.e) h += '<div class="hts-rv-note">Phân tích chạy bằng engine riêng (' + rvDur(n * ms / 1000) + ') nên không làm bot đang chơi bị đứng.</div>';
    }
    if (R.e) {
      h += '<div class="hts-rv-gw" data-a="graph">' + rvGraphSvg(R, ply) + '</div>';
      var rows = "";
      CLS_ORDER.forEach(function (k) {
        var cw = R.cnt.w[k] || 0, cb = R.cnt.b[k] || 0;
        if (cw || cb) rows += '<div class="sr"><span><i style="background:' + CLS[k].col + '">' + CLS[k].ic + '</i>' + CLS[k].n + '</span><b>' + cw + '</b><b>' + cb + '</b></div>';
      });
      h += '<div class="hts-rv-sm"><div class="sr hd"><span>Tổng kết</span><b>Trắng</b><b>Đen</b></div>' + rows + '</div>';
    }
    // danh sách nước đi
    var ml = "";
    function mb(k) {
      var c = R.cls ? CLS[R.cls[k]] : null;
      return '<button class="mb' + (ply === k + 1 ? " on" : "") + '" data-a="ply" data-v="' + (k + 1) + '">' + (c ? '<i style="background:' + c.col + '">' + c.ic + '</i>' : '') + R.san[k] + '</button>';
    }
    for (i = 0; i < n; i += 2) ml += '<div class="mr"><span class="num">' + (i / 2 + 1) + '.</span>' + mb(i) + (i + 1 < n ? mb(i + 1) : '<span class="mb"></span>') + '</div>';
    if (n) h += '<div class="hts-rv-ml">' + ml + '</div>';
    if (R.term) h += '<div class="hts-rv-note">' + (R.term === "mate" ? "Ván kết thúc bằng chiếu hết." : "Ván kết thúc hòa do hết nước đi (pat).") + '</div>';
    if (R.e) h += '<div class="hts-rv-note">Phân loại dựa trên mức giảm cơ hội thắng so với nước tốt nhất của engine. “Xuất sắc nhất” và “Tuyệt vời” là ước lượng gần đúng; chưa có nhãn “Khai cuộc”.</div>';
    return h + '</div>';
  }
  var stRv = document.createElement("style");
  stRv.textContent = [
    ".hts-rv{position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483640;background:#262421;color:#e8e6e3;font:14px/1.45 -apple-system,'Segoe UI',Roboto,sans-serif;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}",
    ".hts-rv *{box-sizing:border-box}",
    ".hts-rv-in{max-width:560px;margin:0 auto;padding:10px 10px 40px}",
    ".hts-rv-h{display:flex;align-items:center;gap:8px;margin-bottom:8px}",
    ".hts-rv-h b{flex:1;font-size:16px}",
    ".hts-rv button{font:inherit;color:#e8e6e3;background:#3d3a37;border:0;border-radius:6px;padding:8px 12px;cursor:pointer;touch-action:manipulation}",
    ".hts-rv button:active{filter:brightness(1.35)}",
    ".hts-rv button.pri{background:#81b64c;color:#fff;font-weight:700}",
    ".hts-rv-note{background:#312e2b;border-radius:8px;padding:8px 10px;margin:6px 0;font-size:12.5px;color:#b8b5b2}",
    ".hts-rv-card{background:#312e2b;border-radius:8px;padding:10px;margin:6px 0;display:flex;align-items:center;gap:8px}",
    ".hts-rv-ci{flex:1;font-size:13px}",
    ".hts-rv-cb{display:flex;flex-direction:column;gap:6px}",
    ".hts-rv-pl{display:flex;justify-content:space-between;padding:4px 2px;font-size:13px;color:#cfcdca}",
    ".hts-rv-pl b{color:#fff;background:#3d3a37;border-radius:4px;padding:0 6px}",
    ".hts-rv-bw{display:flex;gap:6px;align-items:stretch}",
    ".hts-rv-eb{position:relative;width:16px;flex:none;background:#403d39;border-radius:3px;overflow:hidden}",
    ".hts-rv-ef{position:absolute;left:0;right:0;background:#f2f2f2;transition:height .25s ease}",
    ".hts-rv-ev{position:absolute;left:0;right:0;text-align:center;font-size:8.5px;font-weight:700;line-height:1}",
    ".hts-rv-bd{flex:1;min-width:0}",
    ".hts-rv-svg{display:block;width:100%;height:auto;border-radius:3px;touch-action:manipulation}",
    ".hts-rv-nav{display:flex;gap:6px;margin:8px 0}",
    ".hts-rv-nav button{flex:1;font-size:18px;padding:9px 0}",
    ".hts-rv-ex{background:#312e2b;border-radius:8px;padding:10px;margin:6px 0;font-size:13.5px}",
    ".hts-rv-ex div{margin:3px 0}",
    ".hts-rv-ex .t{font-weight:700;font-size:15px;display:flex;align-items:center;gap:6px}",
    ".hts-rv i{display:inline-block;min-width:17px;height:17px;line-height:17px;border-radius:9px;text-align:center;font-style:normal;font-size:10px;font-weight:800;color:#fff;padding:0 3px;margin-right:4px}",
    ".hts-rv-an{display:flex;gap:6px;align-items:center;margin:8px 0;flex-wrap:wrap}",
    ".hts-rv-an button{flex:1}",
    ".hts-rv-pb{flex:1 1 100%;height:8px;background:#403d39;border-radius:5px;overflow:hidden}",
    ".hts-rv-pf{height:100%;background:#81b64c;transition:width .2s}",
    ".hts-rv-pt{flex:1;font-size:12.5px;color:#b8b5b2}",
    ".hts-rv-gw{margin:8px 0;border-radius:6px;overflow:hidden;cursor:pointer}",
    ".hts-rv-gr{display:block;width:100%;height:56px}",
    ".hts-rv-sm{background:#312e2b;border-radius:8px;padding:6px 10px;margin:6px 0}",
    ".hts-rv-sm .sr{display:flex;align-items:center;padding:3px 0;font-size:13px}",
    ".hts-rv-sm .sr span{flex:1}",
    ".hts-rv-sm .sr b{width:52px;text-align:center}",
    ".hts-rv-sm .hd{color:#9a9794;font-size:12px}",
    ".hts-rv-ml{background:#312e2b;border-radius:8px;padding:4px;margin:6px 0;max-height:190px;overflow-y:auto;overscroll-behavior:contain}",
    ".hts-rv-ml .mr{display:flex;align-items:center}",
    ".hts-rv-ml .num{width:30px;text-align:right;padding-right:6px;color:#8b8987;font-size:12.5px}",
    ".hts-rv-ml .mb{flex:1;text-align:left;background:transparent;padding:5px 6px;border-radius:4px;font-size:13.5px}",
    ".hts-rv-ml .mb.on{background:#5d5955;font-weight:700}",
    ".hts-rv-card.pin{border-left:4px solid #f7c631}",
    ".hts-rv button{transition:filter .15s ease,transform .12s ease,background-color .2s ease}",
    ".hts-rv button:active{transform:scale(.93)}",
    ".hts-rv-card{transition:background-color .2s ease,border-color .2s ease}",
    ".hts-rv-card .pinic{display:inline-block}",
    ".hts-rv button.dg{background:#9b2f2f;color:#fff;font-weight:700}",
    ".hts-rv-ml .mb.on{animation:htsrvon .24s ease-out}",
    "@keyframes htsrvon{from{background-color:#81b64c}to{background-color:#5d5955}}",
    ".hts-rv.nofx,.hts-rv.nofx *{animation:none!important;transition:none!important}",
    ".hts-rv-cfg{display:flex;align-items:center;gap:6px;background:#312e2b;border-radius:8px;padding:8px 10px;margin:6px 0;font-size:13px}",
    ".hts-rv-cfg span{flex:1}.hts-rv-cfg small{color:#9a9794;font-size:11.5px}",
    ".hts-rv-cfg input{width:64px;text-align:center;font:inherit;color:#e8e6e3;background:#262421;border:1px solid #5d5955;border-radius:6px;padding:7px 4px}",
    ".hts-rv-lv{display:flex;gap:4px;margin:4px 0}",
    ".hts-rv-lv button{flex:1;padding:8px 2px;font-size:12.5px}",
    ".hts-rv-lv button.on{background:#81b64c;color:#fff;font-weight:700}",
    ".hts-rv-lv button.on.xp{background:#c8941f}"
  ].join("\n");
  uiRoot.appendChild(stRv);
  var historyBtn = mkBtn("📜 Lịch sử ván đấu", function () { rvOpen(); });
  syncs.push(function () { setText(historyBtn, "📜 Lịch sử ván đấu & xem lại (" + gamesLoad().length + " ván · tối đa " + gMax() + " + ghim)"); });

  // ---------- Phiên bản & kiểm tra cập nhật (GitHub) ----------
  var APP_VER = (function () { try { if (typeof GM_info !== "undefined" && GM_info.script && GM_info.script.version) return String(GM_info.script.version); } catch (e) {} return "7.1"; })();
  var UPD_REPO = "nguyenlongco102-design/hu-tao-chess";
  function verCmp(a, b) {
    var x = String(a).split("."), y = String(b).split("."), i, n = Math.max(x.length, y.length), p, q;
    for (i = 0; i < n; i++) { p = parseInt(x[i], 10) || 0; q = parseInt(y[i], 10) || 0; if (p !== q) return p > q ? 1 : -1; }
    return 0;
  }
  function updGet(url, ok, err) {
    try {
      GM_xmlhttpRequest({ method: "GET", url: url, timeout: 15000, headers: { "Accept": "application/vnd.github+json" },
        onload: ok, onerror: function () { err("lỗi mạng"); }, ontimeout: function () { err("quá thời gian"); } });
    } catch (e) { err(e && e.message || String(e)); }
  }
  var verBox = el("div", "hts-ver"), verRow = el("div", "hts-ver-r"), verTxt = el("div", "hts-ver-t", "Phiên bản hiện tại: v" + APP_VER);
  var verBtn = el("button", "hts-btn hts-ver-b"), verMsg = el("div", "hts-ver-m", ""), verUp = el("button", "hts-btn", "\u2B06 Cập nhật");
  verBtn.appendChild(el("span", "hts-ver-ic", "\u27F3"));   // chỉ biểu tượng bên trong xoay, khung nút đứng yên
  verBtn.title = "Kiểm tra bản cập nhật mới"; verUp.style.display = "none"; verMsg.style.display = "none";
  verRow.appendChild(verTxt); verRow.appendChild(verBtn);
  verBox.appendChild(verRow); verBox.appendChild(toggle("Tự kiểm tra cập nhật", "autoUpd")); verBox.appendChild(verMsg); verBox.appendChild(verUp);
  var updChecking = false, updUrl = "", UPD_EVERY = 24 * 3600 * 1000;
  function updDone(msg, quiet) {
    updChecking = false; verBtn.classList.remove("spin");
    if (quiet && msg !== true) return;
    if (typeof msg === "string") { verMsg.textContent = msg; verMsg.style.display = ""; }
  }
  // hộp hỏi khi có bản mới: Cập nhật / Để sau
  var updDlg = null;
  function updAsk(ver) {
    if (updDlg) return;
    updDlg = el("div", "hts-upd-ov");
    var card = el("div", "hts-upd-card"), t = el("div", "hts-upd-t", "\u2B06 Có bản cập nhật mới"),
        m = el("div", "hts-upd-m", "Hồ Đào Chess v" + ver + " đã có (bạn đang dùng v" + APP_VER + "). Bạn có muốn cập nhật không?"),
        r = el("div", "hts-upd-b"), yes = el("button", "hts-btn on", "Có, cập nhật"), later = el("button", "hts-btn", "Để sau");
    function close() { if (updDlg) { updDlg.remove(); updDlg = null; } }
    yes.onclick = function () { close(); verUp.onclick(); };
    later.onclick = close;
    r.appendChild(yes); r.appendChild(later); card.appendChild(t); card.appendChild(m); card.appendChild(r); updDlg.appendChild(card);
    uiRoot.appendChild(updDlg);
  }
  // quiet = true: kiểm tra ngầm; chỉ lên tiếng khi có bản mới
  function updCheck(quiet) {
    if (updChecking) return;
    updChecking = true; cfg.lastUpdChk = Date.now(); save();
    if (!quiet) { verBtn.classList.add("spin"); verUp.style.display = "none"; verMsg.textContent = "Đang kiểm tra..."; verMsg.style.display = ""; }
    updGet("https://api.github.com/repos/" + UPD_REPO + "/contents/?t=" + Date.now(), function (r) {
      if (r.status === 404) return updDone("Chưa có file nào trên GitHub (repo trống hoặc chưa để Public).", quiet);
      if (r.status >= 400) return updDone("GitHub trả lỗi " + r.status + (r.status === 403 ? " (có thể bị giới hạn lượt, thử lại sau)" : "") + ".", quiet);
      var list, f = null, i;
      try { list = JSON.parse(r.responseText); } catch (e) { return updDone("Không đọc được dữ liệu từ GitHub.", quiet); }
      if (!Array.isArray(list)) return updDone("Chưa có file nào trên GitHub.", quiet);
      for (i = 0; i < list.length; i++) if (list[i].type === "file" && /\.user\.js$/i.test(list[i].name)) { f = list[i]; break; }
      if (!f) for (i = 0; i < list.length; i++) if (list[i].type === "file" && /\.js$/i.test(list[i].name)) { f = list[i]; break; }
      if (!f || !f.download_url) return updDone("Repo chưa có file script (.user.js).", quiet);
      updGet(f.download_url + "?t=" + Date.now(), function (r2) {
        if (r2.status >= 400) return updDone("Không tải được file trên GitHub (lỗi " + r2.status + ").", quiet);
        var m = String(r2.responseText || "").match(/@version\s+([0-9][0-9.]*)/);
        if (!m) return updDone("File trên GitHub không có dòng @version.", quiet);
        var c = verCmp(m[1], APP_VER);
        if (c > 0) {
          updUrl = f.download_url; verUp.textContent = "\u2B06 Cập nhật lên v" + m[1]; verUp.style.display = "";
          updDone("Có bản mới: v" + m[1] + " (đang dùng v" + APP_VER + ").", false);
          if (quiet) updAsk(m[1]);
        }
        else if (c === 0) updDone("Đang dùng bản mới nhất \u2714", quiet);
        else updDone("Bản trên GitHub (v" + m[1] + ") cũ hơn bản đang dùng.", quiet);
      }, function (m2) { updDone("Không kiểm tra được: " + m2, quiet); });
    }, function (m) { updDone("Không kiểm tra được: " + m, quiet); });
  }
  // tự kiểm tra mỗi 24 giờ (khi mở trang, và định kỳ nếu để trang mở lâu)
  function updAuto() {
    if (!cfg.autoUpd || updChecking || updDlg) return;
    if (Date.now() - (+cfg.lastUpdChk || 0) < UPD_EVERY) return;
    updCheck(true);
  }
  setTimeout(function () { try { updAuto(); } catch (e) {} }, 5000);
  setInterval(function () { try { updAuto(); } catch (e) {} }, 30 * 60 * 1000);
  verBtn.onclick = function () { try { updCheck(false); } catch (e) { updDone("Lỗi: " + (e && e.message || e), false); } };
  verUp.onclick = function () {
    if (!updUrl) return;
    try { if (typeof GM_openInTab === "function") { GM_openInTab(updUrl, { active: true }); return; } } catch (e) {}
    window.open(updUrl, "_blank");
  };

  var body = el("div", "hts-body");
  panel.appendChild(body);
  [pauseBtn, modeBtn, moveBtn, recalcBtn, cleanBtn, historyBtn,
    section("\u2694 Engine", false, [engineRow, extremeBtn, confirmRow, extremeInfo, pbar, presetRow,
      eloSlider,
      slider("Thời gian tính (ms)", 200, 15000, 100, "think"),
      slider("Độ sâu (0 = theo thời gian)", 0, 30, 1, "depth"),
      slider("Thời gian dò đe doạ (ms)", 200, 2000, 100, "threatMs"),
      divider(),
      toggle("Bỏ dò đe doạ khi nghĩ lâu", "skipOn"),
      slider("Nghĩ quá bao lâu thì bỏ dò (ms)", 500, 15000, 100, "skipMs")]),
    section("\uD83D\uDEE1\uFE0F Antiban", false, [
      toggle("Chơi thông minh (Elo bot tự chỉnh theo đối thủ)", "smart"),
      smartRow, smartNote, perPawnSlider,
      divider(),
      mistakeSlider, mistakeNote,
      divider(),
      streakSec,
      divider(),
      toggle("Click tự nhiên (lệch nhẹ & trễ ngẫu nhiên)", "humanClick"),
      toggle("Độ trễ tự đi tự nhiên", "delayOn"),
      delayWrap]),
    section("\uD83C\uDFA8 Hiển thị & Âm thanh", false, [
      toggle("Mũi tên nước tốt nhất", "showBest"),
      toggle("Mũi tên đe doạ của địch", "showThreat", function () { if (!cfg.showThreat) { threat = null; studyThreat = null; } draw(); }),
      toggle("Hiện nước bot đang nghĩ", "showThink"),
      toggle("Đánh giá thế cờ", "showEval"),
      toggle("Âm thanh thông báo", "sound"),
      legend, divider(), bgInput, bgRow,
      slider("Độ đậm nền (0 = rõ ảnh, 100 = tối)", 0, 100, 5, "dim", function () { paintBg(); })]),
    section("\u2728 Menu, Phím tắt & hiệu ứng", false, [
      toggle("Hiệu ứng chuyển động giao diện", "anim", function () { root.style.visibility = (shown && animOn()) ? "hidden" : ""; }),
      toggle("Hiệu ứng di chuyển quân (bàn cờ + xem lại lịch sử)", "mfxOn"),
      (function () { var b = el("button", "hts-btn"); b.onclick = function () { var a = ["none", "fast", "med", "slow"], i = a.indexOf(cfg.mfxDur); cfg.mfxDur = a[(i + 1 + a.length) % a.length]; save(); refresh(); }; syncs.push(function () { var n = { none: "Tắt (0ms)", fast: "Nhanh (90ms)", med: "Trung bình (165ms)", slow: "Chậm (275ms)" }; setText(b, "Tốc độ di chuyển quân: " + (n[cfg.mfxDur] || n.med) + " · chạm để đổi"); }); return b; })(),
      slider("Độ dài hiệu ứng giao diện (%): 100 = chuẩn", 30, 300, 10, "animSpeed"),
      toggle("Phím tắt nhanh", "hotkeys"),
      hotkeyLegend,
      divider(), resetUiBtn]),
    section("\uD83D\uDD01 Tự động", false, [
      toggle("Tự chơi lại với bot", "autoBot"),
      toggle("Tự động phong Hậu", "autoQueen"),
      divider(),
      toggle("Tự bấm các nút đã chọn", "clickOn"),
      toggle("Tự dò nút", "autoProbe", function () { renderProbe(true); }),
      probeBtn, probeHint, probeBox, divider(), resetBtn]),
    section("\uD83D\uDCCB Công cụ & Sao lưu", false, [
      copyRow, divider(), cfgJsonInput, cfgRow]),
    disclaimerSec, creditBox, verBox
  ].forEach(function (k) { body.appendChild(k); });

  // Mở/đóng + kéo menu
  function movePanel(x, y) {
    var w = panel.offsetWidth || 300;
    x = Math.max(0, Math.min(window.innerWidth - w, x));
    y = Math.max(0, Math.min(window.innerHeight - 70, y));
    panel.style.left = x + "px"; panel.style.top = y + "px";
    panel.style.right = "auto"; panel.style.bottom = "auto";
    panel.style.maxHeight = Math.max(160, window.innerHeight - y - 10) + "px";
    return { x: x, y: y };
  }
  var FAB_SH = "0 0 0 3px #3a0b10, 0 4px 14px #000b, 0 0 18px #ff5a2a00";
  var PAN_SH = "0 0 0 3px #4a1017, 0 8px 28px #000a, 0 0 18px #ff5a2a44";
  var EASE_IO = "cubic-bezier(.65,0,.2,1)";
  var shown = false, fx = null, blockUntil = 0;
  var canAnim = typeof Element !== "undefined" && typeof Element.prototype.animate === "function";

  function animOn() { return canAnim && cfg.anim !== false; }
  function speed() { var v = +cfg.animSpeed; return Math.min(3, Math.max(0.3, (isFinite(v) && v > 0 ? v : 100) / 100)); }
  function rectOf(e) { var r = e.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; }
  function boxKf(r, rad, sh, bw, op, off, ease) {
    return { left: r.l + "px", top: r.t + "px", width: r.w + "px", height: r.h + "px",
             borderRadius: rad + "px", borderWidth: bw + "px", boxShadow: sh, opacity: op, offset: off, easing: ease || "linear" };
  }
  function restorePanel() {
    if (cfg.pw && cfg.ph) {
      panel.style.width = Math.min(cfg.pw, window.innerWidth - 8) + "px";
      panel.style.height = Math.min(cfg.ph, window.innerHeight - 16) + "px";
    }
    if (cfg.px !== null && cfg.py !== null) movePanel(cfg.px, cfg.py);
  }
  function applyState(open) {
    panel.style.display = open ? "flex" : "none";
    if (open) restorePanel();
    root.style.visibility = (open && animOn()) ? "hidden" : "";
    if (!open && cfg.mode === "study" && !cleanView && studyBox && studyBox.style.display === "none") {
      studySuppressed = false; studyDetached = false;
      showStudyBox();
    }
  }
  function makeMorph(z, wf) {
    var cs = getComputedStyle(panel);
    var box = el("div", "hts-morph");
    box.style.cssText = "position:fixed;box-sizing:border-box;overflow:hidden;pointer-events:none;margin:0;border:2px solid #d9a441;z-index:" + z + ";";
    box.style.backgroundImage = cs.backgroundImage;
    box.style.backgroundSize = cs.backgroundSize;
    box.style.backgroundPosition = cs.backgroundPosition;
    var lay = el("div");
    lay.style.cssText = "position:absolute;left:0;top:0;right:0;bottom:0;background:radial-gradient(circle at 35% 30%,#7a1d28,#2a070c 70%)";
    var fl = fab.querySelector(".hts-icon").cloneNode(true);
    fl.setAttribute("class", "");
    fl.style.cssText = "position:absolute;left:50%;top:50%;width:" + wf + "px;height:" + wf + "px;margin:" + (-wf / 2) + "px 0 0 " + (-wf / 2) + "px;transform-origin:50% 50%;will-change:transform,opacity";
    var sheen = el("div", "hts-morph-sheen");
    box.appendChild(lay); box.appendChild(fl); box.appendChild(sheen);
    uiRoot.appendChild(box);
    return { box: box, lay: lay, fl: fl, sheen: sheen };
  }
  function endFx() {
    if (!fx) return;
    var f = fx; fx = null;
    f.anims.forEach(function (a) { try { a.cancel(); } catch (e) {} });
    if (f.box && f.box.parentNode) f.box.parentNode.removeChild(f.box);
    panel.style.pointerEvents = "";
    applyState(shown);
  }
  function popFab() {
    try {
      root.animate([
        { transform: "scale(.82) rotate(-6deg)", offset: 0 }, { transform: "scale(1.2) rotate(3deg)", offset: 0.3 },
        { transform: "scale(.94) rotate(-1deg)", offset: 0.62 }, { transform: "scale(1.03) rotate(.5deg)", offset: 0.82 }, { transform: "scale(1) rotate(0)", offset: 1 }
      ], { duration: 560 * speed(), easing: "cubic-bezier(.3,.7,.4,1)" });
    } catch (e) {}
    iconSpin.kick(300);
    petalBurst(5);
  }
  function animOpen() {
    var sp = speed();
    var F = rectOf(root);
    panel.style.display = "flex";
    restorePanel();
    var P = rectOf(panel);
    var Pb = { l: P.l - 6, t: P.t - 6, w: P.w + 12, h: P.h + 12 };
    var wf = Math.round(Math.min(P.w, P.h) * 1.35), s0 = 34 / wf;
    var D = 920 * sp, k = 620 / 920, A0 = iconSpin.a;
    var m = makeMorph(2147483001, wf);
    root.style.visibility = "hidden";
    var f = { box: m.box, anims: [] };
    // Menu còn trong suốt (chưa hiện) thì chưa nhận chạm, tránh bấm nhầm vào nút vô hình
    panel.style.pointerEvents = "none";
    setTimeout(function () { if (fx === f) panel.style.pointerEvents = ""; }, 560 * sp);
    f.anims.push(m.box.animate([
      boxKf(F, 29, FAB_SH, 2, 1, 0, EASE_IO),
      boxKf(P, 14, PAN_SH, 1.5, 1, k, "ease-in-out"),
      boxKf(Pb, 14, "0 0 0 3px #4a1017, 0 10px 34px #000c, 0 0 34px #ff7a3d88", 1.5, 1, 0.86, "ease-out"),
      boxKf(P, 14, PAN_SH, 1.5, 0, 1)
    ], { duration: D, fill: "both" }));
    f.anims.push(m.lay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 460 * sp, easing: "ease-in-out", fill: "both" }));
    f.anims.push(m.fl.animate([
      { transform: "rotate(" + A0 + "deg) scale(" + s0 + ")", opacity: 1, offset: 0, easing: "cubic-bezier(.45,0,.2,1)" },
      { transform: "rotate(" + (A0 + 540) + "deg) scale(1)", opacity: 1, offset: k, easing: "ease-out" },
      { transform: "rotate(" + (A0 + 620) + "deg) scale(1.14)", opacity: 1, offset: 0.86, easing: "ease-in" },
      { transform: "rotate(" + (A0 + 650) + "deg) scale(1.05)", opacity: 0, offset: 1 }
    ], { duration: D, fill: "both" }));
    if (m.sheen) f.anims.push(m.sheen.animate([
      { left: "-70%", opacity: 0, offset: 0 },
      { left: "-20%", opacity: 1, offset: 0.34 },
      { left: "120%", opacity: 0, offset: 1 }
    ], { duration: 780 * sp, delay: 250 * sp, easing: "cubic-bezier(.3,.7,.4,1)", fill: "both" }));
    f.anims.push(panel.animate([
      { opacity: 0, transform: "scale(.94) translateY(6px)", filter: "blur(3px)" },
      { opacity: 1, transform: "scale(1.012) translateY(0)", filter: "blur(0)", offset: 0.72 },
      { opacity: 1, transform: "scale(1) translateY(0)", filter: "blur(0)" }
    ], { duration: 380 * sp, delay: 540 * sp, easing: "cubic-bezier(.2,1.1,.3,1)", fill: "both" }));
    try {
      var items = [bar, statusBox, evalBox].concat([].slice.call(body.children)).filter(function (n) { return n.style.display !== "none"; });
      items.slice(0, 18).forEach(function (n, i) {
        f.anims.push(n.animate([
          { opacity: 0, transform: "translateY(14px) scale(.965)", filter: "blur(2px)" },
          { opacity: 1, transform: "translateY(0) scale(1)", filter: "blur(0)" }
        ], { duration: 400 * sp, delay: (500 + i * 28) * sp, easing: "cubic-bezier(.2,1.15,.3,1)", fill: "backwards" }));
      });
    } catch (e) {}
    petalBurst(6);
    var lastA = f.anims.reduce(function (p, q) { return q.effect.getComputedTiming().endTime > p.effect.getComputedTiming().endTime ? q : p; });
    lastA.onfinish = function () { if (fx === f) endFx(); };
    return f;
  }
  function animClose() {
    var sp = speed();
    var P = rectOf(panel), F = rectOf(root);
    var wf = Math.round(Math.min(P.w, P.h) * 1.35), s0 = 34 / wf;
    var D = 900 * sp, t1 = 260 / 900, A1 = iconSpin.a + iconSpin.v * (D / 1000);
    var m = makeMorph(2147482999, wf);
    panel.style.pointerEvents = "none";
    var f = { box: m.box, anims: [] };
    f.anims.push(m.box.animate([
      boxKf(P, 14, PAN_SH, 1.5, 1, 0, "linear"),
      boxKf(P, 14, PAN_SH, 1.5, 1, t1, "cubic-bezier(.6,0,.15,1)"),
      boxKf(F, 29, FAB_SH, 2, 1, 1)
    ], { duration: D, fill: "both" }));
    f.anims.push(m.lay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 * sp, delay: 570 * sp, easing: "ease-in", fill: "both" }));
    f.anims.push(m.fl.animate([
      { transform: "rotate(" + (A1 + 360) + "deg) scale(1.08)", opacity: 0, offset: 0, easing: "ease-out" },
      { transform: "rotate(" + (A1 + 360) + "deg) scale(1)", opacity: 1, offset: t1, easing: "cubic-bezier(.6,0,.15,1)" },
      { transform: "rotate(" + A1 + "deg) scale(" + s0 + ")", opacity: 1, offset: 1 }
    ], { duration: D, fill: "both" }));
    if (m.sheen) f.anims.push(m.sheen.animate([
      { left: "120%", opacity: 0, offset: 0 },
      { left: "40%", opacity: 1, offset: 0.3 },
      { left: "-70%", opacity: 0, offset: 1 }
    ], { duration: 680 * sp, easing: "cubic-bezier(.4,0,.2,1)", fill: "both" }));
    f.anims.push(panel.animate([
      { opacity: 1, transform: "scale(1) translateY(0)", filter: "blur(0)" },
      { opacity: 0, transform: "scale(.93) translateY(5px)", filter: "blur(3px)" }
    ], { duration: 300 * sp, easing: "cubic-bezier(.55,0,.8,.4)", fill: "forwards" }));
    f.anims[0].onfinish = function () { if (fx === f) { endFx(); popFab(); } };
    return f;
  }
  function setPanel(open) {
    if (open && studyBox && studyBox.style.display !== "none") {
      studyBox.style.display = "none";
      restoreFlowerPosition();
    }
    endFx();
    blockUntil = Date.now() + 350;
    if (!animOn() || !document.body || open === shown) { shown = open; applyState(open); return; }
    shown = open;
    try {
      fx = open ? animOpen() : animClose();
      // chống kẹt: hiệu ứng không báo xong (tab bị làm chậm...) thì tự kết thúc để menu/nút hoa không bị ẩn mãi
      var fxMine = fx; setTimeout(function () { if (fx && fx === fxMine) endFx(); }, 3000 * speed() + 1500);
    }
    catch (e) {
      fx = null;
      Array.prototype.slice.call(uiRoot.querySelectorAll(".hts-morph")).forEach(function (n) { n.remove(); });
      panel.style.pointerEvents = "";
      applyState(open);
    }
  }

  // ---------- Cô lập menu khỏi trang ----------
  ["pointerdown", "pointerup", "pointermove", "pointercancel", "mousedown", "mouseup", "click", "dblclick",
   "contextmenu", "touchstart", "touchmove", "touchend", "touchcancel", "wheel", "keydown", "keyup", "keypress"
  ].forEach(function (t) { host.addEventListener(t, function (e) { e.stopPropagation(); }, false); });
  ["mousedown", "mouseup", "click", "dblclick"].forEach(function (t) {
    window.addEventListener(t, function (e) {
      if (!e.isTrusted || Date.now() > blockUntil || e.target === host) return;
      e.stopImmediatePropagation(); e.preventDefault();
    }, true);
  });
  // Chặn "click ma" rơi vào menu: sau khi chạm nút hoa, trình duyệt còn sinh thêm một cú click
  // xuống đúng chỗ ngón tay (lúc đó là nút của menu). Chỉ nhận click khi lần chạm BẮT ĐẦU trên chính phần tử đó.
  var padDown = { el: null };
  uiRoot.addEventListener("pointerdown", function (e) { padDown.el = e.target; }, true);
  uiRoot.addEventListener("click", function (e) {
    if (!e.isTrusted || e.detail === 0) return;   // phím Enter/Space (detail = 0) hoặc click do script: cho qua
    var d = padDown.el, t = e.target;
    if (d && t && (t === d || (t.contains && t.contains(d)) || (d.contains && d.contains(t)))) return;
    e.stopImmediatePropagation(); e.preventDefault();
  }, true);

  // Phím tắt toàn cục (bỏ qua khi đang gõ trong ô nhập)
  document.addEventListener("keydown", function (e) {
    if (rvOv) return;   // đang xem lại ván: không kích hoạt phím tắt của bot
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var t = (e.composedPath && e.composedPath()[0]) || e.target;
    var tn = t && t.tagName ? String(t.tagName).toLowerCase() : "";
    if (tn === "input" || tn === "textarea" || tn === "select" || (t && t.isContentEditable)) return;
    var k = e.key ? e.key.toLowerCase() : "";
    if (shown && k === "x") { setPanel(false); return; }
    if (!cfg.hotkeys) return;
    if (k === " " || e.code === "Space") {
      if (cfg.mode === "manual") { e.preventDefault(); oneShot = true; lastKey = ""; tickSoon(); }
    } else if (k === "p") {
      setPaused(!cfg.paused);
    } else if (k === "m") {
      cycleMode();
    } else if (k === "h") {
      toggleCleanView();
    }
  }, true);

  panel.addEventListener("pointerdown", function (e) {
    if (!animOn() || e.button > 0) return;
    var b = e.target && e.target.closest ? e.target.closest(".hts-btn,.hts-pm") : null;
    if (!b) return;
    var r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2, sp = document.createElement("span");
    sp.style.cssText = "position:absolute;z-index:0;pointer-events:none;border-radius:50%;background:radial-gradient(circle,#ffe9c766,#ffe9c700 70%);width:" + d + "px;height:" + d + "px;left:" + (e.clientX - r.left - d / 2) + "px;top:" + (e.clientY - r.top - d / 2) + "px";
    b.appendChild(sp);
    try {
      var an = sp.animate([{ transform: "scale(0)", opacity: 1 }, { transform: "scale(1)", opacity: 0 }], { duration: 560 * speed(), easing: "cubic-bezier(.22,1,.36,1)" });
      an.onfinish = function () { sp.remove(); };
    } catch (x) { sp.remove(); }
  }, true);

  var pd = null;
  bar.addEventListener("pointerdown", function (e) {
    var r = panel.getBoundingClientRect();
    pd = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    try { bar.setPointerCapture(e.pointerId); } catch (x) {}
  });
  bar.addEventListener("pointermove", function (e) {
    if (!pd) return;
    var p = movePanel(e.clientX - pd.dx, e.clientY - pd.dy);
    cfg.px = p.x; cfg.py = p.y;
  });
  function endDrag() { if (pd) { pd = null; save(); } }
  bar.addEventListener("pointerup", endDrag);
  bar.addEventListener("pointercancel", endDrag);

  var rs = null, MIN_W = 230, MIN_H = 170;
  function clampN(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function endRs() { if (rs) { rs = null; save(); } }
  ["n", "s", "e", "w", "nw", "ne", "sw", "se"].forEach(function (d) {
    var hd = el("div", "hts-rs hts-rs-" + d);
    hd.addEventListener("pointerdown", function (e) {
      if (fx) return;
      var r = panel.getBoundingClientRect();
      rs = { x: e.clientX, y: e.clientY, l: r.left, t: r.top, w: r.width, h: r.height };
      try { hd.setPointerCapture(e.pointerId); } catch (x) {}
      e.preventDefault(); e.stopPropagation();
    });
    hd.addEventListener("pointermove", function (e) {
      if (!rs) return;
      var dx = e.clientX - rs.x, dy = e.clientY - rs.y, VW = window.innerWidth, VH = window.innerHeight;
      var l = rs.l, t = rs.t, w = rs.w, h = rs.h;
      if (d.indexOf("e") >= 0) w = clampN(rs.w + dx, MIN_W, VW - rs.l - 4);
      if (d.indexOf("s") >= 0) h = clampN(rs.h + dy, MIN_H, VH - rs.t - 10);
      if (d.indexOf("w") >= 0) { l = clampN(rs.l + dx, 0, rs.l + rs.w - MIN_W); w = rs.l + rs.w - l; }
      if (d.indexOf("n") >= 0) { t = clampN(rs.t + dy, 0, rs.t + rs.h - MIN_H); h = rs.t + rs.h - t; }
      panel.style.left = l + "px"; panel.style.top = t + "px";
      panel.style.right = "auto"; panel.style.bottom = "auto";
      panel.style.width = w + "px"; panel.style.height = h + "px"; panel.style.maxHeight = "none";
      cfg.px = l; cfg.py = t; cfg.pw = w; cfg.ph = h;
    });
    hd.addEventListener("pointerup", endRs);
    hd.addEventListener("pointercancel", endRs);
    panel.appendChild(hd);
  });

  function positionStudyBox() {
    if (!studyBox || studyBox.style.display === "none") return;
    if (cfg.sw && cfg.sh) {
      studyBox.style.width = clampN(cfg.sw, 210, window.innerWidth - 8) + "px";
      studyBox.style.height = clampN(cfg.sh, 110, window.innerHeight - 16) + "px";
    }
    if (cfg.sx !== null && cfg.sy !== null) {
      var sw = studyBox.offsetWidth || cfg.sw || 300, sh = studyBox.offsetHeight || cfg.sh || 150;
      studyBox.style.left = clampN(cfg.sx, 0, Math.max(0, window.innerWidth - sw)) + "px";
      studyBox.style.top = clampN(cfg.sy, 0, Math.max(0, window.innerHeight - sh)) + "px";
      dockFlowerToStudyBox();
      return;
    }
    var board = getBoard();
    if (!board) return;
    if (studyBox.dataset.userPlaced === "1") return;
    var r = board.getBoundingClientRect(), h = studyBox.offsetHeight || 150;
    var w = studyBox.offsetWidth || Math.min(390, window.innerWidth - 24);
    var top = r.bottom + 8;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
    studyBox.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px";
    studyBox.style.top = top + "px";
    dockFlowerToStudyBox();
  }
  function dockFlowerToStudyBox() {
    if (!studyBox || studyBox.style.display === "none" || studyDetached) return;
    var r = studyBox.getBoundingClientRect();
    var flowerW = fab.offsetWidth || 58;
    root.style.transition = (studyDrag || studyResize) ? "none" : "left .34s cubic-bezier(.22,1,.36,1), top .34s cubic-bezier(.22,1,.36,1)";
    root.style.left = Math.max(0, Math.min(window.innerWidth - flowerW, r.right - flowerW + 16)) + "px";
    root.style.top = Math.max(0, r.top - 16) + "px";
    root.style.right = "auto"; root.style.bottom = "auto";
    root.style.zIndex = "2147483005";
  }
  function restoreFlowerPosition() {
    root.style.transition = "left .34s cubic-bezier(.22,1,.36,1), top .34s cubic-bezier(.22,1,.36,1)";
    if (cfg.fx !== null && cfg.fy !== null) {
      var fw = fab.offsetWidth || 58, fh = fab.offsetHeight || 58;
      root.style.left = clampN(cfg.fx, 0, Math.max(0, window.innerWidth - fw)) + "px";
      root.style.top = clampN(cfg.fy, 0, Math.max(0, window.innerHeight - fh)) + "px";
      root.style.right = "auto"; root.style.bottom = "auto";
    } else {
      root.style.left = ""; root.style.top = ""; root.style.right = ""; root.style.bottom = "";
    }
    root.style.zIndex = "";
  }
  restoreFlowerPosition();

  function renderStudyText(message) {
    var lines = String(message == null ? "Đang phân tích..." : message).split("\n");
    studyText.textContent = "";
    lines.forEach(function (line) {
      studyText.appendChild(el("span", "hts-line", line || " "));
    });
  }
  function studyLineNodes() { return [].slice.call(studyText.querySelectorAll(".hts-line")); }
  function staggerStudyText(enter, delay) {
    if (!animOn()) return;
    var sp = speed();
    studyLineNodes().slice(0, 20).forEach(function (n, i) {
      try {
        n.animate(enter
          ? [{ opacity: 0, transform: "translateY(10px) scale(.985)", filter: "blur(2px)" },
             { opacity: 1, transform: "translateY(0) scale(1)", filter: "blur(0)" }]
          : [{ opacity: 1, transform: "translateY(0)" },
             { opacity: 0, transform: "translateY(-5px)" }],
          { duration: (enter ? 380 : 180) * sp, delay: (delay + i * 42) * sp, easing: "cubic-bezier(.2,1.1,.3,1)", fill: "backwards" });
      } catch (e) {}
    });
  }
  function sweepStudyBox() {
    try {
      var sw = el("div", "hts-sweep");
      studyBox.appendChild(sw);
      var a = sw.animate([{ left: "-70%", opacity: 0 }, { left: "-15%", opacity: 1, offset: .35 }, { left: "120%", opacity: 0 }],
        { duration: 760 * speed(), easing: "cubic-bezier(.3,.7,.4,1)" });
      a.onfinish = function () { sw.remove(); };
      setTimeout(function () { sw.remove(); }, 1400 * speed());
    } catch (e) {}
  }
  var livePetals = [];
  function killPetal(p) {
    if (!p) return;
    var i = livePetals.indexOf(p);
    if (i >= 0) livePetals.splice(i, 1);
    try { p.style.display = "none"; } catch (e) {}
    if (p.parentNode) p.parentNode.removeChild(p);
  }
  function spawnPetal(i, n, cx, cy, sp) {
    var p = el("span", "hts-spark");
    var size = 6 + Math.random() * 7;
    p.style.width = size + "px"; p.style.height = size + "px";
    p.style.left = (cx - size / 2) + "px"; p.style.top = (cy - size / 2) + "px";
    p.style.background = i % 3 === 0
      ? "radial-gradient(circle at 35% 30%,#fff6cf,#ffd36b 55%,#ff7a3d00 74%)"
      : "radial-gradient(circle at 35% 30%,#ffd9e7,#f26d9f 58%,#c0395b00 76%)";
    uiRoot.appendChild(p);
    livePetals.push(p);
    while (livePetals.length > 64) killPetal(livePetals[0]);
    var ang = Math.PI * 2 * i / n + Math.random() * 0.7;
    var dist = 30 + Math.random() * 62;
    var dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist - 10;
    var dur = (600 + Math.random() * 300) * sp;
    var dead = false;
    var kill = function () {
      if (dead) return;
      dead = true;
      killPetal(p);
    };
    try {
      var a = p.animate([
        { transform: "translate(0,0) scale(.35) rotate(0deg)", opacity: 0, offset: 0 },
        { transform: "translate(" + (dx * .62) + "px," + (dy * .62) + "px) scale(1.05) rotate(90deg)", opacity: 1, offset: .35 },
        { transform: "translate(" + dx + "px," + dy + "px) scale(.16) rotate(210deg)", opacity: 0, offset: 1 }
      ], { duration: dur, easing: "cubic-bezier(.16,.8,.3,1)" });
      a.onfinish = kill;
      a.oncancel = kill;
    } catch (e) { kill(); }
    setTimeout(kill, dur + 180);
  }
  function petalBurst(n, origin) {
    if (!animOn()) return;
    var r = origin || root.getBoundingClientRect();
    var cx = r.left + (r.width || 0) / 2, cy = r.top + (r.height || 0) / 2;
    var sp = speed();
    for (var i = 0; i < n; i++) spawnPetal(i, n, cx, cy, sp);
  }
  function bloomStudyBox() {
    if (!animOn()) return;
    var sp = speed();
    var br = studyBox.getBoundingClientRect(), fr = root.getBoundingClientRect();
    var dx = fr.left + fr.width / 2 - (br.left + br.width / 2);
    var dy = fr.top + fr.height / 2 - (br.top + br.height / 2);
    try {
      var a = studyBox.animate([
        { opacity: 0, transform: "translate(" + dx + "px," + dy + "px) scale(.12) rotate(-5deg)", filter: "blur(5px)", borderRadius: "46px", clipPath: "inset(0 48% 88% 48% round 44px)", offset: 0 },
        { opacity: .92, transform: "translate(" + (dx * .52) + "px," + (dy * .52) + "px) scale(.8) rotate(2deg)", filter: "blur(0)", borderRadius: "22px", clipPath: "inset(0 0 0 0 round 22px)", offset: .44 },
        { opacity: 1, transform: "translate(" + (dx * .08) + "px," + (dy * .08) + "px) scale(1.045) rotate(-.8deg)", borderRadius: "14px", clipPath: "inset(0 0 0 0 round 14px)", offset: .76 },
        { opacity: 1, transform: "translate(0,0) scale(1) rotate(0)", borderRadius: "14px", clipPath: "inset(0 0 0 0 round 14px)", offset: 1 }
      ], { duration: 720 * sp, easing: "cubic-bezier(.18,.9,.22,1)", fill: "backwards" });
      a.onfinish = function () { try { a.cancel(); } catch (e) {} };
      studyBox.animate([
        { boxShadow: "0 5px 24px #000b, 0 0 0 0 #ffd36b00" },
        { boxShadow: "0 6px 30px #000c, 0 0 0 7px #ffd36b1f, 0 0 38px #ff7a3d77", offset: .5 },
        { boxShadow: "0 5px 24px #000b, 0 0 0 0 #ffd36b00" }
      ], { duration: 980 * sp, easing: "ease-out" });
      studyTitle.animate([
        { opacity: 0, transform: "translateX(-12px) scale(.94)" },
        { opacity: 1, transform: "translateX(0) scale(1)" }
      ], { duration: 420 * sp, delay: 160 * sp, easing: "cubic-bezier(.2,1.2,.3,1)", fill: "backwards" });
    } catch (e) {}
    sweepStudyBox();
    staggerStudyText(true, 150);
    petalBurst(7);
  }
  function refreshStudyBox() {
    if (!animOn()) return;
    try {
      studyBox.animate([{ filter: "brightness(1)" }, { filter: "brightness(1.3)" }, { filter: "brightness(1)" }],
        { duration: 460 * speed(), easing: "ease-in-out" });
    } catch (e) {}
    staggerStudyText(true, 0);
  }
  function showStudyBox(title, message) {
    if (!studyBox) return;
    if (title !== undefined && title !== null) studyTitle.textContent = title;
    if (message !== undefined && message !== null) renderStudyText(message);
    else if (!studyLineNodes().length) renderStudyText("Đang chờ phân tích thế cờ...");
    var hidden = studyBox.style.display === "none";
    if (hidden && studySuppressed && !studyClosing) return;
    if (cleanView || (panel && panel.style.display !== "none")) {
      if (!hidden) hideStudyBox(false);
      return;
    }
    if (studyClosing) {
      studyEpoch++;
      studyClosing = false;
      try {
        studyBox.getAnimations().forEach(function (a) {
          a.onfinish = null; a.oncancel = null; a.cancel();
        });
      } catch (e) {}
      studyBox.style.display = "flex";
      hidden = true;
    }
    if (hidden) {
      studyEpoch++;
      studyBox.style.display = "flex";
      studyDetached = false;
      studySuppressed = false;
      positionStudyBox();
      dockFlowerToStudyBox();
      bloomStudyBox();
    } else {
      positionStudyBox();
      refreshStudyBox();
    }
  }
  function hideStudyBox(openMenu, keepFlower) {
    if (!studyBox || studyBox.style.display === "none") {
      if (openMenu) setPanel(true);
      else if (!keepFlower) restoreFlowerPosition();
      return;
    }
    if (studyClosing && !openMenu && !keepFlower) return;
    var done = false, epoch = ++studyEpoch;
    studyDetached = !!keepFlower;
    if (keepFlower) studySuppressed = true;
    studyClosing = true;
    var br = studyBox.getBoundingClientRect(), fr = root.getBoundingClientRect();
    var dx = fr.left + fr.width / 2 - (br.left + br.width / 2);
    var dy = fr.top + fr.height / 2 - (br.top + br.height / 2);
    var finish = function () {
      if (done) return;
      done = true;
      if (epoch !== studyEpoch) return;
      studyClosing = false;
      try { studyBox.getAnimations().forEach(function (a) { a.cancel(); }); } catch (e) {}
      studyBox.style.display = "none";
      if (openMenu) setPanel(true);
      else if (!keepFlower) {
        studyDetached = false;
        root.style.zIndex = "";
        restoreFlowerPosition();
        petalBurst(4);
      } else {
        root.style.zIndex = "";
        petalBurst(3);
      }
    };
    if (animOn()) {
      try {
        staggerStudyText(false, 0);
        var a = studyBox.animate([
          { opacity: 1, transform: "translate(0,0) scale(1) rotate(0)", filter: "blur(0)", borderRadius: "14px", clipPath: "inset(0 0 0 0 round 14px)", offset: 0 },
          { opacity: 1, transform: "translate(" + (dx * .16) + "px," + (dy * .16) + "px) scale(.94) rotate(-1.2deg)", clipPath: "inset(0 0 0 0 round 14px)", offset: .2 },
          { opacity: .62, transform: "translate(" + (dx * .7) + "px," + (dy * .7) + "px) scale(.28) rotate(5deg)", filter: "blur(2px)", borderRadius: "38px", clipPath: "inset(0 38% 82% 38% round 38px)", offset: .76 },
          { opacity: 0, transform: "translate(" + dx + "px," + dy + "px) scale(.045) rotate(614deg)", filter: "blur(4px)", borderRadius: "58px", clipPath: "inset(0 49% 96% 49% round 58px)", offset: 1 }
        ], { duration: 540 * speed(), easing: "cubic-bezier(.55,0,.2,1)", fill: "forwards" });
        a.onfinish = finish;
        a.oncancel = finish;
        return;
      } catch (e) {}
    }
    finish();
  }

  var studyDrag = null, studyResize = null;
  studyHead.addEventListener("pointerdown", function (e) {
    if (e.button > 0) return;
    var r = studyBox.getBoundingClientRect();
    studyDrag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    studyBox.dataset.userPlaced = "1";
    try { studyHead.setPointerCapture(e.pointerId); } catch (x) {}
    e.preventDefault();
  });
  studyHead.addEventListener("pointermove", function (e) {
    if (!studyDrag) return;
    var r = studyBox.getBoundingClientRect();
    var l = Math.max(0, Math.min(window.innerWidth - r.width, e.clientX - studyDrag.dx));
    var t = Math.max(0, Math.min(window.innerHeight - r.height, e.clientY - studyDrag.dy));
    studyBox.style.left = l + "px"; studyBox.style.top = t + "px";
    cfg.sx = l; cfg.sy = t;
    dockFlowerToStudyBox();
  });
  function endStudyDrag() { if (studyDrag) { studyDrag = null; save(); } }
  studyHead.addEventListener("pointerup", endStudyDrag);
  studyHead.addEventListener("pointercancel", endStudyDrag);
  ["n", "s", "e", "w", "nw", "ne", "sw", "se"].forEach(function (d) {
    var h = el("div", "hts-study-rs hts-study-rs-" + d);
    h.addEventListener("pointerdown", function (e) {
      if (e.button > 0) return;
      var r = studyBox.getBoundingClientRect();
      studyResize = { x: e.clientX, y: e.clientY, l: r.left, t: r.top, w: r.width, h: r.height };
      studyBox.dataset.userPlaced = "1";
      try { h.setPointerCapture(e.pointerId); } catch (x) {}
      e.preventDefault(); e.stopPropagation();
    });
    h.addEventListener("pointermove", function (e) {
      if (!studyResize) return;
      var q = studyResize, dx = e.clientX - q.x, dy = e.clientY - q.y;
      var l = q.l, t = q.t, w = q.w, hh = q.h;
      if (d.indexOf("e") >= 0) w = Math.max(210, Math.min(window.innerWidth - q.l, q.w + dx));
      if (d.indexOf("s") >= 0) hh = Math.max(110, Math.min(window.innerHeight - q.t, q.h + dy));
      if (d.indexOf("w") >= 0) { l = Math.max(0, Math.min(q.l + q.w - 210, q.l + dx)); w = q.l + q.w - l; }
      if (d.indexOf("n") >= 0) { t = Math.max(0, Math.min(q.t + q.h - 110, q.t + dy)); hh = q.t + q.h - t; }
      studyBox.style.left = l + "px"; studyBox.style.top = t + "px";
      studyBox.style.width = w + "px"; studyBox.style.height = hh + "px";
      cfg.sx = l; cfg.sy = t; cfg.sw = w; cfg.sh = hh;
      dockFlowerToStudyBox();
    });
    function end() { if (studyResize) { studyResize = null; save(); } }
    h.addEventListener("pointerup", end); h.addEventListener("pointercancel", end);
    studyBox.appendChild(h);
  });
  window.addEventListener("resize", function () {
    positionStudyBox();
    if (cfg.mode !== "study" || !studyBox || studyBox.style.display === "none") restoreFlowerPosition();
  });
  window.addEventListener("scroll", positionStudyBox, true);

  function refresh() {
    setText(pauseBtn, cfg.paused ? "▶ Chạy tiếp" : "⏸ Tạm dừng");
    setText(modeBtn, "Chế độ: " + MODE_NAME[cfg.mode]);
    if (cfg.mode !== "study" && studyBox && studyBox.style.display !== "none") studyBox.style.display = "none";
    var showMove = cfg.mode === "manual", wasMove = moveBtn.style.display === "block";
    moveBtn.style.display = showMove ? "block" : "none";
    if (showMove && !wasMove && canAnim && panel.style.display !== "none") {
      try { moveBtn.animate([{ opacity: 0, transform: "translateY(-8px) scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 300 * speed(), easing: "cubic-bezier(.22,1,.36,1)" }); } catch (e) {}
    }
    evalBox.style.display = cfg.showEval ? "block" : "none";
    syncs.forEach(function (f) { f(); });
  }
  refresh();

  // Ảnh nền menu
  var bgData = "";
  function paintBg() {
    if (!bgData) { panel.style.backgroundImage = ""; return; }
    var a = Math.min(1, Math.max(0, cfg.dim / 100));
    panel.style.backgroundImage = 'linear-gradient(rgba(25,6,8,' + a + '),rgba(12,4,6,' + Math.min(1, a + 0.1) + ')),url("' + bgData + '")';
    panel.style.backgroundSize = "cover"; panel.style.backgroundPosition = "center";
  }
  function applyBg() {
    if (!cfg.bgUrl) { bgData = ""; paintBg(); return; }
    GM_xmlhttpRequest({
      method: "GET", url: cfg.bgUrl, responseType: "blob",
      onload: function (r) {
        var fr = new FileReader();
        fr.onload = function () { bgData = fr.result; paintBg(); };
        fr.readAsDataURL(r.response);
      },
      onerror: function () { fail("không tải được ảnh nền"); }
    });
  }
  try { applyBg(); } catch (e) { showErr(e); }

  // Kéo nút để dời (lưu vị trí), giữ 0.48s để ẩn/hiện nhanh gợi ý, chạm nhẹ để mở/đóng menu
  var drag = null, holdTimer = 0;
  function clearHold() { if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0; } }
  fab.addEventListener("pointerdown", function (e) {
    var r = root.getBoundingClientRect();
    root.style.transition = "none";
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, x: e.clientX, y: e.clientY, moved: false, held: false };
    fab.classList.add("press");
    try { fab.setPointerCapture(e.pointerId); } catch (x) {}
    clearHold();
    holdTimer = setTimeout(safe(function () {
      holdTimer = 0;
      if (!drag || drag.moved) return;
      drag.held = true;
      fab.classList.remove("press");
      popFab();
      toggleCleanView();
    }), 480);
  });
  fab.addEventListener("pointermove", function (e) {
    if (!drag) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 8) {
      drag.moved = true; clearHold(); fab.classList.remove("press"); fab.classList.add("lift");
      root.style.transition = "none";
      if (cfg.mode === "study" && studyBox && studyBox.style.display !== "none") {
        studyDetached = true;
        studySuppressed = true;
        hideStudyBox(false, true);
        petalBurst(4);
      }
    }
    if (drag.moved) {
      var fw = fab.offsetWidth || 58, fh = fab.offsetHeight || 58;
      var lx = clampN(e.clientX - drag.dx, 0, Math.max(0, window.innerWidth - fw));
      var ty = clampN(e.clientY - drag.dy, 0, Math.max(0, window.innerHeight - fh));
      root.style.left = lx + "px"; root.style.top = ty + "px";
      root.style.right = "auto"; root.style.bottom = "auto";
      cfg.fx = lx; cfg.fy = ty;
    }
  });
  fab.addEventListener("pointerup", function () {
    clearHold();
    var tap = drag && !drag.moved && !drag.held;
    var wasMoved = drag && drag.moved;
    drag = null;
    fab.classList.remove("press", "lift");
    if (wasMoved) save();
    if (tap) {
      if (cfg.mode === "study" && studyBox && panel.style.display === "none") {
        if (studyBox.style.display !== "none") {
          hideStudyBox(true);
        } else {
          studySuppressed = false;
          studyDetached = false;
          if (cleanView) { cleanView = false; updateFab(); draw(); }
          showStudyBox();
        }
      } else setPanel(panel.style.display === "none");
    }
  });
  fab.addEventListener("pointercancel", function () { clearHold(); drag = null; fab.classList.remove("press", "lift"); });
  // Chạm xong thì không cho trình duyệt sinh thêm click xuống phần tử nằm dưới ngón tay
  fab.addEventListener("touchend", function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false });

  // Hiệu ứng nút theo trạng thái
  var curSt = "load", lastTs = "";
  function alertPing(changed) {
    if (!animOn()) return;
    var sp = speed();
    try {
      waveEl.animate([{ transform: "scale(.82)", opacity: 0.95 }, { transform: "scale(1.85)", opacity: 0 }],
        { duration: 820 * sp, easing: "cubic-bezier(.16,.9,.3,1)" });
      fab.animate([
        { transform: "translateX(0) rotate(0deg)", offset: 0 }, { transform: "translateX(-2.5px) rotate(-4deg)", offset: 0.2 },
        { transform: "translateX(2.5px) rotate(4deg)", offset: 0.4 }, { transform: "translateX(-1.5px) rotate(-2deg)", offset: 0.6 },
        { transform: "translateX(1px) rotate(1deg)", offset: 0.8 }, { transform: "translateX(0) rotate(0deg)", offset: 1 }
      ], { duration: 460 * sp, easing: "ease-out" });
      if (changed) badgeEl.animate([{ scale: 1 }, { scale: 1.45 }, { scale: 0.9 }, { scale: 1 }], { duration: 520 * sp, easing: "ease-out" });
    } catch (e) {}
  }
  function updateFab() {
    var s = "idle";
    if (engineFail || Date.now() < errUntil) s = "err";
    else if (cfg.paused) s = "pause";
    else if (!ready) s = "load";
    else if (job && !job.cancel) s = "think";
    else if (waitMe) s = "go";
    if (s !== curSt) {
      fab.classList.remove("st-" + curSt); fab.classList.add("st-" + s);
      if (s === "err" && animOn()) {
        try {
          fab.animate([
            { transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(4px)" },
            { transform: "translateX(-3px)" }, { transform: "translateX(3px)" }, { transform: "translateX(-1.5px)" },
            { transform: "translateX(1.5px)" }, { transform: "translateX(0)" }
          ], { duration: 520 * speed(), easing: "ease-out" });
        } catch (e) {}
      }
      curSt = s;
    }
    fab.classList.toggle("st-clean", cleanView);
    var warn = !!(cfg.showThreat && threat && !cleanView);
    fab.classList.toggle("warn", warn);
    var ts = warn ? threat.from + threat.to : "";
    if (ts !== lastTs) { var was = lastTs; lastTs = ts; if (ts) { alertPing(!!was); soundThreat(); } }
    iconSpin.target(s === "think" ? 150 : s === "load" ? 50 : 0);
    ringLoadSpin.target(s === "load" ? 300 : 0);
    ringThinkSpin.target(s === "think" ? 520 : 0);
  }
  function introPop() {
    if (!animOn()) return;
    try {
      root.animate([
        { transform: "scale(.2) rotate(-160deg)", opacity: 0, offset: 0 },
        { transform: "scale(1.14) rotate(12deg)", opacity: 1, offset: 0.6 },
        { transform: "scale(.96) rotate(-3deg)", opacity: 1, offset: 0.82 },
        { transform: "scale(1) rotate(0deg)", opacity: 1, offset: 1 }
      ], { duration: 860 * speed(), easing: "cubic-bezier(.2,1.1,.3,1)", fill: "backwards" });
    } catch (e) {}
    petalBurst(8);
  }

  // ---------- Engine (SF19 lite / SF16 NNUE / SF10) ----------
  function cleanupEngine() {
    if (engineTimer) { clearTimeout(engineTimer); engineTimer = 0; }
    if (sf) { try { sf.terminate(); } catch (e) {} sf = null; }
    while (blobUrls.length) { try { URL.revokeObjectURL(blobUrls.pop()); } catch (e) {} }
    ready = false; job = null; hasUciElo = false;
    inSearch = false; skipBest = 0; engineWarm = false;
  }
  // lỗi tải/khởi tạo: có engine dự phòng thì chuyển (SF19 -> SF16 -> SF10), hết thì báo lỗi
  function engineDown(which, msg) {
    var fb = ENG[which] && ENG[which].fb;
    if (fb) { status(msg + ", chuyển sang " + ENG[fb].short + "..."); loadEngine(fb, true); }
    else { engineFail = true; pbarOff(); status(msg); }
  }
  function spawnWorker(gen, jsText, wasmBlob, isFallback) {
    if (gen !== engineGen) return;
    engSrc = { js: jsText, wasm: wasmBlob };   // giữ lại để mở engine riêng cho phần xem lại ván
    try {
      var jsUrl = URL.createObjectURL(new Blob([jsText], { type: "application/javascript" }));
      blobUrls.push(jsUrl);
      var workerUrl = jsUrl;
      if (wasmBlob) {
        var wasmUrl = URL.createObjectURL(new Blob([wasmBlob], { type: "application/wasm" }));
        blobUrls.push(wasmUrl);
        workerUrl = jsUrl + "#" + encodeURIComponent(wasmUrl);
      }
      sf = new Worker(workerUrl);
      sf.onerror = function (e) {
        if (gen !== engineGen) return;
        engineDown(engineActive, "worker lỗi: " + (e.message || "bị chặn"));
      };
      sf.onmessage = safe(function (ev) { if (gen === engineGen) onEngine(ev); });
      sf.postMessage("uci");
    } catch (e) {
      engineDown(engineActive, "không khởi tạo được worker: " + e.message);
    }
  }
  function loadEngine(which, isFallback) {
    cleanupEngine();
    if (!ENG[which]) which = "sf16";
    var E = ENG[which];
    var gen = ++engineGen;
    engineActive = which;
    engineFail = false;
    // giới hạn Elo đổi theo phiên bản (engine báo lại số chính xác ngay sau khi nạp xong)
    var wasMaxElo = eloLoaded && cfg.elo >= uciEloMax;   // đang để Elo tối đa thì sang engine khác vẫn tối đa
    eloLoaded = true;
    uciEloMin = E.eloMin; uciEloMax = E.eloMax;
    if (eloInput) { eloInput.min = ELO_FLOOR; eloInput.max = uciEloMax; }
    cfg.elo = wasMaxElo ? uciEloMax : clampN(cfg.elo, ELO_FLOOR, uciEloMax);
    save();
    syncs.forEach(function (f) { f(); });
    status("đang tải " + E.label + "...");
    pbarSet(-1);

    engineTimer = setTimeout(function () {
      if (gen !== engineGen || ready) return;
      engineDown(which, E.short + " phản hồi chậm");
    }, which === "max" ? 120000 : 12000);

    function onLoadFail() {
      if (gen !== engineGen) return;
      engineDown(which, "không tải được " + E.short);
    }

    try {
      if (which === "max") {
        if (typeof WebAssembly !== "object") { onLoadFail(); return; }
        if (maxMem) { spawnWorker(gen, maxMem.js, maxMem.wasm, isFallback); return; }
        idbGet("max", function (err, rec) {
          if (gen !== engineGen) return;
          if (err || !rec || !rec.js || !rec.wasm) { onLoadFail(); return; }
          spawnWorker(gen, rec.js, rec.wasm, isFallback);
        });
        return;
      }
      if (E.wasm) {
        if (typeof WebAssembly !== "object") { onLoadFail(); return; }
        var spd = mkSpeed(0);
        GM_xmlhttpRequest({
          method: "GET", url: E.wasm, responseType: "arraybuffer",
          onprogress: function (pg) { if (gen !== engineGen) return; var sp = spd(pg); pbarSet(sp.pct); setText(extremeInfo, "Đang tải " + E.short + ": " + sp.text); },
          onload: function (wr) {
            if (gen !== engineGen) return;
            if (!wr.response || wr.status >= 400) { onLoadFail(); return; }
            GM_xmlhttpRequest({
              method: "GET", url: E.js,
              onload: function (jr) {
                if (gen !== engineGen) return;
                if (!jr.responseText || jr.status >= 400) { onLoadFail(); return; }
                spawnWorker(gen, jr.responseText, wr.response, isFallback);
              },
              onerror: onLoadFail
            });
          },
          onerror: onLoadFail
        });
      } else {
        GM_xmlhttpRequest({
          method: "GET", url: E.js,
          onload: function (r) {
            if (gen !== engineGen) return;
            if (!r.responseText || r.status >= 400) { onLoadFail(); return; }
            spawnWorker(gen, r.responseText, null, isFallback);
          },
          onerror: onLoadFail
        });
      }
    } catch (e) { onLoadFail(); }
  }
  loadEngine(ENG[cfg.engine] ? cfg.engine : "sf16", false);

  function onEngine(e) {
    var line = String(e.data);
    var eloOpt = line.match(/option name UCI_Elo type spin .* min (\d+) max (\d+)/);
    if (eloOpt) {
      hasUciElo = true;
      uciEloMin = +eloOpt[1]; uciEloMax = +eloOpt[2];
      if (ENG[engineActive]) { ENG[engineActive].eloMin = uciEloMin; ENG[engineActive].eloMax = uciEloMax; }
      if (eloInput) { eloInput.min = ELO_FLOOR; eloInput.max = uciEloMax; }
      cfg.elo = clampN(cfg.elo, ELO_FLOOR, uciEloMax);
      save();
      syncs.forEach(function (f) { f(); });
      return;
    }
    if (line === "uciok") { sf.postMessage("isready"); return; }
    if (line === "readyok") {
      if (engineTimer) { clearTimeout(engineTimer); engineTimer = 0; }
      ready = true;
      pbarOff();
      if (!extremeBusy) setText(extremeInfo, "✔ " + (ENG[engineActive] || ENG.sf16).short + " sẵn sàng");
      status(((ENG[engineActive] || ENG.sf16).short) + " sẵn sàng");
      tickSoon();
      return;
    }
    if (line.indexOf("info") === 0 && job && !job.cancel) {
      var mpm = line.match(/ multipv (\d+)/), mpIdx = mpm ? +mpm[1] : 1;
      if (job.kind === "best" && !/ (lowerbound|upperbound)/.test(line)) {
        var ms = line.match(/ score (cp|mate) (-?\d+)/), md = line.match(/ depth (\d+)/);
        var mpp = line.match(/ pv ((?:[a-h][1-8][a-h][1-8][qrbn]?\s*)+)/);
        if (ms && mpp) {
          job.mpv = job.mpv || {};
          job.mpv[mpIdx] = { score: ms[1] === "cp" ? +ms[2] : null, mate: ms[1] === "mate" ? +ms[2] : null,
                             depth: md ? +md[1] : 0, pv: mpp[1].trim().split(/\s+/) };
        }
      }
      if (mpIdx !== 1) return;
      var s = line.match(/ score (cp|mate) (-?\d+)/), d = line.match(/ depth (\d+)/);
      if (s) {
        var v = +s[2];
        job.score = s[1] === "cp" ? v : null;
        job.mate = s[1] === "mate" ? v : null;
        if (job.kind === "best") {
          var t = s[1] === "mate" ? "chiếu hết sau " + Math.abs(v) + (v < 0 ? " (bất lợi)" : "")
                                  : (v > 0 ? "+" : "") + (v / 100).toFixed(2);
          var repTxt = T.rep >= 2 ? "  ⚠ lặp " + T.rep + "/3" : "";
          evalBox.textContent = "Đánh giá: " + t + (d ? "  (sâu " + d[1] + ")" : "") + repTxt;
        }
      }
      if (job.kind === "best") {
        var pvMatch = line.match(/ pv ((?:[a-h][1-8]){2,}(?:[qrbn])?(?:\s+[a-h][1-8][a-h][1-8][qrbn]?)*)/);
        if (pvMatch) {
          job.pv = pvMatch[1].trim().split(/\s+/);
          var m = job.pv[0].match(/^([a-h][1-8])([a-h][1-8])/);
          if (m) thinkMove = { from: m[1], to: m[2] };
        }
      }
      return;
    }
    if (line.indexOf("bestmove") === 0) {
      inSearch = false;
      if (skipBest > 0) { skipBest--; return; }   // bestmove của lần tìm đã bị dừng, không tính cho việc mới
      engineWarm = true;
      onBest(line);
    }
  }

  // ---------- Chơi thông minh ----------
  // Bật: Elo bot = Elo đối thủ + 100 + mức bù tự tăng + phần chỉnh tay (không đọc được Elo đối thủ thì lấy thanh Elo).
  // Mức bù tăng khi (1) đối thủ đi hay hơn mức Elo hiện tại của bot (đo bằng điểm họ mất mỗi nước, sau >= 3 nước),
  // (2) bot đang thua; giảm khi bot đã hơn rõ. Bấm ô phải để tăng tay.
  var smartBoost = 0, smartManual = 0, smartKey = "", smartElo = 0, oppEloSeen = null;
  var smartOppEval = null, smartOppFor = "", smartAcpl = null, smartN = 0, smartWasStart = false;
  // Quét Elo đối thủ: 0 = trước nước đầu (đọc 1 lần rồi giữ), 1 = vừa đi nước đầu (đọc lại 1 lần), 2 = đã khoá cả ván
  var oppPhase = 0, oppPhaseAt = 0;
  // Bù Elo TỨC THÌ khi đối thủ đang hơn thế (tính lại theo từng lần đo, không cộng dồn); smartRerunKey: mỗi thế chỉ tính lại 1 lần
  var smartDeficit = 0, smartRerunKey = "";
  function readOppElo() {
    var top = document.querySelector(".board-layout-top");
    if (!top) return null;
    var re = /(?:^|[^\d:.])(\d{3,4})(?![\d:])/;
    var cands = top.querySelectorAll("[class*='rating'], [class*='tagline'], [data-cy*='rating']");
    var i, m;
    for (i = 0; i < cands.length; i++) {
      m = re.exec(" " + (cands[i].textContent || ""));
      if (m && +m[1] >= 100 && +m[1] <= 3500) return +m[1];
    }
    m = /\((\d{3,4})\)/.exec(top.textContent || "");
    if (m && +m[1] >= 100 && +m[1] <= 3500) return +m[1];
    m = re.exec(" " + (top.textContent || ""));
    return (m && +m[1] >= 100 && +m[1] <= 3500) ? +m[1] : null;
  }
  function readOppName() {
    var top = document.querySelector(".board-layout-top");
    if (!top) return "";
    var n = top.querySelector("[class*='username'], [data-test-element*='username']");
    var t = n ? txt(n) : txt(top).replace(/[\d()\[\]:.]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 24);
    return t.slice(0, 40);
  }
  function winOffset() { return 100; }   // Elo bot khởi điểm = Elo đối thủ + 100
  var SMART_CAP = 500;                   // bot không được vượt Elo đối thủ + 100 quá 500 (kể cả mức bù tự tăng và chỉnh tay)
  var smartOppName = "";
  // Đồng bộ Elo đối thủ MỖI LẦN gọi: đọc lại từ trang, đổi đối thủ (đổi tên) thì xoá sạch số liệu cũ,
  // không đọc được thì lấy Elo đã nhớ theo tên bot, không có nữa thì để trống (không dùng số của đối thủ cũ).
  function smartSync() {
    if (oppPhase === 2 && oppEloSeen) return;   // đã quét lại sau nước đầu: khoá Elo đối thủ đến hết ván
    var name = readOppName(), elo = (oppPhase === 0 && oppEloSeen) ? null : readOppElo();   // trước nước đầu: đã có Elo thì giữ, không đọc lại mỗi nhịp
    if (name && name !== smartOppName) {
      var fresh = smartOppName !== "";
      smartOppName = name;
      oppEloSeen = null;
      if (fresh) { smartBoost = 0; smartManual = 0; smartKey = ""; smartElo = 0; smartOppEval = null; smartOppFor = ""; smartAcpl = null; smartN = 0; smartDeficit = 0; smartRerunKey = ""; }
    }
    if (elo) {
      oppEloSeen = elo;
      if (name && cfg.oppCache[name] !== elo) { cfg.oppCache[name] = elo; save(); }
    } else if (!oppEloSeen && name && cfg.oppCache[name]) {
      oppEloSeen = cfg.oppCache[name];
    }
    // Sau nước đi đầu tiên: quét Elo đối thủ thêm đúng một lần rồi khoá (không đọc được trong 3s thì khoá luôn)
    if (oppPhase === 1 && (elo || Date.now() - oppPhaseAt > 3000)) oppPhase = 2;
  }
  // Elo gốc để tính cho bot: Elo đối thủ + 100; chưa biết đối thủ thì lấy thanh Elo nhưng không quá 1500 (tránh bot quá mạnh)
  function smartBase() {
    return oppEloSeen ? oppEloSeen + winOffset() : clampN(cfg.elo, ELO_FLOOR, 1500);
  }
  function smartTarget() {
    smartSync();
    var base = smartBase();
    var add = smartBoost + smartManual + smartDeficit;
    return clampN(Math.round((base + add) / 10) * 10, ELO_FLOOR, uciEloMax);   // trần = giới hạn của engine đang chạy
  }
  function smartReset() {
    smartBoost = 0; smartManual = 0; smartKey = ""; smartElo = 0; smartOppEval = null; smartOppFor = ""; smartAcpl = null; smartN = 0; smartDeficit = 0; smartRerunKey = "";
    oppEloSeen = null; smartOppName = ""; oppPhase = 0; oppPhaseAt = 0;   // ván mới: bỏ Elo đối thủ cũ, đọc lại từ trang
  }
  function scoreOf(j) { return j.mate ? (j.mate > 0 ? 3000 : -3000) : j.score; }
  // e = điểm (centipawn) theo góc nhìn của bot; âm = đối thủ đang hơn. Hơn 1 điểm (100 cp) thì tăng cfg.smartPerPawn Elo,
  // tuyến tính theo mức hơn; chỉ tính từ khi hơn >= 0,3 điểm (bỏ nhiễu nhỏ). Trần cuối cùng là Elo tối đa của engine (xem smartTarget).
  function deficitBoost(e) {
    if (-e < 30) return 0;
    return Math.round(-e * (+cfg.smartPerPawn || 0) / 100 / 10) * 10;
  }
  function smartObserve(j) {
    var e = scoreOf(j);
    if (e === null || e === undefined) return;
    smartDeficit = deficitBoost(e);               // đối thủ hơn thế bao nhiêu thì Elo bot tăng ngay bấy nhiêu (hết hơn thì về 0)
    if (smartKey === j.ctx.key) return;           // cùng một thế, không tính hai lần
    smartKey = j.ctx.key;
    // điểm đối thủ vừa mất: (đánh giá của họ trước nước đi) + (đánh giá của mình sau nước đi) = mất bao nhiêu so với nước tốt nhất
    if (smartOppEval !== null) {
      var cpl = clampN(smartOppEval + e, 0, 500);
      smartOppEval = null;
      smartAcpl = smartAcpl === null ? cpl : smartAcpl * 0.65 + cpl * 0.35;
      smartN++;
      if (smartN >= 3 && smartElo > 0) {
        var est = clampN(3000 - 20 * smartAcpl, 400, 3300);          // ước lượng Elo đối thủ từ độ chính xác (gần đúng)
        if (est > smartElo) smartBoost += clampN(Math.round((est - smartElo) / 2 / 25) * 25, 25, 150);
      }
    }
    if (e >= 400) smartBoost -= 50;
    smartBoost = clampN(smartBoost, 0, SMART_CAP);
  }
  function showSmart() {
    smartRow.style.display = cfg.smart ? "flex" : "none";
    smartNote.style.display = cfg.smart ? "block" : "none";
    perPawnSlider.style.display = cfg.smart ? "" : "none";
    if (!cfg.smart) return;
    var tgt = smartElo || smartTarget();
    var o = String(oppEloSeen || "?"), b = String(tgt);
    if (oppVal.textContent !== o) oppVal.textContent = o;
    if (botVal.textContent !== b) botVal.textContent = b;
  }
  syncs.push(showSmart);
  showSmart();   // ẩn/hiện ô Elo ngay từ đầu theo công tắc

  function runJob(kind) {
    var c = cur;
    if (inSearch) { sf.postMessage("stop"); skipBest++; inSearch = false; }
    job = { kind: kind, ctx: c, cancel: false, score: null, mate: null };
    jobAt = Date.now();
    if (kind === "opp") {
      // đo nước tốt nhất của đối thủ ở thế họ sắp đi (full sức, ngắn) để biết họ đi hay đến mức nào
      if (hasUciElo) sf.postMessage("setoption name UCI_LimitStrength value false");
      sf.postMessage("setoption name Skill Level value 20");
      sf.postMessage("setoption name MultiPV value 1");
      sf.postMessage("position fen " + c.place + " " + (c.white ? "w" : "b") + " " + c.cs + " " + c.ep + " " + c.half + " " + c.full);
      sf.postMessage("go movetime 300"); inSearch = true;
    } else if (kind === "threat") {
      if (hasUciElo) sf.postMessage("setoption name UCI_LimitStrength value false");
      sf.postMessage("setoption name Skill Level value 20");
      sf.postMessage("setoption name MultiPV value 1");
      sf.postMessage("position fen " + c.place + " " + (c.white ? "b" : "w") + " " + c.cs + " - 0 " + c.full);
      sf.postMessage("go movetime " + cfg.threatMs); inSearch = true;
    } else {
      thinkMove = null;
      if (!evalBox.textContent) evalBox.textContent = "Đánh giá: ...";
      if (cfg.mode === "study") studyPv = [];
      var useElo;
      if (cfg.smart && c.action === "play") { smartElo = smartTarget(); useElo = smartElo; }
      else useElo = clampN(cfg.elo, ELO_FLOOR, uciEloMax);
      job.useElo = useElo;
      var isPlay = c.action === "play";
      var sabo = isPlay ? saboActive() : "";
      var weak = (isPlay && !sabo) ? weakFrac(useElo) : 0;
      var wantMist = isPlay && !sabo && weak === 0 && mistakeWanted();
      job.sabo = sabo; job.weak = weak; job.wantMist = wantMist;
      if (sabo) {
        // phá chuỗi: cần engine mạnh, xếp hạng gần hết các nước để chọn nước yếu có kiểm soát
        if (hasUciElo) sf.postMessage("setoption name UCI_LimitStrength value false");
        sf.postMessage("setoption name Skill Level value 20");
      } else if (weak > 0) {
        // Elo thấp hơn mức engine hỗ trợ: engine ở mức yếu nhất, bot tự thêm tỉ lệ đi nước kém
        if (hasUciElo) {
          sf.postMessage("setoption name UCI_LimitStrength value true");
          sf.postMessage("setoption name UCI_Elo value " + uciEloMin);
        } else sf.postMessage("setoption name Skill Level value 0");
      } else if (hasUciElo && useElo < uciEloMax) {
        sf.postMessage("setoption name UCI_LimitStrength value true");
        sf.postMessage("setoption name UCI_Elo value " + clampN(useElo, uciEloMin, uciEloMax));
      } else {
        // Elo tối đa = sức mạnh đầy đủ; Stockfish 10 không có UCI_Elo nên quy đổi Elo sang Skill Level
        if (hasUciElo) sf.postMessage("setoption name UCI_LimitStrength value false");
        sf.postMessage("setoption name Skill Level value " + (hasUciElo ? 20 : clampN(Math.round((useElo - 800) / 100), 0, 20)));
      }
      if (cfg.smart && isPlay) showSmart();
      sf.postMessage("setoption name MultiPV value " + (sabo ? 40 : weak > 0 ? 8 : wantMist ? 6 : (wantMulti(c) ? 2 : 1)));
      sf.postMessage("position fen " + c.place + " " + (c.white ? "w" : "b") + " " + c.cs + " " + c.ep + " " + c.half + " " + c.full);
      if (job.sabo) sf.postMessage(cfg.depth > 0 ? "go depth " + Math.min(cfg.depth, 14) : "go movetime " + Math.min(cfg.think, 900));
      else if (job.weak > 0) sf.postMessage("go depth " + (job.weak > 0.6 ? 1 : 2));
      else sf.postMessage(cfg.depth > 0 ? "go depth " + cfg.depth : "go movetime " + cfg.think);
      inSearch = true;
    }
  }
  // ---------- Antiban: đi yếu dưới Elo engine / cố ý sai / phá chuỗi thắng ----------
  var MIST_WIN_CP = 300, MIST_MIN_DROP = 25, MIST_MAX_DROP = 200;
  function mpvScore(l) {
    if (l.mate !== null && l.mate !== undefined) return l.mate > 0 ? 3000 : -3000;
    return (l.score === null || l.score === undefined) ? 0 : l.score;
  }
  // Elo bot thấp hơn mức thấp nhất của engine -> 0..1 (1 = Elo sàn)
  function weakFrac(elo) {
    var lo = uciEloMin;
    if (!(lo > ELO_FLOOR) || elo >= lo) return 0;
    return clampN((lo - elo) / (lo - ELO_FLOOR), 0, 1);
  }
  function mistakeWanted() {
    var n = Math.round(+cfg.mistakeMax) || 0;
    return n > 0 && mistakesMade < n && T.full >= 6;
  }
  // "" | "lose" | "draw": ván này có đang phá chuỗi thắng không (vài nước đầu vẫn đi bình thường cho tự nhiên)
  function saboActive() {
    if (!cfg.streakOn || !(cfg.streakMinOn || cfg.streakMaxOn) || !cfg.sabo) return "";
    if (T.full < 5) return "";
    if (cfg.sabo === "draw" && T.full >= 40) return "lose";   // hoà không ép được: kéo dài quá thì chuyển sang thua
    return cfg.sabo;
  }
  function specialPick(j, c, now, engUci) {
    var L = j && j.mpv;
    if (!L) return null;
    var mine = c.white ? /[PNBRQK]/ : /[pnbrqk]/, cands = [], seen = {}, k, maxD = 0;
    for (k in L) if (L[k] && L[k].depth > maxD) maxD = L[k].depth;
    for (k in L) {
      var l = L[k];
      if (!l || !l.pv || !l.pv[0] || l.depth < maxD - 2) continue;
      var u = l.pv[0];
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u) || seen[u]) continue;
      var pcs = now.g[8 - +u[1]][u.charCodeAt(0) - 97];
      if (!pcs || !mine.test(pcs)) continue;
      seen[u] = 1;
      cands.push({ uci: u, s: mpvScore(l), mate: (l.mate === undefined ? null : l.mate) });
    }
    if (cands.length < 2) return null;
    cands.sort(function (a, b) { return b.s - a.s; });
    var top = cands[0], pool, pick = null, i;

    if (j.sabo) {
      if (j.sabo === "draw") {
        pool = top.s > 0 ? cands.filter(function (x) { return x.s >= top.s - 350; }) : cands;
        pick = pool[0];
        for (i = 1; i < pool.length; i++) if (Math.abs(pool[i].s) < Math.abs(pick.s)) pick = pool[i];
      } else {
        pool = top.s <= -300 ? cands : cands.filter(function (x) { return x.s >= top.s - 350; });
        pick = pool[pool.length - 1];
      }
      if (!pick || pick.uci === engUci && cands.length < 2) return null;
      return { uci: pick.uci, note: "phá chuỗi thắng: cố ý đi " + (j.sabo === "draw" ? "để hoà" : "để thua") };
    }

    if (j.wantMist) {
      if (top.mate !== null || top.s < MIST_WIN_CP) return null;   // chỉ khi đang thắng thế và không có chiếu hết cưỡng bức
      if (Math.random() > 0.35) return null;                       // rải đều các lần sai trong ván
      var want = MIST_MIN_DROP + Math.random() * (MIST_MAX_DROP - MIST_MIN_DROP);
      pool = cands.filter(function (x) {
        var d = top.s - x.s;
        return x.mate === null && d >= MIST_MIN_DROP && d <= MIST_MAX_DROP && x.s > -MIST_WIN_CP + 150;   // đối thủ không vào thế thắng
      });
      if (!pool.length) return null;
      pick = pool[0];
      for (i = 1; i < pool.length; i++) if (Math.abs((top.s - pool[i].s) - want) < Math.abs((top.s - pick.s) - want)) pick = pool[i];
      mistakesMade++;
      return { uci: pick.uci, note: "cố ý đi sai (" + mistakesMade + "/" + (Math.round(+cfg.mistakeMax) || 0) + "): kém nước tốt nhất " + ((top.s - pick.s) / 100).toFixed(1) + " điểm" };
    }

    if (j.weak > 0) {
      if (Math.random() >= Math.min(0.92, Math.pow(j.weak, 0.75))) return null;
      pool = cands.filter(function (x) { return x.uci !== engUci; });
      if (!pool.length) return null;
      pick = pool[Math.floor(Math.random() * pool.length)];
      return { uci: pick.uci, note: "Elo thấp: đi nước kém" };
    }
    return null;
  }

  function cancelPlayTimer() {
    if (playTimer) { clearTimeout(playTimer); playTimer = 0; }
  }
  function stopJob() {
    cancelPlayTimer();
    if (job && !job.cancel) { job.cancel = true; cancelAt = Date.now(); if (sf) sf.postMessage("stop"); }
  }
  function clearAll() { stopJob(); best = null; threat = null; thinkMove = null; studyThreat = null; if (choice) closeChoice(); draw(); }

  // ---------- Giải thích nước đi cho Chế độ học ----------
  var STUDY_NAME = { p: "Tốt", n: "Mã", b: "Tượng", r: "Xe", q: "Hậu", k: "Vua" };
  var STUDY_VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
  var STUDY_KNIGHT = [[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]];
  var STUDY_DIRS = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];

  function isOwnPiece(ch, white) {
    return !!ch && (white ? ch === ch.toUpperCase() : ch === ch.toLowerCase());
  }
  function parseUciMove(uci) {
    var m = String(uci || "").match(/^([a-h][1-8])([a-h][1-8])([qrbn]?)/);
    if (!m) return null;
    return {
      fromSq: m[1], toSq: m[2], promo: m[3] || "",
      fr: 8 - +m[1][1], fc: m[1].charCodeAt(0) - 97,
      tr: 8 - +m[2][1], tc: m[2].charCodeAt(0) - 97
    };
  }
  function applyStudyMove(g, uci, white) {
    var u = parseUciMove(uci);
    if (!u) return null;
    var moved = g[u.fr][u.fc];
    if (!moved || !isOwnPiece(moved, white)) return null;
    var ng = cloneGrid(g), cap = ng[u.tr][u.tc], isEp = false, castle = "";
    if (moved.toLowerCase() === "p" && u.fc !== u.tc && !cap) {
      var epCap = ng[u.fr][u.tc];
      if (epCap && epCap.toLowerCase() === "p" && !isOwnPiece(epCap, white)) {
        isEp = true; cap = epCap; ng[u.fr][u.tc] = "";
      }
    }
    if (moved.toLowerCase() === "k" && Math.abs(u.tc - u.fc) === 2) {
      castle = u.tc > u.fc ? "K" : "Q";
      var rFrom = u.tc > u.fc ? 7 : 0, rTo = u.tc > u.fc ? 5 : 3;
      if (ng[u.fr][rFrom] && ng[u.fr][rFrom].toLowerCase() === "r") {
        ng[u.fr][rTo] = ng[u.fr][rFrom]; ng[u.fr][rFrom] = "";
      }
    }
    ng[u.fr][u.fc] = "";
    ng[u.tr][u.tc] = u.promo ? (white ? u.promo.toUpperCase() : u.promo.toLowerCase()) : moved;
    return { g: ng, u: u, moved: moved, landed: ng[u.tr][u.tc], cap: cap, isEp: isEp, castle: castle, promo: u.promo };
  }
  function attackersOf(g, tr, tc, byWhite) {
    var out = [], i, r, c, x, lx;
    var pr = byWhite ? tr + 1 : tr - 1;
    if (pr >= 0 && pr < 8) {
      for (i = -1; i <= 1; i += 2) {
        c = tc + i;
        if (c >= 0 && c < 8 && g[pr][c] === (byWhite ? "P" : "p"))
          out.push({ r: pr, c: c, sq: sqName(pr, c), p: g[pr][c], low: "p", val: 1 });
      }
    }
    for (i = 0; i < STUDY_KNIGHT.length; i++) {
      r = tr + STUDY_KNIGHT[i][0]; c = tc + STUDY_KNIGHT[i][1];
      if (r >= 0 && r < 8 && c >= 0 && c < 8 && g[r][c] === (byWhite ? "N" : "n"))
        out.push({ r: r, c: c, sq: sqName(r, c), p: g[r][c], low: "n", val: 3 });
    }
    for (i = 0; i < STUDY_DIRS.length; i++) {
      var dr = STUDY_DIRS[i][0], dc = STUDY_DIRS[i][1], diag = dr !== 0 && dc !== 0;
      r = tr + dr; c = tc + dc;
      if (r >= 0 && r < 8 && c >= 0 && c < 8 && g[r][c] === (byWhite ? "K" : "k"))
        out.push({ r: r, c: c, sq: sqName(r, c), p: g[r][c], low: "k", val: 100 });
      while (r >= 0 && r < 8 && c >= 0 && c < 8) {
        x = g[r][c];
        if (x) {
          lx = x.toLowerCase();
          if (isOwnPiece(x, byWhite) && (lx === "q" || (diag ? lx === "b" : lx === "r")))
            out.push({ r: r, c: c, sq: sqName(r, c), p: x, low: lx, val: STUDY_VAL[lx] });
          break;
        }
        r += dr; c += dc;
      }
    }
    return out;
  }
  function minAttVal(list) {
    var m = Infinity, i;
    for (i = 0; i < list.length; i++) if (list[i].val < m) m = list[i].val;
    return m;
  }
  function isThreatened(g, r, c, ownerWhite) {
    var p = g[r][c];
    if (!p) return false;
    var att = attackersOf(g, r, c, !ownerWhite);
    if (!att.length) return false;
    var def = attackersOf(g, r, c, ownerWhite);
    var myV = STUDY_VAL[p.toLowerCase()] || 0;
    return def.length === 0 || minAttVal(att) < myV;
  }
  function directTargetsOf(g, r, c, piece, white) {
    var out = [], low = piece.toLowerCase(), i, rr, cc, x, xl, def;
    function pushIfEnemy(er, ec) {
      x = g[er][ec];
      if (!x || isOwnPiece(x, white)) return;
      xl = x.toLowerCase();
      def = attackersOf(g, er, ec, !white);
      out.push({ r: er, c: ec, sq: sqName(er, ec), p: x, low: xl, val: STUDY_VAL[xl], def: def });
    }
    if (low === "p") {
      rr = r + (white ? -1 : 1);
      if (rr >= 0 && rr < 8) {
        if (c > 0) pushIfEnemy(rr, c - 1);
        if (c < 7) pushIfEnemy(rr, c + 1);
      }
    } else if (low === "n") {
      for (i = 0; i < STUDY_KNIGHT.length; i++) {
        rr = r + STUDY_KNIGHT[i][0]; cc = c + STUDY_KNIGHT[i][1];
        if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) pushIfEnemy(rr, cc);
      }
    } else if (low === "k") {
      for (i = 0; i < STUDY_DIRS.length; i++) {
        rr = r + STUDY_DIRS[i][0]; cc = c + STUDY_DIRS[i][1];
        if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) pushIfEnemy(rr, cc);
      }
    } else {
      for (i = 0; i < STUDY_DIRS.length; i++) {
        var dr = STUDY_DIRS[i][0], dc = STUDY_DIRS[i][1], diag = dr !== 0 && dc !== 0;
        if ((low === "b" && !diag) || (low === "r" && diag)) continue;
        rr = r + dr; cc = c + dc;
        while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
          if (g[rr][cc]) { pushIfEnemy(rr, cc); break; }
          rr += dr; cc += dc;
        }
      }
    }
    return out;
  }
  function findPinsSkewers(g, tr, tc, landed, white) {
    var pins = [], skewers = [], low = landed.toLowerCase(), i;
    if (low !== "b" && low !== "r" && low !== "q") return { pins: pins, skewers: skewers };
    for (i = 0; i < STUDY_DIRS.length; i++) {
      var dr = STUDY_DIRS[i][0], dc = STUDY_DIRS[i][1], diag = dr !== 0 && dc !== 0;
      if ((low === "b" && !diag) || (low === "r" && diag)) continue;
      var rr = tr + dr, cc = tc + dc, first = null, second = null;
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        if (g[rr][cc]) {
          if (!first) first = { r: rr, c: cc, p: g[rr][cc], low: g[rr][cc].toLowerCase() };
          else { second = { r: rr, c: cc, p: g[rr][cc], low: g[rr][cc].toLowerCase() }; break; }
        }
        rr += dr; cc += dc;
      }
      if (!first || !second || isOwnPiece(first.p, white) || isOwnPiece(second.p, white)) continue;
      var v1 = STUDY_VAL[first.low], v2 = STUDY_VAL[second.low];
      if (second.low === "k") {
        pins.push("ghim " + STUDY_NAME[first.low] + " (" + sqName(first.r, first.c) + ") vào Vua");
      } else if (v1 < v2 && v2 >= 5) {
        pins.push("ghim " + STUDY_NAME[first.low] + " (" + sqName(first.r, first.c) + ") trước " + STUDY_NAME[second.low] + " (" + sqName(second.r, second.c) + ")");
      } else if ((first.low === "k" || (v1 > v2 && v1 >= 5)) && (v2 >= 3 || attackersOf(g, second.r, second.c, !white).length === 0)) {
        skewers.push("tạo đòn xiên " + STUDY_NAME[first.low] + " (" + sqName(first.r, first.c) + ") qua " + STUDY_NAME[second.low] + " (" + sqName(second.r, second.c) + ")");
      }
    }
    return { pins: pins, skewers: skewers };
  }
  function findDiscovered(g0, g1, fr, fc, white) {
    var disc = [], opened = [], i;
    for (i = 0; i < STUDY_DIRS.length; i++) {
      var dr = STUDY_DIRS[i][0], dc = STUDY_DIRS[i][1], diag = dr !== 0 && dc !== 0;
      var br = fr - dr, bc = fc - dc, slider = null;
      while (br >= 0 && br < 8 && bc >= 0 && bc < 8) {
        if (g0[br][bc]) {
          var sp = g0[br][bc], sl = sp.toLowerCase();
          if (isOwnPiece(sp, white) && (sl === "q" || (diag ? sl === "b" : sl === "r")))
            slider = { r: br, c: bc, low: sl, val: STUDY_VAL[sl] };
          break;
        }
        br -= dr; bc -= dc;
      }
      if (!slider) continue;
      var xr = slider.r + dr, xc = slider.c + dc, hit = null;
      while (xr >= 0 && xr < 8 && xc >= 0 && xc < 8) {
        if (g1[xr][xc]) { hit = { r: xr, c: xc, p: g1[xr][xc], low: g1[xr][xc].toLowerCase() }; break; }
        xr += dr; xc += dc;
      }
      if (hit && isOwnPiece(hit.p, white)) continue;
      if (hit && hit.low !== "k") {
        var defH = attackersOf(g1, hit.r, hit.c, !white);
        if (defH.length === 0 || STUDY_VAL[hit.low] >= slider.val || STUDY_VAL[hit.low] >= 3) {
          disc.push("mở đường cho " + STUDY_NAME[slider.low] + " (" + sqName(slider.r, slider.c) + ") uy hiếp " + STUDY_NAME[hit.low] + " tại " + sqName(hit.r, hit.c));
          continue;
        }
      }
      if (!hit || hit.low !== "k") opened.push(STUDY_NAME[slider.low] + " (" + sqName(slider.r, slider.c) + ") trên " + (diag ? "đường chéo" : "cột/hàng"));
    }
    return { disc: disc, opened: opened };
  }
  function isEndgameGrid(g) {
    var mat = 0, r, c, l;
    for (r = 0; r < 8; r++) for (c = 0; c < 8; c++) if (g[r][c]) {
      l = g[r][c].toLowerCase();
      if (l !== "p" && l !== "k") mat += STUDY_VAL[l];
    }
    return mat <= 26;
  }
  function isPassedPawn(g, r, c, white) {
    var step = white ? -1 : 1, rr = r + step, enemyP = white ? "p" : "P", cc;
    while (rr >= 0 && rr < 8) {
      for (cc = Math.max(0, c - 1); cc <= Math.min(7, c + 1); cc++) if (g[rr][cc] === enemyP) return false;
      rr += step;
    }
    return true;
  }
  function isOutpostKnight(g, r, c, white) {
    if (white ? r > 3 : r < 4) return false;
    var step = white ? -1 : 1, rr = r + step, enemyP = white ? "p" : "P";
    while (rr >= 0 && rr < 8) {
      if ((c > 0 && g[rr][c - 1] === enemyP) || (c < 7 && g[rr][c + 1] === enemyP)) return false;
      rr += step;
    }
    return true;
  }
  function fileStatus(g, c, white) {
    var ownP = 0, enemyP = 0, r, ownCh = white ? "P" : "p", enCh = white ? "p" : "P";
    for (r = 0; r < 8; r++) {
      if (g[r][c] === ownCh) ownP++;
      else if (g[r][c] === enCh) enemyP++;
    }
    if (!ownP && !enemyP) return "open";
    if (!ownP && enemyP) return "semi";
    return "closed";
  }
  function describeFollowMove(prevG, step, white, wasInCheck) {
    var mName = STUDY_NAME[step.moved.toLowerCase()] || "Quân";
    var tags = [];
    if (step.castle) tags.push(step.castle === "K" ? "nhập thành ngắn" : "nhập thành dài");
    else if (step.cap) tags.push("ăn " + (step.isEp ? "tốt qua đường" : (STUDY_NAME[step.cap.toLowerCase()] || "quân")) + " tại " + step.u.toSq);
    if (step.promo) tags.push("phong " + STUDY_NAME[step.promo]);
    if (inCheck(step.g, !white)) tags.push("chiếu Vua");
    else if (wasInCheck) tags.push(step.moved.toLowerCase() === "k" ? "thoát chiếu" : "giải chiếu");
    if (!step.cap && !step.castle) {
      if (!(wasInCheck && step.moved.toLowerCase() === "k") && isThreatened(prevG, step.u.fr, step.u.fc, white) && !isThreatened(step.g, step.u.tr, step.u.tc, white)) {
        tags.push("rút quân né đòn");
      } else {
        var tgts = directTargetsOf(step.g, step.u.tr, step.u.tc, step.landed, white)
          .filter(function (t) { return t.low !== "k" && (t.def.length === 0 || t.val > STUDY_VAL[step.landed.toLowerCase()] || t.val >= 3); })
          .sort(function (a, b) { return b.val - a.val; });
        if (tgts.length) tags.push("uy hiếp " + STUDY_NAME[tgts[0].low] + " tại " + tgts[0].sq);
        else if (step.moved.toLowerCase() === "p") tags.push("đẩy tốt giành không gian");
        else if (/[nb]/i.test(step.moved) && step.u.fr === (white ? 7 : 0)) tags.push("phát triển quân");
      }
    }
    return mName + " " + step.u.fromSq + " → " + step.u.toSq + (tags.length ? " (" + tags.join(", ") + ")" : "");
  }
  function buildStudyExplanation(g0, white, enemyTurn, moveMatch, pv, score, mate) {
    var uci0 = moveMatch[1] + moveMatch[2] + (moveMatch[3] || "");
    var pvList = (pv && pv.length && pv[0].slice(0, 4) === moveMatch[1] + moveMatch[2]) ? pv : [uci0];
    var step0 = applyStudyMove(g0, uci0, white);
    var side0 = enemyTurn ? "Đối thủ" : "Bạn", side1 = enemyTurn ? "Bạn" : "Đối thủ";
    if (!step0) {
      return {
        title: (enemyTurn ? "🔴 Đối thủ: " : "🟢 Nước tốt nhất: ") + moveMatch[1] + " → " + moveMatch[2],
        text: side0 + " đi " + moveMatch[1] + " → " + moveMatch[2] + "."
      };
    }
    var g1 = step0.g, movedLow = step0.moved.toLowerCase(), landLow = step0.landed.toLowerCase();
    var mName = STUDY_NAME[movedLow] || "Quân", reasons = [];
    var wasInCheck = inCheck(g0, white), givesCheck = inCheck(g1, !white);

    // 1. Chiếu hết / Chiếu / Giải chiếu
    if (mate && mate > 0) {
      reasons.push(mate === 1 ? "chiếu hết ngay lập tức!" : "mở ra đòn chiếu hết bắt buộc trong " + mate + " nước");
    } else if (givesCheck) {
      var ekr = -1, ekc = -1, ekCh = white ? "k" : "K", r, c;
      for (r = 0; r < 8; r++) for (c = 0; c < 8; c++) if (g1[r][c] === ekCh) { ekr = r; ekc = c; }
      var kAtt = ekr >= 0 ? attackersOf(g1, ekr, ekc, white) : [];
      if (kAtt.length >= 2) reasons.push("chiếu đôi (double check) buộc Vua đối thủ phải di chuyển");
      else if (kAtt.length === 1 && (kAtt[0].r !== step0.u.tr || kAtt[0].c !== step0.u.tc))
        reasons.push("chiếu mở từ " + STUDY_NAME[kAtt[0].low] + " (" + kAtt[0].sq + ")");
      else reasons.push("chiếu Vua đối thủ");
    }
    if (wasInCheck) {
      if (movedLow === "k") reasons.push("di chuyển Vua thoát khỏi đòn chiếu");
      else if (step0.cap) reasons.push("ăn quân đang chiếu để hóa giải nguy hiểm");
      else reasons.push("che chắn đường chiếu bảo vệ Vua");
    }

    // 2. Ăn quân / Thí quân / Phong cấp / Nhập thành
    var myV = STUDY_VAL[landLow] || 0;
    var attAfter = attackersOf(g1, step0.u.tr, step0.u.tc, !white);
    var defAfter = attackersOf(g1, step0.u.tr, step0.u.tc, white);
    if (step0.castle) {
      reasons.push(step0.castle === "K"
        ? "nhập thành ngắn (0-0), đưa Vua vào góc an toàn và kết nối Xe"
        : "nhập thành dài (0-0-0), bảo vệ Vua và đưa Xe vào cột trung tâm");
    } else if (step0.cap) {
      var capName = STUDY_NAME[step0.cap.toLowerCase()] || "quân", vCap = STUDY_VAL[step0.cap.toLowerCase()] || 0;
      if (step0.isEp) reasons.push("ăn tốt qua đường tại " + step0.u.toSq);
      else if (attAfter.length === 0) reasons.push("ăn không " + capName + " tại " + step0.u.toSq + " (không người bảo vệ)");
      else if (vCap > STUDY_VAL[movedLow]) reasons.push("ăn lời chất: dùng " + mName + " ăn " + capName + " tại " + step0.u.toSq);
      else if (vCap === STUDY_VAL[movedLow]) reasons.push("đổi " + mName + " lấy " + capName + " tại " + step0.u.toSq);
      else reasons.push("thí/đổi " + mName + " lấy " + capName + " tại " + step0.u.toSq + " để giành thế chủ động");
    }
    if (step0.promo) reasons.push("phong cấp thành " + STUDY_NAME[step0.promo] + " tại " + step0.u.toSq);

    // 3. Đòn chiến thuật: Chĩa, Ghim, Xiên, Tấn công mở
    var rawTgts = directTargetsOf(g1, step0.u.tr, step0.u.tc, step0.landed, white);
    var realTgts = rawTgts.filter(function (t) {
      if (t.low === "k") return false;
      return t.def.length === 0 || t.val > myV || (t.val >= 3 && minAttVal(t.def) >= myV);
    }).sort(function (a, b) { return b.val - a.val; });

    if (givesCheck && realTgts.length >= 1) {
      reasons.push("tạo đòn chĩa: vừa chiếu Vua vừa uy hiếp " + STUDY_NAME[realTgts[0].low] + " tại " + realTgts[0].sq);
    } else if (realTgts.length >= 2) {
      reasons.push("tạo đòn tấn công đôi vào " + STUDY_NAME[realTgts[0].low] + " (" + realTgts[0].sq + ") và " + STUDY_NAME[realTgts[1].low] + " (" + realTgts[1].sq + ")");
    } else if (realTgts.length === 1 && (!step0.cap || realTgts[0].val >= 3 || realTgts[0].def.length === 0)) {
      reasons.push("tấn công trực tiếp " + STUDY_NAME[realTgts[0].low] + " tại " + realTgts[0].sq + (realTgts[0].def.length === 0 ? " (chưa được bảo vệ)" : ""));
    }

    var ps = findPinsSkewers(g1, step0.u.tr, step0.u.tc, step0.landed, white);
    if (ps.pins.length) reasons.push(ps.pins[0]);
    if (ps.skewers.length) reasons.push(ps.skewers[0]);

    var disc = findDiscovered(g0, g1, step0.u.fr, step0.u.fc, white);
    if (disc.disc.length) reasons.push(disc.disc[0]);

    // 4. Phòng thủ: chạy quân bị đe dọa hoặc cứu đồng đội
    if (!wasInCheck && !step0.cap && isThreatened(g0, step0.u.fr, step0.u.fc, white) && !isThreatened(g1, step0.u.tr, step0.u.tc, white)) {
      reasons.push("đưa " + mName + " thoát khỏi ô " + step0.u.fromSq + " đang bị uy hiếp sang ô an toàn");
    }
    var rescued = null;
    if (!step0.castle) {
      for (var ar = 0; ar < 8; ar++) {
        for (var ac = 0; ac < 8; ac++) {
          if (ar === step0.u.fr && ac === step0.u.fc) continue;
          var ap = g0[ar][ac];
          if (!ap || !isOwnPiece(ap, white) || ap.toLowerCase() === "k") continue;
          if (isThreatened(g0, ar, ac, white) && g1[ar][ac] === ap && !isThreatened(g1, ar, ac, white)) {
            var av = STUDY_VAL[ap.toLowerCase()];
            if (!rescued || av > rescued.val) rescued = { name: STUDY_NAME[ap.toLowerCase()], sq: sqName(ar, ac), val: av, r: ar, c: ac };
          }
        }
      }
    }
    if (rescued) {
      var defendedDirectly = attackersOf(g1, rescued.r, rescued.c, white).some(function (a) { return a.r === step0.u.tr && a.c === step0.u.tc; });
      reasons.push((defendedDirectly ? "bảo vệ " : "che chắn giải nguy cho ") + rescued.name + " tại " + rescued.sq);
    }

    // 5. Thí quân chiến thuật (nếu không phải ăn quân nhưng đặt quân vào ô nguy hiểm)
    if (!step0.cap && !givesCheck && attAfter.length > 0 && (defAfter.length === 0 || minAttVal(attAfter) < myV) && ((score !== null && score >= -50) || (mate && mate > 0))) {
      reasons.push("chủ động thí " + mName + " để mở đường tấn công hoặc giành lợi thế chiến thuật");
    }

    // 6. Thế trận & tàn cuộc (bổ sung khi chưa quá dài)
    if (reasons.length < 2) {
      var central = step0.u.tc >= 2 && step0.u.tc <= 5 && step0.u.tr >= 2 && step0.u.tr <= 5;
      var minor = movedLow === "n" || movedLow === "b";
      var backRank = white ? step0.u.fr === 7 : step0.u.fr === 0;
      if (minor && backRank) reasons.push("phát triển " + mName + " khỏi hàng xuất phát, tăng quân tham chiến");
      if (movedLow === "n" && isOutpostKnight(g1, step0.u.tr, step0.u.tc, white)) {
        reasons.push("chiếm tiền đồn vững chắc cho Mã tại " + step0.u.toSq + " (không bị tốt địch đuổi)");
      } else if (central && !(minor && backRank)) {
        reasons.push(movedLow === "p" ? "đẩy Tốt chiếm không gian trung tâm (" + step0.u.toSq + ")" : "đưa " + mName + " kiểm soát trung tâm");
      }
      if (movedLow === "p" && !step0.promo) {
        if (isPassedPawn(g1, step0.u.tr, step0.u.tc, white) && (white ? step0.u.tr <= 3 : step0.u.tr >= 4)) {
          reasons.push("đẩy tốt thông tiến sát hàng phong cấp");
        } else if (white ? step0.u.tr === 1 : step0.u.tr === 6) {
          reasons.push("đưa Tốt áp sát ô phong cấp");
        }
      }
      if (movedLow === "r") {
        var fStat = fileStatus(g1, step0.u.tc, white);
        if (white ? step0.u.tr === 1 : step0.u.tr === 6) reasons.push("đưa Xe thâm nhập hàng " + (8 - step0.u.tr) + " gây sức ép mạnh");
        else if (fStat === "open") reasons.push("đưa Xe chiếm cột mở " + step0.u.toSq[0]);
        else if (fStat === "semi") reasons.push("đưa Xe vào cột nửa mở " + step0.u.toSq[0] + " gây áp lực lên tốt địch");
      }
      if (movedLow === "k" && !step0.castle && isEndgameGrid(g1)) {
        reasons.push("tích cực đưa Vua tham gia tàn cuộc");
      }
      if (disc.opened.length && reasons.length < 2) {
        reasons.push("mở đường hoạt động cho " + disc.opened[0]);
      }
    }
    if (!reasons.length) {
      reasons.push("cải thiện vị trí " + mName + " để tăng sự phối hợp giữa các quân");
    }

    var lines = [];
    lines.push(side0 + " đi " + mName + " " + step0.u.fromSq + " → " + step0.u.toSq + (step0.promo ? " (phong " + STUDY_NAME[step0.promo] + ")" : "") + ".");
    lines.push("• Lý do: " + reasons.slice(0, 3).join("; ") + ".");

    // Phản ứng pv[1] & Kế hoạch tiếp diễn pv[2] trên bàn cờ đã cập nhật
    var step1 = pvList[1] ? applyStudyMove(g1, pvList[1], !white) : null;
    if (step1) {
      var replyLabel = enemyTurn ? "• Bạn có thể đáp: " : "• Đối thủ có thể đáp: ";
      lines.push(replyLabel + describeFollowMove(g1, step1, !white, givesCheck) + ".");
      var step2 = pvList[2] ? applyStudyMove(step1.g, pvList[2], white) : null;
      if (step2) {
        var contLabel = enemyTurn ? "• Tiếp diễn của đối thủ (xanh dương): " : "• Kế hoạch tiếp diễn (xanh dương): ";
        lines.push(contLabel + describeFollowMove(step1.g, step2, white, inCheck(step1.g, white)) + ".");
      }
    }
    if (pvList.length > 3) {
      lines.push("• Biến chính: " + pvList.slice(0, 6).map(function (u) { return u.slice(0, 2) + "→" + u.slice(2, 4); }).join(" · ") + ".");
    }

    // Đánh giá theo góc nhìn của Bạn
    var userMate = mate ? (enemyTurn ? -mate : mate) : 0;
    var userScore = (score !== null && score !== undefined) ? (enemyTurn ? -score : score) : null;
    if (userMate > 0) {
      lines.push("• Đánh giá: Chiếu hết cưỡng bức cho Bạn trong " + userMate + " nước.");
    } else if (userMate < 0) {
      lines.push("• Cảnh báo: Đối thủ có đòn chiếu hết trong " + Math.abs(userMate) + " nước nếu đi đúng biến.");
    } else if (userScore !== null) {
      var absS = Math.abs(userScore), qual = "thế cờ cân bằng";
      if (absS >= 300) qual = userScore > 0 ? "Bạn ưu thế áp đảo" : "Bạn đang bất lợi lớn";
      else if (absS >= 120) qual = userScore > 0 ? "Bạn ưu thế rõ rệt" : "Bạn đang bất lợi rõ";
      else if (absS >= 35) qual = userScore > 0 ? "Bạn ưu thế nhẹ" : "Bạn hơi bất lợi";
      lines.push("• Đánh giá (góc nhìn của Bạn): " + (userScore > 0 ? "+" : "") + (userScore / 100).toFixed(2) + " (" + qual + ").");
    }

    // Cảnh báo chiến thuật cụ thể nếu có
    if (enemyTurn && !userMate) {
      var newThreat = null;
      for (var tr = 0; tr < 8; tr++) {
        for (var tc = 0; tc < 8; tc++) {
          var tp = g1[tr][tc];
          if (!tp || !isOwnPiece(tp, !white) || tp.toLowerCase() === "k") continue;
          if (!isThreatened(g0, tr, tc, !white) && isThreatened(g1, tr, tc, !white)) {
            var tv = STUDY_VAL[tp.toLowerCase()];
            if (!newThreat || tv > newThreat.val) newThreat = { name: STUDY_NAME[tp.toLowerCase()], sq: sqName(tr, tc), val: tv };
          }
        }
      }
      if (newThreat) lines.push("• Lưu ý phòng thủ: Nước này tạo đe dọa trực tiếp lên " + newThreat.name + " tại " + newThreat.sq + ".");
    } else if (!enemyTurn && !userMate) {
      var hangingOwn = null;
      for (var hr = 0; hr < 8; hr++) {
        for (var hc = 0; hc < 8; hc++) {
          if (hr === step0.u.tr && hc === step0.u.tc) continue;
          var hp = g1[hr][hc];
          if (!hp || !isOwnPiece(hp, white) || hp.toLowerCase() === "k") continue;
          var hv = STUDY_VAL[hp.toLowerCase()];
          if (hv >= 3 && attackersOf(g1, hr, hc, !white).length > 0 && attackersOf(g1, hr, hc, white).length === 0) {
            if (!hangingOwn || hv > hangingOwn.val) hangingOwn = { name: STUDY_NAME[hp.toLowerCase()], sq: sqName(hr, hc), val: hv };
          }
        }
      }
      if (hangingOwn) lines.push("• Lưu ý: Để ý " + hangingOwn.name + " tại " + hangingOwn.sq + " đang không có quân bảo vệ.");
    }

    if (!enemyTurn && studyThreat && studyThreat.from) {
      var tuci = studyThreat.from + studyThreat.to + (studyThreat.promo || "");
      var tstep = applyStudyMove(g0, tuci, !white);
      if (tstep) {
        var tName = STUDY_NAME[tstep.moved.toLowerCase()] || "quân";
        var tNote = "đi " + tName + " " + tstep.u.fromSq + " → " + tstep.u.toSq;
        if (tstep.cap) tNote += ", ăn " + (STUDY_NAME[tstep.cap.toLowerCase()] || "quân");
        if (inCheck(tstep.g, white)) tNote += ", chiếu Vua";
        var tHits = directTargetsOf(tstep.g, tstep.u.tr, tstep.u.tc, tstep.landed, !white)
          .filter(function (t) { return t.low !== "k" && (t.def.length === 0 || t.val >= 3); })
          .sort(function (a, b) { return b.val - a.val; });
        if (tHits.length) tNote += ", đe doạ " + STUDY_NAME[tHits[0].low] + " tại " + tHits[0].sq;
        lines.push("• Mũi tên đỏ: đối thủ có thể " + tNote + ".");
      } else {
        lines.push("• Mũi tên đỏ: " + studyThreat.from + " → " + studyThreat.to + " là nước đe doạ đáng chú ý của đối thủ.");
      }
    }

    return {
      title: (enemyTurn ? "🔴 Đối thủ: " : "🟢 Nước tốt nhất: ") + step0.u.fromSq + " → " + step0.u.toSq,
      text: lines.join("\n")
    };
  }

  function onBest(line) {
    var j = job; job = null; thinkMove = null;
    if (!j || j.cancel) return;
    var c = j.ctx, board = getBoard();
    studyPv = j.pv || [];
    if (!board) return;
    var now = readBoard(board);
    if (now.place !== c.place) { status("thế cờ đã đổi, sẽ tính lại"); lastKey = ""; return; }
    if (j.kind === "opp") { smartOppEval = scoreOf(j); return; }
    var m = line.match(/^bestmove ([a-h][1-8])([a-h][1-8])([qrbn]?)/);
    function at(q) { return now.g[8 - +q[1]][q.charCodeAt(0) - 97]; }

    if (j.kind === "threat") {
      threat = null; studyThreat = null;
      if (m) {
        var p = at(m[1]), opp = c.white ? /[pnbrqk]/ : /[PNBRQK]/;
        var tgt = at(m[2]), mineBig = !!tgt && (c.white ? /[NBRQ]/ : /[nbrq]/).test(tgt);
        var strong = (j.score !== null && j.score >= (cfg.mode === "study" ? 45 : THREAT_MIN)) || (j.mate && j.mate > 0) || mineBig;
        if (!strong && cfg.mode === "study" && p && opp.test(p)) {
          var ost = applyStudyMove(now.g, m[1] + m[2] + (m[3] || ""), !c.white);
          if (ost) strong = !!tgt || inCheck(ost.g, c.white);
        }
        if (p && opp.test(p) && strong) {
          threat = { from: m[1], to: m[2] };
          if (cfg.mode === "study" && !studyEnemyTurn)
            studyThreat = { from: m[1], to: m[2], promo: m[3] || "" };
        }
      }
      draw(); runJob("best"); return;
    }

    if (cfg.smart) {
      smartObserve(j);
      // Đối thủ đang hơn thế -> Elo bot tăng ngay: nếu Elo mới cao hơn Elo vừa dùng >= 100 thì tính lại đúng nước này (mỗi thế một lần)
      if (c.action === "play" && j.useElo && smartRerunKey !== c.key && smartTarget() - j.useElo >= 100) {
        smartRerunKey = c.key;
        status("đối thủ đang hơn thế: tăng Elo bot rồi tính lại nước này");
        runJob("best");
        return;
      }
    }
    if (!m) { status("không có nước đi (hết cờ?)"); return; }
    var pc = at(m[1]), mine = c.white ? /[PNBRQK]/ : /[pnbrqk]/;
    if (!pc || !mine.test(pc)) { fail("nước engine không khớp, tính lại"); lastKey = ""; return; }
    var special = null;
    if (c.action === "play") {
      try { special = specialPick(j, c, now, m[1] + m[2] + (m[3] || "")); } catch (e) { special = null; }
      if (special) {
        var sm = special.uci.match(/^([a-h][1-8])([a-h][1-8])([qrbn]?)/), sp = sm ? at(sm[1]) : "";
        if (sm && sp && mine.test(sp)) { m = sm; pc = sp; status(special.note); }
        else special = null;
      }
    }
    best = { from: m[1], to: m[2], promo: m[3] }; bestKey = c.key; draw();
    if (c.action !== "play") soundBest();
    if (c.action === "play") {
      var tie = special ? null : pickTie(j, m[1] + m[2] + (m[3] || ""), now.g, c.white);
      if (tie) {
        if (cfg.autoQueen) {
          // Bật "Tự động phong Hậu": không hỏi nữa. Có nước phong Hậu thì đi nước đó, không thì đi nước tốt nhất của engine.
          var qo = tie.a.promo === "q" ? tie.a : (tie.b.promo === "q" ? tie.b : null);
          if (qo) {
            m[1] = qo.from; m[2] = qo.to; m[3] = qo.promo;
            best = { from: qo.from, to: qo.to, promo: qo.promo };
          }
        } else { openChoice(c, tie); return; }   // hai nước ngang nhau (có phong cấp): để bạn chọn
      }
    }

    if (cfg.mode === "study" && c.action !== "play") {
      var exp = buildStudyExplanation(now.g, c.white, studyEnemyTurn, m, studyPv, j.score, j.mate);
      showStudyBox(exp.title, exp.text);
      if (studyEnemyTurn) status("đang phân tích nước tốt nhất của đối thủ");
      else status("đang phân tích nước tốt nhất của bạn");
    } else if (c.action === "play") {
      var dMin = Math.max(0, cfg.delayMin || 0), dMax = Math.max(dMin, cfg.delayMax || 0);
      var waitMs = (cfg.delayOn && dMax > 0 && !c.forced) ? Math.round(dMin + Math.random() * (dMax - dMin)) : 0;
      if (waitMs > 30) {
        cancelPlayTimer();
        status("đợi " + (waitMs / 1000).toFixed(1) + "s rồi đi " + m[1] + " → " + m[2]);
        playTimer = setTimeout(safe(function () {
          playTimer = 0;
          if ((cfg.paused || cfg.mode === "study") && !c.forced) return;
          var bd = getBoard();
          if (!bd || readBoard(bd).place !== c.place) return;
          play(m[1], m[2], m[3]);
        }), waitMs);
      } else {
        play(m[1], m[2], m[3]);
      }
    } else {
      status("gợi ý: " + m[1] + " → " + m[2] + (m[3] ? " (phong " + m[3] + ")" : ""));
    }
  }

  // ---------- Đọc bàn cờ & Lịch sử ----------
  function readBoard(board) {
    var g = [], i;
    for (i = 0; i < 8; i++) { g.push(["", "", "", "", "", "", "", ""]); }
    var count = 0;
    [].slice.call(board.querySelectorAll(".piece")).forEach(function (p) {
      var t = pieceCode(p), s = sq(p);
      if (!t || !s) return;
      g[8 - +s[1]][+s[0] - 1] = t[0] === "w" ? t[1].toUpperCase() : t[1];
      count++;
    });
    var place = g.map(function (row) {
      var o = "", n = 0;
      row.forEach(function (x) { if (x) { o += (n || "") + x; n = 0; } else n++; });
      return o + (n || "");
    }).join("/");
    var pawns = g.map(function (r) { return r.map(function (x) { return (x === "P" || x === "p") ? x : "."; }).join(""); }).join("");
    return { g: g, place: place, count: count, pawns: pawns };
  }

  function isWhite(board) {
    var a = null, ps = board.querySelectorAll(".piece"), i;
    for (i = 0; i < ps.length; i++) {
      var s = sq(ps[i]); if (!s) continue;
      var pr = ps[i].getBoundingClientRect(); if (!pr.width) continue;
      var f = +s[0], x = pr.left + pr.width / 2;
      if (!a) { a = { f: f, x: x }; continue; }
      if (f !== a.f) return (f - a.f) * (x - a.x) > 0;
    }
    return !board.classList.contains("flipped");
  }

  function sqName(r, c) { return String.fromCharCode(97 + c) + (8 - r); }
  function diffMove(prevG, nextG) {
    if (!prevG) return null;
    var vanished = [], appeared = [], changed = [], r, c;
    for (r = 0; r < 8; r++) {
      for (c = 0; c < 8; c++) {
        var a = prevG[r][c], b = nextG[r][c];
        if (a === b) continue;
        if (a && !b) vanished.push({ r: r, c: c, p: a });
        else if (!a && b) appeared.push({ r: r, c: c, p: b });
        else if (a && b) changed.push({ r: r, c: c, from: a, to: b });
      }
    }
    var mover = null, uci = "";
    // Nhập thành: 2 quân biến mất (Vua + Xe cùng màu) & 2 quân xuất hiện
    if (vanished.length === 2 && appeared.length === 2) {
      var kingV = vanished.filter(function (v) { return v.p === "K" || v.p === "k"; })[0];
      var kingA = appeared.filter(function (a) { return a.p === "K" || a.p === "k"; })[0];
      if (kingV && kingA) {
        mover = kingV.p;
        uci = sqName(kingV.r, kingV.c) + sqName(kingA.r, kingA.c);
        return { uci: uci, whiteMoved: mover === mover.toUpperCase() };
      }
    }
    // Ăn qua đường: 2 quân biến mất (1 trắng, 1 đen) & 1 quân xuất hiện
    if (vanished.length === 2 && appeared.length === 1) {
      var app = appeared[0];
      var src = vanished.filter(function (v) { return v.p === app.p; })[0];
      if (src) {
        uci = sqName(src.r, src.c) + sqName(app.r, app.c);
        return { uci: uci, whiteMoved: src.p === src.p.toUpperCase() };
      }
    }
    // Nước đi thường hoặc phong cấp hoặc ăn quân
    if (vanished.length === 1) {
      var s = vanished[0], dst = appeared[0] || changed[0];
      if (dst) {
        var pMoved = s.p, pDest = dst.p || dst.to, promo = "";
        if (pMoved.toLowerCase() === "p" && pDest.toLowerCase() !== "p") promo = pDest.toLowerCase();
        uci = sqName(s.r, s.c) + sqName(dst.r, dst.c) + promo;
        return { uci: uci, whiteMoved: pMoved === pMoved.toUpperCase() };
      }
    }
    return null;
  }

  function resetGameTrack() {
    T.castle = { K: 1, Q: 1, k: 1, q: 1 };
    T.prev = null; T.prevG = null; T.half = 0; T.full = 1;
    T.hist = {}; T.moves = []; T.rep = 1; T.fromStart = false; T.gid = 0; T.st = null; T.broken = false;
  }

  function observe(b, stmWhite) {
    if (b.place === START) {
      if (T.prev && T.prev !== START) {
        stopJob(); best = null; threat = null; lastKey = "";
        if (sf) sf.postMessage("ucinewgame");
      }
      if (T.prev !== START) {
        resetGameTrack();
        T.fromStart = true; T.gid = Date.now(); T.st = rvStart0();
        onNewGame();
        T.prev = b.place; T.prevG = cloneGrid(b.g); T.count = b.count; T.pawns = b.pawns;
        T.hist[b.place + "w"] = 1;
      }
      return;
    }
    var g = b.g, c = T.castle;
    if (g[7][4] !== "K") { c.K = 0; c.Q = 0; }
    if (g[7][7] !== "R") c.K = 0;
    if (g[7][0] !== "R") c.Q = 0;
    if (g[0][4] !== "k") { c.k = 0; c.q = 0; }
    if (g[0][7] !== "r") c.k = 0;
    if (g[0][0] !== "r") c.q = 0;

    if (T.prev && T.prev !== b.place) {
      cancelPlayTimer();
      var dm = diffMove(T.prevG, g);
      if (dm && dm.uci && Date.now() > mfxSuppressUntil) { try { mfxUserFly(dm.uci, dm.whiteMoved); } catch (e) {} }
      trackMoves(g, dm, stmWhite);
      recordGame();
      if (dm) {
        if (!dm.whiteMoved) T.full++;
      } else if (stmWhite) {
        T.full++;
      }
      if (b.count !== T.count || b.pawns !== T.pawns) T.half = 0; else T.half++;
      var hk = b.place + (stmWhite ? "w" : "b");
      T.hist[hk] = (T.hist[hk] || 0) + 1;
      T.rep = T.hist[hk];
    } else if (!T.prev) {
      adoptDom(g); recordGame();
      var domTokens = readDomTokens();
      if (domTokens.length) T.full = Math.floor(domTokens.length / 2) + 1;
      var initKey = b.place + (stmWhite ? "w" : "b");
      T.hist[initKey] = 1;
      T.rep = 1;
    }
    T.prev = b.place; T.prevG = cloneGrid(g); T.count = b.count; T.pawns = b.pawns;
  }
  function castleStr() {
    var c = T.castle;
    return ((c.K ? "K" : "") + (c.Q ? "Q" : "") + (c.k ? "k" : "") + (c.q ? "q" : "")) || "-";
  }
  function highlights(board) {
    return [].slice.call(board.querySelectorAll(".highlight")).map(sq).filter(Boolean);
  }

  function myTurn(board, b, white) {
    var hl = highlights(board), ps = board.querySelectorAll(".piece"), i;
    for (i = 0; i < ps.length; i++) {
      if (hl.indexOf(sq(ps[i])) >= 0) {
        var code = pieceCode(ps[i]);
        return (code.charAt(0) === "w") !== white;
      }
    }
    return b.place === START && white;
  }

  function epSquare(board, b, white) {
    var hl = highlights(board);
    if (hl.length < 2) return "-";
    var to = null, from = null, k;
    for (k = 0; k < hl.length; k++) {
      var s = hl[k];
      if (b.g[8 - +s[1]][+s[0] - 1]) to = s; else from = s;
    }
    if (!to || !from) return "-";
    var row = 8 - +to[1], tf = +to[0] - 1;
    if (String(b.g[row][tf]).toLowerCase() !== "p") return "-";
    if (from[0] !== to[0] || Math.abs(+to[1] - +from[1]) !== 2) return "-";
    var mid = (Number(to[1]) + Number(from[1])) / 2;
    var my = white ? "P" : "p";
    var adj = [tf - 1, tf + 1].some(function (f) { return f >= 0 && f < 8 && b.g[row][f] === my; });
    return adj ? String.fromCharCode(97 + tf) + mid : "-";
  }

  function inCheck(g, white) {
    var kr = -1, kc = -1, K = white ? "K" : "k", r, c;
    for (r = 0; r < 8; r++) for (c = 0; c < 8; c++) if (g[r][c] === K) { kr = r; kc = c; }
    if (kr < 0) return false;
    function en(rr, cc, t) { return rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && g[rr][cc] === (white ? t : t.toUpperCase()); }
    var pr = white ? kr - 1 : kr + 1;
    if (en(pr, kc - 1, "p") || en(pr, kc + 1, "p")) return true;
    var kn = [[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]], i;
    for (i = 0; i < kn.length; i++) if (en(kr + kn[i][0], kc + kn[i][1], "n")) return true;
    var dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
    for (i = 0; i < dirs.length; i++) {
      var dr = dirs[i][0], dc = dirs[i][1];
      if (en(kr + dr, kc + dc, "k")) return true;
      var diag = dr !== 0 && dc !== 0;
      r = kr + dr; c = kc + dc;
      while (r >= 0 && r < 8 && c >= 0 && c < 8) {
        var x = g[r][c];
        if (x) {
          var lx = x.toLowerCase(), enemy = white ? x === lx : x !== lx;
          if (enemy && (lx === "q" || (diag ? lx === "b" : lx === "r"))) return true;
          break;
        }
        r += dr; c += dc;
      }
    }
    return false;
  }

  // ---------- Vẽ mũi tên ----------
  var OV_NS = "http://www.w3.org/2000/svg";
  var arrows = { threat: null, best: null, think: null, benefit: null }, ovLayers = {}, ovGeom = "", ovPos = "";
  var ARROW_ORDER = ["think", "benefit", "threat", "best"];
  var ARROW = {
    threat: { col: "#ff4d4a", rim: "rgba(35,6,6,.55)", op: 0.78, w: 0.135, dash: false, pulse: 0, effect: "neon" },
    best:   { col: "#22e578", rim: "rgba(6,28,14,.55)", op: 0.82, w: 0.135, dash: false, pulse: 0, effect: "pulse" },
    think:  { col: "#cfa8ff", rim: "rgba(18,10,32,.45)", op: 0.7, w: 0.08, dash: true, pulse: 0 },
    benefit:{ col: "#3ea6ff", rim: "rgba(6,20,38,.5)", op: 0.78, w: 0.105, dash: false, pulse: 0, effect: "trail" }
  };
  function svgEl(tag, attrs) {
    var e = document.createElementNS(OV_NS, tag), k;
    for (k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function buildArrow(a, b, s, spec) {
    var dx = b.x - a.x, dy = b.y - a.y;
    var len = Math.hypot(dx, dy) || 1;
    var ux = dx / len, uy = dy / len;
    var px = -uy, py = ux, sw = s * spec.w;
    var r0 = s * 0.21;
    var head = Math.max(s * 0.34, sw * 2.55);
    var tipX = b.x - ux * s * 0.05, tipY = b.y - uy * s * 0.05;
    var baseX = tipX - ux * head, baseY = tipY - uy * head;
    var notchX = tipX - ux * head * 0.76, notchY = tipY - uy * head * 0.76;
    var x1 = a.x + ux * r0, y1 = a.y + uy * r0;
    var bx = notchX + ux * sw * 0.25, by = notchY + uy * sw * 0.25;
    if (Math.hypot(bx - a.x, by - a.y) < r0 + 2) { x1 = a.x; y1 = a.y; }

    var g = svgEl("g", {}), inner = svgEl("g", { opacity: spec.op });
    inner.style.filter = "drop-shadow(0 1.5px 3px rgba(0,0,0,.48))";

    // Vòng nhỏ ở ô xuất phát + vòng nhấn nhẹ ở ô đích
    var ring = svgEl("circle", {
      cx: a.x, cy: a.y, r: r0,
      fill: spec.col, "fill-opacity": "0.14",
      stroke: spec.col, "stroke-width": Math.max(1.5, sw * 0.32)
    });
    var dstRing = svgEl("circle", {
      cx: b.x, cy: b.y, r: s * 0.36,
      fill: "none", stroke: spec.col,
      "stroke-width": Math.max(1.2, sw * 0.2), "stroke-opacity": "0.35"
    });
    var ping = svgEl("circle", {
      cx: b.x, cy: b.y, r: s * 0.3,
      fill: "none", stroke: spec.col,
      "stroke-width": Math.max(1.4, sw * 0.22), "stroke-opacity": "1"
    });
    ping.style.opacity = "0";

    // Viền tối mảnh phía sau giúp mũi tên nổi bật trên mọi màu bàn cờ
    var rim = svgEl("line", {
      x1: x1, y1: y1, x2: bx, y2: by,
      stroke: spec.rim || "rgba(0,0,0,.45)", "stroke-width": sw + Math.max(2, s * 0.032),
      "stroke-linecap": "round"
    });
    var line = svgEl("line", {
      x1: x1, y1: y1, x2: bx, y2: by,
      stroke: spec.col, "stroke-width": sw,
      "stroke-linecap": spec.dash ? "round" : "butt"
    });
    var glint = svgEl("line", {
      x1: x1, y1: y1, x2: bx, y2: by,
      stroke: "#fff", "stroke-width": Math.max(1.2, sw * 0.4),
      "stroke-linecap": "round", "stroke-opacity": "1"
    });
    glint.style.opacity = "0";
    var shaft = Math.max(1, Math.hypot(bx - x1, by - y1)), period = s * 0.24;
    if (spec.dash) {
      var dashA = (s * 0.13).toFixed(2) + " " + (s * 0.11).toFixed(2);
      rim.setAttribute("stroke-dasharray", dashA);
      line.setAttribute("stroke-dasharray", dashA);
    } else {
      rim.setAttribute("stroke-dasharray", shaft + " " + shaft);
      line.setAttribute("stroke-dasharray", shaft + " " + shaft);
    }
    var glintLen = Math.max(8, s * 0.2);
    glint.setAttribute("stroke-dasharray", glintLen + " " + (shaft + glintLen));
    glint.setAttribute("stroke-dashoffset", shaft + glintLen);

    var halfW = head * 0.56;
    var tri = svgEl("polygon", {
      points: tipX + "," + tipY + " " +
        (baseX + px * halfW) + "," + (baseY + py * halfW) + " " +
        notchX + "," + notchY + " " +
        (baseX - px * halfW) + "," + (baseY - py * halfW),
      fill: spec.col,
      stroke: spec.rim || "rgba(0,0,0,.45)",
      "stroke-width": Math.max(1, s * 0.016),
      "stroke-linejoin": "round"
    });

    inner.appendChild(ping); inner.appendChild(dstRing); inner.appendChild(ring);
    inner.appendChild(rim); inner.appendChild(line); inner.appendChild(glint); inner.appendChild(tri);
    g.appendChild(inner);
    return { g: g, inner: inner, ring: ring, dstRing: dstRing, ping: ping, rim: rim, line: line, glint: glint, tri: tri, len: shaft, period: period, glintLen: glintLen, sig: "" };
  }
  function arrowIn(A, spec, enter) {
    if (!animOn()) return;
    var sp = speed(), E = "cubic-bezier(.22,1,.36,1)", ES = "cubic-bezier(.2,1.4,.3,1)";
    try {
      A.ping.style.transformBox = "fill-box"; A.ping.style.transformOrigin = "center";
      A.ring.style.transformBox = "fill-box"; A.ring.style.transformOrigin = "center";
      A.dstRing.style.transformBox = "fill-box"; A.dstRing.style.transformOrigin = "center";
      A.tri.style.transformBox = "fill-box"; A.tri.style.transformOrigin = "center";
      if (enter) {
        if (spec.dash) {
          A.inner.animate([{ opacity: 0 }, { opacity: spec.op }], { duration: 200 * sp, easing: "ease-out", fill: "backwards" });
        } else {
          A.ring.animate([
            { transform: "scale(.18)", opacity: 0, offset: 0 },
            { transform: "scale(1.16)", opacity: 1, offset: .7 },
            { transform: "scale(1)", opacity: 1, offset: 1 }
          ], { duration: 380 * sp, easing: ES, fill: "backwards" });
          A.rim.animate([{ strokeDashoffset: A.len }, { strokeDashoffset: 0 }], { duration: 400 * sp, delay: 50 * sp, easing: E, fill: "backwards" });
          A.line.animate([{ strokeDashoffset: A.len }, { strokeDashoffset: 0 }], { duration: 400 * sp, delay: 50 * sp, easing: E, fill: "backwards" });
          A.tri.animate([
            { transform: "scale(0) rotate(-25deg)", opacity: 0, offset: 0 },
            { transform: "scale(1.45) rotate(5deg)", opacity: 1, offset: .58 },
            { transform: "scale(.9) rotate(-2deg)", opacity: 1, offset: .8 },
            { transform: "scale(1) rotate(0deg)", opacity: 1, offset: 1 }
          ], { duration: 480 * sp, delay: 210 * sp, easing: "cubic-bezier(.2,1.3,.3,1)", fill: "backwards" });
          A.dstRing.animate([
            { transform: "scale(.45)", opacity: 0, offset: 0 },
            { transform: "scale(1.14)", opacity: 1, offset: .68 },
            { transform: "scale(1)", opacity: .55, offset: 1 }
          ], { duration: 460 * sp, delay: 210 * sp, easing: ES, fill: "backwards" });
          A.ping.animate([
            { transform: "scale(.45)", opacity: .9, offset: 0 },
            { transform: "scale(2.5)", opacity: 0, offset: 1 }
          ], { duration: 900 * sp, delay: 260 * sp, iterations: 2, easing: "cubic-bezier(.15,.7,.3,1)" });
          if (spec.effect !== "neon") A.glint.animate([
            { strokeDashoffset: A.len + A.glintLen, opacity: 0, offset: 0 },
            { opacity: .95, offset: .18 },
            { strokeDashoffset: -A.glintLen, opacity: 0, offset: 1 }
          ], { duration: 760 * sp, delay: 160 * sp, iterations: 2, easing: "ease-in-out" });
        }
      }
      if (spec.dash) {
        A.line.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: -A.period }], { duration: 650, iterations: Infinity });
        A.rim.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: -A.period }], { duration: 650, iterations: Infinity });
      } else if (spec.pulse) {
        A.inner.animate([{ opacity: spec.op }, { opacity: spec.op * 0.74 }, { opacity: spec.op }],
          { duration: spec.pulse, delay: enter ? 600 * sp : 0, iterations: Infinity, easing: "ease-in-out" });
      } else if (spec.effect === "pulse") {
        A.inner.animate([{ opacity: spec.op }, { opacity: Math.min(1, spec.op + 0.16) }, { opacity: spec.op * 0.74 }, { opacity: spec.op }],
          { duration: 1450 * sp, delay: enter ? 360 * sp : 0, iterations: Infinity, easing: "ease-in-out" });
        A.ping.animate([
          { transform: "scale(.4)", opacity: .55, offset: 0 },
          { transform: "scale(2.2)", opacity: 0, offset: 1 }
        ], { duration: 1900 * sp, delay: enter ? 1000 * sp : 0, iterations: Infinity, easing: "ease-out" });
      } else if (spec.effect === "neon") {
        A.inner.animate([
          { opacity: spec.op, filter: "drop-shadow(0 1.5px 3px rgba(0,0,0,.48))" },
          { opacity: Math.min(1, spec.op + 0.16), filter: "drop-shadow(0 0 8px " + spec.col + ")" },
          { opacity: spec.op, filter: "drop-shadow(0 1.5px 3px rgba(0,0,0,.48))" }
        ], { duration: 950 * sp, delay: enter ? 320 * sp : 0, iterations: Infinity, easing: "ease-in-out" });
        A.ping.animate([
          { transform: "scale(.4)", opacity: .75, offset: 0 },
          { transform: "scale(2.35)", opacity: 0, offset: 1 }
        ], { duration: 1600 * sp, delay: enter ? 1100 * sp : 0, iterations: Infinity, easing: "ease-out" });
        A.glint.animate([
          { strokeDashoffset: A.len + A.glintLen, opacity: 0, offset: 0 },
          { opacity: .85, offset: .2 },
          { strokeDashoffset: -A.glintLen, opacity: 0, offset: 1 }
        ], { duration: 1500 * sp, delay: enter ? 900 * sp : 0, iterations: Infinity, easing: "ease-in-out" });
      } else if (spec.effect === "trail") {
        var startTrail = function () {
          if (!A.g.isConnected) return;
          var dash = Math.max(10, A.len * 0.34), gap = Math.max(12, A.len * 0.66), period = dash + gap;
          A.line.setAttribute("stroke-dasharray", dash + " " + gap);
          A.line.animate([{ strokeDashoffset: period }, { strokeDashoffset: 0 }],
            { duration: 950 * sp, iterations: Infinity, easing: "linear" });
        };
        if (enter) {
          var enterLine = A.line.getAnimations ? A.line.getAnimations()[0] : null;
          if (enterLine) enterLine.onfinish = startTrail;
          else setTimeout(startTrail, 360 * sp);
        } else startTrail();
      }
    } catch (e) {}
  }
  function arrowOut(A, fast) {
    var n = A.g;
    if (!n.parentNode) return;
    if (!animOn()) { n.remove(); return; }
    try {
      n.style.transformBox = "fill-box"; n.style.transformOrigin = "center";
      var an = fast
        ? n.animate([{ transform: "scale(1) rotate(0)", opacity: 1, filter: "blur(0)", offset: 0 }, { transform: "scale(.66) rotate(-3deg)", opacity: 1, filter: "blur(.5px)", offset: .72 }, { transform: "scale(0) rotate(-9deg)", opacity: 0, filter: "blur(2px)", offset: 1 }], { duration: 190 * speed(), easing: "cubic-bezier(.55,0,.8,.35)", fill: "forwards" })
        : n.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: .25, transform: "scale(.9)", filter: "blur(1px)", offset: .72 }, { opacity: 0, transform: "scale(.8)", filter: "blur(2px)" }], { duration: 280 * speed(), easing: "ease-in", fill: "forwards" });
      an.onfinish = function () { n.remove(); };
    } catch (e) { n.remove(); }
    setTimeout(function () { n.remove(); }, 900);
  }
  function ensureOvLayers() {
    if (!ovEl) {
      ovEl = document.createElementNS(OV_NS, "svg");
      ovEl.style.cssText = "position:fixed;z-index:2147482000;pointer-events:none;overflow:visible;";
      document.body.appendChild(ovEl);
      ovLayers = {}; ovGeom = ""; ovPos = "";
      ARROW_ORDER.forEach(function (k) {
        var g = svgEl("g", { "data-layer": k });
        ovLayers[k] = g;
        ovEl.appendChild(g);
      });
    }
  }
  function draw() {
    var board = getBoard(), keys = ARROW_ORDER;
    if (ovEl && !ovEl.isConnected) { ovEl = null; ovLayers = {}; arrows = { threat: null, best: null, think: null, benefit: null }; ovGeom = ""; ovPos = ""; }
    var hideArrows = cleanView;
    var want = {
      threat: (!hideArrows && board && cfg.showThreat && threat && !(cfg.mode === "study" && studyEnemyTurn)) ? threat : null,
      best: (!hideArrows && board && (cfg.showBest || cfg.mode === "study" || choice) && best) ? best : null,
      think: (!hideArrows && board && cfg.showThink && thinkMove && job && job.kind === "best" && !job.cancel) ? thinkMove : null,
      benefit: (!hideArrows && board && cfg.mode === "study" && studyPv.length > 2) ? { from: studyPv[2].slice(0, 2), to: studyPv[2].slice(2, 4) } : ((!hideArrows && board && choiceOpt) ? choiceOpt : null)
    };
    if (!want.threat && !want.best && !want.think && !want.benefit) {
      positionStudyBox();
      keys.forEach(function (k) { if (arrows[k]) { arrowOut(arrows[k], k === "think"); arrows[k] = null; } });
      var hasChild = ovEl && keys.some(function (k) { return ovLayers[k] && ovLayers[k].firstChild; });
      if (ovEl && !hasChild) { ovEl.remove(); ovEl = null; ovLayers = {}; ovGeom = ""; ovPos = ""; }
      return;
    }
    var white = isWhite(board), r = board.getBoundingClientRect(), s = r.width / 8;
    ensureOvLayers();
    var pos = [r.left, r.top, r.width, r.height].join("|");
    if (pos !== ovPos) {
      ovPos = pos;
      ovEl.setAttribute("width", r.width); ovEl.setAttribute("height", r.height);
      ovEl.style.left = r.left + "px"; ovEl.style.top = r.top + "px";
    }
    function c(q) {
      var f = q.charCodeAt(0) - 97, k = +q[1] - 1;
      return { x: (white ? f : 7 - f) * s + s / 2, y: (white ? 7 - k : k) * s + s / 2 };
    }
    var geom = s.toFixed(2) + "|" + white, noAnim = false;
    if (geom !== ovGeom) {
      keys.forEach(function (k) { if (arrows[k]) { arrows[k].g.remove(); arrows[k] = null; noAnim = true; } });
      ovGeom = geom;
    }
    keys.forEach(function (k) {
      var m = want[k], spec = ARROW[k];
      if (k === "best" && cfg.mode === "study" && studyEnemyTurn) spec = { col: "#ff4d4a", rim: "rgba(35,6,6,.55)", op: 0.82, w: 0.135, dash: false, pulse: 0, effect: "neon" };
      var sig = m ? (m.from + m.to + "|" + spec.col) : "", curA = arrows[k];
      if (curA && curA.sig === sig) return;
      if (curA) { arrowOut(curA, k === "think"); arrows[k] = null; }
      if (!m) return;
      var A = buildArrow(c(m.from), c(m.to), s, spec);
      A.sig = sig; ovLayers[k].appendChild(A.g); arrows[k] = A;
      arrowIn(A, spec, !noAnim);
    });
    positionStudyBox();
  }
  var drawRaf = 0;
  function drawSoon() {
    if (drawRaf) return;
    drawRaf = requestAnimationFrame(function () { drawRaf = 0; safe(draw)(); });
  }
  window.addEventListener("scroll", drawSoon, true);
  window.addEventListener("resize", drawSoon);

  // ---------- Theo dõi thay đổi bàn cờ tức thì (MutationObserver) ----------
  var observedBoard = null, boardObserver = null, tickTimer = 0;
  function tickSoon() {
    if (tickTimer) return;
    tickTimer = setTimeout(function () { tickTimer = 0; safe(tick)(); }, 25);
  }
  function attachBoardObserver() {
    var board = getBoard();
    if (board === observedBoard) return;
    if (boardObserver) { try { boardObserver.disconnect(); } catch (e) {} boardObserver = null; }
    observedBoard = board;
    if (!board || typeof MutationObserver === "undefined") return;
    boardObserver = new MutationObserver(function () { drawSoon(); tickSoon(); });
    boardObserver.observe(board, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    try {
      board.addEventListener("pointerdown", function (e) { mfxDown(e, board); }, true);
      board.addEventListener("pointermove", function (e) { mfxMove(e, board); }, true);
      board.addEventListener("pointerup", function (e) { mfxUp(); }, true);
      board.addEventListener("pointercancel", function (e) { mfxUp(); }, true);
    } catch (e) {}
    tickSoon();
  }

  // ---------- Vòng lặp chính ----------
  function tick() {
    var board = getBoard();
    if (!board) { best = null; threat = null; thinkMove = null; waitMe = false; cancelPlayTimer(); return status("không thấy bàn cờ"); }
    attachBoardObserver();
    var b = readBoard(board);
    if (b.count < 2) return;
    if (b.place === START) { if (!smartWasStart) smartReset(); smartWasStart = true; }
    else { smartWasStart = false; if (oppPhase === 0) { oppPhase = 1; oppPhaseAt = Date.now(); } }
    // Phong cấp: có hộp chọn quân thì xử lý xong đã, tuyệt đối không tính hay đi nước khác chen vào
    if (resolvePromotion()) return status("đang chờ chọn quân phong cấp...");
    if (lastRankPawn(b.g)) return status("đang phong cấp...");
    var white = isWhite(board);
    var forced = forceTurn > Date.now();
    var userTurn = forced ? true : myTurn(board, b, white);
    var stmWhite = cfg.mode === "study" ? (userTurn ? white : !white) : white;
    observe(b, userTurn ? white : !white);
    if (cfg.smart) { smartSync(); showSmart(); }
    if (cfg.paused && !forced) return status("đang tạm dừng");
    if (!sf || !ready) return status(engineFail ? "engine lỗi, tải lại trang" : "engine đang tải...");

    if (playTimer) {
      if (cur && cur.place !== b.place) { cancelPlayTimer(); }
      else return;
    }

    if (choice) {
      if (forced || cfg.paused || cfg.mode === "study" || choice.place !== b.place) closeChoice();
      else return status("bạn chọn 1 trong 2 nước ngang nhau");
    }
    if (job) {
      if (job.cancel) {
        if (Date.now() - cancelAt > 3000) job = null;
        return status("đang dừng...");
      }
      if (job.ctx.place !== b.place) { stopJob(); return; }
      if (job.kind === "threat" && cfg.skipOn && turnAt && Date.now() - turnAt > cfg.skipMs) { stopJob(); lastKey = ""; return status("nghĩ lâu, bỏ dò đe doạ"); }
      // Engine nặng (Cực hạn) và lần tìm đầu tiên cần thêm thời gian khởi động; hết giờ thì chỉ bảo engine chốt nước
      // (vẫn dùng nước nó trả về), chỉ khi nó im lặng hẳn mới nạp lại engine.
      var lim = (cfg.depth > 0 ? 60000 : cfg.think) + (engineActive === "max" ? 15000 : 8000) + (engineWarm ? 0 : 20000);
      if (job.soft) {
        if (Date.now() - job.soft > 6000) {
          status("engine không phản hồi, đang nạp lại...");
          lastKey = ""; loadEngine(engineActive, true);
          return;
        }
        return status("đang chốt nước đi...");
      }
      if (Date.now() - jobAt > lim) {
        job.soft = Date.now();
        if (sf) sf.postMessage("stop");
        return status("hết giờ nghĩ, đang chốt nước đi...");
      }
      return status(job.kind === "threat" ? "đang dò đe doạ..." : "đang tính...");
    }

    if (cfg.mode !== "study" && !userTurn) {
      best = null; threat = null; waitMe = false; turnAt = 0;
      if (cfg.smart && smartOppFor !== b.place) {
        smartOppFor = b.place;
        var oppW = !white, ocs = castleStr(), oep = epSquare(board, b, oppW);
        cur = { place: b.place, cs: ocs, ep: oep, half: T.half, full: T.full, white: oppW,
                key: b.place + (oppW ? "w" : "b") + ocs + oep, action: "opp", forced: false };
        runJob("opp");
        return status("chờ đối thủ (đang đo độ chính xác của họ)");
      }
      return status("chờ đối thủ");
    }
    if (cfg.mode === "study") studyEnemyTurn = !userTurn;
    if (cfg.mode === "manual" && !oneShot) { waitMe = true; return status("tới lượt bạn: bấm 'Đi 1 nước ngay'"); }
    waitMe = false;
    if (!turnAt) turnAt = Date.now();
    var skipNow = cfg.skipOn && Date.now() - turnAt > cfg.skipMs;

    var cs = castleStr(), ep = epSquare(board, b, stmWhite);
    var key = b.place + (stmWhite ? "w" : "b") + cs + ep;
    if (choiceDismissKey === key && !forced) return status("đã bỏ qua 2 nước ngang nhau – bấm 🔔 để bot tính lại");
    if ((cfg.mode === "hint" || cfg.mode === "study") && best && bestKey === key) return;
    if (key === lastKey && Date.now() - lastTime < 2500) return status("chờ bàn cờ cập nhật");
    lastKey = key; lastTime = Date.now(); oneShot = false;
    if (forced) forceTurn = 0;

    cur = {
      place: b.place, cs: cs, ep: ep, half: T.half, full: T.full,
      white: stmWhite, key: key,
      action: (!forced && (cfg.mode === "hint" || cfg.mode === "study")) ? "hint" : "play",
      forced: forced
    };
    best = null; threat = null; studyThreat = null;
    if (forced) runJob("best");
    else if (cfg.mode === "study") {
      if (!cleanView) showStudyBox("📖 Chế độ học", "Đang phân tích thế cờ...");
      if (cfg.showThreat && !studyEnemyTurn && !skipNow && !inCheck(b.g, white)) runJob("threat");
      else runJob("best");
    }
    else if (cfg.showThreat && !skipNow && !inCheck(b.g, white)) runJob("threat"); else runJob("best");
  }

  // ---------- Phong cấp & hai nước ngang nhau ----------
  // Lỗi cũ: bot bấm nước phong cấp, hộp chọn quân hiện ra chậm hơn 0.3s nên không được chọn -> bàn cờ đang ở
  // trạng thái "tốt nằm hàng cuối" -> bot tính ra một nước khác và bấm đè lên hộp -> huỷ phong cấp -> lặp mãi.
  // Giờ: còn hộp chọn quân hoặc còn tốt ở hàng cuối thì bot chỉ lo phong cấp, không tính/đi nước khác.
  function promoWindow() {
    var w = document.querySelectorAll(".promotion-window"), i;
    for (i = 0; i < w.length; i++) if (w[i].getClientRects().length && !host.contains(w[i])) return w[i];
    return null;
  }
  function lastRankPawn(g) { return g[0].indexOf("P") >= 0 || g[7].indexOf("p") >= 0; }
  function fireClickAt(p) {
    ["mousedown", "mouseup"].forEach(function (t) {
      var o = { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true };
      var stack = document.elementsFromPoint ? document.elementsFromPoint(p.x, p.y) : [document.elementFromPoint(p.x, p.y)];
      var target = null, i;
      for (i = 0; i < stack.length; i++) {
        var n = stack[i];
        if (n && n !== host && n !== ovEl && !host.contains(n)) { target = n; break; }
      }
      if (!target) return;
      target.dispatchEvent(new PointerEvent(t.replace("mouse", "pointer"), o));
      target.dispatchEvent(new MouseEvent(t, o));
    });
  }
  function clickPromoPiece(win, want) {
    var opts = [].slice.call(win.querySelectorAll(".promotion-piece"));
    if (!opts.length) return false;
    var re = new RegExp("(^|\\s)[wb]" + want + "(\\s|$)");
    var pick = opts.filter(function (o) { return re.test(o.className); })[0] || (want === "q" ? opts[0] : null);
    if (!pick) return false;
    var pr = pick.getBoundingClientRect();
    if (!pr.width) return false;
    fireClickAt({ x: pr.left + pr.width / 2, y: pr.top + pr.height / 2 });
    pick.click();
    return true;
  }
  // true = đang có hộp chọn quân (bot đứng yên, chỉ lo chọn quân)
  function resolvePromotion() {
    var win = promoWindow(), now = Date.now();
    if (!win) {
      if (promoPending && (promoPending.clicked || now - promoPending.at > 5000)) promoPending = null;
      return false;
    }
    var want = (promoPending && now - promoPending.at < 15000) ? promoPending.piece : (cfg.autoQueen ? "q" : "");
    if (!want) return true;                              // bạn tự chọn quân: bot không chen vào
    if (cfg.paused && !promoPending) return true;
    if (now - promoLastClick < 450) return true;
    promoLastClick = now;
    if (clickPromoPiece(win, want)) {
      if (promoPending) promoPending.clicked = true;
      status("phong " + (STUDY_NAME[want] || want));
    }
    return true;
  }
  function watchPromotion() {
    var t0 = Date.now(), seen = false;
    (function loop() {
      if (Date.now() - t0 > 4000) return;
      var open = resolvePromotion();
      if (open) seen = true; else if (seen) return;
      setTimeout(safe(loop), 120);
    })();
  }

  // Chỉ dò 2 nước tốt nhất (MultiPV 2) khi mình có tốt sắp phong cấp (tốt ở hàng 7 với Trắng / hàng 2 với Đen)
  function wantMulti(c) {
    if (!c || c.action !== "play") return false;
    var rows = String(c.place).split("/"), row = c.white ? rows[1] : rows[6];
    return !!row && row.indexOf(c.white ? "P" : "p") >= 0;
  }
  var PROMO_TIE_CP = 15;   // chênh lệch điểm tối đa để coi là "ngang nhau"
  function isPromoUci(u) { return /^[a-h][1-8][a-h][1-8][qrbn]$/.test(u || ""); }
  function evLabel(l) {
    if (l.mate !== null) return l.mate > 0 ? "chiếu hết sau " + l.mate : "bất lợi: bị chiếu hết sau " + Math.abs(l.mate);
    return (l.score > 0 ? "+" : "") + (l.score / 100).toFixed(2);
  }
  function describeMove(g, uci) {
    var mv = parseUciMove(uci);
    if (!mv) return uci;
    var p = g[mv.fr][mv.fc], tgt = g[mv.tr][mv.tc];
    var s = (STUDY_NAME[String(p).toLowerCase()] || "Quân") + " " + mv.fromSq + " → " + mv.toSq;
    if (tgt) s += " (ăn " + (STUDY_NAME[tgt.toLowerCase()] || "quân") + ")";
    if (mv.promo) s += " · phong " + STUDY_NAME[mv.promo];
    return s;
  }
  // Hai nước tốt nhất ngang điểm và có ít nhất 1 nước là phong cấp -> trả về 2 lựa chọn, ngược lại null
  function pickTie(j, bestUci, g, white) {
    var L = j && j.mpv;
    if (!L || !L[1] || !L[2]) return null;
    var a = L[1], b = L[2];
    if (!a.pv || !b.pv || a.depth !== b.depth) return null;
    var ua = a.pv[0], ub = b.pv[0];
    if (!ua || !ub || ua.slice(0, 4) === ub.slice(0, 4)) return null;   // cùng một nước (chỉ khác quân phong) thì không hỏi
    if (!isPromoUci(ua) && !isPromoUci(ub)) return null;
    if (bestUci !== ua && bestUci !== ub) return null;
    var tie;
    if (a.mate !== null || b.mate !== null) tie = a.mate !== null && b.mate !== null && a.mate === b.mate;
    else tie = Math.abs(a.score - b.score) <= PROMO_TIE_CP;
    if (!tie) return null;
    var mine = white ? /[PNBRQK]/ : /[pnbrqk]/;
    function opt(u, l) {
      var mv = parseUciMove(u);
      if (!mv || !mine.test(g[mv.fr][mv.fc] || "")) return null;
      return { uci: u, from: mv.fromSq, to: mv.toSq, promo: mv.promo, text: describeMove(g, u), ev: evLabel(l) };
    }
    var oa = opt(ua, a), ob = opt(ub, b);
    if (!oa || !ob) return null;
    return bestUci === ub ? { a: ob, b: oa } : { a: oa, b: ob };
  }
  function openChoice(c, tie) {
    if (!choiceBox) { choiceBox = el("div", "hts-choice"); uiRoot.appendChild(choiceBox); }
    setHTML(choiceBox, "");
    choiceBox.appendChild(el("div", "hts-choice-t", "⚖ Hai nước ngang nhau – chọn 1 nước"));
    choiceBox.appendChild(el("div", "hts-choice-s", "🟩 nước 1 · 🟦 nước 2 (mũi tên trên bàn cờ). Bot sẽ đi nước bạn chọn."));
    choiceBox.appendChild(mkBtn("🟩 " + tie.a.text + "   [" + tie.a.ev + "]", function () { chooseMove(tie.a, c); }, "a"));
    choiceBox.appendChild(mkBtn("🟦 " + tie.b.text + "   [" + tie.b.ev + "]", function () { chooseMove(tie.b, c); }, "b"));
    choiceBox.appendChild(mkBtn("Bỏ qua (bấm 🔔 để bot tính lại sau)", function () {
      choiceDismissKey = c.key; closeChoice(); status("đã bỏ qua 2 nước ngang nhau");
    }));
    choice = { place: c.place, key: c.key };
    best = { from: tie.a.from, to: tie.a.to, promo: tie.a.promo };
    choiceOpt = { from: tie.b.from, to: tie.b.to };
    choiceBox.style.display = "block";
    placeChoice();
    soundBest();
    status("2 nước ngang nhau: chọn 1 nước");
    draw();
  }
  function closeChoice() {
    var had = !!choice;
    choice = null; choiceOpt = null;
    if (choiceBox) choiceBox.style.display = "none";
    if (had) best = null;
    draw();
  }
  function chooseMove(o, c) {
    var bd = getBoard();
    closeChoice();
    if (!bd || readBoard(bd).place !== c.place) { lastKey = ""; tickSoon(); return; }
    best = { from: o.from, to: o.to, promo: o.promo };
    lastKey = c.key; lastTime = Date.now();
    play(o.from, o.to, o.promo);
  }
  function placeChoice() {
    if (!choice || !choiceBox) return;
    var board = getBoard();
    if (!board) return;
    var r = board.getBoundingClientRect();
    var w = Math.min(Math.max(240, r.width - 12), window.innerWidth - 12);
    choiceBox.style.width = w + "px";
    choiceBox.style.left = Math.max(6, Math.min(window.innerWidth - w - 6, r.left + (r.width - w) / 2)) + "px";
    var h = choiceBox.offsetHeight || 150, top = r.bottom + 6;
    if (top + h > window.innerHeight - 6) top = Math.max(6, window.innerHeight - h - 6);
    choiceBox.style.top = top + "px";
  }
  window.addEventListener("resize", placeChoice);
  window.addEventListener("scroll", placeChoice, true);

  // ---------- Hiệu ứng di chuyển quân (theo đặc tả chess.com style) ----------
  var mfxSuppressUntil = 0;
  var MF_EASE = "cubic-bezier(0.2,0.8,0.2,1)";
  function mfxDurMs() { if (!cfg.mfxOn) return 0; var T = { none: 0, fast: 90, med: 165, slow: 275 }; var d = T[cfg.mfxDur] || T.med; return d; }
  function mfxPos(board, q, white) {
    var rr = board.getBoundingClientRect(), s = rr.width / 8;
    var f = q.charCodeAt(0) - 97, k = +q[1] - 1;
    return { x: rr.left + (white ? f : 7 - f) * s + s / 2, y: rr.top + (white ? 7 - k : k) * s + s / 2 };
  }
  function mfxPieceAt(board, q, white) {
    var ps = board.querySelectorAll(".piece"), i, p, pc;
    for (i = 0; i < ps.length; i++) {
      p = ps[i]; if (sq(p) !== q) continue;
      pc = pieceCode(p); if (!pc || pc.charAt(0) !== (white ? "w" : "b")) continue;
      if (p.getBoundingClientRect().width) return p;
    }
    return null;
  }
  function mfxFly(piece, from, to, white, durMs) {
    var board = getBoard();
    if (!board || !piece || !cfg.mfxOn) return;
    var d = (typeof durMs === "number") ? durMs : mfxDurMs();
    if (d <= 0) return;
    var a = mfxPos(board, from, white), b = mfxPos(board, to, white), r = piece.getBoundingClientRect();
    var sx = a.x - r.width / 2, sy = a.y - r.height / 2;
    var ghost = piece.cloneNode(true);
    ghost.style.cssText += ";position:fixed!important;left:" + sx + "px!important;top:" + sy + "px!important;width:" + r.width + "px!important;height:" + r.height + "px!important;margin:0!important;z-index:2147482999!important;pointer-events:none!important;transform:none!important;transition:none!important;opacity:1!important;";
    document.body.appendChild(ghost);
    var dx = b.x - a.x, dy = b.y - a.y;
    try {
      var an = ghost.animate([{ transform: "translate(0px,0px)" }, { transform: "translate(" + dx + "px," + dy + "px)" }], { duration: d, easing: MF_EASE, fill: "forwards" });
      an.onfinish = function () { if (ghost.parentNode) ghost.remove(); };
      an.oncancel = function () { if (ghost.parentNode) ghost.remove(); };
      return an;
    } catch (e) { ghost.remove(); }
  }
  function mfxCastle(from, to, white, durMs) {
    if (Math.abs(to.charCodeAt(0) - from.charCodeAt(0)) !== 2) return;
    if (to.charAt(1) !== from.charAt(1)) return;
    var diff = to.charCodeAt(0) - from.charCodeAt(0);
    var rk = String.fromCharCode(to.charCodeAt(0) + (diff > 0 ? 1 : -2)) + to[1];
    var rt = String.fromCharCode(to.charCodeAt(0) - (diff > 0 ? 1 : -2)) + to[1];
    var board = getBoard();
    if (!board) return;
    var re = mfxPieceAt(board, rk, white);
    if (re) mfxFly(re, rk, rt, white, durMs);
  }
  function mfxUserFly(uci, whiteMoved) {
    var board = getBoard();
    if (!board) return;
    var f = String(uci || ""), from = f.charAt(0) + f.charAt(1), to = f.charAt(2) + f.charAt(3);
    var white = !!whiteMoved;
    var el = mfxPieceAt(board, from, white);
    if (!el) return;
    mfxFly(el, from, to, white, mfxDurMs());
    if (Math.abs(to.charCodeAt(0) - from.charCodeAt(0)) === 2 && to.charAt(1) === from.charAt(1)) mfxCastle(from, to, white, mfxDurMs());
  }
  // kéo bằng chuột / cảm ứng: quân bám con trỏ, scale(1.08), nằm trên cùng
  var mfxDragEl = null, mfxDragBoard = null, mfxDragFrom = null, mfxDragMoved = false;
  function mfxUnder(e, board) {
    var ps = board.querySelectorAll(".piece"), i, p, rr;
    for (i = 0; i < ps.length; i++) {
      p = ps[i]; rr = p.getBoundingClientRect();
      if (e.clientX >= rr.left - 2 && e.clientX <= rr.right + 2 && e.clientY >= rr.top - 2 && e.clientY <= rr.bottom + 2) return p;
    }
    return null;
  }
  function mfxDown(e, board) { if (e.button > 0) return; var el = mfxUnder(e, board); if (!el) return; mfxDragEl = el; mfxDragBoard = board; mfxDragFrom = sq(el); mfxDragMoved = false; }
  function mfxMove(e, board) {
    if (!mfxDragEl || !mfxDragBoard || !cfg.mfxOn) return;
    // Let Chess.com keep control of the dragged piece position; scale is separate from its square transform.
    mfxDragEl.style.scale = "1.08";
    mfxDragEl.style.zIndex = "100";
    mfxDragMoved = true;
  }
  function mfxUp() {
    if (mfxDragEl) { mfxDragEl.style.scale = ""; mfxDragEl.style.zIndex = ""; }
    mfxDragEl = null; mfxDragBoard = null; mfxDragFrom = null; mfxDragMoved = false;
  }
  // ---------- Click nước đi ----------
  function play(from, to, promo) {
    var board = getBoard();
    if (!board) return;
    var white = isWhite(board);
    var r = board.getBoundingClientRect(), s = r.width / 8;
    function pos(q) {
      var f = q.charCodeAt(0) - 97, k = +q[1] - 1;
      var ox = cfg.humanClick ? (Math.random() - 0.5) * s * 0.36 : 0;
      var oy = cfg.humanClick ? (Math.random() - 0.5) * s * 0.36 : 0;
      return { x: r.left + (white ? f : 7 - f) * s + s / 2 + ox, y: r.top + (white ? 7 - k : k) * s + s / 2 + oy };
    }
    function fire(t, p) {
      var o = { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y,
                button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true };
      var stack = document.elementsFromPoint ? document.elementsFromPoint(p.x, p.y) : [document.elementFromPoint(p.x, p.y)];
      var target = null, i;
      for (i = 0; i < stack.length; i++) {
        var n = stack[i];
        if (n && n !== host && n !== ovEl && !host.contains(n)) { target = n; break; }
      }
      if (!target) target = board;
      target.dispatchEvent(new PointerEvent(t.replace("mouse", "pointer"), o));
      target.dispatchEvent(new MouseEvent(t, o));
    }
    var a = pos(from), b = pos(to);
    var betweenMs = cfg.humanClick ? Math.round(130 + Math.random() * 140) : 200;
    status("đi " + from + " → " + to);
    var mfxSrc = mfxPieceAt(board, from, white);
    mfxSuppressUntil = Date.now() + 4000;
    fire("mousedown", a); fire("mouseup", a);
    setTimeout(safe(function () {
      fire("mousedown", b); fire("mouseup", b);
      lastTime = Date.now();
      if (mfxSrc) mfxFly(mfxSrc, from, to, white, mfxDurMs());
      if (Math.abs(to.charCodeAt(0) - from.charCodeAt(0)) === 2 && to.charAt(1) === from.charAt(1)) mfxCastle(from, to, white, mfxDurMs());
      if (promo) {
        promoPending = { piece: promo.toLowerCase(), at: Date.now(), clicked: false };
        setTimeout(safe(watchPromotion), 120);
      }
    }), betweenMs);
  }

  // ---------- Tự chơi lại (CHỈ với bot, trang /play/computer) ----------
  var RE_REMATCH = /rematch|play again|chơi lại|đấu lại/i;
  var RE_NEW = /new (game|bot|match)|ván mới|bot mới|trận mới|choose (a )?bot|chọn bot/i;
  var RE_CLOSE = /^(close|đóng|skip|bỏ qua|no,? thanks|không,? cảm ơn|maybe later|để sau|got it|đã hiểu|ok)$/i;
  var RE_START = /^(play|start|start game|chơi|bắt đầu)$/i;
  var DLG = '[role="dialog"],[class*="modal"],[class*="game-over"],[class*="gameover"]';

  // ---------- Ván mới / kết quả ván (cho phá chuỗi thắng, cố ý sai, chơi thông minh) ----------
  // Mức ngắt chuỗi thắng: bật cả hai -> ngẫu nhiên trong [tối thiểu, tối đa]; bật một -> đúng mức đó; tắt hết -> 0
  function pickStreakGoal() {
    var mn = Math.max(1, Math.round(+cfg.streakMin) || 1), mx = Math.max(1, Math.round(+cfg.streakMax) || 1);
    if (cfg.streakMinOn && cfg.streakMaxOn) { if (mn > mx) mn = mx; return mn + Math.floor(Math.random() * (mx - mn + 1)); }
    if (cfg.streakMaxOn) return mx;
    if (cfg.streakMinOn) return mn;
    return 0;
  }
  function onNewGame() {
    mistakesMade = 0; overRecorded = false;
    smartReset();
    var en = !!(cfg.streakOn && (cfg.streakMinOn || cfg.streakMaxOn));
    if (!en) cfg.streakGoal = 0;
    else if (!(cfg.streakGoal > 0)) cfg.streakGoal = pickStreakGoal();   // mỗi chuỗi thắng chọn một mức ngắt, giữ nguyên đến khi chuỗi đứt
    var next = (en && cfg.streakGoal > 0 && (+cfg.winStreak || 0) >= cfg.streakGoal) ? (Math.random() < 0.65 ? "lose" : "draw") : "";
    if (cfg.sabo !== next) { cfg.sabo = next; }
    save();
    if (next) status("ván này phá chuỗi thắng: bot sẽ cố ý " + (next === "draw" ? "hoà" : "thua"));
  }
  var RE_OVER_WIN = /bạn đã (đánh bại|thắng)|bạn thắng|you (have )?(won|beat)|you win/i;
  var RE_OVER_DRAW = /hòa|hoà|\bdraw\b|stalemate|bế tắc/i;
  var RE_OVER_LOSE = /đánh bại bạn|thắng bạn|bạn (đã )?thua|you (lost|lose)|beat you|thua cuộc|defeat/i;
  var RE_OVER_BTN = /xem lại ván|game review|rematch|tái đấu|chơi lại|play again|bot mới|new bot/i;
  function readGameOver() {
    var dl = [].slice.call(document.querySelectorAll(DLG)).filter(function (x) {
      return x.getClientRects().length && !host.contains(x) && !panel.contains(x) && !root.contains(x);
    }), i, t;
    for (i = 0; i < dl.length; i++) {
      t = txt(dl[i]);
      if (!t) continue;
      if (RE_OVER_WIN.test(t)) return "win";
      if (RE_OVER_BTN.test(t)) {
        if (RE_OVER_DRAW.test(t) && !RE_OVER_LOSE.test(t)) return "draw";
        return "lose";   // có hộp kết thúc ván mà không phải thắng: thua hoặc hoà đều làm đứt chuỗi thắng
      }
      if (RE_OVER_LOSE.test(t)) return "lose";
    }
    return "";
  }
  function checkGameOver() {
    var r = readGameOver();
    if (!r) { overRecorded = false; return; }
    if (overRecorded) return;
    overRecorded = true;
    var prevStreak = +cfg.winStreak || 0;
    recordGame();
    markGameResult(r);
    var hs = streakFromHistory();
    // lịch sử có ván đã ghi kết quả -> lấy theo lịch sử; không ghi được ván này (vd. ván quá ngắn) -> cộng dồn như cũ
    var saved_ = false; try { var ga = gamesLoad(), q; for (q = 0; q < ga.length; q++) if (ga[q].id === T.gid && ga[q].res) saved_ = true; } catch (e) {}
    cfg.winStreak = saved_ ? hs : (r === "win" ? prevStreak + 1 : 0);
    if (r !== "win") cfg.streakGoal = 0;   // chuỗi đã đứt: ván sau chọn mức ngắt mới cho chuỗi mới
    var wasSabo = cfg.sabo;
    cfg.sabo = "";
    save();
    syncs.forEach(function (f) { f(); });
    status("hết ván (" + (r === "win" ? "thắng" : r === "draw" ? "hoà" : "thua") + "), chuỗi thắng: " + cfg.winStreak + (wasSabo && r === "win" ? " (phá chuỗi chưa thành, ván sau thử lại)" : ""));
  }

  function autoNext() {
    checkGameOver();
    if (!cfg.autoBot || cfg.paused) return;
    if (location.pathname.indexOf("/play/computer") !== 0) return;
    if (Date.now() - lastNext < 3500) return;
    function ok(x) {
      return x.getClientRects().length && txt(x) &&
        !host.contains(x) && !root.contains(x) && !panel.contains(x) && (!studyBox || !studyBox.contains(x));
    }
    var all = [].slice.call(document.querySelectorAll("button,a,[role='button']")).filter(ok);
    var dlgs = [].slice.call(document.querySelectorAll(DLG))
      .filter(function (x) { return x.getClientRects().length && !host.contains(x) && !panel.contains(x) && !root.contains(x); });
    var inDlg = [];
    dlgs.forEach(function (d) {
      [].slice.call(d.querySelectorAll("button,a,[role='button']")).filter(ok).forEach(function (x) { inDlg.push(x); });
    });
    var over = dlgs.length > 0 || all.some(function (x) { return RE_REMATCH.test(txt(x)); });

    var pick = null;
    function first(list, re) { return list.filter(function (x) { return re.test(txt(x)); })[0] || null; }
    if (over) {
      pick = first(all, RE_REMATCH) || first(inDlg, RE_NEW) ||
        all.filter(function (x) { return RE_NEW.test(txt(x)) && x.closest(DLG); })[0] ||
        first(inDlg, RE_CLOSE);
    }
    if (!pick) {
      pick = all.filter(function (x) {
        return x.tagName === "BUTTON" && RE_START.test(txt(x)) &&
          !x.closest("nav,header,footer,[class*='nav'],[class*='sidebar'],[class*='menu']");
      })[0] || null;
    }
    if (!pick) return;
    lastNext = Date.now();
    clearAll(); lastKey = "";
    status("tự chơi lại: bấm '" + txt(pick).slice(0, 20) + "'");
    pick.click();
  }

  setTimeout(safe(introPop), 60);
  setInterval(safe(mount), 1500);
  setInterval(safe(updateFab), 200);
  setInterval(safe(draw), 250);
  setInterval(safe(tick), 600);
  setInterval(safe(autoNext), 1500);
  setInterval(safe(checkGameOver), 700);
  setInterval(safe(placeChoice), 300);

  // Tự bấm các nút đã chọn (bản tối ưu)
  // - Mỗi nút chỉ bấm 1 lần cho mỗi lần xuất hiện; bấm xong mà nút còn đó thì thử lại tối đa 2 lần (sau 2.5s rồi 6s) rồi thôi.
  // - Chỉ bấm khi nút thật sự bấm được: hiện rõ, không bị che, không bị vô hiệu, đã đứng yên >= 0.4s.
  // - Không bấm khi: menu đang mở, tab đang ẩn, bạn vừa chạm/gõ phím trong 1.2s, hoặc vừa tự bấm nút khác dưới 1.5s.
  // - Chống kẹt: một nhãn bị bấm quá 5 lần trong 60s thì nghỉ 60s.
  var acState = new WeakMap(), acTracked = [], acHist = {}, acMute = {}, acLastAny = 0, acUser = 0;
  ["pointerdown", "keydown", "wheel", "touchstart"].forEach(function (t) {
    window.addEventListener(t, function (e) { if (e.isTrusted) acUser = Date.now(); }, true);
  });
  function acReady(x) {
    if (x.disabled || x.hasAttribute("hidden") || x.getAttribute("aria-disabled") === "true") return false;
    var r = x.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    if (r.bottom <= 0 || r.right <= 0 || r.top >= window.innerHeight || r.left >= window.innerWidth) return false;
    var cs = getComputedStyle(x);
    if (cs.visibility === "hidden" || cs.display === "none" || cs.pointerEvents === "none" || +cs.opacity < 0.1) return false;
    var cx = Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2));
    var cy = Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2));
    var top = document.elementFromPoint(cx, cy);
    return !!top && (top === x || x.contains(top));   // bị lớp khác che thì không bấm
  }
  function autoClick() {
    if (!cfg.clickOn || cfg.paused || document.hidden || !cfg.clickList.length) return;
    if (panel.style.display !== "none" || fx) return;   // đang mở menu: không tự bấm
    var now = Date.now();
    if (now - acUser < 1200 || now - acLastAny < 1500) return;
    var list = cfg.clickList;
    var ready = visibleButtons().filter(function (x) { return list.indexOf(btnLabel(x)) >= 0 && acReady(x); });
    // Nút biến mất > 1s thì lần sau hiện lại được tính là lần xuất hiện mới
    acTracked = acTracked.filter(function (x) {
      var st = acState.get(x);
      if (!st) return false;
      if (ready.indexOf(x) >= 0) { st.goneAt = 0; return true; }
      if (!st.goneAt) st.goneAt = now;
      if (now - st.goneAt > 1000) { acState.delete(x); return false; }
      return true;
    });
    for (var i = 0; i < ready.length; i++) {
      var x = ready[i], l = btnLabel(x), st = acState.get(x);
      if (acMute[l] && now < acMute[l]) continue;
      var r = x.getBoundingClientRect();
      var sig = Math.round(r.left) + "," + Math.round(r.top) + "," + Math.round(r.width) + "," + Math.round(r.height);
      if (!st) { st = { sig: sig, since: now, clicks: 0, next: 0, goneAt: 0 }; acState.set(x, st); acTracked.push(x); }
      if (st.sig !== sig) { st.sig = sig; st.since = now; }   // nút còn đang chuyển động
      if (now - st.since < 400 || now < st.next || st.clicks >= 3) continue;
      var h = acHist[l] = (acHist[l] || []).filter(function (t) { return now - t < 60000; });
      if (h.length >= 5) {
        acMute[l] = now + 60000;
        status("tự bấm: nút '" + l.slice(0, 20) + "' bị bấm lặp nhiều lần, nghỉ 60s");
        continue;
      }
      st.clicks++;
      st.next = now + (st.clicks === 1 ? 2500 : 6000);
      h.push(now); acLastAny = now;
      status("tự bấm: " + l);
      x.click();
      return;
    }
  }
  setInterval(safe(autoClick), 1000);
  setInterval(safe(function () {
    if (cfg.autoProbe && panel.style.display !== "none") renderProbe(false);
  }), 1500);
})();

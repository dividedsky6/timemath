/* Air Traffic — UI */
(function () {
  "use strict";
  var KEY = "airTraffic.v1";

  function defaults() {
    return {
      settings: { entryZone: "PT", displayZone: "PT", menTerm: 95, womenTerm: 105, otherTerm: 0,
        appPretip: 90, pretipBreak: 180, tipAfter: 360, minBeforeTip: 60, minSegment: 30,
        accNotice: 1200, otherNotice: 2400, noticeFrom: "tip", slideBy: 300 },
      v: 2,
      games: [],          // games you add yourself (on this phone only)
      overrides: {},      // your edits to master-schedule games, keyed by id
      master: null,       // last downloaded schedule.json
      calc: { mode: "fwd", anchor: "", rows: [{ label: "Terminal", dur: "1:35" }] },
      quick: { t: "", op: "+", d: "", a: "", b: "" },
      tab: "rundown"
    };
  }

  var state;
  try { state = JSON.parse(localStorage.getItem(KEY)) || defaults(); } catch (e) { state = defaults(); }
  var d0 = defaults();
  state.settings = Object.assign({}, d0.settings, state.settings || {});
  state.calc = Object.assign({}, d0.calc, state.calc || {});
  state.quick = Object.assign({}, d0.quick, state.quick || {});
  if (!Array.isArray(state.games)) state.games = [];
  if (state.v !== 2) {
    // v1 kept a built-in sample (ids g0..g7); the master schedule replaces it
    state.games = state.games.filter(function (g) { return !/^g\d+$/.test(g.id); });
    state.v = 2;
  }
  if (!state.overrides || typeof state.overrides !== "object") state.overrides = {};
  if (!state.covering || typeof state.covering !== "object") state.covering = {}; // games you're covering: id -> {rewatched, sent}
  var weekOffset = 0; // 0 = this week; resets every launch
  var showFinished = false; // finished games are hidden unless asked for
  var rundownNextEnd = null; // when the next visible game's day is over, so it drops off on its own

  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  // Two-tap confirm (works where confirm() dialogs are blocked)
  function armed(btn, label) {
    if (btn.dataset.armed) return true;
    var orig = btn.textContent; btn.dataset.armed = "1"; btn.textContent = label || "Tap again"; btn.style.borderColor = "var(--red)";
    setTimeout(function () { delete btn.dataset.armed; btn.textContent = orig; btn.style.borderColor = ""; }, 3000);
    return false;
  }
  function uid() { return "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  var S = function () { return state.settings; };
  function disp(abs) { return AT.fromAbs(abs, S().displayZone); }
  function tm(abs) { return AT.fmtTime(disp(abs).secs); }
  function tmShort(abs) { return AT.fmtTime(disp(abs).secs, { short: true }); }

  // Clock correction: milliseconds to add to the phone's clock, measured against an internet time server
  var clockOffset = typeof state.clockOffset === "number" ? state.clockOffset : 0;
  function nowMs() { return Date.now() + clockOffset; }

  // Current Eastern wall time as our absolute frame (ET treated as base)
  function nowAbs() {
    try {
      var parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(nowMs()));
      var o = {}; parts.forEach(function (p) { o[p.type] = p.value; });
      return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour % 24, +o.minute, +o.second) / 1000;
    } catch (e) { return Math.floor(nowMs() / 1000); }
  }
  function nowSecsDisplay() { return disp(nowAbs()).secs; }

  var view = document.getElementById("view");

  /* ---------------- MASTER SCHEDULE ---------------- */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function masterGames() {
    var m = state.master;
    if (!m || !Array.isArray(m.games)) return [];
    return m.games.map(function (g) {
      var base = Object.assign({ zone: m.zone || "ET" }, g, { src: "master" });
      var o = state.overrides[g.id];
      if (o && o.hidden) return null;
      return o ? Object.assign(base, o, { id: g.id, src: "master", edited: true }) : base;
    }).filter(Boolean);
  }
  function allGames() {
    return masterGames().concat(state.games.map(function (g) { return Object.assign({ zone: S().entryZone }, g, { src: "local" }); }));
  }
  function absStartOf(g) { var t = AT.parseTime(g.start); return t === null || !g.date ? null : AT.toAbs(g.date, t, g.zone || S().entryZone); }
  // A game stays up until 2:00 AM PT the night after its day (PT), and never less than 2 hours past its scheduled end
  function hideAt(absStart, absEnd) {
    var local = AT.fromAbs(absStart, "PT").secs;
    var twoAmPT = absStart - local + 86400 + 7200;
    return Math.max(twoAmPT, absEnd + 7200);
  }
  function absEndOf(g) {
    var a = absStartOf(g), e = AT.parseTime(g.end); if (a === null || e === null) return a;
    var b = AT.toAbs(g.date, e, g.zone || S().entryZone); if (b <= a) b += 86400; return b;
  }
  function weekRange() { var st = AT.weekStart(nowAbs(), weekOffset); return [st, st + 7 * 86400]; }
  function weekGames() {
    var r = weekRange();
    return allGames().filter(function (g) { var a = absStartOf(g); return a !== null && a >= r[0] && a < r[1]; });
  }
  // The stored object to edit: your own game, or a copy of a master game kept in overrides
  function editable(id) {
    var loc = state.games.find(function (x) { return x.id === id; });
    if (loc) return loc;
    var m = masterGames().find(function (x) { return x.id === id; });
    if (!m) return null;
    if (!state.overrides[id]) {
      var c = clone(m); delete c.src; delete c.edited; delete c.id;
      state.overrides[id] = c;
    }
    return state.overrides[id];
  }
  // Rewrite a game's date/start/end into another zone (so edits happen in your zone)
  function toZone(g, z) {
    var st = AT.parseTime(g.start), en = AT.parseTime(g.end);
    if (st === null || !g.date) return;
    var from = g.zone || S().entryZone; if (from === z) { g.zone = z; return; }
    var a = AT.toAbs(g.date, st, from), b = en === null ? null : AT.toAbs(g.date, en, from);
    if (b !== null && b <= a) b += 86400;
    var da = AT.fromAbs(a, z);
    g.date = da.dateKey; g.start = AT.fmtTime(da.secs, { short: true });
    if (b !== null) g.end = AT.fmtTime(AT.fromAbs(b, z).secs, { short: true });
    g.zone = z;
  }
  /* The old -5/+5 buttons moved a game's on-air and end times (and the end of the game before it).
     Turn those edits into the tip-slide checkbox on the official window, so a slide is never counted twice. */
  function fixLegacySlides() {
    var m = state.master; if (!m || !Array.isArray(m.games) || state.legacySlidesFixed) return;
    var mz = m.zone || "ET";
    function ab(g, z) {
      var st = AT.parseTime(g.start), en = AT.parseTime(g.end); if (st === null || en === null || !g.date) return null;
      var a = AT.toAbs(g.date, st, z), b = AT.toAbs(g.date, en, z); if (b <= a) b += 86400; return [a, b];
    }
    m.games.forEach(function (mg) {
      var o = state.overrides[mg.id]; if (!o || o.hidden) return;
      var mo = ab(mg, mz), oo = ab(o, o.zone || mz); if (!mo || !oo) return;
      var d = oo[0] - mo[0];
      if (d === 0 || Math.abs(d) > 900 || d % 300 !== 0 || oo[1] - mo[1] !== d) return;
      o.date = mg.date; o.start = mg.start; o.end = mg.end; o.zone = mz;
      if (d > 0) o.tipSlide = true;
      m.games.forEach(function (pg) { // the game before it on the CW had its end moved too
        var po = state.overrides[pg.id]; if (!po || po.hidden) return;
        var pm = ab(pg, mz), pp = ab(po, po.zone || mz); if (!pm || !pp) return;
        if (Math.abs(pm[1] - mo[0]) < 1 && pp[1] - pm[1] === d && pp[0] === pm[0]) { po.date = pg.date; po.start = pg.start; po.end = pg.end; po.zone = mz; }
      });
    });
    state.legacySlidesFixed = true; save();
  }
  function loadMaster() {
    try {
      fetch("schedule.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (!j || !Array.isArray(j.games)) return;
        var changed = JSON.stringify(j) !== JSON.stringify(state.master);
        state.master = j;
        if (!state.legacySlidesFixed) { fixLegacySlides(); changed = true; }
        // tidy: forget edits to games that ended more than two weeks ago
        var cutoff = nowAbs() - 14 * 86400;
        Object.keys(state.overrides).forEach(function (id) {
          var g = j.games.find(function (x) { return x.id === id; });
          var a = g ? AT.toAbs(g.date, AT.parseTime(g.start) || 0, j.zone || "ET") : null;
          if (!g || a < cutoff) delete state.overrides[id];
        });
        save();
        if (changed && (state.tab === "rundown" || state.tab === "games")) render();
      }).catch(function () {});
    } catch (e) {}
  }

  /* ---------------- RUNDOWN ---------------- */
  if (!state.openCards || typeof state.openCards !== "object") state.openCards = {};
  var openCards = state.openCards;
  function renderRundown() {
    var s = S();
    var wkAll = weekGames();
    var streams = wkAll.filter(function (g) { return g.streaming; });
    var items = AT.rundown(wkAll.filter(function (g) { return !g.streaming; }), s);
    var wk = weekHeader();
    if (!items.length && !streams.length) { view.innerHTML = wk + '<div class="empty">No CW games this week' + (state.master ? '' : ' yet. The schedule downloads the first time you open the app with a connection') + '.<br><br><button class="btn" data-go="games">Add a game</button></div>'; return; }
    var now = nowAbs();
    // Handoffs keyed by the INCOMING game, so each game's card holds its own options
    var into = {};
    items.forEach(function (it) { if (it.handoff) into[it.next.id] = { from: it.game, ho: it.handoff }; });
    var nextId = null;
    for (var i = 0; i < items.length; i++) { var gg = items[i].game; if (gg.absStart + s.tipAfter > now) { nextId = gg.id; break; } }

    // Banner for the next slide call still ahead
    var nextCall = null;
    items.forEach(function (it) {
      var inc0 = into[it.game.id], c = it.game.tipSlide ? null : slideCall(it.game, inc0, s);
      if (c && c.at > now - 60 && (!nextCall || c.at < nextCall.c.at)) nextCall = { c: c, g: it.game, from: inc0.from };
    });
    var banner = nextCall ? '<div class="callbanner" data-call="' + nextCall.c.at + '" data-cid="' + esc(nextCall.g.id) + '" data-name="' + esc(shortName(nextCall.g.title)) + '">' +
      '<div class="lab">NEXT SLIDE CALL · ' + esc(nextCall.c.conf) + ' ' + Math.round(nextCall.c.lead / 60) + ' MIN NOTICE</div>' +
      '<div class="bt">' + esc(shortName(nextCall.g.title)) + '</div>' +
      '<div class="row" style="justify-content:space-between;align-items:baseline;margin-top:4px"><span>Notify conference, school & producers by <b class="t">' + tm(nextCall.c.at) + '</b></span><span class="cd big2"></span></div>' +
      '<div class="lab" style="margin-top:4px">If ' + esc(shortName(nextCall.from.title)) + ' won\'t be off CW by ' + tm(nextCall.from.absEnd - AT.termFor(nextCall.from, s)) + ', slide the tip 5 min.</div></div>' : '';
    var h = wk + banner + '<div class="row" style="justify-content:space-between;margin:2px 2px 0">' +
      '<span class="small muted">Times in <b class="r">' + s.displayZone + '</b> · tap a game to unfold</span>' +
      '<span class="row"><button class="btn sm ghost" data-fold="open">Unfold all</button><button class="btn sm ghost" data-fold="close">Fold</button></span></div>';
    var showAll = showFinished || weekOffset < 0;
    var gone = function (g) { return hideAt(g.absStart, g.absEnd) <= now; };
    var finished = items.filter(function (it) { return gone(it.game); }).length +
      streams.filter(function (g) { return gone({ absStart: absStartOf(g), absEnd: absEndOf(g) }); }).length;
    rundownNextEnd = null;
    items.forEach(function (it) { var t = hideAt(it.game.absStart, it.game.absEnd); if (t > now && (rundownNextEnd === null || t < rundownNextEnd)) rundownNextEnd = t; });
    if (finished && weekOffset >= 0) h += '<div style="margin:8px 2px 0"><button class="btn sm" data-showfin>' +
      (showFinished ? "Hide finished games" : "Show " + finished + " finished game" + (finished === 1 ? "" : "s") + " (earlier this week)") + '</button></div>';
    if (!showAll && finished === items.length + streams.length) h += '<div class="empty">All of this week\'s CW games are done.<br>Next week starts Monday at 12:00 PM ET. Tap › to look ahead.</div>';
    // Streaming-only games: full cards in time order, but never part of a CW handoff
    var shown = items.concat(streams.map(function (g) {
      return { stream: true, game: Object.assign({}, g, { absStart: absStartOf(g), absEnd: absEndOf(g) }) };
    })).sort(function (x, y) { return x.game.absStart - y.game.absStart; });
    var lastDay = null;
    shown.forEach(function (it) {
      if (!showAll && gone(it.game)) return; // day is over
      if (it.stream) {
        var sg0 = it.game, sd = disp(sg0.absStart), scov = !!state.covering[sg0.id];
        if (sd.dateKey !== lastDay) { h += '<div class="day">' + sd.dayLabel + '</div>'; lastDay = sd.dateKey; }
        var stip = (sg0.kind === "M" || sg0.kind === "W") ? sg0.absStart + s.tipAfter : null;
        h += '<div class="card stream"><div style="padding:12px 14px 0"><div class="hd"><div class="title">' + tmShort(sg0.absStart) + ' · ' + esc(sg0.title) +
          '<div><span class="streamtag">STREAMING · NOT ON CW</span>' + (scov ? ' <span class="covtag">COVERING</span>' : '') + '</div>' + scoreLine(sg0) +
          (sg0.note ? '<div class="note">' + esc(sg0.note) + '</div>' : '') + '</div>' +
          (stip !== null ? '<span class="tipbadge">TIP ' + tm(stip) + '</span>' : '') + '</div></div>' +
          '<div class="slidewrap boxrow"><label class="cbx slidebox"><input type="checkbox" data-cover="' + esc(sg0.id) + '"' + (scov ? ' checked' : '') + '> Covering</label></div>' +
          '<div class="foot"><span class="lab">Ends ' + tmShort(sg0.absEnd) + ' · streaming only, no CW handoff</span></div></div>';
        return;
      }
      var g = it.game, dd = disp(g.absStart), inc = into[g.id], isNext = g.id === nextId;
      if (dd.dateKey !== lastDay) { h += '<div class="day">' + dd.dayLabel + '</div>'; lastDay = dd.dateKey; }
      var key = "in:" + g.id;
      var open = openCards[key] !== undefined ? openCards[key] : isNext;
      var slid = g.tipSlide ? s.slideBy : 0;
      var tipAbs = g.kind === "O" ? null : g.absStart + s.tipAfter + slid;
      var head = '<div class="hd"><div class="title">' + tmShort(g.absStart + slid) + (slid ? ' <span class="was">(was ' + tmShort(g.absStart) + ')</span>' : '') + ' · ' + esc(g.title) + (isNext ? '<span class="nextbadge">NEXT</span>' : '') +
        '<div class="from">' + (inc ? 'after ' + esc(inc.from.title) + ' · ' + esc(AT.kindLabel(inc.from, s)) : 'Clean start · nothing ahead of it on the CW') + '</div>' +
        (g.note ? '<div class="note">' + esc(g.note) + '</div>' : '') +
        (slid ? '<div class="slidmark">✓ SLID +' + Math.round(slid / 60) + ' · on air ' + tmShort(g.absStart + slid) + ' · tip ' + tm(tipAbs) + '</div>'
          : ((function () { var c = slideCall(g, inc, s); return c ? callLine(c, g) : ''; })())) + '</div>' +
        (tipAbs !== null ? '<span class="tipbadge' + (slid ? ' slid' : '') + '">' + (slid ? 'SLID +' + Math.round(slid / 60) + '<br>' : '') + 'TIP ' + tm(tipAbs) + '</span>' : '');
      var sl = scoreLine(g);
      if (sl) head = head.replace('<div class="from">', sl + '<div class="from">');
      var cov = !!state.covering[g.id];
      head = head.replace('<div class="from">', (cov ? '<span class="covtag">COVERING</span>' : '') + '<div class="from">');
      var covBox = '<label class="cbx slidebox"><input type="checkbox" data-cover="' + esc(g.id) + '"' + (cov ? ' checked' : '') + '> Covering</label>';
      var slideBox = (g.kind === "M" || g.kind === "W") ? '<label class="cbx slidebox"><input type="checkbox" data-tipslide="' + esc(g.id) + '"' + (slid ? ' checked' : '') +
        '> Tip slid +' + Math.round(s.slideBy / 60) + ' min</label>' : '';
      // footer: how this game gets off the CW
      var foot = '<div class="foot"><span class="lab">Ends ' + tmShort(g.absEnd) + ' · off CW on time by </span><span class="t y">' + tm(it.offOnTime) + '</span>' +
        (it.slide ? '<span class="lab"> (+' + Math.round(it.slide / 60) + ' from next tip slide)</span>' : '') +
        '<span class="lab"> (' + esc(AT.kindLabel(g, s)) + ')</span><div class="lab" style="margin-top:2px">' +
        (it.next ? '➜ Hands off to ' + esc(it.next.title) + ' · see its card'
          : it.gapTo ? 'Next on CW: ' + esc(it.gapTo.title) + ' · ' + disp(it.gapTo.absStart).dayLabel + ' ' + tmShort(it.gapTo.absStart) + (it.gapTo.absStart - g.absEnd < 6 * 3600 ? ' (' + AT.fmtDur(it.gapTo.absStart - g.absEnd) + ' gap)' : '')
          : 'End of schedule') + '</div></div>';

      if (inc) {
        var ho = inc.ho, byKey = {};
        ho.tiers.forEach(function (t) { byKey[t.key] = t; });
        h += '<details class="card' + (isNext ? ' next' : '') + '" data-card="' + key + '"' + (open ? ' open' : '') + '><summary>' + head +
          '<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m6 9 6 6 6-6"/></svg></div>' +
          '<div class="small muted" style="margin-top:10px">' + esc(inc.from.title) + ' off CW by</div><div class="quick" style="margin-top:4px">' +
          q("1 · On time", byKey.ontime && tm(byKey.ontime.offBy), "g") +
          q("2 · Late start", byKey.short ? tm(byKey.short.offBy) : "—", "b") +
          q("3 · Runs long", byKey.long ? tm(byKey.long.offBy) : "—", "y") +
          '</div></summary><div class="tiers">';
        ho.tiers.forEach(function (t, k) {
          h += '<div class="tier ' + t.key + '"><div class="n">' + (k + 1) + '</div><div><div class="nm">' + t.name + '</div><div class="ln">';
          if (t.offBy != null) h += '<span><span class="lab">' + esc(shortName(inc.from.title)) + ' off CW by </span><span class="t y">' + tm(t.offBy) + '</span></span>';
          else if (t.after != null) h += '<span><span class="lab">' + esc(shortName(inc.from.title)) + ' off CW after </span><span class="t y">' + tm(t.after) + '</span></span>';
          h += '<span><span class="lab">This game on CW </span><span class="t g">' + (t.cwAt != null ? tm(t.cwAt) : esc(t.cwText)) + '</span></span>';
          if (t.latest != null) h += '<span><span class="lab">Start no later than </span><span class="t g">' + tm(t.latest) + '</span></span>';
          if (t.hard != null) h += '<span><span class="lab">HARD to break </span><span class="t b">' + tm(t.hard) + '</span></span>' +
            '<span><span class="lab">Back </span><span class="t">' + tm(t.back) + '</span> <span class="lab">(' + AT.fmtDur(t.cushion) + ' before tip)</span></span>';
          h += '</div><div class="wh">' + esc(t.what) + '</div></div></div>';
        });
        h += '</div><div class="slidewrap boxrow">' + slideBox + covBox + '</div>' + foot + '</details>';
      } else {
        h += '<div class="card' + (isNext ? ' next' : '') + '"><div style="padding:12px 14px 0">' + head + '</div></div>' +
          '<div class="slidewrap boxrow">' + slideBox + covBox + '</div>' + foot + '</div>';
      }
    });
    if (finished && weekOffset >= 0) h += '<div style="text-align:center;margin:14px 0"><button class="btn sm ghost" data-showfin>' +
      (showFinished ? "Hide finished games" : "Show " + finished + " finished game" + (finished === 1 ? "" : "s")) + '</button></div>';
    view.innerHTML = h;
  }
  /* Slide call: the latest time to tell the conference, school and producers about a 5-minute tip slide.
     Basketball games with a CW game ahead of them only. ACC: 20 min notice; everyone else: 40 (Breaks tab). */
  function slideCall(g, inc, s) {
    if (!inc || (g.kind !== "M" && g.kind !== "W")) return null;
    var acc = /^ACC\b/.test(g.title);
    var lead = acc ? s.accNotice : s.otherNotice;
    var ref = s.noticeFrom === "air" ? g.absStart : g.absStart + s.tipAfter;
    return { at: ref - lead, lead: lead, acc: acc, conf: acc ? "ACC" : (String(g.title).split(":")[0].replace(/\s*[MW]BB$/, "") || "Non-conf"), ref: ref };
  }
  function callLine(c, g) {
    return '<div class="call" data-call="' + c.at + '" data-cid="' + esc(g.id) + '" data-name="' + esc(shortName(g.title)) + '">' +
      '<span class="lab">SLIDE CALL by </span><span class="t">' + tm(c.at) + '</span>' +
      '<span class="lab"> · ' + esc(c.conf) + ' ' + Math.round(c.lead / 60) + ' min notice</span> <span class="cd"></span></div>';
  }
  function weekHeader() {
    var r = weekRange(), a = AT.fromAbs(r[0], "ET"), b = AT.fromAbs(r[1] - 1, "ET");
    var lab = weekOffset === 0 ? "THIS WEEK" : weekOffset === 1 ? "NEXT WEEK" : weekOffset === -1 ? "LAST WEEK" : (weekOffset > 0 ? "+" : "") + weekOffset + " WEEKS";
    return '<div class="week"><button class="btn sm" data-week="-1" aria-label="Previous week">‹</button>' +
      '<div style="flex:1;text-align:center"><div class="t" style="font-size:13px;letter-spacing:.08em">' + lab + '</div>' +
      '<div class="small muted">' + a.dayLabel + ' noon – ' + b.dayLabel + ' · flips Mon 12:00 PM ET</div></div>' +
      '<button class="btn sm" data-week="1" aria-label="Next week">›</button></div>' +
      (weekOffset !== 0 ? '<div style="text-align:center;margin:-2px 0 6px"><button class="btn sm ghost" data-week="0">Back to this week</button></div>' : '');
  }
  function agoText(t) {
    var m = Math.round((Date.now() - t) / 60000);
    return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " hr ago" : Math.round(m / 1440) + " days ago";
  }
  function shortName(t) { var x = String(t).split(":"); return (x.length > 1 ? x.slice(1).join(":") : t).trim(); }
  function q(lab, val, cls) { return '<div class="qcell"><div class="lab">' + lab + '</div><div class="t ' + cls + '">' + (val || "—") + '</div></div>'; }

  /* ---------------- TIME MATH ---------------- */
  function renderCalc() {
    var c = state.calc, s = S(), fwd = c.mode === "fwd";
    var presets = [
      ["Men's term", AT.fmtDur(s.menTerm)], ["Women's term", AT.fmtDur(s.womenTerm)],
      ["Pretip seg", AT.fmtDur(s.appPretip)], ["Pretip break", AT.fmtDur(s.pretipBreak)],
      ["Spot", ":30"], ["Spot", ":60"], ["Pod", "2:00"], ["Pod", "2:30"], ["Pod", "3:00"]
    ];
    var h = '<h2>COMMERCIAL CLOCK</h2><div class="panel">' +
      '<div class="seg" style="margin-bottom:10px"><button data-mode="fwd" class="' + (fwd ? "on" : "") + '">Start ➜ end times</button>' +
      '<button data-mode="back" class="' + (!fwd ? "on" : "") + '">Backtime to a hit</button></div>' +
      '<label class="f">' + (fwd ? "Start time of day" : "Hit time (must end at)") + '</label>' +
      '<div class="row"><input id="anchor" inputmode="text" autocomplete="off" placeholder="e.g. 2:13:30p" value="' + esc(c.anchor) + '">' +
      '<button class="btn" data-now="anchor">Now</button></div>' +
      '<h2 style="margin-top:14px">ELEMENTS · ' + (fwd ? "IN ORDER" : "IN AIR ORDER") + '</h2>' +
      '<div class="calcrow small muted" style="margin-bottom:2px"><span>What</span><span>Length</span><span style="text-align:right">' + (fwd ? "Ends at" : "Starts at") + '</span><span></span></div>';
    c.rows.forEach(function (r, i) {
      h += '<div class="calcrow"><input type="text" class="txt" data-row="' + i + '" data-f="label" value="' + esc(r.label) + '" placeholder="Label">' +
        '<input data-row="' + i + '" data-f="dur" inputmode="text" value="' + esc(r.dur) + '" placeholder="m:ss">' +
        '<span class="t" id="rt' + i + '">—</span><button class="x" data-del="' + i + '" aria-label="Remove">×</button></div>';
    });
    h += '<div class="chips">';
    presets.forEach(function (p) { h += '<button class="chip" data-preset="' + esc(p[1]) + '" data-label="' + esc(p[0]) + '">+ ' + esc(p[1]) + ' <span class="muted" style="font-family:system-ui">' + esc(p[0]) + '</span></button>'; });
    h += '</div><div class="row"><button class="btn sm" data-addrow>+ Blank row</button><button class="btn sm ghost" data-clearrows>Clear</button></div>' +
      '<div class="result"><div><div class="small muted" id="resLab"></div><div class="big" id="res">—</div></div>' +
      '<div style="text-align:right"><div class="small muted">Total length</div><div class="t" id="tot" style="font-size:18px">—</div></div></div></div>';

    var k = state.quick;
    h += '<h2>QUICK MATH</h2><div class="panel"><label class="f">Time ± length</label>' +
      '<div class="eq"><input id="qt" placeholder="7:05p" value="' + esc(k.t) + '"><button class="op" id="qop">' + (k.op === "-" ? "−" : "+") + '</button>' +
      '<input id="qd" placeholder="1:35" value="' + esc(k.d) + '"></div>' +
      '<div class="eqline t muted" id="qeq">time + length =</div><div class="result" style="justify-content:flex-end;padding-top:2px"><span class="big" id="qres">—</span></div></div>' +
      '<div class="panel"><label class="f">Time between two times</label>' +
      '<div class="grid2"><input id="qa" placeholder="From  2:58:25p" value="' + esc(k.a) + '"><input id="qb" placeholder="To  3:04:30p" value="' + esc(k.b) + '"></div>' +
      '<div class="eqline t muted" id="qnote">from → to =</div><div class="result" style="justify-content:flex-end;padding-top:2px"><span class="big" id="qdiff">—</span></div></div>' +
      '<div class="hint">Times: 2:15p · 2:15:30 PM · 14:15. Lengths: 1:35 · :60 · 95 (seconds) · 1:02:30.</div>';
    view.innerHTML = h;
    calcUpdate();
  }

  function calcUpdate() {
    var c = state.calc, fwd = c.mode === "fwd";
    var a = AT.parseTime(c.anchor);
    var anchorEl = document.getElementById("anchor");
    if (anchorEl) anchorEl.classList.toggle("bad", !!c.anchor && a === null);
    var total = 0, ok = true;
    var durs = c.rows.map(function (r) { var d = AT.parseDur(r.dur); if (d === null && r.dur) ok = false; return d || 0; });
    durs.forEach(function (d) { total += d; });
    c.rows.forEach(function (r, i) {
      var el = document.querySelector('input[data-row="' + i + '"][data-f="dur"]');
      if (el) el.classList.toggle("bad", !!r.dur && AT.parseDur(r.dur) === null);
    });
    var out = {};
    if (a !== null) {
      if (fwd) { var t = a; durs.forEach(function (d, i) { t += d; out[i] = t; }); }
      else { var t2 = a; for (var i = durs.length - 1; i >= 0; i--) { t2 -= durs[i]; out[i] = t2; } }
    }
    c.rows.forEach(function (r, i) { var el = document.getElementById("rt" + i); if (el) el.textContent = a !== null ? AT.fmtTime(out[i]) : "—"; });
    var res = document.getElementById("res"), lab = document.getElementById("resLab");
    if (res) {
      res.textContent = a === null ? "—" : AT.fmtTime(fwd ? a + total : a - total);
      lab.textContent = fwd ? "Everything ends at" : "Must start by";
      res.className = "big " + (fwd ? "g" : "y");
    }
    var tot = document.getElementById("tot"); if (tot) tot.textContent = ok ? AT.fmtDur(total) : "check lengths";

    var k = state.quick;
    var qt = AT.parseTime(k.t), qd = AT.parseDur(k.d);
    var opSym = k.op === "-" ? "−" : "+";
    setText("qeq", (qt !== null ? AT.fmtTime(qt) : "time") + "  " + opSym + "  " + (qd !== null ? AT.fmtDur(qd) : "length") + "  =");
    setText("qres", qt !== null && qd !== null ? AT.fmtTime(k.op === "-" ? qt - qd : qt + qd) : "—");
    mark("qt", k.t, qt); mark("qd", k.d, qd);
    var qa = AT.parseTime(k.a), qb = AT.parseTime(k.b);
    mark("qa", k.a, qa); mark("qb", k.b, qb);
    if (qa !== null && qb !== null) {
      var diff = qb - qa, wrap = diff < 0;
      if (wrap) diff += 86400;
      setText("qdiff", AT.fmtDur(diff));
      setText("qnote", AT.fmtTime(qa) + "  →  " + AT.fmtTime(qb) + "  =" + (wrap ? "  (past midnight)" : ""));
    } else { setText("qdiff", "—"); setText("qnote", (qa !== null ? AT.fmtTime(qa) : "from") + "  →  " + (qb !== null ? AT.fmtTime(qb) : "to") + "  ="); }
    save();
  }
  function setText(id, v) { var el = document.getElementById(id); if (el) el.textContent = v; }
  function mark(id, raw, parsed) { var el = document.getElementById(id); if (el) el.classList.toggle("bad", !!raw && parsed === null); }

  /* ---------------- SCHEDULE ---------------- */
  function sortedGames() {
    var z = S().entryZone;
    return weekGames().map(function (g) { var c = clone(g); toZone(c, z); return c; })
      .sort(function (x, y) { return absStartOf(x) - absStartOf(y); });
  }
  function renderGames() {
    var s = S();
    var h = weekHeader() + '<div class="row" style="justify-content:space-between;margin:4px 2px 4px">' +
      '<span class="small muted">Times in <b class="r">' + s.entryZone + '</b> (change under Breaks)</span>' +
      '<button class="btn sm red" data-addgame>+ Add game</button></div>';
    var sg = sortedGames(), z = s.entryZone;
    function absOf(g, f) { var t = AT.parseTime(g[f]); return t === null || !g.date ? null : AT.toAbs(g.date, t, z); }
    var nowG = nowAbs(), finG = 0, showAllG = showFinished || weekOffset < 0;
    sg.forEach(function (g, i) {
      if (!showAllG && hideAt(absStartOf(g), absEndOf(g)) <= nowG) { finG++; return; } // day is over
      var warn = "", nx = sg[i + 1];
      if (nx) {
        var a = absOf(g, "start"), b = absOf(g, "end"), c = absOf(nx, "start");
        if (a !== null && b !== null && c !== null) {
          if (b <= a) b += 86400;
          var gap = c - b;
          if (gap !== 0 && Math.abs(gap) <= 1800)
            warn = '<div class="small" style="color:var(--orange);margin-bottom:8px">⚠ Ends ' + esc(g.end) + ' but the next game starts ' + esc(nx.start) +
              (nx.date !== g.date ? ' on ' + esc(nx.date) : '') + '. They don\'t connect, so there are no handoff options. Make them match.</div>';
        }
      }
      var tag = (g.src === "local" ? '<span class="tag">ADDED BY YOU</span> ' : g.edited ? '<span class="tag">EDITED</span> ' : '') +
        (g.streaming ? '<span class="tag">STREAMING ONLY</span> ' : '') + (g.note ? '<div class="note" style="margin:-4px 0 8px">' + esc(g.note) + '</div>' : '');
      h += '<div class="panel game ' + esc(g.kind) + '" data-gid="' + g.id + '">' + warn + tag +
        '<input type="text" class="txt" data-g="title" value="' + esc(g.title) + '" placeholder="Game / program" style="margin-bottom:8px">' +
        '<div class="grid3"><div><label class="f">Date</label><input type="date" data-g="date" value="' + esc(g.date) + '" style="font-size:14px;padding:9px 6px"></div>' +
        '<div><label class="f">On air</label><input data-g="start" value="' + esc(g.start) + '"></div>' +
        '<div><label class="f">Ends</label><input data-g="end" value="' + esc(g.end) + '"></div></div>' +
        '<div class="grid3" style="margin-top:8px"><div><label class="f">Type</label><select data-g="kind">' +
        opt("M", "Men's", g.kind) + opt("W", "Women's", g.kind) + opt("O", "Other", g.kind) + '</select></div>' +
        '<div><label class="f">Term override</label><input data-g="term" value="' + esc(g.term || "") + '" placeholder="' + AT.fmtDur(AT.termFor(Object.assign({}, g, { term: null }), s)) + '"></div>' +
        '<div><label class="f">Tip slide</label>' + ((g.kind === "M" || g.kind === "W") ? '<label class="cbx" style="height:44px"><input type="checkbox" data-g="tipSlide"' + (g.tipSlide ? " checked" : "") + '> +' + Math.round(s.slideBy / 60) + ' min</label>' : '<div class="small muted" style="padding-top:12px">—</div>') + '</div></div>' +
        '<div class="row" style="justify-content:space-between;margin-top:10px"><span class="boxrow"><label class="cbx"><input type="checkbox" data-g="confirmed"' + (g.confirmed ? " checked" : "") + '> Confirmed off on time</label>' +
        '<label class="cbx"><input type="checkbox" data-cover="' + esc(g.id) + '"' + (state.covering[g.id] ? " checked" : "") + '> Covering</label></span>' +
        '<button class="btn sm ghost" data-delgame>Delete</button></div></div>';
    });
    if (!sg.length) h += '<div class="empty">No games this week.</div>';
    else if (finG === sg.length) h += '<div class="empty">All of this week\'s games are done.</div>';
    if (finG || (showFinished && weekOffset >= 0)) h += '<div style="text-align:center;margin:6px 0 10px"><button class="btn sm ghost" data-showfin>' +
      (showFinished ? "Hide finished games" : "Show " + finG + " finished game" + (finG === 1 ? "" : "s")) + '</button></div>';
    h += '<div class="row" style="gap:8px;margin-top:6px"><button class="btn sm ghost" data-undoweek>Undo my edits this week</button></div>' +
      '<div class="hint">Games come from the master schedule. Your edits, slides and added games stay on this phone and sit on top of it. “Tip slide” moves this game\'s tip and CW join times later; its on-air window and off time stay the same, and the game ahead of it gets the extra time. Master schedule updated ' + esc((state.master && state.master.updated) || "—") + '.</div>';
    view.innerHTML = h;
  }
  function opt(v, l, cur) { return '<option value="' + v + '"' + (v === cur ? " selected" : "") + '>' + l + '</option>'; }

  function slideGame(id, delta) {
    var z = S().entryZone, list = sortedGames();
    var g = list.find(function (x) { return x.id === id; });
    if (!g) return;
    var st = AT.parseTime(g.start), en = AT.parseTime(g.end);
    if (st === null) return;
    var abs = absStartOf(g);
    list.forEach(function (p) {
      if (p.id === g.id) return;
      var ps = absStartOf(p), pe = AT.parseTime(p.end);
      if (ps === null || pe === null) return;
      var pb = AT.toAbs(p.date, pe, z); if (pb <= ps) pb += 86400;
      if (Math.abs(pb - abs) < 1) { var e1 = editable(p.id); toZone(e1, z); e1.end = AT.fmtTime(pe + delta, { short: true }); }
    });
    var e = editable(id); toZone(e, z);
    var ns = st + delta;
    if (ns < 0) { e.date = shiftDate(g.date, -1); ns += 86400; } else if (ns >= 86400) { e.date = shiftDate(g.date, 1); ns -= 86400; }
    e.start = AT.fmtTime(ns, { short: true });
    if (en !== null) e.end = AT.fmtTime(en + delta, { short: true });
  }
  function shiftDate(d, n) { var p = d.split("-").map(Number); var x = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)); return x.toISOString().slice(0, 10); }

  /* ---------------- MY GAMES (games to rewatch for announcer notes) ---------------- */
  var showSent = false;
  function renderMine() {
    var s = S(), byId = {};
    allGames().forEach(function (g) { byId[g.id] = g; });
    var r = weekRange();
    var list = Object.keys(state.covering).map(function (id) {
      var g = byId[id]; if (!g) return null;
      var c = state.covering[id], a = absStartOf(g);
      return { g: g, c: c, a: a, thisWeek: a >= r[0] && a < r[1] };
    }).filter(Boolean).sort(function (x, y) { return x.a - y.a; });
    var todo = list.filter(function (x) { return !x.c.sent; });
    var sent = list.filter(function (x) { return x.c.sent && (x.thisWeek || showSent); });
    var sentOlder = list.filter(function (x) { return x.c.sent && !x.thisWeek; }).length;
    var h = '<h2>MY GAMES · TO REWATCH</h2>';
    if (!list.length) h += '<div class="empty">No games checked yet.<br><br>Tick <b>Covering</b> on a game in the Rundown (tap it to unfold) or on the Schedule tab, and it shows up here.<br><br><button class="btn" data-go="rundown">Go to Rundown</button></div>';
    var card = function (x) {
      var g = x.g, c = x.c, d = AT.fromAbs(x.a, s.displayZone);
      return '<div class="panel mine' + (c.sent ? ' sent' : '') + '" data-mine="' + esc(g.id) + '">' +
        '<div class="row" style="justify-content:space-between;align-items:flex-start"><div><div class="t small muted">' + d.dayLabel + ' · ' + AT.fmtTime(d.secs, { short: true }) + ' ' + s.displayZone + '</div>' +
        '<div style="font-weight:700;font-size:15.5px;margin-top:2px">' + esc(g.title) + '</div></div>' +
        '<button class="x" data-uncover="' + esc(g.id) + '" aria-label="Remove from My Games">×</button></div>' +
        scoreLine(g) +
        '<div class="boxrow" style="margin-top:10px">' +
        '<label class="cbx"><input type="checkbox" data-mf="rewatched"' + (c.rewatched ? ' checked' : '') + '> Rewatched</label>' +
        '<label class="cbx"><input type="checkbox" data-mf="sent"' + (c.sent ? ' checked' : '') + '> Notes sent</label></div>' +
        '</div>';
    };
    if (todo.length) { h += '<div class="small muted" style="margin:0 4px 8px">' + todo.length + ' to do</div>'; todo.forEach(function (x) { h += card(x); }); }
    else if (list.length) h += '<div class="empty" style="padding:20px">All caught up. Notes are sent for every game you covered.</div>';
    if (sent.length) { h += '<h2>SENT</h2>'; sent.forEach(function (x) { h += card(x); }); }
    if (sentOlder) h += '<div style="text-align:center;margin:10px 0"><button class="btn sm ghost" data-showsent>' + (showSent ? 'Hide older sent games' : 'Show ' + sentOlder + ' older sent game' + (sentOlder === 1 ? '' : 's')) + '</button></div>';
    view.innerHTML = h;
  }

  /* ---------------- BREAKS / SETTINGS ---------------- */
  function renderSettings() {
    var s = S();
    var f = function (key, label) { return '<div><label class="f">' + label + '</label><input data-s="' + key + '" value="' + AT.fmtDur(s[key]) + '"></div>'; };
    var z = function (key) { return '<select data-z="' + key + '">' + ["ET", "CT", "MT", "PT"].map(function (x) { return opt(x, x, s[key]); }).join("") + '</select>'; };
    var hold = s.tipAfter - s.minBeforeTip - s.pretipBreak, join = s.appPretip + s.pretipBreak;
    view.innerHTML =
      '<h2>TIME ZONES</h2><div class="panel grid2"><div><label class="f">Add / edit games in</label>' + z("entryZone") + '</div>' +
      '<div><label class="f">Show times in</label>' + z("displayZone") + '</div></div>' +
      '<h2>TERMINAL BREAKS</h2><div class="panel grid3">' + f("menTerm", "Men's") + f("womenTerm", "Women's") + f("otherTerm", "Other") + '</div>' +
      '<h2>PRETIP</h2><div class="panel grid2">' + f("appPretip", "Pretip segment") + f("pretipBreak", "Pretip break") +
      f("tipAfter", "Tip after on-air") + f("minBeforeTip", "Min game before tip") + f("minSegment", "Min late-start segment") + '</div>' +
      '<h2>HOW THE MATH WORKS</h2><div class="panel small" style="line-height:1.6">' +
      '<div><b>S</b> = next game\'s on-air time · <b>T</b> = ending game\'s terminal (' + AT.fmtDur(s.menTerm) + ' men / ' + AT.fmtDur(s.womenTerm) + ' women)</div>' +
      '<div style="margin-top:8px"><span class="t">TIP</span> = S + ' + AT.fmtDur(s.tipAfter) + '</div>' +
      '<div><span class="t g">1 ON TIME</span> off CW by S − T → CW has it at S</div>' +
      '<div><span class="t b">2 LATE START</span> no app open; starts late on CW when terminal ends. Crew HARD to break at S + ' + AT.fmtDur(hold) + ' (tip − ' + AT.fmtDur(s.minBeforeTip) + ' − ' + AT.fmtDur(s.pretipBreak) + '). Needs ' + AT.fmtDur(s.minSegment) + ' of segment, so start by S + ' + AT.fmtDur(hold - s.minSegment) + '; off CW by that − T</div>' +
      '<div><span class="t y">3 LONG</span> CW joins out of pretip break at S + ' + AT.fmtDur(join) + '; off CW by that − T</div>' +
      '<div><span class="t" style="color:var(--orange)">4 VERY LONG</span> off after tier 3 → CW joins at first in-game break</div>' +
      '<div class="muted" style="margin-top:8px">Clock math is plain seconds: 2:15:00 PM = 51,300 s past midnight. Subtract 95 s (1:35) → 51,205 s = 2:13:25 PM. Past midnight wraps around.</div></div>' +
      '<div class="row"><button class="btn sm ghost" data-resetbreaks>Reset breaks to defaults</button></div>' +
      '<h2>SLIDE NOTICE</h2><div class="panel"><div class="grid3">' + f("accNotice", "ACC notice") + f("otherNotice", "Others notice") +
      '<div><label class="f">Count back from</label><select data-nf>' + opt("tip", "Tip", s.noticeFrom) + opt("air", "On-air", s.noticeFrom) + '</select></div></div>' +
      '<div class="small muted" style="margin-top:8px">Slide call = scheduled ' + (s.noticeFrom === "air" ? "on-air" : "tip") + ' − notice. Shown on every basketball game that follows another CW game. The app beeps and flashes 10 min before each call and again at the call while it\'s open.</div>' +
      '<div class="row" style="margin-top:10px"><button class="btn sm" data-alerts>' + (alertsOn() ? "✓ Alerts on · test" : "Turn on alerts") + '</button></div></div>' +
      '<h2>SCORES</h2><div class="panel small">' + (scoreStatus.ok === null ? "Scores come from ESPN's scoreboard feed. They load when a game is on or has finished."
        : scoreStatus.ok ? "✓ Connected to ESPN scores, updated " + agoText(scoreStatus.at) + "."
        : "Couldn't reach ESPN scores (" + esc(scoreStatus.err) + "). Saved finals still show.") +
      '<div class="row" style="margin-top:10px"><button class="btn sm" data-scores>Refresh scores now</button></div></div>' +
      '<h2>CLOCK</h2><div class="panel small"><div id="syncStatus"></div>' +
      '<div class="row" style="margin-top:10px"><button class="btn sm" data-sync>Sync clock now</button></div></div>' +
      '<h2>OFFLINE</h2><div class="panel small" id="offlineStatus">Checking…</div>';
    var si = state.syncInfo;
    setText("syncStatus", si
      ? "✓ Synced to internet time ±" + (si.err / 1000).toFixed(2) + "s, " + agoText(si.at) + ". Your phone's clock was " +
        (Math.abs(clockOffset) < 50 ? "right on time." : (Math.abs(clockOffset) / 1000).toFixed(2) + "s " + (clockOffset > 0 ? "slow" : "fast") + "; the app corrects for it, offline too.")
      : "Not synced yet. It syncs on its own whenever you have a connection.");
    if ("serviceWorker" in navigator && navigator.serviceWorker.controller) setText("offlineStatus", "✓ Saved on this phone. Works with no signal: Rundown, Time Math, Schedule and Breaks all run offline.");
    else setText("offlineStatus", "Not saved for offline yet. Open the app once from your home screen with a connection, then it works with no signal.");
  }

  /* ---------------- ROUTER + EVENTS ---------------- */
  function render() {
    document.querySelectorAll("#tabs button").forEach(function (b) { b.classList.toggle("on", b.dataset.tab === state.tab); });
    document.getElementById("zonePill").textContent = S().displayZone;
    ({ rundown: renderRundown, calc: renderCalc, games: renderGames, mine: renderMine, settings: renderSettings })[state.tab]();
  }
  function go(tab) { state.tab = tab; save(); render(); view.scrollTop = 0; }

  document.getElementById("tabs").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-tab]"); if (b) go(b.dataset.tab);
  });

  view.addEventListener("toggle", function (e) {
    var d = e.target; if (d.dataset && d.dataset.card) { openCards[d.dataset.card] = d.open; save(); }
  }, true);

  view.addEventListener("click", function (e) {
    var t = e.target.closest("button,[data-go]"); if (!t) return;
    var ds = t.dataset, c = state.calc;
    if (ds.go) return go(ds.go);
    if (ds.uncover) {
      delete state.covering[ds.uncover]; save(); return renderMine();
    }
    if ("showsent" in ds) { showSent = !showSent; return renderMine(); }
    if ("showfin" in ds) { showFinished = !showFinished; return render(); }
    if (ds.week !== undefined) { weekOffset = ds.week === "0" ? 0 : weekOffset + (+ds.week); return render(); }
    if (ds.fold) { document.querySelectorAll("details.card").forEach(function (d) { d.open = ds.fold === "open"; openCards[d.dataset.card] = d.open; }); save(); return; }
    if (ds.mode) { c.mode = ds.mode; save(); return renderCalc(); }
    if (ds.now) { c.anchor = AT.fmtTime(nowSecsDisplay()); save(); return renderCalc(); }
    if (ds.preset) { c.rows.push({ label: ds.label, dur: ds.preset }); save(); return renderCalc(); }
    if ("addrow" in ds) { c.rows.push({ label: "", dur: "" }); save(); renderCalc(); var ins = document.querySelectorAll('input[data-f="label"]'); if (ins.length) ins[ins.length - 1].focus(); return; }
    if ("clearrows" in ds) { c.rows = []; save(); return renderCalc(); }
    if (ds.del !== undefined) { c.rows.splice(+ds.del, 1); save(); return renderCalc(); }
    if (t.id === "qop") { state.quick.op = state.quick.op === "-" ? "+" : "-"; t.textContent = state.quick.op === "-" ? "−" : "+"; return calcUpdate(); }

    var card = t.closest("[data-gid]"), gid = card && card.dataset.gid;
    if ("addgame" in ds) {
      var sg = sortedGames(), last = sg[sg.length - 1];
      var st = last ? AT.parseTime(last.end) : 12 * 3600;
      var dflt = AT.fromAbs(weekRange()[0] + 86400 * 4, S().entryZone).dateKey;
      state.games.push({ id: uid(), zone: S().entryZone, date: last ? last.date : dflt, start: AT.fmtTime(st, { short: true }),
        end: AT.fmtTime(st + 7200, { short: true }), title: "", kind: "M" });
      save(); renderGames(); view.scrollTop = view.scrollHeight; return;
    }
    if (ds.slide && gid) { slideGame(gid, +ds.slide); save(); return renderGames(); }
    if ("delgame" in ds && gid) {
      if (armed(t, "Tap to remove")) {
        if (state.games.some(function (g) { return g.id === gid; })) state.games = state.games.filter(function (g) { return g.id !== gid; });
        else state.overrides[gid] = { hidden: true };
        save(); renderGames();
      }
      return;
    }
    if ("undoweek" in ds) {
      if (armed(t, "Tap again to undo this week's edits")) {
        var r = weekRange();
        (state.master && state.master.games || []).forEach(function (g) {
          var a = AT.toAbs(g.date, AT.parseTime(g.start) || 0, state.master.zone || "ET");
          if (a >= r[0] && a < r[1]) delete state.overrides[g.id];
        });
        save(); renderGames();
      }
      return;
    }
    if ("alerts" in ds) { enableAlerts(true); setTimeout(renderSettings, 400); return; }
    if ("scores" in ds) { t.textContent = "Refreshing…"; refreshScores(true).then(function () { renderSettings(); }); return; }
    if ("sync" in ds) { t.textContent = "Syncing…"; syncClock(true).then(function () { renderSettings(); }); return; }
    if ("resetbreaks" in ds) { var z1 = state.settings.entryZone, z2 = state.settings.displayZone; state.settings = Object.assign(defaults().settings, { entryZone: z1, displayZone: z2 }); save(); return renderSettings(); }
  });

  view.addEventListener("input", function (e) {
    var el = e.target, c = state.calc;
    if (el.id === "anchor") { c.anchor = el.value; return calcUpdate(); }
    if (el.dataset.row !== undefined) { c.rows[+el.dataset.row][el.dataset.f] = el.value; return calcUpdate(); }
    if (/^q[tdab]$/.test(el.id)) { state.quick[el.id.slice(1)] = el.value; return calcUpdate(); }
  });

  view.addEventListener("change", function (e) {
    var el = e.target;
    var card = el.closest("[data-gid]");
    if (card && el.dataset.g) {
      var g = editable(card.dataset.gid); if (!g) return;
      var f = el.dataset.g;
      if (f === "start" || f === "end" || f === "date") toZone(g, S().entryZone);
      if (f === "confirmed") g.confirmed = el.checked;
      else if (f === "tipSlide") g.tipSlide = el.checked;
      else if (f === "start" || f === "end") {
        var p = AT.parseTime(el.value);
        if (p === null) { el.classList.add("bad"); return; }
        g[f] = AT.fmtTime(p, { short: true }); el.value = g[f]; el.classList.remove("bad");
      } else if (f === "term") {
        var d = AT.parseDur(el.value);
        if (el.value && d === null) { el.classList.add("bad"); return; }
        g.term = el.value ? AT.fmtDur(d) : ""; el.value = g.term; el.classList.remove("bad");
      } else g[f] = el.value;
      save();
      if (f === "kind" || f === "start" || f === "end" || f === "date") renderGames();
      return;
    }
    if (el.dataset.s) {
      var v = AT.parseDur(el.value);
      if (v === null || v < 0) { el.classList.add("bad"); return; }
      state.settings[el.dataset.s] = v; save(); return renderSettings();
    }
    if (el.dataset.cover) {
      var cid = el.dataset.cover;
      if (el.checked) state.covering[cid] = state.covering[cid] || { rewatched: false, sent: false };
      else delete state.covering[cid];
      save(); var yy = view.scrollTop; render(); view.scrollTop = yy; return;
    }
    var mc = el.closest("[data-mine]");
    if (mc && el.dataset.mf) {
      var rec = state.covering[mc.dataset.mine]; if (!rec) return;
      rec[el.dataset.mf] = el.type === "checkbox" ? el.checked : el.value; save();
      if (el.dataset.mf === "sent") { var y2 = view.scrollTop; renderMine(); view.scrollTop = y2; }
      return;
    }
    if (el.dataset.tipslide) { var gt = editable(el.dataset.tipslide); if (gt) { gt.tipSlide = el.checked; save(); var y = view.scrollTop; renderRundown(); view.scrollTop = y; } return; }
    if (el.dataset.nf !== undefined) { state.settings.noticeFrom = el.value; save(); return renderSettings(); }
    if (el.dataset.z) { state.settings[el.dataset.z] = el.value; save(); render(); }
  });

  // Live clock
  // Live clock, redrawn right at the top of each (corrected) second
  function tick() {
    document.getElementById("clock").textContent = AT.fmtTime(nowSecsDisplay());
    updateCalls();
    setTimeout(tick, 1000 - (((nowMs() % 1000) + 1000) % 1000) + 2);
  }
  /* Slide-call countdowns and alerts */
  if (!state.alerted || typeof state.alerted !== "object") state.alerted = {};
  var audioCtx = null;
  function alertsOn() { return !!state.alertsOn; }
  function enableAlerts(test) {
    state.alertsOn = true; save();
    try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume && audioCtx.resume(); } catch (e) {}
    try { if (window.Notification && Notification.permission === "default") Notification.requestPermission(); } catch (e) {}
    if (test) fireAlert("Alerts are on", "You'll get a beep and a banner 10 min before each slide call, and at the call.", false);
  }
  // Browsers only allow sound after a tap: unlock on the first tap anywhere
  document.addEventListener("touchend", function () { if (alertsOn() && !audioCtx) enableAlerts(false); }, { once: true });
  document.addEventListener("click", function () { if (alertsOn() && !audioCtx) enableAlerts(false); }, { once: true });
  function beep(times) {
    if (!audioCtx) return;
    try {
      for (var i = 0; i < times; i++) {
        var o = audioCtx.createOscillator(), gn = audioCtx.createGain(), t = audioCtx.currentTime + i * 0.35;
        o.frequency.value = 880; o.connect(gn); gn.connect(audioCtx.destination);
        gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(0.4, t + 0.02); gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
        o.start(t); o.stop(t + 0.3);
      }
    } catch (e) {}
  }
  function fireAlert(title, body, urgent) {
    beep(urgent ? 3 : 2);
    try { navigator.vibrate && navigator.vibrate(urgent ? [300, 150, 300, 150, 300] : [300, 150, 300]); } catch (e) {}
    try {
      if (window.Notification && Notification.permission === "granted" && navigator.serviceWorker && navigator.serviceWorker.controller)
        navigator.serviceWorker.ready.then(function (r) { r.showNotification(title, { body: body, tag: title, icon: "icons/icon-192.png" }); });
    } catch (e) {}
    var t = document.getElementById("toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.appendChild(t); t.addEventListener("click", function () { t.className = ""; }); }
    t.innerHTML = '<b>' + esc(title) + '</b><div>' + esc(body) + '</div><div class="small" style="opacity:.7;margin-top:4px">Tap to dismiss</div>';
    t.className = "show" + (urgent ? " urgent" : "");
    clearTimeout(t._h); t._h = setTimeout(function () { t.className = ""; }, urgent ? 60000 : 20000);
  }
  function updateCalls() {
    var now = nowAbs();
    if (state.tab === "rundown" && !showFinished && rundownNextEnd !== null && now >= rundownNextEnd) {
      var y = view.scrollTop; renderRundown(); view.scrollTop = y;
    }
    document.querySelectorAll("[data-call]").forEach(function (el) {
      var at = +el.dataset.call, left = at - now, cd = el.querySelector(".cd");
      var st = left < 0 ? "passed" : left <= 600 ? "red" : left <= 1800 ? "amber" : "";
      el.classList.toggle("passed", st === "passed"); el.classList.toggle("red", st === "red"); el.classList.toggle("amber", st === "amber");
      if (cd) cd.textContent = left < 0 ? "PASSED" : left < 6 * 3600 ? "in " + AT.fmtDur(left) : "";
    });
    // fire once per call at 10:00 left and at the call (any game this week, folded or not)
    if (!alertsOn()) return;
    var s = S();
    var items = AT.rundown(weekGames().filter(function (g) { return !g.streaming; }), s);
    items.forEach(function (it) {
      if (!it.handoff) return;
      var g = it.next, c = g.tipSlide ? null : slideCall(g, { from: it.game }, s); if (!c) return;
      var left = c.at - now, name = shortName(g.title);
      if (left <= 600 && left > 540 && !state.alerted[g.id + ":10"]) {
        state.alerted[g.id + ":10"] = 1; save();
        fireAlert("Slide call in 10 min: " + name, "Notify " + c.conf + ", school & producers by " + tm(c.at) + " if " + shortName(it.game.title) + " is running long.", false);
      }
      if (left <= 0 && left > -60 && !state.alerted[g.id + ":0"]) {
        state.alerted[g.id + ":0"] = 1; save();
        fireAlert("SLIDE CALL NOW: " + name, "Last chance to give " + c.conf + " " + Math.round(c.lead / 60) + " min notice of a 5-min tip slide.", true);
      }
    });
  }
  tick();

  /* Clock sync. Each request to the app's own server returns a Date header (whole seconds,
     from NTP-synced servers). Request i bounds the offset: serverSecond - tReceived <= offset
     <= serverSecond + 1000 - tSent. Staggering requests across the second and intersecting
     the bounds narrows it to about one round trip, usually a few hundredths of a second. */
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  var syncing = false;
  async function syncClock(force) {
    if (syncing || !navigator.onLine) return;
    var last = state.syncInfo && state.syncInfo.at;
    if (!force && last && Date.now() - last < 10 * 60000) return;
    syncing = true;
    try {
      var lo = -Infinity, hi = Infinity, n = 0;
      for (var i = 0; i < 10; i++) {
        if (i) await sleep(97 + Math.random() * 40);
        var t0 = Date.now(), r;
        try { r = await fetch("manifest.webmanifest?__time=" + t0 + "-" + i, { method: "HEAD", cache: "no-store" }); } catch (e) { continue; }
        var t1 = Date.now();
        var d = r.headers.get("date"), S = d ? Date.parse(d) : NaN;
        if (isNaN(S) || t1 - t0 > 2000) continue;
        lo = Math.max(lo, S - t1); hi = Math.min(hi, S + 1000 - t0); n++;
      }
      if (n >= 3 && lo <= hi) {
        clockOffset = Math.round((lo + hi) / 2);
        state.clockOffset = clockOffset;
        state.syncInfo = { at: Date.now(), err: Math.round((hi - lo) / 2), n: n };
        save();
        if (state.tab === "settings") renderSettings();
      }
    } finally { syncing = false; }
  }
  /* ---------------- SCORES (ESPN's public scoreboard feed) ----------------
     The same JSON feed ESPN's own apps use; no key. Undocumented, so it can change without notice.
     Each game is found by date + team name. Finals are saved on the phone; live games refresh
     every 30 s while the app is open. */
  if (!state.scores || typeof state.scores !== "object") state.scores = {};
  var scoreStatus = { ok: null, at: null, err: "" };
  function leagueFor(g) {
    var t = String(g.title || "");
    if (/countdown/i.test(t)) return null;
    if (/^NASCAR/.test(t)) return /qualifying/i.test(t) ? null : "racing/nascar-secondary"; // O'Reilly Auto Parts Series
    if (/\bWBB\b/.test(t) || (g.kind === "W" && /basketball|WBB/i.test(t))) return "basketball/womens-college-basketball";
    if (g.kind === "W") return "basketball/womens-college-basketball";
    if (g.kind === "M") return "basketball/mens-college-basketball";
    if (/football|bowl/i.test(t) && /( @ | vs\.? )/.test(t)) return "football/college-football";
    return null;
  }
  function teamsOf(g) {
    var t = String(g.title || ""); t = t.slice(t.lastIndexOf(":") + 1);
    var p = t.split(/\s+(?:@|vs\.?)\s+/i);
    return p.length === 2 ? p.map(function (x) { return x.replace(/^#\d+\s*/, "").replace(/\(streaming\)/i, "").trim(); }) : null;
  }
  function nameKeys(n) {
    var base = String(n || "").toLowerCase().replace(/[‘’'`]/g, "").replace(/&/g, "and");
    var a = base.replace(/\bst\.?(?=\s|$)/g, "state"), b = base.replace(/\bstate\b/g, "st");
    return [base, a, b].map(function (x) { return x.replace(/[^a-z0-9]/g, ""); });
  }
  function teamMatches(ours, c) {
    var mine = nameKeys(ours), team = c.team || {};
    var theirs = [].concat(nameKeys(team.location), nameKeys(team.shortDisplayName), nameKeys(team.displayName), nameKeys(team.name && team.location ? team.location : ""));
    return mine.some(function (k) { return k && theirs.indexOf(k) >= 0; });
  }
  var boardCache = {};
  function fetchBoard(league, ymd) {
    var key = league + "|" + ymd, c = boardCache[key];
    if (c && Date.now() - c.t < 25000) return c.p;
    var url = "https://site.api.espn.com/apis/site/v2/sports/" + league + "/scoreboard?dates=" + ymd + "&limit=500" +
      (league.indexOf("football") >= 0 ? "&groups=80" : league.indexOf("racing") >= 0 ? "" : "&groups=50");
    var p = fetch(url, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { return j.events || []; });
    boardCache[key] = { t: Date.now(), p: p };
    p.catch(function () { delete boardCache[key]; });
    return p;
  }
  function etDays(g) {
    var a = absStartOf(g), d = AT.fromAbs(a, "ET"), out = [d.dateKey.replace(/-/g, "")];
    if (d.secs < 5 * 3600) out.push(AT.fromAbs(a - 86400, "ET").dateKey.replace(/-/g, ""));
    return out;
  }
  function pickEvent(g, events) {
    if (/^racing/.test(leagueFor(g))) return events[0] || null; // one O'Reilly race per date
    var tm = teamsOf(g); if (!tm) return null;
    var best = null, bestScore = 0;
    events.forEach(function (ev) {
      var comp = (ev.competitions || [])[0]; if (!comp) return;
      var cs = comp.competitors || [], sc = 0;
      tm.forEach(function (ours) { if (cs.some(function (c) { return teamMatches(ours, c); })) sc++; });
      if (sc > bestScore) { bestScore = sc; best = ev; }
    });
    return best; // a team plays once a day, so one matching team is enough
  }
  function toScore(ev) {
    var comp = ev.competitions[0], st = (comp.status || ev.status || {}), ty = st.type || {};
    if (!comp.competitors || /racing/.test((ev.links || [{}])[0].href || "") || ev.name && /NASCAR/i.test(ev.name)) {
      // race: winner (or current leader) from the finishing order, when ESPN lists it
      var es = ev.status || st, et = es.type || ty, field = [];
      (ev.competitions || []).forEach(function (c) { if (c.competitors && c.competitors.length > field.length) field = c.competitors; });
      var lead = field.find(function (c) { return c.winner; }) || field.slice().sort(function (a, b) { return (a.order || 99) - (b.order || 99); })[0];
      var nm = lead ? ((lead.athlete || {}).displayName || (lead.athlete || {}).shortName || "") : "";
      return { race: true, eid: ev.id, st: et.state || "pre", det: et.shortDetail || et.detail || "", lead: nm,
        num: lead && lead.vehicle ? lead.vehicle.number || "" : "", t: Date.now() };
    }
    var side = function (ha) {
      var c = (comp.competitors || []).find(function (x) { return x.homeAway === ha; }) || {};
      return { ab: (c.team || {}).abbreviation || "", sc: c.score != null ? String(c.score) : "" };
    };
    return { eid: ev.id, st: ty.state || "pre", det: ty.shortDetail || ty.detail || "", clk: st.displayClock || "", per: st.period || 0,
      a: side("away"), h: side("home"), t: Date.now() };
  }
  function scoreTargets() {
    var now = nowAbs(), r = weekRange(), live = [], once = [];
    allGames().forEach(function (g) {
      var lg = leagueFor(g); if (!lg) return;
      var a = absStartOf(g), e = absEndOf(g); if (a === null) return;
      var sv = state.scores[g.id];
      if (sv && sv.st === "post" && !(sv.race && !sv.lead && Date.now() - sv.t > 30 * 60000)) return; // final already saved
      var noMatchRecently = sv && sv.st === "nomatch" && Date.now() - sv.t < 6 * 3600000;
      if (now >= a - 600 && now <= e + 4 * 3600) live.push(g);
      else if (!noMatchRecently && now > e && (state.covering[g.id] || (a >= r[0] - 7 * 86400 && a < r[1]))) once.push(g); // finished, no final yet
    });
    return { live: live, once: once };
  }
  var scoresBusy = false, lastOnce = 0;
  async function refreshScores(force) {
    if (scoresBusy || !navigator.onLine) return;
    var tg = scoreTargets(), list = tg.live.slice();
    if (force || Date.now() - lastOnce > 10 * 60000) { list = list.concat(tg.once); lastOnce = Date.now(); }
    if (!list.length) return;
    scoresBusy = true;
    var changed = false;
    try {
      for (var i = 0; i < list.length; i++) {
        var g = list[i], lg = leagueFor(g), days = etDays(g), ev = null;
        for (var k = 0; k < days.length && !ev; k++) ev = pickEvent(g, await fetchBoard(lg, days[k]));
        if (!ev) { if (!(state.scores[g.id] && state.scores[g.id].st)) state.scores[g.id] = { st: "nomatch", t: Date.now() }; continue; }
        var sNew = toScore(ev), old = state.scores[g.id];
        if (!old || JSON.stringify(Object.assign({}, old, { t: 0 })) !== JSON.stringify(Object.assign({}, sNew, { t: 0 }))) changed = true;
        state.scores[g.id] = sNew;
      }
      scoreStatus = { ok: true, at: Date.now(), err: "" };
    } catch (e) {
      scoreStatus = { ok: false, at: Date.now(), err: String(e && e.message || e) };
    } finally { scoresBusy = false; }
    save();
    if (changed && (state.tab === "rundown" || state.tab === "mine")) { var y = view.scrollTop; render(); view.scrollTop = y; }
    if (state.tab === "settings") renderSettings();
  }
  function scoreLine(g) {
    var v = state.scores[g.id]; if (!v || v.st === "pre" || v.st === "nomatch") return "";
    if (v.race) {
      if (v.st === "post") return '<div class="score final"><span class="pill">FINAL</span> ' + (v.lead ? 'Winner: ' + esc(v.lead) + (v.num ? ' (#' + esc(v.num) + ')' : '') : '<span class="lab">Results not posted yet</span>') + '</div>';
      return '<div class="score live"><span class="pill">LIVE</span> ' + (v.lead ? 'Leader: ' + esc(v.lead) + (v.num ? ' (#' + esc(v.num) + ')' : '') + ' ' : '') + '<span class="lab">· ' + esc(v.det) + '</span></div>';
    }
    if (!v.a) return "";
    var txt = esc(v.a.ab) + " " + esc(v.a.sc) + " – " + esc(v.h.ab) + " " + esc(v.h.sc);
    if (v.st === "post") return '<div class="score final"><span class="pill">FINAL</span> ' + txt + (/OT/.test(v.det) ? ' <span class="lab">' + esc(v.det.replace(/^Final\/?/, "")) + '</span>' : '') + '</div>';
    var age = Math.round((Date.now() - v.t) / 1000);
    return '<div class="score live"><span class="pill">LIVE</span> ' + txt + ' <span class="lab">· ' + esc(v.det) + (age > 90 ? ' · ' + Math.round(age / 60) + ' min ago' : '') + '</span></div>';
  }
  // poll: 30 s while a game is in its window and the app is on screen; otherwise check every few minutes
  setTimeout(function () { refreshScores(true); }, 2500);
  setInterval(function () {
    if (document.hidden) return;
    var tg = scoreTargets();
    if (tg.live.length) refreshScores(false);
  }, 30000);
  setInterval(function () { if (!document.hidden) refreshScores(false); }, 5 * 60000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refreshScores(false); });
  window.addEventListener("online", function () { refreshScores(true); });

  setTimeout(function () { syncClock(false); }, 1500);
  window.addEventListener("online", function () { syncClock(false); });
  setInterval(function () { syncClock(false); }, 15 * 60000);

  /* iPhone home-screen apps can report a viewport shorter than the screen (by about the status bar),
     leaving a strip under the tab bar. Don't resize anything (that can push the bar off screen):
     color the strip like the tab bar and drop the bar's own bottom padding, so it reads as one flush bar. */
  function fitScreen() {
    var standalone = window.navigator.standalone === true ||
      (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
    var portrait = window.innerHeight >= window.innerWidth;
    var full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    var gap = full - window.innerHeight;
    document.documentElement.classList.toggle("shortvp", standalone && gap > 1 && gap < 120);
  }
  fitScreen();
  window.addEventListener("resize", fitScreen);
  window.addEventListener("orientationchange", function () { setTimeout(fitScreen, 300); });

  fixLegacySlides();
  render();
  loadMaster();
  // Roll over to the new week while the app is open (checks each minute)
  var lastWeek = AT.weekStart(nowAbs(), 0);
  setInterval(function () { var w = AT.weekStart(nowAbs(), 0); if (w !== lastWeek) { lastWeek = w; weekOffset = 0; loadMaster(); render(); } }, 60000);

  // Offline indicator
  function netPill() {
    var el = document.getElementById("netPill"); if (!el) return;
    el.style.display = navigator.onLine ? "none" : "";
  }
  window.addEventListener("online", netPill); window.addEventListener("offline", netPill); netPill();

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    try { navigator.serviceWorker.register("sw.js").catch(function () {}); } catch (e) {}
  }
})();

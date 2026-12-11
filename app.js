/* Air Traffic — UI */
(function () {
  "use strict";
  var KEY = "airTraffic.v1";

  var SAMPLE = [
    { date: "2026-12-12", start: "10:30 AM", end: "12:45 PM", title: "ACC MBB: Minnesota @ SMU", kind: "M" },
    { date: "2026-12-12", start: "12:45 PM", end: "3:00 PM", title: "MW MBB: UNLV vs. Washington St.", kind: "M" },
    { date: "2026-12-12", start: "4:00 PM", end: "7:00 PM", title: "WWE PLE: TLC 2026", kind: "O", confirmed: true },
    { date: "2026-12-12", start: "7:00 PM", end: "9:05 PM", title: "Pac-12 MBB: Winthrop @ Utah St.", kind: "M" },
    { date: "2026-12-12", start: "9:05 PM", end: "11:05 PM", title: "Jack Jones Classic: Murray St. vs. Santa Clara", kind: "M" },
    { date: "2026-12-13", start: "9:00 AM", end: "11:00 AM", title: "ACC MBB: Western Carolina @ Virginia", kind: "M" },
    { date: "2026-12-13", start: "11:00 AM", end: "1:00 PM", title: "ACC WBB: Miami @ Louisville", kind: "W" },
    { date: "2026-12-13", start: "1:00 PM", end: "3:00 PM", title: "Pac-12 WBB: Oregon @ Oregon St.", kind: "W" }
  ];

  function defaults() {
    return {
      settings: { entryZone: "PT", displayZone: "PT", menTerm: 95, womenTerm: 105, otherTerm: 0,
        appPretip: 90, pretipBreak: 180, tipAfter: 360, minBeforeTip: 60, minSegment: 30 },
      games: SAMPLE.map(function (g, i) { return Object.assign({ id: "g" + i }, g); }),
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
  if (!Array.isArray(state.games)) state.games = d0.games;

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

  // Current Eastern wall time as our absolute frame (ET treated as base)
  function nowAbs() {
    try {
      var parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
      var o = {}; parts.forEach(function (p) { o[p.type] = p.value; });
      return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour % 24, +o.minute, +o.second) / 1000;
    } catch (e) { return Date.now() / 1000; }
  }
  function nowSecsDisplay() { return disp(nowAbs()).secs; }

  var view = document.getElementById("view");

  /* ---------------- RUNDOWN ---------------- */
  if (!state.openCards || typeof state.openCards !== "object") state.openCards = {};
  var openCards = state.openCards;
  function renderRundown() {
    var s = S();
    var items = AT.rundown(state.games, s);
    if (!items.length) { view.innerHTML = '<div class="empty">No games yet.<br><br><button class="btn" data-go="games">Add the schedule</button></div>'; return; }
    var now = nowAbs();
    // Handoffs keyed by the INCOMING game, so each game's card holds its own options
    var into = {};
    items.forEach(function (it) { if (it.handoff) into[it.next.id] = { from: it.game, ho: it.handoff }; });
    var nextId = null;
    for (var i = 0; i < items.length; i++) { var gg = items[i].game; if (gg.absStart + s.tipAfter > now) { nextId = gg.id; break; } }

    var h = '<div class="row" style="justify-content:space-between;margin:2px 2px 0">' +
      '<span class="small muted">Times in <b class="r">' + s.displayZone + '</b> · tap a game to unfold</span>' +
      '<span class="row"><button class="btn sm ghost" data-fold="open">Unfold all</button><button class="btn sm ghost" data-fold="close">Fold</button></span></div>';
    var lastDay = null;
    items.forEach(function (it) {
      var g = it.game, dd = disp(g.absStart), inc = into[g.id], isNext = g.id === nextId;
      if (dd.dateKey !== lastDay) { h += '<div class="day">' + dd.dayLabel + '</div>'; lastDay = dd.dateKey; }
      var key = "in:" + g.id;
      var open = openCards[key] !== undefined ? openCards[key] : isNext;
      var tipAbs = g.kind === "O" ? null : g.absStart + s.tipAfter;
      var head = '<div class="hd"><div class="title">' + tmShort(g.absStart) + ' · ' + esc(g.title) + (isNext ? '<span class="nextbadge">NEXT</span>' : '') +
        '<div class="from">' + (inc ? 'after ' + esc(inc.from.title) + ' · ' + esc(AT.kindLabel(inc.from, s)) : 'Clean start · nothing ahead of it on the CW') + '</div></div>' +
        (tipAbs !== null ? '<span class="tipbadge">TIP ' + tm(tipAbs) + '</span>' : '');
      // footer: how this game gets off the CW
      var foot = '<div class="foot"><span class="lab">Ends ' + tmShort(g.absEnd) + ' · off CW on time by </span><span class="t y">' + tm(it.offOnTime) + '</span>' +
        '<span class="lab"> (' + esc(AT.kindLabel(g, s)) + ')</span><div class="lab" style="margin-top:2px">' +
        (it.next ? '➜ Hands off to ' + esc(it.next.title) + ' · see its card'
          : it.gapTo ? 'Next on CW: ' + esc(it.gapTo.title) + ' at ' + tmShort(it.gapTo.absStart) + ' (' + AT.fmtDur(it.gapTo.absStart - g.absEnd) + ' gap)'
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
        h += '</div>' + foot + '</details>';
      } else {
        h += '<div class="card' + (isNext ? ' next' : '') + '"><div style="padding:12px 14px 0">' + head + '</div></div>' + foot + '</div>';
      }
    });
    view.innerHTML = h;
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
    return state.games.slice().sort(function (x, y) {
      var a = AT.parseTime(x.start), b = AT.parseTime(y.start);
      return AT.toAbs(x.date || "2000-01-01", a || 0, z) - AT.toAbs(y.date || "2000-01-01", b || 0, z);
    });
  }
  function renderGames() {
    var s = S();
    var h = '<div class="row" style="justify-content:space-between;margin:4px 2px 4px">' +
      '<span class="small muted">Enter times in <b class="r">' + s.entryZone + '</b> (change under Breaks)</span>' +
      '<button class="btn sm red" data-addgame>+ Add game</button></div>';
    var sg = sortedGames(), z = s.entryZone;
    function absOf(g, f) { var t = AT.parseTime(g[f]); return t === null || !g.date ? null : AT.toAbs(g.date, t, z); }
    sg.forEach(function (g, i) {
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
      h += '<div class="panel game ' + esc(g.kind) + '" data-gid="' + g.id + '">' + warn +
        '<input type="text" class="txt" data-g="title" value="' + esc(g.title) + '" placeholder="Game / program" style="margin-bottom:8px">' +
        '<div class="grid3"><div><label class="f">Date</label><input type="date" data-g="date" value="' + esc(g.date) + '" style="font-size:14px;padding:9px 6px"></div>' +
        '<div><label class="f">On air</label><input data-g="start" value="' + esc(g.start) + '"></div>' +
        '<div><label class="f">Ends</label><input data-g="end" value="' + esc(g.end) + '"></div></div>' +
        '<div class="grid3" style="margin-top:8px"><div><label class="f">Type</label><select data-g="kind">' +
        opt("M", "Men's", g.kind) + opt("W", "Women's", g.kind) + opt("O", "Other", g.kind) + '</select></div>' +
        '<div><label class="f">Term override</label><input data-g="term" value="' + esc(g.term || "") + '" placeholder="' + AT.fmtDur(AT.termFor(Object.assign({}, g, { term: null }), s)) + '"></div>' +
        '<div><label class="f">Slide on-air</label><div class="row" style="gap:4px"><button class="btn sm" data-slide="-300">−5</button><button class="btn sm" data-slide="300">+5</button></div></div></div>' +
        '<div class="row" style="justify-content:space-between;margin-top:10px"><label class="cbx"><input type="checkbox" data-g="confirmed"' + (g.confirmed ? " checked" : "") + '> Confirmed off on time</label>' +
        '<button class="btn sm ghost" data-delgame>Delete</button></div></div>';
    });
    h += '<div class="row" style="gap:8px;margin-top:6px"><button class="btn sm ghost" data-sample>Load Dec 12–13 sample</button><button class="btn sm ghost" data-clearall>Clear all games</button></div>' +
      '<div class="hint">“Slide” moves this game\'s on-air and end time, and the end of the game right before it on the CW, so the handoff stays connected.</div>';
    view.innerHTML = h;
  }
  function opt(v, l, cur) { return '<option value="' + v + '"' + (v === cur ? " selected" : "") + '>' + l + '</option>'; }

  function slideGame(id, delta) {
    var z = S().entryZone, g = state.games.find(function (x) { return x.id === id; });
    if (!g) return;
    var st = AT.parseTime(g.start), en = AT.parseTime(g.end);
    if (st === null) return;
    var abs = AT.toAbs(g.date, st, z);
    state.games.forEach(function (p) {
      if (p === g) return;
      var ps = AT.parseTime(p.start), pe = AT.parseTime(p.end);
      if (ps === null || pe === null) return;
      var pa = AT.toAbs(p.date, ps, z), pb = AT.toAbs(p.date, pe, z); if (pb <= pa) pb += 86400;
      if (Math.abs(pb - abs) < 1) p.end = AT.fmtTime(pe + delta, { short: true });
    });
    var ns = st + delta;
    if (ns < 0) { g.date = shiftDate(g.date, -1); ns += 86400; } else if (ns >= 86400) { g.date = shiftDate(g.date, 1); ns -= 86400; }
    g.start = AT.fmtTime(ns, { short: true });
    if (en !== null) g.end = AT.fmtTime(en + delta, { short: true });
  }
  function shiftDate(d, n) { var p = d.split("-").map(Number); var x = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)); return x.toISOString().slice(0, 10); }

  /* ---------------- BREAKS / SETTINGS ---------------- */
  function renderSettings() {
    var s = S();
    var f = function (key, label) { return '<div><label class="f">' + label + '</label><input data-s="' + key + '" value="' + AT.fmtDur(s[key]) + '"></div>'; };
    var z = function (key) { return '<select data-z="' + key + '">' + ["ET", "CT", "MT", "PT"].map(function (x) { return opt(x, x, s[key]); }).join("") + '</select>'; };
    var hold = s.tipAfter - s.minBeforeTip - s.pretipBreak, join = s.appPretip + s.pretipBreak;
    view.innerHTML =
      '<h2>TIME ZONES</h2><div class="panel grid2"><div><label class="f">Schedule entered in</label>' + z("entryZone") + '</div>' +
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
      '<h2>OFFLINE</h2><div class="panel small" id="offlineStatus">Checking…</div>';
    if ("serviceWorker" in navigator && navigator.serviceWorker.controller) setText("offlineStatus", "✓ Saved on this phone. Works with no signal: Rundown, Time Math, Schedule and Breaks all run offline.");
    else setText("offlineStatus", "Not saved for offline yet. Open the app once from your home screen with a connection, then it works with no signal.");
  }

  /* ---------------- ROUTER + EVENTS ---------------- */
  function render() {
    document.querySelectorAll("#tabs button").forEach(function (b) { b.classList.toggle("on", b.dataset.tab === state.tab); });
    document.getElementById("zonePill").textContent = S().displayZone;
    ({ rundown: renderRundown, calc: renderCalc, games: renderGames, settings: renderSettings })[state.tab]();
  }
  function go(tab) { state.tab = tab; save(); render(); window.scrollTo(0, 0); }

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
      state.games.push({ id: uid(), date: last ? last.date : new Date().toISOString().slice(0, 10), start: AT.fmtTime(st, { short: true }),
        end: AT.fmtTime(st + 7200, { short: true }), title: "", kind: "M" });
      save(); renderGames(); window.scrollTo(0, document.body.scrollHeight); return;
    }
    if (ds.slide && gid) { slideGame(gid, +ds.slide); save(); return renderGames(); }
    if ("delgame" in ds && gid) { if (armed(t, "Tap to delete")) { state.games = state.games.filter(function (g) { return g.id !== gid; }); save(); renderGames(); } return; }
    if ("sample" in ds) { if (armed(t, "Tap again to replace schedule")) { state.games = defaults().games; state.settings.entryZone = "PT"; save(); renderGames(); } return; }
    if ("clearall" in ds) { if (armed(t, "Tap again to delete all")) { state.games = []; save(); renderGames(); } return; }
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
      var g = state.games.find(function (x) { return x.id === card.dataset.gid; }); if (!g) return;
      var f = el.dataset.g;
      if (f === "confirmed") g.confirmed = el.checked;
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
      if (f === "kind") renderGames();
      return;
    }
    if (el.dataset.s) {
      var v = AT.parseDur(el.value);
      if (v === null || v < 0) { el.classList.add("bad"); return; }
      state.settings[el.dataset.s] = v; save(); return renderSettings();
    }
    if (el.dataset.z) { state.settings[el.dataset.z] = el.value; save(); render(); }
  });

  // Live clock
  function tick() { document.getElementById("clock").textContent = AT.fmtTime(nowSecsDisplay()); }
  tick(); setInterval(tick, 1000);

  render();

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

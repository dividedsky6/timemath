/* Air Traffic — time math core. Pure functions, no DOM. */
(function (root) {
  "use strict";

  // Hours relative to Eastern
  var ZONES = { ET: 0, CT: -1, MT: -2, PT: -3 };
  var DAY = 86400;

  // Durations: "1:35" -> 95, ":60" -> 60, "95" -> 95, "1:02:30" -> 3750, "-0:30" -> -30
  function parseDur(s) {
    if (s === null || s === undefined) return null;
    s = String(s).trim().replace(/\s+/g, "");
    if (!s) return null;
    var neg = false;
    if (s[0] === "-") { neg = true; s = s.slice(1); }
    else if (s[0] === "+") { s = s.slice(1); }
    var lead = s[0] === ":";
    if (lead) s = "0" + s;
    if (!/^\d+(:\d{1,2}){0,2}$/.test(s)) return null;
    var parts = s.split(":").map(Number);
    if (!(lead && parts.length === 2))
      for (var i = 1; i < parts.length; i++) if (parts[i] >= 60) return null;
    var v = 0;
    for (var j = 0; j < parts.length; j++) v = v * 60 + parts[j];
    return neg ? -v : v;
  }

  // Times of day: "2:15 PM", "2:15:30p", "14:15", "7p", "12:00 am" -> seconds after midnight
  function parseTime(s) {
    if (s === null || s === undefined) return null;
    s = String(s).trim().toLowerCase().replace(/\./g, "");
    if (!s) return null;
    var m = s.match(/^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(a|p|am|pm)?$/);
    if (!m) return null;
    var h = +m[1], mi = m[2] ? +m[2] : 0, se = m[3] ? +m[3] : 0;
    if (mi > 59 || se > 59) return null;
    if (m[4]) {
      if (h < 1 || h > 12) return null;
      var pm = m[4][0] === "p";
      if (h === 12) h = pm ? 12 : 0;
      else if (pm) h += 12;
    } else if (h > 23) return null;
    return h * 3600 + mi * 60 + se;
  }

  function mod(n, m) { return ((n % m) + m) % m; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  // seconds -> "2:13:30 PM" (wraps past midnight)
  function fmtTime(secs, opts) {
    if (secs === null || secs === undefined || isNaN(secs)) return "—";
    var t = mod(Math.round(secs), DAY);
    var h = Math.floor(t / 3600), mi = Math.floor((t % 3600) / 60), se = t % 60;
    var ap = h >= 12 ? "PM" : "AM";
    var h12 = h % 12 === 0 ? 12 : h % 12;
    var showSec = !(opts && opts.short && se === 0);
    return h12 + ":" + pad(mi) + (showSec ? ":" + pad(se) : "") + " " + ap;
  }

  // seconds -> "1:35", "1:02:30", "-0:30"
  function fmtDur(secs) {
    if (secs === null || secs === undefined || isNaN(secs)) return "—";
    var neg = secs < 0;
    var t = Math.abs(Math.round(secs));
    var h = Math.floor(t / 3600), mi = Math.floor((t % 3600) / 60), se = t % 60;
    var out = h > 0 ? h + ":" + pad(mi) + ":" + pad(se) : mi + ":" + pad(se);
    return (neg ? "-" : "") + out;
  }

  // Absolute seconds (UTC-based, Eastern-anchored) for a date + clock time entered in a zone
  function toAbs(dateStr, secsOfDay, zone) {
    var p = String(dateStr).split("-").map(Number);
    var base = Date.UTC(p[0], p[1] - 1, p[2]) / 1000;
    return base + secsOfDay - (ZONES[zone] || 0) * 3600;
  }

  // Absolute -> { dateKey, dayLabel, secs } in a display zone
  function fromAbs(abs, zone) {
    var local = abs + (ZONES[zone] || 0) * 3600;
    var d = new Date(Math.floor(local / DAY) * DAY * 1000);
    var days = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    return {
      dateKey: d.toISOString().slice(0, 10),
      dayLabel: days[d.getUTCDay()] + " " + (d.getUTCMonth() + 1) + "/" + d.getUTCDate(),
      secs: mod(local, DAY)
    };
  }

  function termFor(game, s) {
    if (game.term !== null && game.term !== undefined && game.term !== "") {
      var t = typeof game.term === "number" ? game.term : parseDur(game.term);
      if (t !== null) return t;
    }
    if (game.kind === "W") return s.womenTerm;
    if (game.kind === "M") return s.menTerm;
    return s.otherTerm;
  }

  function kindLabel(game, s) {
    var t = fmtDur(termFor(game, s));
    if (game.kind === "W") return "women's " + t;
    if (game.kind === "M") return "men's " + t;
    return "term " + t;
  }

  /*
   The four handoff tiers. S = next game's on-air time, T = ending game's terminal break.
     1 ON TIME       off CW by S − T                  → CW has next game at S (full pretip)
     2 LATE START    hard = S + tip − minBeforeTip − pretipBreak; latest = hard − minSegment
                     off CW by latest − T             → no app open; CW (and app) start late when terminal ends;
                                                        crew HARD to break at hard
     3 RUNS LONG     join = S + appPretip + pretipBreak
                     off CW by join − T               → CW joins out of pretip break at join
     4 VERY LONG     off after tier 3                 → CW joins out of first in-game break
  */
  function handoff(out, inc, s) {
    var S = inc.absStart, T = termFor(out, s);
    var tip = S + s.tipAfter;
    var tiers = [];
    if (out.confirmed) {
      tiers.push({ key: "ontime", name: "On time (confirmed)", offBy: S - T, cwAt: S,
        what: "Confirmed off on time. Full pretip segment on CW." });
      return { tip: tip, term: T, tiers: tiers };
    }
    tiers.push({ key: "ontime", name: "On time", offBy: S - T, cwAt: S,
      what: "Full pretip segment on CW." });
    var hard = tip - s.minBeforeTip - s.pretipBreak;
    var join = S + s.appPretip + s.pretipBreak;
    var latest = hard - (s.minSegment || 0); // latest late start that still airs the minimum segment
    if (latest > S && latest - T < join - T) {
      tiers.push({ key: "short", name: "Late start on CW", offBy: latest - T, cwAt: null, latest: latest, hard: hard,
        back: hard + s.pretipBreak, cushion: tip - hard - s.pretipBreak,
        cwText: "Late start when terminal ends",
        what: "Does NOT open on the ESPN App. Starts late on the CW the moment the terminal ends; the app comes up with it. Crew goes HARD into the " +
          fmtDur(s.pretipBreak) + " pretip break." });
    }
    tiers.push({ key: "long", name: "Runs long", offBy: join - T, cwAt: join,
      what: "Opens on ESPN App. CW joins out of the " + fmtDur(s.pretipBreak) + " pretip break." });
    tiers.push({ key: "vlong", name: "Very long", offBy: null, after: join - T, cwAt: null,
      cwText: "First in-game break",
      what: "Opens on ESPN App. CW joins out of its first in-game break." });
    return { tip: tip, term: T, tiers: tiers };
  }

  // Build the full rundown: sorted games, handoffs where windows touch
  function rundown(games, s) {
    var list = games.map(function (g) {
      var st = parseTime(g.start), en = parseTime(g.end);
      if (st === null || en === null || !g.date) return null;
      var z = g.zone || s.entryZone;
      var a = toAbs(g.date, st, z);
      var b = toAbs(g.date, en, z);
      if (b <= a) b += DAY; // crosses midnight
      return Object.assign({}, g, { absStart: a, absEnd: b });
    }).filter(Boolean).sort(function (x, y) { return x.absStart - y.absStart; });

    var items = [];
    for (var i = 0; i < list.length; i++) {
      var g = list[i], nx = list[i + 1];
      var item = { game: g, term: termFor(g, s), offOnTime: g.absEnd - termFor(g, s) };
      if (nx && Math.abs(nx.absStart - g.absEnd) < 1) {
        item.next = nx;
        // Tip slid: the next game's tip and CW join move later; its own window and end stay put.
        // The game ahead of it gets the extra time.
        var slide = nx.tipSlide ? (s.slideBy || 300) : 0;
        item.slide = slide;
        item.handoff = handoff(g, slide ? Object.assign({}, nx, { absStart: nx.absStart + slide }) : nx, s);
        item.offOnTime = nx.absStart + slide - termFor(g, s);
      } else if (nx) {
        item.gapTo = nx;
      }
      items.push(item);
    }
    return items;
  }

  // Week window: Monday 12:00 PM ET to the next Monday 12:00 PM ET. abs is our ET-anchored frame.
  function weekStart(abs, offsetWeeks) {
    var d = new Date(abs * 1000);
    var sinceMon = (d.getUTCDay() + 6) % 7;
    var mon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - sinceMon) / 1000 + 12 * 3600;
    if (abs < mon) mon -= 7 * DAY;
    return mon + (offsetWeeks || 0) * 7 * DAY;
  }

  var api = { weekStart: weekStart, ZONES: ZONES, parseDur: parseDur, parseTime: parseTime, fmtTime: fmtTime, fmtDur: fmtDur,
    toAbs: toAbs, fromAbs: fromAbs, termFor: termFor, kindLabel: kindLabel, handoff: handoff, rundown: rundown, mod: mod };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AT = api;
})(this);

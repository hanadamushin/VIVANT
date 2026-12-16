// HealthKit Sync - background step/distance/energy logger for Bangle.js 2
// Loaded from hksync.boot.js. Talks to the iOS companion app over the
// Nordic UART console (same approach as Gadgetbridge):
//   phone -> watch : \x10HK({t:"sync",after:<unix>})\n
//   watch -> phone : HK:r,<ts>,<dur>,<steps>,<dist_m>,<kcal>   (one record)
//                    HK:e,<count>                               (end of sync)
//                    HK:n                                       (new record available)
var S = require("Storage");
var CFG = "hksync.json";
var KEEP_DAYS = 8;
var cfg, lastCount, bStart, sy;

function loadCfg() {
  cfg = Object.assign({ height: 170, weight: 65, cal: 100, goal: 8000 }, S.readJSON(CFG, 1) || {});
}

function now() { return Math.floor(getTime()); }

function fname(ts) {
  var d = new Date(ts * 1000);
  return "hksd" + d.getFullYear() + ("0" + (d.getMonth() + 1)).slice(-2) + ("0" + d.getDate()).slice(-2);
}

function connected() { return NRF.getSecurityStatus().connected; }

function out(s) { if (connected()) Bluetooth.println("\nHK:" + s); }

// Estimate distance (m) and active energy (kcal) for `steps` taken in `dur` seconds.
// Stride grows with cadence; energy uses the ACSM walking/running equations
// (net 0.5 kcal/kg/km walking, 1.0 kcal/kg/km running).
exports.estimate = function (steps, dur, c) {
  c = c || cfg;
  var cad = dur >= 20 ? steps * 60 / dur : 100; // steps/min
  var run = cad <= 130 ? 0 : (cad >= 140 ? 1 : (cad - 130) / 10);
  var kw = Math.max(0.33, Math.min(0.47, 0.415 + (cad - 100) * 0.0015));
  var kr = Math.max(0.55, Math.min(0.80, 0.55 + (cad - 140) * 0.005));
  var stride = c.height / 100 * (kw * (1 - run) + kr * run) * (c.cal || 100) / 100;
  var dist = steps * stride;
  return { dist: dist, kcal: dist * c.weight * 0.0005 * (1 + run) };
};

// Close the current bucket and append it to today's log if any steps were taken.
function flush() {
  var t = now(), dur = t - bStart;
  if (dur < 1) return;
  var cur = Bangle.getStepCount(), d = cur - lastCount;
  if (d < 0) d = cur; // counter was reset (reboot)
  var start = bStart;
  lastCount = cur;
  bStart = t;
  if (d <= 0) return;
  if (dur > 120) { dur = 60; start = t - 60; } // clock jumped
  var e = exports.estimate(d, dur);
  S.open(fname(start), "a").write(start + "," + dur + "," + d + "," + e.dist.toFixed(1) + "," + e.kcal.toFixed(2) + "\n");
  out("n");
}

// Names of the daily logs. StorageFiles are listed as one entry per chunk (name + chunk
// number), so cut to the 12-character name and dedupe. Keep the regex trivial: Espruino's
// regex engine has no {n} quantifier.
function logs() {
  var r = [];
  S.list(/^hksd/).forEach(function (n) {
    n = n.substr(0, 12);
    if (r.indexOf(n) < 0) r.push(n);
  });
  return r.sort();
}

function cleanup() {
  var min = fname(now() - KEEP_DAYS * 86400);
  logs().forEach(function (n) { if (n < min) S.open(n, "r").erase(); });
}

// Stream every record newer than `after` to the phone, a few lines per tick.
function sync(after) {
  if (sy) return;
  // Skip days that are entirely older than `after`. (No date maths for small values:
  // Espruino does not format dates before 1970 reliably.)
  var min = after > 172800 ? fname(after - 86400) : "";
  var files = logs().filter(function (n) { return n >= min; });
  var f, n = 0;
  sy = setInterval(function () {
    var done = !connected();
    for (var i = 0; i < 3 && !done; i++) {
      if (!f) {
        if (!files.length) { Bluetooth.println("\nHK:e," + n); done = true; break; }
        f = S.open(files.shift(), "r");
      }
      var l = f.readLine();
      if (l === undefined) f = undefined;
      else if (parseInt(l) > after) { Bluetooth.print("HK:r," + l); n++; }
    }
    if (done) { clearInterval(sy); sy = undefined; }
  }, 50);
}

exports.cmd = function (m) {
  if (m.t == "sync") sync(+m.after || 0);
  else if (m.t == "prof") {
    var ch = false;
    if (m.h > 50 && m.h != cfg.height) { cfg.height = m.h; ch = true; }
    if (m.w > 10 && m.w != cfg.weight) { cfg.weight = m.w; ch = true; }
    if (ch) S.writeJSON(CFG, cfg);
  } else if (m.t == "time") {
    if (m.tz !== undefined) {
      var st = S.readJSON("setting.json", 1) || {};
      if (st.timezone != m.tz) { st.timezone = m.tz; S.writeJSON("setting.json", st); }
      E.setTimeZone(m.tz);
    }
    if (m.ts > 1e9 && Math.abs(getTime() - m.ts) > 2) { flush(); setTime(m.ts); bStart = now(); }
  }
};

// Totals since local midnight, including the bucket still being counted.
// hours[0..23] holds the steps taken in each hour; goal is the daily step goal.
exports.today = function () {
  var t = now(), r = { steps: 0, dist: 0, kcal: 0, hours: [], goal: cfg.goal || 8000 }, f = S.open(fname(t), "r"), l, i;
  for (i = 0; i < 24; i++) r.hours.push(0);
  while ((l = f.readLine()) !== undefined) {
    // parseInt/parseFloat, not unary +: the last field ends with "\n", which + rejects on Espruino
    var a = l.split(","), n = parseInt(a[2]);
    r.steps += n; r.dist += parseFloat(a[3]); r.kcal += parseFloat(a[4]);
    r.hours[new Date(parseInt(a[0]) * 1000).getHours()] += n;
  }
  var d = Bangle.getStepCount() - lastCount;
  if (d > 0) {
    var e = exports.estimate(d, t - bStart);
    r.steps += d; r.dist += e.dist; r.kcal += e.kcal;
    r.hours[new Date(t * 1000).getHours()] += d;
  }
  return r;
};

exports.reload = loadCfg;

exports.start = function () {
  loadCfg();
  lastCount = Bangle.getStepCount();
  bStart = now();
  setInterval(flush, 60000);
  E.on("kill", flush);
  cleanup();
};

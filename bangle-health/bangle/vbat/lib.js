// Vital Battery - estimates how recovered you are, as a 0-100% "battery".
// Loaded from vbat.boot.js. Works on the firmware's 10-minute health event:
//   charge : slots where the wrist is still (sleep / quiet rest). Deep (very still) slots
//            charge faster, and a sleeping heart rate above your own baseline charges slower.
//   drain  : a fixed amount per waking hour, plus the active energy measured by hksync.
// Written against Espruino, not a browser.
var S = require("Storage");
var CFG = "vbat.json", ST = "vbat.state.json";
var SLOT = 600;       // seconds per health event
var BASE = 2.5 / 6;   // % drained per waking slot (2.5% an hour, 40% over a 16-hour day)
var DEEP = 2.0;       // % charged per deep slot
var LIGHT = 1.2;      // % charged per light slot
var ONSET = 3;        // the first slots of a rest earn nothing (falling asleep, or just sitting)
var KCAL = 0.2;       // active kcal per kg of body weight that drain 1% (13 kcal at 65 kg)
var FLOOR = 5;
var cfg, st, hr, hrT;

function loadCfg() {
  cfg = Object.assign({ hrm: 1, deepTh: 150, lightTh: 300 }, S.readJSON(CFG, 1) || {});
}

function loadState() {
  st = Object.assign({
    lvl: 70,            // level, not counting the rest that is still going on
    t: 0,               // time of the last slot
    kc: 0, kd: 0,       // hksync's kcal total when last read, and the day it belongs to
    hr: 0,              // baseline sleeping heart rate (moving average over nights)
    ses: null,          // rest in progress
    hist: [],           // finished rests, newest last
    dd: 0, db: 0, da: 0, // today: day key, % drained by time awake, % drained by activity
    unk: 0              // 1 when the last long still period looked like the watch was off the wrist
  }, S.readJSON(ST, 1) || {});
}

function now() { return Math.floor(getTime()); }
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function dkey(ts) { var d = new Date(ts * 1000); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }

function median(a) {
  if (!a.length) return 0;
  a = a.slice().sort(function (x, y) { return x - y; });
  return a[a.length >> 1];
}

// Charge for one still slot. bpm / base may be 0 when unknown.
exports.gain = function (deep, bpm, base) {
  var f = 1;
  if (bpm && base) f = clamp(1 - 2 * (bpm - base) / base, 0.6, 1.2);
  return (deep ? DEEP : LIGHT) * f;
};

// Active energy (kcal) since the last call, from hksync's log.
function kcal(steps, t) {
  var w = (S.readJSON("hksync.json", 1) || {}).weight || 65, k;
  try { k = require("hksync").today().kcal; } catch (e) { }
  if (!(k >= 0)) return { k: steps * w * 0.00035, w: w }; // hksync missing: rough walking estimate
  var day = dkey(t), d = (day == st.kd && k >= st.kc) ? k - st.kc : k;
  st.kc = k; st.kd = day;
  return { k: Math.min(d, 250), w: w };
}

function drain(t, base, act) {
  var k = dkey(t);
  if (st.dd != k) { st.dd = k; st.db = 0; st.da = 0; }
  st.db += base; st.da += act;
  st.lvl = clamp(st.lvl - base - act, FLOOR, 100);
}

// End the rest in progress and bank its charge.
function close() {
  var s = st.ses;
  if (!s) return;
  st.ses = null;
  if (s.n < ONSET) { drain(s.t, s.n * BASE, 0); return; } // too short to be a rest: count as awake
  if (cfg.hrm && s.c >= 2 && s.w / s.c < 0.3) { if (s.n >= 18) st.unk = 1; return; } // not worn
  st.lvl = clamp(st.lvl + s.g, FLOOR, 100);
  st.unk = 0;
  if (s.hn && s.n >= 18) { // 3 hours or more: update the heart rate baseline
    var avg = s.hs / s.hn;
    st.hr = st.hr ? st.hr * 0.8 + avg * 0.2 : avg;
  }
  var e = s.t + s.n * SLOT, h = st.hist[st.hist.length - 1];
  if (h && s.t - h.e <= 3600) { // woke up briefly: same night
    h.e = e; h.m += s.n * 10; h.d += s.d * 10; h.hs += s.hs; h.hn += s.hn; h.g += s.g; h.l = st.lvl;
  } else {
    st.hist.push({ s: s.t, e: e, m: s.n * 10, d: s.d * 10, hs: s.hs, hn: s.hn, g: s.g, l: st.lvl });
    if (st.hist.length > 10) st.hist.shift();
  }
}

function stopHrm() {
  if (hrT) { clearTimeout(hrT); hrT = undefined; }
  Bangle.setHRMPower(0, "vbat");
}

// Measure heart rate for up to a minute; the result is used by the next slot.
function startHrm() {
  hr = { b: [], w: undefined };
  Bangle.setHRMPower(1, "vbat");
  hrT = setTimeout(function () { hrT = undefined; stopHrm(); }, 60000);
}

// One 10-minute health event: { movement, steps, ... }
exports.slot = function (h) {
  var t = now(), r = hr, mv = h.movement, steps = h.steps || 0;
  hr = undefined;
  stopHrm();
  if (st.t && t - st.t < SLOT / 2) return;       // duplicate event
  if (st.t && t - st.t > 2 * SLOT + 60) close(); // watch was off: nothing is known about the gap
  st.t = t;
  var act = 0;
  if (steps > 0) { var k = kcal(steps, t); act = k.k / (k.w * KCAL); }
  var still = !Bangle.isCharging() && mv !== undefined && mv <= cfg.lightTh && steps < 30;
  if (still) {
    var s = st.ses || (st.ses = { t: t - SLOT, n: 0, d: 0, hs: 0, hn: 0, w: 0, c: 0, g: 0 });
    var deep = mv <= cfg.deepTh, bpm = r ? median(r.b) : 0;
    if (r && (bpm || r.w !== undefined)) { s.c++; if (bpm || r.w) s.w++; }
    if (bpm) { s.hs += bpm; s.hn++; }
    s.n++;
    if (deep) s.d++;
    if (s.n > ONSET) s.g += exports.gain(deep, bpm, st.hr);
    if (act) drain(t, 0, act);
    if (cfg.hrm) startHrm();
  } else {
    close();
    drain(t, BASE, act);
  }
  S.writeJSON(ST, st);
  if (global.WIDGETS && WIDGETS.vbat) WIDGETS.vbat.draw();
};

// Everything the app and the widget show.
exports.status = function () {
  var s = st.ses, rest = !!s && s.n >= ONSET, g = rest ? s.g : 0, i, night;
  for (i = st.hist.length - 1; i >= 0 && !night; i--) if (st.hist[i].m >= 180) night = st.hist[i];
  var today = st.dd == dkey(now());
  return {
    lvl: Math.round(clamp(st.lvl + g, FLOOR, 100)),
    rest: rest,                     // resting / sleeping right now
    gain: g,                        // % charged by the rest in progress
    base: today ? st.db : 0,        // % drained today by time awake
    act: today ? st.da : 0,         // % drained today by activity
    night: night,                   // last sleep of 3 hours or more
    hist: st.hist,
    hr: st.hr,
    unk: st.unk
  };
};

exports.set = function (lvl) {
  st.lvl = clamp(lvl, FLOOR, 100);
  S.writeJSON(ST, st);
};

exports.reload = loadCfg;

exports.start = function () {
  loadCfg();
  loadState();
  Bangle.on("health", exports.slot);
  Bangle.on("HRM", function (e) {
    if (!hr || e.confidence < 80 || e.bpm < 30) return;
    hr.b.push(e.bpm);
    if (hr.b.length >= 6) stopHrm();
  });
  Bangle.on("HRM-raw", function (e) {
    if (hr && e.isWearing !== undefined) hr.w = e.isWearing;
  });
};

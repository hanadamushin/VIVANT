// Runs vbat/lib.js against mocked Espruino globals: node test/vbat.test.js
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");

function boot(opts) {
  opts = opts || {};
  const json = Object.assign({ "hksync.json": { weight: 65 } }, opts.json), handlers = {}, timeouts = [];
  const w = { json, clock: 1797300000, charging: false, hrmOn: false, kcalToday: 0, hksync: opts.hksync !== false, draws: 0 };
  const Storage = { readJSON: n => json[n], writeJSON: (n, v) => { json[n] = JSON.parse(JSON.stringify(v)); } };
  const ctx = {
    require: n => {
      if (n == "Storage") return Storage;
      if (n == "hksync" && w.hksync) return { today: () => ({ kcal: w.kcalToday }) };
      throw new Error("module not found: " + n);
    },
    exports: {},
    getTime: () => w.clock,
    setTimeout: (fn, ms) => { timeouts.push({ fn, at: w.clock + ms / 1000 }); return timeouts.length; },
    clearTimeout: id => { timeouts[id - 1].dead = true; },
    Bangle: {
      on: (ev, fn) => { handlers[ev] = fn; },
      isCharging: () => w.charging,
      setHRMPower: on => { w.hrmOn = !!on; }
    },
    WIDGETS: { vbat: { draw: () => { w.draws++; } } },
    Math, Date, Object, JSON
  };
  ctx.global = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "vbat", "lib.js"), "utf8"), ctx);
  w.lib = ctx.exports;
  w.lib.start();
  // One 10-minute slot. hr: bpm measured while the sensor is on, or "off" for an empty wrist.
  w.slot = (movement, steps, kcal, hr) => {
    if (w.hrmOn) {
      w.hrmSeconds = (w.hrmSeconds || 0) + (hr && hr != "off" ? 6 : 60);
      handlers["HRM-raw"]({ isWearing: hr != "off" });
      if (hr && hr != "off") for (let i = 0; i < 8 && w.hrmOn; i++) handlers.HRM({ bpm: hr + (i % 3) - 1, confidence: 95 });
    }
    w.clock += 600;
    timeouts.forEach(t => { if (!t.dead && w.clock >= t.at) { t.dead = true; t.fn(); } });
    w.kcalToday += kcal || 0;
    handlers.health({ movement, steps: steps || 0 });
  };
  w.repeat = (n, ...a) => { for (let i = 0; i < n; i++) w.slot(...a); };
  return w;
}
const near = (a, b, msg) => assert(Math.abs(a - b) < 0.05, `${msg}: ${a} != ${b}`);

// --- gain per slot
let w = boot();
near(w.lib.gain(true, 0, 0), 2.0, "deep");
near(w.lib.gain(false, 0, 0), 1.2, "light");
near(w.lib.gain(true, 55, 50), 1.6, "10% above baseline charges 20% less");
near(w.lib.gain(true, 90, 50), 1.2, "floor at 60%");
near(w.lib.gain(true, 40, 50), 2.4, "cap at 120%");

// --- a waking day: 16 hours, 15 kcal of walking in each of 20 slots
assert.strictEqual(w.lib.status().lvl, 70);
w.repeat(20, 900, 400, 15);
w.repeat(76, 600, 0, 0);
let s = w.lib.status();
near(s.base, 40, "time awake drains 2.5% an hour");
near(s.act, 20 * 15 / 13, "13 kcal drain 1% at 65 kg");
assert.strictEqual(s.lvl, Math.round(70 - 40 - 300 / 13));
assert.strictEqual(s.rest, false);
assert.strictEqual(w.hrmOn, false, "heart rate is never sampled while moving");
assert(w.draws > 0, "widget redraws");

// --- a night: 8 hours, half deep, heart rate 52
const before = w.json["vbat.state.json"].lvl;
for (let i = 0; i < 48; i++) w.slot(i % 2 ? 100 : 250, 0, 0, 52);
s = w.lib.status();
assert.strictEqual(s.rest, true);
assert.strictEqual(w.hrmOn, true, "heart rate is sampled while still");
// first 3 slots earn nothing: 45 counted slots, 23 deep (odd i >= 3) and 22 light
near(s.gain, 23 * 2.0 + 22 * 1.2, "night charge");
assert.strictEqual(s.lvl, Math.min(100, Math.round(before + s.gain)));
near(w.json["vbat.state.json"].lvl, before, "nothing is banked until the rest ends");

// --- getting up banks the night
w.slot(900, 300, 10);
s = w.lib.status();
assert.strictEqual(s.rest, false);
assert.strictEqual(w.hrmOn, false);
assert.strictEqual(s.night.m, 480);
assert.strictEqual(s.night.d, 240);
near(s.night.g, 72.4, "banked charge");
near(s.night.hs / s.night.hn, 52, "sleeping heart rate");
near(s.hr, 52, "baseline starts at the first long night");
assert(w.hrmSeconds <= 47 * 6 + 60, "sensor stops as soon as it has enough readings: " + w.hrmSeconds);

// --- a short wake-up joins the same night; a higher heart rate charges less
w.repeat(6, 100, 0, 0, 62);
w.slot(900, 100, 3);
s = w.lib.status();
assert.strictEqual(s.hist.length, 1);
assert.strictEqual(s.night.m, 540);
const f = 1 - 2 * (62 - 52) / 52;
near(s.night.g, 72.4 + 3 * 2.0 * f, "second part: slots 1-3 earn nothing, slots 4-6 are slowed by the heart rate");

// --- sitting still for 20 minutes is just being awake
let lvl = w.json["vbat.state.json"].lvl;
w.repeat(2, 200, 0, 0, 70);
w.slot(900, 0, 0);
near(w.json["vbat.state.json"].lvl, lvl - 3 * 2.5 / 6, "short stillness drains like waking time");

// --- watch left on the table overnight: no charge, no drain, flagged
lvl = w.json["vbat.state.json"].lvl;
w.repeat(40, 5, 0, 0, "off");
w.slot(900, 50, 1);
s = w.lib.status();
assert.strictEqual(s.unk, 1);
assert.strictEqual(s.hist.length, 1, "no night recorded");
near(w.json["vbat.state.json"].lvl, lvl - 2.5 / 6 - 1 / 13, "only the slot after picking it up counts");

// --- on the charger is never rest
w.charging = true;
w.repeat(6, 5, 0, 0);
assert.strictEqual(w.lib.status().rest, false);
w.charging = false;

// --- hksync's total restarts at midnight; a gap in events closes the rest
w = boot({ json: { "vbat.state.json": { lvl: 50, kc: 400, kd: 20200101 } } });
w.kcalToday = 26;
w.slot(900, 500, 0);
near(w.json["vbat.state.json"].lvl, 50 - 2.5 / 6 - 2, "new day: the whole total is new");
w.repeat(10, 100, 0, 0, 50);
w.clock += 7200;
w.slot(900, 10, 0);
s = w.lib.status();
assert.strictEqual(s.hist.length, 1);
assert.strictEqual(s.hist[0].m, 100);

// --- without hksync, steps give a rough figure; without the HR setting, the sensor stays off
w = boot({ hksync: false, json: { "vbat.json": { hrm: 0 }, "vbat.state.json": { lvl: 50 } } });
w.slot(900, 1000, 0);
near(w.json["vbat.state.json"].lvl, 50 - 2.5 / 6 - 1000 * 65 * 0.00035 / 13, "step fallback");
w.repeat(30, 100, 0, 0);
assert.strictEqual(w.hrmOn, false);
near(w.lib.status().gain, 27 * 2.0, "charges without heart rate");

// --- the level never leaves 5..100
w.lib.set(100);
w.repeat(60, 900, 2000, 200);
assert.strictEqual(w.lib.status().lvl, 5);
w.repeat(80, 50, 0, 0);
assert.strictEqual(w.lib.status().lvl, 100);
console.log("all vbat tests passed");

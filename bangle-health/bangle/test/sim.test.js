// Runs lib.js against mocked Espruino globals: node test/sim.test.js
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");

const files = {}, json = {};
let clock = 1797300000, stepCount = 0, isConnected = false, tx = "";
const timers = [], killHandlers = [];
const Storage = {
  readJSON: n => json[n],
  writeJSON: (n, v) => { json[n] = JSON.parse(JSON.stringify(v)); },
  open: (n, mode) => {
    let pos = 0;
    return {
      write: s => { files[n] = (files[n] || "") + s; },
      readLine: () => {
        const c = files[n] || "";
        if (pos >= c.length) return undefined;
        const e = c.indexOf("\n", pos), l = c.slice(pos, e + 1);
        pos = e + 1;
        return l;
      },
      erase: () => { delete files[n]; }
    };
  },
  list: re => Object.keys(files).flatMap(n => [n + "\u0001", n + "\u0002"]).filter(n => re.test(n)) // chunk entries, as older firmware lists them
};
const ctx = {
  require: n => { assert.strictEqual(n, "Storage"); return Storage; },
  exports: {},
  getTime: () => clock,
  setTime: t => { clock = t; },
  setInterval: (fn, ms) => { timers.push({ fn, ms, next: clock + ms / 1000 }); return timers.length; },
  clearInterval: id => { timers[id - 1].dead = true; },
  Bangle: { getStepCount: () => stepCount },
  NRF: { getSecurityStatus: () => ({ connected: isConnected }) },
  Bluetooth: { println: s => { tx += s + "\r\n"; }, print: s => { tx += s; } },
  E: { on: (ev, fn) => killHandlers.push(fn), setTimeZone: () => {} },
  Math, Date, Object, parseInt, JSON
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "hksync", "lib.js"), "utf8"), ctx);
const lib = ctx.exports;

function advance(sec, stepsPerSec) {
  let acc = 0;
  for (let i = 0; i < sec; i++) {
    clock += 1;
    acc += stepsPerSec || 0;
    const whole = Math.floor(acc + 1e-9);
    stepCount += whole; acc -= whole;
    timers.forEach(t => { if (!t.dead && clock >= t.next) { t.next += Math.max(1, t.ms / 1000); t.fn(); } });
  }
}
const lines = () => tx.split("\n").map(l => l.trim()).filter(l => l.startsWith("HK:"));

// --- estimation sanity (170cm / 65kg defaults)
json["hksync.json"] = undefined;
lib.start();
let e = lib.estimate(100, 60);
assert(Math.abs(e.dist - 70.55) < 0.01, "walk distance " + e.dist);
assert(Math.abs(e.kcal - 2.293) < 0.01, "walk kcal " + e.kcal);
e = lib.estimate(165, 60);
assert(e.dist / 165 > 1.0 && e.dist / 165 < 1.4, "run stride " + e.dist / 165);
assert(Math.abs(e.kcal - e.dist * 65 * 0.001) < 1e-9, "run kcal");

// --- 3 minutes walking at 100 spm, then idle, offline
advance(180, 100 / 60);
advance(120, 0);
const day = Object.keys(files)[0];
assert(/^hksd\d{8}$/.test(day), day);
let recs = files[day].trim().split("\n").map(l => l.split(",").map(Number));
assert.strictEqual(recs.length, 3);
assert.strictEqual(recs.reduce((a, r) => a + r[2], 0), 300);
assert(recs.every(r => r[1] === 60));
assert.strictEqual(tx, "", "nothing sent while disconnected");

// --- app switch mid-minute flushes a partial bucket, nothing is lost
advance(30, 2);
killHandlers.forEach(f => f());
recs = files[day].trim().split("\n").map(l => l.split(",").map(Number));
assert.strictEqual(recs.length, 4);
assert.strictEqual(recs[3][1], 30);
assert.strictEqual(recs.reduce((a, r) => a + r[2], 0), 360);
assert.strictEqual(new Set(recs.map(r => r[0])).size, 4, "unique timestamps");

// --- today() matches log + pending steps
stepCount += 10;
const td = lib.today();
assert.strictEqual(td.steps, 370);
assert.strictEqual(td.goal, 8000);
assert.strictEqual(td.hours.length, 24);
assert.strictEqual(td.hours.reduce((x, y) => x + y, 0), 370, "hourly steps add up to the day total");
assert(Math.abs(td.kcal - recs.reduce((x, r) => x + r[4], 0)) < 1, "kcal total is a number");

// --- full sync
isConnected = true;
lib.cmd({ t: "sync", after: 0 });
advance(2, 0);
let l = lines();
assert.strictEqual(l.filter(x => x.startsWith("HK:r,")).length, 4);
assert.strictEqual(l[l.length - 1], "HK:e,4");
assert.strictEqual(l[0], "HK:r," + files[day].split("\n")[0]);

// --- incremental sync only returns newer records
tx = "";
lib.cmd({ t: "sync", after: recs[2][0] });
advance(2, 0);
l = lines();
assert.deepStrictEqual(l, ["HK:r," + files[day].trim().split("\n")[3], "HK:e,1"]);

// --- new record while connected announces itself
tx = "";
advance(70, 1.5);
assert(lines().includes("HK:n"));

// --- profile + reboot (step counter reset) handling
lib.cmd({ t: "prof", h: 180, w: 72.5 });
assert.deepStrictEqual([json["hksync.json"].height, json["hksync.json"].weight], [180, 72.5]);
stepCount = 0;
advance(60, 1);
recs = files[day].trim().split("\n").map(l => l.split(",").map(Number));
assert(recs[recs.length - 1][2] > 0 && recs[recs.length - 1][2] <= 61);

// --- old logs are pruned on start
files["hksd20200101"] = "1577840000,60,10,7.0,0.2\n";
lib.start();
assert(!("hksd20200101" in files));
console.log("all simulation tests passed");

// TZ=Asia/Tokyo node web/test.js  — unit tests for core.js, the Apps Script upsert, and a
// browser run of index.html against a simulated watch (real lib.js protocol output).
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const core = require("./core.js");

// ---- core
assert.deepStrictEqual(core.parseLine(">HK:r,1797300000,60,100,70.5,2.29\r"), { type: "r", rec: { ts: 1797300000, dur: 60, steps: 100, dist: 70.5, kcal: 2.29 } });
assert.deepStrictEqual(core.parseLine("HK:e,12"), { type: "e", count: 12 });
assert.strictEqual(core.parseLine("HK:r,1797300000,60,abc,1,1"), null);
assert.strictEqual(core.parseLine("=undefined"), null);

const d0 = core.midnight("2026-12-14");
const recs = [
  { ts: d0 + 8 * 3600, dur: 60, steps: 100, dist: 70, kcal: 2.3 },
  { ts: d0 + 8 * 3600 + 60, dur: 60, steps: 20, dist: 12, kcal: 0.4 },      // too slow to count as walking
  { ts: d0 + 23 * 3600 + 3540, dur: 60, steps: 110, dist: 80, kcal: 2.6 },  // 23:59
  { ts: d0 + 86400 + 30, dur: 60, steps: 90, dist: 60, kcal: 2.0 }          // next day 00:00
];
const agg = core.aggregate(recs);
assert.deepStrictEqual(agg.days, [
  { date: "2026-12-14", steps: 230, distance_km: 0.162, active_kcal: 5.3, walk_minutes: 2 },
  { date: "2026-12-15", steps: 90, distance_km: 0.06, active_kcal: 2, walk_minutes: 1 }
]);
assert.deepStrictEqual(agg.hours.map(h => h.label), ["2026-12-14 08:00", "2026-12-14 23:00", "2026-12-15 00:00"]);
// the hour still in progress is held back; already-sent hours are skipped
const now = d0 + 86400 + 600;
assert.deepStrictEqual(core.pendingHours(agg.hours, 0, now).map(h => h.label), ["2026-12-14 08:00", "2026-12-14 23:00"]);
assert.deepStrictEqual(core.pendingHours(agg.hours, d0 + 8 * 3600, now).map(h => h.label), ["2026-12-14 23:00"]);
assert.strictEqual(core.healthText(core.pendingHours(agg.hours, 0, now)), "2026-12-14 08:00,120,0.082,2.7\n2026-12-14 23:00,110,0.080,2.6");

// ---- Apps Script upsert with a mocked SpreadsheetApp
const grid = [];
const sheet = {
  getLastRow: () => grid.length,
  getRange: (r, c, nr, nc) => typeof r === "string" ? { setNumberFormat() {} } : {
    getDisplayValues: () => grid.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc).map(String)),
    setValues: v => v.forEach((row, i) => { grid[r - 1 + i] = row.slice(); })
  },
  setFrozenRows() {}
};
let created = false;
const gas = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => k === "TOKEN" ? "secret" : null }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => created ? sheet : null, insertSheet: () => { created = true; return sheet; } }) },
  ContentService: { MimeType: { JSON: "json" }, createTextOutput: s => ({ setMimeType: () => JSON.parse(s) }) }
};
vm.createContext(gas);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "fivefronts", "Code.gs"), "utf8"), gas);
const post = b => gas.doPost({ postData: { contents: JSON.stringify(b) } });
assert.deepStrictEqual(post({ token: "wrong", rows: agg.days }), { ok: false, error: "unauthorized" });
assert.strictEqual(grid.length, 0);
assert.deepStrictEqual(post({ token: "secret", source: "bangle", rows: agg.days }), { ok: true, written: 2 });
assert.deepStrictEqual([...grid[0]], ["date", "steps", "distance_km", "active_kcal", "walk_minutes", "source", "updated_at"]);
assert.deepStrictEqual([...grid[1].slice(0, 6)], ["2026-12-14", 230, 0.162, 5.3, 2, "bangle"]);
// same day again overwrites instead of duplicating; bad rows are dropped
post({ token: "secret", rows: [{ ...agg.days[0], steps: 999 }, { date: "=1+1", steps: 1, distance_km: 0, active_kcal: 0, walk_minutes: 0 }] });
assert.strictEqual(grid.length, 3);
assert.strictEqual(grid[1][1], 999);
console.log("core + Apps Script tests passed");

// ---- browser run
(async () => {
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.clock.install({ time: new Date((d0 + 86400 + 600) * 1000) });
  let posted;
  await page.route("https://script.example/exec", async route => {
    posted = JSON.parse(route.request().postData());
    await route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ ok: true, written: posted.rows.length }) });
  });
  await page.addInitScript(records => {
    // Simulated watch: answers the sync command the way hksync/lib.js does.
    window.__sent = [];
    let rxListener, cmd = "";
    const notify = text => {
      const bytes = new TextEncoder().encode(text);
      for (let i = 0; i < bytes.length; i += 20) rxListener({ target: { value: new DataView(bytes.slice(i, i + 20).buffer) } });
    };
    const txChar = { writeValue: async chunk => {
      cmd += new TextDecoder().decode(chunk);
      if (!cmd.endsWith("\n")) return;
      const line = cmd.trim().replace(/^\x10/, ""); cmd = "";
      window.__sent.push(line);
      const m = line.match(/t:"sync",after:(-?\d+)/);
      if (m) setTimeout(() => {
        const out = records.filter(r => r.ts > +m[1]);
        notify(out.map(r => `HK:r,${r.ts},${r.dur},${r.steps},${r.dist},${r.kcal}\n`).join("") + `\r\nHK:e,${out.length}\r\n`);
      }, 10);
    } };
    const rxChar = { addEventListener: (_, fn) => { rxListener = fn; }, startNotifications: async () => {} };
    const gatt = { connected: false, connect: async () => { gatt.connected = true; return { getPrimaryService: async () => ({ getCharacteristic: async id => id.startsWith("6e400002") ? txChar : rxChar }) }; } };
    Object.defineProperty(navigator, "bluetooth", { value: { requestDevice: async () => ({ gatt }) } });
  }, recs);
  await page.goto("file://" + path.join(__dirname, "index.html"));
  await page.locator("summary").click();
  await page.fill("#gasUrl", "https://script.example/exec"); await page.locator("#gasUrl").blur();
  await page.fill("#token", "secret"); await page.locator("#token").blur();
  await page.locator("#auto").uncheck();
  await page.click("#sync");
  await page.waitForFunction(() => document.getElementById("sheetStatus").textContent.includes("書き込みました"));
  assert.deepStrictEqual(posted.rows, agg.days);
  assert.strictEqual(posted.token, "secret");
  assert.strictEqual(await page.locator("#days tr").count(), 2);
  assert.match(await page.textContent("#healthInfo"), /未記録: 2 時間分/);
  const sent = await page.evaluate(() => window.__sent);
  assert(sent[0].startsWith('HK({t:"time"') && sent[1] === 'HK({t:"prof",h:170,w:65.0})' && sent[2] === 'HK({t:"sync",after:172800})', sent.join(" | "));

  // "copy" marks the hours as sent; the next sync re-reads from the last day and offers nothing twice
  await page.evaluate(() => { navigator.clipboard.writeText = async t => { window.__copied = t; }; });
  await page.click("#copy");
  assert.strictEqual(await page.evaluate(() => window.__copied), "2026-12-14 08:00,120,0.082,2.7\n2026-12-14 23:00,110,0.080,2.6");
  await page.click("#sync");
  await page.waitForFunction(() => window.__sent.length === 6);
  await page.waitForFunction(() => document.getElementById("status").textContent.includes("取り込みました"));
  assert.strictEqual((await page.evaluate(() => window.__sent))[5], `HK({t:"sync",after:${d0 - 1}})`);
  assert.deepStrictEqual(posted.rows, agg.days, "re-read days keep their full totals");
  assert(await page.locator("#healthBox").isHidden());
  // undo brings the batch back, and with "auto" on the next sync launches the Shortcut by itself
  await page.click("#undo");
  assert.match(await page.textContent("#healthInfo"), /未記録: 2 時間分/);
  await page.evaluate(() => { localStorage.removeItem("hk.healthTs"); });
  await page.locator("#auto").check();
  await page.click("#sync");
  await page.waitForFunction(() => !document.getElementById("undoBox").hidden);
  assert.match(await page.textContent("#undoInfo"), /2 時間分/);
  assert.strictEqual(await page.evaluate(() => localStorage.getItem("hk.healthTs")), String(d0 + 23 * 3600));
  assert.deepStrictEqual(errors, []);
  await page.screenshot({ path: process.argv[2] || "/dev/null", fullPage: true }).catch(() => {});
  await browser.close();
  console.log("browser sync test passed");
})().catch(e => { console.error(e); process.exit(1); });

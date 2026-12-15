// Protocol parsing and aggregation shared by the sync page and its tests.
(function (root) {
  "use strict";
  const WALK_CADENCE = 60; // steps/min; slower buckets are not counted as walking time

  function parseLine(line) {
    const i = line.indexOf("HK:");
    if (i < 0) return null;
    const f = line.slice(i + 3).trim().split(",");
    if (f[0] === "r" && f.length === 6) {
      const [ts, dur, steps, dist, kcal] = f.slice(1).map(Number);
      if (![ts, dur, steps, dist, kcal].every(Number.isFinite)) return null;
      if (ts < 1e9 || dur <= 0 || dur > 3600 || steps <= 0 || dist < 0 || kcal < 0) return null;
      return { type: "r", rec: { ts, dur, steps, dist, kcal } };
    }
    if (f[0] === "e" && f.length === 2 && /^\d+$/.test(f[1])) return { type: "e", count: +f[1] };
    if (f[0] === "n") return { type: "n" };
    return null;
  }

  const pad = n => String(n).padStart(2, "0");
  const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  // Unix seconds of local midnight for "YYYY-MM-DD".
  function midnight(key) {
    const [y, m, d] = key.split("-").map(Number);
    return Math.floor(new Date(y, m - 1, d).getTime() / 1000);
  }

  // Sum records into per-day rows (for the spreadsheet) and per-hour rows (for Health).
  function aggregate(records) {
    const days = new Map(), hours = new Map();
    for (const r of records) {
      const d = new Date(r.ts * 1000), key = dateKey(d);
      let day = days.get(key);
      if (!day) days.set(key, day = { date: key, steps: 0, dist: 0, kcal: 0, walkSec: 0 });
      day.steps += r.steps; day.dist += r.dist; day.kcal += r.kcal;
      if (r.steps * 60 / r.dur >= WALK_CADENCE) day.walkSec += r.dur;

      const h = new Date(d); h.setMinutes(0, 0, 0);
      const hts = Math.floor(h.getTime() / 1000);
      let hour = hours.get(hts);
      if (!hour) hours.set(hts, hour = { ts: hts, label: `${key} ${pad(h.getHours())}:00`, steps: 0, dist: 0, kcal: 0 });
      hour.steps += r.steps; hour.dist += r.dist; hour.kcal += r.kcal;
    }
    return {
      days: [...days.values()].sort((a, b) => a.date < b.date ? -1 : 1).map(d => ({
        date: d.date,
        steps: d.steps,
        distance_km: Math.round(d.dist) / 1000,
        active_kcal: Math.round(d.kcal * 10) / 10,
        walk_minutes: Math.round(d.walkSec / 60)
      })),
      hours: [...hours.values()].sort((a, b) => a.ts - b.ts)
    };
  }

  // Hours that are finished and not yet sent to Health.
  function pendingHours(hours, afterTs, nowTs) {
    return hours.filter(h => h.ts > afterTs && h.ts + 3600 <= nowTs);
  }

  // One line per hour for the Shortcut: "YYYY-MM-DD HH:00,steps,km,kcal"
  function healthText(hours) {
    return hours.map(h => `${h.label},${h.steps},${(h.dist / 1000).toFixed(3)},${h.kcal.toFixed(1)}`).join("\n");
  }

  const api = { parseLine, dateKey, midnight, aggregate, pendingHours, healthText };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HKCore = api;
})(typeof self !== "undefined" ? self : this);

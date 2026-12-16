(function (back) {
  var F = "hksync.json", S = require("Storage");
  var s = Object.assign({ height: 170, weight: 65, cal: 100, goal: 8000 }, S.readJSON(F, 1) || {});
  function save() {
    S.writeJSON(F, s);
    try { require("hksync").reload(); } catch (e) {}
  }
  E.showMenu({
    "": { title: "HealthKit Sync" },
    "< Back": back,
    "Step goal": { value: s.goal, min: 1000, max: 30000, step: 500, onchange: function (v) { s.goal = v; save(); } },
    "Height": { value: s.height, min: 100, max: 220, format: function (v) { return v + "cm"; }, onchange: function (v) { s.height = v; save(); } },
    "Weight": { value: s.weight, min: 30, max: 200, format: function (v) { return v + "kg"; }, onchange: function (v) { s.weight = v; save(); } },
    "Stride cal.": { value: s.cal, min: 70, max: 130, format: function (v) { return v + "%"; }, onchange: function (v) { s.cal = v; save(); } }
  });
})

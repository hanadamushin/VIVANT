(function (back) {
  var F = "vbat.json", S = require("Storage");
  var s = Object.assign({ hrm: 1, deepTh: 150, lightTh: 300 }, S.readJSON(F, 1) || {});
  var lvl;
  try { lvl = require("vbat").status().lvl; } catch (e) { lvl = 70; }
  function save() {
    S.writeJSON(F, s);
    try { require("vbat").reload(); } catch (e) { }
  }
  E.showMenu({
    "": { title: "Vital Battery" },
    "< Back": back,
    "Sleep HR": { value: !!s.hrm, onchange: function (v) { s.hrm = v ? 1 : 0; save(); } },
    "Still below": { value: s.lightTh, min: 100, max: 800, step: 25, onchange: function (v) { s.lightTh = v; save(); } },
    "Deep below": { value: s.deepTh, min: 50, max: 600, step: 25, onchange: function (v) { s.deepTh = v; save(); } },
    "Set level": {
      value: lvl, min: 5, max: 100, step: 5, format: function (v) { return v + "%"; },
      onchange: function (v) { try { require("vbat").set(v); } catch (e) { } }
    }
  });
})

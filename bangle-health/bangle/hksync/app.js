{
  // Today's steps with a goal bar, distance / energy, and a 24-hour bar chart.
  // Written against Espruino, not a browser: no toLocaleString, no Array.fill, no {n} in regexes.
  const h = require("hksync");
  const R = Bangle.appRect;
  let fmt = function (n) {
    var s = "" + n, r = "";
    while (s.length > 3) { r = "," + s.substr(s.length - 3) + r; s = s.substr(0, s.length - 3); }
    return s + r;
  };
  let draw = function () {
    var t = h.today(), x1 = R.x + 6, x2 = R.x2 - 6, y = R.y, i;
    g.reset().clearRect(R.x, R.y, R.x2, R.y2);

    g.setFontAlign(-1, -1).setFont("Vector", 34).drawString(fmt(t.steps), x1, y + 4);
    g.setFontAlign(1, 1).setFont("6x8", 1).drawString("steps", x2, y + 36);

    var p = Math.min(1, t.steps / t.goal);
    g.drawRect(x1, y + 42, x2, y + 48);
    if (p > 0) g.setColor(0, 1, 0).fillRect(x1 + 1, y + 43, x1 + 1 + Math.round((x2 - x1 - 2) * p), y + 47);
    g.setColor(g.theme.fg);

    g.setFont("Vector", 17).setFontAlign(-1, -1).drawString((t.dist / 1000).toFixed(2) + " km", x1, y + 54);
    g.setFontAlign(1, -1).drawString(Math.round(t.kcal) + " kcal", x2, y + 54);

    var cx = R.x + 4, base = R.y2 - 12, ch = base - (y + 80), max = 200, hr = new Date().getHours();
    for (i = 0; i < 24; i++) if (t.hours[i] > max) max = t.hours[i];
    for (i = 0; i < 24; i++) {
      var bh = Math.round(t.hours[i] / max * ch);
      if (t.hours[i] > 0) {
        if (bh < 2) bh = 2;
        if (i == hr) g.setColor(1, 0, 0);
        else if (g.theme.dark) g.setColor(0, 1, 1);
        else g.setColor(0, 0, 1);
        g.fillRect(cx + i * 7, base - bh, cx + i * 7 + 4, base - 1);
      }
    }
    g.setColor(g.theme.fg).fillRect(cx, base, cx + 166, base);
    g.setFont("6x8", 1).setFontAlign(0, -1);
    for (i = 0; i < 24; i += 6) g.drawString("" + i, cx + i * 7 + 2, base + 3);
  };
  Bangle.loadWidgets();
  Bangle.drawWidgets();
  Bangle.setUI({ mode: "custom", back: function () { load(); } });
  draw();
  setInterval(draw, 10000);
}

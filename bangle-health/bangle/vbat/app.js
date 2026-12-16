{
  // Level with a bar, what drained it today, last night's sleep, and the wake-up level of recent nights.
  // Written against Espruino, not a browser.
  const v = require("vbat");
  const R = Bangle.appRect;
  let col = function (l) {
    if (l > 60) g.setColor(0, 1, 0); else if (l > 30) g.setColor(1, 1, 0); else g.setColor(1, 0, 0);
  };
  let hm = function (m) { return Math.floor(m / 60) + ":" + ("0" + (m % 60)).slice(-2); };
  let draw = function () {
    var s = v.status(), x1 = R.x + 6, x2 = R.x2 - 6, y = R.y, n = s.night, i;
    g.reset().clearRect(R.x, R.y, R.x2, R.y2);

    g.setFontAlign(-1, -1).setFont("Vector", 40).drawString(s.lvl + "%", x1, y + 2);
    g.setFontAlign(1, -1).setFont("6x8", 1).drawString(s.rest ? "RESTING" : "AWAKE", x2, y + 6);
    if (s.rest) g.drawString("+" + Math.round(s.gain) + "%", x2, y + 18);
    else if (s.unk) g.drawString("not worn?", x2, y + 18);

    g.drawRect(x1, y + 44, x2, y + 52);
    col(s.lvl);
    g.fillRect(x1 + 2, y + 46, x1 + 2 + Math.round((x2 - x1 - 4) * s.lvl / 100), y + 50);
    g.setColor(g.theme.fg);

    g.setFont("6x8", 1).setFontAlign(-1, -1);
    g.drawString("Today  -" + Math.round(s.base + s.act) + "%  (move -" + Math.round(s.act) + "%)", x1, y + 58);
    if (n) {
      g.drawString("Sleep  " + hm(n.m) + "  deep " + Math.round(100 * n.d / n.m) + "%", x1, y + 72);
      g.drawString("       +" + Math.round(n.g) + "%" + (n.hn ? "  HR " + Math.round(n.hs / n.hn) : ""), x1, y + 84);
    } else {
      g.drawString("No sleep recorded yet", x1, y + 72);
    }

    // wake-up level of up to 7 recent nights, newest on the right
    var nights = s.hist.filter(function (h) { return h.m >= 180; }).slice(-7);
    var base = R.y2 - 12, top = y + 100, ch = base - top;
    for (i = 0; i < nights.length; i++) {
      var h = nights[i], bx = x1 + i * 23, bh = Math.max(2, Math.round(h.l / 100 * ch));
      col(h.l);
      g.fillRect(bx, base - bh, bx + 17, base - 1);
      g.setColor(g.theme.fg).setFontAlign(0, -1).drawString("" + new Date(h.e * 1000).getDate(), bx + 9, base + 3);
    }
    g.fillRect(x1, base, x2, base);
  };
  Bangle.loadWidgets();
  Bangle.drawWidgets();
  Bangle.setUI({ mode: "custom", back: function () { load(); } });
  draw();
  setInterval(draw, 60000);
}

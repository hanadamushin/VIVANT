(function () {
  // Small battery outline with the level underneath.
  WIDGETS.vbat = {
    area: "tr", width: 26,
    draw: function () {
      var l = require("vbat").status().lvl, x = this.x, y = this.y;
      g.reset().clearRect(x, y, x + 25, y + 23);
      g.drawRect(x + 1, y + 2, x + 21, y + 12).fillRect(x + 22, y + 5, x + 23, y + 9);
      if (l > 60) g.setColor(0, 1, 0); else if (l > 30) g.setColor(1, 1, 0); else g.setColor(1, 0, 0);
      g.fillRect(x + 3, y + 4, x + 3 + Math.round(16 * l / 100), y + 10);
      g.setColor(g.theme.fg).setFont("6x8", 1).setFontAlign(0, -1).drawString("" + l, x + 12, y + 15);
    }
  };
})();

{
  const h = require("hksync");
  const R = Bangle.appRect;
  let draw = function () {
    let t = h.today(), cx = R.x + R.w / 2, y = R.y + 8;
    g.reset().clearRect(R).setFontAlign(0, -1);
    g.setFont("Vector", 38).drawString(t.steps, cx, y);
    g.setFont("6x8", 2).drawString("steps", cx, y + 38);
    g.setFont("Vector", 22);
    g.drawString((t.dist / 1000).toFixed(2) + " km", cx, y + 64);
    g.drawString(Math.round(t.kcal) + " kcal", cx, y + 90);
    g.setFont("6x8", 2).drawString(NRF.getSecurityStatus().connected ? "BT connected" : "BT waiting", cx, y + 122);
  };
  Bangle.loadWidgets();
  Bangle.drawWidgets();
  Bangle.setUI({ mode: "custom", back: function () { load(); } });
  draw();
  setInterval(draw, 10000);
}

// Builds dist/install.js: paste it into the Espruino Web IDE (right-hand editor,
// upload to RAM) to install the app without a custom App Loader.
const fs = require("fs"), path = require("path");
const dir = path.join(__dirname, "..", "hksync");
const meta = JSON.parse(fs.readFileSync(path.join(dir, "metadata.json"), "utf8"));
let js = 'var S=require("Storage");\n';
for (const f of meta.storage) {
  const src = fs.readFileSync(path.join(dir, f.url), "utf8");
  js += `S.write(${JSON.stringify(f.name)},${f.evaluate ? src.trim() : JSON.stringify(src)});\n`;
}
const info = {
  id: meta.id, name: meta.shortName, src: "hksync.app.js", icon: "hksync.img",
  version: meta.version, tags: meta.tags,
  files: meta.storage.map(f => f.name).concat("hksync.info").join(","),
  data: "hksync.json"
};
js += `S.writeJSON("hksync.info",${JSON.stringify(info)});\n`;
js += 'print("hksync installed - rebooting");setTimeout(function(){load();},500);\n';
fs.mkdirSync(path.join(__dirname, "..", "dist"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "..", "dist", "install.js"), js);
console.log("dist/install.js", js.length, "bytes");

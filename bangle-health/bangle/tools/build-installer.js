// Builds an installer to paste into the Espruino Web IDE (right-hand editor, upload to RAM),
// so an app can be installed without a custom App Loader.
//   node tools/build-installer.js          -> dist/install.js       (hksync)
//   node tools/build-installer.js vbat     -> dist/install-vbat.js
const fs = require("fs"), path = require("path");
const id = process.argv[2] || "hksync";
const dir = path.join(__dirname, "..", id);
const meta = JSON.parse(fs.readFileSync(path.join(dir, "metadata.json"), "utf8"));
let js = 'var S=require("Storage");\n';
for (const f of meta.storage) {
  const src = fs.readFileSync(path.join(dir, f.url), "utf8");
  js += `S.write(${JSON.stringify(f.name)},${f.evaluate ? src.trim() : JSON.stringify(src)});\n`;
}
const info = {
  id: meta.id, name: meta.shortName, src: id + ".app.js", icon: id + ".img",
  version: meta.version, tags: meta.tags,
  files: meta.storage.map(f => f.name).concat(id + ".info").join(","),
  data: meta.data.filter(d => d.name).map(d => d.name).join(",")
};
js += `S.writeJSON(${JSON.stringify(id + ".info")},${JSON.stringify(info)});\n`;
js += `print(${JSON.stringify(id + " installed - rebooting")});setTimeout(function(){load();},500);\n`;
const file = id == "hksync" ? "install.js" : `install-${id}.js`;
fs.mkdirSync(path.join(__dirname, "..", "dist"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "..", "dist", file), js);
console.log("dist/" + file, js.length, "bytes");

// Checks that every text is translated, and that no translation is left over.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const app = path.join(root, "app");
const list = (...folder) => fs.readdirSync(path.join(root, ...folder)).map((file) => path.join(root, ...folder, file));

const used = new Set();
function readTemplate(src, i) {
  let key = "";
  let n = 0;
  while (src[i] !== "`") {
    if (src.startsWith("${", i)) {
      key += `{${n++}}`;
      for (let depth = 1, j = (i += 2); depth; i = ++j) {
        if (src[j] === "`") j = readTemplate(src, j + 1).end;
        else if (src[j] === "{") depth++;
        else if (src[j] === "}") depth--;
      }
    } else key += src[i++];
  }
  return { key, end: i };
}
const languages = Object.fromEntries(
  fs.readdirSync(path.join(app, "lang")).map((f) => [f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(app, "lang", f)))]),
);
const known = new Set(Object.values(languages).flatMap(Object.keys));

const failures = [];
const fail = (...text) => failures.push(text.join(" "));
for (const file of [...list("app", "js"), ...list("phone", "web", "js"), ...list("android", "web", "js")]) {
  const src = fs.readFileSync(file, "utf8").replace(/^\s*\/\/.*$/gm, "");
  for (const m of src.matchAll(/(?<![\w$])t`/g)) used.add(readTemplate(src, m.index + 2).key);
  // Texts passed to tr() are plain strings.
  for (const [, text] of src.matchAll(/"((?:[^"\\\n]|\\.)+)"/g)) if (known.has(text)) used.add(text);
}
for (const file of ["app/index.html", "app/login.html", "android/web/offline.html"]) {
  const html = fs.readFileSync(path.join(root, file), "utf8").replace(/<head>[^]*<\/head>/, "");
  const texts = [...html.matchAll(/>([^<>]+)</g), ...html.matchAll(/(?:placeholder|aria-label)="([^"]+)"/g)];
  for (const [, text] of texts) used.add(text.trim().replace(/\s+/g, " ").replace(/&#10;/g, "\n"));
}
const SAME = ["", "192.168.1.20:8344", "‹", "›", "Not Evil Budget", "(AGPL-3.0)", "Deutsch", "English", "Español", "Français", "Italiano", "Português"];
SAME.forEach((text) => used.delete(text));

const placeholders = (s) => (s.match(/\{\d\}/g) ?? []).sort().join();
for (const [lang, texts] of Object.entries(languages)) {
  for (const key of used) {
    if (!texts[key]) fail(lang, "missing:", key);
    else if (placeholders(key) !== placeholders(texts[key])) fail(lang, "placeholders differ:", key);
  }
  for (const key of Object.keys(texts)) if (!used.has(key)) fail(lang, "unused:", key);
}
console.log(failures.length ? failures.join("\n") : `ok   ${used.size} texts in ${Object.keys(languages).length} translations`);
process.exitCode = failures.length ? 1 : 0;

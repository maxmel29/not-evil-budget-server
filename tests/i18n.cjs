// Checks that every text is translated, and that no translation is left over.
const fs = require("fs");
const path = require("path");
const app = path.join(__dirname, "..", "app");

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
for (const file of fs.readdirSync(path.join(app, "js"))) {
  const src = fs.readFileSync(path.join(app, "js", file), "utf8").replace(/^\s*\/\/.*$/gm, "");
  for (const m of src.matchAll(/(?<![\w$])t`/g)) used.add(readTemplate(src, m.index + 2).key);
  // Texts passed to tr() are plain strings.
  for (const [, text] of src.matchAll(/"((?:[^"\\\n]|\\.)+)"/g)) if (known.has(text)) used.add(text);
}
for (const file of ["index.html", "login.html"]) {
  const html = fs.readFileSync(path.join(app, file), "utf8").replace(/<head>[^]*<\/head>/, "");
  const texts = [...html.matchAll(/>([^<>]+)</g), ...html.matchAll(/(?:placeholder|aria-label)="([^"]+)"/g)];
  for (const [, text] of texts) used.add(text.trim().replace(/\s+/g, " ").replace(/&#10;/g, "\n"));
}
const SAME = ["", "‹", "›", "Not Evil Budget", "(AGPL-3.0)", "Deutsch", "English", "Español", "Français", "Italiano", "Português"];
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

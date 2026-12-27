// Starts the server with an empty data folder and opens the app in a browser. Used by the other tests.
// Needs Playwright: npm install --no-save playwright && npx playwright install chromium
// BROWSER=webkit uses another browser, CHROMIUM=/path a Chromium that is already installed.
const playwright = require("playwright");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawn } = require("child_process");

exports.day = (ago) => new Date(Date.now() - ago * 864e5).toLocaleDateString("sv", { timeZone: "Europe/Berlin" });

exports.same = (got, want, text) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "ok  " : "FAIL", text, ok ? "" : `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  if (!ok) process.exitCode = 1;
};

const browserName = process.env.BROWSER ?? "chromium";
const launch = () =>
  playwright[browserName].launch({ executablePath: browserName === "chromium" ? process.env.CHROMIUM : undefined });
exports.launch = launch;

// The version without a server on a plain web server, in a subfolder as on GitHub Pages.
exports.servePhone = async (port) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "budget-phone-"));
  const folder = path.join(tmp, "dist");
  const build = () => execFileSync("python3", [path.join(__dirname, "..", "phone", "build.py"), folder]);
  build();
  const types = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", png: "image/png", woff2: "font/woff2" };
  let server;
  const start = () =>
    new Promise((done) => {
      server = http.createServer((req, res) => {
        const name = new URL(req.url, "http://x").pathname.replace("/budget/", "") || "index.html";
        const file = path.join(folder, name);
        if (!file.startsWith(folder) || !fs.existsSync(file)) return res.writeHead(404).end();
        res.writeHead(200, { "Content-Type": types[name.split(".").pop()] ?? "text/plain" }).end(fs.readFileSync(file));
      });
      server.listen(port, "127.0.0.1", done);
    });
  const stop = () => {
    server.closeAllConnections();
    return new Promise((done) => server.close(done));
  };
  await start();
  const remove = () => fs.rmSync(tmp, { recursive: true });
  return { url: `http://127.0.0.1:${port}/budget`, tmp, folder, build, start, stop, remove };
};

exports.run = async (port, options, test) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "budget-test-"));
  const url = `http://127.0.0.1:${port}`;
  const env = { ...process.env, BUDGET_DATA: path.join(tmp, "data"), BUDGET_PORT: port, BUDGET_HOST: "127.0.0.1", TZ: "Europe/Berlin" };
  let server;
  const startServer = async () => {
    server = spawn("python3", [path.join(__dirname, "..", "server.py")], { env, stdio: ["ignore", "ignore", "inherit"] });
    while (!(await fetch(`${url}/healthz`).catch(() => null))) await new Promise((done) => setTimeout(done, 50));
  };
  await startServer();
  const browser = await launch();
  try {
    const context = await browser.newContext({ timezoneId: "Europe/Berlin", locale: "en-GB", ...options });
    context.setDefaultTimeout(6000);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const open = async (hash = "add", p = page) => {
      await p.goto("about:blank");
      await p.goto(`${url}/#${hash}`);
      await p.waitForSelector("main:not(.loading)");
      if (hash === "settings") await p.evaluate(() => document.querySelectorAll("#view-settings details").forEach((d) => (d.open = true)));
    };
    const docs = () => page.evaluate(async () => (await (await fetch("/api/data")).json()).docs);
    const toast = (text) => page.locator("#toast", { hasText: text }).waitFor();
    const setPassword = async () => {
      await page.goto(url);
      await page.fill("[name=password]", "test-password");
      await page.fill("[name=repeat]", "test-password");
      await page.click("#login button");
      await page.waitForSelector("main:not(.loading)");
    };
    await test({ page, context, url, tmp, errors, open, docs, toast, setPassword, startServer, killServer: () => server.kill("SIGKILL") });
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  }
  await browser.close();
  server.kill();
  fs.rmSync(tmp, { recursive: true });
};

// Like run(), but for the version without a server.
exports.runPhone = async (port, options, test) => {
  const phone = await exports.servePhone(port);
  const browser = await launch();
  try {
    const context = await browser.newContext({ timezoneId: "Europe/Berlin", locale: "en-GB", ...options });
    context.setDefaultTimeout(6000);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const open = async (hash = "add", p = page) => {
      await p.goto("about:blank");
      await p.goto(`${phone.url}/#${hash}`);
      await p.waitForSelector("main:not(.loading)");
      if (hash === "settings") await p.evaluate(() => document.querySelectorAll("#view-settings details").forEach((d) => (d.open = true)));
    };
    const docs = (p = page) => p.evaluate(async () => (await (await import("/budget/js/backend.js")).load()).docs);
    const toast = (text) => page.locator("#toast", { hasText: text }).waitFor();
    await test({ ...phone, page, context, errors, open, docs, toast, setPassword: () => open() });
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  }
  await browser.close();
  await phone.stop().catch(() => {});
  phone.remove();
};

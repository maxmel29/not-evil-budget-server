// Starts the server with an empty data folder and opens the app in a browser. Used by e2e.cjs and flows.cjs.
// Needs Playwright: npm install --no-save playwright && npx playwright install chromium
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

exports.day = (ago) => new Date(Date.now() - ago * 864e5).toLocaleDateString("sv", { timeZone: "Europe/Berlin" });

exports.same = (got, want, text) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "ok  " : "FAIL", text, ok ? "" : `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  if (!ok) process.exitCode = 1;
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
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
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

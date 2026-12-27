// The native app in an emulator: storage, file dialogs, offline, connection to a server, update.
// Needs android/build/budget.apk and a running emulator. See emulator.sh.
const { _android } = require("playwright");
const { execFileSync, spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { day, same } = require("./browser.cjs");

const APP = "io.github.maxmel29.budget";
const apk = path.join(__dirname, "..", "android", "build", "budget.apk");
const shots = path.join(__dirname, "output");
const adb = (...args) => execFileSync("adb", args, { encoding: "utf8", maxBuffer: 1e8 });
const shell = (...args) => adb("shell", ...args);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (what, fn, seconds = 30) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
    // Some calls never answer while the app starts, so each attempt gets 10 seconds.
    const found = await Promise.race([fn().catch(() => null), sleep(10000)]);
    if (found) return found;
    await sleep(500);
  }
  throw new Error(`Timeout: ${what}`);
};

const screenshot = (name) => fs.writeFileSync(path.join(shots, `android-${name}.png`), execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1e8 }));

// Taps a text or description in the dialogs of the system.
const tap = (label) =>
  until(`tap ${label}`, async () => {
    shell("uiautomator", "dump", "/sdcard/ui.xml");
    const nodes = shell("cat", "/sdcard/ui.xml").match(/<node [^>]*>/g);
    const node = nodes.find((n) => new RegExp(`(?:text|content-desc)="${label}"`, "i").test(n));
    const [x1, y1, x2, y2] = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number);
    shell("input", "tap", String((x1 + x2) / 2), String((y1 + y2) / 2));
    return true;
  });

async function main() {
  fs.mkdirSync(shots, { recursive: true });
  let device;
  let page;
  // The page changes whenever the app starts again, so look for the one that is ready.
  const find = (selector) =>
    until(`page with ${selector}`, async () => {
      [device] = await _android.devices();
      const view = await device.webView({ pkg: APP }, { timeout: 5000 });
      const first = await view.page();
      for (const p of first.context().pages().reverse()) {
        if (await p.isVisible(selector, { timeout: 1000 }).catch(() => false)) return (page = p);
      }
    }, 60);
  const start = async (selector = "#rest") => {
    shell("am", "force-stop", APP);
    await sleep(500);
    shell("am", "start", "-W", "-n", `${APP}/.MainActivity`);
    await find(selector);
  };
  const go = async (hash) => {
    await page.evaluate((h) => (location.hash = h), hash);
    await page.waitForTimeout(300);
    if (hash === "settings") await page.evaluate(() => document.querySelectorAll("#view-settings details").forEach((d) => (d.open = true)));
  };
  const toast = (text) => page.locator("#toast", { hasText: text }).waitFor({ timeout: 15000 });
  const docs = () => page.evaluate(async () => (await (await import("/js/backend.js")).load(null)).docs);
  const entries = async () => Object.keys(await docs()).filter((k) => k.startsWith("lists/expenses/")).length;
  const spend = async (amount) => {
    await go("add");
    await page.fill("#entry [name=amount]", amount);
    await page.click("#targets [value=eating]");
    await toast("added");
  };
  const saved = () => shell("ls", "/sdcard/Download").split("\n").filter((f) => f.startsWith("not-evil-budget-backup"));
  const backUp = async () => {
    const before = saved();
    await go("settings");
    await page.click("#backup");
    await tap("save");
    await toast("Backup saved");
    const [name] = saved().filter((f) => !before.includes(f));
    return JSON.parse(shell("cat", `"/sdcard/Download/${name}"`));
  };
  const airplane = async (on) => {
    shell("cmd", "connectivity", "airplane-mode", on ? "enable" : "disable");
    await sleep(on ? 2000 : 8000);
  };

  adb("install", "-r", apk);
  await start();
  screenshot("start");
  same(await page.evaluate(() => typeof nativeStorage), "object", "app starts with its own storage");
  await go("settings");
  same([await page.isVisible("#connect"), await page.isVisible("#connected")], [true, false], "app offers a connection");
  const reached = await page.evaluate(async () => {
    const image = new Image();
    const loaded = new Promise((done) => ((image.onload = () => done(true)), (image.onerror = () => done(false))));
    image.src = "https://github.com/favicon.ico";
    return [await loaded, await fetch("https://github.com").then(() => true, () => false)];
  });
  same(reached, [false, false], "without a server nothing goes to the internet");

  const expenses = Array.from({ length: 3000 }, (_, i) => ({
    id: `t${i}`,
    date: day(i % 300),
    amount: 5.25 + (i % 7),
    category: ["groceries", "shopping", "other"][i % 3],
    what: `Shop "${i % 9}" äöü €`,
    created: i,
  }));
  const settings = { start: day(0).slice(0, 7), fund: 222, budgets: { groceries: 5000, eating: 100, shopping: 5000, transport: 90, other: 5000 } };
  const backup = { app: "not-evil-budget", version: 1, date: day(0), expenses, received: [], fixed: [], income: [], settings };
  const file = path.join(os.tmpdir(), "my-budget.json");
  fs.writeFileSync(file, JSON.stringify(backup));
  adb("push", file, "/sdcard/Download/my-budget.json");
  // Otherwise the file dialog may not show the file yet.
  shell("content", "call", "--uri", "content://media", "--method", "scan_volume", "--arg", "external_primary");
  await go("settings");
  await page.click("#restore");
  await tap("my-budget.json");
  await page.click("#ask-yes");
  await toast("restored");
  same(await entries(), 3000, "restore 3000 entries with the file dialog");

  await go("add");
  same(await page.isVisible("#backup-due"), true, "asks for a backup");
  await spend("12.50");
  screenshot("add");
  const exported = await backUp();
  const sorted = (list) => list.map((e) => JSON.stringify(Object.entries(e).sort())).sort();
  same(sorted(exported.expenses.filter((e) => e.id.startsWith("t"))), sorted(expenses), "backup with the file dialog has every entry unchanged");
  await page.click("#backup");
  await sleep(2000);
  shell("input", "keyevent", "BACK");
  await sleep(500);
  shell("input", "keyevent", "BACK");
  await toast("Backup not saved");
  same(true, true, "cancelled backup is reported");

  // With little memory, the system stops the app while the file dialog is open.
  shell("settings", "put", "global", "always_finish_activities", "1");
  const earlier = saved();
  await go("settings");
  await page.click("#backup");
  await tap("save");
  await until("file", async () => saved().length > earlier.length);
  await sleep(1000);
  const [late] = saved().filter((f) => !earlier.includes(f));
  same(JSON.parse(shell("cat", `"/sdcard/Download/${late}"`)).expenses.length, 3001, "backup is complete even if the app was stopped");
  shell("settings", "put", "global", "always_finish_activities", "0");
  await start();

  await go("add");
  const rest = await page.textContent("#rest");
  await airplane(true);
  await start();
  same([await page.textContent("#rest"), await entries()], [rest, 3001], "same data after a restart in airplane mode");
  await spend("1");
  await page.evaluate(() => (location.hash = "book"));
  await sleep(500);
  shell("input", "keyevent", "BACK");
  await page.waitForFunction(() => location.hash === "#add");
  same(true, true, "back button goes to the page before");
  shell("settings", "put", "system", "accelerometer_rotation", "0");
  shell("settings", "put", "system", "user_rotation", "1");
  await sleep(1500);
  same(await page.isVisible("#rest"), true, "turning the phone keeps the page");
  shell("settings", "put", "system", "user_rotation", "0");
  await airplane(false);

  adb("install", "-r", apk);
  await start();
  same(await entries(), 3002, "update keeps the data");

  // Connection to a server
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "budget-android-"));
  const env = { ...process.env, BUDGET_DATA: data, BUDGET_PORT: "8344" };
  let server;
  const startServer = async () => {
    server = spawn("python3", [path.join(__dirname, "..", "server.py")], { env, stdio: "ignore" });
    await until("server", async () => (await fetch("http://127.0.0.1:8344/healthz")).ok);
  };
  const connect = async (address) => {
    await go("settings");
    await page.fill("#connect [name=address]", address);
    await page.click("#connect button");
    await page.click("#ask-yes");
  };
  await connect("10.0.2.2:8399");
  await toast("No budget server");
  same(await entries(), 3002, "wrong address changes nothing");
  await startServer();
  // The emulator reaches this computer as 10.0.2.2. The port is added by the app.
  await connect("10.0.2.2");
  await find("#login [name=password]");
  screenshot("sign-in");
  await page.fill("[name=password]", "test-password");
  await page.fill("[name=repeat]", "test-password");
  await page.click("#login button");
  await page.waitForSelector("main:not(.loading)");
  same([await page.evaluate(() => typeof window.nativeStorage), await entries()], ["undefined", 0], "server page cannot reach the data on the phone");
  await spend("7");
  same(await entries(), 1, "entry is saved on the server");
  await go("settings");
  same(await page.textContent("#connected p"), "Connected to 10.0.2.2:8344. The data is on the server.", "settings show the connection");
  screenshot("connected");
  same((await backUp()).expenses.length, 1, "backup of the server data with the file dialog");
  await start();
  same(await entries(), 1, "still connected and signed in after a restart");
  server.kill();
  await sleep(500);
  await start("#retry");
  screenshot("offline");
  await startServer();
  await page.click("#retry");
  await find("#rest");
  same(await entries(), 1, "try again after the server was away");
  await go("settings");
  await page.click("#connected button");
  await page.click("#ask-yes");
  const ownPage = () => until("own page", async () => (await find("#rest")).url().startsWith("https://budget.invalid"));
  await ownPage();
  same(await entries(), 3002, "back to the data on the phone, unchanged");

  await connect("http://10.0.2.2:8344/#add");
  await until("server page", async () => (await find("#rest")).url().startsWith("http://10.0.2.2"));
  await go("settings");
  await page.click("#sign-out");
  await find("#disconnect");
  await page.click("#disconnect");
  await ownPage();
  same(await entries(), 3002, "way back from the sign-in page without the password");
  await start();
  same(await entries(), 3002, "also after a restart");
  await go("settings");
  await page.click("#wipe");
  await page.fill("#wipe-word", "DELETE");
  await page.click("#wipe-ok");
  await toast("deleted");
  same(await docs(), {}, "delete everything");
  server.kill();
}

main().then(() => process.exit()).catch((e) => {
  console.error(e);
  try {
    screenshot("error");
    console.error(adb("logcat", "-d", "-t", "150", "*:W"));
  } catch {}
  process.exit(1);
});

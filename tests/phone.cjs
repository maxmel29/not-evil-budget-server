// The version without a server: storage, offline start, update, backup and the way to a server and back.
// Run: node tests/phone.cjs
const fs = require("fs");
const path = require("path");
const { day, run, runPhone, same } = require("./browser.cjs");

const phone = { viewport: { width: 390, height: 664 }, deviceScaleFactor: 3, hasTouch: true, serviceWorkers: "allow" };
const expenses = Array.from({ length: 2500 }, (_, i) => ({
  id: `t${i}`,
  date: day(i % 300),
  amount: 5 + (i % 7),
  category: ["groceries", "shopping", "other"][i % 3],
  what: `Shop ${i % 9}`,
  created: i,
}));
const settings = { start: day(0).slice(0, 7), fund: 222, budgets: { groceries: 5000, eating: 100, shopping: 5000, transport: 90, other: 5000 } };
const backup = { app: "not-evil-budget", version: 1, date: day(0), expenses, received: [], fixed: [], income: [], settings };
const sorted = (file) => file.expenses.map((e) => JSON.stringify(Object.entries(e).sort())).sort();
let exported;

const restore = async ({ page, open }, file) => {
  await open("settings");
  await page.setInputFiles("#restore-file", file);
  await page.click("#ask-yes");
};
const spend = async (page, amount) => {
  await page.fill("#entry [name=amount]", amount);
  await page.click("#targets [value=eating]");
  await page.locator("#toast", { hasText: "added" }).waitFor();
};

async function onPhone() {
  await runPhone(8129, phone, async (app) => {
    const { page, context, url, tmp, folder, errors, open, docs, toast, build, start, stop } = app;
    const rest = (p = page) => p.textContent("#rest");
    const lists = async () => Object.keys(await docs()).filter((k) => k.startsWith("lists/")).length;

    await open();
    same(await page.isVisible("#install"), false, "app starts without a sign-in");
    await open("settings");
    const visible = await page.evaluate(() => [...document.querySelectorAll("[data-server]")].filter((e) => e.checkVisibility()).length);
    same(visible, 0, "nothing about a server is shown");
    same([await page.isVisible("#connect-web"), await page.isVisible("#connect")], [true, false], "browser version explains how to use a server");

    const broken = path.join(tmp, "broken.json");
    for (const [name, change] of Object.entries({
      "an amount as text": { amount: "5" },
      "a broken date": { date: "5.1.2027" },
      "a broken id": { id: "a/b" },
      "a missing name": { what: undefined },
    })) {
      fs.writeFileSync(broken, JSON.stringify({ ...backup, expenses: [expenses[0], { ...expenses[1], ...change }] }));
      await restore(app, broken);
      await toast("did not work");
      same(Object.keys(await docs()), [], `backup with ${name} changes nothing`);
    }

    const bad = Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname, "broken-settings.json"))));
    for (const [key, value] of bad.flatMap(([key, values]) => values.map((value) => [key, value]))) {
      fs.writeFileSync(broken, JSON.stringify({ ...backup, settings: { ...settings, [key]: value } }));
      await restore(app, broken);
      await toast("did not work");
      same(Object.keys(await docs()), [], `backup with ${key} as ${JSON.stringify(value)} changes nothing`);
    }
    fs.writeFileSync(broken, JSON.stringify({ ...backup, fixed: [{ id: "f", name: "Rent", amount: 1, every: 1, day: "<i>" }] }));
    await restore(app, broken);
    await toast("did not work");
    same(Object.keys(await docs()), [], "backup with a broken day changes nothing");
    fs.writeFileSync(broken, JSON.stringify({ ...backup, expenses: [], settings: { lang: "xx", currency: "ABC", pots: [{ id: '"><i class="injected">', name: "Trip", kind: "goal", amount: 100 }] } }));
    await restore(app, broken);
    await toast("restored");
    await open();
    same(await rest(), "€0", "unknown language and currency do no harm");
    await page.fill("#entry [name=amount]", "5");
    await page.click("#kind [value=received]");
    await page.click("#targets [value=pot]");
    same([await page.locator("dialog[open] .target", { hasText: "Trip" }).count(), await page.locator(".injected").count()], [1, 0], "HTML in a backup stays text");
    await page.evaluate(async () => (await import("/budget/js/backend.js")).wipe());

    const file = path.join(tmp, "backup.json");
    fs.writeFileSync(file, JSON.stringify(backup));
    await restore(app, file);
    await toast("restored");
    same(await lists(), 2500, "restore 2500 entries");
    await open();
    same(await page.isVisible("#backup-due"), true, "asks for a backup");
    await page.click("#backup-due a");
    await page.waitForSelector("#backup", { state: "visible" });
    await page.evaluate(() => (navigator.canShare = undefined));
    let [download] = await Promise.all([page.waitForEvent("download"), page.click("#backup")]);
    await toast("Backup saved");
    same(sorted(JSON.parse(fs.readFileSync(await download.path()))), sorted(backup), "backup has every entry unchanged");
    await open();
    same(await page.isVisible("#backup-due"), false, "no reminder after a backup");

    const second = await context.newPage();
    await open("add", second);
    await spend(second, "3");
    const other = await rest(second);
    await second.close();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForFunction((text) => document.getElementById("rest").textContent === text, other);
    same(await rest(), other, "two open windows stay in sync");

    // Offline
    await page.evaluate(() => navigator.serviceWorker.ready);
    const names = () => page.evaluate(() => caches.keys());
    const [version] = await names();
    await stop();
    await open();
    same(await rest(), other, "opens offline with the same data");
    await spend(page, "12.50");
    await open("settings");
    await page.selectOption("#lang", "de");
    await page.waitForFunction(() => document.documentElement.lang === "de");
    await page.selectOption("#lang", "en");
    await page.waitForFunction(() => document.documentElement.lang === "en");
    await open("book");
    same([await lists(), await page.evaluate(() => document.fonts.check("15px digits", "0"))], [2502, true], "works offline: save, language, font");

    // Update
    await start();
    build();
    const css = path.join(folder, "style.css");
    const worker = path.join(folder, "sw.js");
    fs.appendFileSync(css, "\n:root { --updated: 1; }\n");
    fs.writeFileSync(worker, fs.readFileSync(worker, "utf8").replace(/VERSION = "\w+"/, 'VERSION = "new"'));
    await page.evaluate(() => caches.open("another-site"));
    await open();
    for (let i = 0; i < 50 && (await names()).includes(version); i++) await page.waitForTimeout(100);
    await open();
    const updated = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--updated").trim());
    same([updated, (await names()).sort(), await lists()], ["1", ["another-site", "not-evil-budget-new"], 2502], "update keeps the data and other sites");

    await open("settings");
    await page.evaluate(() => (navigator.canShare = undefined));
    [download] = await Promise.all([page.waitForEvent("download"), page.click("#backup")]);
    exported = fs.readFileSync(await download.path(), "utf8");
    await toast("Backup saved");
    await page.click("#wipe");
    await page.fill("#wipe-word", "DELETE");
    await page.click("#wipe-ok");
    await toast("deleted");
    same(await docs(), {}, "delete everything");

    const addresses = await page.evaluate(async () => {
      const { serverAddress } = await import("/budget/js/connection.js");
      return ["192.168.1.20", " 192.168.1.20:9000 ", "http://192.168.1.20:9000/#add", "http://nas.local:80", "https://budget.example.org/x", "my nas", "javascript:alert(1)", "a@b", ""].map(
        serverAddress,
      );
    });
    same(
      addresses,
      ["http://192.168.1.20:8344", "http://192.168.1.20:9000", "http://192.168.1.20:9000", "http://nas.local", "https://budget.example.org", null, null, null, null],
      "server addresses",
    );
    same(errors.filter((e) => !/Failed to load|Could not connect|access control/i.test(e)), [], "no browser errors");

    // A browser that deletes the data of tabs
    const tab = await context.newPage();
    await tab.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: false }));
    await tab.goto(url + "/");
    await tab.waitForSelector("#install", { state: "visible" });
    same([await tab.isVisible("main"), await tab.isVisible("nav")], [false, false], "tab only shows how to install");
    const installed = await context.newPage();
    await installed.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
    await open("add", installed);
    same(await installed.isVisible("#install"), false, "installed app starts");
  });
}

async function toServer() {
  await run(8130, phone, async (app) => {
    const { page, tmp, open, docs, toast, setPassword, errors } = app;
    await setPassword();
    await open("settings");
    same(
      await page.evaluate(() => [...document.querySelectorAll("[data-phone], #connection")].filter((e) => e.checkVisibility()).length),
      0,
      "server version shows nothing about the phone version",
    );
    const file = path.join(tmp, "from-phone.json");
    fs.writeFileSync(file, exported);
    await restore(app, file);
    await toast("restored");
    same(Object.keys(await docs()).filter((k) => k.startsWith("lists/")).length, 2502, "move from the phone to a server");
    same(errors, [], "no browser errors on the server");
  });
}

onPhone().then(() => exported && toServer());

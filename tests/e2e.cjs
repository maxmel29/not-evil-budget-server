// The app on a phone with invented data: first start, restore, sync, backup, crash. Run: node tests/e2e.cjs
const fs = require("fs");
const path = require("path");
const { day, run, same } = require("./browser.cjs");

const phone = { viewport: { width: 390, height: 664 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

run(8127, phone, async ({ page, context, url, tmp, errors, open, docs, toast, setPassword, startServer, killServer }) => {
  const post = (path, body, headers = { "X-Budget-App": "1" }) =>
    fetch(url + path, { method: "POST", headers, body: JSON.stringify(body) }).then((r) => r.status);
  const wake = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const lists = async () => Object.keys(await docs()).filter((k) => k.startsWith("lists/")).length;
  const rest = (p = page) => p.textContent("#rest");
  const restore = async (file) => {
    await page.setInputFiles("#restore-file", file);
    await page.click("#ask-yes");
    await toast("restored");
  };

  same((await fetch(`${url}/api/data`)).status, 401, "data needs sign-in");
  same((await fetch(url, { redirect: "manual" })).status, 303, "app page redirects to sign-in");
  same(await post("/api/setup", { password: "test-password" }, {}), 403, "other sites cannot set the password");
  await setPassword();
  same((await page.textContent("#rest-label")).startsWith("Spent in"), true, "app starts empty and in English");
  same(await page.evaluate(() => document.fonts.check("15px digits", "0")), true, "font with the slashed zero is loaded");
  const written = await page.evaluate(async () => {
    const { money, amountInput, setLocale } = await import("/js/i18n.js");
    const { parseAmount } = await import("/js/util.js");
    const found = {};
    for (const lang of ["de", "es", "fr", "it", "pt", "en"]) {
      await setLocale(lang);
      const texts = [money(12345.6), amountInput(12345.6)];
      found[lang] = [...texts.map((s) => s.replace(/\s/g, " ")), ...texts.map(parseAmount)];
    }
    return found;
  });
  const numbers = [12345.6, 12345.6];
  const want = {
    de: ["12.345,60 €", "12345,60", ...numbers],
    es: ["12.345,60 €", "12345,60", ...numbers],
    fr: ["12 345,60 €", "12345,60", ...numbers],
    it: ["12.345,60 €", "12345,60", ...numbers],
    pt: ["12 345,60 €", "12345,60", ...numbers],
    en: ["€12,345.60", "12345.60", ...numbers],
  };
  same(written, want, "amounts are written and read as in each language");

  const typed = await page.evaluate(async () => {
    const { parseAmount } = await import("/js/util.js");
    return ["10+5", "5*3", "10/2", "1 234,50", "1'234.50", "€ 12.50", "12,50 €", "CHF 7", "1,2,3", "12,5,0", "0.125", "12.50 Fr.", "Fr. 12.50", "Fr. 5", ".5", "1.234,5", "1,234,567"].map(parseAmount);
  });
  same(typed, [null, null, null, 1234.5, 1234.5, 12.5, 12.5, 7, null, null, null, 12.5, 12.5, 5, 0.5, 1234.5, null], "sums and unclear numbers are refused");

  await open("settings");
  await page.fill("#bulk", "Rent; 5\nPhone; 6\nGym; 7");
  await page.dblclick("#bulk-add");
  await toast("added");
  await page.waitForTimeout(200);
  same(await lists(), 3, "a double click adds several fixed costs only once");
  await page.evaluate(async () => (await import("/js/store.js")).removeAll());
  const broken = path.join(tmp, "broken.json");
  const empty = { app: "not-evil-budget", version: 1, date: "2027-01-01", expenses: [], received: [], fixed: [], income: [], settings: {} };
  for (const change of [{ expenses: [null] }, { settings: null }, { settings: "x" }, { date: undefined }]) {
    fs.writeFileSync(broken, JSON.stringify({ ...empty, ...change }));
    await open("settings");
    await page.setInputFiles("#restore-file", broken);
    await toast("not a backup");
    same(await docs(), {}, `says that a file with ${Object.keys(change)[0]} as ${JSON.stringify(Object.values(change)[0])} is broken`);
  }
  await page.evaluate(async () => {
    const { saveSettings } = await import("/js/store.js");
    await saveSettings({ budgets: { groceries: 1 }, pots: [{ id: "p", kind: "goal", name: "W".repeat(30), amount: 1 }] });
  });
  await open();
  same(await page.evaluate(() => document.documentElement.scrollWidth), 390, "a long name does not widen the page");
  await page.evaluate(async () => (await import("/js/store.js")).removeAll());

  const month = day(0).slice(0, 7);
  const categories = ["groceries", "shopping", "other"];
  const expenses = Array.from({ length: 440 }, (_, i) => ({
    id: `t${i}`,
    date: day(Math.floor(i * 0.75)),
    amount: 5 + (i % 7),
    category: categories[i % 3],
    what: `Shop ${i % 9}`,
    created: i,
  }));
  const backup = {
    app: "not-evil-budget",
    version: 1,
    date: day(0),
    expenses,
    received: [{ id: "g1", date: day(0), amount: 11, type: "spend", what: "Test", created: 1 }],
    fixed: [{ id: "f1", name: "Rent", amount: 777, every: 1 }],
    income: [{ id: "i1", name: "Salary", amount: 1999, every: 1 }],
    settings: {
      start: month,
      savings: 100,
      fund: 222,
      budgets: { groceries: 1311, eating: 101, shopping: 1301, transport: 91, other: 1302 },
      pots: [{ id: "pot1", kind: "yearly", name: "Tyres", amount: 111 }],
    },
  };
  const file = path.join(tmp, "backup.json");
  fs.writeFileSync(file, JSON.stringify(backup));
  await open("settings");
  await restore(file);
  await page.click("#toast button");
  await page.waitForFunction(async () => Object.keys((await (await fetch("/api/data")).json()).docs).length === 1);
  same(await lists(), 0, "undo a restore");
  await open("settings");
  await restore(file);
  const { id, ...first } = expenses[0];
  same([await lists(), (await docs())[`lists/expenses/${id}`]], [443, first], "restore all entries unchanged");

  await open();
  const spent = expenses.filter((e) => e.date.startsWith(month)).reduce((n, e) => n + e.amount, 0);
  const before = await rest();
  same(Number(before.replace(/[^\d-]/g, "")), 4106 + 11 - spent, "left this month");
  same(await page.isVisible("#closing"), false, "months before the start month are not closed");
  const add = async (amount, category, p = page) => {
    await p.fill("#entry [name=amount]", amount);
    await p.click(`#targets [value=${category}]`);
    await p.locator("#toast", { hasText: "added" }).waitFor();
  };
  await add("12.50", "eating");
  const after = await rest();
  await page.click("#toast button");
  await page.waitForFunction((text) => document.getElementById("rest").textContent === text, before);
  same(after === before, false, "add and undo");
  await add("12.50", "eating");

  const second = await context.newPage();
  await open("add", second);
  await add("3", "transport", second);
  const other = await rest(second);
  await second.close();
  await wake();
  await page.waitForFunction((text) => document.getElementById("rest").textContent === text, other);
  same(await rest(), other, "second device in sync");

  await open("book");
  await page.click(".entry");
  await page.fill("#edit [name=amount]", "4");
  await page.click("#edit [value=ok]");
  await toast("Changed");
  const box = await page.locator(".entry").first().boundingBox();
  await page.mouse.move(box.x + 40, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 180, box.y + 22, { steps: 5 });
  await page.mouse.up();
  await page.click("#ask-yes");
  await toast("deleted");
  await page.click("#toast button");
  await page.waitForTimeout(300);
  same(await lists(), 445, "edit, swipe to delete and undo");

  await open("settings");
  await page.evaluate(() => (navigator.canShare = undefined));
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#backup")]);
  const exported = JSON.parse(fs.readFileSync(await download.path()));
  same(exported.expenses.length, 442, "back up everything");
  await toast("Backup saved");
  const [csv] = await Promise.all([page.waitForEvent("download"), page.click("#csv")]);
  const table = fs.readFileSync(await csv.path(), "utf8").split("\r\n");
  same([table.length, table[0]], [444, '\ufeff"Date";"Type";"Category";"What";"Amount";"Pot"'], "CSV table");

  killServer();
  await page.waitForTimeout(200);
  await wake();
  await page.waitForSelector("#offline", { state: "visible" });
  errors.length = 0;
  await startServer();
  await wake();
  await page.waitForSelector("#offline", { state: "hidden" });
  same(await lists(), 445, "nothing lost after a crash");

  const folder = path.join(tmp, "data", "backups");
  await page.waitForTimeout(300);
  const automatic = path.join(folder, fs.readdirSync(folder)[0]);
  const sorted = (file) => file.expenses.map((e) => JSON.stringify(Object.entries(e).sort())).sort();
  same(sorted(JSON.parse(fs.readFileSync(automatic))), sorted(exported), "server backup equals app backup");

  // A folder with the name of the temporary file makes the next backup fail.
  await open();
  same(await page.isVisible("#backup-failed"), false, "no warning while backups work");
  await add("1", "other");
  const today = await page.evaluate(() => new Date().toLocaleDateString("sv"));
  const blocked = path.join(folder, `not-evil-budget-backup-${today}.tmp`);
  fs.mkdirSync(blocked);
  killServer();
  await startServer();
  await wake();
  await page.waitForSelector("#backup-failed", { state: "visible" });
  same(await page.isVisible("#backup-failed"), true, "warning after a failed backup");
  fs.rmdirSync(blocked);
  killServer();
  await startServer();
  await wake();
  await page.waitForSelector("#backup-failed", { state: "hidden" });
  same(await page.isVisible("#backup-failed"), false, "warning goes when a backup works again");
  errors.length = 0;
  await open("settings");

  await page.click("#wipe");
  await page.fill("#wipe-word", "DELETE");
  await page.click("#wipe-ok");
  await toast("deleted");
  same(await docs(), {}, "delete everything");
  await open("settings");
  await restore(automatic);
  same(await lists(), 446, "restore from the server backup");

  // Two devices change the same list before they see each other's change.
  await open();
  const tablet = await context.newPage();
  await open("add", tablet);
  for (const [p, name] of [[page, "Lamp"], [tablet, "Chair"], [page, "Table"]]) {
    await p.fill("#wish-form [name=name]", name);
    await p.fill("#wish-form [name=amount]", "20");
    await p.press("#wish-form [name=amount]", "Enter");
    await p.locator("#wishes-waiting", { hasText: name }).waitFor();
  }
  await tablet.close();
  same((await docs()).settings.wishes.map((w) => w.name).slice(-3), ["Lamp", "Chair", "Table"], "both devices keep their wishes");

  // The entry arrives, but the answer gets lost.
  await open("book");
  await page.click("nav a");
  const count = await lists();
  await page.route("**/api/doc/lists/expenses/*", async (route) => {
    await route.fetch();
    await route.abort();
  });
  const enter = async () => {
    await page.fill("#entry [name=amount]", "7.77");
    await page.click("#targets [value=other]");
  };
  await enter();
  await toast("did not work");
  await page.unroute("**/api/doc/lists/expenses/*");
  await enter();
  await page.waitForSelector("#ask[open]");
  same(await lists(), count + 1, "asks before the same entry is saved twice");
  await page.goBack();
  await page.waitForSelector("#ask", { state: "hidden" });
  same(await lists(), count + 1, "back closes an open question");
  errors.length = 0;

  await page.clock.install({ time: new Date("2030-01-31T22:59:50Z") });
  await open();
  same((await page.textContent("#rest-label")).trim(), "Left in January", "month before midnight");
  await page.clock.runFor(60000);
  same((await page.textContent("#rest-label")).trim(), "Left in February", "month changes at midnight");

  await open("settings");
  await page.click("#sign-out");
  await page.waitForURL("**/login");
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push(await post("/api/login", { password: "wrong" }));
  same(codes, [401, 401, 401, 401, 401, 429], "locked after 5 wrong passwords");
  same((await fetch(`${url}/..%2fserver.py`)).status, 401, "no access to other files");
  same(errors, [], "no browser errors");
});

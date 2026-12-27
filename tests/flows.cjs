// The money rules, with fixed dates and invented numbers. Run: node tests/flows.cjs
// PHONE=1 tests the version without a server.
const { run, runPhone, same } = require("./browser.cjs");

(process.env.PHONE ? runPhone : run)(8128, {}, async ({ page, context, errors, open, docs, setPassword }) => {
  const at = (date, p = page) => p.clock.setFixedTime(new Date(`${date}T12:00:00`));
  const settle = () => page.waitForTimeout(250);
  const click = async (selector) => {
    await page.click(selector);
    await settle();
  };
  const text = async (selector) => (await page.textContent(selector)).replace(/\s+/g, " ").trim();
  const rest = () => text("#rest");
  const both = async () => [await rest(), (await text("#fund")).split(" ")[0]];
  const target = (value) => `#targets [value=${value}]`;
  const spend = async (amount, category) => {
    await page.fill("#entry [name=amount]", String(amount));
    await click(target(category));
  };
  const receive = async (amount, type) => {
    await page.click("#kind [value=received]");
    await spend(amount, type);
  };
  const fill = async (form, values) => {
    for (const [name, value] of Object.entries(values)) {
      const field = page.locator(`#${form} [name="${name}"]`);
      if (await field.evaluate((f) => f.tagName === "SELECT")) await field.selectOption(value);
      else await field.fill(value);
    }
    await click(`#${form} .primary`);
  };

  await at("2027-03-03");
  await setPassword();

  await page.selectOption("[name=day]", "5");
  await spend(5, "groceries");
  same(
    Object.values(await docs()).flatMap((d) => d.date ?? []),
    ["2027-02-26"],
    "new user can add an expense from last month",
  );
  same(await page.isVisible("#closing"), false, "nothing to settle for a month without budgets");
  await click("#toast button");

  same(await page.inputValue("[name=day]"), "0", "after an entry for another day, the next one is for today");
  await page.selectOption("[name=day]", "other");
  await page.fill("[name=date]", "2027-03-01");
  await spend(5, "groceries");
  same(await page.inputValue("[name=day]"), "0", "also after a date from the calendar");
  await click("#toast button");

  await page.selectOption("[name=day]", "0");
  await spend(50, "groceries");
  same(
    [await text("#rest-label"), await rest(), (await text(target("groceries"))).includes("€50.00"), await text("#hint")],
    ["Spent in March", "€50", true, "New expense: enter the amount"],
    "without budgets, the first page shows what was spent",
  );
  same(
    [(await text("#toast")).includes("over"), await page.locator("#view-add .down:visible").count(), await page.isVisible("#overspent")],
    [false, 0, false],
    "without budgets, no warning",
  );
  await open("book");
  same([await text("#versus-budget"), await page.locator("#view-book .down:visible").count()], ["No budget set.", 0], "nor in the budget book");
  await click("#entries .entry");
  await click("#edit [value=delete]");
  await click("#ask-yes");

  const second = await context.newPage();
  await at("2027-03-03", second);
  await open("settings", second);
  await open("settings");
  await page.selectOption("#currency", "CHF");
  await settle();
  await second.selectOption("#lang", "fr");
  await settle();
  const { currency, lang } = (await docs()).settings;
  same([currency, lang], ["CHF", "fr"], "two devices keep each other's settings");
  await second.close();
  await page.selectOption("#currency", "EUR");
  await settle();
  await page.selectOption("#lang", "en");
  await settle();

  await open("settings");
  await fill("budget-form", { groceries: "300", eating: "100", shopping: "60", transport: "90", other: "50" });
  await fill("savings-form", { savings: "200", fundRate: "150", fund: "1000" });
  await page.fill("#bulk", "Rent; 650\nInsurance; 120; yearly\nnonsense");
  await click("#bulk-add");
  const costs = Object.values(await docs()).filter((d) => d.every);
  same(
    costs.map((d) => [d.name, d.amount, d.every]).sort(),
    [
      ["Insurance", 120, 12],
      ["Rent", 650, 1],
    ],
    "several fixed costs at once",
  );
  same(await page.inputValue("#bulk"), "nonsense", "unknown line stays in the field");
  await fill("pot-form", { name: "Tyres", amount: "400" });
  await fill("pot-form", { name: "Laptop", kind: "goal", amount: "900" });
  await fill("category-form", { name: "Pets", budget: "0" });
  await page.click("#category-list [data-delete]");
  await click("#ask-yes");
  same((await docs()).settings.categories.map(({ id, ...c }) => c), [{ name: "Pets", deleted: true }], "own category added and deleted");
  await page.click("#fixed-list [data-edit]");
  await fill("fixed-form", { amount: "660", day: "15" });
  same(await text("#fixed-due"), "Still to come this month: €660.00", "changed fixed cost is still to come");
  await page.click("#fixed-list [data-edit]");
  await fill("fixed-form", { amount: "650" });
  same(await text("#goal-3"), "3 months: €3,780", "savings goal from fixed costs and budgets");

  await fill("budget-form", { other: "0" });
  await open();
  same(await page.locator(`${target("other")} .warn`).count(), 0, "no warning for a category without a budget");
  await open("settings");
  await fill("budget-form", { other: "50" });

  await open();
  same(await both(), ["€600", "€1,000"], "budgets and emergency fund");
  await spend(120, "eating");
  same(await rest(), "€480", "expense lowers what is left");
  await click("#overspent [value=eating]");
  await page.selectOption("#balance [name=from]", "groceries");
  same(await page.inputValue("#balance [name=amount]"), "20", "suggests the missing amount");
  await click("#balance [value=ok]");
  same(
    [await rest(), await page.isVisible("#overspent [value=eating]"), (await text(target("groceries"))).includes("€280.00")],
    ["€480", false, true],
    "balancing moves money, total stays",
  );

  await spend(150, "yearly");
  await click("#pot-list .target");
  same([await rest(), (await text(target("yearly"))).includes("€250")], ["€480", true], "yearly pot is outside the monthly budget");
  await receive(40, "refund");
  await click("#pot-list .target");
  same((await text(target("yearly"))).includes("€290"), true, "refund goes back into the pot");
  await receive(30, "pot");
  await page.check("[value=potMonth]");
  await click("#pot-list .target");
  same(await rest(), "€450", "saving into a pot from this month's rest");
  await receive(50, "spend");
  same(await both(), ["€500", "€1,000"], "money to spend");
  await receive(100, "move");
  same(await both(), ["€400", "€1,100"], "money moved to savings");

  await page.fill("#wish-form [name=name]", "Headphones");
  await page.fill("#wish-form [name=amount]", "25");
  await click("#wish-form button");
  same(await page.isVisible("#wishes-due"), false, "wish waits");
  await at("2027-03-06");
  await open();
  same(await page.isVisible("#wishes-due"), true, "wish asks after 48 hours");
  await click("#wishes-due [data-buy]");
  await page.locator("#wishes-due").waitFor({ state: "hidden" });
  same([await rest(), await page.isVisible("#wishes-due")], ["€375", false], "wish bought");
  await spend(30, "shopping");
  same(await page.isVisible("#impulse"), true, "warning before the online budget runs out");
  await click("#impulse [value=skip]");
  same(await rest(), "€375", "not bought");

  // The planned 150 and the remaining 375 go into savings.
  await at("2027-04-02");
  await open();
  same((await text("#closing-title")).includes("€375.00"), true, "asks about the rest of March");
  await click("#closing [value=save]");
  same([...(await both()), await page.isVisible("#closing")], ["€600", "€1,625", false], "rest to savings, balancing ends with the month");
  await click("#toast button");
  // The buttons ignore a second tap for 0.4 seconds.
  await page.waitForTimeout(400);
  await page.uncheck("#closing-planned");
  await click("#closing [value=carry]");
  same(await both(), ["€975", "€1,100"], "rest carried into April, planned savings switched off");

  await open("settings");
  await fill("budget-form", { other: "80" });
  await open();
  same(await rest(), "€1,005", "new budget from April, March unchanged");
  await page.selectOption("[name=day]", "3");
  await spend(75, "transport");
  same(await rest(), "€930", "late entry in March lowers the carried amount");
  await open("book");
  await click("#previous");
  same((await text("#versus-budget")).startsWith("€300.00 under"), true, "March in the budget book");
  // Two months are open. The second tap of a double tap must not settle the next one.
  await at("2027-06-02");
  await open();
  await page.dblclick("#closing [value=none]", { delay: 20 });
  await settle();
  same(Object.keys((await docs()).settings.closed), ["2027-03", "2027-04"], "a double tap settles one month only");
  same(errors, [], "no browser errors");
});

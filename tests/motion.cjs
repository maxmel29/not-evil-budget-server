// Buttons are large enough. Motion: only pressed buttons on phones, a little more with a mouse, none if the system asks for less. Run: node tests/motion.cjs
const { run, runPhone, same } = require("./browser.cjs");

const phone = { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true };
const pc = { viewport: { width: 1280, height: 800 } };

async function motion({ page, errors, open, toast, setPassword }) {
  await setPassword();
  const style = (selector, name) => page.evaluate(([s, n]) => getComputedStyle(document.querySelector(s))[n], [selector, name]);
  const spend = async (amount) => {
    await open();
    await page.fill("#entry [name=amount]", amount);
    await page.click("#targets [value=other]");
    await toast("added");
  };
  await spend("1");
  await spend("2");
  await spend("3");
  await open("book");
  // Counts the rows that move while one is deleted and brought back.
  await page.evaluate(() => {
    window.moved = [];
    document.addEventListener("animationstart", (e) => moved.push(e.target.className));
  });
  await page.click(".entry");
  await page.click("#edit [value=delete]");
  await page.click("#ask-yes");
  await toast("deleted");
  await page.waitForFunction(() => document.querySelectorAll(".entry").length === 2);
  same(await page.locator(".gone").count(), 0, "deleted row is gone");
  await page.click("#toast button");
  await page.waitForFunction(() => document.querySelectorAll(".entry").length === 3);
  await page.waitForTimeout(400);
  const moved = await page.evaluate(() => moved);
  await page.click("nav a:nth-child(3)");
  const button = await style("#view-settings button", "transitionProperty");
  const small = [];
  for (const view of ["add", "book", "settings"]) {
    await open(view);
    small.push(
      ...(await page.evaluate(() => {
        document.querySelectorAll("details").forEach((d) => (d.open = true));
        return [...document.querySelectorAll("button, summary, select, a, input:not([type=radio], [type=checkbox], [type=file])")]
          .filter((e) => e.checkVisibility() && !e.closest("#chart, p:not(.row)") && e.getBoundingClientRect().height < 44)
          .map((e) => e.outerHTML.slice(0, 80));
      })),
    );
  }
  same(small, [], "everything to tap is at least 44 px high");
  same(errors, [], "no browser errors");
  return { moved, button, nav: await page.evaluate(() => getComputedStyle(document.querySelector("nav"), "::after").transitionDuration) };
}

(async () => {
  await run(8131, pc, async (app) => same(await motion(app), { moved: ["entry gone", "entry new"], button: "scale", nav: "0.2s" }, "PC: rows, navigation and buttons move"));
  await runPhone(8132, phone, async (app) => same(await motion(app), { moved: [], button: "scale", nav: "0s" }, "phone: only pressed buttons move"));
  await run(8133, { ...pc, reducedMotion: "reduce" }, async (app) =>
    same(await motion(app), { moved: [], button: "all", nav: "0s" }, "nothing moves with less motion"),
  );
})();

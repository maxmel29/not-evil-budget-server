import { CURRENCIES, currency, isLang, lang, preferredLang, setLocale, tr } from "./i18n.js";
import { state, saveSettings, start } from "./store.js";
import { $, today } from "./util.js";
import { clearCache, missingSnapshots } from "./budget.js";
import { renderAdd, clearEntry } from "./add.js";
import { renderClosing } from "./closing.js";
import { renderWishes } from "./wishes.js";
import { renderBook, showYearly } from "./book.js";
import { renderSettings, translateSettings } from "./settings.js";
import { HELP } from "./help.js";
import "./backup.js";
import { renderConnection } from "./connection.js";

const PAGES = ["add", "book", "settings"];

let drawn;
async function render() {
  drawn = today();
  clearCache();
  const { settings } = state;
  const newLang = isLang(settings.lang) ? settings.lang : lang;
  const newCurrency = CURRENCIES.includes(settings.currency) ? settings.currency : "EUR";
  if (newLang !== lang || newCurrency !== currency) {
    await setLocale(newLang, newCurrency);
    translate();
  }
  renderAdd();
  renderClosing();
  renderWishes();
  renderBook();
  renderSettings();
  renderConnection();
  document.querySelector("main").classList.remove("loading");
  const snapshots = missingSnapshots();
  if (snapshots) saveSettings({ snapshots });
}

function translate() {
  $("help-list").innerHTML = HELP.map(([q, a]) => `<details><summary>${tr(q)}</summary><p>${tr(a)}</p></details>`).join("");
  translateSettings();
}

function route() {
  for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
  const [name, sub] = location.hash.slice(1).split("/");
  const page = PAGES.includes(name) ? name : "add";
  for (const p of PAGES) $(`view-${p}`).hidden = p !== page;
  for (const link of document.querySelectorAll("nav a")) link.ariaCurrent = link.hash === `#${page}` ? "page" : null;
  if (sub === "yearly") {
    showYearly();
    renderBook();
  }
  const section = page === "settings" && $(sub);
  if (section) {
    section.open = true;
    section.scrollIntoView();
  } else scrollTo(0, 0);
}

addEventListener("hashchange", route);
// Without this, some phones do not show that a button is pressed.
addEventListener("touchstart", () => {}, { passive: true });
document.addEventListener("visibilitychange", () => document.hidden || render());
// Left open past midnight
setInterval(() => drawn === today() || render(), 30000);

await setLocale(preferredLang);
translate();
clearEntry();
await start(render);
route();

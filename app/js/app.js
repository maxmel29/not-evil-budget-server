import { CURRENCIES, currency, lang, preferredLang, setLocale, tr } from "./i18n.js";
import { state, saveSettings, start } from "./store.js";
import { $ } from "./util.js";
import { clearCache, missingSnapshots } from "./budget.js";
import { renderAdd, clearEntry } from "./add.js";
import { renderClosing } from "./closing.js";
import { renderWishes } from "./wishes.js";
import { renderBook, showYearly } from "./book.js";
import { renderSettings, translateSettings } from "./settings.js";
import { HELP } from "./help.js";
import "./backup.js";

const PAGES = ["add", "book", "settings"];

async function render() {
  clearCache();
  const { settings } = state;
  const newLang = settings.lang ?? lang;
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
  document.querySelector("main").classList.remove("loading");
  const snapshots = missingSnapshots();
  if (snapshots) saveSettings({ snapshots });
}

function translate() {
  $("help-list").innerHTML = HELP.map(([q, a]) => `<details><summary>${tr(q)}</summary><p>${tr(a)}</p></details>`).join("");
  translateSettings();
}

function route() {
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
document.addEventListener("visibilitychange", () => document.hidden || render());

await setLocale(preferredLang);
translate();
clearEntry();
await start(render);
route();

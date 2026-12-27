import { t, tr, lang, formatDate } from "./i18n.js";
import { state, saveMany, saveSettings, removeAll } from "./store.js";
import { ask, once, openDialog, toast } from "./ui.js";
import { $, today } from "./util.js";
import { categoryName, pots, potName, RECEIVED } from "./budget.js";

const APP = "not-evil-budget";
const LISTS = ["expenses", "received", "fixed", "income"];

async function saveFile(name, type, content) {
  const file = new File([content], name, { type });
  // Some phones have no useful download folder, so offer the share sheet there. It needs HTTPS.
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch {
      return false;
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return true;
}

$("backup").onclick = once(async () => {
  const lists = Object.fromEntries(LISTS.map((list) => [list, state[list]]));
  const content = JSON.stringify({ app: APP, version: 1, date: today(), ...lists, settings: state.settings });
  if (!(await saveFile(`${APP}-backup-${today()}.json`, "application/json", content))) toast(t`Backup not saved.`);
  else if (await saveSettings({ lastBackup: today() })) toast(t`Backup saved`);
});

$("csv").onclick = once(async () => {
  // A leading quote keeps spreadsheets from running text as a formula.
  const cell = (s) => `"${s.replace(/^[=+\-@\t]/, "'$&").replaceAll('"', '""')}"`;
  const number = (n) => (lang === "en" ? n.toFixed(2) : n.toFixed(2).replace(".", ","));
  const rows = [...state.expenses, ...state.received]
    .sort((x, y) => x.date.localeCompare(y.date))
    .map((e) =>
      [
        e.date,
        cell(e.type ? tr(RECEIVED[e.type]) : t`Expense`),
        cell(e.type ? "" : categoryName(e.category)),
        cell(e.what),
        number(e.amount),
        cell(potName(e.pot)),
      ].join(";"),
    );
  const header = [t`Date`, t`Type`, t`Category`, t`What`, t`Amount`, t`Pot`].map(cell).join(";");
  const ok = await saveFile(`${APP}-${today()}.csv`, "text/csv", `\ufeff${[header, ...rows].join("\r\n")}`);
  toast(ok ? t`Backup saved` : t`Backup not saved.`);
});

function parseBackup(text) {
  try {
    const data = JSON.parse(text);
    return data.app === APP && data.version === 1 && LISTS.every((list) => Array.isArray(data[list])) ? data : null;
  } catch {
    return null;
  }
}

$("restore").onclick = () => $("restore-file").click();
$("restore-file").onchange = once(async (e) => {
  const [file] = e.target.files;
  const data = parseBackup(await file.text());
  e.target.value = "";
  if (!data) return toast(t`This is not a backup from this app.`);

  const changes = {};
  for (const list of LISTS) {
    const known = new Set(state[list].map((x) => x.id));
    for (const { id, ...x } of data[list]) if (!known.has(id)) changes[`lists/${list}/${id}`] = x;
  }
  const added = Object.values(changes);
  const count = added.length;
  const settings = state.settings.budgets ? withMissing(data.settings, added) : data.settings;
  if (!count && !settings) return toast(t`Everything is already here.`);

  const hint =
    t`New entries: ${count}.` +
    (settings === data.settings ? ` ${t`The settings are taken over too, because none are saved here yet.`}` : "");
  if (!(await ask(t`Restore backup from ${formatDate(data.date)}?`, hint, t`Yes, restore`))) return;
  const before = state.settings;
  if (settings) changes.settings = { ...before, ...settings };
  if (!(await saveMany(changes))) return;
  const undo = Object.fromEntries(Object.keys(changes).map((path) => [path, null]));
  if (settings) undo.settings = before;
  toast(t`Entries restored: ${count}.`, [t`Undo`, () => saveMany(undo)]);
});

// Restored entries can use categories and pots that are gone here. They come back as deleted, so the names stay readable.
function withMissing(settings, entries) {
  const missing = (list, own, key) =>
    (list ?? [])
      .filter((x) => !own.some((o) => o.id === x.id) && entries.some((e) => e[key] === x.id))
      .map((x) => ({ ...x, deleted: true }));
  const own = state.settings.categories ?? [];
  const categories = missing(settings.categories, own, "category");
  const lostPots = missing(settings.pots, pots(), "pot");
  return categories.length + lostPots.length ? { categories: [...own, ...categories], pots: [...pots(), ...lostPots] } : null;
}

$("wipe").onclick = async () => {
  const input = $("wipe-word");
  $("wipe-text").textContent =
    t`${LISTS.reduce((n, list) => n + state[list].length, 0)} entries and all settings will be deleted: entries, income, fixed costs, budgets, yearly budgets and wish list. This cannot be undone.`;
  $("wipe-label").textContent = t`Type ${t`DELETE`} to confirm`;
  $("wipe-ok").disabled = true;
  input.value = "";
  input.oninput = () => ($("wipe-ok").disabled = input.value.trim().toUpperCase() !== t`DELETE`);
  const answer = await openDialog($("wipe-dialog"));
  if (answer === "backup") $("backup").click();
  if (answer === "delete" && (await removeAll())) {
    location.hash = "add";
    toast(t`Everything deleted. You can start afresh.`);
  }
};

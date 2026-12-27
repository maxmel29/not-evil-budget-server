import { t, tr, money, euros, amountInput, monthName } from "./i18n.js";
import { state, save, remove } from "./store.js";
import { confirmDelete, openDialog, options, rejectIban, toast } from "./ui.js";
import { $, esc, parseAmount, today } from "./util.js";
import * as b from "./budget.js";
import { closingNote } from "./closing.js";
import { dateError } from "./add.js";
import { byShop } from "./book.js";

const dialog = $("edit");
const form = dialog.querySelector("form");
const fields = form.elements;
let list;
let entry;

export const entryName = (e) => e.what || b.potName(e.pot) || (e.type ? tr(b.RECEIVED[e.type]) : b.categoryName(e.category));

export async function deleteEntry(from, item) {
  const { id, ...data } = item;
  const name = entryName(item);
  if (!(await confirmDelete(name))) return;
  if (await remove(from, id)) toast(t`${name} deleted` + closingNote(item.date), [t`Undo`, () => save(from, id, data)]);
}

export async function editEntry(from, id, focus) {
  list = from;
  entry = state[from].find((e) => e.id === id);
  const expense = list === "expenses";
  const deposit = !expense && b.isPotDeposit(entry);

  fields.amount.value = amountInput(Math.abs(entry.amount));
  fields.what.value = entry.what;
  fields.date.value = entry.date;
  fields.date.min = b.minDate();
  fields.date.max = today();
  $("shops").innerHTML = byShop(state.expenses)
    .slice(0, 40)
    .map((s) => `<option value="${esc(s.name)}">`)
    .join("");

  const categories = [...b.categories(), b.YEARLY];
  if (expense && !categories.includes(entry.category)) categories.push(entry.category);
  fields.category.innerHTML = options(
    categories.map((c) => [c, esc(b.categoryName(c))]),
    entry.category,
  );
  const pots = b.pots().filter((p) => (!p.deleted || p.id === entry.pot) && (expense || p.kind === "goal"));
  fields.pot.innerHTML = options([...(deposit ? [] : [["", t`No pot`]]), ...pots.map((p) => [p.id, esc(p.name)])], entry.pot);
  fields.type.value = entry.type === "plan" ? "move" : (entry.type ?? "");
  fields.planned.checked = entry.type === "plan";
  fields.fromMonth.checked = entry.type === "potMonth";
  update();
  const result = openDialog(dialog);
  if (focus) fields[focus].focus();
  if ((await result) === "delete") await deleteEntry(list, entry);
}

function newType() {
  if (b.isPotDeposit(entry)) return fields.fromMonth.checked ? "potMonth" : "potExtra";
  return fields.type.value === "move" && fields.planned.checked ? "plan" : fields.type.value;
}

function update() {
  const expense = list === "expenses";
  const deposit = !expense && b.isPotDeposit(entry);
  const show = (field, visible) => (field.closest("[data-field]").hidden = !visible);
  show(fields.category, expense);
  show(fields.pot, deposit || (expense && fields.category.value === b.YEARLY));
  show(fields.fromMonth, deposit);
  show(fields.type[0], !expense && !deposit);
  show(fields.planned, !expense && !deposit && fields.type.value === "move");
  $("planned-label").textContent = t`Part of my planned ${euros(state.settings.fundRate ?? 0)} a month, what I have left stays the same`;
  status(expense ? "" : preview());
}

function status(text, cls = "dim") {
  $("edit-status").textContent = text;
  $("edit-status").className = cls;
}

function preview() {
  const amount = parseAmount(fields.amount.value);
  if (!(amount > 0) || !fields.date.value) return "";
  const month = fields.date.value.slice(0, 7);
  const change = { spend: 1, move: -1, potMonth: -1 };
  const before = entry.date.startsWith(month) ? entry.amount * (change[entry.type] ?? 0) : 0;
  const rest = b.restOf(month) - before + amount * (change[newType()] ?? 0);
  if (b.isPotDeposit(entry)) return t`Afterwards: left in ${monthName(month)} ${money(rest)}`;
  const fund = b.fund() - (entry.type === "spend" ? 0 : entry.amount) + (newType() === "spend" ? 0 : amount);
  return t`After this: ${money(rest)} left in ${monthName(month)}, emergency fund ${money(fund)}`;
}

form.oninput = update;
form.onsubmit = async (e) => {
  if (e.submitter.value !== "ok") return;
  e.preventDefault();
  const expense = list === "expenses";
  const amount = parseAmount(fields.amount.value);
  const date = fields.date.value;
  const what = fields.what.value.trim();
  if (!(expense ? amount >= 0 : amount > 0)) return status(t`I could not read that amount. Example: 12.50`, "down");
  if (!b.validDate(date)) return status(dateError(), "down");
  if (rejectIban(what)) return;

  const { id, pot: _, ...old } = entry;
  const data = { ...old, date, what, amount: entry.amount < 0 ? -amount : amount };
  if (expense) data.category = fields.category.value;
  else data.type = newType();
  if (fields.pot.value && (expense ? data.category === b.YEARLY : b.isPotDeposit(data))) data.pot = fields.pot.value;
  if (await save(list, id, data)) {
    dialog.close("ok");
    toast(t`Changed` + closingNote(date, entry.date));
  }
};

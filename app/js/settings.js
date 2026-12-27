import { t, tr, money, euros, amountInput, currencyOptions, currency, lang, formatDate, monthLabel } from "./i18n.js";
import { state, save, saveSettings, remove } from "./store.js";
import { signOut } from "./backend.js";
import { confirmDelete, editForm, onSubmit, options, rejectIban, toast } from "./ui.js";
import { $, addMonths, daysIn, esc, monthRange, newId, parseAmount, sum, thisMonth, today } from "./util.js";
import * as b from "./budget.js";
import { potSummary } from "./pots.js";
import { presets } from "./add.js";

const EVERY = { 1: "monthly", 3: "every 3 months", 6: "every 6 months", 12: "yearly" };

const item = (key, name, details, deletable = true) =>
  `<div class="item"><span>${esc(name)}<small>${details}</small></span><button data-edit="${esc(key)}">${t`Change`}</button>${deletable ? `<button data-delete="${esc(key)}" aria-label="${t`Delete ${esc(name)}`}">✕</button>` : ""}</div>`;

export function renderSettings() {
  $("lang").value = lang;
  $("currency").innerHTML = currencyOptions();
  $("currency").value = currency;

  renderAmounts("income", b.monthlyIncome());
  renderAmounts("fixed", b.monthlyFixed());
  const open = Math.round((b.monthlyIncome() - b.monthlyFixed() - (state.settings.savings ?? 0) - b.totalBudget()) * 100) / 100;
  $("income-plan").className = open < 0 ? "down" : open > 0 ? "warn" : "up";
  $("income-plan").textContent =
    open < 0
      ? t`Fixed costs, saving and budgets are ${money(-open)} higher than your income.`
      : open > 0
        ? t`${money(open)} a month has no plan yet.`
        : t`All of your income is planned.`;
  const due = state.fixed.filter((f) => f.every === 1 && f.day && Math.min(f.day, daysIn(thisMonth())) > new Date().getDate());
  $("fixed-due").hidden = !state.fixed.some((f) => f.day);
  $("fixed-due").textContent = t`Still to come this month: ${money(sum(due, (f) => f.amount))}`;

  renderBudgets();
  renderSavings();

  const own = (state.settings.categories ?? []).filter((c) => !c.deleted);
  $("category-list").innerHTML = own.map((c) => item(c.id, c.name, t`${money(state.settings.budgets?.[c.id] ?? 0)} a month`)).join("");
  categoryForm.form.hidden = !categoryForm.item && b.categories().length >= b.MAX_CATEGORIES;

  $("pot-items").innerHTML = b
    .openPots()
    .map((p) => item(p.id, p.name, p.kind === "yearly" ? `${t`Yearly budget`}: ${potSummary(p)}` : potSummary(p)))
    .join("");
  const yearly = sum(b.openPots("yearly"), (p) => p.amount);
  $("pot-total").textContent = yearly ? t`Yearly budgets in total: ${money(yearly)}, that is ${money(yearly / 12)} a month.` : "";

  $("preset-list").innerHTML = presets()
    .map((p, i) => item(i, p.name, esc(b.categoryName(p.category))))
    .join("");
  presetForm.fields.category.innerHTML = options(
    [...b.categories(), b.YEARLY].map((c) => [c, esc(b.categoryName(c))]),
    presetForm.fields.category.value,
  );

  const months = monthRange([b.firstMonth(), addMonths(thisMonth(), -12), state.settings.start || thisMonth()].sort()[0], thisMonth());
  $("start").innerHTML = options([["", t`From the first entry`], ...months.reverse().map((m) => [m, monthLabel(m)])], state.settings.start);

  $("server-backup").textContent = state.backedUp
    ? t`Last automatic backup on the server: ${formatDate(state.backedUp)}`
    : t`No automatic backup on the server yet.`;
  $("last-backup").textContent = state.settings.lastBackup ? t`Last backup: ${formatDate(state.settings.lastBackup)}` : t`Never backed up`;
}

function renderAmounts(list, total) {
  $(`${list}-total`).textContent = state[list].length ? t`${money(total)} / month` : "";
  $(`${list}-list`).innerHTML = [...state[list]]
    .sort((x, y) => y.amount / y.every - x.amount / x.every)
    .map((x) => {
      const details = [`<span class="num">${money(x.amount)}</span> ${tr(EVERY[x.every])}`];
      if (x.every > 1) details.push(t`${money(x.amount / x.every)} a month`);
      if (x.day) details.push(t`on day ${x.day}`);
      if (x.cancelBy) details.push(x.cancelBy < today() ? t`Cancellation deadline passed` : t`cancel by ${formatDate(x.cancelBy)}`);
      return item(x.id, x.name, details.join(", "));
    })
    .join("");
}

function amountList(list) {
  const editor = editForm(`${list}-form`, async (fields, old) => {
    const name = fields.name.value.trim();
    const amount = parseAmount(fields.amount.value);
    if (!name || !(amount > 0)) return toast(t`Enter a name and an amount, e.g. 19.90`);
    if (rejectIban(name)) return;
    const data = { name, amount, every: Number(fields.every.value) };
    if (Number(fields.day?.value)) data.day = Number(fields.day.value);
    if (fields.cancelBy?.value) data.cancelBy = fields.cancelBy.value;
    if (!(await save(list, old?.id ?? newId(), data))) return;
    toast(t`${name} saved`);
    return true;
  });
  $(`${list}-list`).onclick = async (e) => {
    const { edit, delete: gone } = e.target.dataset;
    const found = state[list].find((x) => x.id === (edit ?? gone));
    if (edit) {
      editor.edit(found, found.name);
      editor.fields.name.value = found.name;
      editor.fields.amount.value = amountInput(found.amount);
      editor.fields.every.value = found.every;
      if (list === "fixed") {
        editor.fields.day.value = found.day ?? 0;
        editor.fields.cancelBy.value = found.cancelBy ?? "";
      }
    }
    if (gone && (await confirmDelete(found.name))) {
      const { id, ...data } = found;
      if (!(await remove(list, id))) return;
      if (editor.item?.id === id) editor.form.reset();
      toast(t`${found.name} deleted`, [t`Undo`, () => save(list, id, data)]);
    }
  };
  return editor;
}
const incomeForm = amountList("income");
const fixedForm = amountList("fixed");
fixedForm.fields.day.insertAdjacentHTML("beforeend", options(Array.from({ length: 31 }, (_, i) => [i + 1, i + 1])));

$("bulk-add").onclick = async () => {
  const rejected = [];
  let added = 0;
  for (const line of $("bulk")
    .value.split("\n")
    .filter((l) => l.trim())) {
    const [name, value = "", often = ""] = line.split(/[;\t|]/).map((s) => s.trim());
    const amount = parseAmount(value);
    const every = often ? Object.keys(EVERY).find((n) => tr(EVERY[n]).toLowerCase() === often.toLowerCase()) : 1;
    if (name && amount > 0 && every && (await save("fixed", newId(), { name, amount, every: Number(every) }))) added++;
    else rejected.push(line);
  }
  $("bulk").value = rejected.join("\n");
  toast(t`${added} added.` + (rejected.length ? t` ${rejected.length} not recognized, still in the field.` : ""));
};

const budgetForm = $("budget-form");
function renderBudgets() {
  if (budgetForm.dataset.dirty) return;
  $("budget-fields").innerHTML = b
    .categories()
    .map(
      (c) =>
        `<label>${esc(b.categoryName(c))}<input name="${esc(c)}" inputmode="decimal" value="${amountInput(state.settings.budgets?.[c] ?? 0)}"></label>`,
    )
    .join("");
}
budgetForm.oninput = () => (budgetForm.dataset.dirty = "1");
onSubmit(budgetForm, async () => {
  const budgets = {};
  for (const input of $("budget-fields").querySelectorAll("input")) {
    budgets[input.name] = parseAmount(input.value);
    if (!(budgets[input.name] >= 0)) return toast(t`${b.categoryName(input.name)}: amount not recognized.`);
  }
  delete budgetForm.dataset.dirty;
  if (await saveSettings({ budgets })) toast(t`Saved`);
  else budgetForm.dataset.dirty = "1";
});

const savingsForm = $("savings-form");
const savingsFields = savingsForm.elements;
const goalAmount = () =>
  savingsFields.goal.value === "own" ? parseAmount(savingsFields.goalAmount.value) : savingsFields.goal.value * b.livingCosts();

function renderSavings() {
  if (!savingsForm.dataset.dirty) {
    const { savings = 0, fundRate = 0, goal } = state.settings;
    savingsFields.savings.value = amountInput(savings);
    savingsFields.fundRate.value = amountInput(fundRate);
    savingsFields.fund.value = amountInput(Math.round(b.fund() * 100) / 100);
    savingsFields.goal.value = goal?.amount ? "own" : (goal?.months ?? 3);
    savingsFields.goalAmount.value = goal?.amount ? amountInput(goal.amount) : "";
  }
  $("goal-3").textContent = t`3 months: ${euros(3 * b.livingCosts())}`;
  $("goal-6").textContent = t`6 months: ${euros(6 * b.livingCosts())}`;
  savingsFields.goalAmount.parentNode.hidden = savingsFields.goal.value !== "own";

  const missing = goalAmount() - parseAmount(savingsFields.fund.value);
  const rate = parseAmount(savingsFields.fundRate.value);
  const months = Math.ceil(missing / rate);
  let text = "";
  if (missing <= 0) text = t`Goal reached.`;
  else if (months < 1200)
    text = t`${euros(missing)} to go. With ${euros(rate)} a month you’ll get there by ${monthLabel(addMonths(thisMonth(), months))}.`;
  else if (missing > 0) text = t`${euros(missing)} to go. Enter how much you put into savings each month.`;
  $("goal-status").textContent = text;
}
savingsForm.oninput = () => {
  savingsForm.dataset.dirty = "1";
  renderSavings();
};
onSubmit(savingsForm, async () => {
  const values = {};
  for (const name of ["savings", "fundRate", "fund"]) {
    values[name] = parseAmount(savingsFields[name].value);
    if (!(values[name] >= 0)) return toast(t`${savingsFields[name].parentNode.firstChild.nodeValue.trim()}: amount not recognized.`);
  }
  const goal = goalAmount();
  if (!(goal > 0)) return toast(t`${t`My goal`}: amount not recognized.`);
  if (values.fundRate > values.savings) return toast(t`The savings account part can’t be higher than the savings.`);
  delete savingsForm.dataset.dirty;
  const changes = {
    ...values,
    fund: values.fund - b.saved(),
    goal: savingsFields.goal.value === "own" ? { amount: goal } : { months: Number(savingsFields.goal.value) },
  };
  if (await saveSettings(changes)) toast(t`Saved`);
  else savingsForm.dataset.dirty = "1";
});

const nextId = (prefix, list) => `${prefix}${Math.max(0, ...list.map((x) => Number(x.id.slice(prefix.length)))) + 1}`;
const sameName = (x, y) => x.toLowerCase() === y.toLowerCase();
const replaceOrAdd = (list, old, item) => (old ? list.map((x) => (x === old ? item : x)) : [...list, item]);
const exists = () => toast(t`That one already exists.`);

const categoryForm = editForm("category-form", async (fields, old) => {
  const name = fields.name.value.trim();
  const budget = parseAmount(fields.budget.value);
  const list = state.settings.categories ?? [];
  if (!name || !(budget >= 0)) return toast(t`Please enter a name and a budget, e.g. 30`);
  if (rejectIban(name)) return;
  if ([...b.categories(), b.YEARLY].some((c) => c !== old?.id && sameName(b.categoryName(c), name))) return exists();
  const id = old?.id ?? nextId("cat", list);
  const current = list.find((c) => c.id === id);
  const changes = { categories: replaceOrAdd(list, current, { id, name }), budgets: { ...state.settings.budgets, [id]: budget } };
  if (!(await saveSettings(changes))) return;
  toast(old ? t`${name} saved` : t`${name} added`);
  return true;
});
$("category-list").onclick = async (e) => {
  const { edit, delete: gone } = e.target.dataset;
  const { categories, presets: buttons } = state.settings;
  const category = categories.find((c) => c.id === (edit ?? gone));
  if (edit) {
    categoryForm.edit(category, category.name);
    categoryForm.fields.name.value = category.name;
    categoryForm.fields.budget.value = amountInput(state.settings.budgets[edit]);
  }
  if (gone && (await confirmDelete(category.name, t`Existing entries are kept. The budget is dropped from this month.`))) {
    const changes = {
      categories: categories.map((c) => (c === category ? { ...c, deleted: true } : c)),
      presets: buttons?.filter((p) => p.category !== gone),
    };
    if (!(await saveSettings(changes))) return;
    categoryForm.form.reset();
    toast(t`${category.name} deleted`, [t`Undo`, () => saveSettings({ categories, presets: buttons })]);
  }
};

const dueOptions = (selected) => {
  const months = Array.from({ length: 60 }, (_, i) => addMonths(thisMonth(), i + 1));
  if (selected && !months.includes(selected)) months.unshift(selected);
  return options([["", t`No date`], ...months.map((m) => [m, monthLabel(m)])], selected);
};
const potForm = editForm("pot-form", async (fields, old) => {
  const name = fields.name.value.trim();
  const amount = parseAmount(fields.amount.value);
  const kind = fields.kind.value;
  const list = b.pots();
  if (!name || !(amount > 0)) return toast(t`Enter a name and an amount, e.g. 19.90`);
  if (rejectIban(name)) return;
  if (b.openPots().some((p) => p.id !== old?.id && sameName(p.name, name))) return exists();
  const pot = { id: old?.id ?? nextId("pot", list), name, kind, amount };
  if (kind === "goal" && fields.due.value) pot.due = fields.due.value;
  if (kind === "yearly" && old?.kind === "yearly") {
    const lastYear = new Date().getFullYear() - 1;
    pot.before = old.amount === amount ? old.before : { [lastYear]: old.amount, ...old.before };
  }
  const current = list.find((p) => p.id === pot.id);
  if (!(await saveSettings({ pots: replaceOrAdd(list, current, pot) }))) return;
  toast(old ? t`${name} saved` : t`${name} added`);
  return true;
});
potForm.fields.kind.onchange = () => (potForm.fields.due.parentNode.hidden = potForm.fields.kind.value !== "goal");
potForm.form.addEventListener("reset", () => (potForm.fields.due.parentNode.hidden = true));
$("pot-items").onclick = async (e) => {
  const { edit, delete: gone } = e.target.dataset;
  const pots = b.pots();
  const pot = pots.find((p) => p.id === (edit ?? gone));
  if (edit) {
    potForm.edit(pot, pot.name);
    potForm.fields.name.value = pot.name;
    potForm.fields.kind.value = pot.kind;
    potForm.fields.amount.value = amountInput(pot.amount);
    potForm.fields.due.innerHTML = dueOptions(pot.due);
    potForm.fields.due.parentNode.hidden = pot.kind !== "goal";
  }
  if (gone && (await confirmDelete(pot.name, t`Existing entries are kept.`))) {
    if (!(await saveSettings({ pots: pots.map((p) => (p === pot ? { ...p, deleted: true } : p)) }))) return;
    potForm.form.reset();
    toast(t`${pot.name} deleted`, [t`Undo`, () => saveSettings({ pots })]);
  }
};

const presetForm = editForm("preset-form", async (fields, old) => {
  const name = fields.name.value.trim();
  const list = presets();
  if (!name || rejectIban(name)) return;
  if (list.some((p) => p.name !== old?.name && sameName(p.name, name))) return exists();
  const current = list.find((p) => p.name === old?.name);
  if (!(await saveSettings({ presets: replaceOrAdd(list, current, { name, category: fields.category.value }) }))) return;
  toast(old ? t`${name} saved` : t`${name} added`);
  return true;
});
$("preset-list").onclick = async (e) => {
  const { edit, delete: gone } = e.target.dataset;
  const list = presets();
  const preset = list[edit ?? gone];
  if (edit) {
    presetForm.edit(preset, preset.name);
    presetForm.fields.name.value = preset.name;
    presetForm.fields.category.value = preset.category;
  }
  if (gone && (await confirmDelete(preset.name, t`Existing entries are kept.`))) {
    if (!(await saveSettings({ presets: list.filter((p) => p !== preset) }))) return;
    presetForm.form.reset();
    toast(t`${preset.name} deleted`, [t`Undo`, () => saveSettings({ presets: list })]);
  }
};

export function translateSettings() {
  for (const editor of [incomeForm, fixedForm, categoryForm, potForm, presetForm]) editor.translate();
  potForm.fields.due.innerHTML = dueOptions(potForm.fields.due.value);
}

$("lang").onchange = (e) => saveSettings({ lang: e.target.value });
$("currency").onchange = (e) => saveSettings({ currency: e.target.value });
$("start").onchange = (e) => saveSettings({ start: e.target.value });
$("sign-out").onclick = signOut;

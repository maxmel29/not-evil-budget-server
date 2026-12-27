import { t, tr, money, euros, dayLabel, monthName, formatDate, amountInput } from "./i18n.js";
import { state, save, saveSettings, remove, upToDate } from "./store.js";
import { $, addDays, addMonths, daysIn, esc, newId, parseAmount, sum, thisMonth, toDate, today, toIso } from "./util.js";
import { ask, bar, once, openDialog, options, rejectIban, toast, tone } from "./ui.js";
import * as b from "./budget.js";
import { potChoice, potText } from "./pots.js";
import { editEntry } from "./edit.js";
import { closingNote } from "./closing.js";

const form = $("entry");
const { amount: amountField, what: whatField, day: dayField, date: dateField } = form.elements;
let kind = "expense";
let preset = null;

export const presets = () =>
  state.settings.presets ??
  [
    ["Groceries", "groceries"],
    ["Fuel", "transport"],
    ["Eating out", "eating"],
    ["Other", "other"],
    ["Yearly budget", b.YEARLY],
  ].map(([name, category]) => ({ name: tr(name), category }));

export function clearEntry() {
  form.reset();
  // reset() alone goes back to the day of the last entry.
  dayField.value = "0";
  dateField.parentNode.hidden = true;
  preset = null;
  setKind("expense");
}

function setKind(next) {
  kind = next;
  for (const button of $("kind").children) button.setAttribute("aria-pressed", button.value === kind);
  $("preset-row").hidden = kind !== "expense";
  whatField.hidden = kind === "expense";
  renderEntry();
}

function entryDate() {
  return dayField.value === "other" ? dateField.value : toIso(addDays(new Date(), -dayField.value));
}

function hint(text, cls = "") {
  $("hint").textContent = text;
  $("hint").className = cls;
}

export function renderAdd() {
  renderSummary();
  renderEntry();
}

function renderSummary() {
  const month = thisMonth();
  const day = new Date().getDate();
  const rest = b.restOf(month);
  const left = b.daysLeft();
  const budget = b.totalBudget();
  const carried = b.carriedInto(month);
  const spent = b.total(b.budgeted(b.inMonth(state.expenses, month)));

  $("rest-label").textContent = budget ? t`Left in ${monthName(month)}` : t`Spent in ${monthName(month)}`;
  $("rest").textContent = euros(budget ? rest : spent);
  $("rest").classList.toggle("down", budget > 0 && rest < 0);

  let perDay;
  if (!budget) perDay = t`Enter your budgets in the settings, then you will see here what is left.`;
  else if (rest < 0) perDay = left === 1 ? t`Over budget, 1 day to go` : t`Over budget, ${left} days to go`;
  else perDay = left === 1 ? t`${money(rest)} for the last day` : t`${money(rest / left)} a day, ${left} days to go`;
  if (carried) perDay += t`, including ${money(carried)} from ${monthName(addMonths(month, -1))}`;
  $("per-day").textContent = perDay;

  const forecast = rest + spent - (spent / day) * daysIn(month);
  $("forecast").hidden = !budget || day < 5 || left <= 7;
  $("forecast").textContent =
    forecast < 0
      ? t`If you carry on like this, you will be about ${euros(-forecast)} over at the end of the month.`
      : t`If you carry on like this, about ${euros(forecast)} will be left at the end of the month.`;

  const notes = state.fixed
    .filter((f) => f.cancelBy >= today() && f.cancelBy <= toIso(addDays(new Date(), 30)))
    .sort((x, y) => x.cancelBy.localeCompare(y.cancelBy))
    .map((f) => t`${f.name}: cancel by ${formatDate(f.cancelBy)}. Do you still need it?`);
  if (left <= 7 && rest >= 1)
    notes.push(
      t`Final stretch: if ${money(rest)} is still left, you can put it into savings at the end of the month. Your emergency fund would then be at ${euros(b.fund() + rest)}.`,
    );
  $("notes").innerHTML = notes.map((n) => `<p class="note">${esc(n)}</p>`).join("");

  $("backup-due").hidden = !b.backupDue();
  $("backup-failed").hidden = !state.backupFailed;

  $("fund").innerHTML = `${euros(b.fund())} <span class="dim">${t`of ${euros(b.goal())}`}</span>`;
  $("fund-bar").innerHTML = bar(b.goal() ? b.fund() / b.goal() : 0);

  const dates = new Set(state.expenses.map((e) => e.date));
  const first = [...dates].sort()[0];
  const gaps = Array.from({ length: 13 }, (_, i) => i + 1)
    .map((ago) => ({ ago, date: toIso(addDays(new Date(), -ago)) }))
    .filter(({ date }) => date > first && !dates.has(date));
  $("gaps").hidden = !gaps.length;
  $("gaps-title").textContent = gaps.length === 1 ? t`1 day without an entry: fill in` : t`${gaps.length} days without an entry: fill in`;
  $("gaps-list").innerHTML = gaps
    .map(
      ({ ago, date }) =>
        `<div class="item"><span>${dayLabel(date)}</span><button data-fill="${ago}">${t`Fill in`}</button><button data-zero="${date}">${euros(0)}</button></div>`,
    )
    .join("");
}

function renderEntry() {
  const selected = dayField.value;
  dayField.innerHTML =
    options(
      Array.from({ length: 14 }, (_, i) => [
        String(i),
        i === 0 ? t`Today` : i === 1 ? t`Yesterday` : dayLabel(toIso(addDays(new Date(), -i))),
      ]),
      selected,
    ) + options([["other", t`Other date …`]], selected);

  const amount = parseAmount(amountField.value);
  const chosen = kind === "expense" && presets().find((p) => p.name === preset);
  form.classList.toggle("ready", kind === "expense" ? amount >= 0 : amount > 0);
  $("presets").innerHTML = presets()
    .map((p) => `<button type="button" value="${esc(p.name)}" aria-pressed="${p.name === preset}">${esc(p.name)}</button>`)
    .join("");
  $("add").hidden = !(chosen && amount >= 0);
  if (chosen) $("add").textContent = t`Add ${money(amount)} ${preset}`;

  $("targets").innerHTML = kind === "expense" ? expenseTargets(chosen?.category) : receivedTargets(amount);
  $("overspent").hidden = kind !== "expense" || !b.overspent().length;
  $("overspent").innerHTML = b
    .overspent()
    .map(
      (c) =>
        `<div class="item"><span>${t`${esc(b.categoryName(c))} is ${money(-b.leftIn(c))} over.`}</span><button value="${esc(c)}">${t`Balance`}</button></div>`,
    )
    .join("");

  if (!amountField.value) hint(kind === "expense" ? t`New expense: enter the amount` : t`Money or savings: enter the amount`);
  else if (!form.classList.contains("ready")) hint(t`I could not read that amount. Example: 12.50`, "down");
  else if (kind === "received") hint(t`${money(amount)}: now tap where it should go`, "up");
  else hint(chosen ? t`Ready. Add it now` : t`${money(amount)}: now tap “What?” or a category`, "up");
}

const leftText = (left) => (left < 0 ? t`${money(-left)} over` : t`${money(left)} left`);

function expenseTargets(selected) {
  const month = thisMonth();
  const planned = b.totalBudget() > 0;
  const rows = b.categories().map((c) => {
    const budget = b.budgetOf(month, c);
    const left = b.leftIn(c);
    const cls = planned ? tone(budget - left, budget) : "";
    return `<button type="button" class="target ${c === selected ? "selected" : ""}" value="${esc(c)}">
      <span>${esc(b.categoryName(c))}</span><b class="num ${cls}">${planned ? leftText(left) : money(-left)}</b>
      ${bar(budget > 0 ? (budget - left) / budget : planned && left ? 1 : 0, cls)}</button>`;
  });

  const yearly = b.openPots("yearly").map((p) => b.potStatus(p));
  const limit = sum(yearly, (p) => p.limit);
  const left = sum(yearly, (p) => p.left);
  const cls = tone(limit - left, limit);
  const potRows = b.openPots().map((p) => {
    const status = b.potStatus(p);
    const text =
      status.left < 0
        ? t`${money(-status.left)} over`
        : p.kind === "goal"
          ? t`${euros(status.left)} of ${euros(p.amount)} saved`
          : t`${euros(status.left)} of ${euros(status.limit)} left`;
    return `<small>${esc(p.name)}</small><small class="num ${status.left < 0 ? "down" : ""}">${text}</small>`;
  });
  rows.push(`<button type="button" class="target ${selected === b.YEARLY ? "selected" : ""}" value="${b.YEARLY}">
    <span>${t`Yearly budget`}</span><b class="num ${cls}">${limit ? leftText(left) : ""}</b>
    ${limit ? bar((limit - left) / limit, cls) : ""}${potRows.join("")}</button>`);
  return rows.join("");
}

const RECEIVED_HINTS = {
  spend: "You received money. You have more left this month.",
  save: "You received money. The emergency fund grows, what you have left stays the same.",
  move: "You move your own money. The emergency fund grows, you have less left.",
  plan: "Part of your planned saving. The emergency fund grows, what you have left stays the same.",
  pot: "You put money aside for something specific, such as tyres.",
  refund: "You got money back, for example from your health insurance. The pot goes up again, what you have left stays the same.",
};

function receivedTargets(amount) {
  const date = entryDate();
  const rest = b.restOf((b.validDate(date) ? date : today()).slice(0, 7));
  const after = (type) => {
    if (!(amount > 0)) return "";
    if (type === "spend") return t`${money(rest + amount)} left after this`;
    if (type === "move") return t`${money(rest - amount)} left after this`;
    if (type === "save" || type === "plan") return t`Emergency fund after this: ${money(b.fund() + amount)}`;
    return "";
  };
  return Object.entries(RECEIVED_HINTS)
    .filter(([type]) => (type === "pot" ? b.openPots("goal").length : type === "refund" ? b.openPots().length : true))
    .map(([type, text]) => {
      const name = { pot: "Into a pot", refund: "Refund into a pot" }[type] ?? b.RECEIVED[type];
      return `<button type="button" class="target" value="${type}"><span>${tr(name)}</span><b class="num">${after(type)}</b><small class="wide">${tr(text)}</small></button>`;
    })
    .join("");
}

const askAgain = (amount, name) =>
  ask(t`Enter ${money(amount)} again?`, t`The same amount is already entered for this day under “${name}”.`, t`Yes, enter it`);

async function readEntry() {
  const amount = parseAmount(amountField.value);
  const date = entryDate();
  if (!(kind === "expense" ? amount >= 0 : amount > 0)) {
    hint(amountField.value ? t`I could not read that amount. Example: 12.50` : t`Enter the amount first`, "down");
    amountField.focus();
    return null;
  }
  if (!b.validDate(date)) {
    toast(dateError());
    return null;
  }
  if (!(await upToDate())) return null;
  return { amount, date, created: Date.now() };
}
export const dateError = () => t`The date must be between ${formatDate(b.minDate())} and today.`;

async function addExpense(category) {
  const entry = await readEntry();
  if (!entry) return;
  const { amount, date } = entry;
  const month = date.slice(0, 7);

  if (
    amount >= 1000 &&
    !(await ask(t`Really enter ${money(amount)}?`, t`That is a large amount. Is the decimal point right?`, t`Yes, enter it`))
  )
    return;
  const duplicate = amount > 0 && state.expenses.some((e) => e.date === date && e.amount === amount && e.category === category);
  if (duplicate && !(await askAgain(amount, b.categoryName(category)))) return;
  if (category === "shopping" && amount > 0 && date === today() && !(await stillBuy(amount))) return;

  let pot;
  if (category === b.YEARLY && amount > 0 && b.openPots().length) {
    pot = await choosePot("expense", amount);
    if (pot === null) return;
  }

  const id = newId();
  const what = preset ?? (amount ? "" : t`No spending`);
  if (!(await save("expenses", id, { ...entry, category, what, ...(pot && { pot }) }))) return;
  clearEntry();

  let text = t`${money(amount)} added to ${b.categoryName(category)}`;
  const left = b.budgetOf(month, category) - b.spentOn(b.inMonth(state.expenses, month), category);
  if (category === b.YEARLY) text += t`. Doesn’t count towards the monthly budget.`;
  else if (amount > 0 && left < 0 && b.totalBudget(month)) text += t`. ${money(-left)} over budget!`;
  if (pot) text += ` ${potText(pot, date)}`;
  const actions = [[t`Undo`, () => remove("expenses", id)]];
  if (!what) actions.push([t`Where was it?`, () => editEntry("expenses", id, "what")]);
  toast(text + closingNote(date), ...actions);
}

async function stillBuy(amount) {
  const left = b.leftIn("shopping") - amount;
  if (!b.totalBudget() || left >= b.budgetOf(thisMonth(), "shopping") * 0.2) return true;
  $("impulse-title").textContent =
    left < 0 ? t`This puts you ${money(-left)} over your online budget` : t`Only ${money(left)} would be left for online shopping`;
  const answer = await openDialog($("impulse"));
  if (answer === "skip") toast(t`${money(amount)} not spent.`);
  if (answer === "wait") {
    const wish = $("wish-form").elements;
    wish.amount.value = amountInput(amount);
    wish.name.focus();
  }
  if (answer === "skip" || answer === "wait") clearEntry();
  return answer === "buy";
}

// Returns the pot id, "" for no pot, or null when cancelled.
async function choosePot(purpose, amount) {
  $("pot-title").textContent = purpose === "expense" ? t`What for?` : t`Which pot?`;
  $("pot-source").hidden = purpose !== "deposit";
  $("pot-list").innerHTML =
    b
      .openPots(purpose === "deposit" ? "goal" : "")
      .map((p) => potChoice(p, purpose === "expense" ? amount : 0))
      .join("") + (purpose === "expense" ? `<button class="target" value="none">${t`No pot`}</button>` : "");
  const answer = await openDialog($("pot-dialog"));
  return answer === "" || answer === "cancel" ? null : answer === "none" ? "" : answer;
}

async function addReceived(target) {
  const entry = await readEntry();
  if (!entry) return;
  const { amount, date } = entry;
  const what = whatField.value.trim();
  if (rejectIban(what)) return;

  if (target === "refund") return addRefund(entry, what);

  let pot = null;
  let type = target;
  if (target === "pot") {
    pot = await choosePot("deposit");
    if (!pot) return;
    type = $("pot-dialog").querySelector(":checked").value;
  }
  const duplicate = state.received.some((e) => e.date === date && e.amount === amount && (pot ? e.pot === pot : e.type === type));
  if (duplicate && !(await askAgain(amount, pot ? b.potName(pot) : tr(b.RECEIVED[type])))) return;

  const id = newId();
  if (!(await save("received", id, { ...entry, type, what, ...(pot && { pot }) }))) return;
  clearEntry();
  const text = pot
    ? t`${money(amount)} put into “${b.potName(pot)}”`
    : type === "spend"
      ? t`${money(amount)} more to spend`
      : t`${money(amount)} moved to savings`;
  toast(text + closingNote(date), [t`Undo`, () => remove("received", id)]);
}

// A refund is negative spending in the pot.
async function addRefund(entry, what) {
  const pot = await choosePot("refund");
  if (!pot) return;
  const amount = -entry.amount;
  const duplicate = state.expenses.some((e) => e.date === entry.date && e.amount === amount && e.pot === pot);
  if (duplicate && !(await askAgain(entry.amount, b.potName(pot)))) return;
  const id = newId();
  if (!(await save("expenses", id, { ...entry, amount, category: b.YEARLY, pot, what: what || t`Refund` }))) return;
  clearEntry();
  toast(`${t`${money(entry.amount)} refunded into “${b.potName(pot)}”.`} ${potText(pot)}`, [t`Undo`, () => remove("expenses", id)]);
}

form.oninput = renderEntry;
form.onsubmit = (e) => {
  e.preventDefault();
  amountField.blur();
};
$("kind").onclick = (e) => {
  if (!e.target.value || e.target.value === kind) return;
  preset = null;
  whatField.value = "";
  setKind(e.target.value);
};
$("presets").onclick = (e) => {
  if (!e.target.value) return;
  preset = preset === e.target.value ? null : e.target.value;
  renderEntry();
  if (preset && !amountField.value) amountField.focus();
};
dayField.onchange = () => {
  const other = dayField.value === "other";
  dateField.parentNode.hidden = !other;
  if (!other) return;
  dateField.min = b.minDate();
  dateField.max = today();
  dateField.value ||= today();
  dateField.focus();
};
$("add").onclick = once(() => addExpense(presets().find((p) => p.name === preset).category));
$("targets").onclick = once(async (e) => {
  const value = e.target.closest("button")?.value;
  if (!value) return;
  if (kind === "received") return addReceived(value);
  if (value === b.YEARLY && !amountField.value) location.hash = "book/yearly";
  else await addExpense(value);
});
$("gaps-list").onclick = once(async (e) => {
  const { fill, zero } = e.target.dataset;
  if (fill) {
    setKind("expense");
    dayField.value = fill;
    dateField.parentNode.hidden = true;
    amountField.focus();
    hint(t`Enter an expense for ${dayLabel(toIso(addDays(new Date(), -fill)))}`);
  }
  if (zero) {
    const id = newId();
    const entry = { date: zero, amount: 0, category: "other", what: t`No spending`, created: Date.now() };
    if (await save("expenses", id, entry)) toast(t`${dayLabel(zero)}: ${euros(0)} added`, [t`Undo`, () => remove("expenses", id)]);
  }
});

$("overspent").onclick = async (e) => {
  const to = e.target.value;
  if (!to) return;
  const sources = b
    .categories()
    .filter((c) => b.leftIn(c) > 0)
    .sort((x, y) => b.leftIn(y) - b.leftIn(x));
  if (!sources.length) {
    toast(t`No other budget has money left.`);
    return;
  }
  const dialog = $("balance");
  const fields = dialog.querySelector("form").elements;
  $("balance-title").textContent = t`Balance ${b.categoryName(to)}`;
  $("balance-hint").textContent =
    t`${money(-b.leftIn(to))} over. Which budget should the money come from? What’s left for the month stays the same.`;
  fields.from.innerHTML = options(sources.map((c) => [c, `${esc(b.categoryName(c))} (${t`${money(b.leftIn(c))} left`})`]));
  fields.from.onchange = () => (fields.amount.value = amountInput(Math.min(-b.leftIn(to), b.leftIn(fields.from.value))));
  fields.from.onchange();
  if ((await openDialog(dialog)) !== "ok") return;

  const from = fields.from.value;
  const amount = parseAmount(fields.amount.value);
  if (!(amount > 0)) toast(t`I could not read that amount. Example: 12.50`);
  else if (amount > b.leftIn(from)) toast(t`Only ${money(b.leftIn(from))} is left there.`);
  else {
    const before = b.movesIn(thisMonth());
    if (await saveMoves([...before, { id: newId(), from, to, amount, date: today(), created: Date.now() }]))
      toast(t`${money(amount)} moved from ${b.categoryName(from)} to ${b.categoryName(to)}`, [t`Undo`, () => saveMoves(before)]);
  }
};
const saveMoves = (moves) => saveSettings({ moves: { ...state.settings.moves, [thisMonth()]: moves } });
export async function undoMove(move) {
  const hintText = t`${money(move.amount)} goes back to “${b.categoryName(move.from)}”.`;
  if (!(await ask(t`Undo the move?`, hintText, t`Take back`))) return;
  const before = b.movesIn(thisMonth());
  if (await saveMoves(before.filter((m) => m.id !== move.id))) toast(t`Move undone`, [t`Undo`, () => saveMoves(before)]);
}

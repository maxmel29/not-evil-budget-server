import { t, tr, money, euros, amountInput, dayLabel, formatDate, monthLabel, monthName } from "./i18n.js";
import { state } from "./store.js";
import { $, addDays, addMonths, cents, daysIn, esc, isoWeek, monday, monthRange, sum, thisMonth, toDate, today, toIso } from "./util.js";
import { bar, drawRows, tone } from "./ui.js";
import * as b from "./budget.js";
import { potBar, potSummary } from "./pots.js";
import { reopenMonth } from "./closing.js";
import { deleteEntry, editEntry, entryName } from "./edit.js";
import { undoMove } from "./add.js";

const PAGE = 60;
const MODES = ["week", "month", "year"];
const savedMode = localStorage.getItem("budget-mode");
let mode = MODES.includes(savedMode) ? savedMode : "month";
let day = new Date();
let filter = {};
let limit = PAGE;

export function showYearly() {
  open("year", new Date());
  filter = { category: b.YEARLY };
}

function open(newMode, date) {
  mode = newMode;
  day = date;
  filter = {};
  limit = PAGE;
  localStorage.setItem("budget-mode", mode);
}

function period() {
  const [y, m] = [day.getFullYear(), day.getMonth()];
  if (mode === "week") return [monday(day), addDays(monday(day), 6)];
  if (mode === "month") return [new Date(y, m, 1), new Date(y, m + 1, 0)];
  return [new Date(y, 0, 1), new Date(y, 11, 31)];
}

export function renderBook() {
  const [first, last] = period();
  const from = toIso(first);
  const to = toIso(last);
  const month = from.slice(0, 7);
  const start = state.settings.start ?? "";
  const expenses = b.between(state.expenses, from, to);
  const counted = b.budgeted(expenses);
  const spent = b.total(counted);
  // Months before the start month have no budget.
  const reference = mode === "month" ? month < start : expenses.some((e) => e.date < start);

  let months;
  if (mode === "month") months = [[month, 1]];
  else if (mode === "week")
    months = Array.from({ length: 7 }, (_, i) => toIso(addDays(first, i)).slice(0, 7)).map((m) => [m, 1 / daysIn(m)]);
  else {
    const begin = [reference ? b.firstMonth() : b.startMonth(), month].sort()[1];
    const end = [thisMonth(), to.slice(0, 7)].sort()[0];
    months = monthRange(begin, end).map((m) => [m, 1]);
  }
  const share = (value) => sum(months, ([m, part]) => value(m) * part);

  const figures = {
    income: share((m) => b.planOf(m).income),
    fixed: share((m) => b.planOf(m).fixed),
    savings: share((m) => b.planOf(m).savings),
    budgets: share(b.totalBudget),
    carried: mode === "month" ? b.carriedInto(month) : 0,
    received: b.receivedAs("spend", from, to),
    moved: b.receivedAs("move", from, to),
    intoPots: b.receivedAs("potMonth", from, to),
    yearly: b.spentOn(expenses, b.YEARLY),
    spent,
  };
  figures.budget = figures.budgets + figures.carried + figures.received - figures.moved - figures.intoPots;
  figures.rest = figures.budget - spent;

  for (const button of $("modes").children) button.setAttribute("aria-pressed", button.value === mode);
  const short = { day: "numeric", month: "short" };
  $("period").textContent =
    mode === "week"
      ? t`Week ${isoWeek(first)}, ${formatDate(from, short)} – ${formatDate(to, short)}`
      : mode === "month"
        ? monthLabel(month)
        : from.slice(0, 4);
  $("next").disabled = to >= today();
  $("spent").textContent = money(spent);
  $("versus-budget").innerHTML = reference
    ? t`No budget, because the months before ${monthLabel(start)} are for reference only.`
    : !figures.budgets
      ? t`No budget set.`
      : `<span class="${figures.rest < 0 ? "down" : "up"}">${figures.rest < 0 ? t`${money(-figures.rest)} over budget` : t`${money(figures.rest)} under budget`}</span> (${euros(figures.budget)}${mode === "year" ? (months.length === 1 ? t` for 1 month` : t` for ${months.length} months`) : ""})`;

  renderChart(counted, first, last);
  renderFigures(figures, reference, months.length, to, month);
  renderClosed(month);
  renderComparison(first, last);
  renderPots(to < today() ? to : today());
  renderCategories(counted, share, reference || !figures.budgets, month);
  renderShops(counted);
  renderList(expenses, from, to);
}

function renderChart(expenses, first, last) {
  const buckets =
    mode === "year"
      ? monthRange(toIso(first).slice(0, 7), toIso(last).slice(0, 7)).map((m) => ({
          key: m,
          label: formatDate(m, { month: "narrow" }),
          title: monthName(m),
        }))
      : Array.from({ length: mode === "week" ? 7 : last.getDate() }, (_, i) => {
          const key = toIso(addDays(first, i));
          const label = mode === "week" ? formatDate(key, { weekday: "short" }) : i === 0 || (i + 1) % 5 === 0 ? i + 1 : "";
          return { key, label, title: dayLabel(key) };
        });
  for (const x of buckets) x.amount = b.total(expenses.filter((e) => e.date.startsWith(x.key)));
  const max = Math.max(1, ...buckets.map((x) => x.amount));
  const over = (x) => mode === "year" && x.key >= b.startMonth() && b.totalBudget(x.key) > 0 && x.amount > b.totalBudget(x.key);
  $("chart").innerHTML = buckets
    .map(
      (
        x,
      ) => `<button value="${x.key}" class="${x.amount ? "" : "empty"} ${over(x) ? "over" : ""} ${filter.date && filter.date !== x.key ? "faded" : ""}"
        title="${x.title}: ${money(x.amount)}"><i style="height:${(Math.max(0, x.amount) / max) * 100}%"></i><span>${x.label}</span></button>`,
    )
    .join("");
}

const row = (label, value, cls = "") => `<p class="row"><span>${label}</span><b class="num ${cls}">${value}</b></p>`;

function renderFigures(f, reference, months, to, month) {
  const yearly = f.yearly ? row(t`Yearly budget (separate)`, money(f.yearly)) : "";
  let rows;
  if (mode === "week") {
    const days = to <= today() || reference ? 7 : ((new Date().getDay() + 6) % 7) + 1;
    rows = row(t`Average per day`, money(f.spent / days)) + (reference || !f.budgets ? "" : row(t`Budget per day`, money(f.budget / 7)));
  } else if (reference) {
    rows = mode === "year" ? row(t`Average per month`, money(f.spent / months)) : row(t`Spending`, `− ${money(f.spent)}`);
  } else {
    const open = cents(f.income - f.fixed - f.savings - f.budgets);
    rows = [
      row(t`Income`, money(f.income)),
      row(t`Fixed costs`, `− ${money(f.fixed)}`),
      row(t`Saving`, `− ${money(f.savings)}`),
      open && row(open < 0 ? t`Planned above income` : t`Not planned`, `${open < 0 ? "+" : "−"} ${money(Math.abs(open))}`),
      f.carried && row(t`Carried over from ${monthName(addMonths(month, -1))}`, money(f.carried)),
      f.received && row(t`Money received`, `+ ${money(f.received)}`, "up"),
      f.moved && row(t`Extra to savings`, `− ${money(f.moved)}`),
      f.intoPots && row(t`Put into pots`, `− ${money(f.intoPots)}`),
      row(t`Spending`, `− ${money(f.spent)}`),
      f.budgets > 0 && row(t`Remains`, money(f.rest), f.rest < 0 ? "down" : "up"),
    ]
      .filter(Boolean)
      .join("");
  }
  $("figures").innerHTML = rows + yearly;
}

function renderClosed(month) {
  const closed = mode === "month" && state.settings.closed?.[month];
  $("closed").hidden = !closed;
  if (!closed) return;
  const rest = b.restOf(month);
  const text = {
    carry: t`${money(rest)} carried into the next month`,
    none: t`${money(rest)} not carried over`,
    save: rest < 0 ? t`${money(-rest)} covered from savings` : t`${money(rest)} put into savings`,
  }[closed.rest];
  $("closed").innerHTML = `<span>${text}</span><button value="${month}">${t`Change`}</button>`;
}

function renderComparison(first, last) {
  const running = toIso(last) >= today();
  const end = running ? new Date() : last;
  let from;
  let to;
  if (mode === "week") [from, to] = [addDays(first, -7), addDays(end, -7)];
  else if (mode === "month") {
    from = new Date(first.getFullYear(), first.getMonth() - 1, 1);
    const days = daysIn(toIso(from).slice(0, 7));
    to = addDays(from, (running ? Math.min(end.getDate(), days) : days) - 1);
  } else {
    from = new Date(first.getFullYear() - 1, 0, 1);
    to = new Date(end.getFullYear() - 1, end.getMonth(), end.getDate());
  }
  const before = b.budgeted(b.between(state.expenses, toIso(from), toIso(to)));
  const now = b.budgeted(b.between(state.expenses, toIso(first), toIso(end)));
  const name = mode === "week" ? t`last week` : mode === "month" ? monthName(toIso(from).slice(0, 7)) : from.getFullYear();

  const compare = (label, amount, previous) => {
    const diff = cents(amount - previous);
    const text = !diff ? t`same` : diff > 0 ? t`${money(diff)} more` : t`${money(-diff)} less`;
    return `<p class="row"><span>${label}<small>${t`${money(amount)} instead of ${money(previous)}`}</small></span><b class="num ${diff > 0 ? "down" : "up"}">${text}</b></p>`;
  };
  const rows = b
    .allCategories()
    .filter((c) => b.spentOn(now, c) || b.spentOn(before, c))
    .map((c) => compare(esc(b.categoryName(c)), b.spentOn(now, c), b.spentOn(before, c)));
  $("comparison").innerHTML =
    `<p><b>${t`Compared with ${name}`}</b> ${running && before.length ? `<small>${t`up to the same day`}</small>` : ""}</p>` +
    (before.length
      ? compare(t`Total`, b.total(now), b.total(before)) + rows.join("")
      : `<p class="dim">${t`No entries for that time yet.`}</p>`);
}

function renderPots(until) {
  const pots = mode === "year" ? b.pots().filter((p) => !p.deleted || b.potStatus(p, until).spent) : [];
  $("pots-overview").hidden = !pots.length;
  $("pots-overview").lastElementChild.innerHTML = pots
    .map(
      (p) =>
        `<button class="target" data-filter="pot" value="${esc(p.id)}" aria-pressed="${filter.pot === p.id}"><span>${esc(p.name)}</span>${potBar(p, until)}<small class="wide">${potSummary(p, until)}</small></button>`,
    )
    .join("");
}

function renderCategories(expenses, share, reference, month) {
  // The first page already shows the current month.
  $("categories-overview").hidden = mode === "month" && month === thisMonth();
  const rows = b
    .allCategories()
    .map((c) => ({ c, spent: b.spentOn(expenses, c), budget: reference ? 0 : share((m) => b.budgetOf(m, c)) }))
    .filter((x) => x.spent || x.budget);
  const max = Math.max(1, ...rows.map((x) => x.spent));
  $("categories-overview").lastElementChild.innerHTML = rows
    .map(({ c, spent, budget }) => {
      const cls = reference ? "" : tone(spent, budget);
      const whole = reference ? max : budget;
      return `<button class="target" data-filter="category" value="${esc(c)}" aria-pressed="${filter.category === c}">
        <span>${esc(b.categoryName(c))}</span><span class="num"><b class="${cls}">${money(spent)}</b>${reference ? "" : ` <span class="dim">/ ${euros(budget)}</span>`}</span>
        ${bar(whole ? spent / whole : 1, cls)}</button>`;
    })
    .join("");
}

const shopName = (what) => what.replace(/\(.*$/, "").trim();
const shopKey = (what) => shopName(what).toLowerCase();
export function byShop(expenses) {
  const shops = new Map();
  for (const e of expenses) {
    const shop = shops.get(shopKey(e.what)) ?? { key: shopKey(e.what), name: shopName(e.what), amount: 0, count: 0 };
    shop.amount += e.amount;
    shop.count++;
    shops.set(shop.key, shop);
  }
  return [...shops.values()].filter((s) => s.amount > 0).sort((x, y) => y.count - x.count);
}

function renderShops(expenses) {
  const shops = byShop(expenses)
    .sort((x, y) => y.amount - x.amount)
    .slice(0, 10);
  $("shops-overview").hidden = !shops.length;
  $("shops-overview").lastElementChild.innerHTML = shops
    .map(
      (s) =>
        `<button class="target" data-filter="shop" value="${esc(s.key)}" aria-pressed="${filter.shop === s.key}"><span>${esc(s.name) || t`No name`} <small>${s.count}×</small></span><b class="num">${money(s.amount)}</b>${bar(s.amount / shops[0].amount)}</button>`,
    )
    .join("");
}

function renderList(expenses, from, to) {
  const query = $("search").value.trim().toLowerCase();
  const matches = (e) =>
    (!filter.category || e.category === filter.category) &&
    (!filter.pot || e.pot === filter.pot) &&
    (filter.shop == null || (e.category && e.category !== b.YEARLY && shopKey(e.what) === filter.shop)) &&
    (!filter.date || e.date.startsWith(filter.date)) &&
    (!query || [e.what, b.potName(e.pot), typeName(e), amountInput(e.amount)].join(" ").toLowerCase().includes(query));
  const entries = [...expenses, ...b.between(state.received, from, to)].filter(matches);
  const filtered = Object.keys(filter).length > 0 || query;
  const moves = Object.values(state.settings.moves ?? {})
    .flat()
    .filter((m) => m.date >= from && m.date <= to && (!filter.date || m.date.startsWith(filter.date)));
  const showMoves = !query && filter.category == null && filter.pot == null && filter.shop == null;
  const rows = [...entries, ...(showMoves ? moves : [])].sort(b.byDate);

  $("show-all").hidden = !filtered;
  $("show-more").hidden = rows.length <= limit;
  $("entries-title").textContent = entries.length === 1 ? t`1 entry` : t`${entries.length} entries`;
  if (filtered) $("entries-title").textContent += `, ${money(b.total(entries.filter((e) => e.category)))}`;

  let date;
  const html = rows.slice(0, limit).map((e) => {
    const heading = e.date === date ? "" : `<p class="day">${dayLabel(e.date)}</p>`;
    date = e.date;
    return heading + (e.from ? moveRow(e) : entryRow(e));
  });
  drawRows($("entries"), html.join("") || `<p class="dim">${query ? t`Nothing found.` : t`No entries in this period.`}</p>`);
}

const typeName = (e) => (e.type ? tr(b.RECEIVED[e.type]) : b.categoryName(e.category));

function entryRow(e) {
  const plus = e.type || e.amount < 0;
  const pot = b.potName(e.pot);
  return `<div class="entry" data-list="${e.type ? "received" : "expenses"}" data-id="${esc(e.id)}" data-left="${t`Delete`}" data-right="${t`Change`}" role="button" tabindex="0">
    <div><span>${esc(entryName(e))}</span><b class="num ${plus ? "up" : ""}">${plus ? "+" : e.amount ? "−" : ""} ${money(Math.abs(e.amount))}</b>
    <small>${esc(pot ? `${typeName(e)}, ${pot}` : typeName(e))}</small></div></div>`;
}

function moveRow(m) {
  const current = m.date.startsWith(thisMonth());
  const undo = t`Take back`;
  return `<div class="entry" ${current ? `data-move="${esc(m.id)}" data-left="${undo}" data-right="${undo}" role="button" tabindex="0"` : ""}>
    <div><span>${esc(b.categoryName(m.from))} → ${esc(b.categoryName(m.to))}</span><span class="num">${money(m.amount)}</span><small>${t`Budget moved`}</small></div></div>`;
}

$("modes").onclick = (e) => {
  if (!e.target.value) return;
  open(e.target.value, day > new Date() ? new Date() : day);
  renderBook();
};
function step(n) {
  const [y, m] = [day.getFullYear(), day.getMonth()];
  open(mode, mode === "week" ? addDays(day, 7 * n) : mode === "month" ? new Date(y, m + n, 1) : new Date(y + n, 0, 1));
  renderBook();
}
$("previous").onclick = () => step(-1);
$("next").onclick = () => step(1);
$("chart").onclick = (e) => {
  const key = e.target.closest("button")?.value;
  if (!key) return;
  if (mode === "year") open("month", toDate(key));
  else toggle("date", key);
  renderBook();
};
function toggle(name, value) {
  const { [name]: old, ...rest } = filter;
  filter = old === value ? rest : { ...rest, [name]: value };
}
$("view-book").addEventListener("click", (e) => {
  const button = e.target.closest("[data-filter]");
  if (!button) return;
  const others = { category: "pot", pot: "category" };
  delete filter[others[button.dataset.filter]];
  toggle(button.dataset.filter, button.value);
  renderBook();
  if (button.dataset.filter === "shop") $("entries-title").scrollIntoView();
});
$("closed").onclick = (e) => e.target.value && reopenMonth(e.target.value);
$("search").oninput = () => {
  limit = PAGE;
  renderBook();
};
$("show-more").onclick = () => {
  limit += 100;
  renderBook();
};
$("show-all").onclick = () => {
  filter = {};
  $("search").value = "";
  renderBook();
};

const list = $("entries");
const findEntry = ({ list, id }) => state[list].find((e) => e.id === id);
function openRow({ dataset }) {
  if (dataset.move) undoMove(b.movesIn(thisMonth()).find((m) => m.id === dataset.move));
  else if (dataset.id) editEntry(dataset.list, dataset.id);
}

const SWIPE = 90;
let swipe = null;
let swiped = false;
list.onclick = (e) => {
  const entry = e.target.closest(".entry");
  if (entry && !swiped) openRow(entry);
};
list.onkeydown = (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    openRow(e.target);
  }
};
list.onpointerdown = (e) => {
  swiped = false;
  const entry = e.target.closest("[role=button]");
  if (entry && e.isPrimary && e.button === 0) swipe = { entry, x: e.clientX, y: e.clientY, dx: 0 };
};
list.onpointermove = (e) => {
  if (!swipe) return;
  const dx = e.clientX - swipe.x;
  // Leave vertical movement to scrolling.
  if (!swiped && Math.abs(e.clientY - swipe.y) > Math.max(10, Math.abs(dx))) swipe = null;
  if (!swipe || (!swiped && Math.abs(dx) < 10)) return;
  if (!swiped) list.setPointerCapture(e.pointerId);
  swiped = true;
  swipe.dx = Math.max(-150, Math.min(150, dx));
  swipe.entry.dataset.swipe = dx > 0 ? "right" : "left";
  swipe.entry.firstElementChild.style.transform = `translateX(${swipe.dx}px)`;
};
function endSwipe() {
  if (!swipe) return;
  const { entry, dx } = swipe;
  swipe = null;
  delete entry.dataset.swipe;
  entry.firstElementChild.style.transform = "";
  return Math.abs(dx) >= SWIPE ? { entry, dx } : null;
}
list.onpointerup = () => {
  const done = endSwipe();
  if (!done) return;
  if (done.dx > 0 && done.entry.dataset.id) deleteEntry(done.entry.dataset.list, findEntry(done.entry.dataset));
  else openRow(done.entry);
};
list.onpointercancel = endSwipe;

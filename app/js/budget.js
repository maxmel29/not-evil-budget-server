import { tr, t } from "./i18n.js";
import { state } from "./store.js";
import { addMonths, cents, daysIn, monthRange, sum, thisMonth, toDate, today } from "./util.js";

export const YEARLY = "yearly";
const BASE = {
  groceries: "Groceries / household",
  eating: "Eating out / delivery",
  shopping: "Online shopping",
  transport: "Transport / fuel",
  other: "Other",
};
export const MAX_CATEGORIES = 7;

export const RECEIVED = {
  spend: "To spend",
  save: "Straight to savings",
  move: "From my account to savings",
  plan: "Planned saving",
  potExtra: "Into a pot",
  potMonth: "Into a pot",
};
export const isPotDeposit = (entry) => entry.type === "potExtra" || entry.type === "potMonth";

const ownCategories = () => state.settings.categories ?? [];
export const categories = () => [
  ...Object.keys(BASE),
  ...ownCategories()
    .filter((c) => !c.deleted)
    .map((c) => c.id),
];
export const allCategories = () => [...Object.keys(BASE), ...ownCategories().map((c) => c.id)];
export const categoryName = (id) =>
  id === YEARLY ? t`Yearly budget` : BASE[id] ? tr(BASE[id]) : (ownCategories().find((c) => c.id === id)?.name ?? t`Other`);

const perMonth = (list) => sum(list, (x) => x.amount / x.every);
export const monthlyIncome = () => perMonth(state.income);
export const monthlyFixed = () => perMonth(state.fixed);

const amount = (e) => e.amount;
export const inMonth = (list, month) => list.filter((e) => e.date.startsWith(month));
export const between = (list, from, to) => list.filter((e) => e.date >= from && e.date <= to);
export const budgeted = (expenses) => expenses.filter((e) => e.category !== YEARLY);
export const spentOn = (expenses, category) =>
  sum(
    expenses.filter((e) => e.category === category),
    amount,
  );
export const total = (entries) => sum(entries, amount);
export const byDate = (a, b) => b.date.localeCompare(a.date) || b.created - a.created;

const currentPlan = () => ({
  income: monthlyIncome(),
  fixed: monthlyFixed(),
  savings: state.settings.savings ?? 0,
  fundRate: state.settings.fundRate ?? 0,
  budgets: Object.fromEntries(categories().map((c) => [c, state.settings.budgets?.[c] ?? 0])),
});
export const planOf = (month) => state.settings.snapshots?.[month] ?? currentPlan();
export const totalBudget = (month = thisMonth()) => sum(Object.values(planOf(month).budgets));

export const movesIn = (month) => state.settings.moves?.[month] ?? [];
export const budgetOf = (month, category) =>
  cents(
    (planOf(month).budgets[category] ?? 0) +
      sum(movesIn(month), (m) => (m.to === category ? m.amount : m.from === category ? -m.amount : 0)),
  );
export const leftIn = (category) => cents(budgetOf(thisMonth(), category) - spentOn(inMonth(state.expenses, thisMonth()), category));
export const overspent = () => (totalBudget() ? categories().filter((c) => leftIn(c) < 0) : []);

export const firstMonth = () => state.expenses.reduce((min, e) => (e.date < min ? e.date : min), today()).slice(0, 7);
export const startMonth = () => {
  const first = firstMonth();
  const start = state.settings.start ?? "";
  return first < start ? start : first;
};
export const minDate = () => `${[firstMonth(), addMonths(thisMonth(), -1), state.settings.start || thisMonth()].sort()[0]}-01`;
export const validDate = (date) => /^\d{4}-\d\d-\d\d$/.test(date) && date >= minDate() && date <= today();

export const receivedAs = (type, from, to) => total(between(state.received, from, to).filter((e) => e.type === type));
const receivedIn = (type, month) => receivedAs(type, `${month}-01`, `${month}-31`);
export const plannedSaving = (month) => Math.max(0, planOf(month).fundRate - receivedIn("plan", month));

const cache = new Map();
export const clearCache = () => cache.clear();
export function restOf(month) {
  if (!cache.has(month)) {
    const extra = receivedIn("spend", month) - receivedIn("move", month) - receivedIn("potMonth", month);
    cache.set(month, cents(totalBudget(month) + carriedInto(month) + extra - total(budgeted(inMonth(state.expenses, month)))));
  }
  return cache.get(month);
}
export function carriedInto(month) {
  const previous = addMonths(month, -1);
  return state.settings.closed?.[previous]?.rest === "carry" ? restOf(previous) : 0;
}

export const saved = () =>
  sum(
    Object.entries(state.settings.closed ?? {}),
    ([month, c]) => (c.rest === "save" ? restOf(month) : 0) + (c.planned ? plannedSaving(month) : 0),
  ) + total(state.received.filter((e) => ["save", "move", "plan"].includes(e.type)));
export const fund = () => (state.settings.fund ?? 0) + saved();
export const livingCosts = () => monthlyFixed() + totalBudget();
export const goal = () => state.settings.goal?.amount ?? (state.settings.goal?.months ?? 3) * livingCosts();

// Without a budget there is nothing to settle, only money to put aside.
const canClose = (month) => totalBudget(month) > 0 || restOf(month) > 0 || plannedSaving(month) > 0;
export const monthToClose = () =>
  monthRange(startMonth(), addMonths(thisMonth(), -1)).find((month) => !state.settings.closed?.[month] && canClose(month));

// Past months keep the budgets they had, so later changes to the settings do not rewrite them.
export function missingSnapshots() {
  const missing = monthRange(startMonth(), addMonths(thisMonth(), -1)).filter((month) => !state.settings.snapshots?.[month]);
  return missing.length ? { ...state.settings.snapshots, ...Object.fromEntries(missing.map((month) => [month, currentPlan()])) } : null;
}

export const pots = () => state.settings.pots ?? [];
export const openPots = (kind) => pots().filter((p) => !p.deleted && (!kind || p.kind === kind));
export const findPot = (id) => pots().find((p) => p.id === id);
export const potName = (id) => findPot(id)?.name ?? "";

// pot.before = { 2026: 500 } means the yearly budget was 500 up to and including 2026.
const yearlyAmount = (pot, year) => {
  const changed = Object.keys(pot.before ?? {})
    .sort()
    .find((y) => y >= year);
  return changed ? pot.before[changed] : pot.amount;
};
export function potStatus(pot, until = today()) {
  const year = until.slice(0, 4);
  const own = state.expenses.filter((e) => e.pot === pot.id && e.date <= until);
  if (pot.kind === "yearly") {
    const limit = yearlyAmount(pot, year);
    const spent = total(inMonth(own, year));
    return { limit, spent, left: cents(limit - spent) };
  }
  const paidIn = total(state.received.filter((e) => e.pot === pot.id && e.date <= until));
  return { limit: pot.amount, spent: total(own), left: cents(paidIn - total(own)) };
}
export function potRate(pot) {
  const missing = pot.amount - potStatus(pot).left;
  const [from, to] = [thisMonth(), pot.due].map(toDate);
  const months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
  return Math.ceil((missing / months) * 100) / 100;
}

export const daysLeft = () => daysIn(thisMonth()) - new Date().getDate() + 1;

// Two weeks after the last backup, or after the first entry.
export const backupDue = () => {
  const { expenses, settings } = state;
  const since = settings.lastBackup ? toDate(settings.lastBackup) : Math.min(...expenses.map((e) => e.created));
  return Date.now() - since > 14 * 864e5;
};

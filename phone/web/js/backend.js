// Same functions as app/js/backend.js, but the data stays on the phone.
import * as storage from "./storage.js";

const PATH = /^(?:lists\/(expenses|received|fixed|income)\/[\w-]{1,64}|settings)$/;

// The same rules as in server.py. The app does not start with settings that break them.
const isObject = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
const number = (x) => Number.isFinite(x) && Math.abs(x) <= 1e15;
const text = (x) => typeof x === "string";
const pattern = (regex) => (x) => text(x) && regex.test(x);
const listOf = (check) => (x) => Array.isArray(x) && x.every(check);
const table = (check) => (x) => isObject(x) && Object.values(x).every(check);
// Fields that are not named here are allowed.
const fields =
  (needed, optional = {}) =>
  (x) =>
    isObject(x) &&
    Object.entries(needed).every(([key, check]) => check(x[key])) &&
    Object.entries(optional).every(([key, check]) => x[key] == null || check(x[key]));

const day = pattern(/^\d{4}-\d\d-\d\d$/);
const month = pattern(/^\d{4}-\d\d$/);
const dated = { date: day, amount: number, what: text };
const regular = { name: text, amount: number, every: (x) => [1, 3, 6, 12].includes(x) };
const CHECKS = {
  expenses: fields({ ...dated, category: text }, { pot: text, created: number }),
  received: fields({ ...dated, type: text }, { pot: text, created: number }),
  fixed: fields(regular, { day: (x) => Number.isInteger(x) && x >= 0 && x <= 31, cancelBy: day }),
  income: fields(regular),
  settings: fields(
    {},
    {
      lang: text,
      currency: text,
      start: (x) => x === "" || month(x),
      lastBackup: day,
      savings: number,
      fund: number,
      fundRate: number,
      goal: fields({}, { amount: number, months: number }),
      budgets: table(number),
      categories: listOf(fields({ id: text, name: text })),
      pots: listOf(fields({ id: text, name: text, kind: text, amount: number }, { due: month, before: table(number) })),
      presets: listOf(fields({ name: text, category: text })),
      wishes: listOf(fields({ id: text, name: text, amount: number, created: number })),
      snapshots: table(fields({ budgets: table(number) }, { fundRate: number })),
      moves: table(listOf(fields({ id: text, from: text, to: text, amount: number, date: day }))),
      closed: table(fields({ rest: text })),
    },
  ),
};

function check(path, data) {
  const match = PATH.exec(path);
  if (!match || !CHECKS[match[1] ?? "settings"](data)) throw new Error(`Not valid: ${path}`);
}

// No limit, so a backup is restored completely or not at all.
export const MAX_DOCS = Infinity;

export async function putMany(docs) {
  for (const [path, data] of Object.entries(docs)) if (data !== null) check(path, data);
  return { rev: await storage.write(() => docs) };
}
export const put = async (path, data) => ({ ...(await putMany({ [path]: data })), data });
export const remove = (path) => putMany({ [path]: null });

// Changes single fields, so two open windows do not overwrite each other. null removes a field.
export async function mergeSettings(changes) {
  let data;
  const rev = await storage.write((settings) => {
    data = Object.fromEntries(Object.entries({ ...settings, ...changes }).filter(([, value]) => value != null));
    return { settings: data };
  });
  return { rev, data };
}
export const wipe = async () => ({ rev: await storage.clear() });

export async function load(known) {
  const found = await storage.read(known);
  return found && { ...found, backedUp: null };
}

// Only the version with a server has a sign-in.
export const signOut = () => {};

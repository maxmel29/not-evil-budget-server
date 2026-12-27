// Same functions as app/js/backend.js, but the data stays on the phone.
import * as storage from "./storage.js";

const PATH = /^(?:lists\/(expenses|received|fixed|income)\/[\w-]{1,64}|settings)$/;

// The rules of server.py and more, so a broken backup file cannot keep the app from starting.
const isObject = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
const isList = (x) => Array.isArray(x) && x.every(isObject);
const isNumber = Number.isFinite;
const isText = (x) => typeof x === "string";
const SETTINGS = [
  [isList, ["categories", "pots", "presets", "wishes"]],
  [isObject, ["budgets", "snapshots", "moves", "goal"]],
  [isNumber, ["savings", "fund", "fundRate"]],
  [isText, ["lang", "currency", "start", "lastBackup"]],
];
const validSettings = (data) => SETTINGS.every(([valid, keys]) => keys.every((key) => data[key] == null || valid(data[key])));

function validEntry(list, data) {
  const dated = list === "expenses" || list === "received";
  const texts = dated ? ["what", list === "expenses" ? "category" : "type"] : ["name"];
  return (
    isNumber(data.amount) &&
    Math.abs(data.amount) <= 1e7 &&
    (dated ? /^\d{4}-\d\d-\d\d$/.test(data.date) : [1, 3, 6, 12].includes(data.every)) &&
    texts.every((key) => isText(data[key]))
  );
}

function check(path, data) {
  const match = PATH.exec(path);
  const valid = match && isObject(data) && (match[1] ? validEntry(match[1], data) : validSettings(data));
  if (!valid) throw new Error(`Not valid: ${path}`);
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

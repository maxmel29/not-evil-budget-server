import { t } from "./i18n.js";
import { $ } from "./util.js";
import { toast } from "./ui.js";
import * as backend from "./backend.js";

const LISTS = ["expenses", "received", "fixed", "income"];
export const state = { expenses: [], received: [], fixed: [], income: [], settings: {}, backedUp: null };

let docs = null;
let rev = -1;
let stale = false;
let writes = 0;
let pending = 0;
let loading = null;
let onChange;

function apply() {
  for (const list of LISTS) state[list] = [];
  for (const [path, data] of Object.entries(docs)) {
    const [, list, id] = path.split("/");
    if (list) state[list].push({ ...data, id });
  }
  state.settings = docs.settings ?? {};
  return onChange();
}

async function load() {
  for (;;) {
    const before = writes;
    const res = await backend.load(stale || !docs ? null : rev);
    // An answer from before our own write would bring back the old state.
    if (pending || before !== writes) {
      await new Promise((done) => setTimeout(done, 150));
      continue;
    }
    if (res) {
      ({ docs, rev } = res);
      stale = false;
      state.backedUp = res.backedUp;
      await apply();
    }
    return;
  }
}

async function refresh() {
  if (document.hidden) return;
  loading ??= load().finally(() => (loading = null));
  try {
    await loading;
    $("offline").hidden = true;
  } catch {
    $("offline").hidden = false;
  }
}

export function start(changed) {
  onChange = changed;
  document.addEventListener("visibilitychange", refresh);
  addEventListener("online", refresh);
  setInterval(refresh, 30000);
  return refresh();
}

async function write(request, change) {
  pending++;
  writes++;
  try {
    const res = await request;
    change(res.data);
    // A skipped revision means another device wrote in between.
    if (res.rev === rev + 1) rev = res.rev;
    else stale = true;
    await apply();
    return true;
  } catch (e) {
    stale = true;
    toast(
      e.name === "TimeoutError"
        ? t`Saving takes too long. Check your internet and look in the budget book before you try again.`
        : t`Saving did not work. Please try again.`,
    );
    return false;
  } finally {
    pending--;
    writes++;
  }
}

export function save(list, id, data) {
  const path = `lists/${list}/${id}`;
  return write(backend.put(path, data), (saved) => (docs[path] = saved));
}
export const saveSettings = (changes) => write(backend.mergeSettings(changes), (saved) => (docs.settings = saved));
export function remove(list, id) {
  const path = `lists/${list}/${id}`;
  return write(backend.remove(path), () => delete docs[path]);
}
export const removeAll = () => write(backend.wipe(), () => (docs = {}));

// Data by path, null deletes.
export async function saveMany(changes) {
  const entries = Object.entries(changes);
  for (let i = 0; i < entries.length; i += backend.MAX_DOCS) {
    const part = Object.fromEntries(entries.slice(i, i + backend.MAX_DOCS));
    const ok = await write(backend.putMany(part), () => {
      for (const [path, data] of Object.entries(part)) {
        if (data) docs[path] = data;
        else delete docs[path];
      }
    });
    if (!ok) return false;
  }
  return true;
}

import { t } from "./i18n.js";
import { $ } from "./util.js";
import { toast } from "./ui.js";
import * as backend from "./backend.js";
import { mergeChange } from "./merge.js";

const LISTS = ["expenses", "received", "fixed", "income"];
export const state = { expenses: [], received: [], fixed: [], income: [], settings: {}, backedUp: null, backupFailed: false };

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
      state.backupFailed = res.backupFailed;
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

// After a failed save, the entry may have arrived anyway. So the data is loaded again before the next one.
export async function upToDate() {
  if (stale) await refresh();
  if (stale) toast(t`Saving did not work. Please try again.`);
  return !stale;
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
  const slow = setTimeout(() => toast(t`Saving…`), 400);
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
    clearTimeout(slow);
    pending--;
    writes++;
  }
}

export function save(list, id, data) {
  const path = `lists/${list}/${id}`;
  return write(backend.put(path, data), (saved) => (docs[path] = saved));
}
// Another device may have changed the same list in the meantime. So the newest state is loaded first and both changes are kept.
export async function saveSettings(changes) {
  const before = state.settings;
  await refresh();
  const merged = Object.entries(changes).map(([key, value]) => [key, mergeChange(before[key], value, state.settings[key])]);
  return write(backend.mergeSettings(Object.fromEntries(merged)), (saved) => (docs.settings = saved));
}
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

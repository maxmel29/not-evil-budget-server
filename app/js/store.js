import { t } from "./i18n.js";
import { $ } from "./util.js";
import { toast } from "./ui.js";

const LISTS = ["expenses", "received", "fixed", "income"];
export const state = { expenses: [], received: [], fixed: [], income: [], settings: {}, backedUp: null };

let docs = null;
let rev = -1;
let stale = false;
let writes = 0;
let pending = 0;
let loading = null;
let onChange;

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
    headers: { "X-Budget-App": "1", "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (res.status === 401) location.replace("/login");
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status}`);
  return res.status === 204 ? null : res.json();
}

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
    const res = await call("GET", stale || !docs ? "/api/data" : `/api/data?rev=${rev}`);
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

async function write(method, url, body, change) {
  pending++;
  writes++;
  try {
    const res = await call(method, url, body);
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

const writeDoc = (method, path, body) => write(method, `/api/doc/${path}`, body, (data) => (docs[path] = data));
export const save = (list, id, data) => writeDoc("PUT", `lists/${list}/${id}`, data);
export const saveSettings = (changes) => writeDoc("PATCH", "settings", changes);
export const remove = (list, id) => write("DELETE", `/api/doc/lists/${list}/${id}`, undefined, () => delete docs[`lists/${list}/${id}`]);
export const removeAll = () => write("DELETE", "/api/data", undefined, () => (docs = {}));

// Data by path, null deletes.
export async function saveMany(changes) {
  const entries = Object.entries(changes);
  for (let i = 0; i < entries.length; i += 1000) {
    const part = Object.fromEntries(entries.slice(i, i + 1000));
    const ok = await write("POST", "/api/data", part, () => {
      for (const [path, data] of Object.entries(part)) {
        if (data) docs[path] = data;
        else delete docs[path];
      }
    });
    if (!ok) return false;
  }
  return true;
}

export async function signOut() {
  await call("POST", "/api/logout");
  location.replace("/login");
}

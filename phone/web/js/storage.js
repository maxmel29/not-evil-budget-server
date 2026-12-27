// The data as documents by path in the database of the browser. rev counts every change.
const result = (request) =>
  new Promise((done, failed) => {
    request.onsuccess = () => done(request.result);
    request.onerror = () => failed(request.error);
  });

let opened = null;
function open() {
  opened ??= new Promise((done, failed) => {
    const request = indexedDB.open("not-evil-budget", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("docs");
      request.result.createObjectStore("meta");
    };
    request.onerror = () => failed(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => (opened = null);
      db.onversionchange = () => db.close();
      done(db);
    };
  });
  opened.catch(() => (opened = null));
  return opened;
}

async function transaction(mode, fn) {
  const run = async () => {
    const tx = (await open()).transaction(["docs", "meta"], mode, { durability: "strict" });
    const finished = new Promise((done, failed) => {
      tx.oncomplete = done;
      tx.onabort = () => failed(tx.error ?? new Error("Not saved"));
    });
    finished.catch(() => {});
    const value = await fn(tx.objectStore("docs"), tx.objectStore("meta"));
    await finished;
    return value;
  };
  try {
    return await run();
  } catch {
    // Phones can close the database while the app is in the background. Every change can safely run twice.
    opened = null;
    return run();
  }
}

const currentRev = async (meta) => (await result(meta.get("rev"))) ?? 0;
async function nextRev(meta) {
  const rev = (await currentRev(meta)) + 1;
  meta.put(rev, "rev");
  return rev;
}

// Resolves with null if nothing has changed since the known rev.
export const read = (known) =>
  transaction("readonly", async (store, meta) => {
    const rev = await currentRev(meta);
    if (rev === known) return null;
    const [paths, data] = await Promise.all([result(store.getAllKeys()), result(store.getAll())]);
    return { rev, docs: Object.fromEntries(paths.map((path, i) => [path, data[i]])) };
  });

// change gets the settings and returns documents by path. null deletes.
export const write = (change) =>
  transaction("readwrite", async (store, meta) => {
    const changes = change((await result(store.get("settings"))) ?? {});
    for (const [path, data] of Object.entries(changes)) {
      if (data === null) store.delete(path);
      else store.put(data, path);
    }
    return nextRev(meta);
  });

export const clear = () =>
  transaction("readwrite", (store, meta) => {
    store.clear();
    return nextRev(meta);
  });

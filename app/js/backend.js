// The connection to server.py. The phone version brings its own file with the same functions.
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

// The server limits the size of one request.
export const MAX_DOCS = 1000;

let backupFailed = false;
// Resolves with null if nothing has changed since rev, and backups still work or still fail.
export async function load(rev) {
  const res = await call("GET", rev === null ? "/api/data" : `/api/data?rev=${rev}&backupFailed=${backupFailed}`);
  if (res) ({ backupFailed } = res);
  return res;
}
export const put = (path, data) => call("PUT", `/api/doc/${path}`, data);
export const putMany = (docs) => call("POST", "/api/data", docs);
export const mergeSettings = (changes) => call("PATCH", "/api/doc/settings", changes);
export const remove = (path) => call("DELETE", `/api/doc/${path}`);
export const wipe = () => call("DELETE", "/api/data");

export async function signOut() {
  await call("POST", "/api/logout");
  location.replace("/login");
}

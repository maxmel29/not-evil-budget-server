// The data as documents by path in the database of the Android app, see Storage.java.
/* global nativeStorage */
let rev = 0;
const docs = () => JSON.parse(nativeStorage.read());

export const read = async (known) => (known === rev ? null : { rev, docs: docs() });

export async function write(change) {
  const changes = change(docs().settings ?? {});
  const texts = Object.entries(changes).map(([path, data]) => [path, data && JSON.stringify(data)]);
  nativeStorage.write(JSON.stringify(Object.fromEntries(texts)));
  return ++rev;
}

export async function clear() {
  nativeStorage.clear();
  return ++rev;
}

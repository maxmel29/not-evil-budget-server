const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const isObject = (x) => typeof x === "object" && x !== null;
const byId = (list) => Object.fromEntries(list.map((x) => [`id ${x.id ?? x.name}`, x]));

// before became mine here and theirs on another device. The result has both changes. If both changed the same value, mine wins.
export function mergeChange(before, mine, theirs) {
  if (same(before, theirs) || !isObject(mine) || !isObject(theirs)) return mine;
  if (Array.isArray(mine)) return Object.values(mergeChange(byId(before ?? []), byId(mine), byId(theirs)));
  const result = { ...theirs };
  for (const key of new Set([...Object.keys(before ?? {}), ...Object.keys(mine)])) {
    if (!(key in mine)) delete result[key];
    else if (!same(before?.[key], mine[key])) result[key] = mergeChange(before?.[key], mine[key], theirs[key]);
  }
  return result;
}

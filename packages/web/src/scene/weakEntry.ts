/** What `map` holds for `key`, made by `make` and kept the first time it is asked for, an `undefined` made included. */
export function entry<K extends object, V>(map: WeakMap<K, V>, key: K, make: () => NoInfer<V>): V {
  if (map.has(key)) return map.get(key) as V;
  const value = make();
  map.set(key, value);
  return value;
}

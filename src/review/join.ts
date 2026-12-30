// Merge only at a shared location, after independent judgment and scoring.
/** Return the first observation at a place so that later readers can add their names. */
export function joinPlace<T>(items: T[], item: T, key: (item: T) => string): T {
  const same = items.find((entry) => key(entry) === key(item))
  if (same) return same
  items.push(item)
  return item
}

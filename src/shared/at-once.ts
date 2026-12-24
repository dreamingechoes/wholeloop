// Runs several slow pieces of work at the same time, with a limit. The machine and the accounts of the
// person set how many are too many, so the caller always says it.

/** Starts nothing new after a failure, and waits for what is running before it fails. */
export async function atOnce<T>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  const left = [...items]
  const failures: unknown[] = []
  const worker = async () => {
    for (let item = left.shift(); item !== undefined && !failures.length; item = left.shift())
      try {
        await work(item)
      } catch (error) {
        failures.push(error)
      }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  if (failures.length) throw failures[0]
}

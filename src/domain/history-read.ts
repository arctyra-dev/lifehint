import type { EntryKind } from "@/contracts";

/** Read validated calendar dates concurrently without overwhelming the database pool. */
export async function readHistoryRange<T>(
  from: string,
  span: number,
  read: (date: string, kind: EntryKind) => Promise<T>,
  signal?: AbortSignal,
): Promise<T[]> {
  const count = (span + 1) * 2;
  const result = new Array<T>(count);
  const start = Date.parse(`${from}T00:00:00Z`);
  let next = 0;
  let failed = false;
  async function worker() {
    while (!failed && next < count) {
      if (signal?.aborted) { failed = true; signal.throwIfAborted(); }
      const index = next++;
      const date = new Date(start + Math.floor(index / 2) * 86_400_000).toISOString().slice(0, 10);
      try {
        result[index] = await read(date, index % 2 === 0 ? "day" : "night");
        signal?.throwIfAborted();
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, count) }, () => worker()));
  return result;
}

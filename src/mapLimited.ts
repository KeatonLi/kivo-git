/** Keep Git process fan-out bounded, preserving the original order of registrations. */
export async function mapLimited<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const output: R[] = [];
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      output[index] = await task(items[index]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, Math.max(limit, 1)) }, worker));
  return output;
}

import type { CommitSummary } from './types';

/** Walk newest to oldest. Each occupied slot is waiting for one parent hash. */
export function layoutCommits(commits: CommitSummary[], options: { filtered?: boolean } = {}): CommitSummary[] {
  // A search can omit arbitrary ancestors. Don't carry a dangling rail down
  // every subsequent result. Unfiltered history continues across page ends.
  const visible = options.filtered ? new Set(commits.map(commit => commit.hash)) : undefined;
  const active: (string | undefined)[] = [];
  const freeLane = () => {
    const hole = active.indexOf(undefined);
    return hole === -1 ? active.length : hole;
  };

  return commits.map(commit => {
    const incomingLanes = active.flatMap((hash, index) => hash ? [index] : []);
    const incoming = active.indexOf(commit.hash);
    const hasIncoming = incoming !== -1;
    // A separate tip must not sit on a line passing through this row.
    const lane = hasIncoming ? incoming : freeLane();
    active[lane] = undefined;
    const parentLanes: number[] = [];
    for (const parent of commit.parents) {
      if (visible && !visible.has(parent)) continue;
      let target = active.indexOf(parent);
      if (target === -1) {
        // Once all lines have met, start the next chain in the first slot.
        const continuing = parentLanes.length === 0 && active.some(Boolean);
        target = continuing ? lane : freeLane();
        active[target] = parent;
      }
      parentLanes.push(target);
    }
    // Reuse gaps without moving other paths or invalidating earlier targets.
    while (active.length && active.at(-1) === undefined) active.pop();
    const laneTransitions = [
      ...incomingLanes.filter(from => from !== lane).map(from => ({ from, to: from, kind: 'through' as const })),
      ...parentLanes.map(to => ({ from: lane, to, kind: 'parent' as const }))
    ];
    return { ...commit, lane, incomingLanes, parentLanes, hasIncoming, laneTransitions };
  });
}

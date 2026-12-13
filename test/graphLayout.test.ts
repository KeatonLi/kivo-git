import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { layoutCommits } from '../src/git/graphLayout';

const root = process.cwd();

async function graphLayout() {
  const source = await readFile(path.join(root, 'media', 'graph-layout.js'), 'utf8');
  const context: Record<string, unknown> = {};
  context.globalThis = context;
  runInNewContext(source, context);
  return context.KivoGraphLayout as { layout: Function; visibleRange: Function };
}

describe('Kivo Graph dynamic layout', () => {
  it('keeps a dense, multi-lane graph inside its column budget', async () => {
    const { layout } = await graphLayout();
    const commits = Array.from({ length: 48 }, (_, lane) => ({ lane, incomingLanes: [], parentLanes: [] }));
    const result = layout(commits, { maximumWidth: 176 });

    expect(result).toMatchObject({ laneCount: 48, compressed: true });
    expect(result.graphWidth).toBeLessThanOrEqual(176);
    expect(result.laneWidth).toBeLessThan(16);
    expect(result.nodeRadius).toBeGreaterThanOrEqual(1.2);
  });

  it('only renders an overscanned history window while retaining the full scroll height', async () => {
    const { visibleRange } = await graphLayout();
    const result = visibleRange(1_000, {
      scrollTop: 26 * 400,
      viewportHeight: 26 * 10,
      rowHeight: 26,
      overscan: 6
    });

    expect(result).toMatchObject({ start: 394, end: 416, topSpacer: 26 * 394, bottomSpacer: 26 * 584, totalHeight: 26_000 });
    expect(result.end - result.start).toBeLessThan(30);
  });

  it('keeps a compact single-lane graph at the IDEA-sized minimum', async () => {
    const { layout } = await graphLayout();
    const result = layout([{ lane: 0, incomingLanes: [], parentLanes: [] }], { maximumWidth: 176 });

    expect(result).toMatchObject({ laneCount: 1, laneWidth: 18, graphWidth: 64, origin: 32, compressed: false });
  });
});

function commits(...parents: string[][]) {
  return parents.map((parents, index) => ({
    hash: String(index), parents, shortHash: String(index), author: 'Test', subject: 'Commit', date: '',
    refs: [], lane: 0, incomingLanes: [], parentLanes: []
  }));
}

describe('History lane routing', () => {
  it('keeps lines straight at independent tips and reuses a free slot without moving its neighbors', () => {
    const log = commits(['5'], ['5', '4'], ['3'], ['4'], ['5'], []);
    const rows = layoutCommits(log);
    expect(rows[1]).toMatchObject({ lane: 1, hasIncoming: false, parentLanes: [0, 1] });
    expect(rows[2]).toMatchObject({ lane: 2, hasIncoming: false });
    expect(rows[2]?.laneTransitions).toEqual([
      { kind: 'through', from: 0, to: 0 }, { kind: 'through', from: 1, to: 1 },
      { kind: 'parent', from: 2, to: 2 }
    ]);
    expect(rows[3]?.parentLanes).toEqual([1]);
    expect(rows[4]).toMatchObject({ lane: 1, parentLanes: [0] });
    expect(layoutCommits(log.slice(0, 3))).toEqual(rows.slice(0, 3));
  });

  it('keeps existing octopus parents in their slots when a new parent fills a gap', () => {
    const rows = layoutCommits(commits(['1', '4', '3'], ['3', '2', '4'], ['4'], ['4'], []));
    expect(rows[1]?.parentLanes).toEqual([2, 0, 1]);
    expect(rows.slice(2).map(row => row.lane)).toEqual([0, 2, 1]);
    expect(rows[3]?.incomingLanes).toEqual([1, 2]);
    expect(rows[3]?.laneTransitions).toContainEqual({ kind: 'through', from: 1, to: 1 });
  });

  it('omits hidden paths from search results without altering the original parents', () => {
    const log = commits(['omitted'], ['2', 'other'], ['older']);
    const rows = layoutCommits(log, { filtered: true });
    expect(rows.map(row => row.lane)).toEqual([0, 0, 0]);
    expect(rows.map(row => row.parentLanes)).toEqual([[], [0], []]);
    expect(rows[1]?.parents).toEqual(['2', 'other']);
    expect(layoutCommits(log)[0]?.parentLanes).toEqual([0]);
  });

  it('centers simple histories and confines compression to overlapping branches', async () => {
    const { layout } = await graphLayout();
    const log = layoutCommits(commits(['2', '1'], ['2'], ['3', '4', '5', '6'], ['4'], ['5'], ['6'], []));
    expect(layout(log.slice(0, 2))).toMatchObject({ graphWidth: 64, origin: 23, laneWidth: 18 });
    const result = layout(log, { maximumWidth: 64 });
    expect(result.rows[0].laneWidth).toBe(18);
    expect(result.rows[1].laneWidth).toBe(18);
    expect(result.rows[2].laneWidth).toBe(12);
    expect(result.rows[5].laneWidth).toBe(12);
    expect(result.origin + 3 * result.rows[2].laneWidth).toBeLessThan(result.graphWidth);
  });
});

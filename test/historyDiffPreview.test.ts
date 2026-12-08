import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HistoryDiffQueue } from '../src/HistoryDiffQueue';

const { command, previewEnabled } = vi.hoisted(() => ({
  command: vi.fn(), previewEnabled: { value: true }
}));
vi.mock('vscode', () => ({
  commands: { executeCommand: command },
  workspace: { getConfiguration: () => ({ get: () => previewEnabled.value }) }
}));
import { IdeaGitViewProvider } from '../src/IdeaGitViewProvider';

const hash = 'a'.repeat(40), parent = 'b'.repeat(40), other = 'c'.repeat(40);
const root = '/repo';
const preview = (path: string, details = {}) => ({ type: 'openCommitDiff', root, hash, path, preview: true, ...details });
function gate<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function harness() {
  const details = { hash, subject: 'Hello', parents: [parent], files: [
    { path: 'One.ts', status: 'A' },
    { path: 'Two.ts', status: 'R', originalPath: 'Old.ts' },
    { path: 'Three.ts', status: 'D' }
  ] };
  const load = vi.fn().mockResolvedValue(details);
  const view = { visible: true, webview: {} };
  let activeRoot = root;
  const post = vi.fn();
  const provider = Object.assign(Object.create(IdeaGitViewProvider.prototype), {
    views: new Map([['history', view]]),
    getClient: async () => ({ workspaceRoot: root, commitDetails: load }),
    historyDiffs: new HistoryDiffQueue(),
    selectedWorkspace: () => ({ uri: { fsPath: activeRoot } }),
    postToView: post,
    fileIconTheme: { iconsFor: () => ({}) },
    revisionUri: (path: string, query: string) => ({ path, query }),
  });
  return { details, load, provider, post, select: (path: string) => { activeRoot = path; } };
}

describe('History file Diff preview', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    command.mockReset();
    command.mockResolvedValue(undefined);
    previewEnabled.value = true;
  });
  afterEach(() => vi.useRealTimers());

  it('coalesces quick navigation and reuses the immutable details already sent to History', async () => {
    const { provider, load } = harness();
    await provider.handle('history', { type: 'commitDetails', hash });
    const pending = ['One.ts', 'Three.ts', 'Two.ts'].map(path => provider.handle('history', preview(path)));
    await vi.advanceTimersByTimeAsync(140);
    await Promise.all(pending);
    expect(load).toHaveBeenCalledExactlyOnceWith(hash);
    expect(command).toHaveBeenCalledExactlyOnceWith('vscode.diff', { path: 'Old.ts', query: `commit=${parent}` },
      { path: 'Two.ts', query: `commit=${hash}` }, expect.stringContaining('Two.ts'), { preview: true, preserveFocus: true });
  });

  it('pins explicitly without waiting for or producing a pending preview', async () => {
    const { provider } = harness();
    const pending = provider.handle('history', preview('One.ts'));
    await provider.handle('history', preview('Two.ts', { preview: false }));
    await vi.advanceTimersByTimeAsync(140);
    await pending;
    expect(command).toHaveBeenCalledExactlyOnceWith('vscode.diff', expect.anything(), expect.anything(),
      expect.stringContaining('Two.ts'), { preview: false, preserveFocus: false });
  });

  it('does not create tabs on navigation when the editor preview setting is disabled', async () => {
    const { provider } = harness();
    previewEnabled.value = false;
    const pending = provider.handle('history', preview('Three.ts'));
    await vi.advanceTimersByTimeAsync(140);
    await pending;
    expect(command).not.toHaveBeenCalled();
    await provider.handle('history', preview('Three.ts', { preview: false }));
    expect(command).toHaveBeenCalledTimes(1);
  });

  it('drops delayed Git results after its commit changes and ignores stale origins', async () => {
    const { provider, load, details, select } = harness();
    const slow = gate<typeof details>();
    load.mockImplementation((hash: string) => hash === other ? Promise.resolve({ ...details, hash }) : slow.promise);
    const earlier = provider.handle('history', preview('One.ts'));
    await vi.advanceTimersByTimeAsync(140);
    expect(load).toHaveBeenCalledExactlyOnceWith(hash);
    await provider.handle('history', { type: 'cancelHistoryDiff' });
    const latest = provider.handle('history', preview('Three.ts', { hash: other }));
    await vi.advanceTimersByTimeAsync(140);
    await latest;
    slow.resolve(details);
    await earlier;
    expect(command).toHaveBeenCalledExactlyOnceWith('vscode.diff', expect.anything(),
      { path: 'Three.ts', query: 'empty=1' }, expect.stringContaining('Three.ts'), { preview: true, preserveFocus: true });

    const beforeSwitch = provider.handle('history', preview('Two.ts', { hash: other }));
    select('/another');
    await vi.advanceTimersByTimeAsync(140);
    await beforeSwitch;
    expect(command).toHaveBeenCalledTimes(1);
  });

  it('serializes in-flight editor commands and skips intermediate previews', async () => {
    const { provider } = harness();
    const first = gate<void>();
    command.mockReturnValueOnce(first.promise);
    const initial = provider.handle('history', preview('One.ts'));
    await vi.advanceTimersByTimeAsync(140);
    expect(command).toHaveBeenCalledTimes(1);
    const intermediate = provider.handle('history', preview('Two.ts'));
    await vi.advanceTimersByTimeAsync(140);
    const last = provider.handle('history', preview('Three.ts'));
    await vi.advanceTimersByTimeAsync(140);
    expect(command).toHaveBeenCalledTimes(1);
    first.resolve();
    await Promise.all([initial, intermediate, last]);
    expect(command.mock.calls.map(call => call[3].split(' (')[0])).toEqual(['One.ts', 'Three.ts']);
  });
});

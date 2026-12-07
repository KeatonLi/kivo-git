import { describe, expect, it, vi } from 'vitest';

const clipboard = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('vscode', () => ({ window: { showErrorMessage: vi.fn() }, env: { clipboard: { writeText: clipboard } } }));

import { IdeaGitViewProvider } from '../src/IdeaGitViewProvider';

function harness() {
  const root = 'c:\\Projects\\Kivo';
  let selectedRoot = root;
  const stashes = vi.fn().mockResolvedValue([{ hash: 'saved', subject: 'Work in progress' }]);
  const client = { workspaceRoot: root, workflows: { stashes } };
  const post = vi.fn().mockResolvedValue(undefined);
  // Exercise the actual message handler without unrelated VS Code startup/polling.
  const provider = Object.assign(Object.create(IdeaGitViewProvider.prototype), {
    workflowSessions: new Map(),
    getClient: vi.fn().mockResolvedValue(client),
    selectedWorkspace: () => ({ uri: { fsPath: selectedRoot } }),
    postToView: post
  });
  return { provider, root, stashes, post, select: (value: string) => { selectedRoot = value; } };
}

describe('repository workflow message routing', () => {
  it.each(['commit', 'commitAndPush'])('rejects %s confirmations from a different repository', async (type) => {
    const { provider, root, post, select } = harness();
    provider.operation = vi.fn();
    provider.commitAndPush = vi.fn();
    provider.refresh = vi.fn();
    await provider.handle('changes', { type, root: `${root}-old`, message: 'Reviewed elsewhere', paths: ['file.txt'] });
    select(`${root}-other`);
    await provider.handle('changes', { type, root, message: 'Reviewed earlier', paths: ['file.txt'] });
    expect(provider.operation).not.toHaveBeenCalled();
    expect(provider.commitAndPush).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledWith('changes', expect.objectContaining({ type: 'notice', phase: 'error' }));
  });
  it.each([4, 40, 64])('copies a valid %i-character commit ID from the History view', async (length) => {
    const { provider, post } = harness();
    const hash = 'a'.repeat(length);
    await provider.handle('history', { type: 'copyCommitHash', hash });
    expect(clipboard).toHaveBeenCalledWith(hash);
    expect(post).toHaveBeenCalledWith('history', expect.objectContaining({ type: 'notice', phase: 'success' }));
  });

  it.each([40, 64])('navigates from a %i-character blame commit to History', async (length) => {
    const provider = Object.assign(Object.create(IdeaGitViewProvider.prototype), {
      coordinator: { reset: vi.fn() }, showLog: vi.fn(), refresh: vi.fn()
    });
    const hash = 'a'.repeat(length);
    await provider.showCommitInHistory(hash);
    expect(provider.pendingHistoryCommitHash).toBe(hash);
    expect(provider.showLog).toHaveBeenCalledOnce();
    expect(provider.refresh).toHaveBeenCalledWith(true);
  });
  it('returns workflow results with the exact host repository identity', async () => {
    const { provider, root, post, stashes } = harness();
    await provider.handle('changes', { type: 'workflowRequest', kind: 'stashes', root, requestId: 1 });
    expect(stashes).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith('changes', {
      type: 'workflowResult', root, requestId: 1, payload: [{ hash: 'saved', subject: 'Work in progress' }]
    });
  });

  it('ends a rejected request without reading another repository', async () => {
    const { provider, root, post, stashes } = harness();
    await provider.handle('changes', { type: 'workflowRequest', kind: 'stashes', root: `${root}-other`, requestId: 2 });
    expect(stashes).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledWith('changes', expect.objectContaining({
      type: 'workflowResult', root: `${root}-other`, requestId: 2, error: expect.any(String)
    }));
  });

  it('ends loading when the Git client becomes unavailable', async () => {
    const { provider, root, post } = harness();
    provider.getClient.mockRejectedValueOnce(new Error('Repository was moved'));
    await provider.handle('changes', { type: 'workflowRequest', kind: 'stashes', root, requestId: 3 });
    expect(post).toHaveBeenCalledWith('changes', {
      type: 'workflowResult', root, requestId: 3, error: 'Repository was moved'
    });
  });

  it('drops an in-flight result after repository selection changes', async () => {
    const { provider, root, post, stashes, select } = harness();
    let finish!: (value: unknown[]) => void;
    stashes.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const request = provider.handle('history', { type: 'workflowRequest', kind: 'stashes', root, requestId: 4 });
    await Promise.resolve();
    select('c:\\Projects\\Another');
    finish([{ hash: 'stale' }]);
    await request;
    expect(post).not.toHaveBeenCalled();
  });

  it('drops an earlier result when a newer workflow request replaces it', async () => {
    const { provider, root, post, stashes } = harness();
    let finish!: (value: unknown[]) => void;
    stashes.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const old = provider.handle('changes', { type: 'workflowRequest', kind: 'stashes', root, requestId: 5 });
    await Promise.resolve();
    await provider.handle('changes', { type: 'workflowRequest', kind: 'stashes', root, requestId: 6 });
    finish([{ hash: 'stale' }]);
    await old;
    expect(post).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith('changes', expect.objectContaining({ type: 'workflowResult', requestId: 6 }));
  });
});

describe('repository activity badge', () => {
  it.each([0, 2])('clears a clean repository count while preserving %i changes in other repositories', async (otherCount) => {
    const root = 'c:\\Projects\\Kivo';
    const view = { badge: { value: 5, tooltip: 'Old count' } };
    const provider = Object.assign(Object.create(IdeaGitViewProvider.prototype), {
      views: new Map([['changes', view]]),
      readyViews: new Set(['changes']),
      badgeCounts: new Map([[root, 5], ['c:\\Projects\\Another', otherCount]]),
      postSnapshotToView: vi.fn().mockResolvedValue(undefined)
    });
    await provider.postSnapshotToReadyViews({ root, changes: [] });
    // VS Code can retain the previous activity when a Webview badge is set to undefined.
    expect(view.badge.value).toBe(otherCount);
    expect(provider.badgeCount).toBe(otherCount);
  });
});

describe('resource commands use fresh file status', () => {
  const renamed = { path: 'renamed.txt', originalPath: 'old.txt', kind: 'renamed', indexStatus: 'R', workingTreeStatus: '.', staged: true };

  function resourceHarness() {
    const { provider, root, select } = harness();
    const workingTreeChanges = vi.fn().mockResolvedValue([renamed]);
    const snapshot = vi.fn().mockRejectedValue(new Error('History unavailable'));
    provider.getClient.mockResolvedValue({ workspaceRoot: root, workingTreeChanges, snapshot });
    provider.workspaceRelativePath = vi.fn().mockResolvedValue(renamed.path);
    provider.openDiff = vi.fn();
    provider.showChanges = vi.fn();
    provider.deliverPendingNavigation = vi.fn();
    return { provider, root, select, workingTreeChanges, snapshot };
  }

  it('opens the renamed file diff and reveals the file even when history is unavailable', async () => {
    const { provider, workingTreeChanges, snapshot } = resourceHarness();
    await provider.openResourceDiff();
    expect(provider.openDiff).toHaveBeenCalledWith('renamed.txt', 'old.txt', 'renamed', false, 'R');
    await provider.showResourceInChanges();
    expect(provider.showChanges).toHaveBeenCalledOnce();
    expect(provider.pendingChangesReveal).toBe('renamed.txt');
    expect(provider.deliverPendingNavigation).toHaveBeenCalledWith('changes');
    expect(workingTreeChanges).toHaveBeenCalledTimes(2);
    expect(snapshot).not.toHaveBeenCalled();
  });

  it.each(['openResourceDiff', 'showResourceInChanges'])('drops %s when the repository changes during status', async (command) => {
    const { provider, root, select, workingTreeChanges } = resourceHarness();
    let finish!: (changes: typeof renamed[]) => void;
    workingTreeChanges.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const call = provider[command]();
    await Promise.resolve();
    await Promise.resolve();
    select(`${root}-other`);
    finish([renamed]);
    await call;
    expect(provider.openDiff).not.toHaveBeenCalled();
    expect(provider.showChanges).not.toHaveBeenCalled();
  });
});

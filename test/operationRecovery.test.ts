import { execFileSync } from 'node:child_process';
import { GitClient } from '../src/git/GitClient';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({
  workspace: { workspaceFolders: [], getConfiguration: () => ({ get: () => 'currentWindow' }) },
  window: { showWarningMessage: vi.fn(), showQuickPick: vi.fn(), showErrorMessage: vi.fn().mockResolvedValue(undefined), withProgress: vi.fn((_options, action) => action()) },
  commands: { executeCommand: vi.fn().mockResolvedValue(undefined) },
  env: { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } },
  Uri: { file: (fsPath: string) => ({ fsPath }) }, ProgressLocation: { SourceControl: 1 }
}));
import * as vscode from 'vscode';
import { IdeaGitViewProvider } from '../src/IdeaGitViewProvider';
import { CheckoutError } from '../src/git/checkout';
import { SyncError } from '../src/git/syncRecovery';

const roots: string[] = [];
beforeEach(() => vi.clearAllMocks());
afterEach(async () => { await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true }))); });
function harness(visible = true) {
  const root = '/repo/main', post = vi.fn().mockResolvedValue(undefined), viewPost = vi.fn().mockResolvedValue(true);
  const client = { workspaceRoot: root, getWorktrees: vi.fn().mockResolvedValue([]), checkCheckout: vi.fn().mockResolvedValue({ changeCount: 0, signature: 'review' }),
    getBranches: vi.fn().mockResolvedValue([{ name: 'main', current: true }]) };
  const provider = Object.assign(Object.create(IdeaGitViewProvider.prototype), {
    operationId: 0, operationRunning: false, operationFailures: new Map(),
    operationOutput: { appendLine: vi.fn(), show: vi.fn() },
    views: new Map([['history', { visible, webview: { postMessage: viewPost } }]]), readyViews: new Set(['history']),
    selectedWorkspace: () => ({ uri: { fsPath: root } }), getClient: vi.fn().mockResolvedValue(client),
    postToReadyViews: post, postToView: vi.fn(), availableRepositories: () => [],
    coordinator: { beginWrite: vi.fn(), endWrite: vi.fn(), reset: vi.fn() }, repositoryEmitter: { fire: vi.fn() }
  });
  return { root, provider, client, post, viewPost };
}

describe('operation failure visibility and recovery', () => {
  it('retains a write failure and replays it when the History panel reopens', async () => {
    const { provider, root, post, viewPost } = harness();
    expect(await provider.operation('checkout', 'Switching', async () => { throw new Error('Git failed'); }, 'Switched')).toBe(false);
    expect(provider.operationFailures.get(root)).toMatchObject({ root, title: 'Git failed', id: 1 });
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: 'operationFailure', root }));
    await provider.postSnapshotToView('history', { root, changes: [] });
    expect(viewPost).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'snapshot', payload: expect.objectContaining({ failure: expect.objectContaining({ title: 'Git failed' }) }) }));
    expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
    expect(provider.repositoryEmitter.fire).toHaveBeenCalled();
    expect(provider.coordinator.endWrite).toHaveBeenCalledOnce();
  });
  it('uses a native notification if no plugin panel is visible', async () => {
    const { provider, root } = harness(false);
    await provider.recordOperationFailure(new Error('Checkout blocked'), root, 'checkout', 3);
    expect(vscode.window.showErrorMessage).toHaveBeenCalledWith('Kivo Git: Checkout blocked', 'Show Details', 'Open History');
  });
  it('makes preflight rejection visible without attempting a write', async () => {
    const { provider, root, client } = harness();
    const error = new CheckoutError('worktree-occupied', 'feature is open elsewhere'); error.worktreePath = '/repo/linked';
    client.checkCheckout.mockRejectedValue(error);
    await provider.handle('history', { type: 'checkout', root, branch: 'feature', remote: false });
    expect(provider.operationFailures.get(root)).toMatchObject({ worktreePath: '/repo/linked', actions: expect.arrayContaining(['openWorktree']) });
    expect(provider.coordinator.beginWrite).not.toHaveBeenCalled();
  });
  it('associates late preflight errors with the originating worktree', async () => {
    const { provider, root, client } = harness();
    let fail!: (error: Error) => void;
    client.checkCheckout.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
    const request = provider.handle('history', { type: 'checkout', root, branch: 'feature', remote: false });
    await Promise.resolve();
    provider.selectedWorkspace = () => ({ uri: { fsPath: '/repo/new' } });
    fail(new Error('Old worktree is blocked')); await request;
    expect(provider.operationFailures.get(root)).toMatchObject({ title: 'Old worktree is blocked' });
    expect(provider.operationFailures.has('/repo/new')).toBe(false);
  });
  it('does not start a checkout if repository selection changed during preflight', async () => {
    const { provider, client } = harness();
    client.checkCheckout.mockImplementation(async () => {
      provider.selectedWorkspace = () => ({ uri: { fsPath: '/repo/new' } });
      return { changeCount: 1, signature: 'old' };
    });
    provider.operation = vi.fn();
    await provider.checkoutWithReview(client, 'history', 'feature', false);
    expect(provider.operation).not.toHaveBeenCalled();
    expect(vscode.window.showQuickPick).not.toHaveBeenCalled();
  });
  it('rejects a checkout posted by an old repository before inspecting or writing the new one', async () => {
    const { provider, client } = harness(); provider.refresh = vi.fn().mockResolvedValue(undefined);
    await provider.handle('history', { type: 'checkout', root: '/repo/previous', branch: 'main', remote: false });
    expect(client.checkCheckout).not.toHaveBeenCalled();
    expect(provider.coordinator.beginWrite).not.toHaveBeenCalled();
    expect(provider.postToView).toHaveBeenCalledWith('history', expect.objectContaining({ type: 'notice', phase: 'error' }));
  });
  it('rejects stale or foreign recovery messages and clears the exact dismissed failure', async () => {
    const { provider, root, client } = harness(); await provider.recordOperationFailure(new Error('Problem'), root, 'checkout', 5);
    await provider.recoverOperation(client, 'history', { root: '/repo/other', id: 5, action: 'copy' });
    await provider.recoverOperation(client, 'history', { root, id: 4, action: 'copy' });
    expect(vscode.env.clipboard.writeText).not.toHaveBeenCalled();
    await provider.recoverOperation(client, 'history', { root, id: 5, action: 'copy' });
    expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('Problem'));
    await provider.recoverOperation(client, 'history', { root, id: 5, action: 'dismiss' });
    expect(provider.operationFailures.has(root)).toBe(false);
  });
  it('retries the exact checkout only while its failure and current branch still match', async () => {
    const { provider, root, client, post } = harness();
    const error = new CheckoutError('changes-blocked', 'Switch blocked');
    error.actualBranch = 'main'; error.blockingPaths = ['local.config'];
    const checkout = vi.fn().mockRejectedValueOnce(error).mockResolvedValue(undefined);
    Object.assign(client, { checkout });
    await provider.handle('history', { type: 'checkout', root, branch: 'origin/topic', remote: true });
    const failure = provider.operationFailures.get(root);
    expect(failure).toMatchObject({ targetBranch: 'origin/topic', actualBranch: 'main', checkoutBlockers: { count: 1, preview: ['local.config'] } });
    await provider.recoverOperation(client, 'history', { root, id: failure.id - 1, action: 'retryCheckout' });
    client.getBranches.mockResolvedValueOnce([{ name: 'different', current: true }]);
    await provider.recoverOperation(client, 'history', { root, id: failure.id, action: 'retryCheckout' });
    expect(checkout).toHaveBeenCalledTimes(1);
    await provider.recoverOperation(client, 'history', { root, id: failure.id, action: 'retryCheckout' });
    expect(checkout).toHaveBeenCalledTimes(2);
    expect(checkout).toHaveBeenLastCalledWith('origin/topic', true, { changeCount: 0, signature: 'review' });
    expect(provider.operationFailures.has(root)).toBe(false);
    expect(post).toHaveBeenCalledWith({ type: 'operationFailure', root, id: failure.id, failure: null });
  });

  it('coalesces duplicate clicks across panels and releases the pending switch after confirmation', async () => {
    const { provider, root, client } = harness();
    const review = { changeCount: 2, signature: 'dirty' };
    const stashAndCheckout = vi.fn();
    Object.assign(client, { stashAndCheckout });
    client.checkCheckout.mockResolvedValue(review);
    let accept!: () => void;
    vi.mocked(vscode.window.showQuickPick).mockImplementationOnce(() =>
      new Promise(resolve => { accept = () => resolve({ label: 'Stash and Switch' }); }));
    const request = { type: 'checkout', root, branch: 'feature', remote: false };
    const first = provider.handle('history', request);
    await vi.waitFor(() => expect(vscode.window.showQuickPick).toHaveBeenCalledOnce());
    await provider.handle('changes', request);
    await provider.handle('changes', { ...request, branch: 'other' });
    expect(client.checkCheckout).toHaveBeenCalledOnce();
    expect(provider.postToView).toHaveBeenCalledWith('changes', expect.objectContaining({ message: expect.stringContaining('feature') }));
    accept();
    await first;
    expect(stashAndCheckout).toHaveBeenCalledExactlyOnceWith('feature', false, review);
    expect(provider.checkoutReview).toBeUndefined();
  });

  it('explains a canceled dirty-worktree review without performing a checkout', async () => {
    const { provider, root, client } = harness();
    const checkout = vi.fn();
    client.checkCheckout.mockResolvedValue({ changeCount: 1, signature: 'dirty' });
    Object.assign(client, { checkout });
    vi.mocked(vscode.window.showQuickPick).mockResolvedValue(undefined);
    await provider.handle('history', { type: 'checkout', root, branch: 'feature', remote: false });
    expect(checkout).not.toHaveBeenCalled();
    expect(provider.coordinator.beginWrite).not.toHaveBeenCalled();
    expect(provider.postToView).toHaveBeenCalledWith('history', expect.objectContaining({ message: 'Switch canceled. Git did not change branches.' }));
  });

  it('does not report a fetch failure when only branch integration was refused', async () => {
    const { provider, root } = harness();
    provider.setSyncState = vi.fn().mockResolvedValue(undefined);
    const issue = new SyncError('diverged', 'Branches diverged', { operation: 'pull', phase: 'integration', branch: 'topic', strategy: 'ff-only', fetched: true });
    expect(await provider.operation('pull', 'Pull', async () => { throw issue; }, 'Pulled')).toBe(false);
    expect(provider.setSyncState).toHaveBeenCalledExactlyOnceWith('idle', expect.any(Number));
    expect(provider.operationFailures.get(root)).toMatchObject({ sync: { fetched: true, phase: 'integration' } });
  });
  it('shows a bounded remainder and opens the exact stash without switching or restoring', async () => {
    const { provider, root, client } = harness();
    const issue = new CheckoutError('stash-incomplete', 'Changes remain in the working tree.');
    issue.stashHash = '8'.repeat(40);
    issue.actualBranch = 'main';
    issue.targetBranch = 'topic';
    issue.remainingChanges = [{ path: 'module', indexStatus: '.', workingTreeStatus: 'M' },
      ...Array.from({ length: 24 }, (_, index) => ({ path: `new-${index}.txt`, indexStatus: '?', workingTreeStatus: '?' }))];
    provider.showChanges = vi.fn();
    await provider.recordOperationFailure(issue, root, 'checkout', 9);
    const failure = provider.operationFailures.get(root);
    expect(failure).toMatchObject({
      actualBranch: 'main', targetBranch: 'topic', stashHash: issue.stashHash,
      actions: ['changes', 'stashes', 'details', 'copy', 'refresh'],
      stashRemainder: { count: 25, preview: issue.remainingChanges.slice(0, 3) }
    });
    expect(failure.explanation).toContain('before checkout');
    expect(failure.details).toContain('.M module');
    expect(failure.details).toContain('plus 5 more');
    expect(failure.details).not.toContain('new-23.txt');
    await provider.recoverOperation(client, 'history', { root, id: 9, action: 'changes' });
    expect(provider.showChanges).toHaveBeenCalledOnce();
    await provider.recoverOperation(client, 'history', { root, id: 9, action: 'stashes' });
    expect(provider.postToView).toHaveBeenCalledWith('history', { type: 'openSavedStash', root, hash: issue.stashHash });
    expect(provider.coordinator.beginWrite).not.toHaveBeenCalled();
  });
  it('does not describe a standalone stash interruption as a branch switch', async () => {
    const { provider, root } = harness();
    const issue = new CheckoutError('stash-incomplete', 'Changes remain in the working tree.');
    issue.stashHash = '1'.repeat(64);
    issue.remainingChanges = [{ path: 'nested/', indexStatus: '?', workingTreeStatus: '?' }];
    await provider.recordOperationFailure(issue, root, 'stash', 10);
    const failure = provider.operationFailures.get(root);
    expect(failure.targetBranch).toBeUndefined();
    expect(failure.explanation).not.toContain('switch');
    expect(failure.stashHash).toBe(issue.stashHash);
  });
  it('revalidates the branch and path before opening an exact delivery recovery', async () => {
    const { provider, root, client } = harness();
    const path = '/repo/linked';
    const issue = new CheckoutError('worktree-occupied', 'Topic is open elsewhere');
    issue.targetBranch = 'topic';
    issue.occupiedWorktree = { path, status: 'live' };
    provider.worktreeReview = { open: vi.fn() };
    Object.assign(client, { getOccupiedWorktree: vi.fn().mockResolvedValue({ path, status: 'live' }) });
    await provider.recordOperationFailure(issue, root, 'checkout', 8);
    await provider.recoverOperation(client, 'history', { root, id: 8, action: 'reviewWorktree' });
    expect(provider.worktreeReview.open).toHaveBeenCalledExactlyOnceWith(root, { path, branch: 'topic' });
    Object.assign(client, { getOccupiedWorktree: vi.fn().mockResolvedValue({ path: '/repo/new-place', status: 'live' }) });
    await expect(provider.recoverOperation(client, 'history', { root, id: 8, action: 'reviewWorktree' })).rejects.toThrow('changed');
    expect(provider.worktreeReview.open).toHaveBeenCalledOnce();
  });
  it('opens the verified checkout here or in another window and can copy the path independently', async () => {
    const { provider } = harness();
    const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'kivo canvas ')));
    roots.push(base);
    const branch = 'feature/canvas', root = path.join(base, 'main');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: base });
    git('init', '-b', 'main', root);
    git('-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '--allow-empty', '-m', 'root');
    git('-C', root, 'worktree', 'add', '-b', branch, path.join(base, 'linked'));
    const client = new GitClient(root);
    const dir = (await client.getOccupiedWorktree(branch))!.path;
    provider.context = { globalState: { get: () => [], update: vi.fn() } };
    provider.getClient = vi.fn().mockResolvedValue(client);
    provider.selectedWorkspace = () => ({ uri: { fsPath: root } });
    vi.spyOn(client, 'checkCheckout');
    const message = { type: 'openWorktree', root, branch, expectedPath: dir, requestId: 8 };
    await provider.handle('history', { ...message, mode: 'here' });
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith('vscode.openFolder', { fsPath: dir }, { forceReuseWindow: true });
    expect(provider.postToView).toHaveBeenCalledWith('history', { type: 'worktreeOpenResult', root, requestId: 8, error: undefined });
    await provider.handle('changes', { ...message, mode: 'new' });
    expect(vscode.commands.executeCommand).toHaveBeenLastCalledWith('vscode.openFolder', { fsPath: dir }, true);
    await provider.handle('history', { ...message, mode: 'copy' });
    expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith(dir);
    expect(vscode.commands.executeCommand).toHaveBeenCalledTimes(2);
    expect(client.checkCheckout).not.toHaveBeenCalled();
    expect(provider.context.globalState.update).toHaveBeenCalledTimes(2);
  });
  it('reports stale or busy worktree requests and never opens a reassigned directory', async () => {
    const { provider, client, root } = harness();
    const branch = 'feature/canvas';
    const message = { type: 'openWorktree', mode: 'here', branch, root, expectedPath: '/linked', requestId: 9 };
    Object.assign(client, { getOccupiedWorktree: vi.fn().mockResolvedValue({ path: '/linked', status: 'live' }) });
    client.getWorktrees.mockResolvedValue([{ path: '/linked', branch: 'other' }]);
    await provider.handle('history', message);
    expect(provider.postToView).toHaveBeenLastCalledWith('history', expect.objectContaining({ requestId: 9, error: expect.stringMatching(/changed/) }));
    await provider.handle('history', { ...message, root: '/stale' });
    expect(provider.postToView).toHaveBeenLastCalledWith('history', expect.objectContaining({ error: expect.stringMatching(/Repository changed/) }));
    provider.operationRunning = true;
    await provider.handle('history', message);
    expect(provider.postToView).toHaveBeenLastCalledWith('history', expect.objectContaining({ error: expect.stringMatching(/busy/) }));
    expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
  });
  it('revalidates registered worktrees before opening a new window', async () => {
    const { provider, client } = harness(); const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kivo-open-worktree-')); roots.push(dir);
    client.getWorktrees.mockResolvedValue([{ path: dir, branch: 'feature' }]);
    await provider.openRegisteredWorktree(client, dir);
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith('vscode.openFolder', { fsPath: dir }, true);
    vi.mocked(vscode.commands.executeCommand).mockClear(); client.getWorktrees.mockResolvedValue([]);
    await expect(provider.openRegisteredWorktree(client, dir)).rejects.toThrow('no longer registered');
    expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
  });
  it.each(['Open Existing Worktree', 'Checkout Anyway', 'Cancel', undefined])('offers a native occupied-branch choice: %s', async choice => {
    const { provider, client, root } = harness();
    const review = { changeCount: 2, shared: { branch: 'feature/canvas', path: '/repo/canvas' }, signature: 'scoped' };
    const checkoutAnyway = vi.fn(), checkout = vi.fn(), stashAndCheckout = vi.fn();
    Object.assign(client, { checkoutAnyway, checkout, stashAndCheckout });
    provider.openBranchWorktree = vi.fn();
    client.checkCheckout.mockResolvedValue(review);
    vi.mocked(vscode.window.showWarningMessage).mockResolvedValueOnce(choice ? { title: choice } : undefined);
    await provider.handle('history', { type: 'checkout', root, branch: 'origin/feature/canvas', remote: true, force: true });
    expect(vscode.window.showWarningMessage).toHaveBeenCalledWith('Worktree Conflict',
      expect.objectContaining({ modal: true, detail: expect.stringContaining('/repo/canvas') }),
      { title: 'Open Existing Worktree' }, { title: 'Checkout Anyway' }, { title: 'Cancel', isCloseAffordance: true });
    expect(checkout).not.toHaveBeenCalled();
    expect(stashAndCheckout).not.toHaveBeenCalled();
    if (choice === 'Checkout Anyway') expect(checkoutAnyway).toHaveBeenCalledExactlyOnceWith('origin/feature/canvas', true, review);
    else expect(checkoutAnyway).not.toHaveBeenCalled();
    if (choice === 'Open Existing Worktree') expect(provider.openBranchWorktree).toHaveBeenCalledExactlyOnceWith('history',
      expect.objectContaining({ root, branch: 'feature/canvas', mode: 'here', expectedPath: '/repo/canvas' }));
    else expect(provider.openBranchWorktree).not.toHaveBeenCalled();
  });
  it('releases a timed-out switch and ignores a late Git response', async () => {
    vi.useFakeTimers();
    const { provider, root, client } = harness();
    try {
      let release!: (value: { path: string; status: string }) => void;
      Object.assign(client, { getOccupiedWorktree: () => new Promise(resolve => { release = resolve; }) });
      const message = { type: 'openWorktree', branch: 'topic', root, requestId: 10 };
      const pending = provider.handle('history', message);
      await vi.advanceTimersByTimeAsync(0);
      await provider.handle('changes', { ...message, requestId: 11 });
      expect(provider.postToView).toHaveBeenCalledWith('changes', expect.objectContaining({ error: expect.stringMatching(/already|Another/) }));
      await vi.advanceTimersByTimeAsync(12001);
      await pending;
      expect(provider.postToView).toHaveBeenCalledWith('history', expect.objectContaining({ requestId: 10, error: expect.stringMatching(/No response/) }));
      expect(provider.openingWorktree).toBeUndefined();
      release({ path: '/stale', status: 'live' });
      await vi.advanceTimersByTimeAsync(1);
      expect(client.getWorktrees).not.toHaveBeenCalled();
      expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

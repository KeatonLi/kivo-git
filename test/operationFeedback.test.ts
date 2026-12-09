import { describe, expect, it } from 'vitest';
import { CheckoutError, GitCommandError } from '../src/git/checkout';
import { operationFailure } from '../src/operationFeedback';
import { SyncError } from '../src/git/syncRecovery';

describe('recoverable operation diagnostics', () => {
  it('keeps the exact worktree and stash identity and selects relevant recovery actions', () => {
    const error = new CheckoutError('worktree-occupied', 'Branch occupied', 'Open its worktree');
    error.worktreePath = '/repo/other'; error.stashHash = 'a'.repeat(40); error.actualBranch = 'main';
    expect(operationFailure(error, { root: '/repo/main', id: 7, kind: 'checkout' })).toMatchObject({
      root: '/repo/main', id: 7, stashHash: error.stashHash, worktreePath: '/repo/other', actualBranch: 'main',
      actions: ['openWorktree', 'stashes', 'details', 'copy', 'refresh']
    });
  });
  it('separates a completed fetch from blocked integration and gives the next safe action', () => {
    const error = new SyncError('diverged', 'Local and upstream diverged', { operation: 'pull', phase: 'integration',
      branch: 'topic', upstream: 'origin/topic', strategy: 'ff-only', fetched: true, ahead: 2, behind: 3 });
    expect(operationFailure(error, { root: '/repo', id: 2, kind: 'pull' })).toMatchObject({
      targetBranch: 'topic', upstream: 'origin/topic', sync: { phase: 'integration', fetched: true, ahead: 2, behind: 3 },
      explanation: expect.stringContaining('not fast-forwarded'), actions: ['viewBranch', 'details', 'copy', 'refresh']
    });
  });
  it('offers read-only review, not Open, for a prunable registered worktree', () => {
    const error = new CheckoutError('worktree-occupied', 'Branch occupied');
    error.targetBranch = 'topic';
    error.occupiedWorktree = { path: '/repo/gone', status: 'prunable' };
    expect(operationFailure(error, { root: '/repo', id: 3, kind: 'checkout' })).toMatchObject({
      worktreePath: '/repo/gone', actions: ['reviewWorktree', 'details', 'copy', 'refresh']
    });
  });
  it('renders a bounded blocking-file preview and retains an explicit retry target', () => {
    const issue = new CheckoutError('changes-blocked', 'Switch blocked');
    issue.blockingPaths = ['local config', 'src/你好.ts', 'weird\tfile', 'overflow'];
    issue.actualBranch = 'main'; issue.targetBranch = 'origin/feature';
    issue.retryCheckout = { branch: 'origin/feature', remote: true };
    expect(operationFailure(issue, { root: '/repo', id: 1, kind: 'checkout' })).toMatchObject({
      actualBranch: 'main', targetBranch: 'origin/feature',
      checkoutBlockers: { count: 4, preview: ['local config', 'src/你好.ts', 'weird\\tfile'] },
      explanation: expect.stringContaining('ignored file'),
      actions: ['changes', 'retryCheckout', 'details', 'copy', 'refresh']
    });
  });
  it('redacts URL credentials from both summaries and detailed command output', () => {
    const secret = 'https://user:password@example.test/repo?token=hidden';
    const failure = operationFailure(new GitCommandError(['switch', 'feature'], '/repo', 128, `stdout ${secret}`, `stderr ${secret}`, ''), { id: 1, root: '/repo', kind: 'checkout' });
    expect(failure.title + failure.details).not.toContain('user:password'); expect(failure.title + failure.details).not.toContain('hidden');
    expect(failure.details).toContain('Exit: 128'); expect(failure.details).toContain('stdout'); expect(failure.details).toContain('stderr');
  });
});

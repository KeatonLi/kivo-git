import { describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({}));

import { IdeaGitViewProvider } from '../src/IdeaGitViewProvider';
import { PushReviewSession } from '../src/PushReviewSession';
import type { PushPreview } from '../src/git/types';

function harness() {
  const root = '/repo';
  const preview = {
    branch: 'release-local', upstream: 'company/releases/target', remote: 'company',
    targetBranch: 'releases/target', destinationId: 'test', head: 'a'.repeat(40), upstreamOid: 'b'.repeat(40),
    ahead: 1, behind: 0, commits: [{ hash: 'a'.repeat(40), subject: 'local' }], fileCount: 1
  } satisfies PushPreview;
  const client = {
    workspaceRoot: root, refreshPushReview: vi.fn(), pushRefreshedReview: vi.fn(),
    fetch: vi.fn(), push: vi.fn(), pushBranch: vi.fn()
  };
  const session = new PushReviewSession();
  const postToView = vi.fn<(_surface: string, message: { type: string }) => Promise<boolean>>().mockResolvedValue(true);
  const provider = Object.assign(Object.create(IdeaGitViewProvider.prototype), {
    pushReview: session, pushPreviewRequestId: 0, syncGeneration: 1,
    selectedWorkspace: vi.fn(() => ({ uri: { fsPath: root } })),
    postToView, showLog: vi.fn(),
    operation: vi.fn(async (_kind, _label, action) => { await action(); return true; })
  });
  const review = session.open({ root, surface: 'history', branch: preview.branch, afterCommit: true,
    preview, rejection: 'The remote rejected this push.' });
  return { root, preview, client, session, provider, review, postToView };
}

describe('Fetch and Review after a rejected push', () => {
  it('reopens the same off-HEAD destination with a new host-owned ID; only explicit confirmation can push', async () => {
    const { root, preview, client, session, provider, review, postToView } = harness();
    const refreshed = { ...preview, upstreamOid: 'c'.repeat(40) };
    client.refreshPushReview.mockResolvedValue(refreshed);
    const fetch = { root, id: review.id, choice: 'fetch', branch: 'injected-branch', remote: 'other' };
    await provider.respondPushReview(client, 'changes', fetch);
    expect(client.refreshPushReview).not.toHaveBeenCalled();
    await provider.respondPushReview(client, 'history', fetch);
    await provider.respondPushReview(client, 'history', fetch);
    expect(client.refreshPushReview).toHaveBeenCalledExactlyOnceWith(preview);
    expect(client.fetch).not.toHaveBeenCalled();
    expect(provider.showLog).not.toHaveBeenCalled();
    for (const push of [client.push, client.pushBranch, client.pushRefreshedReview]) expect(push).not.toHaveBeenCalled();
    const updated = session.current!;
    expect(updated.id).toBeGreaterThan(review.id);
    expect(updated).toMatchObject({ preview: refreshed, surface: 'history', branch: 'release-local', refreshed: true, afterCommit: true });
    expect(updated.rejection).toBeUndefined();
    expect(postToView).toHaveBeenCalledWith('history', expect.objectContaining({ type: 'pushReview', id: updated.id }));
    await provider.respondPushReview(client, 'history', { root, choice: 'push', id: review.id });
    expect(client.pushRefreshedReview).not.toHaveBeenCalled();
    await provider.respondPushReview(client, 'history', { root, choice: 'push', id: updated.id });
    expect(client.pushRefreshedReview).toHaveBeenCalledExactlyOnceWith(refreshed);
  });

  it('never confirms a freshly detected divergence and discards a refresh after a repository change', async () => {
    const { root, preview, client, session, provider, review, postToView } = harness();
    client.refreshPushReview.mockResolvedValueOnce({ ...preview, behind: 1 });
    await provider.respondPushReview(client, 'history', { root, id: review.id, choice: 'fetch' });
    const divergent = session.current!;
    expect(divergent.preview.behind).toBe(1);
    await provider.respondPushReview(client, 'history', { root, id: divergent.id, choice: 'push' });
    expect(client.pushRefreshedReview).not.toHaveBeenCalled();
    const current = session.open({ ...review });
    client.refreshPushReview.mockImplementationOnce(async () => {
      provider.syncGeneration++;
      provider.selectedWorkspace.mockReturnValue({ uri: { fsPath: '/other' } });
      return preview;
    });
    await provider.respondPushReview(client, 'history', { root, id: current.id, choice: 'fetch' });
    expect(session.current).toBeUndefined();
    expect(postToView.mock.calls.filter(([, message]) => message.type === 'pushReview')).toHaveLength(1);
  });
});

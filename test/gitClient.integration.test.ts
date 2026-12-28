import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GitClient } from '../src/git/GitClient';
import { GitCommandError, sameWorktreePath } from '../src/git/checkout';
import { SyncError } from '../src/git/syncRecovery';

const execFileAsync = promisify(execFile);
const temporaryRepositories: string[] = [];

async function git(root: string, args: string[]): Promise<string> {
  const result = await execFileAsync('git', args, { cwd: root, encoding: 'utf8' });
  return result.stdout.trim();
}

async function createRepository(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-test-'));
  temporaryRepositories.push(root);
  await git(root, ['init', '-b', 'main']);
  // Keep fixture checkouts deterministic without changing the user's Git settings.
  await git(root, ['config', 'core.autocrlf', 'false']);
  await git(root, ['config', 'user.name', 'IdeaGit Test']);
  await git(root, ['config', 'user.email', 'ideagit@example.test']);
  await fs.writeFile(path.join(root, 'alpha.txt'), 'alpha\n');
  await fs.writeFile(path.join(root, 'beta.txt'), 'beta\n');
  await git(root, ['add', '.']);
  await git(root, ['commit', '-m', 'initial']);
  return root;
}

async function addBareRemote(root: string, name = 'origin', publishMain = true): Promise<string> {
  const remote = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-publish-'));
  temporaryRepositories.push(remote);
  await git(remote, ['init', '--bare']);
  await git(root, ['remote', 'add', name, remote]);
  if (publishMain) await git(root, ['push', name, 'main']);
  return remote;
}

async function syncPair(): Promise<{ root: string; remote: string; peer: string; initial: string }> {
  const root = await createRepository();
  const remote = await addBareRemote(root, 'company', false);
  await git(root, ['push', '-u', 'company', 'main:refs/heads/review/main']);
  const peer = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-sync-peer-'));
  temporaryRepositories.push(peer);
  await git(peer, ['clone', '--config', 'core.autocrlf=false', '--branch', 'review/main', remote, '.']);
  await git(peer, ['config', 'user.name', 'IdeaGit Sync Peer']);
  await git(peer, ['config', 'user.email', 'ideagit-sync@example.test']);
  return { root, remote, peer, initial: await git(root, ['rev-parse', 'HEAD']) };
}

async function advanceSyncPeer(peer: string, file = 'remote.txt', content = 'remote change\n'): Promise<string> {
  await fs.writeFile(path.join(peer, file), content);
  await git(peer, ['add', '-f', '--', file]);
  await git(peer, ['commit', '-m', 'remote work']);
  await git(peer, ['push', 'origin', 'review/main']);
  return git(peer, ['rev-parse', 'HEAD']);
}

async function expectSyncError(promise: Promise<void>, shape: Partial<SyncError>): Promise<SyncError> {
  const error: unknown = await promise.catch((result: unknown) => result);
  expect(error).toBeInstanceOf(SyncError);
  expect(error).toMatchObject(shape);
  return error as SyncError;
}

async function syncHttpServer(status: number) {
  const server = createServer((_request, response) => {
    response.writeHead(status, status === 401 ? { 'WWW-Authenticate': 'Basic realm="git"' } : {});
    response.end();
  });
  await new Promise<void>((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('HTTP fixture unavailable');
  return { url: `http://127.0.0.1:${address.port}/repo.git`, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(temporaryRepositories.splice(0).map((root) => fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })));
});

// These scenarios launch many real Git processes; Windows startup cost can exceed 5s.
describe('GitClient integration', { timeout: 15_000 }, () => {
  it('blocks edits to a reviewed selection at the same HEAD without changing the real index', async () => {
    const root = await createRepository(), client = new GitClient(root);
    const expected = { branch: 'main', head: await git(root, ['rev-parse', 'HEAD']) };
    await fs.writeFile(path.join(root, 'alpha.txt'), 'first edit\n');
    await git(root, ['add', '--', 'alpha.txt']);
    await fs.writeFile(path.join(root, 'alpha.txt'), 'reviewed working file\n');
    await fs.writeFile(path.join(root, 'literal [file].txt'), 'untracked review\n');
    const files = ['alpha.txt', 'literal [file].txt'];
    const review = await client.captureCommitReview(files, expected);
    expect(await git(root, ['diff', '--cached', '--name-only'])).toBe('alpha.txt');
    await fs.writeFile(path.join(root, 'literal [file].txt'), 'unreviewed rewrite\n');
    await expect(client.commit('not this change', files, { ...expected, review })).rejects.toThrow('Selected files changed after review');
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(expected.head);
    expect(await git(root, ['diff', '--cached', '--name-only'])).toBe('alpha.txt');
    expect(await git(root, ['show', ':alpha.txt'])).toBe('first edit');
  });

  it('keeps review valid across unrelated index updates and handles renames and deletions', async () => {
    const root = await createRepository(), client = new GitClient(root);
    await fs.writeFile(path.join(root, 'unrelated.txt'), 'original\n');
    await git(root, ['add', '--', 'unrelated.txt']);
    await git(root, ['commit', '-m', 'add unrelated']);
    const expected = { branch: 'main', head: await git(root, ['rev-parse', 'HEAD']) };
    await git(root, ['mv', 'alpha.txt', 'renamed.txt']);
    await fs.unlink(path.join(root, 'beta.txt'));
    const selected = ['renamed.txt', 'beta.txt'];
    const review = await client.captureCommitReview(selected, expected);
    await fs.writeFile(path.join(root, 'unrelated.txt'), 'leave staged\n');
    await git(root, ['add', '--', 'unrelated.txt']);
    await expect(client.commit('rename and delete selected files', selected, { ...expected, review })).resolves.toMatch(/^[a-f0-9]+$/);
    expect(await git(root, ['show', 'HEAD:renamed.txt'])).toBe('alpha');
    expect(await git(root, ['ls-tree', 'HEAD', '--', 'alpha.txt', 'beta.txt'])).toBe('');
    expect(await git(root, ['diff', '--cached', '--name-only'])).toBe('unrelated.txt');
  });

  it('captures through a split index without changing it or writing preview blobs to the real store', async () => {
    const root = await createRepository(), client = new GitClient(root);
    const expected = { branch: 'main', head: await git(root, ['rev-parse', 'HEAD']) };
    await git(root, ['config', 'core.splitIndex', 'true']);
    await git(root, ['update-index', '--split-index']);
    const index = path.join(root, '.git', 'index');
    const realIndex = await fs.readFile(index);
    await fs.writeFile(path.join(root, 'alpha.txt'), 'not written to object store\n');
    const blob = await git(root, ['hash-object', 'alpha.txt']);
    const review = await client.captureCommitReview(['alpha.txt'], expected);
    expect(await fs.readFile(index)).toEqual(realIndex);
    await expect(git(root, ['cat-file', '-e', blob])).rejects.toThrow();
    await expect(client.commit('commit through split index', ['alpha.txt'], { ...expected, review })).resolves.toMatch(/^[a-f0-9]+$/);
    expect(await git(root, ['show', 'HEAD:alpha.txt'])).toBe('not written to object store');
  });

  it('rechecks the checkout after the working-tree fingerprint and before the real index changes', async () => {
    const root = await createRepository(), client = new GitClient(root);
    await git(root, ['branch', 'elsewhere']);
    const expected = { branch: 'main', head: await git(root, ['rev-parse', 'HEAD']) };
    await fs.writeFile(path.join(root, 'alpha.txt'), 'reviewed content\n');
    const review = await client.captureCommitReview(['alpha.txt'], expected);
    const transport = client as unknown as { run(args: string[], maxBuffer?: number, options?: unknown): Promise<string> };
    const run = transport.run.bind(transport);
    vi.spyOn(transport, 'run').mockImplementation(async (args, maxBuffer, options) => {
      const result = await run(args, maxBuffer, options);
      if (args.includes('ls-files') && args.includes('--stage')) await git(root, ['switch', 'elsewhere']);
      return result;
    });
    await expect(client.commit('do not commit here', ['alpha.txt'], { ...expected, review })).rejects.toThrow('The current branch or HEAD changed');
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(expected.head);
    expect(await git(root, ['branch', '--show-current'])).toBe('elsewhere');
    expect(await git(root, ['diff', '--cached', '--name-only'])).toBe('');
  });

  it('captures the first commit without requiring an existing index', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kivo-unborn-review-'));
    temporaryRepositories.push(root);
    await git(root, ['init', '-b', 'main']);
    await git(root, ['config', 'user.name', 'Review Test']);
    await git(root, ['config', 'user.email', 'review@example.test']);
    await fs.writeFile(path.join(root, 'new.txt'), 'initial content\n');
    const client = new GitClient(root);
    const review = await client.captureCommitReview(['new.txt'], { branch: 'main' });
    await expect(fs.stat(path.join(root, '.git', 'index'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(client.commit('initial commit', ['new.txt'], { branch: 'main', review })).resolves.toMatch(/^[a-f0-9]+$/);
    expect(await git(root, ['show', 'HEAD:new.txt'])).toBe('initial content');
  });

  it('includes selected tracked bytes in the review even when the Git status letters do not change', async () => {
    const root = await createRepository(), client = new GitClient(root);
    const expected = { branch: 'main', head: await git(root, ['rev-parse', 'HEAD']) };
    await fs.writeFile(path.join(root, 'alpha.txt'), 'old view\n');
    const review = await client.captureCommitReview(['alpha.txt'], expected);
    await fs.writeFile(path.join(root, 'alpha.txt'), 'new view\n');
    await expect(client.commit('must re-review', ['alpha.txt'], { ...expected, review })).rejects.toThrow('Selected files changed after review');
    expect(await git(root, ['show', 'HEAD:alpha.txt'])).toBe('alpha');
  });

  it('uses each workspace path as snapshot identity for a repository and its linked worktree', async () => {
    const root = await createRepository();
    const linkedRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-linked-'));
    temporaryRepositories.push(linkedRoot);
    await git(root, ['worktree', 'add', '-b', 'feature/identity', linkedRoot]);
    await fs.writeFile(path.join(root, 'alpha.txt'), 'main worktree edit\n');
    await fs.writeFile(path.join(linkedRoot, 'alpha.txt'), 'linked worktree edit\n');
    const client = new GitClient(root);
    const linkedClient = new GitClient(linkedRoot);
    const [snapshot, linkedSnapshot] = await Promise.all([client.snapshot(), linkedClient.snapshot()]);

    expect(snapshot.root).toBe(client.workspaceRoot);
    expect(linkedSnapshot.root).toBe(linkedClient.workspaceRoot);
    expect(snapshot.root).not.toBe(linkedSnapshot.root);
    for (const [current, expectedContent] of [
      [snapshot, 'main worktree edit\n'],
      [linkedSnapshot, 'linked worktree edit\n']
    ] as const) {
      expect((await fs.stat(current.root)).isDirectory()).toBe(true);
      await fs.access(current.root);
      expect(current.changes.map(change => change.path)).toEqual(['alpha.txt']);
      expect(await fs.readFile(path.join(current.root, current.changes[0]!.path), 'utf8')).toBe(expectedContent);
    }
  });

  it('reads fresh file status without loading history or initializing changelist storage', async () => {
    const root = await createRepository();
    await git(root, ['mv', 'alpha.txt', 'renamed.txt']);
    await fs.appendFile(path.join(root, 'renamed.txt'), 'also modified after staging\n');
    await fs.rm(path.join(root, 'beta.txt'));
    await fs.writeFile(path.join(root, 'untracked [1].txt'), 'new\n');
    const client = new GitClient(root);

    const changes = await client.workingTreeChanges();
    expect(changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'renamed.txt', originalPath: 'alpha.txt', indexStatus: 'R', workingTreeStatus: 'M' }),
      expect.objectContaining({ path: 'beta.txt', kind: 'deleted' }),
      expect.objectContaining({ path: 'untracked [1].txt', kind: 'untracked' })
    ]));
    await expect(fs.access(path.join(root, '.git', 'ideagit'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(changes).toEqual((await client.snapshot()).changes);
    await fs.writeFile(path.join(root, 'one more.txt'), 'fresh\n');
    expect((await client.workingTreeChanges()).some(change => change.path === 'one more.txt')).toBe(true);
  });

  it('counts changed files once, including staged renames and untracked files', async () => {
    const root = await createRepository();
    const client = new GitClient(root);
    expect(await client.changedFilesCount()).toBe(0);
    await git(root, ['mv', 'alpha.txt', 'renamed.txt']);
    await fs.writeFile(path.join(root, 'new.txt'), 'new\n');
    expect(await client.changedFilesCount()).toBe(2);
    await git(root, ['add', 'new.txt']);
    expect(await client.changedFilesCount()).toBe(2);
  });
  it('restores newly staged files after a hook failure without disturbing unrelated staged content', async () => {
    const root = await createRepository();
    await fs.appendFile(path.join(root, 'beta.txt'), 'staged elsewhere\n');
    await git(root, ['add', 'beta.txt']);
    const before = await git(root, ['ls-files', '--stage']);
    await fs.writeFile(path.join(root, 'new.txt'), 'keep this file\n');
    await fs.writeFile(path.join(root, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    await expect(new GitClient(root).commit('fails', ['new.txt'])).rejects.toThrow();
    expect(await git(root, ['ls-files', '--stage'])).toBe(before);
    expect(await fs.readFile(path.join(root, 'new.txt'), 'utf8')).toBe('keep this file\n');
  });

  it('commits literal bracket filenames without including matching unrelated files', async () => {
    const root = await createRepository();
    await fs.writeFile(path.join(root, 'file[1].txt'), 'selected\n');
    await fs.writeFile(path.join(root, 'file1.txt'), 'not selected\n');
    await git(root, ['add', 'file1.txt']);
    await new GitClient(root).commit('literal path', ['file[1].txt']);
    expect(await git(root, ['show', '--format=', '--name-only', 'HEAD'])).toBe('file[1].txt');
    expect(await git(root, ['diff', '--cached', '--name-only'])).toBe('file1.txt');
  });

  it.skipIf(process.platform === 'win32')('commits literal asterisk filenames without including matching unrelated files', async () => {
    const root = await createRepository();
    await fs.writeFile(path.join(root, 'file*.txt'), 'selected\n');
    await fs.writeFile(path.join(root, 'file-other.txt'), 'not selected\n');
    await git(root, ['add', 'file-other.txt']);
    await new GitClient(root).commit('literal path', ['file*.txt']);
    expect(await git(root, ['show', '--format=', '--name-only', 'HEAD'])).toBe('file*.txt');
    expect(await git(root, ['diff', '--cached', '--name-only'])).toBe('file-other.txt');
  });

  it('commits both sides of a selected staged rename and rejects stale selections', async () => {
    const root = await createRepository();
    await git(root, ['mv', 'alpha.txt', 'renamed.txt']);
    const client = new GitClient(root);
    await client.commit('rename', ['renamed.txt']);
    expect(await git(root, ['status', '--porcelain'])).toBe('');
    expect(await git(root, ['ls-tree', '--name-only', 'HEAD'])).not.toContain('alpha.txt');
    await expect(client.commit('stale', ['beta.txt'])).rejects.toThrow('no longer changed');
  });

  it('rolls back only selected tracked files including a staged rename and keeps unrelated staged work', async () => {
    const root = await createRepository();
    await fs.writeFile(path.join(root, 'rename-me.txt'), 'original\n');
    await git(root, ['add', 'rename-me.txt']);
    await git(root, ['commit', '-m', 'add rename source']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'staged\n');
    await git(root, ['add', 'alpha.txt']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'unstaged\n');
    await fs.appendFile(path.join(root, 'beta.txt'), 'keep staged\n');
    await git(root, ['add', 'beta.txt']);
    await git(root, ['mv', 'rename-me.txt', 'renamed.txt']);
    const client = new GitClient(root);
    await client.restoreFilesToHead(['alpha.txt', 'rename-me.txt', 'renamed.txt']);
    expect(await fs.readFile(path.join(root, 'alpha.txt'), 'utf8')).toBe('alpha\n');
    expect(await fs.readFile(path.join(root, 'rename-me.txt'), 'utf8')).toBe('original\n');
    await expect(fs.stat(path.join(root, 'renamed.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await git(root, ['status', '--short'])).toBe('M  beta.txt');
  });

  it('unstages a selected new file without touching unrelated staged work', async () => {
    const root = await createRepository();
    await fs.writeFile(path.join(root, 'new.txt'), 'new content\n');
    await git(root, ['add', 'new.txt']);
    await fs.appendFile(path.join(root, 'beta.txt'), 'keep staged\n');
    await git(root, ['add', 'beta.txt']);
    await new GitClient(root).unstageNewFiles(['new.txt']);
    expect(await fs.readFile(path.join(root, 'new.txt'), 'utf8')).toBe('new content\n');
    expect((await git(root, ['status', '--short'])).split('\n')).toEqual(['M  beta.txt', '?? new.txt']);
  });

  it('round-trips repository identity and recent commit messages', async () => {
    const root = await createRepository();
    const client = new GitClient(root);
    await client.setLocalCommitIdentity('New Author', 'new@example.test');
    expect((await client.snapshot()).identity).toMatchObject({ name: 'New Author', email: 'new@example.test', ready: true });
    const recent = await client.recentCommitMessages();
    expect(recent[0]?.subject).toBe('initial');
    expect(recent[0]?.hash).toBe(await git(root, ['rev-parse', 'HEAD']));
  });

  it('fast-forwards only the configured upstream without pruning, tagging or refreshing other tracking refs', async () => {
    const { root, remote, peer, initial } = await syncPair();
    await addBareRemote(root, 'origin');
    await git(root, ['config', '--unset-all', 'remote.company.fetch']);
    await git(root, ['config', '--add', 'remote.company.fetch', '+refs/heads/review/*:refs/remotes/company/custom/*']);
    await git(root, ['fetch', '--no-tags', 'company']);
    await git(root, ['config', 'fetch.prune', 'true']);
    await git(root, ['config', 'fetch.pruneTags', 'true']);
    await git(root, ['config', 'pull.rebase', 'true']);
    await git(root, ['config', 'merge.ff', 'false']);
    await git(root, ['update-ref', 'refs/remotes/company/custom/unused', initial]);
    await git(root, ['config', '--add', 'remote.company.fetch', '+refs/heads/review/main:refs/remotes/company/duplicate-main']);
    const next = await advanceSyncPeer(peer);
    await git(peer, ['push', 'origin', 'HEAD:refs/heads/review/other', 'HEAD:refs/tags/unsolicited']);
    await fs.appendFile(path.join(root, 'beta.txt'), 'keep this local edit\n');
    await new GitClient(root).pull();
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(next);
    expect(await git(root, ['rev-parse', 'company/custom/main'])).toBe(next);
    expect(await git(root, ['rev-parse', 'company/custom/unused'])).toBe(initial);
    expect(await git(root, ['rev-parse', 'origin/main'])).toBe(initial);
    expect(await git(root, ['for-each-ref', '--format=%(refname)', 'refs/remotes/company/custom/other', 'refs/remotes/company/duplicate-main', 'refs/tags'])).toBe('');
    expect(await git(remote, ['rev-parse', 'refs/heads/review/other'])).toBe(next);
    expect(await fs.readFile(path.join(root, 'beta.txt'), 'utf8')).toBe('beta\nkeep this local edit\n');
  });

  it.each(['merge', 'rebase'] as const)('reports divergence after fetching and requires explicit %s to integrate', async strategy => {
    const { root, peer, initial } = await syncPair();
    await fs.writeFile(path.join(root, 'local.txt'), 'local change\n');
    await git(root, ['add', 'local.txt']);
    await git(root, ['commit', '-m', 'local work']);
    await git(root, ['branch', 'also-at-local-tip']);
    await git(root, ['config', 'rebase.updateRefs', 'true']);
    await git(root, ['config', 'pull.ff', 'only']);
    const old = await git(root, ['rev-parse', 'HEAD']);
    const next = await advanceSyncPeer(peer);
    const client = new GitClient(root);
    await expectSyncError(client.pull(), { operation: 'pull', code: 'diverged', phase: 'integration', fetched: true,
      branch: 'main', remote: 'company', upstream: 'company/review/main', strategy: 'ff-only', ahead: 1, behind: 1 });
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(old);
    expect(await git(root, ['rev-parse', 'company/review/main'])).toBe(next);
    expect(await git(root, ['status', '--porcelain'])).toBe('');
    await client.pull(strategy, 'main');
    const parents = (await git(root, ['show', '-s', '--format=%P', 'HEAD'])).split(' ');
    expect(parents).toEqual(strategy === 'merge' ? [old, next] : [next]);
    expect(await git(root, ['rev-parse', 'also-at-local-tip'])).toBe(old);
    expect(await git(root, ['merge-base', old, next])).toBe(initial);
    expect(await fs.readFile(path.join(root, 'local.txt'), 'utf8')).toBe('local change\n');
    expect(await fs.readFile(path.join(root, 'remote.txt'), 'utf8')).toBe('remote change\n');
  });

  it('does not replay retired upstream commits when explicitly rebasing onto a rewritten remote', async () => {
    const { root, peer, initial } = await syncPair();
    const client = new GitClient(root);
    const retired = await advanceSyncPeer(peer, 'retired.txt');
    await client.pull();
    await fs.writeFile(path.join(root, 'local.txt'), 'local change\n');
    await git(root, ['add', 'local.txt']);
    await git(root, ['commit', '-m', 'local work']);
    await git(peer, ['reset', '--hard', initial]);
    await git(peer, ['commit', '--allow-empty', '-m', 'replacement remote work']);
    await git(peer, ['push', `--force-with-lease=refs/heads/review/main:${retired}`, 'origin', 'review/main']);
    const next = await git(peer, ['rev-parse', 'HEAD']);
    await client.pull('rebase');
    expect(await git(root, ['rev-parse', 'HEAD^'])).toBe(next);
    expect(await git(root, ['rev-parse', 'company/review/main'])).toBe(next);
    expect(await git(root, ['log', '-1', '--format=%s'])).toBe('local work');
    await expect(fs.stat(path.join(root, 'retired.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(path.join(root, 'local.txt'), 'utf8')).toBe('local change\n');
  });

  it('distinguishes no upstream, stale checkout, and a deleted upstream without trusting stale tracking data', async () => {
    const { root, remote, initial } = await syncPair();
    const client = new GitClient(root);
    await git(root, ['branch', '--no-track', 'scratch']);
    await git(root, ['switch', 'scratch']);
    await expectSyncError(client.pull('ff-only', 'main'), { code: 'unknown', branch: 'scratch', phase: 'preflight', fetched: false });
    await expectSyncError(client.pull(), { code: 'no-upstream', branch: 'scratch', phase: 'preflight', fetched: false });
    await git(root, ['switch', 'main']);
    await git(root, ['branch', '--track', 'review', 'company/review/main']);
    await git(remote, ['update-ref', '-d', 'refs/heads/review/main']);
    const shape = { code: 'upstream-deleted', phase: 'fetch', fetched: false, remote: 'company', upstream: 'company/review/main' } as const;
    const error = await expectSyncError(client.pull(), { ...shape, operation: 'pull', branch: 'main' });
    expect(error.gitError).toBeInstanceOf(GitCommandError);
    expect(error.gitError?.exitCode).toBe(128);
    expect(error.gitError?.stderr).toContain('refs/heads/review/main');
    await expectSyncError(client.updateLocalBranch('review'), { ...shape, operation: 'update', branch: 'review' });
    expect(await git(root, ['rev-parse', 'company/review/main'])).toBe(initial);
    await git(root, ['update-ref', '-d', 'refs/remotes/company/review/main']);
    await expectSyncError(client.pull(), shape);
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(initial);
    expect(await git(root, ['rev-parse', 'review'])).toBe(initial);
  });

  it('refuses symbolic tracking refs that could mutate an unrelated local branch', async () => {
    const { root, peer, initial } = await syncPair();
    await git(root, ['branch', '--track', 'review', 'company/review/main']);
    await git(root, ['branch', 'unrelated']);
    await git(root, ['symbolic-ref', 'refs/remotes/company/review/main', 'refs/heads/unrelated']);
    await advanceSyncPeer(peer);
    const client = new GitClient(root);
    await expectSyncError(client.pull(), { code: 'unknown', phase: 'preflight', fetched: false });
    await expectSyncError(client.updateLocalBranch('review'), { code: 'unknown', phase: 'preflight', fetched: false });
    for (const ref of ['HEAD', 'review', 'unrelated', 'company/review/main']) expect(await git(root, ['rev-parse', ref])).toBe(initial);
  });

  it('pulls the first commit into an empty clone without overwriting ignored local files', async () => {
    const publisher = await createRepository();
    const remote = await addBareRemote(publisher, 'company', false);
    await git(remote, ['symbolic-ref', 'HEAD', 'refs/heads/main']);
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-unborn-sync-'));
    temporaryRepositories.push(root);
    await git(root, ['clone', '--config', 'core.autocrlf=false', remote, '.']);
    const client = new GitClient(root);
    await expectSyncError(client.pull(), { phase: 'fetch', code: 'upstream-deleted', branch: 'main', upstream: 'origin/main', fetched: false });
    await git(publisher, ['push', 'company', 'main']);
    await fs.writeFile(path.join(root, '.git', 'info', 'exclude'), 'alpha.txt\n');
    await fs.writeFile(path.join(root, 'alpha.txt'), 'keep ignored content\n');
    await expectSyncError(client.pull(), { phase: 'integration', code: 'dirty-worktree', branch: 'main', fetched: true });
    expect(await fs.readFile(path.join(root, 'alpha.txt'), 'utf8')).toBe('keep ignored content\n');
    await expect(git(root, ['rev-parse', '--verify', 'HEAD'])).rejects.toThrow();
    await fs.rename(path.join(root, 'alpha.txt'), path.join(root, 'saved-alpha.txt'));
    await client.pull();
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(await git(publisher, ['rev-parse', 'HEAD']));
    expect(await fs.readFile(path.join(root, 'alpha.txt'), 'utf8')).toBe('alpha\n');
    expect(await fs.readFile(path.join(root, 'saved-alpha.txt'), 'utf8')).toBe('keep ignored content\n');
  });

  it('restores a locally missing tracking ref if the server branch still exists', async () => {
    const { root, peer } = await syncPair();
    const next = await advanceSyncPeer(peer);
    await git(root, ['update-ref', '-d', 'refs/remotes/company/review/main']);
    await new GitClient(root).pull();
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(next);
    expect(await git(root, ['rev-parse', 'company/review/main'])).toBe(next);
  });

  it.each([[401, 'authentication'], [503, 'network']] as const)('reports HTTP %i as a %s fetch failure', async (status, code) => {
    const { root, initial } = await syncPair();
    const server = await syncHttpServer(status);
    vi.stubEnv('GIT_TERMINAL_PROMPT', '0');
    try {
      await git(root, ['config', 'credential.helper', '']);
      await git(root, ['remote', 'set-url', 'company', server.url]);
      const error = await expectSyncError(new GitClient(root).pull(), { code, fetched: false, phase: 'fetch', remote: 'company' });
      expect(error.gitError?.stderr).toBeTruthy();
      expect(await git(root, ['rev-parse', 'HEAD'])).toBe(initial);
      expect(await git(root, ['rev-parse', 'company/review/main'])).toBe(initial);
    } finally {
      await server.close();
    }
  });

  it('reports dirty fast-forward after refresh and never inherits auto-stash settings', async () => {
    const { root, peer, initial } = await syncPair();
    await git(root, ['config', 'merge.autostash', 'true']);
    await git(root, ['config', 'rebase.autostash', 'true']);
    const next = await advanceSyncPeer(peer, 'alpha.txt');
    await fs.writeFile(path.join(root, 'alpha.txt'), 'keep staged\n');
    await git(root, ['add', 'alpha.txt']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'keep worktree\n');
    const client = new GitClient(root);
    await expectSyncError(client.pull('rebase'), { code: 'dirty-worktree', phase: 'preflight', fetched: false });
    expect(await git(root, ['rev-parse', 'company/review/main'])).toBe(initial);
    const error = await expectSyncError(client.pull(), { code: 'dirty-worktree', phase: 'integration', fetched: true });
    expect(error.gitError?.exitCode).toBe(1);
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(initial);
    expect(await git(root, ['rev-parse', 'company/review/main'])).toBe(next);
    expect(await git(root, ['show', ':alpha.txt'])).toBe('keep staged');
    expect(await fs.readFile(path.join(root, 'alpha.txt'), 'utf8')).toBe('keep staged\nkeep worktree\n');
    expect(await git(root, ['stash', 'list'])).toBe('');
  });

  it.each(['merge', 'rebase'] as const)('detects a real %s conflict and preserves Git’s operation for recovery', async strategy => {
    const { root, peer } = await syncPair();
    await fs.writeFile(path.join(root, 'alpha.txt'), 'local tracked work\n');
    await git(root, ['commit', '-am', 'local work']);
    const local = await git(root, ['rev-parse', 'HEAD']);
    const next = await advanceSyncPeer(peer, 'alpha.txt');
    const client = new GitClient(root);
    const error = await expectSyncError(client.pull(strategy), { code: 'conflict', phase: 'integration', fetched: true, operation: 'pull', strategy, ahead: 1, behind: 1 });
    expect(error.gitError).toBeInstanceOf(GitCommandError);
    expect(await client.workflows.operationState()).toMatchObject({ kind: strategy, files: ['alpha.txt'] });
    expect(await git(root, ['rev-parse', 'refs/heads/main'])).toBe(local);
    expect(await git(root, ['rev-parse', 'company/review/main'])).toBe(next);
    await expectSyncError(client.pull(), { code: 'conflict', phase: 'preflight', fetched: false });
    await fs.writeFile(path.join(root, 'alpha.txt'), 'reviewed resolution\n');
    await git(root, ['add', 'alpha.txt']);
    await expectSyncError(client.pull(), { code: 'operation-in-progress', phase: 'preflight', fetched: false });
  });

  it('does not overwrite an ignored file during either fast-forward or rebase', async () => {
    const { root, peer, initial } = await syncPair();
    await fs.writeFile(path.join(root, '.git', 'info', 'exclude'), 'remote.txt\n');
    await fs.writeFile(path.join(root, 'remote.txt'), 'keep ignored content\n');
    const next = await advanceSyncPeer(peer);
    const client = new GitClient(root);
    await expectSyncError(client.pull(), { phase: 'integration', code: 'dirty-worktree', fetched: true });
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(initial);
    await git(root, ['commit', '--allow-empty', '-m', 'local work']);
    const old = await git(root, ['rev-parse', 'HEAD']);
    await expectSyncError(client.pull('rebase'), { phase: 'integration', code: 'dirty-worktree', fetched: true });
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(old);
    expect(await git(root, ['rev-parse', 'company/review/main'])).toBe(next);
    expect(await fs.readFile(path.join(root, 'remote.txt'), 'utf8')).toBe('keep ignored content\n');
    expect(await git(root, ['stash', 'list'])).toBe('');
  });

  it('reports when the graph history window has more commits to load', async () => {
    const root = await createRepository();
    for (let index = 0; index < 4; index += 1) {
      await fs.appendFile(path.join(root, 'alpha.txt'), `${index}\n`);
      await git(root, ['add', 'alpha.txt']);
      await git(root, ['commit', '-m', `history ${index}`]);
    }
    const client = new GitClient(root);
    await client.initialize();
    const first = await client.snapshot(3);
    expect(first.commits).toHaveLength(3);
    expect(first.commitsHasMore).toBe(true);
    const complete = await client.snapshot(20);
    expect(complete.commitsHasMore).toBe(false);
    expect(complete.commits.length).toBeGreaterThan(first.commits.length);
  });

  it('searches older commits by message, author, and path beyond the loaded history', async () => {
    const root = await createRepository();
    await fs.mkdir(path.join(root, 'src', 'deep'), { recursive: true });
    await fs.writeFile(path.join(root, 'src', 'deep', 'needle-file.txt'), 'older change\n');
    await git(root, ['add', '.']);
    await git(root, ['commit', '--author', 'Search Author <search@example.test>', '-m', 'needle in old history']);
    for (let index = 0; index < 8; index += 1) await git(root, ['commit', '--allow-empty', '-m', `recent ${index}`]);
    const client = new GitClient(root);
    expect((await client.snapshot(3)).commits.some((commit) => commit.subject.includes('needle'))).toBe(false);
    const matches = await client.searchCommits({ query: 'needle', author: 'Search Author', path: 'deep/needle-file', age: 'all' }, 2);
    expect(matches.commits.map((commit) => commit.subject)).toEqual(['needle in old history']);
    expect(matches.hasMore).toBe(false);
    expect((await client.searchCommits({ query: 'recent' }, 2)).hasMore).toBe(true);
    expect((await client.searchCommits({ query: 'recent' }, 12)).commits).toHaveLength(8);
  });

  it('never substitutes an ancestor for a hash that fails the other filters', async () => {
    const root = await createRepository(), client = new GitClient(root);
    await git(root, ['branch', 'old']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'more\n');
    await git(root, ['commit', '-am', 'alpha only', '--author', 'Another Author <another@example.test>']);
    const head = await git(root, ['rev-parse', 'HEAD']);
    for (const query of [head, head.slice(0, 9)]) {
      expect(await client.searchCommits({ query, path: 'beta.txt' })).toEqual({ commits: [], hasMore: false });
      expect((await client.searchCommits({ query, author: 'IdeaGit Test' })).commits).toEqual([]);
      expect((await client.searchCommits({ query, ref: 'old' })).commits).toEqual([]);
      expect((await client.searchCommits({ query, path: 'alpha', ref: 'main' })).commits.map(c => c.hash)).toEqual([head]);
    }
  });

  it('follows the exact file across a rename without changing free-form path search', async () => {
    const root = await createRepository(), client = new GitClient(root);
    const original = await git(root, ['rev-parse', 'HEAD']);
    const file = 'app[1].ts';
    await git(root, ['mv', 'alpha.txt', file]);
    await git(root, ['commit', '-m', 'rename']);
    for (const other of [file + '.bak', 'other-' + file, 'app1.ts']) {
      await fs.writeFile(path.join(root, other), 'unrelated\n');
    }
    await git(root, ['add', '.']);
    await git(root, ['commit', '-m', 'lookalikes']);
    const exact = { path: file, followFile: true };
    expect((await client.searchCommits(exact, 1)).hasMore).toBe(true);
    expect((await client.searchCommits(exact)).commits.map(c => c.subject)).toEqual(['rename', 'initial']);
    expect((await client.searchCommits({ path: file })).commits.map(c => c.subject)).toEqual(['lookalikes', 'rename']);
    expect((await client.searchCommits({ path: 'APP[1].TS' })).commits.map(c => c.subject)).toEqual(['lookalikes', 'rename']);
    expect((await client.searchCommits({ path: 'app[1].ts.bak' })).commits.map(c => c.subject)).toEqual(['lookalikes']);
    expect((await client.searchCommits({ path: 'app?.ts' })).commits).toEqual([]);
    expect((await client.searchCommits({ path: 'app*.ts' })).commits).toEqual([]);
    expect((await client.searchCommits({ ...exact, query: original })).commits.map(c => c.hash)).toEqual([original]);
    expect((await client.searchCommits({ ...exact, query: 'initial' })).commits.map(c => c.subject)).toEqual(['initial']);
  });

  it('loads beyond 720 commits when older commits changed tens of thousands of files', async () => {
    const root = await createRepository();
    const args = ['fast-import', '--quiet'];
    const pending = execFileAsync('git', args, { cwd: root });
    const entries = Array.from({ length: 42000 }, (_, index) =>
      `M 100644 :1 generated/${String(index).padStart(6, '0')}-${'a'.repeat(210)}`);
    const commits = Array.from({ length: 800 }, (_, index) => [
      'commit refs/heads/bulk-history',
      `committer History Test <history@example.test> ${1_700_000_000 + index} +0000`,
      'data 11', 'history row',
      ...(index === 0 ? entries : index === 1 ? ['deleteall'] : []),
      ''
    ].join('\n') + '\n');
    pending.child.stdin!.end(['blob\nmark :1\ndata 1\nx\n', ...commits, 'done\n'].join(''));
    await pending;
    const client = new GitClient(root);
    const first = await client.snapshot(720, 'bulk-history');
    expect(first.commits).toHaveLength(720);
    expect(first.commitsHasMore).toBe(true);
    const last = await client.snapshot(800, 'bulk-history');
    expect(last.commits).toHaveLength(800);
    expect(last.commitsHasMore).toBe(false);
    expect(last.commits.slice(0, 720).map(c => c.hash)).toEqual(first.commits.map(c => c.hash));
    const oldest = await client.searchCommits({ ref: 'bulk-history', path: '000001-aaaa' }, 80);
    expect(oldest.commits.length).toBeGreaterThan(0);
    expect(oldest.commits.at(-1)?.hash).toBe(last.commits.at(-1)?.hash);
  }, 60_000);

  it('preserves leading whitespace and spaces in committed file paths', async () => {
    const root = await createRepository();
    const filename = ' leading and internal spaces.txt';
    await fs.writeFile(path.join(root, filename), 'literal filename\n');
    await git(root, ['add', '--', filename]);
    await git(root, ['commit', '-m', 'unusual path']);
    const client = new GitClient(root);
    const head = await git(root, ['rev-parse', 'HEAD']);
    expect((await client.commitDetails(head)).files.map(file => file.path)).toContain(filename);
    expect((await client.searchCommits({ path: 'leading and internal' })).commits[0]?.hash).toBe(head);
  });

  it.skipIf(process.platform === 'win32')('preserves leading and trailing whitespace in committed file paths', async () => {
    const root = await createRepository();
    const filename = ' leading and trailing .txt ';
    await fs.writeFile(path.join(root, filename), 'literal filename\n');
    await git(root, ['add', '--', filename]);
    await git(root, ['commit', '-m', 'unusual path']);
    const client = new GitClient(root);
    const head = await git(root, ['rev-parse', 'HEAD']);
    expect((await client.commitDetails(head)).files.map(file => file.path)).toContain(filename);
    expect((await client.searchCommits({ path: 'leading and trailing' })).commits[0]?.hash).toBe(head);
  });

  it('attributes a line to its commit and identifies worktree-only edits', async () => {
    const root = await createRepository();
    const client = new GitClient(root);
    await client.initialize();

    const committed = await client.blameLine('alpha.txt', 1);
    expect(committed.author).toBe('IdeaGit Test');
    expect(committed.summary).toBe('initial');
    expect(committed.uncommitted).toBe(false);

    await fs.writeFile(path.join(root, 'alpha.txt'), 'edited in working tree\n');
    const edited = await client.blameLine('alpha.txt', 1);
    expect(edited.uncommitted).toBe(true);
    expect(edited.author).toBe('Not Committed Yet');
  });

  it('keeps committed attribution beside staged and unstaged lines', async () => {
    const root = await createRepository();
    const client = new GitClient(root);
    await client.initialize();
    await fs.writeFile(path.join(root, 'alpha.txt'), 'alpha\nstaged line\n');
    await git(root, ['add', 'alpha.txt']);
    await fs.writeFile(path.join(root, 'alpha.txt'), 'alpha\nstaged line\nworking line\n');

    const committed = await client.blameLine('alpha.txt', 1);
    const staged = await client.blameLine('alpha.txt', 2);
    const working = await client.blameLine('alpha.txt', 3);
    expect(committed.summary).toBe('initial');
    expect(committed.uncommitted).toBe(false);
    expect(staged.uncommitted).toBe(true);
    expect(working.uncommitted).toBe(true);
    expect(staged.content).toBe('staged line');
    expect(working.content).toBe('working line');
  });

  it('can cancel a background blame lookup when the cursor moves away', async () => {
    const root = await createRepository();
    const controller = new AbortController();
    controller.abort();
    await expect(new GitClient(root).blameLine('alpha.txt', 1, { signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
  });

  it('opens an older branch even when its tip is outside the all-branches history window', async () => {
    const root = await createRepository();
    const initial = await git(root, ['rev-parse', 'HEAD']);
    await git(root, ['branch', 'master']);
    for (let index = 0; index < 8; index += 1) {
      await git(root, ['commit', '--allow-empty', '-m', `later ${index}`]);
    }
    const client = new GitClient(root);
    await client.initialize();
    const recent = await client.snapshot(5);
    expect(recent.commits.some((commit) => commit.hash === initial)).toBe(false);
    const master = await client.snapshot(5, 'master');
    expect(master.commits.map((commit) => commit.hash)).toEqual([initial]);
    expect(master.commitsHasMore).toBe(false);
  });

  it('reports files introduced by a merge commit relative to its first parent', async () => {
    const root = await createRepository();
    await git(root, ['switch', '-c', 'feature/merge-files']);
    await fs.writeFile(path.join(root, 'merged.txt'), 'from feature\n');
    await git(root, ['add', 'merged.txt']);
    await git(root, ['commit', '-m', 'add feature file']);
    await git(root, ['switch', 'main']);
    await git(root, ['commit', '--allow-empty', '-m', 'advance main']);
    await git(root, ['merge', '--no-ff', '--no-edit', 'feature/merge-files']);

    const client = new GitClient(root);
    const details = await client.commitDetails(await git(root, ['rev-parse', 'HEAD']));
    expect(details.parents).toHaveLength(2);
    expect(details.files).toContainEqual({ path: 'merged.txt', status: 'A', originalPath: undefined });
    const rootDetails = await client.commitDetails(await git(root, ['rev-list', '--max-parents=0', 'HEAD']));
    expect(rootDetails.files.map((file) => file.path)).toContain('alpha.txt');
  });

  it('interleaves merged branches by commit time before pagination and search', async () => {
    const root = await createRepository();
    const tree = await git(root, ['rev-parse', 'HEAD^{tree}']);
    const commit = async (subject: string, minutesAgo: number, ...parents: string[]) => {
      const date = new Date(Date.parse('2026-12-28T12:00:00Z') - minutesAgo * 60000).toISOString();
      const result = await execFileAsync('git', ['commit-tree', tree, '-m', subject, ...parents.flatMap(p => ['-p', p])], {
        cwd: root, encoding: 'utf8',
        env: { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: subject === 'recent' ? '2026-12-20T12:00:00Z' : date }
      });
      return result.stdout.trim();
    };
    const base = await commit('base', 6000);
    const older = await commit('older', 4320, base);
    const side = await commit('side', 360, older);
    const previous = await commit('previous', 7, base);
    const recent = await commit('recent', 5, previous);
    const merge = await commit('merge', 4, recent, side);
    await git(root, ['branch', 'release', merge]);
    const client = new GitClient(root);
    const expected = [merge, recent, previous, side, older, base];
    const first = await client.snapshot(2, 'release');
    expect(first.commits.map(row => row.hash)).toEqual(expected.slice(0, 2));
    expect(first.commitsHasMore).toBe(true);
    const full = await client.snapshot(6, 'release');
    expect(full.commits.map(row => row.hash)).toEqual(expected);
    expect(full.commits[0]?.parents).toEqual([recent, side]);
    expect(full.commitsHasMore).toBe(false);
    const search = await client.searchCommits({ ref: 'release', author: 'IdeaGit Test' }, 3);
    expect(search.commits.map(row => row.hash)).toEqual(expected.slice(0, 3));
    expect(search.hasMore).toBe(true);
    const time = Date.parse('2026-12-28T11:55:00Z');
    for (const row of [first.commits[1], search.commits[1], await client.commitDetails(recent)]) {
      expect(Date.parse(row!.date)).toBe(time);
    }
  });

  it('appends past 400 commits without gaps or duplicates across a merge', async () => {
    const root = await createRepository();
    // Build a deep history in one process so CI does not need hundreds of git invocations.
    const input = Array.from({ length: 493 }, (_, index) => [
      'commit refs/heads/history', `mark :${index + 1}`,
      `committer Test <test@example.com> ${1700000000 + index} +0000`,
      'data 6', `id-${String(index).padStart(3, '0')}`,
      ...(index === 90 ? ['from :81'] : index === 100 ? ['from :100', 'merge :90'] : []), ''
    ].join('\n')).join('\n');
    await new Promise<void>((resolve, reject) => {
      const child = execFile('git', ['fast-import', '--quiet'], { cwd: root }, error => error ? reject(error) : resolve());
      child.stdin!.end(input);
    });
    const expected = (await git(root, ['rev-list', '--date-order', 'history'])).split('\n');
    expect(expected).toHaveLength(493);
    const client = new GitClient(root);
    for (const limit of [80, 160, 240, 320, 400, 480, 560]) {
      const snapshot = await client.snapshot(limit, 'history');
      expect(snapshot.commits.map(commit => commit.hash)).toEqual(expected.slice(0, limit));
      expect(snapshot.commitsHasMore).toBe(limit < expected.length);
    }
  });

  it('keeps a branch page isolated and refreshes the tip when changing history scope', async () => {
    const root = await createRepository();
    const initial = await git(root, ['rev-parse', 'HEAD']);
    await git(root, ['branch', 'old-branch']);
    for (let index = 0; index < 6; index++) await git(root, ['commit', '--allow-empty', '-m', `main ${index}`]);
    const client = new GitClient(root);
    const filtered = await client.snapshot(1, 'old-branch');
    expect(filtered.commits.map((commit) => commit.hash)).toEqual([initial]);
    expect(filtered.commitsHasMore).toBe(false);
    expect(filtered).not.toHaveProperty('recentCommits');
    const first = await client.snapshot(3, 'main');
    expect(first.commitsHasMore).toBe(true);
    const run = vi.spyOn(client as never, 'run');
    const next = await client.snapshot(7, 'main');
    const log = run.mock.calls.find(([args]) => (args as string[])[0] === 'log');
    expect(log?.[0]).toEqual(expect.arrayContaining(['--skip=3', '-n', '5']));
    expect(next.commits.slice(0, 3)).toEqual(first.commits);
    expect(next.commitsHasMore).toBe(false);
    await git(root, ['commit', '--allow-empty', '-m', 'new tip']);
    expect((await client.snapshot(1, 'main')).commits[0]?.subject).toBe('new tip');
    expect((await client.snapshot(1, 'old-branch')).commits[0]?.hash).toBe(initial);
  });

  it('can return identical snapshots when switching between refs at the same tip', async () => {
    const root = await createRepository();
    await git(root, ['branch', 'same-tip']);
    const client = new GitClient(root);
    await client.initialize();
    const allRefs = await client.snapshot();
    const selectedRef = await client.snapshot(80, 'same-tip');
    expect(selectedRef.commits).toEqual(allRefs.commits);
    expect(selectedRef.commitsHasMore).toBe(allRefs.commitsHasMore);
  });

  it('keeps a detached HEAD commit visible and handles repositories without commits', async () => {
    const emptyRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-empty-'));
    temporaryRepositories.push(emptyRoot);
    await git(emptyRoot, ['init', '-b', 'main']);
    const emptyClient = new GitClient(emptyRoot);
    await emptyClient.initialize();
    expect((await emptyClient.snapshot()).commits).toEqual([]);

    const root = await createRepository();
    await git(root, ['checkout', '--detach']);
    await git(root, ['commit', '--allow-empty', '-m', 'detached revision']);
    const client = new GitClient(root);
    await client.initialize();
    expect((await client.snapshot()).commits[0]?.subject).toBe('detached revision');
  });

  it('reuses history on file changes and refreshes it when Git refs move', async () => {
    const root = await createRepository();
    const client = new GitClient(root);
    await client.initialize();
    const run = vi.spyOn(client as never, 'run');
    await client.snapshot();
    const logCalls = () => run.mock.calls.filter(([args]) => (args as string[])[0] === 'log').length;
    expect(logCalls()).toBe(1); // The sidebar no longer runs its own log query.
    await fs.appendFile(path.join(root, 'alpha.txt'), 'working tree only\n');
    expect((await client.snapshot()).changes.length).toBeGreaterThan(0);
    expect(logCalls()).toBe(1);
    await git(root, ['add', 'alpha.txt']);
    await git(root, ['commit', '-m', 'move branch tip']);
    expect((await client.snapshot()).commits[0]?.subject).toBe('move branch tip');
    expect(logCalls()).toBe(2);
  });

  it('refreshes upstream ahead and behind counts after fetching remote refs', async () => {
    const root = await createRepository();
    const remote = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-remote-'));
    const peer = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-peer-'));
    temporaryRepositories.push(remote, peer);
    await git(remote, ['init', '--bare']);
    await git(root, ['remote', 'add', 'origin', remote]);
    await git(root, ['push', '-u', 'origin', 'main']);
    await git(root, ['branch', '--track', 'review', 'origin/main']);

    await fs.appendFile(path.join(root, 'alpha.txt'), 'local commit\n');
    await git(root, ['add', 'alpha.txt']);
    await git(root, ['commit', '-m', 'local work']);

    await git(peer, ['clone', '--config', 'core.autocrlf=false', '--branch', 'main', remote, '.']);
    await git(peer, ['config', 'user.name', 'IdeaGit Peer']);
    await git(peer, ['config', 'user.email', 'peer@example.test']);
    await fs.writeFile(path.join(peer, 'remote.txt'), 'remote commit\n');
    await git(peer, ['add', 'remote.txt']);
    await git(peer, ['commit', '-m', 'remote work']);
    await git(peer, ['push', 'origin', 'main']);

    const client = new GitClient(root);
    await client.initialize();
    const stale = await client.snapshot();
    expect(stale).toMatchObject({ upstream: 'origin/main', ahead: 1, behind: 0 });
    expect(stale.commits[0]).toMatchObject({ subject: 'local work', unpushedTo: 'origin/main' });
    const remoteBefore = stale.branches.find((branch) => branch.name === 'origin/main')?.oid;

    await client.fetch(true);
    const current = await client.snapshot();
    expect(current).toMatchObject({ upstream: 'origin/main', ahead: 1, behind: 1 });
    expect(current.branches.find((branch) => branch.name === 'origin/main')?.oid).not.toBe(remoteBefore);
    expect(current.branches.find((branch) => branch.name === 'main')).toMatchObject({ ahead: 1, behind: 1 });
    expect(current.branches.find((branch) => branch.name === 'review')).toMatchObject({ ahead: 0, behind: 1 });
    expect(current.commits.find((commit) => commit.subject === 'remote work')?.unpushedTo).toBeUndefined();
    expect(current.commits.filter((commit) => commit.unpushedTo).map((commit) => commit.subject)).toEqual(['local work']);
    expect((await client.searchCommits({ query: 'local work' })).commits[0]?.unpushedTo).toBe('origin/main');
    expect((await client.snapshot(80, 'origin/main')).commits.some((commit) => commit.unpushedTo)).toBe(false);
  });

  it('marks exact outgoing commits for each tracked local branch and clears cached marks after pushing', async () => {
    const root = await createRepository();
    const remote = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-outgoing-'));
    temporaryRepositories.push(remote);
    await git(remote, ['init', '--bare']);
    await git(root, ['remote', 'add', 'origin', remote]);
    await git(root, ['push', '-u', 'origin', 'main']);
    await git(root, ['commit', '--allow-empty', '-m', 'local one']);
    const first = await git(root, ['rev-parse', 'HEAD']);
    await git(root, ['commit', '--allow-empty', '-m', 'local two']);
    await git(root, ['switch', '-c', 'review']);
    await git(root, ['branch', '--set-upstream-to=origin/main']);
    await git(root, ['commit', '--allow-empty', '-m', 'review only']);
    await git(root, ['switch', 'main']);
    const client = new GitClient(root);
    const initial = await client.snapshot();
    expect(initial.commits.filter((commit) => commit.unpushedTo).map((commit) => commit.subject)).toEqual(['local two', 'local one']);
    expect((await client.snapshot(80, 'review')).commits.filter((commit) => commit.unpushedTo)).toHaveLength(3);
    await git(root, ['push', 'origin', `${first}:refs/heads/main`]);
    expect((await client.snapshot()).commits.filter((commit) => commit.unpushedTo).map((commit) => commit.subject)).toEqual(['local two']);
    await client.push(await client.pushPreview());
    expect((await client.snapshot()).commits.some((commit) => commit.unpushedTo)).toBe(false);
    expect((await client.snapshot(80, 'review')).commits.filter((commit) => commit.unpushedTo).map((commit) => commit.subject)).toEqual(['review only']);
    await git(root, ['branch', '--unset-upstream', 'review']);
    expect((await client.snapshot(80, 'review')).commits.some((commit) => commit.unpushedTo)).toBe(false);
  });

  it('sets a selected remote branch as the current local branch upstream', async () => {
    const root = await createRepository();
    const remote = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-remote-'));
    temporaryRepositories.push(remote);
    await git(remote, ['init', '--bare']);
    await git(root, ['remote', 'add', 'origin', remote]);
    await git(root, ['push', '-u', 'origin', 'main']);
    await git(root, ['branch', '--unset-upstream']);
    const client = new GitClient(root);
    expect((await client.snapshot()).upstream).toBeUndefined();
    await client.setUpstream('origin/main');
    expect((await client.snapshot()).upstream).toBe('origin/main');
    await expect(client.setUpstream('origin/missing')).rejects.toThrow('no longer available');
  });

  it('updates only a selected non-current branch from its remote without touching HEAD or the working tree', async () => {
    const root = await createRepository();
    const remote = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-remote-'));
    const peer = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-peer-'));
    temporaryRepositories.push(remote, peer);
    await git(remote, ['init', '--bare']);
    await git(root, ['remote', 'add', 'origin', remote]);
    await git(root, ['push', '-u', 'origin', 'main']);
    await git(root, ['switch', '-c', 'feature/selected']);
    await git(root, ['push', '-u', 'origin', 'feature/selected']);
    await git(root, ['switch', 'main']);
    await git(root, ['branch', '--track', 'feature/untouched', 'origin/main']);
    await git(peer, ['clone', '--config', 'core.autocrlf=false', '--branch', 'feature/selected', remote, '.']);
    await git(peer, ['config', 'user.name', 'IdeaGit Peer']);
    await git(peer, ['config', 'user.email', 'peer@example.test']);
    await fs.writeFile(path.join(peer, 'remote.txt'), 'upstream commit\n');
    await git(peer, ['add', '.']);
    await git(peer, ['commit', '-m', 'upstream work']);
    await git(peer, ['push', 'origin', 'feature/selected']);
    await fs.writeFile(path.join(root, 'local.txt'), 'uncommitted work\n');
    const head = await git(root, ['rev-parse', 'HEAD']);
    const untouched = await git(root, ['rev-parse', 'feature/untouched']);
    const client = new GitClient(root);
    await client.updateLocalBranch('feature/selected');
    expect(await git(root, ['rev-parse', 'feature/selected'])).toBe(await git(peer, ['rev-parse', 'HEAD']));
    expect(await git(root, ['rev-parse', 'origin/feature/selected'])).toBe(await git(peer, ['rev-parse', 'HEAD']));
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(head);
    expect(await git(root, ['rev-parse', 'feature/untouched'])).toBe(untouched);
    expect(await fs.readFile(path.join(root, 'local.txt'), 'utf8')).toBe('uncommitted work\n');
    await expect(client.updateLocalBranch('main')).rejects.toThrow('Use Pull');
    await expect(client.updateLocalBranch('missing')).rejects.toThrow('no longer exists');
  });

  it('refuses to overwrite local commits when a selected branch diverges', async () => {
    const root = await createRepository();
    const remote = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-remote-'));
    const peer = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-peer-'));
    temporaryRepositories.push(remote, peer);
    await git(remote, ['init', '--bare']);
    await git(root, ['remote', 'add', 'origin', remote]);
    await git(root, ['switch', '-c', 'feature/diverged']);
    await git(root, ['push', '-u', 'origin', 'feature/diverged']);
    await git(peer, ['clone', '--config', 'core.autocrlf=false', '--branch', 'feature/diverged', remote, '.']);
    await git(peer, ['config', 'user.name', 'IdeaGit Peer']);
    await git(peer, ['config', 'user.email', 'peer@example.test']);
    await fs.writeFile(path.join(peer, 'remote.txt'), 'remote\n');
    await git(peer, ['add', '.']);
    await git(peer, ['commit', '-m', 'remote work']);
    await git(peer, ['push', 'origin', 'feature/diverged']);
    await fs.writeFile(path.join(root, 'local.txt'), 'local\n');
    await git(root, ['add', '.']);
    await git(root, ['commit', '-m', 'local work']);
    await git(root, ['switch', 'main']);
    const before = await git(root, ['rev-parse', 'feature/diverged']);
    const head = await git(root, ['rev-parse', 'HEAD']);
    await expectSyncError(new GitClient(root).updateLocalBranch('feature/diverged'), { operation: 'update', code: 'diverged',
      phase: 'integration', branch: 'feature/diverged', fetched: true, ahead: 1, behind: 1 });
    expect(await git(root, ['rev-parse', 'feature/diverged'])).toBe(before);
    expect(await git(root, ['rev-parse', 'origin/feature/diverged'])).toBe(await git(peer, ['rev-parse', 'HEAD']));
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(head);
  });

  it.each(['before-fetch', 'after-fetch', 'during-ref-write'] as const)('protects a branch opened in another worktree %s', async timing => {
    const { root, peer, initial } = await syncPair();
    await git(root, ['branch', '--track', 'review', 'company/review/main']);
    const next = await advanceSyncPeer(peer);
    const linkedRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-occupied-sync-'));
    temporaryRepositories.push(linkedRoot);
    const occupy = async () => {
      await git(root, ['worktree', 'add', '--', linkedRoot, 'review']);
      await fs.writeFile(path.join(linkedRoot, 'local.txt'), 'keep this worktree edit\n');
    };
    const client = new GitClient(root);
    const runner = client as unknown as { runSync(args: string[]): Promise<string> };
    const originalRun = runner.runSync.bind(client);
    if (timing === 'before-fetch') await occupy();
    else vi.spyOn(runner, 'runSync').mockImplementation(async args => {
      if (timing === 'during-ref-write' && args[0] === '-c' && args[2] === 'fetch') await occupy();
      const result = await originalRun(args);
      if (timing === 'after-fetch' && args[0] === 'fetch') await occupy();
      return result;
    });
    const fetched = timing !== 'before-fetch';
    const error = await expectSyncError(client.updateLocalBranch('review'), { code: 'checked-out-in-other-worktree',
      operation: 'update', phase: fetched ? 'integration' : 'preflight', fetched, branch: 'review' });
    expect(error.occupiedWorktree?.status).toBe('live');
    expect(error.worktreePath && sameWorktreePath(await fs.realpath(error.worktreePath), await fs.realpath(linkedRoot))).toBe(true);
    if (timing === 'during-ref-write') expect(error.gitError?.stderr).toContain('checked out at');
    expect(await git(root, ['rev-parse', 'refs/heads/review'])).toBe(initial);
    expect(await git(linkedRoot, ['rev-parse', 'HEAD'])).toBe(initial);
    expect(await git(root, ['rev-parse', 'company/review/main'])).toBe(fetched ? next : initial);
    expect(await fs.readFile(path.join(linkedRoot, 'local.txt'), 'utf8')).toBe('keep this worktree edit\n');
  });

  it('preserves a concurrent local commit even if the target moved after the update recheck', async () => {
    const { root, peer, initial } = await syncPair();
    await git(root, ['branch', '--track', 'review', 'company/review/main']);
    const tree = await git(root, ['rev-parse', 'HEAD^{tree}']);
    const concurrent = await git(root, ['commit-tree', tree, '-p', initial, '-m', 'concurrent local commit']);
    const next = await advanceSyncPeer(peer);
    const client = new GitClient(root);
    const runner = client as unknown as { runSync(args: string[]): Promise<string> };
    const originalRun = runner.runSync.bind(client);
    vi.spyOn(runner, 'runSync').mockImplementation(async args => {
      if (args[0] === '-c' && args[2] === 'fetch') await git(root, ['update-ref', 'refs/heads/review', concurrent, initial]);
      return originalRun(args);
    });
    const error = await expectSyncError(client.updateLocalBranch('review'), { phase: 'integration', code: 'unknown', fetched: true });
    expect(error.gitError?.stderr).toContain('non-fast-forward');
    expect(await git(root, ['rev-parse', 'refs/heads/review'])).toBe(concurrent);
    expect(await git(root, ['rev-parse', 'company/review/main'])).toBe(next);
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(initial);
  });

  it('builds a real multi-parent graph with branch refs and commit details', async () => {
    const root = await createRepository();
    await git(root, ['branch', 'feature/graph']);
    await git(root, ['tag', 'v1.0.0']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'main line\n');
    await git(root, ['add', 'alpha.txt']);
    await git(root, ['commit', '-m', 'main line']);
    await git(root, ['switch', 'feature/graph']);
    await fs.writeFile(path.join(root, 'feature.txt'), 'feature line\n');
    await git(root, ['add', 'feature.txt']);
    await git(root, ['commit', '-m', 'feature line']);
    await git(root, ['switch', 'main']);
    await git(root, ['merge', '--no-ff', 'feature/graph', '-m', 'Merge feature graph']);

    const client = new GitClient(root);
    await client.initialize();
    const snapshot = await client.snapshot();
    const merge = snapshot.commits.find((commit) => commit.subject === 'Merge feature graph');
    expect(merge).toMatchObject({ parents: expect.arrayContaining([expect.any(String)]) });
    expect(merge?.parents).toHaveLength(2);
    expect(merge?.parentLanes).toHaveLength(2);
    expect(merge?.laneTransitions).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'parent', from: merge?.lane })
    ]));
    expect(merge?.refs).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'main', kind: 'local', current: true })]));

    const feature = snapshot.commits.find((commit) => commit.subject === 'feature line');
    expect(feature?.refs).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'feature/graph', kind: 'local' })]));
    expect(snapshot.tags).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'v1.0.0', kind: 'tag' })]));
    const details = await client.commitDetails(feature!.hash);
    expect(details.files).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'feature.txt', status: 'A' })]));
  });

  it('creates and checks out a new branch from the selected branch ref', async () => {
    const root = await createRepository();
    await git(root, ['branch', 'release/base']);
    const selectedBranchHead = await git(root, ['rev-parse', 'release/base']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'main moved on\n');
    await git(root, ['add', 'alpha.txt']);
    await git(root, ['commit', '-m', 'main moved on']);

    const client = new GitClient(root);
    await client.initialize();
    await client.createBranch('feature/from-release', 'release/base');

    expect(await git(root, ['branch', '--show-current'])).toBe('feature/from-release');
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(selectedBranchHead);
    expect((await client.snapshot()).branch).toBe('feature/from-release');
  });

  it('creates a tag at an exact commit and safely checks out that revision', async () => {
    const root = await createRepository();
    const initial = await git(root, ['rev-parse', 'HEAD']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'new head\n');
    await git(root, ['add', 'alpha.txt']);
    await git(root, ['commit', '-m', 'new head']);

    const client = new GitClient(root);
    await client.initialize();
    await client.createTag('release/exact', initial);
    expect(await git(root, ['rev-parse', 'release/exact^{commit}'])).toBe(initial);

    await client.checkoutRevision(initial);
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(initial);
    expect(await git(root, ['branch', '--show-current'])).toBe('');
  });

  it('merges, renames, and safely deletes local branches', async () => {
    const root = await createRepository();
    await git(root, ['switch', '-c', 'feature/branch-actions']);
    await fs.writeFile(path.join(root, 'branch-action.txt'), 'branch action\n');
    await git(root, ['add', 'branch-action.txt']);
    await git(root, ['commit', '-m', 'feature branch action']);
    await git(root, ['switch', 'main']);

    const client = new GitClient(root);
    await client.initialize();
    await client.mergeBranch('feature/branch-actions');
    expect((await fs.readFile(path.join(root, 'branch-action.txt'), 'utf8')).replace(/\r\n/g, '\n')).toBe('branch action\n');

    await git(root, ['branch', 'cleanup/old-name']);
    await client.renameBranch('cleanup/old-name', 'cleanup/new-name');
    expect((await git(root, ['branch', '--list', 'cleanup/new-name'])).trim()).toContain('cleanup/new-name');
    await client.deleteBranch('cleanup/new-name', false);
    expect(await git(root, ['branch', '--list', 'cleanup/new-name'])).toBe('');

    await git(root, ['switch', '-c', 'protect/unmerged']);
    await fs.writeFile(path.join(root, 'unmerged.txt'), 'keep me\n');
    await git(root, ['add', 'unmerged.txt']);
    await git(root, ['commit', '-m', 'unmerged work']);
    await git(root, ['switch', 'main']);
    await expect(client.deleteBranch('protect/unmerged', false)).rejects.toThrow(/not fully merged/i);
  });

  it('deletes the exact selected remote branch', async () => {
    const root = await createRepository();
    const remote = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-delete-remote-'));
    temporaryRepositories.push(remote);
    await git(remote, ['init', '--bare']);
    await git(root, ['remote', 'add', 'origin', remote]);
    await git(root, ['switch', '-c', 'feature/remove-me']);
    await git(root, ['push', '-u', 'origin', 'feature/remove-me']);

    const client = new GitClient(root);
    await client.initialize();
    await client.deleteBranch('origin/feature/remove-me', true);

    expect(await git(remote, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/feature/remove-me'])).toBe('');
  });

  it('groups changes and commits selected files without consuming unrelated staged changes', async () => {
    const root = await createRepository();
    await fs.appendFile(path.join(root, 'alpha.txt'), 'changed\n');
    await fs.appendFile(path.join(root, 'beta.txt'), 'staged elsewhere\n');
    await fs.writeFile(path.join(root, 'new file.txt'), 'new\n');
    await git(root, ['add', 'beta.txt']);

    const client = new GitClient(root);
    await client.initialize();
    await git(root, ['branch', 'feature/local']);
    await client.snapshot();
    await client.createChangelist('Feature work');
    let snapshot = await client.snapshot();
    expect(snapshot.branches.find((branch) => branch.name === 'feature/local')).toMatchObject({ remote: false });
    const featureList = snapshot.changelists.find((list) => list.name === 'Feature work');
    expect(featureList).toBeDefined();
    await client.moveToChangelist(['alpha.txt', 'new file.txt'], featureList!.id);

    snapshot = await client.snapshot();
    expect(snapshot.changelists.find((list) => list.name === 'Feature work')?.changes.map((change) => change.path).sort())
      .toEqual(['alpha.txt', 'new file.txt']);

    await client.commit('feat: selected files', ['alpha.txt', 'new file.txt']);
    expect((await git(root, ['show', '--pretty=', '--name-only', 'HEAD'])).split('\n').sort())
      .toEqual(['alpha.txt', 'new file.txt']);
    expect(await git(root, ['diff', '--cached', '--name-only'])).toBe('beta.txt');
  });

  it('can commit selected work and push that exact commit to the configured upstream', async () => {
    const root = await createRepository();
    const remote = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-commit-push-'));
    temporaryRepositories.push(remote);
    await git(remote, ['init', '--bare']);
    await git(root, ['remote', 'add', 'origin', remote]);
    await git(root, ['push', '-u', 'origin', 'main']);

    await fs.appendFile(path.join(root, 'alpha.txt'), 'ready to ship\n');
    const client = new GitClient(root);
    await client.initialize();
    await client.commit('feat: commit and push', ['alpha.txt']);
    const localHead = await git(root, ['rev-parse', 'HEAD']);
    const preview = await client.pushPreview();
    expect(preview).toMatchObject({ branch: 'main', upstream: 'origin/main', upstreamOid: await git(remote, ['rev-parse', 'main']), remote: 'origin', targetBranch: 'main', head: localHead, ahead: 1, behind: 0, fileCount: 1 });
    expect(preview.commits[0]?.subject).toBe('feat: commit and push');
    expect(preview.commits[0]?.hash).toBe(localHead);
    await client.push(preview);

    expect(await git(remote, ['rev-parse', 'main'])).toBe(localHead);
  });

  it('does not push when the reviewed outgoing commits changed', async () => {
    const root = await createRepository();
    const remote = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-reviewed-push-'));
    temporaryRepositories.push(remote);
    await git(remote, ['init', '--bare']);
    await git(root, ['remote', 'add', 'origin', remote]);
    await git(root, ['push', '-u', 'origin', 'main']);
    const originalRemoteHead = await git(remote, ['rev-parse', 'main']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'first\n');
    await git(root, ['commit', '-am', 'first']);
    const preview = await new GitClient(root).pushPreview();
    await fs.appendFile(path.join(root, 'alpha.txt'), 'second\n');
    await git(root, ['commit', '-am', 'second']);
    await expect(new GitClient(root).push(preview)).rejects.toThrow('changed during push review');
    expect(await git(remote, ['rev-parse', 'main'])).toBe(originalRemoteHead);
  });

  it('pushes a reviewed non-current local branch without changing checkout or working files', async () => {
    const root = await createRepository();
    const remote = await fs.mkdtemp(path.join(os.tmpdir(), 'ideagit-selected-push-'));
    temporaryRepositories.push(remote);
    await git(remote, ['init', '--bare']);
    await git(root, ['remote', 'add', 'origin', remote]);
    await git(root, ['push', '-u', 'origin', 'main']);
    await git(root, ['switch', '-c', 'feature/selected']);
    await git(root, ['push', '-u', 'origin', 'feature/selected']);
    await fs.writeFile(path.join(root, 'feature.txt'), 'feature\n');
    await git(root, ['add', 'feature.txt']);
    await git(root, ['commit', '-m', 'selected work']);
    const selectedHead = await git(root, ['rev-parse', 'HEAD']);
    await git(root, ['switch', 'main']);
    await fs.writeFile(path.join(root, 'local.txt'), 'keep this work\n');
    const mainHead = await git(root, ['rev-parse', 'HEAD']);
    const client = new GitClient(root);
    const preview = await client.pushBranchPreview('feature/selected');
    expect(preview).toMatchObject({ branch: 'feature/selected', ahead: 1, behind: 0, targetBranch: 'feature/selected' });
    await client.pushBranch('feature/selected', preview);
    expect(await git(remote, ['rev-parse', 'feature/selected'])).toBe(selectedHead);
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(mainHead);
    expect(await fs.readFile(path.join(root, 'local.txt'), 'utf8')).toBe('keep this work\n');
    expect(await git(remote, ['rev-parse', 'main'])).toBe(mainHead);
  });

  it('explains when no remote is configured instead of demanding a nonexistent upstream', async () => {
    const root = await createRepository();
    await expect(new GitClient(root).pushPreview()).rejects.toThrow('No Git remote is configured');
    expect((await new GitClient(root).snapshot()).remotes).toEqual([]);
  });

  it('pages outgoing commits pinned to the tracked and publish ranges', async () => {
    const root = await createRepository(), client = new GitClient(root);
    await addBareRemote(root);
    await git(root, ['branch', '--set-upstream-to=origin/main', 'main']);
    for (let index = 1; index <= 17; index++) await git(root, ['commit', '--allow-empty', '-m', `outgoing ${index}`]);
    await git(root, ['branch', 'publish-review']);
    const tracked = await client.pushPreview();
    const publish = await client.pushBranchPreview('publish-review', 'origin');
    expect(tracked.ahead).toBe(17);
    expect(publish.ahead).toBe(17);
    expect(tracked.commits).toHaveLength(12);
    expect(publish.commits).toEqual(tracked.commits);
    // A later local commit and changed remote-tracking refs cannot change either review.
    await git(root, ['commit', '--allow-empty', '-m', 'not on the review']);
    await git(root, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    await expect(client.pushReviewPage(tracked, 11)).rejects.toThrow('Reopen Push');
    const trackedPage = await client.pushReviewPage(tracked, 12);
    expect(trackedPage.map(commit => commit.subject)).toEqual(['outgoing 5', 'outgoing 4', 'outgoing 3', 'outgoing 2', 'outgoing 1']);
    expect(await client.pushReviewPage(publish, 12)).toEqual(trackedPage);
    expect(await git(root, ['rev-parse', 'HEAD'])).not.toBe(tracked.head);
  });

  it('publishes a same-tip branch with zero new commits and establishes its upstream', async () => {
    const root = await createRepository();
    const remote = await addBareRemote(root);
    await git(root, ['switch', '-c', 'release/20261008', '--no-track']);
    const client = new GitClient(root);
    const preview = await client.pushPreview();
    expect(preview).toMatchObject({ branch: 'release/20261008', remote: 'origin', targetBranch: 'release/20261008', publish: true, setUpstream: true, upstreamOid: '', ahead: 0, behind: 0, fileCount: 2, commits: [] });
    // Reviewing is read-only with respect to branch configuration and server refs.
    await expect(git(root, ['config', '--get', 'branch.release/20261008.remote'])).rejects.toThrow();
    await expect(git(remote, ['rev-parse', '--verify', 'release/20261008'])).rejects.toThrow();
    await client.push(preview);
    expect(await git(remote, ['rev-parse', 'release/20261008'])).toBe(preview.head);
    expect(await git(root, ['rev-parse', '--abbrev-ref', 'HEAD@{upstream}'])).toBe('origin/release/20261008');
    expect(await client.snapshot()).toMatchObject({ upstream: 'origin/release/20261008', ahead: 0, behind: 0, remotes: ['origin'] });
  });

  it('can commit selected files and publish to an empty remote with no tracking refs', async () => {
    const root = await createRepository();
    const remote = await addBareRemote(root, 'company', false);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'first push\n');
    await fs.appendFile(path.join(root, 'beta.txt'), 'keep staged\n');
    await git(root, ['add', 'beta.txt']);
    const client = new GitClient(root);
    await client.commit('first publication', ['alpha.txt']);
    const preview = await client.pushPreview();
    expect(preview).toMatchObject({ remote: 'company', targetBranch: 'main', publish: true, ahead: 2, behind: 0, fileCount: 2 });
    expect(preview.commits[0]?.subject).toBe('first publication');
    await client.push(preview);
    expect(await git(remote, ['rev-parse', 'main'])).toBe(preview.head);
    expect(await git(root, ['diff', '--cached', '--name-only'])).toBe('beta.txt');
    expect(await git(root, ['config', '--get', 'branch.main.remote'])).toBe('company');
  });

  it('publishes another local branch without switching checkout or changing uncommitted work', async () => {
    const root = await createRepository();
    const remote = await addBareRemote(root);
    await git(root, ['switch', '-c', 'feature/new', '--no-track']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'feature\n');
    await git(root, ['commit', '-am', 'new feature']);
    const featureHead = await git(root, ['rev-parse', 'HEAD']);
    await git(root, ['switch', 'main']);
    await fs.writeFile(path.join(root, 'draft.txt'), 'keep this draft\n');
    const client = new GitClient(root);
    const preview = await client.pushBranchPreview('feature/new');
    expect(preview).toMatchObject({ publish: true, ahead: 1, behind: 0 });
    await client.pushBranch('feature/new', preview);
    expect(await git(remote, ['rev-parse', 'feature/new'])).toBe(featureHead);
    expect(await git(root, ['symbolic-ref', '--short', 'HEAD'])).toBe('main');
    expect(await fs.readFile(path.join(root, 'draft.txt'), 'utf8')).toBe('keep this draft\n');
    expect(await git(root, ['rev-parse', '--abbrev-ref', 'feature/new@{upstream}'])).toBe('origin/feature/new');
  });

  it('asks for a remote when several exist and publishes only to the selected one', async () => {
    const root = await createRepository();
    const origin = await addBareRemote(root);
    const company = await addBareRemote(root, 'company');
    await git(root, ['switch', '-c', 'feature/choose', '--no-track']);
    const client = new GitClient(root);
    expect(await client.pushTarget()).toMatchObject({ remotes: ['company', 'origin'], remote: undefined, targetBranch: 'feature/choose' });
    await expect(client.pushPreview()).rejects.toThrow('Choose a remote');
    const preview = await client.pushPreview('company');
    await client.push(preview);
    expect(await git(company, ['rev-parse', 'feature/choose'])).toBe(preview.head);
    await expect(git(origin, ['rev-parse', '--verify', 'feature/choose'])).rejects.toThrow();
    expect(await git(root, ['config', '--get', 'branch.feature/choose.remote'])).toBe('company');
  });

  it('connects to an existing same-name remote branch without mislabeling it as new', async () => {
    const root = await createRepository();
    const remote = await addBareRemote(root);
    const client = new GitClient(root);
    const preview = await client.pushPreview();
    expect(preview).toMatchObject({ publish: false, setUpstream: true, ahead: 0, behind: 0, fileCount: 0, upstreamOid: await git(remote, ['rev-parse', 'main']) });
    await client.push(preview);
    expect(await git(root, ['rev-parse', '--abbrev-ref', 'HEAD@{upstream}'])).toBe('origin/main');
  });

  it('inspects the push URL and does not count fetched refs from a different server as published', async () => {
    const root = await createRepository();
    const fetchServer = await addBareRemote(root);
    const pushServer = await addBareRemote(root, 'push-server', false);
    await git(root, ['remote', 'set-url', '--push', 'origin', pushServer]);
    const client = new GitClient(root);
    const preview = await client.pushPreview('origin');
    expect(preview).toMatchObject({ publish: true, setUpstream: true, targetBranch: 'main', ahead: 1 });
    expect(preview.commits[0]?.subject).toBe('initial');
    expect(preview.destinationId).not.toContain(pushServer);
    await client.push(preview);
    expect(await git(pushServer, ['rev-parse', 'main'])).toBe(preview.head);
    expect(await git(fetchServer, ['rev-parse', 'main'])).toBe(preview.head);
  });

  it('reviews an existing server branch even when its objects and tracking ref were not fetched', async () => {
    const root = await createRepository();
    const remote = await addBareRemote(root);
    await git(root, ['branch', 'feature/existing']);
    const other = await createRepository();
    await git(other, ['remote', 'add', 'origin', remote]);
    await git(other, ['fetch', 'origin']);
    await git(other, ['switch', '-c', 'feature/existing', 'origin/main']);
    await fs.appendFile(path.join(other, 'alpha.txt'), 'on the server\n');
    await git(other, ['commit', '-am', 'server work']);
    await git(other, ['push', 'origin', 'feature/existing']);
    const remoteHead = await git(remote, ['rev-parse', 'feature/existing']);
    const client = new GitClient(root);
    const preview = await client.pushBranchPreview('feature/existing');
    expect(preview).toMatchObject({ publish: false, setUpstream: true, ahead: 0, behind: 1, upstreamOid: remoteHead });
    await expect(client.pushBranch('feature/existing', preview)).rejects.toThrow('behind its upstream');
    expect(await git(remote, ['rev-parse', 'feature/existing'])).toBe(remoteHead);
    await expect(git(root, ['config', '--get', 'branch.feature/existing.remote'])).rejects.toThrow();
  });

  it('refreshes an off-HEAD review from its exact push URL and ref without fetching other remotes or moving refs', async () => {
    const root = await createRepository();
    const fetchRemote = await addBareRemote(root, 'company');
    const pushRemote = await addBareRemote(root, 'delivery');
    await git(root, ['remote', 'set-url', '--push', 'company', pushRemote]);
    await git(root, ['branch', 'release-local']);
    const initial = await git(root, ['rev-parse', 'HEAD']);
    await git(root, ['push', 'company', 'release-local:refs/heads/releases/target']);
    await git(root, ['config', 'branch.release-local.remote', 'company']);
    await git(root, ['config', 'branch.release-local.merge', 'refs/heads/releases/target']);
    await git(root, ['update-ref', 'refs/remotes/company/releases/target', initial]);
    await git(root, ['switch', 'release-local']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'local release\n');
    await git(root, ['commit', '-am', 'local release']);
    const outgoing = await git(root, ['rev-parse', 'HEAD']);
    await git(root, ['switch', 'main']);
    const client = new GitClient(root);
    const before = await client.pushBranchPreview('release-local');
    expect(before).toMatchObject({ remote: 'company', targetBranch: 'releases/target', head: outgoing, ahead: 1, behind: 0 });
    const peer = await createRepository();
    await git(peer, ['remote', 'add', 'delivery', pushRemote]);
    await git(peer, ['fetch', 'delivery']);
    await git(peer, ['switch', '-c', 'remote-release', 'delivery/releases/target']);
    await fs.appendFile(path.join(peer, 'beta.txt'), 'server release\n');
    await git(peer, ['commit', '-am', 'server release']);
    await git(peer, ['push', 'delivery', 'remote-release:refs/heads/releases/target']);
    const incoming = await git(peer, ['rev-parse', 'HEAD']);
    const refsBefore = await git(root, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', 'refs/remotes']);
    const runner = client as unknown as { run(args: string[], maxBuffer?: number, options?: unknown): Promise<string> };
    const transport = vi.spyOn(runner, 'run');
    const refreshed = await client.refreshPushReview(before);
    expect(refreshed).toMatchObject({ branch: 'release-local', remote: 'company', targetBranch: 'releases/target',
      destinationId: before.destinationId, head: outgoing, upstreamOid: incoming, ahead: 1, behind: 1 });
    expect(refreshed.commits).toEqual([{ hash: outgoing, subject: 'local release' }]);
    expect(transport.mock.calls.filter(([args]) => ['fetch', 'ls-remote'].includes(args[0] ?? '')).map(([args]) => args.slice(-2)))
      .toEqual([[pushRemote, 'refs/heads/releases/target'], [pushRemote, 'refs/heads/releases/target'], [pushRemote, 'refs/heads/releases/target']]);
    expect(transport.mock.calls.some(([args]) => ['push', 'merge', 'rebase', 'switch'].includes(args[0] ?? ''))).toBe(false);
    expect(await git(root, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', 'refs/remotes'])).toBe(refsBefore);
    expect(await git(root, ['branch', '--show-current'])).toBe('main');
    expect(await git(pushRemote, ['rev-parse', 'refs/heads/releases/target'])).toBe(incoming);
    await expect(git(fetchRemote, ['rev-parse', '--verify', 'refs/heads/releases/target'])).rejects.toThrow();
    await expect(client.pushRefreshedReview(refreshed)).rejects.toThrow('behind its upstream');
    expect(transport.mock.calls.some(([args]) => args[0] === 'push')).toBe(false);

    await git(pushRemote, ['update-ref', '-d', 'refs/heads/releases/target']);
    await expect(client.refreshPushReview(refreshed)).rejects.toThrow('no longer exists');
    await git(root, ['remote', 'set-url', '--push', 'company', fetchRemote]);
    transport.mockClear();
    await expect(client.refreshPushReview(refreshed)).rejects.toThrow('reviewed remote destination changed');
    expect(transport.mock.calls.some(([args]) => ['fetch', 'ls-remote'].includes(args[0] ?? ''))).toBe(false);
  });

  it('rejects an explicit confirmation if the destination tip moves again after a refreshed review', async () => {
    const root = await createRepository();
    const remote = await addBareRemote(root);
    await git(root, ['push', '-u', 'origin', 'main']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'local only\n');
    await git(root, ['commit', '-am', 'local work']);
    const client = new GitClient(root);
    const refreshed = await client.refreshPushReview(await client.pushPreview());
    const peer = await createRepository();
    await git(peer, ['remote', 'add', 'origin', remote]);
    await git(peer, ['fetch', 'origin']);
    await git(peer, ['switch', '-C', 'main', 'origin/main']);
    await fs.appendFile(path.join(peer, 'beta.txt'), 'remote only\n');
    await git(peer, ['commit', '-am', 'remote work']);
    await git(peer, ['push', 'origin', 'main']);
    const remoteHead = await git(remote, ['rev-parse', 'main']);
    await expect(client.pushRefreshedReview(refreshed)).rejects.toThrow('changed during push review');
    expect(await git(remote, ['rev-parse', 'main'])).toBe(remoteHead);
  });

  it('reports and republishes a deleted upstream using its configured branch name', async () => {
    const root = await createRepository();
    const remote = await addBareRemote(root);
    await git(root, ['switch', '-c', 'local-release', '--no-track']);
    await git(root, ['push', '-u', 'origin', 'local-release:release/20261008']);
    await git(remote, ['update-ref', '-d', 'refs/heads/release/20261008']);
    const client = new GitClient(root);
    await client.fetch();
    const snapshot = await client.snapshot();
    expect(snapshot.upstreamGone).toBe(true);
    expect(snapshot.branches.find((branch) => branch.name === 'local-release')).toMatchObject({ upstreamGone: true, ahead: undefined, behind: undefined });
    const preview = await client.pushPreview();
    expect(preview).toMatchObject({ publish: true, targetBranch: 'release/20261008', ahead: 0 });
    await client.push(preview);
    expect(await git(remote, ['rev-parse', 'release/20261008'])).toBe(preview.head);
    expect((await client.snapshot()).upstreamGone).toBeUndefined();
  });

  it('invalidates a publication after local commits or the remote URL change', async () => {
    const root = await createRepository();
    const remote = await addBareRemote(root);
    await git(root, ['switch', '-c', 'feature/stale', '--no-track']);
    const client = new GitClient(root);
    const oldHeadPreview = await client.pushPreview();
    await fs.appendFile(path.join(root, 'alpha.txt'), 'new\n');
    await git(root, ['commit', '-am', 'new after review']);
    await expect(client.push(oldHeadPreview)).rejects.toThrow('changed during push review');
    const currentPreview = await client.pushPreview();
    const replacement = await addBareRemote(root, 'replacement');
    await git(root, ['remote', 'set-url', 'origin', replacement]);
    await expect(client.push(currentPreview)).rejects.toThrow('changed during push review');
    for (const server of [remote, replacement]) await expect(git(server, ['rev-parse', '--verify', 'feature/stale'])).rejects.toThrow();
  });

  it('rejects publication when the server branch appears during or after review', async () => {
    const root = await createRepository();
    const remote = await addBareRemote(root);
    await git(root, ['switch', '-c', 'feature/race', '--no-track']);
    await fs.appendFile(path.join(root, 'alpha.txt'), 'outgoing\n');
    await git(root, ['commit', '-am', 'local only']);
    const client = new GitClient(root);
    const preview = await client.pushPreview();
    const serverHead = await git(remote, ['rev-parse', 'main']);
    await git(remote, ['update-ref', 'refs/heads/feature/race', serverHead]);
    await expect(client.push(preview)).rejects.toThrow('changed during push review');
    expect(await git(remote, ['rev-parse', 'feature/race'])).toBe(serverHead);
    await git(remote, ['update-ref', '-d', 'refs/heads/feature/race']);
    // Move the ref after performPush has revalidated, immediately before send.
    const runner = client as unknown as { run(args: string[], maxBuffer?: number, options?: { input?: string }): Promise<string> };
    const originalRun = runner.run.bind(client);
    vi.spyOn(runner, 'run').mockImplementation(async (args, ...options) => {
      if (args[0] === 'push') await git(remote, ['update-ref', 'refs/heads/feature/race', serverHead]);
      return originalRun(args, ...options);
    });
    await expect(client.push(preview)).rejects.toThrow(/failed to push|stale info/);
    expect(await git(remote, ['rev-parse', 'feature/race'])).toBe(serverHead);
    await expect(git(root, ['config', '--get', 'branch.feature/race.remote'])).rejects.toThrow();
  });

  it('tracks an active changelist and supports rename and delete lifecycle', async () => {
    const root = await createRepository();
    const client = new GitClient(root);
    await client.initialize();
    await client.snapshot();

    await client.createChangelist('Focused work');
    await fs.writeFile(path.join(root, 'focused.txt'), 'new work\n');
    let current = await client.snapshot();
    const focused = current.changelists.find((list) => list.name === 'Focused work');
    expect(focused).toMatchObject({ active: true });
    expect(focused?.changes.map((change) => change.path)).toContain('focused.txt');

    await client.renameChangelist(focused!.id, 'Renamed work');
    current = await client.snapshot();
    expect(current.changelists.find((list) => list.id === focused!.id)).toMatchObject({ name: 'Renamed work', active: true });

    await client.deleteChangelist(focused!.id);
    current = await client.snapshot();
    expect(current.changelists).toHaveLength(1);
    const defaultList = current.changelists[0];
    expect(defaultList).toMatchObject({ id: 'default', active: true });
    expect(defaultList!.changes.map((change) => change.path)).toContain('focused.txt');
  });
});

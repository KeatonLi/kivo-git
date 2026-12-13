import { afterEach, beforeEach, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitClient } from '../src/git/GitClient';
import type { HistoryAction } from '../src/git/HistoryActions';

let root: string, first: string, head: string, client: GitClient;
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const write = (name: string, value: string) => writeFileSync(join(root, name), value + '\n');
const request = (action: HistoryAction, hash = head) => ({ action, head, branch: 'main', root, hash });
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kivo-actions-'));
  git('init', '-b', 'main'); git('config', 'user.name', 'Tester'); git('config', 'user.email', 'test@example.test');
  git('config', 'core.autocrlf', 'false');
  write('a', 'before'); write('b', 'untouched'); write('.gitignore', 'ignored');
  git('add', '.'); git('commit', '-m', 'base'); first = git('rev-parse', 'HEAD');
  write('a', 'after'); git('commit', '-am', 'second'); head = git('rev-parse', 'HEAD');
  client = new GitClient(root);
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
it.each([true, false])('amends with selected files: %s and preserves other staging', async include => {
  write('b', 'staged'); git('add', 'b'); write('a', 'new');
  const plan = await client.history.prepare({ ...request('amend'), paths: include ? ['a'] : [] });
  await client.history.execute(plan, 'new subject\n\nbody');
  expect(git('show', 'HEAD:a')).toBe(include ? 'new' : 'after');
  expect(git('show', 'HEAD:b')).toBe('untouched');
  expect(git('show', ':b')).toBe('staged');
  expect(git('log', '-1', '--format=%B')).toBe('new subject\n\nbody');
  expect(git('rev-parse', 'HEAD^')).toBe(first);
});
it('rejects stale amend content and branch changes', async () => {
  write('a', 'new');
  const plan = await client.history.prepare({ ...request('amend'), paths: ['a'] });
  write('a', 'changed again');
  await expect(client.history.execute(plan, 'oops')).rejects.toThrow(/changed/i);
  const undo = await client.history.prepare(request('undo'));
  git('switch', '-q', '-c', 'elsewhere');
  await expect(client.history.execute(undo)).rejects.toThrow(/branch/);
  expect(git('rev-parse', 'HEAD')).toBe(head);
});
it('undo leaves previous work staged and local edits in place', async () => {
  write('a', 'local');
  await client.history.execute(await client.history.prepare(request('undo')));
  expect(git('rev-parse', 'HEAD')).toBe(first);
  expect(git('show', ':a')).toBe('after');
  expect(readFileSync(join(root, 'a'), 'utf8')).toBe('local\n');
});
it.each(['soft','mixed','hard'] as const)('supports %s reset', async mode => {
  await client.history.execute(await client.history.prepare(request('reset', first), mode));
  expect(git('rev-parse', 'HEAD')).toBe(first);
  expect(git('show', ':a')).toBe(mode === 'soft' ? 'after' : 'before');
  expect(readFileSync(join(root, 'a'), 'utf8').trim()).toBe(mode === 'hard' ? 'before' : 'after');
});
it('never overwrites dirty or ignored files on hard reset', async () => {
  git('switch', '-q', '-c', 'other'); write('ignored', 'tracked'); git('add', '-f', 'ignored'); git('commit', '-m', 'track it');
  const target = git('rev-parse', 'HEAD');
  git('switch', '-q', 'main');
  const plan = await client.history.prepare(request('reset', target), 'hard');
  write('ignored', 'local');
  await expect(client.history.execute(plan)).rejects.toThrow(/ignored/);
  write('a', 'local');
  await expect(client.history.prepare(request('reset', first), 'hard')).rejects.toThrow(/stash/);
  expect(readFileSync(join(root, 'ignored'), 'utf8')).toBe('local\n');
});
it('reverts with a new commit', async () => {
  await client.history.execute(await client.history.prepare(request('revert')));
  expect(git('rev-parse', 'HEAD^')).toBe(head);
  expect(git('show', 'HEAD:a')).toBe('before');
});
it('preserves revert conflict state for Abort', async () => {
  write('a','third'); git('commit','-am','third');
  const plan = await client.history.prepare({ ...request('revert'), head: git('rev-parse','HEAD') });
  await expect(client.history.execute(plan)).rejects.toThrow();
  const operation = await client.workflows.operationState();
  expect(operation?.kind).toBe('revert');
  await client.workflows.finishOperation(operation!.token, 'abort');
  expect(git('show','HEAD:a')).toBe('third');
});

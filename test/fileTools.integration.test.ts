import { afterEach, beforeEach, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitClient } from '../src/git/GitClient';

let root: string, head: string, client: GitClient;
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const file = '中文 [1].txt';
const base = Array.from({length: 40}, (_, i) => 'line ' + i).join('\n');
const edit = base.replace('line 0','insert\nline 0').replace('line 30','change');
const write = (value: string) => writeFileSync(join(root, file), value + '\n');
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kivo-files-'));
  git('init', '-b', 'main'); git('config', 'user.name', 'Tester'); git('config', 'user.email', 'test@example.test');
  git('config', 'core.autocrlf', 'false');
  write(base); git('add', '.'); git('commit', '-m', 'base'); head = git('rev-parse', 'HEAD');
  client = new GitClient(root);
});
afterEach(() => rmSync(root, {recursive:true, force:true, maxRetries:5}));
it.each([true,false])('commits later hunks without including other changes (staged %s)', async staged => {
  write(edit);
  if (staged) { git('add', '.'); write(edit + '\nworking'); }
  writeFileSync(join(root,'b'),'unrelated'); git('add','b');
  const plan = await client.files.reviewHunks(file);
  expect(plan.hunks).toHaveLength(2);
  await client.files.commitHunks(plan,[1],'partial');
  expect(git('show','HEAD:' + file)).toBe(base.replace('line 30','change'));
  expect(git('show',':' + file)).toBe(staged ? edit : git('show','HEAD:' + file));
  expect(git('show',':b')).toBe('unrelated');
  expect(git('ls-tree','HEAD','b')).toBe('');
  expect(readFileSync(join(root,file),'utf8')).toBe(edit + (staged ? '\nworking' : '') + '\n');
});
it('refuses a stale or invalid selection',async () => {
  write(edit);
  const plan = await client.files.reviewHunks(file);
  await expect(client.files.commitHunks(plan,[3],'partial')).rejects.toThrow(/valid/);
  write(edit + 'more');
  await expect(client.files.commitHunks(plan,[0],'partial')).rejects.toThrow(/changed/);
  expect(git('rev-parse','HEAD')).toBe(head);
  expect(git('diff','--cached')).toBe('');
});
it('follows exact names through a rename and deletion',async () => {
  git('mv',file,'new'); git('commit','-m','rename');
  git('rm','new'); git('commit','-m','delete');
  const page = await client.files.history('new',2);
  expect(page.items.map(r=>r.status)).toEqual(['D','R']);
  expect(page.items[1]?.previous).toBe(file);
  expect(page.next?.hash).toBe(head);
  expect((await client.files.history('new')).items[2]?.path).toBe(file);
});
it('attributes every line including local changes',async () => {
  write(edit);
  const rows = await client.files.blame(file);
  expect(rows).toHaveLength(41);
  expect(rows[0]?.hash).toMatch(/^0+$/);
  expect(rows[1]).toMatchObject({hash:head,original:1,line:2,author:'Tester',content:'line 0',subject:'base'});
});
it('edits the intended repeated block after skipping a large insertion', async () => {
  const repeated = Array.from({length:100},(_,i) => 'row' + (i % 10));
  write(repeated.join('\n')); git('commit','-am','repeated');
  repeated[42] = 'selected';
  write('insert\n'.repeat(20) + repeated.join('\n'));
  const plan = await client.files.reviewHunks(file);
  await client.files.commitHunks(plan,[1],'later only');
  expect(git('show','HEAD:' + file)).toBe(repeated.join('\n'));
});
it('leaves HEAD and staging unchanged when a commit hook fails',async () => {
  write(edit);
  git('config','core.hooksPath','.git/hooks');
  writeFileSync(join(root,'.git/hooks/pre-commit'),'#!/bin/sh\nexit 1\n',{mode:0o755});
  const plan = await client.files.reviewHunks(file);
  await expect(client.files.commitHunks(plan,[0],'blocked')).rejects.toThrow();
  expect(git('rev-parse','HEAD')).toBe(head);
  expect(git('diff','--cached')).toBe('');
  expect(readFileSync(join(root,file),'utf8')).toBe(edit+'\n');
});

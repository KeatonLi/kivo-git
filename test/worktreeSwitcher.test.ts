import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import type { Memento } from 'vscode';
import { mapLimited } from '../src/mapLimited';
import { GitClient } from '../src/git/GitClient';
import { readSwitchStatus, readWorktreeReviewInventory, verifySwitchTarget } from '../src/git/WorktreeReviewGit';
import { pickWorktree, preferredWindow, rememberSwitch, switchTargets } from '../src/WorktreeSwitcher';

const ui = vi.hoisted(() => ({
  workspaceFolders: [{}], workspaceFile: undefined, mode: 'currentWindow',
  picker: { show: vi.fn(), dispose: vi.fn(), onDidChangeActive: vi.fn(), onDidAccept: vi.fn(), onDidTriggerItemButton: vi.fn(),
    onDidHide: vi.fn(), selectedItems: [], items: [] as any[], activeItems: [] as any[] }
}));
vi.mock('vscode', () => ({
  workspace: { get workspaceFolders() { return ui.workspaceFolders; }, getConfiguration: () => ({ get: () => ui.mode }) },
  window: { createQuickPick: () => ui.picker },
  ThemeIcon: class { constructor(readonly id: string) {} }
}));

const exec = promisify(execFile);
const storage = () => {
  const saved = new Map<string, unknown>();
  const state: Memento = { keys: () => [...saved.keys()], get: (key: string, fallback?: unknown) => saved.get(key) ?? fallback,
    update: async (key: string, data: unknown) => { saved.set(key, data); } };
  return state;
};

describe('Switch Worktree', () => {
  it('limits concurrent Git checks without changing registration order', async () => {
    let active = 0, peak = 0;
    const values = Array.from({ length: 14 }, (_, index) => index);
    expect(await mapLimited(values, 3, async item => {
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setTimeout(resolve, item % 2 ? 1 : 4));
      active--;
      return item;
    })).toEqual(values);
    expect(peak).toBe(3);
  });

  it('offers the opposite window action, explicit review and path search without rebuilding the picker', async () => {
    const entry = { id: 'agent', path: '/project/AI 会议', branch: 'feature/canvas', locked: '' };
    const inventory = { commonDir: '/project/.git', repositoryId: 'project', entries: [entry] };
    const promise = pickWorktree('/project', inventory, [entry], entry, []);
    expect(ui.picker.items[0]).toMatchObject({ label: entry.branch, detail: entry.path, description: 'Previous · Locked' });
    const item = ui.picker.items[0];
    ui.picker.onDidTriggerItemButton.mock.calls[0]![0]({ item, button: item.buttons[1] });
    expect(await promise).toEqual({ entry, mode: 'review' });
    expect(ui.picker.dispose).toHaveBeenCalledOnce();
    expect(preferredWindow()).toBe('here');
    ui.workspaceFolders.push({});
    expect(preferredWindow()).toBe('new');
    ui.workspaceFolders.pop();
    ui.mode = 'newWindow';
    expect(preferredWindow()).toBe('new');
    ui.mode = 'currentWindow';
  });

  it('round trips between 14 real worktrees and refuses a stale target without modifying either index', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'kivo-multi-'));
    const root = path.join(parent, 'main');
    const git = async (...args: string[]) => (await exec('git', args, { cwd: root })).stdout.trim();
    try {
      await fs.mkdir(root);
      await git('init', '-b', 'main');
      await git('-c', 'user.name=Kivo', '-c', 'user.email=kivo@example.test', 'commit', '--allow-empty', '-m', 'first');
      for (let n = 1; n <= 12; n++) await git('worktree', 'add', '-b', 'task/' + n, path.join(parent, 'AI 任务 ' + n));
      await git('worktree', 'add', '--detach', path.join(parent, 'detached'));
      const state = storage();
      const source = await readWorktreeReviewInventory(root);
      const { targets, previous } = switchTargets(state, source);
      expect(targets).toHaveLength(13);
      expect(previous).toBeUndefined();
      const detached = targets.find(entry => entry.detached)!;
      await verifySwitchTarget(root, source, detached);
      const target = targets.find(entry => entry.branch === 'task/8')!;
      await fs.writeFile(path.join(root, 'local.txt'), 'draft');
      await git('add', 'local.txt');
      await fs.writeFile(path.join(target.path, 'agent.txt'), 'in progress');
      const before = await git('status', '--porcelain=v2');
      expect(await readSwitchStatus(root, source, target)).toBe('1 changed');
      expect(await readSwitchStatus(root, source, detached)).toBe('Clean');
      await verifySwitchTarget(root, source, target);
      await rememberSwitch(state, source, target);
      const other = await readWorktreeReviewInventory(target.path);
      const back = switchTargets(state, other).previous!;
      expect(back.branch).toBe('main');
      await verifySwitchTarget(target.path, other, back);
      await rememberSwitch(state, other, back);
      expect(switchTargets(state, source).previous?.id).toBe(target.id);
      expect(switchTargets(state, { ...source, repositoryId: 'unrelated' }).previous).toBeUndefined();
      const snapshot = await new GitClient(root).snapshot();
      expect(snapshot.branches.filter(branch => branch.worktreePath)).toHaveLength(12);
      expect(await git('status', '--porcelain=v2')).toBe(before);
      expect(await git('show', ':local.txt')).toBe('draft');
      expect(await fs.readFile(path.join(target.path, 'agent.txt'), 'utf8')).toBe('in progress');
      await git('worktree', 'move', target.path, path.join(parent, 'renamed'));
      await expect(verifySwitchTarget(root, source, target)).rejects.toThrow(/changed/);
      const fresh = await readWorktreeReviewInventory(root);
      expect(switchTargets(state, fresh).previous?.path).toMatch(/renamed$/);
      expect(switchTargets(state, { ...fresh, entries: fresh.entries.filter(e => e.id !== target.id) }).previous).toBeUndefined();
    } finally {
      await fs.rm(parent, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }, 30000);
});

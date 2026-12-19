import * as vscode from 'vscode';
import type { BranchSummary } from './git/types';
import { readSwitchStatus, type WorktreeReviewInventory, type WorktreeReviewEntry } from './git/WorktreeReviewGit';

type Entry = WorktreeReviewEntry;
export type OpenMode = 'here' | 'new' | 'copy' | 'review' | 'smart';
export type SwitchChoice = { entry: Entry; mode: OpenMode };

const historyKey = (inventory: WorktreeReviewInventory) => 'ideaGit.switchHistory.' + inventory.repositoryId;

function recentIds(state: vscode.Memento, inventory: WorktreeReviewInventory): string[] {
  return state.get<string[]>(historyKey(inventory), []);
}

// Persist registration identities only. Paths always come from a fresh Git inventory.
export async function rememberSwitch(state: vscode.Memento, inventory: WorktreeReviewInventory, target: Entry): Promise<void> {
  const source = inventory.entries.find(entry => entry.isCurrent);
  if (!source || source.id === target.id) return;
  const valid = new Set(inventory.entries.map(entry => entry.id));
  const ids = [source.id, target.id, ...recentIds(state, inventory).filter(id => valid.has(id))];
  await state.update(historyKey(inventory), [...new Set(ids)].slice(0, 24));
}

export function switchTargets(state: vscode.Memento, inventory: WorktreeReviewInventory) {
  const ids = recentIds(state, inventory);
  const available = inventory.entries.filter(entry => !entry.isCurrent && !entry.bare && entry.prunable === undefined);
  const rank = (entry: Entry) => ids.includes(entry.id) ? ids.indexOf(entry.id) : ids.length;
  const targets = [...available].sort((a, b) => rank(a) - rank(b));
  return { targets, previous: targets.find(entry => ids.includes(entry.id)) };
}

export function preferredWindow(): 'here' | 'new' {
  // Avoid replacing a saved workspace or dropping multiple roots on an implicit switch.
  if (vscode.workspace.workspaceFile || (vscode.workspace.workspaceFolders?.length ?? 0) > 1) return 'new';
  return vscode.workspace.getConfiguration('ideaGit').get<string>('worktreeOpenMode') === 'newWindow' ? 'new' : 'here';
}

export function treeLabel(tree: Entry): string {
  return tree.branch || 'Detached HEAD · ' + (tree.head?.slice(0, 9) || 'unborn');
}

interface Row extends vscode.QuickPickItem { entry: Entry }

export async function pickWorktree(root: string, inventory: WorktreeReviewInventory, targets: Entry[],
  previous: Entry | undefined, branches: BranchSummary[]): Promise<SwitchChoice | undefined> {
  const here = preferredWindow() === 'here';
  const opposite = { iconPath: new vscode.ThemeIcon(here ? 'multiple-windows' : 'folder-opened'),
    tooltip: here ? 'Open in New Window' : 'Open in This Window' };
  const review = { iconPath: new vscode.ThemeIcon('git-compare'), tooltip: 'Review without switching' };
  const copy = { iconPath: new vscode.ThemeIcon('copy'), tooltip: 'Copy Worktree Path' };
  const picker = vscode.window.createQuickPick<Row>();
  const source = inventory.entries.find(entry => entry.isCurrent);
  const title = 'Switch Worktree' + (source ? ' · ' + treeLabel(source) : '');
  picker.title = title;
  picker.placeholder = 'Search branch or path · Enter opens in ' + (here ? 'this window' : 'a new window');
  picker.matchOnDetail = true;
  picker.matchOnDescription = true;
  picker.items = targets.map(entry => {
    const branch = branches.find(b => !b.remote && b.name === entry.branch);
    const sync = branch?.upstreamGone ? 'Upstream gone' : branch?.upstream ? '↑' + (branch.ahead ?? 0) + ' ↓' + (branch.behind ?? 0) : '';
    return {
      label: treeLabel(entry), entry, detail: entry.path, buttons: [opposite, review, copy],
      description: [entry === previous && 'Previous', entry.locked !== undefined && 'Locked', sync].filter(Boolean).join(' · ')
    };
  });

  // Inspect only the highlighted row. Never replace picker.items as that loses keyboard focus.
  let timer: NodeJS.Timeout | undefined;
  let generation = 0;
  const inspect = (rows: readonly Row[]) => {
    clearTimeout(timer);
    const request = ++generation;
    const entry = rows[0]?.entry;
    picker.title = title;
    if (!entry) return;
    timer = setTimeout(async () => {
      picker.title = title + ' · Reading changes…';
      const status = await readSwitchStatus(root, inventory, entry).catch(() => 'Status unavailable');
      if (generation === request) picker.title = title + ' · ' + status;
    }, 180);
  };
  try {
    return await new Promise<SwitchChoice | undefined>(resolve => {
      picker.onDidChangeActive(inspect);
      picker.onDidAccept(() => {
        const row = picker.selectedItems[0] ?? picker.activeItems[0];
        if (row) resolve({ entry: row.entry, mode: here ? 'here' : 'new' });
      });
      picker.onDidTriggerItemButton(({ item, button }) => resolve({
        entry: item.entry, mode: button === review ? 'review' : button === copy ? 'copy' : here ? 'new' : 'here'
      }));
      picker.onDidHide(() => resolve(undefined));
      picker.show();
      picker.activeItems = picker.items.slice(0, 1);
      inspect(picker.activeItems);
    });
  } finally {
    generation++;
    clearTimeout(timer);
    picker.dispose();
  }
}

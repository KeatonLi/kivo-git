import { parsePorcelainV2 } from './statusParser';
import type { GitClient } from './GitClient';

export type HistoryAction = 'amend' | 'undo' | 'reset' | 'revert';
export type ResetMode = 'soft' | 'mixed' | 'hard';
export interface HistoryRequest {
  action: HistoryAction;
  root: string;
  branch: string;
  head: string;
  hash: string;
  paths?: string[];
  draft?: string;
}
type Run = (args: string[]) => Promise<string>;
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

export class HistoryActions {
  constructor(private client: GitClient, private run: Run) {}

  private async state(request: HistoryRequest, mode?: ResetMode) {
    const { hash, head, action, root } = request;
    if (root !== this.client.workspaceRoot || !oid.test(hash) || !oid.test(head) ||
        !['amend', 'undo', 'reset', 'revert'].includes(action)) throw new Error('Invalid history action.');
    if (action === 'reset' && !['soft', 'mixed', 'hard'].includes(mode || '')) throw new Error('Choose a reset mode.');
    if (await this.client.workflows.operationState()) throw new Error('Finish the current Git operation first.');
    const raw = await this.run(['status', '--porcelain=v2', '--branch', '--no-ahead-behind', '-z', '--untracked-files=all']);
    const { branch, headOid, changes } = parsePorcelainV2(raw);
    if (branch === '(detached)' || branch !== request.branch || headOid !== head) throw new Error('Check out the expected branch and review the action again.');
    if ((action === 'amend' || action === 'undo') && hash !== head) throw new Error('Only the current HEAD can be amended or undone.');
    if (action === 'reset' && hash === head) throw new Error('Already at this commit.');
    if (mode === 'mixed' && changes.some(c => c.staged)) throw new Error('Mixed reset would discard the existing staging selection. Unstage or stash first.');
    if (mode === 'hard' || action === 'revert') {
      if (changes.some(c => c.kind !== 'untracked')) throw new Error('Commit or stash tracked changes before this operation.');
      // Git can replace ignored files, including directories that become files.
      const others = (await this.run(['ls-files', '--others', '-z'])).split('\0').filter(Boolean);
      if (others.length) {
        const affected = action === 'revert'
          ? ['diff-tree', '--root', '-m', '--no-commit-id', '-r', '--no-renames', '--name-only', '-z', hash, '--']
          : ['diff', '--no-renames', '--name-only', '-z', head, hash, '--'];
        const names = new Set((await this.run(affected)).split('\0').filter(Boolean).map(p => p.normalize().toLowerCase()));
        const prefixes = (p: string) => p.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/'));
        const parents = new Set([...names].flatMap(p => prefixes(p).slice(0, -1)));
        for (const other of others) {
          const file = other.normalize().toLowerCase();
          if (parents.has(file) || prefixes(file).some(p => names.has(p))) throw new Error('Back up this untracked or ignored path first: ' + other);
        }
      }
    }
    return raw;
  }

  async prepare(request: HistoryRequest, mode?: ResetMode) {
    const status = await this.state(request, mode);
    const { head, hash, action, branch, paths = [] } = request;
    const [id, parentLine, ...body] = (await this.run(['show', '-s', '--no-show-signature', '--format=%H%n%P%n%B', hash, '--'])).trimEnd().split('\n');
    if (id !== hash) throw new Error('Select an existing commit.');
    const parents = parentLine?.split(' ').filter(Boolean) || [];
    if (action === 'undo' && !parents.length) throw new Error('The first commit has no parent. Undo needs a previous commit.');
    const target = action === 'undo' ? parents[0]! : hash;
    const rewrite = action !== 'revert';
    const remotes = rewrite ? (await this.run(['branch', '-r', '--contains', head, '--format=%(refname:short)'])).trim() : '';
    const files = action === 'amend' && paths.length
      ? await this.client.captureCommitReview(paths, { branch, head }) : undefined;
    const counts = action === 'reset' || action === 'undo'
      ? (await this.run(['rev-list', '--left-right', '--count', head + '...' + target])).trim().split(/\s+/) : [];
    const stat = action === 'amend' ? paths.join('\n') || 'Message only'
      : (await this.run(action === 'revert'
        ? ['show', '--format=', '--stat', '--stat-count=8', '--first-parent', hash, '--']
        : ['diff', '--stat', '--stat-count=8', head, target, '--'])).trim();
    return { request, mode, status, target, parents, body: body.join('\n'), remotes, files, counts, stat };
  }

  async execute(plan: HistoryPlan, message = '', mainline?: number) {
    const { request, mode, target, parents, files } = plan;
    const { head, action, branch, paths = [] } = request;
    if (await this.state(request, mode) !== plan.status) throw new Error('File status changed. Review the action again.');
    if (action === 'amend') {
      if (!message.trim()) throw new Error('Enter a commit message.');
      if (paths.length) {
        if (!files) throw new Error('Review the selected files before amending.');
        await this.client.commit(message, paths, { branch, head, review: files, amend: true });
      } else {
        await this.run(['commit', '--amend', '--only', '-m', message.trim()]);
      }
    } else if (action === 'revert') {
      if (parents.length > 1 && (!Number.isInteger(mainline) || !parents[mainline! - 1])) throw new Error('Select the mainline parent.');
      await this.run(['revert', '--no-edit', ...(parents.length > 1 ? ['-m', String(mainline)] : []), target]);
    } else {
      await this.run(['reset', action === 'undo' ? '--soft' : '--' + mode, target, '--']);
    }
  }
}
export type HistoryPlan = Awaited<ReturnType<HistoryActions['prepare']>>;

import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import type { GitClient } from './GitClient';
import { parsePorcelainV2 } from './statusParser';

type Run = (args: string[], options?: { env?: NodeJS.ProcessEnv; input?: string; signal?: AbortSignal }, limit?: number) => Promise<string>;
export interface FileRevision {
  hash: string; author: string; date: string; subject: string; status: string; path: string; previous?: string;
}
export interface BlameRow {
  line: number; original: number; hash: string; author: string; email: string; date: number; subject: string; content: string;
}
export interface HunkPlan {
  path: string; head: string; branch: string; staged: boolean; header: string; hunks: string[]; token: string;
}
const id = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

function parseHistory(output: string): FileRevision[] {
  const fields = output.split('\0'), entries: FileRevision[] = [];
  let i = 0;
  while (i < fields.length) {
    const hash = fields[i++]!;
    if (!hash) continue;
    if (!id.test(hash)) throw new Error('Unexpected Git file history. Refresh the file.');
    const author = fields[i++]!, date = fields[i++]!, subject = fields[i++]!;
    const status = fields[i++]?.trim() || '';
    if (!status) continue;
    const previous = /^[RC]/.test(status) ? fields[i++] : undefined;
    const file = fields[i++];
    if (!file) throw new Error('Missing revision path.');
    entries.push({ hash, author, date, subject, status: status[0]!, path: file, previous });
  }
  return entries;
}

function parseBlame(data: string): BlameRow[] {
  const rows: BlameRow[] = [];
  let row: BlameRow | undefined;
  for (const line of data.split('\n')) {
    if (!row) {
      if (!line) continue;
      const [hash, original, number] = line.split(' ');
      if (!hash || !id.test(hash) || !Number(number)) throw new Error('Unexpected Git blame data.');
      row = { hash, original: Number(original), line: Number(number), author: '', email: '', date: 0, subject: '', content: '' };
    } else if (line.startsWith('author ')) row.author = line.slice(7);
    else if (line.startsWith('author-time ')) row.date = Number(line.slice(12));
    else if (line.startsWith('author-mail ')) row.email = line.slice(12);
    else if (line.startsWith('summary ')) row.subject = line.slice(8);
    else if (line.startsWith('\t')) {
      row.content = line.slice(1).replace(/\r$/, '');
      rows.push(row);
      row = undefined;
    }
  }
  return rows;
}

export class FileTools {
  constructor(private client: GitClient, private run: Run) {}

  async history(file: string, limit = 80, signal?: AbortSignal) {
    const change = (await this.client.workingTreeChanges()).find(item => item.path === file);
    const tracked = change?.originalPath || file;
    const head = (await this.run(['rev-parse', '--verify', 'HEAD'])).trim();
    const raw = await this.run(['log', '--date-order', '--follow', '-M', '--no-show-signature', '--name-status', '-z',
      '--format=%x00%H%x00%an%x00%cI%x00%s', '-n', String(limit + 1), head, '--', ':(literal)' + tracked], { signal });
    const items = parseHistory(raw);
    return { head, items: items.slice(0, limit), more: items.length > limit, next: items[limit] };
  }

  async blame(file: string, signal?: AbortSignal) {
    const data = await this.run(['blame', '--line-porcelain', '-M', '--', file], { signal }, 64 * 1024 * 1024);
    if (data.includes('\0')) throw new Error('Blame is available for text files only.');
    return parseBlame(data);
  }

  async reviewHunks(file: string): Promise<HunkPlan> {
    if (await this.client.workflows.operationState()) throw new Error('Finish the current Git operation before committing hunks.');
    const status = parsePorcelainV2(await this.run(['--literal-pathspecs', 'status', '--porcelain=v2', '-z', '--branch', '--no-ahead-behind', '--', file]));
    const change = status.changes.find(item => item.path === file);
    if (!status.headOid || status.branch === '(detached)') throw new Error('Check out a local branch with a commit first.');
    if (!change || change.originalPath || change.kind !== 'modified' || !['M', '.'].includes(change.indexStatus)) {
      throw new Error('Choose a modified, tracked text file. Use whole-file commit for additions, deletions or renames.');
    }
    const staged = change.indexStatus === 'M';
    const diff = await this.run(['--literal-pathspecs', 'diff', ...(staged ? ['--cached'] : []),
      '--no-color', '--no-ext-diff', '--no-textconv', '--full-index', '--no-renames', '--no-relative',
      '--src-prefix=a/', '--dst-prefix=b/', '--unified=3', status.headOid, '--', file]);
    const [header, ...hunks] = diff.split(/(?=^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@)/m);
    if (!header || !hunks.length || diff.includes('\uFFFD') || !/^index [a-f0-9]+\.\.[a-f0-9]+ 100(644|755)$/m.test(header)) {
      throw new Error('Choose a UTF-8 text change without a file mode change. Binary files require whole-file commit.');
    }
    const token = createHash('sha256').update(JSON.stringify([this.client.workspaceRoot, file, status.branch, status.headOid, staged, diff])).digest('hex');
    return { path: file, head: status.headOid, branch: status.branch, staged, header, hunks, token };
  }

  async commitHunks(review: HunkPlan, indexes: number[], message: string, check = () => {}) {
    if (!Array.isArray(indexes) || !indexes.length || indexes.some(i => !Number.isInteger(i) || !review.hunks[i])) throw new Error('Select valid hunks.');
    if (!message.trim()) throw new Error('Enter a commit message.');
    const plan = await this.reviewHunks(review.path);
    if (plan.token !== review.token) throw new Error('File or HEAD changed. Refresh and review the hunks again.');
    const chosen = new Set(indexes);
    // Git searches near the destination line. Account for skipped insertions and
    // deletions so identical nearby blocks cannot attract a later selected hunk.
    let omitted = 0;
    let input = plan.header;
    for (const [i, hunk] of plan.hunks.entries()) {
      const range = /^(@@ -\d+(?:,(\d+))? \+)(\d+)(?:,(\d+))? @@/.exec(hunk);
      if (!range) throw new Error('Invalid hunk header.');
      if (!chosen.has(i)) {
        omitted += Number(range[4] ?? 1) - Number(range[2] ?? 1);
      } else {
        const prefix = range[1]!;
        input += prefix + (Number(range[3]) - omitted) + hunk.slice(prefix.length + range[3]!.length);
      }
    }
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kivo-hunks-'));
    const env = { GIT_INDEX_FILE: path.join(dir, 'index') };
    try {
      await this.run(['read-tree', plan.head], { env });
      await this.run(['apply', '--cached', '--whitespace=nowarn', '-'], { env, input });
      const paths = await this.run(['diff', '--cached', '--name-only', '-z', plan.head, '--'], { env });
      if (paths !== plan.path + '\0') throw new Error('The patch must change exactly the reviewed file.');
      const selectedTree = (await this.run(['write-tree'], { env })).trim();
      if ((await this.reviewHunks(plan.path)).token !== plan.token) throw new Error('File or HEAD changed. Review again.');
      check();
      await this.run(['commit', '-m', message.trim()], { env });
      // With staged hunks, the real index already includes the committed subset.
      // With unstaged hunks, advance just that file, leaving the working copy alone.
      try {
        const [hash, parent, tree] = (await this.run(['show', '-s', '--no-show-signature', '--format=%H %P %T', 'HEAD'])).trim().split(' ');
        if (!hash || parent !== plan.head || tree !== selectedTree) throw new Error('A hook or another Git operation changed the result.');
        if (!plan.staged) {
          const pending = await this.run(['--literal-pathspecs', 'diff', '--cached', '--name-only', '-z', plan.head, '--', plan.path]);
          if (pending) throw new Error('Staging changed during the commit.');
          await this.run(['apply', '--cached', '--whitespace=nowarn', '-'], { input });
        }
        return hash;
      } catch {
        throw new Error('The commit was created. Review HEAD and staging before continuing. Do not repeat the commit.');
      }
    } finally { await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
  }
}

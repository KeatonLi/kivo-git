import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import type { GitClient } from './git/GitClient';
import type { FileRevision, HunkPlan } from './git/FileTools';

export type FileMode = 'timeline' | 'blame' | 'hunks';
interface Actions {
  check(saved: boolean): void;
  revision(file: string, query: string): vscode.Uri;
  show(hash: string): Promise<void>;
  commit(run: () => Promise<string>): Promise<boolean>;
}

export function openFilePanel(extension: vscode.Uri, client: GitClient, file: string, uri: vscode.Uri,
  initial: FileMode, draft: string, actions: Actions) {
  const media = vscode.Uri.joinPath(extension, 'media');
  const active = vscode.window.activeTextEditor;
  const line = active?.document.uri.fsPath === uri.fsPath ? active.selection.active.line + 1 : 1;
  const panel = vscode.window.createWebviewPanel('ideaGit.file', 'Git · ' + path.basename(file), vscode.ViewColumn.Active,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media] });
  const web = panel.webview;
  const asset = (name: string) => web.asWebviewUri(vscode.Uri.joinPath(media, 'file-panel.' + name));
  const nonce = randomBytes(16).toString('hex');
  const controller = new AbortController();
  const { signal } = controller;
  panel.onDidDispose(() => controller.abort());
  let history: Awaited<ReturnType<typeof client.files.history>> | undefined;
  let hashes = new Set<string>();
  let plan: HunkPlan | undefined;
  let busy = false;
  const revision = (item?: FileRevision) => actions.revision(item?.path ?? file,
    !item || item.status === 'D' ? 'empty=1' : 'commit=' + item.hash);
  const send = (data: object) => { if (!signal.aborted) void web.postMessage(data); };
  web.onDidReceiveMessage(async m => {
    if (busy || signal.aborted || !m) return;
    busy = true;
    try {
      actions.check(false);
      if (m.type === 'ready' || m.type === 'load') {
        const mode = m.type === 'ready' ? initial : m.mode;
        send({ type: 'loading', mode, file, draft: m.type === 'ready' ? draft : undefined });
        plan = undefined;
        hashes.clear();
        if (mode === 'timeline') {
          const prior = m.more ? history : undefined;
          history = await client.files.history(file, (prior?.items.length ?? 0) + 80, signal);
          hashes = new Set(history.items.map(item => item.hash));
          send({ type: mode, items: history.items, more: history.more, append: prior?.head === history.head });
        } else if (mode === 'blame') {
          actions.check(true);
          const rows = await client.files.blame(file, signal);
          hashes = new Set(rows.map(row => row.hash).filter(hash => !/^0+$/.test(hash)));
          send({ type: mode, rows, line });
        } else if (mode === 'hunks') {
          actions.check(true);
          plan = await client.files.reviewHunks(file);
          send({ type: mode, hunks: plan.hunks, staged: plan.staged, branch: plan.branch });
        }
      } else if (m.type === 'show' && hashes.has(m.hash)) {
        await actions.show(m.hash);
      } else if (m.type === 'copy' && hashes.has(m.hash)) {
        await vscode.env.clipboard.writeText(m.hash);
      } else if (m.type === 'submit' && plan && typeof m.message === 'string') {
        const review = plan;
        const ids = Array.isArray(m.ids) ? [...new Set<number>(m.ids)] : [];
        if (!ids.length || ids.some(i => !Number.isInteger(i) || !review.hunks[i]) || !m.message.trim()) return;
        const check = () => {
          if (signal.aborted) throw new Error('Review closed.');
          actions.check(true);
        };
        check();
        const ok = await vscode.window.showWarningMessage('Commit selected hunks to ' + review.branch + '?',
          { modal: true, detail: [file, ids.length + ' of ' + review.hunks.length + (review.staged ? ' staged hunks' : ' working hunks'), m.message.trim()].join('\n') }, 'Commit');
        if (ok !== 'Commit') return;
        check();
        let failure: unknown;
        const success = await actions.commit(async () => {
          try { return await client.files.commitHunks(review, ids, m.message, check); }
          catch (error) { failure = error; throw error; }
        });
        plan = undefined;
        if (!success) throw failure ?? new Error('Check Git status and refresh the review.');
        send({ type: 'done' });
      } else if (history && Number.isInteger(m.index)) {
        const item = history.items[m.index];
        if (!item || item.hash !== m.hash) return;
        if (m.type === 'open' && item.status !== 'D') {
          await vscode.window.showTextDocument(revision(item), { preview: false });
        } else if (m.type === 'diff') {
          const other = m.from ? history.items.find(r => r.hash === m.from) :
            item.status === 'A' ? undefined : history.items[m.index + 1] ?? history.next;
          if (m.from && !other) return;
          const left = m.working ? revision(item) : revision(other);
          const right = m.working ? uri : revision(item);
          const label = (r?: FileRevision) => r ? r.hash.slice(0, 8) : 'Empty';
          await vscode.commands.executeCommand('vscode.diff', left, right,
            path.basename(file) + ' · ' + (m.working ? label(item) + ' ↔ Working Tree' : label(other) + ' ↔ ' + label(item)), { preview: false });
        }
      }
    } catch (e) {
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      busy = false;
      send({ type: 'idle' });
    }
  });
  web.html = `<!DOCTYPE html><html><head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource}; script-src 'nonce-${nonce}'">
    <link rel="stylesheet" href="${asset('css')}"></head><body>
    <header></header><main></main><script nonce="${nonce}" src="${asset('js')}"></script></body></html>`;
}

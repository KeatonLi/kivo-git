const assert = require('node:assert/strict');
const vscode = require('vscode');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const path = require('node:path');

exports.run = async function run() {
  const extension = vscode.extensions.getExtension('KeatonLi.kivo-git');
  assert.ok(extension, 'Kivo Git must be discoverable by the Extension Development Host.');
  await extension.activate();

  const commands = await vscode.commands.getCommands(true);
  for (const command of [
    'ideaGit.focus',
    'ideaGit.showChanges',
    'ideaGit.showLog',
    'ideaGit.switchWorktree',
    'ideaGit.previousWorktree',
    'ideaGit.openResourceDiff',
    'ideaGit.showFileHistory',
    'ideaGit.showSupportDiagnostics',
    'ideaGit.showLineBlame',
    'ideaGit.revealBlameCommit',
    'ideaGit.toggleInlineBlame',
    'ideaGit.moveResourceToChangelist',
    'ideaGit.showResourceInChanges',
    'ideaGit.changes.focus',
    'ideaGit.history.focus'
  ]) {
    assert.ok(commands.includes(command), `Expected command ${command} to be registered.`);
  }

  // These are the actual user entry points. A rejected promise here catches a
  // malformed contribution ID or a provider that did not activate correctly.
  await vscode.commands.executeCommand('ideaGit.showChanges');
  await vscode.commands.executeCommand('ideaGit.showLog');
  const before = vscode.workspace.getConfiguration('ideaGit').get('inlineBlame.enabled');
  await vscode.commands.executeCommand('ideaGit.toggleInlineBlame');
  assert.equal(vscode.workspace.getConfiguration('ideaGit').get('inlineBlame.enabled'), !before);
  await vscode.commands.executeCommand('ideaGit.toggleInlineBlame');
  assert.equal(vscode.workspace.getConfiguration('ideaGit').get('inlineBlame.enabled'), before);
  // Exercise the same built-in Merge Editor entry point used by Kivo against
  // a real unmerged index, rather than only asserting command registration.
  const root = await fs.mkdtemp(path.join(vscode.workspace.workspaceFolders[0].uri.fsPath, 'merge-editor-'));
  const exec = promisify(execFile);
  const git = (...args) => exec('git', args, { cwd: root });
  try {
    await git('init', '-b', 'main');
    await git('config', 'user.name', 'Kivo Test'); await git('config', 'user.email', 'kivo@example.test');
    const file = path.join(root, 'conflicted.txt');
    await fs.writeFile(file, 'base\n'); await git('add', '.'); await git('commit', '-m', 'initial');
    await git('switch', '-c', 'feature'); await fs.writeFile(file, 'feature\n'); await git('commit', '-am', 'feature');
    await git('switch', 'main'); await fs.writeFile(file, 'main\n'); await git('commit', '-am', 'main');
    await assert.rejects(git('merge', 'feature'));
    const builtinGit = vscode.extensions.getExtension('vscode.git');
    assert.ok(builtinGit, 'The built-in Git extension should be available.');
    await builtinGit.activate();
    const repository = await builtinGit.exports.getAPI(1).openRepository(vscode.Uri.file(root));
    assert.ok(repository, 'Git must recognize the conflicted repository.');
    await repository.status();
    await vscode.commands.executeCommand('git.openMergeEditor', vscode.Uri.file(file));
    assert.ok(vscode.window.tabGroups.all.some(group => group.tabs.some(tab => tab.input instanceof vscode.TabInputTextMerge && tab.input.result.fsPath === file)), 'The native Merge Editor should open for the conflicted file.');
  } finally {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    // VS Code's Git extension can still have a status subprocess in this folder.
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  await verifyNativeDiffPreview();
  console.log('Kivo Git Extension Host smoke tests passed.');
};


async function verifyNativeDiffPreview() {
  // This verifies the actual VS Code tab behavior behind the History preview
  // options. The Webview suite separately drives the clicks and keystrokes.
  const root = await fs.mkdtemp(path.join(vscode.workspace.workspaceFolders[0].uri.fsPath, 'history-preview-'));
  const open = async (name, preview) => {
    const before = path.join(root, name + '-before.txt');
    const after = path.join(root, name + '-after.txt');
    await Promise.all([fs.writeFile(before, 'before\n'), fs.writeFile(after, 'after\n')]);
    await vscode.commands.executeCommand('vscode.diff', vscode.Uri.file(before), vscode.Uri.file(after), name, {
      preview, preserveFocus: preview
    });
  };
  const tabs = () => vscode.window.tabGroups.all.flatMap(group => group.tabs)
    .filter(tab => tab.input instanceof vscode.TabInputTextDiff &&
      path.dirname(tab.input.modified.fsPath) === root)
    .map(tab => ({ name: path.basename(tab.input.modified.fsPath), preview: tab.isPreview }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const waitForTabs = async (expected, message) => {
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && JSON.stringify(tabs()) !== JSON.stringify(expected)) {
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    assert.deepEqual(tabs(), expected, message);
  };

  try {
    const configuration = vscode.workspace.getConfiguration('workbench.editor');
    await configuration.update('enablePreview', true, vscode.ConfigurationTarget.Global);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await open('file-01', true);
    await waitForTabs([{ name: 'file-01-after.txt', preview: true }], 'Native Diff should open as a preview.');
    await open('file-01', false);
    await waitForTabs([{ name: 'file-01-after.txt', preview: false }], 'Explicit pin must promote the preview, not create a duplicate.');
    for (const number of ['02', '03', '04']) {
      await open('file-' + number, true);
      await waitForTabs([
        { name: 'file-01-after.txt', preview: false },
        { name: 'file-' + number + '-after.txt', preview: true }
      ], 'Only the unpinned native Diff may be replaced.');
    }
  } finally {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

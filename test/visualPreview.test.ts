import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();

describe('visual parity fixture', () => {
  it('executes the production webview assets in both screenshot surfaces', async () => {
    const fixture = await readFile(path.join(root, 'test', 'visual-preview.html'), 'utf8');
    expect(fixture).toContain('/media/main.css');
    expect(fixture).toContain('/media/graph-layout.js');
    expect(fixture).toContain('/media/main.js');
    expect(fixture).toContain("get('surface') === 'changes' ? 'changes' : 'history'");
    expect(fixture).toContain("message.type === 'commitDetails' || message.type === 'pushCommitDetails'");
    expect(fixture).toContain('type: message.type');
  });

  it('exercises the same content policy as the VS Code Webview', async () => {
    const host = await readFile(path.join(root, 'src', 'IdeaGitViewProvider.ts'), 'utf8');
    const fixture = await readFile(path.join(root, 'test', 'visual-preview.html'), 'utf8');
    const policy = (html: string) => html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
    const expected = policy(host)?.replaceAll('${webview.cspSource}', "'self'").replaceAll('${nonce}', 'KivoTest');
    expect(expected).toBeTruthy();
    expect(policy(fixture)).toBe(expected);
  });

  it('provides empty-list state and records messages for browser E2E assertions', async () => {
    const fixture = await readFile(path.join(root, 'test', 'visual-preview.html'), 'utf8');
    expect(fixture).toContain("get('state') === 'empty'");
    expect(fixture).toContain('window.__vscodeMessages = []');
    expect(fixture).toContain('window.__vscodeMessages.push(message)');
  });
});

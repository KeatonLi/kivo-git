import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const selected = page => page.locator('[data-commit][aria-selected="true"]');
const hashAt = (page, index) => page.locator('[data-commit]').nth(index).getAttribute('data-commit');
const row = (page, hash) => page.locator(`[data-commit="${hash}"]`);
async function capture(page, name) {
  if (!process.env.KIVO_CAPTURE_DIR) return;
  await mkdir(process.env.KIVO_CAPTURE_DIR, { recursive: true });
  await page.screenshot({ path: path.join(process.env.KIVO_CAPTURE_DIR, name), animations: 'disabled' });
}

export async function verifyHistorySelection(page, openSurface) {
  const original = page.viewportSize(), failures = [];
  page.setDefaultTimeout(8000);
  const cases = [
    ['current checkout stays pinned while searching and viewing another branch', async () => {
      await openSurface('surface=history');
      const checkout = await page.locator('.log-current-branch [data-log-branch]').getAttribute('data-log-branch');
      await page.locator('#log-branch-search').fill('master');
      assert.equal(await page.locator(`.log-current-branch [data-log-branch="${checkout}"]`).count(), 1);
      assert.equal(await page.locator(`[data-log-branch="${checkout}"]`).count(), 1);
      const pin = await page.locator('.log-current-branch').boundingBox(), search = await page.locator('#log-branch-search').boundingBox();
      assert.ok(pin.y + pin.height <= search.y, 'Actual checkout must be above the branch search.');
      await page.locator('.log-branch-tree [data-log-branch="master"]').click({ button: 'right' });
      assert.equal(await page.locator('.log-current-branch [data-log-branch]').getAttribute('data-log-branch'), checkout);
      assert.equal(await page.evaluate(() => window.__vscodeMessages.filter(message => message.type === 'checkout').length), 0);
      await page.locator('[data-branch-context-action="filter"]').click();
      assert.ok(await page.evaluate(() => window.__vscodeMessages.some(message => message.type === 'setHistoryRef' && message.branch === 'master')));
      assert.equal(await page.locator('.log-current-branch [data-log-branch]').getAttribute('data-log-branch'), checkout);
      await capture(page, '25-current-checkout-pinned.png');
      await page.locator('#log-branch-search').fill('no-such-branch');
      assert.equal(await page.locator('.log-current-branch [data-log-branch]').getAttribute('data-log-branch'), checkout);
    }],
    ['a single commit can start native worktree creation without changing checkout', async () => {
      await openSurface('surface=history');
      const hash = await hashAt(page, 2);
      const worktreeAction = page.getByRole('menuitem', { name: 'New Branch in Worktree…', exact: true });
      await row(page, hash).click({ button: 'right' });
      assert.equal(await selected(page).count(), 1);
      assert.equal(await selected(page).getAttribute('data-commit'), hash);
      assert.equal(await page.getByRole('menuitem', { name: 'New Branch from Commit…', exact: true }).isEnabled(), true);
      assert.equal(await worktreeAction.isEnabled(), true);
      assert.equal(await page.evaluate(() => window.__vscodeMessages.some(message => message.type === 'createWorktree')), false);
      await worktreeAction.click();
      const { root, messages } = await page.evaluate(() => ({
        root: fixture.root,
        messages: window.__vscodeMessages.filter(message => ['createWorktree', 'createBranch', 'checkout', 'checkoutRevision'].includes(message.type))
      }));
      assert.deepEqual(messages, [{ type: 'createWorktree', root, startPoint: hash }]);
      assert.equal(await page.locator('[data-commit-context], .workflow-dialog').count(), 0);
      assert.equal(await selected(page).getAttribute('data-commit'), hash);

      await page.evaluate(() => emit({ type: 'operation', root: fixture.root, phase: 'loading', message: 'Git operation in progress' }));
      await row(page, hash).focus();
      await page.keyboard.press('Shift+F10');
      assert.equal(await worktreeAction.isDisabled(), true);
    }],
    ['Ctrl/Cmd selection, ranges and context menus preserve the selected batch', async () => {
      for (const modifier of ['Control', 'Meta']) {
        await openSurface('surface=history');
        const hashes = await page.locator('[data-commit]').evaluateAll(rows => rows.slice(0, 4).map(row => row.dataset.commit));
        await row(page, hashes[0]).click();
        await row(page, hashes[2]).click({ modifiers: [modifier] });
        assert.equal(await selected(page).count(), 2);
        await row(page, hashes[0]).click({ modifiers: [modifier] });
        assert.equal(await selected(page).count(), 1);
        await row(page, hashes[0]).click();
        await row(page, hashes[3]).click({ modifiers: ['Shift'] });
        assert.equal(await selected(page).count(), 4);
        await row(page, hashes[1]).click({ button: 'right' });
        assert.equal(await selected(page).count(), 4, 'Right-clicking a selected row must preserve the whole selection.');
        assert.match(await page.locator('[data-commit-context-action="cherry-pick"]').textContent(), /4 Commits/);
        assert.equal(await page.locator('[data-commit-context-action="worktree"]').count(), 0, 'Worktree creation is only offered for one commit.');
        await capture(page, '26-history-multi-select.png');
        await page.keyboard.press('Escape');
        assert.equal(await page.evaluate(() => document.activeElement?.dataset.commit), hashes[1], 'Closing the menu must restore its row before the next keyboard action.');
        await row(page, hashes[0]).focus();
        await page.keyboard.press('Shift+ArrowDown');
        assert.equal(await selected(page).count(), 2);
        await page.keyboard.press('Shift+ArrowDown');
        assert.equal(await selected(page).count(), 3);
        await page.keyboard.press('Shift+F10');
        assert.equal(await selected(page).count(), 3);
        await page.locator('[data-commit-context-action="cherry-pick"]').click();
        await page.waitForSelector('.cherry-pick-commits li');
        assert.equal(await page.locator('.cherry-pick-commits li').count(), 3);
        assert.deepEqual(await page.locator('.cherry-pick-commits li code').evaluateAll(items => items.map(item => item.title)), hashes.slice(0, 3).reverse());
        const request = await page.evaluate(() => window.__vscodeMessages.filter(message => message.type === 'workflowRequest').at(-1));
        assert.deepEqual(request.hashes, hashes.slice(0, 3));
        await capture(page, '27-cherry-pick-preview.png');
        await page.locator('.workflow-dialog [data-action="close-workflow"]').last().click();
        await page.waitForFunction(() => document.activeElement?.matches('[data-commit]'));
        assert.equal(await selected(page).count(), 3);
        assert.equal(await page.evaluate(() => window.__vscodeMessages.filter(message => message.type === 'cherryPick').length), 0, 'Cancel must not execute Git.');
      }
    }],
    ['two graph commits open a pinned, swappable, read-only comparison and return to the same selection', async () => {
      await page.setViewportSize({ width: 1100, height: 550 });
      await openSurface('surface=history');
      await page.evaluate(() => {
        const oid = index => (index + 10000).toString(16).padStart(40, '0');
        const sample = fixture.commits[1];
        fixture.commits = Array.from({ length: 40 }, (_, index) => ({ ...sample, hash: oid(index), shortHash: oid(index).slice(-7),
          subject: `Comparable commit ${index}`, parents: index < 39 ? [oid(index + 1)] : [], refs: [] }));
        fixture.headOid = fixture.commits[0].hash;
        fixture.commitsHasMore = false;
        emit({ type: 'snapshot', payload: fixture });
      });
      const graph = page.locator('[data-graph-list][aria-setsize="40"]');
      await graph.waitFor();
      const position = await graph.evaluate(list => {
        list.scrollTop = 310;
        const before = list.scrollTop;
        // Force an unrelated host update before Chromium dispatches its scroll event.
        emit({ type: 'syncStatus', phase: 'idle' });
        return { before, after: list.scrollTop };
      });
      assert.ok(position.before > 0, 'The graph can scroll before opening comparison.');
      assert.equal(position.after, position.before, 'A host update before the scroll event must not rewind the graph.');
      const eligible = await page.waitForFunction(() => {
        const bounds = document.querySelector('[data-graph-list]').getBoundingClientRect();
        const visible = [...document.querySelectorAll('[data-commit]')].filter(item => {
          const row = item.getBoundingClientRect();
          return row.top >= bounds.top && row.bottom <= bounds.bottom;
        }).slice(1, 3).map(item => item.dataset.commit);
        return visible.length === 2 ? visible : false;
      });
      const [first, second] = await eligible.jsonValue();
      await eligible.dispose();
      await row(page, first).click();
      await row(page, second).click({ modifiers: ['Control'] });
      const compare = page.getByRole('menuitem', { name: 'Compare Commits…' });
      const readTop = () => page.locator('[data-graph-list]').evaluate(list => list.scrollTop);
      await page.keyboard.press('Shift+F10');
      const scrollTop = await readTop();
      assert.equal(scrollTop, position.before, 'Selecting commits and opening the menu preserves the scroll position.');
      await compare.click();
      const dialog = page.getByRole('dialog', { name: 'Compare commits' });
      const ids = () => dialog.locator('.commit-comparison-endpoint code').evaluateAll(items => items.map(item => item.title));
      const route = dialog.locator('.commit-comparison-route');
      await route.waitFor();
      assert.deepEqual(await ids(), [second, first]);
      await page.evaluate(() => emit({ type: 'snapshot', payload: { ...fixture, headOid: 'd'.repeat(40) } }));
      assert.deepEqual(await ids(), [second, first], 'Refreshing HEAD cannot replace either pinned commit.');

      const rows = dialog.locator('[data-workflow-file]');
      assert.equal(await rows.count(), 204, 'The binary entry is visible without a misleading text diff.');
      assert.equal(await dialog.getByText('Binary • No text diff').count(), 1);
      assert.equal(await rows.filter({ hasText: 'File0.tsx' }).getAttribute('tabindex'), '0');
      await rows.first().focus();
      await page.keyboard.press('End');
      assert.equal(await page.evaluate(() => document.activeElement?.dataset.workflowFile), 'src/shared/File204.tsx');
      await page.keyboard.press('Enter');
      const diff = await page.evaluate(() => window.__vscodeMessages.filter(message => message.type === 'openWorkflowDiff').at(-1));
      assert.equal(diff.path, 'src/shared/File204.tsx');
      assert.equal(await dialog.count(), 1);
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.dataset.action), 'swap-compared-commits');
      await page.keyboard.press('Enter');
      await route.waitFor();
      assert.deepEqual(await ids(), [first, second]);
      const requests = await page.evaluate(() => window.__vscodeMessages.filter(message => message.type === 'workflowRequest' && message.kind === 'compareCommits'));
      assert.deepEqual(requests.map(request => request.hashes), [[second, first], [first, second]]);
      assert.notEqual(requests[0].requestId, requests[1].requestId);
      await page.evaluate(request => emit({ ...request, payload: null, type: 'workflowResult' }), requests[0]);
      assert.deepEqual(await ids(), [first, second], 'A replaced request cannot overwrite the swapped view.');
      await page.keyboard.press('Escape');
      await page.waitForFunction(hash => document.activeElement?.dataset.commit === hash, second);
      assert.equal(await selected(page).count(), 2);
      assert.ok(Math.abs(await readTop() - scrollTop) <= 1, 'Returning to the graph preserves its reading position.');

      await page.locator('[data-action="compare-selected-commits"]').click();
      await route.waitFor();
      await page.evaluate(() => emit({ type: 'snapshot', payload: { ...fixture, root: '/workspace/another-repo' } }));
      assert.equal(await dialog.count(), 0, 'The pinned pair is scoped to its originating repository.');
      const mutations = await page.evaluate(() => window.__vscodeMessages.filter(message => ['checkout', 'checkoutRevision', 'cherryPick', 'commit', 'commitAndPush', 'stashCreate', 'stashApply'].includes(message.type)));
      assert.deepEqual(mutations, []);
    }],
    ['right-button dragging selects a range and offers batch cherry-pick on release', async () => {
      await openSurface('surface=history');
      await page.setViewportSize({ width: 1280, height: 720 });
      const first = await page.locator('[data-commit]').nth(0).boundingBox(), fourth = await page.locator('[data-commit]').nth(3).boundingBox();
      await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(fourth.x + fourth.width / 2, fourth.y + fourth.height / 2, { steps: 8 });
      await page.mouse.up({ button: 'right' });
      assert.equal(await selected(page).count(), 4);
      assert.equal(await page.locator('[data-commit-context-action="cherry-pick"]').isEnabled(), true);
      await page.locator('[data-commit-context-action="cherry-pick"]').click();
      await page.waitForSelector('[data-action="confirm-cherry-pick"]');
      const request = await page.evaluate(() => window.__vscodeMessages.filter(message => message.type === 'workflowRequest').at(-1));
      await page.locator('[data-action="confirm-cherry-pick"]').click();
      const confirmed = await page.evaluate(() => window.__vscodeMessages.filter(message => message.type === 'cherryPick'));
      assert.deepEqual(confirmed, [{ type: 'cherryPick', root: request.root, requestId: request.requestId }], 'Confirm executes only the reviewed host session.');
      assert.equal(await page.locator('.workflow-dialog').count(), 0);
    }],
    ['merge selection and stale checkout previews explain why cherry-pick cannot run', async () => {
      await openSurface('surface=history');
      await page.locator('[data-commit]').nth(4).click({ button: 'right' });
      assert.equal(await page.locator('[data-commit-context-action="cherry-pick"]').isDisabled(), true);
      assert.match(await page.locator('[data-commit-context-action="cherry-pick"]').getAttribute('title'), /mainline parent/);
      await page.keyboard.press('Escape');
      await page.locator('[data-commit]').nth(1).click({ button: 'right' });
      await page.locator('[data-commit-context-action="cherry-pick"]').click();
      await page.waitForSelector('[data-action="confirm-cherry-pick"]');
      await page.evaluate(() => emit({ type: 'snapshot', payload: { ...fixture, headOid: 'a'.repeat(40) } }));
      assert.equal(await page.locator('[data-action="confirm-cherry-pick"]').isDisabled(), true);
      assert.match(await page.locator('.workflow-dialog [role="alert"]').textContent(), /branch changed/);
      await page.evaluate(() => emit({ type: 'snapshot', payload: { ...fixture, root: '/workspace/another-repo' } }));
      assert.equal(await page.locator('.workflow-dialog').count(), 0, 'Switching repositories must close the old preview.');
    }],
    ['a different commit starts at the top of its details without rewinding the same commit', async () => {
      await openSurface('surface=history');
      // Let the fixture's automatic HEAD details settle, then leave that row
      // so the synthetic HEAD below always receives a fresh details request.
      await page.locator('[data-commit-file]').first().waitFor();
      await page.locator('[data-commit]').nth(2).click();
      const hashes = await page.evaluate(() => {
        for (const [index, commit] of fixture.commits.slice(0, 2).entries()) {
          // Keep metadata scrollable even before changed files arrive.
          commit.subject = `Commit ${index + 1}: ${'Long commit metadata '.repeat(60)}`;
          commit.paths = [`file-${index}.txt`];
        }
        emit({ type: 'snapshot', payload: fixture });
        return fixture.commits.slice(0, 2).map(commit => commit.hash);
      });
      const metadata = page.locator('#kivo-log-details .commit-metadata');
      const readTop = () => metadata.evaluate(panel => panel.scrollTop);
      await row(page, hashes[0]).click();
      await page.locator('[data-commit-file="file-0.txt"]').waitFor();
      await metadata.evaluate(panel => { panel.scrollTop = 235; });
      const before = await readTop();
      assert.ok(before > 150, 'The first commit metadata scrolls.');
      await page.evaluate(() => emit({ type: 'snapshot', payload: { ...fixture, ahead: 4 } }));
      assert.equal(await readTop(), before, 'Refreshing the same commit keeps its reading position.');

      await row(page, hashes[1]).click();
      await page.locator('[data-commit-file="file-1.txt"]').waitFor();
      assert.equal(await readTop(), 0, 'A different commit shows its subject from the beginning.');
    }],
    ['selection survives refresh and virtual scrolling, and clears with filters or a repository switch', async () => {
      await openSurface('surface=history');
      await page.evaluate(() => {
        fixture.commits = Array.from({ length: 220 }, (_, index) => ({ ...fixture.commits[1], hash: String(index + 40000).padStart(40, '0'), shortHash: String(index + 40000), subject: `Commit ${index}`, parents: index < 219 ? [String(index + 40001).padStart(40, '0')] : [], refs: [] }));
        fixture.commitsHasMore = false;
        emit({ type: 'snapshot', payload: fixture });
      });
      const first = await hashAt(page, 0);
      await row(page, first).click();
      await page.keyboard.press('Shift+End');
      await page.waitForFunction(() => window.__vscodeState.repositoryStates[fixture.root].selectedCommitHashes.length === 220);
      await page.waitForFunction(() => document.activeElement?.dataset.commit === window.__vscodeState.repositoryStates[fixture.root].selectedCommitHash);
      assert.match(await page.locator('.history-selection-bar').textContent(), /220 commits selected/);
      assert.equal(await page.locator('[data-action="cherry-pick-selected"]').isDisabled(), true);
      await page.evaluate(() => emit({ type: 'snapshot', payload: { ...fixture, ahead: 4 } }));
      assert.match(await page.locator('.history-selection-bar').textContent(), /220 commits selected/);
      assert.equal(await page.evaluate(() => document.activeElement?.dataset.commit), String(40219).padStart(40, '0'), 'A snapshot must keep focus on the same virtual commit.');
      await page.keyboard.press('Shift+Home');
      await page.waitForFunction(() => document.activeElement?.dataset.commit === window.__vscodeState.repositoryStates[fixture.root].selectedCommitHash);
      assert.equal(await selected(page).count(), 1, 'Shrinking a keyboard range across virtual rows must use the original anchor.');
      await page.keyboard.press('Shift+ArrowDown');
      assert.equal(await selected(page).count(), 2);
      await page.locator('#graph-search').fill('Commit 99');
      await page.waitForFunction(() => !document.querySelector('[data-graph-list]')?.getAttribute('aria-busy').includes('true'));
      assert.ok(await selected(page).count() <= 1, 'Filtering must not retain hidden selected commits.');
      await page.evaluate(() => emit({ type: 'snapshot', payload: { ...fixture, root: '/workspace/new-root' } }));
      assert.equal(await page.locator('.history-selection-bar').count(), 0);
    }],
    ['empty cherry-pick offers Skip without dropping staged edits', async () => {
      await openSurface('surface=history');
      await page.evaluate(() => emit({ type: 'snapshot', payload: { ...fixture, operation: { kind: 'cherry-pick', token: 'empty-pick', files: [], canSkip: true } } }));
      assert.equal(await page.locator('[data-action="continue-operation"]').isDisabled(), true);
      await page.locator('[data-action="skip-operation"]').click();
      assert.ok(await page.evaluate(() => window.__vscodeMessages.some(message => message.type === 'skipOperation' && message.token === 'empty-pick' && message.root === fixture.root)));
      await page.evaluate(() => emit({ type: 'snapshot', payload: { ...fixture, operation: { kind: 'cherry-pick', token: 'resolved-pick', files: [] } } }));
      assert.equal(await page.locator('[data-action="skip-operation"]').count(), 0);
      assert.equal(await page.locator('[data-action="continue-operation"]').isEnabled(), true);
    }]
  ];
  try {
    for (const [name, run] of cases) {
      try { await page.setViewportSize({ width: 1450, height: 680 }); await run(); console.log(`PASS History regression: ${name}`); }
      catch (error) { failures.push(`${name}: ${error.stack}`); console.error(`FAIL History regression: ${name}: ${error.message}`); }
    }
  } finally { page.setDefaultTimeout(30000); await page.setViewportSize(original); }
  assert.equal(failures.length, 0, failures.join('\n\n'));
}

import assert from 'node:assert/strict';

export async function verifyPushUx(page, openSurface) {
  async function focusOnTitle() {
    await page.waitForFunction(() => document.activeElement?.id === 'push-review-title');
  }
  async function assertFocused(locator, message) {
    assert.equal(await locator.evaluate(element => document.activeElement === element), true, message);
  }
  const toolbarPush = page.locator('.commit-toolbar [data-action="push"]');
  const dialog = page.locator('.push-review-dialog:not(.workflow-dialog)');
  await page.setViewportSize({ width: 360, height: 820 });
  await openSurface('surface=changes&state=push-ready');
  await toolbarPush.click();
  await focusOnTitle();
  await page.keyboard.press('Enter');
  assert.equal(await dialog.count(), 1, 'Enter at the opening title must not close or confirm push.');
  assert.equal(await page.evaluate(() => window.__vscodeMessages.some(message => message.type === 'respondPushReview')), false);
  await page.keyboard.press('Tab');
  await assertFocused(dialog.locator('header button'), 'Tab enters the dialog from the title.');
  await page.keyboard.press('Escape');
  await assertFocused(toolbarPush, 'Cancel restores the Push toolbar opener.');

  await openSurface('surface=changes');
  await toolbarPush.click();
  await focusOnTitle();
  await page.locator('[data-action="fetch-push-review"]').click();
  await page.evaluate(() => emit({ type: 'pushReview', id: 901, root: fixture.root, refreshed: true, afterCommit: false,
    preview: { ...window.__activePushPreview } }));
  await focusOnTitle();
  await page.keyboard.press('Escape');
  await assertFocused(toolbarPush, 'Cancel after Fetch keeps the original opener.');

  await page.setViewportSize({ width: 1200, height: 500 });
  await openSurface('surface=history&state=no-upstream');
  const branch = page.locator('[data-log-branch="feature/team/analytics-uv-pv"]');
  await branch.focus();
  await page.keyboard.press('Shift+F10');
  await page.locator('[data-branch-context-action="push"]').click();
  await focusOnTitle();
  await page.keyboard.press('Escape');
  await assertFocused(branch, 'Closing History Push returns to the exact keyboard opener.');

  await page.setViewportSize({ width: 360, height: 820 });
  await openSurface('surface=changes&state=no-upstream');
  const editor = page.locator('#commit-message');
  await page.locator('[data-select]').first().check({ force: true });
  await editor.fill('Verify the post-commit focus return');
  await page.getByRole('button', { name: 'Review Commit…', exact: true }).click();
  await page.getByRole('button', { name: 'Commit & Review Push…', exact: true }).click();
  await page.evaluate(() => emit({ type: 'pushReview', id: 951, root: fixture.root, afterCommit: true,
    preview: { branch: fixture.branch, upstream: `origin/${fixture.branch}`, remote: 'origin', targetBranch: fixture.branch,
      head: fixture.commits[0].hash, upstreamOid: '', publish: true, setUpstream: true,
      ahead: 1, behind: 0, fileCount: 1, commits: [fixture.commits[0]] } }));
  await focusOnTitle();
  await page.keyboard.press('Escape');
  await assertFocused(editor, 'Cancel after local commit returns to the commit flow.');
  await openSurface('surface=changes&state=push-ready');
  const outgoing = Array.from({ length: 55 }, (_, index) => ({
    hash: (index + 1).toString(16).padStart(40, '0'), subject: `Outgoing ${index + 1}`
  }));
  await page.evaluate(commits => emit({ type: 'pushReview', id: 1011, root: fixture.root, afterCommit: false,
    preview: { branch: fixture.branch, upstream: `origin/${fixture.branch}`, remote: 'origin',
      targetBranch: fixture.branch, head: commits[0].hash, upstreamOid: fixture.commits[0].hash,
      ahead: commits.length, behind: 0, fileCount: 1, commits: commits.slice(0, 12) } }), outgoing);
  await focusOnTitle();
  const showMore = page.locator('[data-action="load-more-push-commits"]');
  await showMore.focus();
  await page.keyboard.press('Enter');
  assert.equal(await showMore.getAttribute('aria-disabled'), 'true');
  assert.equal(await page.evaluate(() => window.__vscodeMessages.find(message => message.type === 'pushReviewPage')?.offset), 12);
  await page.evaluate(() => emit({ type: 'pushReviewPage', id: 1010, offset: 12, root: fixture.root, error: 'Stale answer' }));
  assert.equal(await showMore.getAttribute('aria-disabled'), 'true', 'An older review cannot replace the current page.');
  await page.evaluate(() => emit({ type: 'pushReviewPage', id: 1011, offset: 12, root: fixture.root, error: 'Try again' }));
  await dialog.getByRole('alert').filter({ hasText: 'Try again' }).waitFor();
  await showMore.click();
  await page.evaluate(commits => emit({ type: 'pushReviewPage', id: 1011, offset: 12, root: fixture.root, commits }), outgoing.slice(12, 52));
  assert.equal(await dialog.locator('[data-push-commit]').count(), 52);
  await assertFocused(dialog.locator(`[data-push-commit="${outgoing[12].hash}"]`), 'Focus begins on the first newly loaded commit.');
  await showMore.click();
  await page.evaluate(commits => emit({ type: 'pushReviewPage', id: 1011, offset: 52, root: fixture.root, commits }), outgoing.slice(52));
  assert.equal(await dialog.locator('[data-push-commit]').count(), 55);
  assert.equal(await showMore.count(), 0);
  assert.equal(await page.evaluate(() => window.__vscodeMessages.some(message => message.type === 'respondPushReview')), false, 'Paging never confirms a push.');
  console.log('Push review focus regression passed: safe opening, toolbar/History origin, Fetch, and post-commit return.');
}

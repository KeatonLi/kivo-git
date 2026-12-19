import assert from 'node:assert/strict';

export async function verifyWorktreeSwitching(page, open) {
  const viewport = page.viewportSize();
  try {
    await page.setViewportSize({ width: 1390, height: 620 });
    await open('surface=history');
    const location = '/work/AI Canvas 开发';
    const branch = 'feature/canvas';
    const root = await page.evaluate(({ location, branch }) => {
      fixture.branches.splice(1, 0, { name: branch, remote: false, current: false, worktreePath: location });
      emit({ type: 'snapshot', payload: fixture });
      window.__vscodeMessages.length = 0;
      return fixture.root;
    }, { location, branch });
    const sent = type => page.evaluate(type => window.__vscodeMessages.filter(message => message.type === type), type);
    const row = page.locator('[data-log-branch="feature/canvas"]');
    await row.click();
    assert.equal((await sent('setHistoryRef')).at(-1)?.branch, branch);
    assert.equal((await sent('checkout')).length, 0);
    assert.equal((await sent('openWorktree')).length, 0);
    await page.locator('.log-current-branch [data-log-branch]').click();
    await row.dblclick();
    const checkout = { type: 'checkout', root, branch, remote: false, expectedPath: location };
    assert.deepEqual(await sent('checkout'), [checkout], 'One double-click must request exactly one host-side decision');
    await row.press('Alt+Enter');
    assert.deepEqual(await sent('checkout'), [checkout, checkout]);
    await row.click({ button: 'right' });
    await page.locator('[data-branch-context-action="worktree-review"]').click();
    const review = (await sent('openWorktree')).at(-1);
    assert.equal(review.mode, 'review');
    assert.equal(review.expectedPath, location);
    await page.evaluate(({root,requestId}) => emit({ type: 'worktreeOpenResult', root, requestId }), review);
    await page.locator('[data-update-branch="feature/canvas"]').click();
    const direct = (await sent('openWorktree')).at(-1);
    assert.equal(direct.mode, 'smart');
    assert.equal(direct.expectedPath, location);
    assert.equal((await sent('checkout')).length, 2, 'Explicit navigation never requests checkout');
    await page.evaluate(({root,requestId}) => emit({ type: 'worktreeOpenResult', root, requestId, error: 'Moved' }), direct);
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    const retry = (await sent('openWorktree')).at(-1);
    assert.ok(retry.requestId > direct.requestId);
    assert.equal(retry.expectedPath, location);
    await page.evaluate(({root,requestId}) => emit({ type: 'worktreeOpenResult', root, requestId }), retry);
    await page.locator('[data-action="switch-worktree"]').click();
    await page.locator('[data-action="previous-worktree"]').click();
    assert.deepEqual(await sent('switchWorktree'), [
      { type: 'switchWorktree', root, previous: false }, { type: 'switchWorktree', root, previous: true }
    ]);
    console.log('Worktree switching passed: preview, checkout intent, review, direct open, retry and previous.');
  } finally {
    await page.setViewportSize(viewport);
  }
}

import assert from 'node:assert/strict';

export async function verifyAdvanced(page, open) {
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 1300, height: 500 });
  await open('surface=history');
  const row = page.locator('[data-commit]').first();
  const last = () => page.evaluate(() => window.__vscodeMessages.filter(m => m.type === 'historyAction').at(-1));
  for (const action of ['undo','amend','reset','revert']) {
    await row.click({button:'right'});
    await page.locator('[data-commit-context-action="' + action + '"]').click();
    const request = await last();
    assert.equal(request.action, action);
    assert.equal(request.hash, await row.getAttribute('data-commit'));
    assert.equal(request.head, request.hash);
    assert.ok(request.root && request.branch);
  }
  await page.setViewportSize({ width: 350, height: 460 });
  await open('surface=changes');
  await page.locator('#commit-message').fill('Revised subject');
  await page.locator('[data-action="toolbar-more"]').click();
  await page.locator('[data-toolbar-action="amend"]').click();
  assert.equal((await last()).draft, 'Revised subject');
  await page.setViewportSize(viewport);
  console.log('History action menus passed.');
}

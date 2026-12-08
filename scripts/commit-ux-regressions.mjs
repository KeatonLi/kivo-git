import assert from 'node:assert/strict';

async function settle(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

export async function verifyCommitUx(page, openSurface) {
  const originalViewport = page.viewportSize();
  try {
    await page.setViewportSize({ width: 330, height: 630 });
    await openSurface('surface=changes');
    await page.evaluate(() => {
      fixture.changes = Array.from({ length: 40 }, (_, index) => ({
        ...fixture.changes[0], path: `src/file-${index}.ts`, staged: index < 2,
        indexStatus: index < 2 ? 'M' : '.', workingTreeStatus: index === 1 ? '.' : 'M'
      }));
      fixture.changelists[0].changes = fixture.changes;
      emit({ type: 'snapshot', payload: fixture });
    });

    const file = index => page.locator(`[data-diff="src/file-${index}.ts"]`);
    const row = index => file(index).locator('..');
    await page.locator('[data-list-menu]').focus();
    await page.keyboard.press('Tab');
    assert.equal(await file(0).evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('ArrowDown');
    await settle(page);
    assert.equal(await file(1).evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('Space');
    await settle(page);
    assert.equal(await row(1).locator('[data-select]').isChecked(), true);
    assert.match(await file(1).getAttribute('aria-label'), /; selected for commit;.*Space to toggle/);
    await page.keyboard.press('Shift+F10');
    await page.locator('[data-file-context]').waitFor();
    await page.keyboard.press('Escape');
    await settle(page);
    assert.equal(await file(1).evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('[data-commit-panel-splitter]').evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await file(1).evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('End');
    await settle(page);
    assert.equal(await file(39).evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('Home');
    await settle(page);
    await row(0).locator('[data-select]').check();
    assert.equal(await row(0).locator('[data-select]').isChecked(), true);
    await row(0).hover();
    await row(0).locator('[data-file-menu]').click();
    await page.locator('[data-file-context]').waitFor();
    await page.keyboard.press('Escape');
    await row(0).locator('.file-mixed-state').waitFor({ state: 'visible' });
    assert.equal(await row(0).locator('.file-mixed-state').textContent(), 'Staged + edits');
    assert.equal(await page.locator('.file-mixed-state').count(), 1);
    const draft = 'fix: keep the editor readable';
    await page.locator('#commit-message').fill(draft);
    await page.locator('[data-action="search-changes"]').click();
    await page.locator('#change-filter').selectOption('staged');
    assert.equal(await row(0).locator('.file-mixed-state').isVisible(), true, 'The mixed state remains visible under the Staged filter.');
    await page.locator('#change-search').fill('file-0');
    await settle(page);
    const editor = page.locator('#commit-message');
    assert.equal(await page.locator('.commit-selection-hidden').textContent(), '1 hidden by filters');
    assert.equal(await page.locator('[data-action="commit"]').isDisabled(), true);
    assert.equal(await editor.inputValue(), draft);
    const bounds = await editor.boundingBox();
    assert.ok(bounds.height >= 46 && bounds.y + bounds.height <= 630, `Hidden selections must not clip the message editor: ${JSON.stringify(bounds)}`);
    await page.locator('[data-action="edit-commit-message"]').click();
    assert.equal((await editor.boundingBox()).height, 0, 'Explicit collapse must still work.');
    await page.locator('[data-action="edit-commit-message"]').click();
    assert.equal(await editor.inputValue(), draft);
    assert.ok((await editor.boundingBox()).height >= 46);
    await page.setViewportSize({ width: 240, height: 420 });
    await settle(page);
    await editor.focus();
    assert.ok((await editor.boundingBox()).height >= 46, 'Even in a short pane, the editor must fit at least two lines.');
    await page.locator('[data-action="edit-commit-message"]').click();
    assert.equal((await editor.boundingBox()).height, 0);
    await page.locator('[data-action="edit-commit-message"]').click();
    await editor.scrollIntoViewIfNeeded();
    assert.equal(await editor.inputValue(), draft);
    assert.equal(await editor.evaluate(element => {
      const pane = element.closest('.commit-upper');
      const bounds = element.getBoundingClientRect();
      return pane.scrollHeight > pane.clientHeight && bounds.top >= 0 && bounds.bottom <= pane.getBoundingClientRect().bottom;
    }), true, 'The draft remains reachable by scrolling when everything cannot fit together.');
    console.log('Commit UX passed: roving keyboard navigation, mouse actions, mixed file state, and readable filtered draft.');
  } finally {
    await page.setViewportSize(originalViewport);
  }
}

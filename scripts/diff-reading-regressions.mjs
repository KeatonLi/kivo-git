import assert from 'node:assert/strict';

export async function verifyDiffReadingPosition(page, openSurface) {
  const original = page.viewportSize();
  try {
    await page.setViewportSize({ width: 460, height: 650 });
    await openSurface('surface=changes');
    const changed = 'src/File25.ts';
    await page.evaluate(() => {
      const files = Array.from({ length: 48 }, (_, index) => ({ ...fixture.changes[0], path: `src/File${index}.ts` }));
      fixture.changes = files;
      fixture.changelists = [{ ...fixture.changelists[0], changes: files }];
      emit({ type: 'snapshot', payload: fixture });
    });
    const change = page.locator(`[data-diff="${changed}"]`);
    await change.scrollIntoViewIfNeeded();
    await change.click();
    await page.locator(`[data-select="${changed}"]`).check({ force: true });
    await change.focus();
    await change.press('Enter');
    assert.deepEqual(await page.evaluate(() => window.__vscodeMessages.findLast(message => message.type === 'openDiff' && message.preview === false)?.path), changed);
    const commitPosition = await change.evaluate(button => {
      const scroll = button.closest('#kivo-commit-changes');
      return { top: scroll.scrollTop, offset: button.getBoundingClientRect().top - scroll.getBoundingClientRect().top };
    });
    assert.ok(commitPosition.top > 100, 'Use a real, scrolled working-tree file list.');
    // This status refresh replaces the focused diff button (its data-kind changes).
    await page.evaluate(changed => {
      const files = fixture.changes.map(file => file.path === changed ? { ...file, kind: 'renamed', originalPath: 'src/OldName.ts' } : file);
      emit({ type: 'snapshot', payload: { ...fixture, changes: files, changelists: [{ ...fixture.changelists[0], changes: files }] } });
    }, changed);
    assert.deepEqual(await change.evaluate(button => {
      const scroll = button.closest('#kivo-commit-changes');
      return { focused: button === document.activeElement, offset: button.getBoundingClientRect().top - scroll.getBoundingClientRect().top };
    }), { focused: true, offset: commitPosition.offset }, 'A replacement row must retain keyboard focus and its visible position.');
    assert.equal(await page.locator(`[data-select="${changed}"]`).isChecked(), true, 'Diff browsing must not alter commit selection.');
    await change.evaluate(button => {
      window.dispatchEvent(new Event('blur'));
      button.blur();
      window.dispatchEvent(new Event('focus'));
    });
    await page.waitForFunction(path => document.activeElement?.dataset.diff === path, changed);
    assert.equal(await change.evaluate(button => button.closest('#kivo-commit-changes').scrollTop), commitPosition.top,
      'A keyboard return from the native editor must not jump the file list.');
    await page.locator('#commit-message').focus();
    await page.evaluate(() => emit({ type: 'snapshot', payload: { ...fixture, ahead: fixture.ahead + 1 } }));
    assert.equal(await page.locator('#commit-message').evaluate(box => box === document.activeElement), true, 'A refresh must not take focus back from another control.');

    await page.setViewportSize({ width: 1250, height: 550 });
    await openSurface('surface=history');
    await page.locator('[data-commit-file]').first().waitFor();
    const historyFile = index => page.locator(`[data-commit-file="src/File${index}.ts"]`);
    const hash = await page.evaluate(() => {
      const commit = fixture.commits[0];
      const paths = Array.from({ length: 48 }, (_, index) => `src/File${String(index).padStart(2, '0')}.ts`);
      const detail = { ...commit, files: paths.map(path => ({ path, status: 'M' })) };
      window.__diffReadingDetail = detail;
      emit({ type: 'commitDetails', payload: detail });
      return commit.hash;
    });
    await historyFile(24).scrollIntoViewIfNeeded();
    await historyFile(24).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.deepEqual(await page.evaluate(() => window.__vscodeMessages.filter(message => message.type === 'openCommitDiff')),
      [true, false].map(preview => ({ type: 'openCommitDiff', root: '/workspace/ack-k8s', hash, path: 'src/File25.ts', preview })),
      'Arrow keys preview only the focused immutable diff, and Enter pins the same path.');
    const historyPosition = await historyFile(25).evaluate(button => {
      const scroll = button.closest('.commit-files-panel');
      return { top: scroll.scrollTop, offset: button.getBoundingClientRect().top - scroll.getBoundingClientRect().top };
    });
    assert.ok(historyPosition.top > 100, 'Use a real, scrolled History file list.');
    await page.evaluate(() => {
      const detail = window.__diffReadingDetail;
      const files = [{ path: 'src/File12a.ts', status: 'A' }, ...detail.files.map(file => file.path === 'src/File25.ts'
        ? { ...file, status: 'R', originalPath: 'src/Previous.ts' } : file)];
      emit({ type: 'commitDetails', payload: { ...detail, files } });
    });
    assert.deepEqual(await historyFile(25).evaluate(button => {
      const scroll = button.closest('.commit-files-panel');
      return {
        focused: button === document.activeElement, current: button.getAttribute('aria-current'),
        offset: button.getBoundingClientRect().top - scroll.getBoundingClientRect().top
      };
    }), { focused: true, current: 'true', offset: historyPosition.offset }, 'The same History commit restores focus/reading position across changed-file details updates.');
    await page.keyboard.press('ArrowUp');
    assert.equal(await historyFile(24).evaluate(button => button === document.activeElement), true);
    await historyFile(24).click();
    await historyFile(25).dblclick();
    assert.deepEqual(await page.evaluate(() => window.__vscodeMessages.filter(message => message.type === 'openCommitDiff')
      .slice(-3).map(({ path, preview }) => ({ path, preview }))),
      [{ path: 'src/File24.ts', preview: true }, { path: 'src/File25.ts', preview: true }, { path: 'src/File25.ts', preview: false }],
      'Click requests a preview and double-click sends exactly one explicit pin.');
    await page.locator('[data-commit]').nth(1).click();
    assert.equal(await page.locator('[data-commit-file][aria-current]').count(), 0, 'A new commit must not inherit the previous file selection.');
    assert.ok(await page.evaluate(() => window.__vscodeMessages.some(message => message.type === 'cancelHistoryDiff')),
      'Moving to a new commit cancels the old History preview.');
    console.log('Diff reading position passed: Commit checkbox and focus, History keyboard browsing, and stable scrolled refresh.');
  } finally {
    await page.setViewportSize(original);
  }
}

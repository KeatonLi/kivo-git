import assert from 'node:assert/strict';

export async function verifyHistorySplitters(page, openHistory) {
  const details = page.locator('#kivo-log-details');
  const outer = page.locator('[data-log-detail-splitter]');
  const inner = page.locator('[data-commit-detail-splitter]');
  const metadata = page.locator('.commit-metadata');
  const close = (got, want, message) => assert.ok(Math.abs(got - want) <= .6, `${message}: expected ${want}, got ${got}`);

  const branchGrip = page.locator('[data-log-splitter]');
  const branchSize = async () => (await page.locator('.log-branch-pane').boundingBox()).width;
  for (const width of [1504, 1000, 760]) {
    await page.setViewportSize({ width, height: 600 });
    await openHistory('surface=history');
    const before = await branchSize();
    const grip = await branchGrip.boundingBox();
    const x = grip.x + 1, y = grip.y + grip.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 1, y);
    close(await branchSize(), before + 1, 'Branch splitter follows the first pixel from its edge');
    await page.mouse.move(x + 600, y);
    const limit = await branchSize();
    await page.mouse.move(x + 599, y);
    close(await branchSize(), limit - 1, 'Branch splitter reverses immediately at its CSS limit');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    close(await branchSize(), before, 'Cancel restores the original branch width');
    await branchGrip.press('End');
    close(await branchSize(), Number(await branchGrip.getAttribute('aria-valuemax')), 'Keyboard and visual branch limits agree');
    await branchGrip.press('ArrowLeft');
    close(await branchSize(), limit - 12, 'The keyboard can move away from the visible limit');
  }

  for (const { width, height, axis } of [
    { width: 1504, height: 575, axis: 'x' },
    { width: 1000, height: 575, axis: 'x' },
    { width: 760, height: 640, axis: 'y' }
  ]) {
    await page.setViewportSize({ width, height });
    await openHistory('surface=history');
    await outer.waitFor();
    const key = axis === 'x' ? 'width' : 'height';
    let rect = await outer.boundingBox();
    assert.ok(rect[key] >= 12, 'The outer History detail grip is easy to catch.');
    const measure = async () => (await details.boundingBox())[key];
    const initial = await measure();
    const x = rect.x + (axis === 'x' ? 1 : rect.width / 2);
    const y = rect.y + (axis === 'y' ? 1 : rect.height / 2);
    const move = delta => page.mouse.move(x - (axis === 'x' ? delta : 0), y - (axis === 'y' ? delta : 0));
    await move(0);
    await page.mouse.down();
    close(await measure(), initial, 'Taking an outer grip at its leading edge does not jump');
    await move(1);
    close(await measure(), initial + 1, 'Outer pane follows a one-pixel movement');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    close(await measure(), initial, 'Escape restores the outer pane');
    assert.equal(await page.locator('body.log-detail-resizing').count(), 0);
    await outer.focus();
    await page.keyboard.press('End');
    const limit = await measure();
    close(Number(await outer.getAttribute('aria-valuemax')), limit, 'The effective layout and keyboard limit agree');
    rect = await outer.boundingBox();
    const gx = rect.x + rect.width / 2, gy = rect.y + rect.height / 2;
    const atLimit = delta => page.mouse.move(gx - (axis === 'x' ? delta : 0), gy - (axis === 'y' ? delta : 0));
    await atLimit(0);
    await page.mouse.down();
    await atLimit(65);
    close(await measure(), limit, 'Outer pane respects its maximum');
    await atLimit(64);
    close(await measure(), limit - 1, 'Outer pane responds immediately when reversing at the limit');
    await page.mouse.up();
    close(await measure(), limit - 1, 'Release preserves the displayed width or height');
  }

  await page.setViewportSize({ width: 1504, height: 575 });
  await openHistory('surface=history');
  await inner.waitFor();
  await inner.focus();
  await page.keyboard.press('End');
  const before = (await metadata.boundingBox()).height;
  const rect = await inner.boundingBox();
  const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 65);
  close((await metadata.boundingBox()).height, before, 'Inner metadata respects its maximum');
  await page.mouse.move(x, y + 64);
  close((await metadata.boundingBox()).height, before - 1, 'Inner divider reverses without a dead zone');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  close((await metadata.boundingBox()).height, before, 'Cancellation restores the inner height');
  for (const { width, height } of [
    { width: 1504, height: 245 },
    { width: 760, height: 400 },
    { width: 550, height: 400 }
  ]) {
    await page.setViewportSize({ width, height });
    await openHistory('surface=history');
    await inner.waitFor();
    if (width === 550) {
      // Let the fixture's initial async details reply settle so it cannot
      // overwrite the long message and file list injected below.
      await page.locator('[data-commit-file]').first().waitFor();
      await page.evaluate(() => {
        const hash = document.querySelector('#kivo-log-details').dataset.detailCommit;
        // Loading a long message and file list must not change either pane's resize budget.
        emit({ type: 'commitDetails', payload: {
          hash, body: 'A line of commit notes.\n'.repeat(80),
          files: Array.from({ length: 500 }, (_, i) => ({ path: `src/file-${i}.ts`, status: 'M' }))
        } });
      });
      await page.locator('[data-commit-file="src/file-499.ts"]').waitFor({ state: 'attached' });
    }
    assert.ok(await details.evaluate(pane => pane.scrollHeight <= pane.clientHeight + 1),
      'A shallow detail pane must not push either section into a second scrollbar.');
    await inner.focus();
    await page.keyboard.press('Home');
    const minimum = (await metadata.boundingBox()).height;
    await page.keyboard.press('End');
    const maximum = (await metadata.boundingBox()).height;
    assert.ok(maximum - minimum >= 20, 'A shallow detail pane must leave room to resize.');
    const grip = await inner.boundingBox();
    const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 1);
    close((await inner.boundingBox()).y, grip.y - 1, 'The shallow-panel grip follows the first pixel');
    await page.mouse.move(x, y - 15);
    close((await inner.boundingBox()).y, grip.y - 15, 'The shallow-panel grip follows the pointer');
    await page.mouse.up();
    close((await metadata.boundingBox()).height, maximum - 15, 'The shallow-panel split stays where released');
    await page.evaluate(() => sessionStorage.setItem('kivo-fixture-state', JSON.stringify(window.__vscodeState)));
    await page.reload();
    await inner.waitFor();
    close((await metadata.boundingBox()).height, maximum - 15, 'Compact heights survive a Webview reload');
    await page.evaluate(() => sessionStorage.removeItem('kivo-fixture-state'));
  }
  console.log('History splitters passed: desktop, stacked and shallow layouts; no snap or reversal dead zone.');
}

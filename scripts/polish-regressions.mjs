import assert from 'node:assert/strict';

export async function verifyPolish(page, open) {
  const viewport = page.viewportSize();
  const menu = page.locator('.context-menu');
  async function checkCopy(type) {
    await menu.locator('button:focus').waitFor();
    const shortcuts = await menu.locator('[aria-keyshortcuts]').evaluateAll(items => items.map(item => item.ariaKeyShortcuts));
    assert.ok(shortcuts.includes('C'));
    assert.equal(new Set(shortcuts).size, shortcuts.length);
    await menu.evaluate(el => Promise.allSettled(el.getAnimations().map(animation => animation.finished)));
    assert.ok(await menu.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top >= 7 && r.left >= 7 && r.right <= innerWidth - 7 && r.bottom <= innerHeight - 7;
    }), 'Keep the complete menu inside the viewport.');
    await page.keyboard.press('End');
    await page.waitForFunction(() => {
      const item = document.activeElement.getBoundingClientRect();
      const list = document.querySelector('.context-menu').getBoundingClientRect();
      return item.top >= list.top && item.bottom <= list.bottom + 1;
    });
    await page.keyboard.press('Home');
    await page.keyboard.press('Control+c');
    assert.ok(await menu.isVisible(), 'Do not intercept modified shortcuts.');
    await page.keyboard.press('c');
    await menu.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(() => window.__vscodeMessages.at(-1).type),type);
  }
  try {
    await page.setViewportSize({width:360,height:540});
    await open('surface=changes&state=grouped');
    const status = page.locator('.commit-status-board');
    assert.ok((await status.boundingBox()).height < 34);
    assert.ok(await page.locator('.commit-toolbar .has-count').evaluateAll(buttons => buttons.length === 2 &&
      buttons.every(b => b.querySelector('.codicon').getBoundingClientRect().right <= b.querySelector('.tool-count').getBoundingClientRect().left)));
    await page.setViewportSize({width:240,height:460});
    await page.evaluate(() => emit({ type: 'snapshot', payload: {...fixture, ahead: 12345, behind: 9876} }));
    await page.locator('.commit-toolbar [data-action="push"][title*="12345"]').waitFor();
    assert.deepEqual(await page.locator('.tool-count').allTextContents(), ['999+', '999+']);
    assert.ok(await page.locator('.commit-toolbar').evaluate(bar => bar.scrollWidth <= bar.clientWidth));
    await page.setViewportSize({width:265,height:360});
    await page.locator('[data-file-row]').first().click({button:'right'});
    await checkCopy('copyPath');
    await page.setViewportSize({width:1024,height:280});
    await open('surface=history');
    await page.locator('[data-log-branch="master"]').first().click({button:'right'});
    await checkCopy('copyBranchName');
    await page.locator('[data-commit]').first().press('Shift+F10');
    await checkCopy('copyCommitHash');
    assert.ok(await page.locator('.graph-row.selected .selection-halo').first().isVisible());
    for (const theme of ['vscode-light','vscode-high-contrast']) {
      await page.evaluate(theme => {
        document.body.classList.remove('vscode-light', 'vscode-dark');
        document.body.classList.add(theme);
      }, theme);
      const row = page.locator('.graph-row.selected').first();
      assert.notEqual(await row.evaluate(el=>getComputedStyle(el).boxShadow),'none');
      if (theme.endsWith('contrast')) assert.equal(await row.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
    }
    console.log('RC3 passed: status layout, inline counts, menu bounds and mnemonics, graph selection.');
  } finally {
    await page.setViewportSize(viewport);
  }
}

import assert from 'node:assert/strict';

async function verifyCompactScopeAndFilters(page, openSurface) {
  await page.setViewportSize({ width: 500, height: 580 });
  await openSurface('surface=history');
  const { checkout, ref } = await page.evaluate(() => ({
    checkout: fixture.branch,
    ref: fixture.branches.find(branch => branch.remote)?.name
  }));
  assert.ok(checkout && ref && checkout !== ref);
  const scope = page.getByRole('group', { name: 'History scope' });
  await scope.waitFor();
  assert.equal(await page.locator('.log-branch-pane').isVisible(), false);
  assert.equal(await scope.getByText(checkout, { exact: true }).count(), 1);
  assert.equal(await scope.getByText('All refs', { exact: true }).count(), 1);
  const select = page.locator('#kivo-history-filter-ref');
  await select.selectOption(ref);
  // The fixture doesn't emulate setHistoryRef. Deliver its corresponding host snapshot.
  await page.evaluate(() => emit({ type: 'snapshot', payload: fixture }));
  assert.equal(await scope.getByText(ref, { exact: true }).count(), 1);
  assert.equal(await scope.getByText(checkout, { exact: true }).count(), 1);

  await page.locator('#graph-search').fill('irrelevant keyword');
  await page.locator('#kivo-history-filters-trigger').click();
  await page.locator('#graph-author').fill('Alex');
  await page.locator('#graph-path').fill('src/a-very-long-path-to-a-tested-file.ts');
  await page.locator('#kivo-history-filter-date').selectOption('30d');
  await page.keyboard.press('Escape');

  const group = page.getByRole('group', { name: 'Active history filters' });
  const author = group.getByRole('button', { name: 'Remove author filter: Alex', exact: true });
  const age = group.getByRole('button', { name: 'Remove date filter: 30 days', exact: true });
  const path = group.getByRole('button', { name: /^Remove path filter:/ });
  assert.equal(await group.getByRole('button').count(), 3);
  assert.equal(await group.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true, 'Long values must not push chips out of reach.');
  await author.press('Enter');
  assert.equal(await author.count(), 0);
  assert.equal(await age.evaluate(node => node === document.activeElement), true);
  assert.equal(await page.locator('#graph-search').inputValue(), 'irrelevant keyword');
  assert.equal(await select.inputValue(), ref);

  await path.press('Enter');
  assert.equal(await path.count(), 0);
  assert.equal(await age.evaluate(node => node === document.activeElement), true);
  await age.press('Enter');
  assert.equal(await group.count(), 0);
  assert.equal(await page.locator('#kivo-history-filters-trigger').evaluate(node => node === document.activeElement), true);
  await page.waitForFunction(ref => {
    const search = window.__vscodeMessages.filter(message => message.type === 'searchHistory').at(-1);
    return search?.filters.ref === ref && search.filters.query === 'irrelevant keyword' &&
      search.filters.author === '' && search.filters.path === '' && search.filters.age === 'all';
  }, ref);
}

async function verifyScopedVirtualHistory(page, openSurface) {
  await page.setViewportSize({ width: 1320, height: 650 });
  await openSurface('surface=history');
  const ref = await page.evaluate(() => fixture.branch);
  await page.locator('#kivo-history-filter-ref').selectOption(ref);
  await page.evaluate(ref => {
    const hash = n => n.toString(16).padStart(40, '0');
    const prototype = fixture.commits[0];
    window.__virtualHistory = Array.from({ length: 240 }, (_, i) => ({
      ...prototype,
      hash: hash(i + 1), shortHash: (i + 1).toString(16), lane: 0,
      incomingLanes: i ? [0] : [], parentLanes: i < 239 ? [0] : [],
      parents: i < 239 ? [hash(i + 2)] : [],
      refs: i === 0 ? [{ name: ref, kind: 'local', current: true }] : [],
      author: i % 7 === 0 ? 'Author with a long name to wrap in narrow history layouts' : 'Alex Rivera',
      subject: `Scoped commit ${i + 1}: ${'history pagination '.repeat(i % 5)}`
    }));
    fixture.commits = window.__virtualHistory.slice(0, 160);
    fixture.commitsHasMore = true;
    fixture.headOid = fixture.commits[0].hash;
    emit({ type: 'snapshot', payload: fixture });
  }, ref);

  const list = page.locator('[data-graph-list]');
  const viewportCoverage = async label => {
    const result = await list.evaluate(node => new Promise(resolve => {
      let frames = 8;
      const measure = () => {
        if (frames--) { requestAnimationFrame(measure); return; }
        const box = node.getBoundingClientRect();
        const end = Math.min(box.bottom, node.querySelector('.graph-load-sentinel').getBoundingClientRect().top);
        let covered = box.top;
        const rows = [...node.querySelectorAll('.graph-row')];
        for (const row of rows) {
          const rect = row.getBoundingClientRect();
          if (rect.bottom <= covered) continue;
          if (rect.top > covered + 1) break;
          covered = rect.bottom;
        }
        resolve({ gap: Math.max(0, end - covered), top: node.scrollTop,
          first: rows.find(row => row.getBoundingClientRect().bottom > box.top + 1)?.dataset.commit });
      };
      requestAnimationFrame(measure);
    }));
    assert.ok(result.gap <= 1, `${label}: virtual rows must cover the visible list (${JSON.stringify(result)})`);
    return result;
  };
  assert.match(await page.locator('.log-result-count').textContent(), /160 of 160 loaded/);
  for (const position of [2500, 4600, 1750, 5950]) {
    await list.evaluate((node, top) => { node.scrollTop = top; }, position);
    await viewportCoverage(`fast scroll to ${position}`);
  }

  await list.evaluate(node => { node.scrollTop = node.scrollHeight; });
  await page.waitForFunction(() => window.__vscodeMessages.some(message => message.type === 'loadMoreCommits'));
  const before = await viewportCoverage('loading older history');
  await page.evaluate(() => {
    fixture.commits = window.__virtualHistory;
    fixture.commitsHasMore = false;
    emit({ type: 'snapshot', payload: fixture });
  });
  const after = await viewportCoverage('appending eighty older commits');
  assert.equal(after.first, before.first, 'Appending an older page preserves the same top visible commit.');
  assert.equal(await list.getAttribute('aria-setsize'), '240');

  for (const [width, top] of [[590, 8300], [340, 4200], [1040, 9300], [1320, 8100]]) {
    await page.setViewportSize({ width, height: 570 });
    await list.evaluate((node, position) => { node.scrollTop = position; }, top);
    const result = await viewportCoverage(`resize to ${width}px while scrolling`);
    assert.ok(result.top > 1000, 'Resizing must not reset History to the top.');
  }
}

export async function verifyHistoryUx(page, openSurface) {
  const viewport = page.viewportSize();
  try {
    await verifyScopedVirtualHistory(page, openSurface);
    await verifyCompactScopeAndFilters(page, openSurface);
    console.log('History UX passed: scoped paging, viewport coverage, narrow checkout/ref, and individually removable filters.');
  } finally {
    await page.setViewportSize(viewport);
  }
}

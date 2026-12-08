import assert from 'node:assert/strict';

export async function verifyStableHistorySearch(page, openHistory) {
  await page.setViewportSize({ width: 1504, height: 575 });
  await openHistory('surface=history');
  const search = page.locator('#graph-search');
  const list = page.locator('[data-graph-list]');
  const requests = () => window.__vscodeMessages.filter(message => message.type === 'searchHistory');
  const reading = () => {
    const view = document.querySelector('[data-graph-list]');
    const bounds = view.getBoundingClientRect();
    const row = [...view.querySelectorAll('[data-hash]')].find(item => item.getBoundingClientRect().bottom > bounds.top + 1);
    return { hash: row?.dataset.hash, offset: row && Math.round(row.getBoundingClientRect().top - bounds.top) };
  };

  await page.evaluate(() => {
    window.__holdHistorySearch = true;
    const base = fixture.commits[0];
    const commits = Array.from({ length: 45 }, (_, i) => ({
      ...base, hash: (i + 1).toString(16).padStart(40, '0'), subject: `中文测试 ${i + 1}`,
      parents: [], refs: [], incomingLanes: [], parentLanes: [], laneTransitions: []
    }));
    window.__searchSnapshot = {
      ...fixture, commits, commitsHasMore: false,
      branches: fixture.branches.map((branch, i) => ({ ...branch, oid: (i + 100).toString(16).padStart(40, '0') }))
    };
    emit({ type: 'snapshot', payload: window.__searchSnapshot });
  });

  const currentRef = await page.evaluate(() => fixture.branch);
  // The select is in Advanced Filters. Trigger the same change handler without
  // relying on the browser's native select popup mechanics.
  await page.locator('#kivo-history-filter-ref').evaluate((select, ref) => {
    select.value = ref;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    emit({ type: 'snapshot', payload: window.__searchSnapshot });
  }, currentRef);
  await search.focus();
  await search.evaluate(input => {
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    input.value = 'zhong';
    input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
    emit({ type: 'snapshot', payload: window.__searchSnapshot });
  });
  // Pause for longer than the production trailing debounce.
  await page.waitForTimeout(220);
  assert.equal(await search.inputValue(), 'zhong', 'A snapshot must not erase an IME draft.');
  assert.equal((await page.evaluate(requests)).length, 0, 'No partial pinyin is sent to Git.');
  await search.evaluate(input => {
    input.value = '中文';
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '中文' }));
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  await page.waitForFunction(() => window.__vscodeMessages.some(message => message.type === 'searchHistory'));
  const sent = await page.evaluate(requests);
  assert.equal(sent.length, 1, 'The final input event must not send a second request.');
  assert.equal(sent[0].filters.query, '中文');
  assert.equal(sent[0].filters.ref, currentRef);

  await page.evaluate(() => {
    const request = window.__vscodeMessages.find(message => message.type === 'searchHistory');
    emit({ type: 'historySearchResults', requestId: request.requestId, root: fixture.root,
      commits: window.__searchSnapshot.commits, hasMore: false });
    document.querySelector('[data-graph-list]').scrollTop = 600;
  });
  await page.waitForFunction(() => document.querySelector('[data-graph-list]').scrollTop >= 590);
  const before = await page.evaluate(reading);
  assert.ok(before.hash);
  await page.evaluate(() => {
    const remote = window.__searchSnapshot.branches.find(branch => branch.name === 'origin/master');
    remote.oid = 'b'.repeat(40);
    emit({ type: 'snapshot', payload: window.__searchSnapshot });
  });
  await page.waitForTimeout(220);
  assert.equal((await page.evaluate(requests)).length, 1, 'An unrelated remote tip must not restart a scoped search.');
  assert.deepEqual(await page.evaluate(reading), before);
  await page.evaluate(() => {
    window.__searchSnapshot.branches.find(branch => branch.current).oid = 'c'.repeat(40);
    emit({ type: 'snapshot', payload: window.__searchSnapshot });
  });
  await page.waitForFunction(() => window.__vscodeMessages.filter(message => message.type === 'searchHistory').length === 2);
  assert.equal(await list.getAttribute('aria-busy'), 'true');
  assert.deepEqual(await page.evaluate(reading), before, 'Keep visible results while refreshing the same query.');
  await page.evaluate(() => {
    const [old, latest] = window.__vscodeMessages.filter(message => message.type === 'searchHistory');
    emit({ type: 'historySearchResults', requestId: old.requestId, root: fixture.root, commits: [], hasMore: false });
    const commits = window.__searchSnapshot.commits;
    emit({ type: 'historySearchResults', requestId: latest.requestId, root: fixture.root,
      commits: [{ ...commits[0], hash: 'f'.repeat(40), subject: '中文新提交' }, ...commits], hasMore: false });
  });
  await page.waitForFunction(() => document.querySelector('[data-graph-list]').getAttribute('aria-busy') === 'false');
  assert.deepEqual(await page.evaluate(reading), before, 'Keep the top commit and its offset when a new result is prepended.');
  await page.evaluate(() => {
    window.__searchSnapshot.branches.find(branch => branch.current).oid = 'd'.repeat(40);
    emit({ type: 'snapshot', payload: window.__searchSnapshot });
  });
  await page.waitForFunction(() => window.__vscodeMessages.filter(message => message.type === 'searchHistory').length === 3);
  await page.evaluate(() => {
    const latest = window.__vscodeMessages.filter(message => message.type === 'searchHistory').at(-1);
    emit({ type: 'historySearchError', requestId: latest.requestId, root: fixture.root, message: 'Git temporarily unavailable' });
  });
  assert.deepEqual(await page.evaluate(reading), before, 'A failed refresh must keep the previous results.');
  await page.locator('[data-action="retry-history-search"]').click();
  await page.waitForFunction(() => window.__vscodeMessages.filter(message => message.type === 'searchHistory').length === 4);
  console.log('History search stability passed: composition, scoped refresh, late reply, reading position.');
}

import assert from 'node:assert/strict';

export async function verifyHistoryGap(page, openSurface) {
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 1504, height: 575 });
  try {
    await openSurface('surface=history');
    const branch = await page.evaluate(() => fixture.branch);
    await page.locator('#kivo-history-filter-ref').selectOption(branch);
    await page.evaluate(ref => {
      const hash = n => n.toString(16).padStart(40, '0');
      const prototype = fixture.commits[0];
      window.__gapHistory = Array.from({ length: 800 }, (_, i) => ({
        ...prototype,
        hash: hash(i + 1), shortHash: (i + 1).toString(16), lane: 0,
        incomingLanes: i ? [0] : [], parentLanes: i < 799 ? [0] : [],
        parents: i < 799 ? [hash(i + 2)] : [],
        refs: i === 0 ? [{ name: ref, kind: 'local', current: true }] : [],
        author: i % 7 === 0 ? 'A commit author with a long name' : 'Alex Rivera',
        date: '2026-11-23T09:00:00Z',
        subject: `fix: #0000 ${'模型显示改进，避免布局遮挡 '.repeat(1 + (i % 6))}${i + 1}`
      }));
    }, branch);

    const load = (n, more = true) => page.evaluate(({ n, more }) => {
      fixture.commits = window.__gapHistory.slice(0, n);
      fixture.commitsHasMore = more;
      fixture.headOid = fixture.commits[0].hash;
      // Like the VS Code message bridge, keep the previous page immutable.
      emit({ type: 'snapshot', payload: structuredClone(fixture) });
    }, { n, more });

    const list = page.locator('[data-graph-list]');
    const jump = (position, dispatchScroll = false, refresh = false) => list.evaluate((node, {
      position, dispatchScroll, refresh
    }) => {
      node.scrollTop = position;
      if (refresh) {
        // Change real snapshot data before the browser delivers the scroll event.
        fixture.commits = fixture.commits.map((commit, index) => index ? commit : { ...commit, subject: commit.subject + ' refreshed' });
        emit({ type: 'snapshot', payload: fixture });
      }
      if (dispatchScroll) node.dispatchEvent(new Event('scroll'));
      // Intentionally measure in the same JS task, not after animation frames.
      const viewport = node.getBoundingClientRect();
      const rows = node.querySelectorAll('.graph-row');
      const end = Math.min(viewport.bottom, node.querySelector('.graph-load-sentinel').getBoundingClientRect().top);
      let covered = viewport.top;
      for (const row of rows) {
        const bounds = row.getBoundingClientRect();
        if (bounds.bottom <= covered) continue;
        if (bounds.top > covered + 1) break;
        covered = bounds.bottom;
        if (covered >= end) break;
      }
      return { blank: Math.max(0, end - covered), offset: node.scrollTop, mounted: rows.length };
    }, { position, dispatchScroll, refresh });

    await load(80);
    assert.match(await page.locator('.log-result-count').textContent(), /80\+ loaded/);
    for (const [position, refresh] of [[1000, false], [1840, false], [2800, true], [1760, false]]) {
      const result = await jump(position, false, refresh);
      assert.ok(result.blank <= 1, `80 loaded commits, same-turn jump to ${position}: ${JSON.stringify(result)}`);
      assert.ok(Math.abs(result.offset - position) <= 1, 'A refresh cannot rewind a fresh scrollbar position.');
    }

    await page.setViewportSize({ width: 1504, height: 480 });
    const shortPanel = await jump(1240);
    assert.ok(shortPanel.blank <= 1, `Short VS Code bottom panel: ${JSON.stringify(shortPanel)}`);
    await load(160);
    const secondPage = await jump(5100);
    assert.equal(secondPage.mounted, 160);
    assert.ok(secondPage.blank <= 1, `Second page is fully scrollable: ${JSON.stringify(secondPage)}`);

    const requests = () => page.evaluate(() => window.__vscodeMessages.filter(m => m.type === 'loadMoreCommits').length);
    await load(400);
    const start = await requests();
    await list.evaluate(node => {
      node.scrollTop = node.scrollHeight - 2 * node.clientHeight;
      node.dispatchEvent(new Event('scroll'));
      node.dispatchEvent(new Event('scroll'));
    });
    assert.equal(await requests(), start + 1, 'Prefetch exactly once, with a full screen left on the fifth page.');
    assert.match(await page.locator('.log-result-count').textContent(), /400\+ loaded/);
    const offset = await list.evaluate(node => node.scrollTop);
    await load(480);
    assert.equal(await list.evaluate(node => node.scrollTop), offset, 'The sixth page should append in place.');
    await load(800);
    const dense = await jump(19034, true);
    assert.ok(dense.mounted < 80, 'Large histories must still use bounded virtualization.');
    assert.ok(dense.blank <= 1, `A large jump must recover within the scroll handler: ${JSON.stringify(dense)}`);

    const beforeFetch = await requests();
    await page.evaluate(() => {
      emit({ type: 'operation', root: fixture.root, id: 1, kind: 'fetch', phase: 'loading', message: 'Fetching…' });
      const list = document.querySelector('[data-graph-list]');
      list.scrollTop = list.scrollHeight;
      list.dispatchEvent(new Event('scroll'));
    });
    const more = page.locator('#kivo-history-page-more');
    await more.waitFor();
    assert.equal(await more.getAttribute('aria-disabled'), 'true');
    assert.equal(await requests(), beforeFetch);

    await page.evaluate(() => emit({ type: 'operation', root: fixture.root, id: 1, kind: 'fetch', phase: 'success', message: 'Fetch complete' }));
    assert.equal(await requests(), beforeFetch + 1, 'Resume paging when Git becomes idle without waiting for a new scroll.');
    await more.press('Enter');
    assert.equal(await requests(), beforeFetch + 1, 'Keyboard input must not duplicate the in-flight page.');
    await load(800, false);
    await page.locator('#kivo-history-page-end').getByText('End of history').waitFor();
    assert.equal(await page.locator('#kivo-history-page-end').evaluate(node => node === document.activeElement), true, 'Do not drop focus on the last page.');
    await jump(0, true);
    const priorRequests = await page.evaluate(() => window.__vscodeMessages.filter(m => m.type === 'loadMoreCommits').length);
    await load(720);
    // Focusing the footer can also trigger the automatic bottom request.
    await more.press('Enter');
    await page.waitForFunction(n => window.__vscodeMessages.filter(m => m.type === 'loadMoreCommits').length > n, priorRequests);
    const request = await page.evaluate(() => window.__vscodeMessages.filter(m => m.type === 'loadMoreCommits').at(-1));
    assert.equal(request.ref, branch);
    await page.evaluate(request => {
      emit({ type: 'historyPageError', root: request.root, ref: request.ref, requestId: request.requestId - 1, message: 'Stale error' });
      // A status refresh with the same 720 commits must not clear the paging state.
      fixture.repositoryName = 'Refreshed status while paging';
      emit({ type: 'snapshot', payload: fixture });
    }, request);
    assert.equal(await more.getAttribute('aria-disabled'), 'true');
    await page.evaluate(request => emit({ type: 'historyPageError', root: request.root, ref: request.ref,
      requestId: request.requestId, message: 'Git could not read the next page' }), request);
    await page.getByText('Could not load older commits', { exact: true }).waitFor();
    assert.match(await page.locator('.log-result-count').textContent(), /720\+ loaded/);
    await page.getByRole('button', { name: 'Retry loading older commits' }).click();
    await page.waitForFunction(id => window.__vscodeMessages.some(m => m.type === 'loadMoreCommits' && m.requestId > id), request.requestId);
    await load(800, false);
    await page.getByText('End of history', { exact: true }).waitFor();
    assert.equal(await list.getAttribute('aria-setsize'), '800');
    assert.equal(await page.getByText('Could not load older commits', { exact: true }).count(), 0);
    // The counter and End of history can be correct while the DOM has only
    // one scrollable window. Check actual visible hashes, not just aria-setsize.
    await jump(0, true);
    await page.evaluate(() => {
      window.__gapHistory = window.__gapHistory.slice(0, 713);
      window.__gapHistory.at(-1).parents = [];
    });
    await load(400, false);
    const visibleEnd = () => list.evaluate(node => {
      const box = node.getBoundingClientRect();
      const rows = [...node.querySelectorAll('[data-commit]')].filter(row => {
        const bounds = row.getBoundingClientRect();
        return bounds.bottom > box.top && bounds.top < box.bottom;
      });
      return {
        last: parseInt(rows.at(-1)?.dataset.commit, 16),
        first: rows[0]?.dataset.commit,
        height: node.scrollHeight,
        mounted: node.querySelectorAll('[data-commit]').length
      };
    });
    const bottom = async n => {
      await jump(1e6, true);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const view = await visibleEnd();
      assert.equal(view.last, n, `The last visible commit must really be #${n}`);
      assert.ok(view.mounted < 80, 'Keep virtual rendering bounded.');
      return view;
    };
    const previous = await bottom(400);
    // Enable the button after the scroll has settled to exercise a real click.
    await load(400);
    const beforeClick = await requests();
    await more.click();
    assert.equal(await requests(), beforeClick + 1);
    await more.locator('.codicon-loading').waitFor();
    await load(480);
    const appended = await visibleEnd();
    assert.equal(appended.first, previous.first);
    assert.equal(appended.last, 401, 'The next commit replaces the footer in place.');
    assert.ok(appended.height >= previous.height + 80 * 44 - 1, 'The new rows must extend the scroll range.');
    const highlighted = n => list.evaluate((node, n) =>
      node.querySelector(`[aria-posinset="${n}"]`)?.getAnimations().some(animation =>
        !(animation instanceof CSSTransition) && animation.effect.getKeyframes().some(frame => frame.backgroundColor)), n);
    assert.equal(await highlighted(401), true, 'Reveal the boundary when a page arrives.');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try {
      for (const n of [480, 560, 640]) {
        const end = await bottom(n);
        const next = Math.min(n + 80, 713);
        assert.equal(await list.getAttribute('aria-busy'), 'true');
        await load(next, next < 713);
        const view = await visibleEnd();
        assert.equal(view.first, end.first);
        assert.equal(view.last, n + 1);
        assert.equal(await highlighted(n + 1), false, 'Reduced motion keeps the new row without a pulse.');
      }
      await bottom(713);
      assert.equal(await list.getAttribute('aria-setsize'), '713');
      assert.equal(await requests(), beforeClick + 4);
      await page.getByText('End of history', { exact: true }).waitFor();
    } finally {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
    console.log('History gaps passed: virtual jumps, append feedback, and visible commits through 713 under Webview CSP.');
  } finally {
    await page.setViewportSize(viewport);
  }
}

import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

// A synthetic octopus merge with 12 live lanes, interior commits, and a branch
// ending under a populated fan. Inject the same snapshot the webview consumes;
// do not fake the SVG or render against commits from the working repository.
const laneCount = 12;
const inspectedLane = 8;
const inspectedSubject = 'Validate an interior integration';
const mergeSubject = 'Accept Merge Request #7961: (feature/integration -> main) Verify production rollout';
const inspectedPath = 'src/integration/Validation.ts';
const hash = (id) => `d${id.toString(16).padStart(39, '0')}`;
const through = (count, excluded, compact = false) => Array.from({ length: count }, (_, from) => from === excluded ? [] : [
  { from, to: compact && from > excluded ? from - 1 : from, kind: 'through' }
]).flat();

export async function openDenseHistory(page, openSurface) {
  await page.setViewportSize({ width: 1450, height: 650 });
  await openSurface('surface=history');

  const tips = Array.from({ length: laneCount }, (_, lane) => hash(lane + 20));
  const commits = [
    { hash: hash(1), lane: 0, subject: mergeSubject, parents: [...tips], incomingLanes: [], hasIncoming: false,
      parentLanes: tips.map((_, lane) => lane), laneTransitions: tips.map((_, lane) => ({ from: 0, to: lane, kind: 'parent' })),
      refs: [{ name: 'feature/integration', kind: 'local', current: true }] },
    ...[1, 5, inspectedLane, 10].map((lane, index) => ({ hash: tips[lane], lane,
      subject: lane === inspectedLane ? inspectedSubject : `Review integration path ${lane + 1}`,
      body: lane === inspectedLane ? 'Check the validation results before publishing the integration.' : '',
      paths: lane === inspectedLane ? [inspectedPath, 'docs/Integration.md'] : undefined,
      parents: [hash(index + 40)], parentLanes: [lane], incomingLanes: tips.map((_, i) => i), hasIncoming: true,
      laneTransitions: [...through(laneCount, lane), { from: lane, to: lane, kind: 'parent' }] }))
  ];
  for (const [index, lane] of [1, 5, inspectedLane, 10].entries()) tips[lane] = hash(index + 40);
  // End one interior path early so the remaining pass-through paths actually bend.
  const earlyEnd = 2;
  for (const lane of [earlyEnd, ...tips.map((_, lane) => lane).reverse().filter(lane => lane !== earlyEnd)]) {
    const count = laneCount - (commits.length - 5);
    const position = count === laneCount || lane < earlyEnd ? lane : lane - 1;
    commits.push({ hash: tips[lane], lane: position, subject: `Start integration path ${lane + 1}`, parents: [], parentLanes: [],
      incomingLanes: Array.from({ length: count }, (_, i) => i), hasIncoming: true,
      laneTransitions: through(count, position, true) });
  }
  await page.evaluate(commits => {
    fixture.repositoryName = 'Integration sample';
    fixture.root = '/workspace/integration-sample';
    fixture.branch = 'feature/integration';
    fixture.upstream = 'origin/feature/integration';
    fixture.headOid = commits[0].hash;
    fixture.ahead = 0;
    fixture.behind = 0;
    fixture.branches = [{ name: fixture.branch, current: true, remote: false, upstream: fixture.upstream, oid: fixture.headOid },
      { name: 'main', current: false, remote: false, oid: commits.at(-1).hash },
      { name: fixture.upstream, current: false, remote: true, oid: fixture.headOid }];
    fixture.tags = [];
    fixture.commitsHasMore = false;
    fixture.commits = commits.map((commit, index) => ({ author: index % 2 ? 'Alex Rivera' : 'Sam Nguyen', refs: [],
      date: `2026-11-18T09:${String(59 - index).padStart(2, '0')}:00Z`, body: '',
      ...commit, paths: commit.paths ?? ['src/integration/Graph.ts'], shortHash: commit.hash.slice(-7) }));
    emit({ type: 'snapshot', payload: fixture });
  }, commits);
  await page.locator('[data-graph-list].graph-compressed').waitFor();
  return { head: commits[0].hash, inspected: commits[3].hash, bend: commits[5].hash, keyboard: commits[4].hash };
}

async function verifyRoundedJoin(page, openSurface) {
  const { head } = await openDenseHistory(page, openSurface);
  // A two-lane fork immediately followed by the 12-lane merge above.
  // The incoming bend must start at the old spacing and end on the new node.
  await page.evaluate(({ top, side, head }) => {
    const [base, ...rest] = fixture.commits;
    fixture.commits = [
      { ...base, hash: top, parents: [head, side], parentLanes: [0, 1],
        laneTransitions: [0, 1].map(to => ({ kind: 'parent', from: 0, to })) },
      { ...base, hash: side, parents: [head], refs: [], lane: 1, hasIncoming: true,
        incomingLanes: [0, 1], parentLanes: [0], laneTransitions: [
          { kind: 'through', from: 0, to: 0 }, { kind: 'parent', from: 1, to: 0 }] },
      { ...base, hasIncoming: true, incomingLanes: [0], refs: [] }, ...rest
    ];
    fixture.headOid = top;
    fixture.branches[0].oid = top;
    emit({ type: 'snapshot', payload: fixture });
  }, { top: hash(1001), side: hash(1002), head });
  const join = page.locator(`[data-commit="${head}"] .incoming[data-lane="1"]`);
  await join.waitFor();
  const result = await join.evaluate(curve => {
    const row = curve.closest('.graph-row');
    const side = row.previousElementSibling.querySelector('.graph-node');
    const node = row.querySelector('.graph-node');
    const end = curve.getPointAtLength(curve.getTotalLength());
    return {
      gap: Math.abs(curve.getPointAtLength(0).x - side.cx.baseVal.value),
      distance: Math.hypot(end.x - node.cx.baseVal.value, end.y - node.cy.baseVal.value),
      sameColor: getComputedStyle(curve).stroke === getComputedStyle(side).fill,
      spacing: side.cx.baseVal.value - node.cx.baseVal.value,
      merge: getComputedStyle(node).fill !== getComputedStyle(node).stroke
    };
  });
  assert.ok(result.gap < .01 && result.distance < .01, 'The rail must connect without gaps, even across a spacing change.');
  assert.equal(result.spacing, 18);
  assert.ok(result.sameColor && result.merge, 'A solid side commit leads to a distinct merge ring.');
}

async function edgeState(row) {
  return row.locator('.graph-edge').evaluateAll(edges => edges.map(edge => {
    const style = getComputedStyle(edge);
    return { lane: Number(edge.dataset.lane), primary: edge.dataset.primary === 'true',
      role: ['through', 'incoming', 'outgoing'].find(role => edge.classList.contains(role)),
      d: edge.getAttribute('d'), ink: [style.stroke, style.strokeOpacity, style.strokeWidth, style.opacity] };
  }));
}

async function rowActionVisible(action) {
  return action.evaluate(element => {
    const style = getComputedStyle(element);
    return element.getBoundingClientRect().width > 0 && style.visibility === 'visible' && Number(style.opacity) > .9;
  });
}

async function verifyGraphAndDetails(page, openSurface) {
  const { head, inspected, bend, keyboard } = await openDenseHistory(page, openSurface);
  const row = hash => page.locator(`[data-commit="${hash}"]`);
  const target = row(inspected);
  const action = target.locator('[data-commit-row-menu]');
  const subject = target.locator('.log-subject strong');
  const list = page.locator('[data-graph-list]');
  const search = page.locator('#graph-search');
  await search.hover();
  assert.match(await list.getAttribute('aria-label'), /compact 12-lane topology/);
  const headRow = row(head);
  assert.equal(await headRow.locator('.graph-node.merge[data-lane="0"]').count(), 1);
  assert.equal(await headRow.getAttribute('data-history-head'), 'true');
  assert.equal(await list.locator('[data-history-head]').count(), 1, 'Only the checked-out commit receives HEAD emphasis.');
  assert.equal(await headRow.locator('.log-merge-mark').count(), 1);
  const mergeLabel = headRow.locator('[data-commit-subject]');
  assert.equal(await mergeLabel.textContent(), 'Merge Request #7961');
  assert.equal(await mergeLabel.getAttribute('data-full-subject'), mergeSubject);
  await mergeLabel.hover();
  const originalPreview = page.locator('.commit-subject-preview');
  await originalPreview.waitFor({ state: 'visible' });
  assert.equal(await originalPreview.textContent(), mergeSubject);
  await page.keyboard.press('Escape');
  await search.hover();
  const date = target.locator('time.log-date');
  const fullTime = await date.getAttribute('title');
  assert.match(fullTime, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(await date.innerText(), fullTime.slice(0, 16), 'History shows the local date and time to the minute without hovering.');
  assert.equal(await date.getAttribute('aria-label'), fullTime);
  const headDate = await headRow.locator('time.log-date').boundingBox();
  const targetDate = await date.boundingBox();
  assert.ok(Math.abs(headDate.x + headDate.width - targetDate.x - targetDate.width) <= 1, 'Dates share a trailing alignment.');
  assert.equal(await row(head).locator('.graph-edge.outgoing').count(), laneCount, 'The octopus merge needs all of its parent edges.');
  assert.equal(await target.locator(`.graph-node[data-lane="${inspectedLane}"]`).count(), 1, 'Lane IDs must be actual topology indices, not palette indices.');
  assert.equal(await row(bend).locator('.graph-edge.through[data-lane="9"]').evaluate(edge => {
    const start = edge.getPointAtLength(0), end = edge.getPointAtLength(edge.getTotalLength());
    return start.x > end.x && end.y > start.y;
  }), true, 'After an interior branch ends, retained lanes must bend into their new slots.');

  const idle = await edgeState(target);
  assert.deepEqual(idle.filter(edge => edge.role === 'through').map(edge => edge.lane),
    [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11], 'Every inactive through lane must remain in the real SVG.');
  assert.deepEqual(idle.filter(edge => edge.role !== 'through').map(edge => [edge.role, edge.lane]),
    [['incoming', inspectedLane], ['outgoing', inspectedLane]]);
  assert.equal(idle.some(edge => edge.primary), false, 'A lane index is not a current-branch marker.');
  assert.ok(idle.every(edge => edge.ink[0] !== 'none' && edge.ink.slice(1).every(value => Number.parseFloat(value) > 0)),
    'Muted lanes must still draw a visible stroke.');
  assert.ok(Number(idle.find(edge => edge.role === 'through').ink[3]) < Number(idle.find(edge => edge.role === 'incoming').ink[3]), 'Through lanes should not dominate connected edges.');
  assert.equal(await action.getAttribute('aria-hidden'), 'true', 'The row keyboard shortcut avoids making every ellipsis another Tab stop.');
  assert.equal(await rowActionVisible(action), false, 'Idle row actions should not compete with commit titles.');
  const titleWidth = (await subject.boundingBox()).width;
  assert.equal(await target.evaluate(element => {
    const subject = element.querySelector('.log-subject');
    const author = element.querySelector('.log-meta .log-author');
    return element.getBoundingClientRect().height === 44 &&
      subject.getBoundingClientRect().bottom <= author.getBoundingClientRect().top + 1 &&
      !!element.querySelector('.log-meta code')?.textContent;
  }), true, 'A 44px row puts the author and hash below the commit title.');

  await subject.hover();
  assert.equal(await target.getAttribute('aria-selected'), 'false', 'Hover must not change the selected commit.');
  assert.equal(await rowActionVisible(action), true);
  assert.equal((await subject.boundingBox()).width, titleWidth, 'Revealing a row action must not resize its subject.');
  const hovered = await edgeState(target);
  for (const [index, edge] of hovered.entries()) {
    assert.equal(edge.d, idle[index].d, 'Hover must not move SVG topology.');
    if (edge.role === 'through') assert.deepEqual(edge.ink, idle[index].ink, 'Hover does not emphasize unrelated through lanes.');
    else assert.notDeepEqual(edge.ink, idle[index].ink, 'Hover emphasizes connected edges.');
  }

  const menu = page.locator('[data-commit-context]');
  await action.click();
  await menu.waitFor();
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  await page.waitForFunction(hash => document.activeElement?.dataset.commit === hash, inspected);
  await search.click();
  assert.equal(await target.getAttribute('aria-selected'), 'true');
  assert.equal(await rowActionVisible(action), true, 'The selected row should retain its affordance without hover or focus.');
  assert.deepEqual(await edgeState(target), hovered, 'Selection keeps the inspected styling and original topology without hover.');

  const details = page.locator('#kivo-log-details');
  const file = details.locator(`[data-commit-file="${inspectedPath}"]`);
  await file.waitFor();
  assert.equal(await details.locator('.commit-detail-head strong').textContent(), inspectedSubject);
  assert.match(await details.locator('.commit-body').textContent(), /Check the validation results/);
  assert.equal(await details.evaluate(element => {
    const summary = element.querySelector('.commit-metadata');
    const files = element.querySelector('.commit-files-panel');
    return Boolean(summary.compareDocumentPosition(files) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      summary.getBoundingClientRect().bottom <= files.getBoundingClientRect().top + 1;
  }), true, 'Commit summary must precede Changed Files within the same details pane.');
  await file.click();
  assert.ok(await page.evaluate(({ hash, path }) => window.__vscodeMessages.some(message => message.type === 'openCommitDiff' &&
    message.hash === hash && message.path === path), { hash: inspected, path: inspectedPath }), 'The re-ordered file tree must still open the exact immutable diff.');

  await page.locator('[data-action="locate-history-head"]').click();
  await page.waitForFunction(hash => document.activeElement?.dataset.commit === hash, head);
  assert.equal(await row(head).getAttribute('aria-selected'), 'true');
  assert.equal(await details.locator('.commit-detail-head strong').textContent(), mergeSubject, 'The detail pane always shows the original subject.');
  await search.focus();
  await page.keyboard.press('Tab');
  // Move focus by keyboard modality, then exercise the keyboard path on a row.
  const next = row(keyboard);
  await next.focus();
  assert.equal(await rowActionVisible(next.locator('[data-commit-row-menu]')), true, 'Keyboard focus reveals the action on an unselected row.');
  await page.keyboard.press('Shift+F10');
  await menu.waitFor();
  await menu.locator('[data-commit-context-action="copy"]').click();
  await menu.waitFor({ state: 'hidden' });
  assert.ok(await page.evaluate(hash => window.__vscodeMessages.some(message => message.type === 'copyCommitHash' && message.hash === hash), keyboard),
    'The keyboard menu must act on the focused commit.');

  const wideGraph = (await target.locator('.graph-svg').boundingBox()).width;
  await page.setViewportSize({ width: 960, height: 500 });
  await page.waitForFunction(({ hash, wideGraph }) => document.querySelector(`[data-commit="${hash}"] .graph-svg`)
    ?.getBoundingClientRect().width < wideGraph, { hash: inspected, wideGraph });
  assert.equal(await target.locator('.graph-edge').count(), idle.length, 'Narrow layouts compress spacing, not topology.');
  assert.ok((await subject.boundingBox()).width >= 88, 'Dense lanes must leave room to read the subject in a narrow History panel.');

  await page.setViewportSize({ width: 400, height: 520 });
  const long = '修复并验证分支和文件历史在窄面板中的完整显示 · preserve every visible detail when the History panel is narrow · END OF SUBJECT';
  await page.evaluate(({ inspected, long }) => {
    fixture.commits = fixture.commits.map(commit => commit.hash === inspected ? { ...commit, subject: long, author: '欧阳明', refs: [{ name: 'feature/long-branch-label-that-must-remain-readable', kind: 'local' }], unpushedTo: 'origin/main' } : commit);
    emit({ type: 'snapshot', payload: fixture });
  }, { inspected, long });
  await page.waitForFunction(hash => document.querySelector(`[data-commit="${hash}"] .log-subject strong`)?.textContent.endsWith('END OF SUBJECT'), inspected);
  assert.ok(await target.evaluate(element => {
    const title = element.querySelector('strong');
    const meta = element.querySelector('.log-meta');
    const bounds = element.getBoundingClientRect();
    const style = getComputedStyle(title);
    return title.getBoundingClientRect().height <= parseFloat(style.lineHeight) + 1 && style.whiteSpace === 'nowrap' && title.scrollWidth > title.clientWidth &&
      ['.log-author', 'code', 'time', '.unpushed-badge', '.graph-ref'].every(selector => {
        const item = meta.querySelector(selector);
        const rect = item.getBoundingClientRect();
        return rect.width > 0 && rect.bottom <= bounds.bottom + 1 && item.scrollWidth <= item.clientWidth + 1;
      });
  }), 'Long titles stay on one line and every key metadata field remains visible on narrow panels.');
  const avatar = target.locator('.commit-author-avatar');
  assert.equal(await avatar.textContent(), '欧');
  assert.equal(await avatar.getAttribute('aria-hidden'), 'true');
  assert.equal(await target.locator('.commit-author-name').textContent(), '欧阳明');
  await subject.hover();
  const preview = page.locator('.commit-subject-preview');
  await preview.waitFor({ state: 'visible' });
  assert.equal(await preview.textContent(), long);
  await page.keyboard.press('Escape');
  await preview.waitFor({ state: 'hidden' });
  await search.hover();
  await search.focus();
  await page.keyboard.press('Tab'); // Enter keyboard focus modality before focusing the virtual row.
  await target.focus();
  await preview.waitFor({ state: 'visible' });
  assert.equal(await preview.textContent(), long);
}

async function verifyFilterDisclosure(page, openSurface) {
  await page.setViewportSize({ width: 960, height: 500 });
  await openSurface('surface=history');
  const search = page.locator('#graph-search');
  const ref = page.locator('select[data-graph-filter="branch"]');
  const trigger = page.getByRole('button', { name: /^Advanced filters/ });
  const badge = trigger.locator('.history-filters-count');
  const panel = page.locator('#kivo-history-filters');
  const author = panel.locator('#graph-author');
  const date = panel.locator('[data-graph-filter="age"]');
  const paths = panel.locator('#graph-path');
  const reset = panel.locator('[data-action="clear-graph-filters"]');
  const list = page.locator('[data-graph-list]');
  const initialCount = await list.getAttribute('aria-setsize');
  const listTop = (await list.boundingBox()).y;
  const [searchRect, refRect, triggerRect] = await Promise.all([search.boundingBox(), ref.boundingBox(), trigger.boundingBox()]);
  const centerY = box => box.y + box.height / 2;
  assert.ok(searchRect && refRect && triggerRect && searchRect.x < refRect.x && refRect.x < triggerRect.x &&
    [refRect, triggerRect].every(box => Math.abs(centerY(searchRect) - centerY(box)) <= 2),
    'Narrow History must keep Search, All refs, and Advanced filters visible in order on the same row.');
  assert.equal(await page.locator('.log-filter-bar').evaluate(bar => {
    const controls = [...bar.querySelectorAll('.graph-search, .history-ref-select, .history-filters-trigger')];
    const borders = controls.map(control => getComputedStyle(control).borderTop);
    const heights = controls.map(control => control.getBoundingClientRect().height);
    return borders[0].startsWith('1px solid ') && new Set(borders).size === 1 && new Set(heights).size === 1;
  }), true, 'The three History filter controls use one height and border treatment.');
  assert.equal(await ref.locator('option:checked').textContent(), 'All refs');
  assert.equal(await ref.locator('option[value="v1.0.0"]').count(), 1, 'The native selector also includes tags.');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(await trigger.getAttribute('aria-controls'), 'kivo-history-filters');
  assert.equal(await panel.isVisible(), false);

  await trigger.press('Enter');
  await panel.waitFor();
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  assert.equal((await list.boundingBox()).y, listTop, 'The disclosure overlays instead of adding a second toolbar row.');
  assert.equal(await panel.locator('select[data-graph-filter="branch"]').count(), 0, 'The ref is not an advanced filter.');
  assert.deepEqual(await panel.locator('.graph-filter > span').allTextContents(), ['Author', 'Date', 'Paths']);
  assert.equal(await reset.isDisabled(), true, 'Reset does not imply active filters when the inputs are empty.');
  assert.equal(await author.evaluate(element => element === document.activeElement), true);
  await page.keyboard.insertText('jarvan.jiang');
  await page.waitForFunction(initial => {
    const list = document.querySelector('[data-graph-list]');
    const count = Number(list.getAttribute('aria-setsize'));
    return list.getAttribute('aria-busy') === 'false' && count > 0 && count < Number(initial);
  }, initialCount);
  const selected = await page.locator('.graph-row.selected').getAttribute('data-commit');
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(await trigger.evaluate(element => document.activeElement === element), true);
  assert.equal(await badge.textContent(), '1', 'An active advanced filter stays discoverable while its controls are hidden.');
  assert.equal(await page.locator('.graph-row.selected').getAttribute('data-commit'), selected);
  await trigger.click();
  assert.equal(await author.inputValue(), 'jarvan.jiang', 'Closing Filters must not clear its active values.');
  await reset.click();
  assert.equal(await author.inputValue(), '');
  assert.equal(await list.getAttribute('aria-setsize'), initialCount);
  await search.click();
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await search.evaluate(element => document.activeElement === element), true, 'Outside dismissal does not steal focus.');

  await ref.selectOption('origin/master');
  assert.equal(await ref.inputValue(), 'origin/master');
  assert.equal(await badge.isVisible(), false, 'The current ref does not count as an advanced filter.');
  assert.equal(await panel.isVisible(), false, 'Changing the ref does not open Advanced filters.');
  assert.deepEqual(await page.evaluate(() => window.__vscodeMessages
    .filter(message => ['setHistoryRef', 'checkout', 'checkoutRevision'].includes(message.type)).map(({ type, branch }) => [type, branch])),
    [['setHistoryRef', 'origin/master']], 'Browsing a ref requests History without checking out anything.');
  await trigger.click();
  assert.equal(await reset.isEnabled(), true, 'Reset is available even when only the ref has changed.');
  await search.fill('test');
  assert.equal(await badge.isVisible(), false, 'The text search does not count as an advanced filter.');
  await trigger.click();
  await author.fill('jarvan.jiang');
  await date.selectOption('7d');
  await paths.fill('src');
  assert.equal(await badge.textContent(), '3');
  await reset.click();
  assert.deepEqual(await Promise.all([search.inputValue(), ref.inputValue(), author.inputValue(), date.inputValue(), paths.inputValue()]), ['', '', '', 'all', '']);
  assert.equal(await badge.isVisible(), false);
  assert.equal(await page.evaluate(() => window.__vscodeMessages.filter(message => message.type === 'setHistoryRef').at(-1)?.branch), '');

  await page.setViewportSize({ width: 360, height: 130 });
  await openSurface('surface=history');
  await page.evaluate(() => { document.body.dataset.locale = 'zh'; });
  await page.locator('[data-action="toggle-history-filters"]').click();
  assert.equal(await page.getByRole('button', { name: '高级筛选' }).getAttribute('aria-expanded'), 'true');
  assert.equal(await search.getAttribute('placeholder'), '搜索提交或哈希');
  assert.equal(await ref.locator('option:checked').textContent(), '所有引用');
  assert.deepEqual(await panel.locator('.graph-filter > span').allTextContents(), ['作者', '日期', '路径']);
  assert.equal(await reset.textContent(), '重置');
  const panelRect = await panel.boundingBox();
  assert.ok(panelRect && panelRect.x >= 0 && panelRect.y >= 0 && panelRect.x + panelRect.width <= 360 && panelRect.y + panelRect.height <= 130,
    'The advanced panel must stay inside a short, narrow viewport.');
  assert.equal(await panel.evaluate(element => element.scrollHeight > element.clientHeight), true, 'Clipped controls remain scrollable.');
}

async function verifyHistoryDensity(page, openSurface) {
  const { head, inspected } = await openDenseHistory(page, openSurface);
  // Leave the auto-selected HEAD before replacing its fixture details. Clicking
  // an already selected commit can otherwise reuse its first details response.
  await page.locator(`[data-commit="${inspected}"]`).click();
  await page.setViewportSize({ width: 1080, height: 480 });
  const branch = 'feature/20261125-keaton';
  const worktree = '/workspace/integration-linked';
  const subject = 'fix: Keep the entire original History subject readable when inspecting long integration branches in a linked worktree';
  const explanation = '  Preserve intentional indentation.\n\nShow the complete commit explanation.';
  const localNames = ['main', ...Array.from({ length: 16 }, (_, index) =>
    `feature/release/${20261108 + index}-reconciliation-${index + 1}`)];
  await page.evaluate(({ branch, worktree, subject, explanation, head, localNames }) => {
    fixture.branch = branch;
    fixture.upstream = undefined;
    fixture.branches = [
      { name: branch, current: true, remote: false, oid: head, worktreePath: worktree },
      ...localNames.map((name, index) => ({ name, current: false, remote: false, oid: fixture.commits[1].hash,
        ...(index === 1 ? { upstream: `origin/${name}`, behind: 2, ahead: 1 } : {}),
        ...(index === 2 ? { upstream: `origin/${name}`, upstreamGone: true, worktreePath: `${worktree}-sibling` } : {}) }))
    ];
    fixture.commits[0] = { ...fixture.commits[0], subject, body: `${subject}\n\n${explanation}`,
      paths: ['src/integration/LinkedWorktreeConfiguration.ts', 'docs/ReleaseIntegrationNotes.md'],
      refs: [{ name: branch, kind: 'local', current: true }] };
    emit({ type: 'snapshot', payload: fixture });
  }, { branch, worktree, subject, explanation, head, localNames });
  await page.locator(`[data-commit="${head}"]`).click();
  const details = page.locator('#kivo-log-details');
  const title = details.locator('.commit-detail-head strong');
  const body = details.locator('.commit-body');
  await details.locator('[data-commit-file="src/integration/LinkedWorktreeConfiguration.ts"]').waitFor();
  assert.equal(await title.textContent(), subject);
  assert.equal(await title.getAttribute('title'), subject);
  assert.equal(await body.textContent(), explanation, 'Remove only the repeated subject line and its separator from a raw %B message.');
  if (process.env.KIVO_CAPTURE_DIR) {
    await mkdir(process.env.KIVO_CAPTURE_DIR, { recursive: true });
    await details.locator('[data-commit-detail-splitter]').press('Shift+ArrowDown');
    await details.locator('[data-commit-detail-splitter]').press('Shift+ArrowDown');
    await page.locator('#graph-search').focus();
    await page.mouse.move(2, 2);
    await page.screenshot({ path: path.join(process.env.KIVO_CAPTURE_DIR, 'history-worktree-density.png'), animations: 'disabled' });
  }
  for (const [raw, expected] of [
    [`${subject}\r\n \t\r\n${explanation.replaceAll('\n', '\r\n')}`, explanation],
    [subject, ''],
    [`${subject} with a distinct first line\n\n${explanation}`, `${subject} with a distinct first line\n\n${explanation}`],
    [`Commit summary appears later:\n${subject}`, `Commit summary appears later:\n${subject}`]
  ]) {
    await page.evaluate(raw => {
      emit({ type: 'commitDetails', payload: { ...fixture.commits[0], body: raw,
        files: fixture.commits[0].paths.map(path => ({ path, status: 'M' })) } });
    }, raw);
    if (expected) assert.equal(await body.textContent(), expected);
    else assert.equal(await body.count(), 0, 'A subject-only message does not create an empty body section.');
  }

  await page.setViewportSize({ width: 760, height: 480 });
  const splitter = page.locator('[data-log-splitter]');
  const current = page.locator('.log-branch-row.current');
  await splitter.press('Home');
  assert.equal(await current.locator('.checkout-branch-label').textContent(), branch);
  assert.equal(await current.getAttribute('title'), `Show ${branch} history · Right-click for branch actions`);
  assert.equal(await current.locator('.log-branch-head').textContent(), 'HEAD');
  assert.equal(await current.locator('.branch-publish-status').textContent(), 'No upstream');
  assert.equal(await current.locator('.worktree-badge').getAttribute('title'), worktree);
  assert.equal(await page.locator('[data-branch-group-section="local"] [data-log-branch]').count(), 17);
  assert.equal(await current.evaluate(row => {
    const label = row.querySelector('.checkout-branch-label');
    const tail = label.querySelector('.log-branch-tail');
    const badge = row.querySelector('.log-branch-status');
    return tail.getBoundingClientRect().height <= parseFloat(getComputedStyle(tail).lineHeight) + 1 &&
      label.getBoundingClientRect().bottom <= badge.getBoundingClientRect().top + 1 &&
      row.scrollWidth <= row.clientWidth + 1;
  }), true, 'At minimum branch width, the complete tail fits on one line above visible, non-clipping badges.');
  const short = page.locator(`[data-log-branch="${localNames[0]}"]`);
  assert.equal(await short.evaluate(row => Math.abs(row.querySelector('.checkout-branch-label').getBoundingClientRect().top -
    row.querySelector('.log-branch-status').getBoundingClientRect().top) <= 4), true,
  'When a name and its status fit together, keep the row compact.');
  const tracked = page.locator(`[data-log-branch="${localNames[1]}"]`);
  assert.equal(await tracked.locator('.checkout-branch-label').textContent(), localNames[1], 'The full ref remains in the accessible row text.');
  assert.ok(await tracked.locator('.checkout-branch-label').evaluate(label => label.getBoundingClientRect().height <= parseFloat(getComputedStyle(label).lineHeight) + 1), 'A long path stays on one line in the branch list.');
  assert.match(await tracked.locator('.branch-sync-indicator').getAttribute('title'), /2 incoming, 1 outgoing/);
  const gone = page.locator(`[data-log-branch="${localNames[2]}"]`);
  assert.equal(await gone.locator('.branch-publish-status').textContent(), 'Remote missing');
  assert.equal(await gone.locator('.worktree-badge').getAttribute('title'), `${worktree}-sibling`);

  await splitter.press('End');
  const search = page.locator('#graph-search');
  const ref = page.locator('.history-ref-select');
  const trigger = page.getByRole('button', { name: 'Advanced filters' });
  const [searchBox, refBox, triggerBox] = await Promise.all([search.boundingBox(), ref.boundingBox(), trigger.boundingBox()]);
  assert.ok(Math.abs(searchBox.y + searchBox.height / 2 - (refBox.y + refBox.height / 2)) <= 1 &&
    Math.abs(searchBox.y + searchBox.height / 2 - (triggerBox.y + triggerBox.height / 2)) <= 1,
  'Search, ref, and Filters stay on one line in the resized 760px History layout.');
  assert.equal(await search.evaluate(input => {
    const style = getComputedStyle(input);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${style.fontSize} ${style.fontFamily}`;
    return input.clientWidth >= ctx.measureText(input.placeholder).width + 2;
  }), true, 'The actual placeholder fits in the remaining search width.');
  await short.press('Enter');
  assert.equal(await page.evaluate(() => window.__vscodeMessages.filter(message => message.type === 'setHistoryRef').at(-1)?.branch), localNames[0],
    'Keyboard browsing still sends the exact full ref.');
}

export async function verifyHistoryPresentation(page, openSurface) {
  const viewport = page.viewportSize();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await verifyFilterDisclosure(page, openSurface);
    await verifyRoundedJoin(page, openSurface);
    await verifyGraphAndDetails(page, openSurface);
    await verifyHistoryDensity(page, openSurface);
    console.log('History presentation passed: dense topology, lane hierarchy, row actions, branch and search fit, and exact commit details.');
  } finally {
    await page.emulateMedia({ reducedMotion: null });
    await page.setViewportSize(viewport);
  }
}

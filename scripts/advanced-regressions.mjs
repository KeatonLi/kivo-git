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
  await page.locator(".file-row [data-file-menu]").first().click({force:true});
  await page.locator("[data-file-context-action=timeline]").click();
  assert.equal(await page.evaluate(() => window.__vscodeMessages.at(-1).mode), "timeline");
  await page.setViewportSize({ width: 265, height: 535 });
  await open('surface=changes&state=grouped');
  await page.waitForFunction(() => {
    const tree = document.querySelector('.commit-changes-tree').getBoundingClientRect();
    const files = [...document.querySelectorAll('[data-file-row]')];
    return files.length >= 3 && files[2].getBoundingClientRect().bottom <= tree.bottom + 1;
  }, undefined, { timeout: 3000 });
  assert.ok(await page.locator('.file-name').first().evaluate(el => el.scrollWidth <= el.clientWidth + 1),
    'The directory must yield to the file name in a narrow sidebar.');
  await verifyFilePanel(page);
  await page.setViewportSize(viewport);
  console.log('History action menus passed.');
}

async function verifyFilePanel(page) {
  await page.goto('about:blank');
  await page.setContent('<header></header><main></main>');
  await page.evaluate(() => {
    window.requests = [];
    window.acquireVsCodeApi = () => ({ postMessage: m => window.requests.push(m) });
  });
  await page.addStyleTag({path:'media/file-panel.css'});
  await page.addScriptTag({path:'media/file-panel.js'});
  const last = () => page.evaluate(() => window.requests.at(-1));
  const load = data => page.evaluate(data => {
    for (const payload of [{type:'loading', mode:data.type, file:'a',draft:'Draft'},data,{type:'idle'}]) {
      window.dispatchEvent(new MessageEvent('message',{data:payload}));
    }
  },data);
  assert.equal((await last()).type,'ready');
  await load({type:'timeline',items:['a','b'].map(hash=>({hash,author:'Test',subject:'<x>',date:'2026-01-01',path:'a',status:'M'}))});
  assert.equal(await page.locator('nav [aria-pressed=true]').textContent(), 'File History');
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.getByText('Compare from…').last().click();
  await page.getByText('Compare from b').click();
  assert.deepEqual(await last(),{type:'diff',index:0,hash:'a',from:'b'});
  await load({type:'blame',line:251,rows:Array.from({length:251},(_,i)=>({hash:'abcd',author:'Test',email:'test@example.test',subject:'Message',date:100,line:i+1,content:'line '+i}))});
  assert.equal(await page.locator('.active code').textContent(),'line 250');
  await page.getByRole('searchbox').fill('line 100');
  assert.equal(await page.locator('.line').count(),1);
  await page.locator('.hash').click();
  assert.equal((await last()).hash,'abcd');
  await load({type:'hunks',branch:'main',hunks:['@@ a\n+first','@@ b\n+second']});
  assert.ok(await page.getByText('Commit 0 of 2 hunks').isDisabled());
  await page.getByRole('checkbox').last().check();
  await page.getByText('Commit 1 of 2 hunks').click();
  assert.deepEqual(await last(),{type:'submit',ids:[1],message:'Draft'});
}

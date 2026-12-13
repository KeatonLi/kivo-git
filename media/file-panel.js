'use strict';
const api = acquireVsCodeApi();
const header = document.querySelector('header');
const main = document.querySelector('main');
const tabs = { timeline: 'File History', blame: 'Blame', hunks: 'Commit Hunks' };
let draft = '', mode, busy = false, from, scroll = 0;
function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function button(label, click, cls) {
  const el = node('button', label, cls);
  el.onclick = click;
  return el;
}
function post(type, data = {}) {
  if (busy) return;
  busy = true;
  api.postMessage({ type, ...data });
}
function load(tab, more = false) {
  scroll = more ? window.scrollY : 0;
  post('load', { mode: tab, more });
}
function showHash(row) {
  const el = button(row.hash.slice(0,8), () => post('show', {hash:row.hash}), 'hash');
  el.title = row.hash + '\nShow in History';
  return el;
}
function timeline(data) {
  if (!data.append) from = undefined;
  if (!data.items.length) main.append(node('p','No commits for this path on HEAD.'));
  data.items.forEach((r,index) => {
    const row = node('article',null,'revision');
    if (from === r.hash) row.classList.add('origin');
    const info = { index, hash:r.hash };
    const line = node('div',null,'bar');
    line.append(showHash(r), node('strong',r.subject), node('small',r.author + ' · ' + new Date(r.date).toLocaleString()));
    const actions = node('div',null,'bar actions');
    actions.append(button('Diff', () => post('diff',info)),
      button('Compare with working tree', () => post('diff',{...info,working:true})));
    if (r.status !== 'D') actions.append(button('Open revision', () => post('open',info)));
    actions.append(button(!from ? 'Compare from…' : from === r.hash ? 'Cancel comparison' : 'Compare from ' + from.slice(0,8), () => {
      if (from && from !== r.hash) return post('diff',{...info,from});
      from = from ? undefined : r.hash;
      const top = window.scrollY;
      main.replaceChildren();
      timeline({...data, append:true});
      window.scrollTo(0,top);
    }), button('Copy hash', () => post('copy',info)));
    const path = node('p');
    path.append(node('span',r.status,'status'), (r.previous ? r.previous + ' → ' : '') + r.path);
    row.append(line,path,actions);
    main.append(row);
  });
  if (data.more) main.append(button('Load older revisions', () => load(mode,true),'primary'));
  window.scrollTo(0,data.append ? scroll : 0);
}
function blame({rows,line}) {
  const size = 250;
  let page = Math.floor((Math.min(rows.length || 1,line)-1)/size), matches = rows;
  const search = node('input'), jump = node('input'), tools = node('div',null,'bar');
  search.type = 'search';
  search.setAttribute('aria-label','Search blame');
  search.placeholder = 'Author, hash, subject or code';
  jump.type = 'number';
  jump.setAttribute('aria-label','Go to line');
  jump.min = 1;
  jump.max = rows.length;
  jump.placeholder = 'Line';
  const count = node('small');
  const prev = button('Previous', () => { page--; render(); });
  const next = button('Next', () => { page++; render(); });
  tools.append(search,jump,prev,count,next);
  const table = node('div',null,'code');
  main.append(tools,table);
  function render() {
    table.replaceChildren();
    const start = page*size, end = Math.min(start+size,matches.length);
    count.textContent = end ? (start+1) + '–' + end + ' / ' + matches.length : 'No lines';
    prev.disabled = !page;
    next.disabled = end >= matches.length;
    for (const r of matches.slice(start,end)) {
      const local = /^0+$/.test(r.hash);
      const row = node('div',null,'line' + (line === r.line ? ' active' : ''));
      row.title = local ? 'Uncommitted' : [r.author + ' ' + r.email, new Date(r.date*1000).toLocaleString(),r.subject,'Original line ' + r.original].join('\n');
      row.append(local ? node('small','Local') : showHash(r), node('span',local ? 'Uncommitted' : r.author),
        node('small',local ? '' : new Date(r.date*1000).toLocaleDateString()), node('small',r.line),node('code',r.content));
      table.append(row);
    }
    const selected = table.querySelector('.active');
    if (selected) table.scrollTop = selected.offsetTop - table.clientHeight / 2;
  }
  search.oninput = () => {
    page = 0;
    const q = search.value.trim().toLowerCase();
    matches = q ? rows.filter(r => [r.author,r.email,r.hash,r.subject,r.content].some(v=>v.toLowerCase().includes(q))) : rows;
    render();
  };
  jump.onchange = () => {
    if (!jump.value || !jump.checkValidity()) return;
    line = Number(jump.value);
    search.value = '';
    matches = rows;
    page = Math.floor((line-1)/size);
    render();
  };
  render();
}
function hunks(data) {
  const ids = new Set();
  const message = node('textarea');
  message.value = draft;
  message.placeholder = 'Commit message';
  message.setAttribute('aria-label',message.placeholder);
  const submit = button('', () => post('submit',{ids:[...ids],message:draft}),'primary');
  function update() {
    draft = message.value;
    submit.disabled = !ids.size || !draft.trim();
    submit.textContent = 'Commit ' + ids.size + ' of ' + data.hunks.length + ' hunks';
  }
  message.oninput = update;
  update();
  const summary = node('section');
  summary.append(node('strong',data.branch + ' · ' + (data.staged ? 'Staged changes only' : 'Working tree changes')),
    node('p','Unchecked changes stay in place. Other files are excluded.'),message,submit);
  main.append(summary);
  data.hunks.forEach((h,i) => {
    const block = node('article'), label = node('label'), box = node('input'), patch = node('pre');
    box.type = 'checkbox';
    box.onchange = () => { if (box.checked) ids.add(i); else ids.delete(i); update(); };
    const [title,...lines] = h.split('\n');
    label.append(box,node('code',title));
    for (const l of lines) patch.append(node('div',l,l.startsWith('+') ? 'add' : l.startsWith('-') ? 'remove' : ''));
    block.append(label,patch);
    main.append(block);
  });
}
window.addEventListener('message', ({data}) => {
  if (data.type === 'idle') { busy = false; return; }
  if (data.type === 'loading') {
    mode = data.mode;
    draft = data.draft ?? draft;
    const title = node('strong',data.file);
    title.title = data.file;
    const nav = node('nav');
    for (const [key,label] of Object.entries(tabs)) {
      const tab = button(label,()=>load(key));
      tab.setAttribute('aria-pressed',String(key === mode));
      nav.append(tab);
    }
    header.replaceChildren(title,nav,button('Refresh',()=>load(mode)));
    main.replaceChildren(node('p','Loading…'));
    return;
  }
  main.replaceChildren();
  if (data.type === 'timeline') timeline(data);
  if (data.type === 'blame') blame(data);
  if (data.type === 'hunks') hunks(data);
  if (data.type === 'error') main.append(node('p',data.message,'error'),button('Retry',()=>load(mode)));
  if (data.type === 'done') {
    draft = '';
    main.append(node('p','Selected hunks committed locally.'),button('Review remaining changes',()=>load(mode)));
  }
});
post('ready');

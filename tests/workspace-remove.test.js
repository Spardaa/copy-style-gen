// 从真实的详情、提交与目录读回走到列表。云端只接本地 SDK 和内存 HTTP 模拟。
'use strict';
const assert = require('assert').strict;
const page = require('./workspace-app');
const mock = require('./cos-mock');
const plain = value => JSON.parse(JSON.stringify(value));

function library(options) {
  const p = page(options);
  const grid = p.el('grid');
  Object.defineProperty(p.el('listing'), 'innerHTML', {
    set(html) { this.html = html; grid.innerHTML = ''; }, get() { return this.html; }
  });
  p.ids = () => Array.from(grid.innerHTML.matchAll(/data-do="detail" data-id="([^"]+)"/g), m => m[1]);
  p.confirmations = [];
  p.box.confirm = message => { p.confirmations.push(message); return p.agree; };
  p.agree = true;
  p.foot = () => p.el('sheetFoot').innerHTML;
  p.open = id => {
    assert(p.ids().includes(id));
    p.click('detail', id);
    assert.match(p.foot(), /data-do="removeItem"[^>]*>移除</);
  };
  return p;
}

async function until(p, done) {
  for (let i = 0; i < 100 && !done(); i++) await p.later();
  assert(done(), '等待界面完成');
}

async function add(client, id, kind) {
  const item = {id, kind, tags:['blue']};
  const op = client.begin(client.current(), [id]);
  if (kind === 'title' || kind === 'body') item.original = item.text = '测试' + id;
  else {
    item.name = '样本' + id;
    const video = kind === 'video';
    assert(client.attach(op, { video, source:new Blob(['source'], {type:video ? 'video/mp4' : 'image/png'}),
      [video ? 'cover' : 'thumb']:new Blob(['small'], {type:'image/jpeg'}) }));
  }
  assert.equal((await client.save(op, {type:'item', create:true, item})).state, 'saved');
}

async function cloud() {
  const net = mock.mock(), methods = [];
  const p = library({beforeApp(box) {
    box.btoa = btoa;
    box.fetch = (url, options) => { methods.push(options.method); return net.fetch(url, options); };
    box.localStorage.setItem('ssorcon.cos.config', JSON.stringify(mock.config));
  }});
  const W = p.box.Workspace, key = v => W.cos.catalog + W.sync.filename(v);
  const store = p.store = W.cos.store(W.cos.connect(mock.config));
  const other = p.otherClient();
  net.objects.set(key(0), new Blob([JSON.stringify(W.catalog.initial())]));
  assert.equal((await other.read()).state, 'ready');
  for (const kind of ['title','image','template','video','body']) await add(other, kind + '1', kind);
  p.tabs[1].click();
  await until(p, () => p.ids().length === 5);
  assert(p.sync.cloud);
  for (const id of ['video1','template1','title1','body1']) p.click('mark', id);
  p.click('tag','blue');
  p.click('type','video');
  p.open('video1');
  const previous = plain(await store.get(5)), objects = new Map(net.objects);
  const puts = () => net.calls.filter(q => q.op === 'put');
  const count = puts().length;
  p.agree = false;
  p.click('removeItem');
  assert.match(p.confirmations[0], /所有设备.*消失.*云端.*文件.*保留.*不.*删除/);
  assert(!p.el('sheet').hidden);
  assert.equal(puts().length, count);
  // 写成后读回受阻，暂离再核对只认领原提交。
  let denied = true;
  net.handle = (q, run) => denied && q.op === 'get' && q.key === key(6) ? net.error('AccessDenied',403) : run();
  p.agree = true;
  p.click('removeItem'); p.click('removeItem');
  await until(p, () => p.foot().includes('重新核对'));
  const op = p.reports.at(-1);
  assert.equal(op.state, 'uncertain');
  assert.deepEqual(plain(op.itemIds), ['video1']);
  assert.deepEqual(plain(op.fileIds), []);
  assert.deepEqual(p.ids(), ['video1']);
  assert.match(p.el('bar').innerHTML, /标记 4/);
  p.click('later');
  assert.match(p.el('libraryState').innerHTML, /移除.*待确认.*继续核对/);
  denied = false;
  p.click('resume',op.operationId);
  p.click('check');
  await until(p, () => p.el('sheet').hidden);
  const next = plain(await store.get(6));
  assert.equal(next.operation, op.operationId);
  assert.deepEqual(next, {...previous, parent:5, version:6, operation:op.operationId,
    operations:{...previous.operations,[op.operationId]:6}, items:previous.items.filter(a => a.id !== 'video1')});
  assert.deepEqual(plain(await store.get(5)), previous);
  assert.equal(net.objects.size, objects.size + 1);
  for (const [path, blob] of objects) assert(net.objects.get(path) === blob);
  assert.equal(puts().length, count+1);
  assert.equal(puts().at(-1).key, key(6));
  assert.equal(puts().at(-1).guard, 'true');
  assert(puts().at(-1).signed);
  assert.equal(p.el('total').textContent, '4 条');
  assert.deepEqual(p.ids(), []);
  assert.match(p.el('browseTools').innerHTML, /data-id="video"[^>]*aria-selected="true"[^>]*aria-label="视频 0 条"/);
  assert.match(p.el('browseTools').innerHTML, /data-id="blue"[^>]*aria-pressed="true"/);
  assert.match(p.el('bar').innerHTML, /标记 3/);
  p.click('openMarks');
  assert.match(p.el('marks').innerHTML, /样本template1[\s\S]*测试title1[\s\S]*测试body1/);
  assert.doesNotMatch(p.el('marks').innerHTML, /样本video1/);
  p.click('close');
  assert.equal((await other.read()).state, 'ready');
  assert.deepEqual(plain(other.current()), next);
  assert.equal((await other.inventory()).length, 0, '已登记过的完整文件不能被当成未登记素材');
  p.click('reset');
  assert.deepEqual(p.ids(), next.items.map(a => a.id));
  for (const id of ['image1','template1','body1','title1']) {
    p.open(id);
    p.click('removeItem');
    await until(p, () => p.el('sheet').hidden);
    assert(!p.ids().includes(id));
  }
  assert.equal(p.el('total').textContent, '0 条');
  assert.equal(puts().length, count+5);
  assert(!methods.includes('DELETE'));
  assert.equal(p.logs.length, 0);
}

async function pair() {
  const p = library(), {click,el} = p;
  p.replies.push('# 测试标题\n> 第一行\n> 第二行\n> 第三行',
    JSON.stringify({title:{color:['blue'],style:[]},body:{color:['green'],style:[]}}));
  await el('genBtn').onclick();
  await p.action('store').onclick();
  p.action('viewPair').onclick();
  await p.later();
  const [title, body] = p.items();
  assert.equal(title.origin.operationId, body.origin.operationId);
  click('copyItem',title.id); await p.later();
  assert.deepEqual(p.clipboard,[title.text]);
  assert(el('sheet').hidden);
  click('mark',body.id); click('mark',title.id);
  assert(el('sheet').hidden);
  assert.match(el('bar').innerHTML, /标记 2/);
  // 从卡片标签行的非按钮区域委托到原「查看」按钮，关闭时归还焦点。
  const open = el('view-title');
  open.dataset = {do:'detail',id:title.id};
  const tile = {querySelector: selector => selector.includes('detail') ? open : null};
  el('library').click({target:{closest: selector => selector === '.tile' ? tile : null}});
  assert.equal(el('sheetTitle').textContent, '标题详情');
  click('close');
  assert.equal(p.box.document.activeElement, open);
  p.open(title.id);
  click('phrase'); el('pattern').value = '试试{颜色}'; click('savePhrase'); await p.later();
  const previous = plain(await p.store.get(2)), storage = plain(p.storage);
  assert.equal(previous.items[0].text,'试试{颜色}');
  click('removeItem'); await p.later();
  assert.match(p.confirmations[0], /本页/);
  assert.deepEqual(p.items(),[body]);
  assert.deepEqual(p.ids(),[body.id]);
  assert.deepEqual(plain(await p.store.get(2)),previous);
  const records = JSON.parse(storage['ssorcon.marks']);
  assert.deepEqual(records.map(r => r.id),[body.id,title.id]);
  assert.deepEqual(plain(p.storage),{...storage,'ssorcon.marks':JSON.stringify([records[0]])});
  assert.equal(p.requests.length,2);
  assert.equal(p.sync.current().version,3);
  assert.match(el('bar').innerHTML,/标记 1/);
  click('copyMarks'); await p.later();
  assert.equal(p.clipboard.at(-1),body.text);
  assert.equal(p.box.Workspace.catalog.impact(p.sync.current(),'blue').items.length,0);
  assert.equal(p.box.Workspace.catalog.impact(p.sync.current(),'green').items.length,1);
  assert(p.action('store').disabled);
  p.tabs[0].click();
  const remaining = el('[data-do="detail"][data-id="' + body.id + '"]');
  remaining.scrollIntoView = () => {};
  p.action('viewPair').onclick(); await p.later();
  assert.equal(p.box.document.activeElement,remaining);
}

async function conflict() {
  const writes = [];
  const p = library({intercept(method, v, run) { if (method === 'create') writes.push(v); return run(); }});
  const other = p.otherClient();
  await other.read();
  await add(other,'a','title');
  await add(other,'b','body');
  p.tabs[1].click(); await p.later();
  const update = async change => {
    const op = other.begin(other.current(), ['a']);
    assert.equal((await other.save(op,change)).state,'saved');
  };
  p.open('a');
  await update({type:'item',item:{...other.current().items[1],tags:['green']}});
  p.click('removeItem'); await p.later();
  assert.match(p.foot(),/另一台设备.*改过[\s\S]*蓝色[\s\S]*绿色[\s\S]*取消.*仍然移除/);
  p.click('remote'); await p.later();
  assert(p.el('sheet').hidden);
  assert.deepEqual(writes,[1,2,3]);
  assert.deepEqual(p.items(),plain(other.current().items));
  p.open('a');
  await update({type:'tag',id:'green',name:'新绿'});
  p.click('removeItem'); await p.later();
  assert.match(p.foot(),/新绿[\s\S]*仍然移除/);
  const operation = p.reports.at(-1).operationId;
  // 用户看差异时另一端再改，必须再让用户选择。
  await update({type:'item',item:{...other.current().items[1],text:'新版{颜色}'}});
  p.click('redo'); await p.later();
  assert.match(p.foot(),/新版\{颜色\}[\s\S]*仍然移除/);
  assert.deepEqual(writes,[1,2,3,4,5]);
  await add(other,'c','title');
  p.click('redo'); await p.later();
  assert(p.el('sheet').hidden);
  assert.equal(p.sync.current().operation,operation);
  assert.deepEqual(p.items(),plain(other.current().items.filter(a => a.id !== 'a')));
  assert.deepEqual(writes,[1,2,3,4,5,6,7]);
  p.open('c');
  await other.read();
  await other.save(other.begin(other.current(),['c']), {type:'remove',id:'c'});
  p.click('removeItem'); await p.later();
  assert.match(p.foot(),/已.*移除/);
  assert.doesNotMatch(p.foot(),/仍然移除/);
  p.click('close');
  assert.deepEqual(writes,[1,2,3,4,5,6,7,8]);
}

async function foreground() {
  let visible;
  const p = library({beforeApp(box) {
    const doc = box.document, listen = doc.addEventListener;
    doc.addEventListener = (name, fn) => {
      if (name === 'visibilitychange') visible = fn;
      listen(name,fn);
    };
  }});
  const other = p.otherClient();
  await other.read();
  await add(other,'t','title');
  p.tabs[1].click(); await p.later();
  p.click('mark','t');
  p.open('t');
  await other.save(other.begin(other.current(),['t']), {type:'remove',id:'t'});
  visible(); await p.later();
  assert.match(p.el('sheetBody').innerHTML,/另一台设备.*移除/);
  assert.doesNotMatch(p.el('sheetBody').innerHTML + p.foot(),/copyItem|mark|saveTags|removeItem/);
  assert.match(p.el('bar').innerHTML,/标记 0/);
  p.click('close');
  assert.equal(p.sync.current().version,2);
}

(async () => {
  for (const test of [pair,cloud,conflict,foreground]) {
    await test();
    console.log('workspace remove passed',test.name);
  }
})().catch(e => { console.error(e); process.exitCode = 1; });

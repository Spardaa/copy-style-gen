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

async function cloudPage() {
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
  return {net, methods, p, key, store, other};
}

async function cloud() {
  const {net, methods, p, key, store, other} = await cloudPage();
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
  const grid = p.el('grid'), insert = grid.insertAdjacentHTML;
  let draws = 0;
  grid.insertAdjacentHTML = function (...args) { draws++; insert.apply(this,args); };
  p.click('remote'); await p.later();
  assert(p.el('sheet').hidden);
  assert.equal(draws,1);
  assert.match(grid.innerHTML,/绿色/);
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

// 只冻结列目录的 XML。GET 和带防覆盖头的 PUT 始终访问同一份实时对象。
async function laggingPage() {
  const env = await cloudPage(), {p,net,other} = env;
  await add(other,'old','title');
  let xml;
  const lag = {left:0, count:0, elapsed:0};
  net.handle = async (q,run) => {
    if (q.op !== 'list' || q.prefix !== p.box.Workspace.cos.catalog) return run();
    if (lag.left > 0) { lag.count++; lag.left--; return new Response(xml); }
    xml = await (await run()).text();
    return new Response(xml);
  };
  const history = [];
  for (const id of ['libraryState','sheetFoot']) {
    const node = p.el(id);
    let html = node.innerHTML;
    Object.defineProperty(node,'innerHTML',{get() { return html; }, set(s) { history.push(s); html = s; }});
  }
  p.tabs[1].click();
  await until(p, () => p.ids().includes('old'));
  const schedule = p.box.setTimeout;
  p.box.Date = class extends Date { static now() { return 1700000000000 + lag.elapsed; } };
  p.box.setTimeout = (fn,ms) => {
    if (lag.count && ms > 0 && ms < 2400) {
      lag.elapsed += ms;
      return setImmediate(fn);
    }
    return schedule(fn,ms);
  };
  function healthy() {
    assert.match(p.el('libraryState').innerHTML,/云端 · 可用/);
    assert(!history.some(s => /保存失败|请依次检查配置|q-signature|fakeSecret/.test(s)));
    assert(!p.reports.some(r => r.error === 'unknown' || r.state === 'failed'));
  }
  return {...env,lag,healthy};
}

async function addInDrawer(p) {
  p.click('add'); p.click('addType','title');
  p.el('entryName').value = '新标题'; p.el('entryName').oninput();
  p.click('manual'); p.click('saveItem');
  await until(p, () => p.ids().length === 2);
  return p.ids()[0];
}

async function immediatelyAfterSave() {
  for (const remove of [true,false]) {
    const {p,net,lag,healthy,key,store} = await laggingPage();
    const grid = p.el('grid'), insert = grid.insertAdjacentHTML;
    let unlocked;
    grid.insertAdjacentHTML = function (...args) {
      if (unlocked === undefined) unlocked = p.el('sheet').hidden && !('inert' in p.el('appWrap')) &&
        !('inert' in p.el('sheetBody')) && !p.el('storeBtn').disabled;
      insert.apply(this,args);
    };
    const fresh = await addInDrawer(p);
    assert.equal(unlocked,true,'第一张新卡画出来时，抽屉和提交锁都应已释放');
    const before = net.objects.size;
    lag.left = 3;
    p.open(remove ? fresh : 'old');
    if (!remove) p.click('tag','green');
    p.click(remove ? 'removeItem' : 'saveTags');
    await until(p, () => p.el('sheet').hidden);
    assert.equal(lag.count,3);
    assert(lag.elapsed > 0 && lag.elapsed <= 3000);
    assert.equal(net.objects.size,before+1);
    assert.deepEqual(net.calls.filter(q => q.op === 'put').map(q => q.key),[key(1),key(2),key(3)]);
    assert.equal(net.calls.at(-1).key,key(3));
    assert.equal(p.sync.current().version,3);
    assert.deepEqual(p.ids(),remove ? ['old'] : [fresh,'old']);
    assert.deepEqual(p.items().at(-1).tags,remove ? ['blue'] : ['blue','green']);
    assert.deepEqual(plain(await store.get(3)),plain(p.sync.current()));
    // 已提交到第 3 版，列表仍停在第 2 版，刷新必须读回第 3 版。
    lag.left = Infinity;
    p.click('refresh');
    await until(p, () => p.reports.at(-1).state === 'ready');
    assert.equal(p.reports.at(-1).version,3);
    assert.equal(net.calls.at(-1).key,key(3));
    healthy();
  }
}

async function viewSavedPair() {
  const {p,net} = await cloudPage();
  const fetch = p.box.fetch;
  p.box.fetch = (url,options) => options.method === 'POST' ?
    Promise.resolve({ok:true,json:async () => ({choices:[{message:{content:p.replies.shift()}}]})}) : fetch(url,options);
  p.replies.push('# 测试标题\n> 第一行\n> 第二行\n> 第三行',
    JSON.stringify({title:{color:['blue'],style:[]},body:{color:['green'],style:[]}}));
  await p.el('genBtn').onclick();
  await p.action('store').onclick();
  const [title,body] = p.items();
  let release;
  net.handle = async (q,run) => {
    if (q.op === 'list' && !release) await new Promise(done => { release = done; });
    return run();
  };
  p.action('viewPair').onclick();
  await until(p, () => !!release);
  assert.match(p.el('libraryState').innerHTML,/读取中/);
  assert.deepEqual(p.ids(),[],'进库查新结束前不提前画出新卡');
  release();
  await until(p, () => p.ids().includes(title.id));
  p.open(title.id); p.click('removeItem');
  await until(p, () => p.el('sheet').hidden);
  assert.deepEqual(p.ids(),[body.id]);
  assert.equal(p.sync.current().version,2);
}

async function lagTimeout() {
  const {p,net,lag,healthy,key} = await laggingPage();
  const fresh = await addInDrawer(p);
  lag.left = Infinity;
  p.open(fresh); p.click('removeItem');
  await until(p, () => p.foot().includes('重试'));
  const paused = p.reports.at(-1);
  assert.equal(paused.state,'paused');
  assert.match(p.foot(),/云端目录还没更新，请稍后重试/);
  assert(lag.elapsed >= 2000 && lag.elapsed <= 3000);
  assert.deepEqual(p.ids(),[fresh,'old']);
  assert(!net.objects.has(key(3)));
  lag.left = 0;
  p.click('retry'); p.click('retry');
  await until(p, () => p.el('sheet').hidden);
  assert.deepEqual(p.ids(),['old']);
  assert.equal(p.sync.current().operation,paused.operationId);
  assert.deepEqual(net.calls.filter(q => q.op === 'put').map(q => q.key),[key(1),key(2),key(3)]);
  healthy();
}

async function remoteLag() {
  for (const same of [false,true]) {
    const {p,net,other,lag,healthy,key} = await laggingPage();
    p.open('old');
    if (same) {
      const changed = {...other.current().items[0],tags:['green']};
      assert.equal((await other.save(other.begin(other.current(),['old']),{type:'item',item:changed})).state,'saved');
    } else await add(other,'other','title');
    const start = net.calls.length;
    lag.left = 4;
    p.click('removeItem');
    await until(p, () => same ? p.foot().includes('仍然移除') : p.el('sheet').hidden);
    assert.equal(lag.count,4);
    const puts = net.calls.slice(start).filter(q => q.op === 'put');
    assert.deepEqual(puts.map(q => q.key),same ? [key(2)] : [key(2),key(3)]);
    assert(puts.every(q => q.guard === 'true'));
    if (same) {
      assert.match(p.foot(),/绿色/);
      p.click('remote');
      assert.match(p.el('grid').innerHTML,/绿色/);
      assert.deepEqual(p.ids(),['old']);
    } else assert.deepEqual(p.ids(),['other']);
    healthy();
  }
}

async function remoteLagTimeout() {
  const {p,net,other,lag,healthy,key} = await laggingPage();
  p.open('old');
  await add(other,'other','body');
  const start = net.calls.length;
  const puts = () => net.calls.slice(start).filter(q => q.op === 'put').map(q => q.key);
  lag.left = Infinity;
  p.click('removeItem');
  await until(p, () => p.foot().includes('重试'));
  const paused = p.reports.at(-1);
  assert.equal(paused.state,'paused');
  assert.match(p.foot(),/云端目录还没更新，请稍后重试/);
  assert.deepEqual(puts(),[key(2)]);
  assert.equal(p.sync.highest(),2);
  assert(lag.elapsed >= 2000 && lag.elapsed <= 3000);
  healthy();
  lag.left = 0;
  p.click('retry');
  await until(p, () => p.el('sheet').hidden);
  assert.deepEqual(puts(),[key(2),key(3)]);
  assert.equal(p.sync.current().operation,paused.operationId);
  assert.deepEqual(p.ids(),['other']);
  healthy();
}

async function removePage(kind = 'title') {
  const env = await cloudPage(), {p,net,other} = env;
  await add(other,'sample',kind);
  p.tabs[1].click();
  await until(p, () => p.ids().includes('sample'));
  p.open('sample');
  net.calls.length = 0;
  return env;
}

// 请求丢失且两次精读都确认缺失。原编号重试与取消分别验证。
async function lostRemoval(cancel) {
  const {p,net,key,store} = await removePage();
  let drop = true;
  const schedule = p.box.setTimeout;
  p.box.setTimeout = (fn,ms) => ms === 0 ? setImmediate(fn) : schedule(fn,ms);
  net.handle = (q,run) => {
    if (drop && q.op === 'put') { drop = false; throw Error('offline'); }
    return run();
  };
  p.click('removeItem');
  await until(p, () => p.foot().includes('重新核对'));
  const op = p.reports.at(-1);
  assert.equal(op.state,'uncertain');
  assert.doesNotMatch(p.foot(),/按原编号重试/);
  const start = net.calls.length;
  p.click('check');
  await until(p, () => p.foot().includes('按原编号重试'));
  assert.equal(net.calls.slice(start).filter(q => q.op === 'get' && q.key === key(2)).length,2);
  assert.deepEqual(p.ids(),['sample']);
  p.click(cancel ? 'cancelOp' : 'retry');
  await until(p, () => p.el('sheet').hidden);
  assert.equal(p.reports.at(-1).state,cancel ? 'cancelled' : 'saved');
  assert.equal(p.reports.at(-1).operationId,op.operationId);
  assert.deepEqual(p.ids(),cancel ? ['sample'] : []);
  assert.deepEqual(net.calls.filter(q => q.op === 'put').map(q => q.key),cancel ? [key(2)] : [key(2),key(2)]);
  assert.equal(net.objects.has(key(2)),!cancel);
  if (!cancel) assert.equal((await store.get(2)).operation,op.operationId);
  assert(!net.objects.has(key(3)));
}
async function retryLostRemoval() { await lostRemoval(false); }
async function cancelLostRemoval() { await lostRemoval(true); }

async function cancelSentRemoval() {
  const {p,net,key} = await removePage();
  let release;
  net.handle = async (q,run) => {
    const response = await run();
    if (q.op === 'put') await new Promise(resolve => { release = resolve; });
    return response;
  };
  p.click('removeItem');
  await until(p, () => !!release);
  assert(net.objects.has(key(2)));
  p.click('cancelOp');
  await until(p, () => p.foot().includes('取消待确认'));
  const pending = p.reports.at(-1);
  assert.deepEqual(p.ids(),['sample']);
  assert.deepEqual(plain(pending.next),['check']);
  p.click('check');
  await until(p, () => p.el('sheet').hidden);
  assert.equal(p.sync.current().operation,pending.operationId);
  assert.deepEqual(p.ids(),[]);
  assert.equal(p.reports.at(-1).state,'saved');
  const count = p.reports.length;
  release(); await p.later();
  assert.equal(p.reports.length,count);
  assert.equal(net.calls.filter(q => q.op === 'put').length,1);
}

async function twoCollisions() {
  const {p,net,key,other} = await removePage();
  let competing = false, count = 0;
  net.handle = async (q,run) => {
    if (q.op === 'put' && !competing && count < 2) {
      competing = true;
      await add(other,'other'+(++count),'body');
      competing = false;
    }
    return run();
  };
  p.click('removeItem');
  await until(p, () => p.foot().includes('已暂停'));
  const paused = p.reports.at(-1);
  assert.equal(paused.state,'paused');
  assert.deepEqual(plain(paused.next),['retry','cancel']);
  assert(!net.objects.has(key(4)));
  assert.deepEqual(net.calls.filter(q => q.op === 'put').map(q => q.key),[key(2),key(2),key(3),key(3)]);
  p.click('retry');
  await until(p, () => p.el('sheet').hidden);
  assert.equal(p.sync.current().operation,paused.operationId);
  assert.equal(p.sync.current().version,4);
  assert.deepEqual(p.ids(),['other2','other1']);
}

async function shortVideoFallback() {
  const {p,net,methods} = await removePage('video');
  const {box,el} = p, doc = box.document, create = doc.createElement;
  const links = [], source = p.items()[0].files.source;
  box.File = File;
  let shares = 0;
  box.navigator.share = () => { shares++; };
  doc.createElement = tag => tag === 'a' ? {
    click() { links.push([this.target,this.rel,this.referrerPolicy]); }
  } : create(tag);
  doc.body.removeChild = link => doc.body.childNodes.splice(doc.body.childNodes.indexOf(link),1);
  net.handle = (q,run) => q.key === source.key ? net.error('AccessDenied',403) : run();
  p.click('play','sample');
  await until(p, () => /视频取回失败.*重试/.test(el('sheetNote').textContent));
  assert.equal(el('button-play').disabled,false);
  p.click('download','sample');
  await until(p, () => links.length > 0);
  assert.deepEqual(links,[['_blank','noopener noreferrer','no-referrer']]);
  assert.equal(el('button-download').textContent,'直接下载原件');
  assert.equal(el('button-download').disabled,false);
  assert.doesNotMatch(el('sheetNote').textContent + el('sheetBody').innerHTML,/fakeSecret|q-signature|fake-name|https:/);
  const before = net.calls.length;
  p.click('download','sample');
  assert.equal(links.length,2);
  assert.equal(shares,0);
  assert.equal(net.calls.length,before);
  assert(!methods.includes('DELETE'));
  assert.deepEqual(p.logs,[]);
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
  for (const test of [pair,cloud,immediatelyAfterSave,viewSavedPair,lagTimeout,remoteLag,remoteLagTimeout,conflict,foreground,
    retryLostRemoval,cancelLostRemoval,cancelSentRemoval,twoCollisions,shortVideoFallback]) {
    await test();
    console.log('workspace remove passed',test.name);
  }
})().catch(e => { console.error(e); process.exitCode = 1; });

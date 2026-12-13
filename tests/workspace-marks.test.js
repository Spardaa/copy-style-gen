// 走正式页面的点击、目录查新、存储和复制。目录与文件均在测试内存中。
'use strict';
const assert = require('assert').strict;
const page = require('./workspace-app');
const key = 'ssorcon.marks';
const stamp = 1700000000000;
const record = id => ({id, at:stamp});
const records = p => JSON.parse(p.storage[key] || '[]');
const ids = p => Array.from(p.el('marks').innerHTML.matchAll(/data-do="markDetail" data-id="([^"]+)"/g), m => m[1]);
const text = (id,kind,value) => ({id,kind,tags:['blue'],text:value,original:value});
const words = [text('t1','title','标题一'),text('t2','title','标题二'),text('b1','body','第一行\n第二行'),
  text('b2','body','试试{颜色} <b>原文</b>')];

async function enter(p) {
  p.tabs[1].click();
  await p.later();
}

async function setup({width=1440,seed,items=words,block,intercept}={}) {
  const p = page({intercept,beforeApp(box) {
    box.innerWidth = width;
    const storage = box.localStorage;
    if (seed !== undefined) storage.setItem(key,seed);
    if (block) for (const method of block) {
      const normal = storage[method];
      storage[method] = (k,...args) => {
        if (k === key) throw Error('storage denied');
        return normal(k,...args);
      };
    }
  }});
  const data = p.box.Workspace.catalog.initial();
  data.items = items;
  Object.assign(data,{version:1,parent:0,operation:'seed',operations:{seed:1}});
  await p.store.create(1,data);
  await enter(p);
  return p;
}

async function unlimited() {
  const items = Array.from({length:151},(_,i) => text('entry'+i,'title','样本 '+i));
  const p = await setup({items});
  for (let i=0;i<3;i++) p.tick(16);
  assert.match(p.el('marks').innerHTML,/点卡片上的「标记」/);
  for (const a of items) p.click('mark',a.id);
  assert.deepEqual(ids(p),items.map(a=>a.id));
  assert.deepEqual(records(p),items.map(a=>record(a.id)));
  assert.match(p.el('bar').innerHTML,/标记 151/);
  p.click('mark','entry50');
  p.click('unmark','entry51');
  assert.equal(ids(p).length,149);
  p.click('mark','entry50');
  p.click('type','body');
  const selected = items.map(a=>a.id).filter(id=>id!=='entry50' && id!=='entry51').concat('entry50');
  assert.deepEqual(ids(p),selected);
  p.tabs[0].click();
  await enter(p);
  assert.deepEqual(ids(p),selected);
  // 重开后读到同一目录，同一毫秒的点击保留顺序。
  const again = await setup({seed:p.storage[key],items});
  assert.deepEqual(ids(again),selected);
  assert.match(again.el('grid').innerHTML,/class="tile selected".*aria-pressed="true".*已标记/);
  assert.equal(again.sync.current().version,1);
  assert.equal(again.requests.length,0);
}

async function cancelClear() {
  const p = await setup();
  p.click('mark','b2'); p.click('mark','b1');
  const before = {...p.storage};
  p.click('confirmClear');
  assert.deepEqual(ids(p),['b2','b1'],'不能跳过确认');
  p.click('clearMarks');
  assert.match(p.el('marks').innerHTML,/清空全部 2 条标记.*取消.*确认清空/s);
  assert.deepEqual(p.storage,before);
  p.click('cancelClear');
  assert.deepEqual(ids(p),['b2','b1']);
  assert.deepEqual(p.storage,before);
  assert.doesNotMatch(p.el('marks').innerHTML,/确认清空/);
}

async function confirmClear() {
  const p = await setup({width:390});
  const doc = p.box.document;
  doc.scrollingElement.scrollTop = 761;
  p.click('mark','t2'); p.click('mark','b1');
  assert.match(p.el('bar').innerHTML,/data-do="openMarks".*标记 2/);
  p.click('openMarks');
  assert.equal(p.el('sheet').dataset.mode,'marks');
  assert.equal(p.el('sheetTitle').textContent,'标记 2');
  assert.equal(p.el('marks').parentNode,p.el('sheetBody'));
  assert.match(p.el('sheetFoot').innerHTML,/清空.*复制全部文字.*收起/s);
  p.click('clearMarks');
  assert.match(p.el('sheetFoot').innerHTML,/确认清空/);
  assert.deepEqual(ids(p),['t2','b1']);
  p.click('confirmClear');
  assert.deepEqual(ids(p),[]);
  assert.equal(p.storage[key],undefined);
  assert.match(p.el('marks').innerHTML,/mark-empty/);
  assert.deepEqual(p.items(),words);
  p.click('close');
  assert.equal(p.el('marks').parentNode,p.el('marksDock'));
  assert.equal(doc.scrollingElement.scrollTop,761);
  assert.match(p.el('bar').innerHTML,/标记 0/);
}

async function changedCatalog() {
  const p = await setup(), other = p.otherClient();
  await other.read();
  for (const kind of ['image','video','template']) {
    const video = kind==='video', op = other.begin(other.current(),[kind]);
    assert(other.attach(op,{video,source:new Blob(['data'],{type:video?'video/mp4':'image/png'}),
      [video?'cover':'thumb']:new Blob(['small'],{type:'image/jpeg'})}));
    const item = {id:kind,kind,tags:[],name:'样本'+kind};
    assert.equal((await other.save(op,{type:'item',create:true,item})).state,'saved');
  }
  p.click('refresh'); await p.later();
  const order = ['b1','video','t2','template','t1','image','b2'];
  for (const id of order) p.click('mark',id);
  const original = records(p);
  assert.deepEqual(original,order.map(record));
  assert.deepEqual(ids(p),['video','image','template','t2','t1','b1','b2']);
  assert.match(p.el('marks').innerHTML,/原片.*成品模版.*标题.*文案/s);
  assert.doesNotMatch(p.el('marks').innerHTML,/<b>原文/);
  assert.match(p.el('marks').innerHTML,/&lt;b&gt;原文/);
  p.click('copyItem','t2'); await p.later();
  p.click('copyMarks'); await p.later();
  assert.deepEqual(p.clipboard,['标题二','第一行\n第二行\n\n标题二\n\n标题一\n\n试试{颜色} <b>原文</b>']);
  // 另一端用同一编号发布改名的新快照，再通过正常编辑操作提交标签变更。
  const next = await p.store.get(4);
  next.items.find(a=>a.id==='video').name = '新视频名';
  Object.assign(next,{version:5,parent:4,operation:'rename'});
  next.operations.rename = 5;
  await p.store.create(5,next);
  await other.read();
  const changed = {...words[1],tags:['green'],text:'新{颜色}标题'};
  assert.equal((await other.save(other.begin(other.current(),['t2']),{type:'item',item:changed})).state,'saved');
  p.click('refresh'); await p.later();
  assert.deepEqual(records(p),original);
  assert.match(p.el('marks').innerHTML,/新视频名/);
  assert.doesNotMatch(p.el('marks').innerHTML,/样本video/);
  p.click('markDetail','t2');
  assert.match(p.el('sheetBody').innerHTML,/data-id="green"[^>]*aria-pressed="true"/);
  assert.match(p.el('sheetFoot').innerHTML,/取消标记/);
  p.click('close');
  p.click('copyMarks'); await p.later();
  assert.equal(p.clipboard.at(-1),'第一行\n第二行\n\n新{颜色}标题\n\n标题一\n\n试试{颜色} <b>原文</b>');
  assert.equal((await other.save(other.begin(other.current(),['video']),{type:'remove',id:'video'})).state,'saved');
  p.click('refresh'); await p.later();
  assert.deepEqual(records(p),original.filter(r=>r.id!=='video'));
  assert.deepEqual(ids(p),['image','template','t2','t1','b1','b2']);
  assert.equal(p.requests.length,0);
}

async function restore() {
  const seed = JSON.stringify([record('gone'),record('b1'),record('b1'),{...record('t1'),text:'意外字段'},
    {id:'b2',at:'bad'},null,record('__proto__'),record('constructor'),record('@query'),{id:['t2'],at:8}]);
  let offline = true;
  const p = await setup({seed,intercept(method,n,run) {
    if (offline && method==='get') throw 'offline';
    return run();
  }});
  assert.equal(p.storage[key],seed,'目录未读回时不能用空目录清标记');
  offline = false;
  p.click('refresh'); await p.later();
  assert.deepEqual(ids(p),['t1','b1']);
  assert.deepEqual(records(p),[record('b1'),record('t1')]);
  for (const value of ['{','null','{}','[false,{}]',JSON.stringify([record('gone')])]) {
    const fresh = await setup({seed:value});
    assert.equal(fresh.storage[key],undefined);
    fresh.click('mark','t1');
    assert.deepEqual(records(fresh),[record('t1')]);
  }
}

async function blocked() {
  for (const block of [['getItem'],['setItem','removeItem'],['getItem','setItem','removeItem']]) {
    const p = await setup({block});
    p.click('mark','t1');
    p.click('detail','b1');
    p.click('tag','green');
    p.click('mark','b1');
    assert.match(p.el('button-mark').innerHTML,/取消标记/);
    assert.deepEqual(ids(p),['t1','b1']);
    p.click('mark','b1');
    assert.equal(p.el('button-mark')['aria-pressed'],'false');
    p.click('close');
    p.click('refresh'); await p.later();
    assert.deepEqual(ids(p),['t1']);
    assert.equal(p.sync.current().version,1,'标记不提交标签草稿');
    p.click('clearMarks'); p.click('confirmClear');
    assert.deepEqual(ids(p),[]);
    assert.deepEqual(p.logs,[]);
  }
}

async function manualCopy() {
  for (const width of [390,820]) {
    const p = await setup({width});
    p.click('mark','b2'); p.click('mark','t1');
    if (width===390) p.click('openMarks');
    p.box.navigator.clipboard.writeText = async () => { throw Error('blocked'); };
    let selected;
    const fallback = p.el('manualCopy');
    fallback.select = () => { selected = fallback.value; };
    p.click('copyMarks'); await p.later();
    assert.equal(selected,'试试{颜色} <b>原文</b>\n\n标题一');
    assert.equal(fallback.hidden,false);
    assert.equal(p.box.document.activeElement,fallback);
    if (width===390) {
      p.click('unmark','b2');
      assert(fallback.hidden && !fallback.value);
    } else assert.equal(p.el('sheetTitle').textContent,'手动复制');
    assert.deepEqual(p.clipboard,[]);
    assert.deepEqual(p.logs,[]);
  }
}

(async () => {
  for (const run of [unlimited,cancelClear,confirmClear,changedCatalog,restore,blocked,manualCopy]) {
    await run();
    console.log('workspace marks passed',run.name);
  }
})().catch(e=>{ console.error(e); process.exitCode=1; });

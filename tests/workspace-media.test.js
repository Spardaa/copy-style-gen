var assert = require('assert').strict, fs = require('fs'), vm = require('vm');
var logs = [], stored = [], ui = {}, calls = [], mark = require('crypto').randomUUID();
var box = {
  crypto: require('crypto').webcrypto, URL: URL, Blob: Blob, AbortController: AbortController,
  setTimeout: setTimeout, clearTimeout: clearTimeout, console: {},
  localStorage: { setItem: function () { stored.push(arguments); } },
  document: { getElementById: el }
};
function el(id) {
  if (id === 'video') return null;
  return ui[id] || (ui[id] = { value: '', querySelector: el, innerHTML: '' });
}
['log','info','warn','error','debug'].forEach(function (key) {
  box.console[key] = function () { logs.push(arguments); };
});
function read(path) { return fs.readFileSync(path,'utf8'); }
function plain(v) { return JSON.parse(JSON.stringify(v)); }
function later() { return new Promise(setImmediate); }
function wait() {
  var resolve;
  var promise = new Promise(function (done) { resolve = done; });
  return { promise: promise, resolve: resolve };
}
function blob(type, size) { return new Blob([new Uint8Array(size || 10)], { type: type }); }
function asset(video, size) {
  if (video) return { video: true, source: blob('video/mp4',size), cover: blob('image/jpeg') };
  return { source: blob('image/png'), thumb: blob('image/jpeg'), small: 'data:image/jpeg;base64,' + Buffer.from(mark).toString('base64') };
}
function change(kind, id, tags) { return { type: 'item', create: true,
  item: { id: id, name: '<图>"', kind: kind, tags: tags || [] } }; }
function next(c, a, kind) {
  var id = W.uid(), op = c.begin(c.current(),[id]);
  assert(c.attach(op,a));
  return { op: op, edit: change(kind || (a.video ? 'video' : 'image'),id) };
}
function status(r, state) {
  assert.equal(r.state,state);
  assert(!JSON.stringify(r).includes(mark));
  return r;
}
box.window = box;
vm.createContext(box);
var html = read('index.html');
Array.from(html.matchAll(/<script src="([^"?]+)\?v=/g)).forEach(function (m) {
  if (m[1] === 'auth.js' || m[1] === 'evolve.js') return;
  var script = read(m[1]).replace('  bindAndInit();','  window.tagCore = callLLMCore;');
  vm.runInContext(script,box,{ filename: m[1] });
});
var W = box.Workspace, M = W.media, S = W.sync, C = W.catalog, V = W.views, MB = 1048576;
var icons = { plus: '+', x: 'x', copy: '', picture: '' };
assert(!html.includes('media-lab'));
var lab = read('media-lab/index.html');
assert(lab.includes('../workspace/media.js') && lab.includes('M.bytes(') && lab.includes('visibilitychange'));
assert(!/localStorage|fetch\(|readAsDataURL|app\.js/.test(lab));
assert.equal(M.block,8 * MB);
assert.equal(M.limit,30 * MB);
assert(!/state\.images|imageElements|localStorage|console\.|readAsDataURL/.test(
  ['media','files','media-view','tagging','editor','submission','ui'].map(function (k) { return read('workspace/' + k + '.js'); }).join('')));
async function protection() {
  function stub(size, head) {
    return { size: size, type:'image/jpeg', name: mark,
      arrayBuffer: function () { assert.fail('whole file read'); },
      slice: function (start,end) {
        assert(head && start === 0 && end <= MB);
        return new Blob([head]);
      } };
  }
  function rejects(promise, code) { return assert.rejects(promise,function (e) { return e === code; }); }
  var png = Buffer.alloc(32);
  png.write('89504e470d0a1a0a','hex');
  png.write('IHDR',12);
  png.writeUInt32BE(8000,16);
  png.writeUInt32BE(6000,20);
  var mp4 = Buffer.alloc(32);
  mp4.write('ftypisom',4);
  assert.equal((await M.inspect(stub(50 * MB,png),'image')).type,'image/png');
  assert.equal((await M.inspect(stub(2048 * MB,mp4),'template')).type,'video/mp4');
  assert((await M.inspect(stub(30 * MB,mp4),'clip')).video);
  await rejects(M.prepare(stub(50 * MB + 1),'image'),'imageSize');
  await rejects(M.prepare(stub(51 * MB,png),'template'),'imageSize');
  await rejects(M.prepare(stub(2048 * MB + 1),'video'),'videoSize');
  await rejects(M.prepare(stub(30 * MB + 1),'clip'),'clipSize');
  await rejects(M.prepare(stub(100,mp4),'image'),'format');
  await rejects(M.prepare(stub(100,png),'video'),'format');
  await rejects(M.prepare(stub(100,Buffer.alloc(32)),'image'),'format');
  png.writeUInt32BE(10000,16);
  await rejects(M.prepare(stub(100,png),'template'),'pixels');
  await rejects(M.prepare({ size: 10, slice: function () { throw Error(mark); } },'image'),'read');
  await rejects(M.prepare(stub(100,mp4),'video'),'decode');
  assert(!M.message(Error(mark)).includes(mark));
  var job = {};
  var load = M.prepare(stub(100,mp4),'video',job);
  M.cancel(job);
  await rejects(load,'cancelled');
}
async function tags() {
  var d = W.draft(C.initial(),function (messages, photo) {
    assert(photo);
    var blocks = messages[1].content;
    assert.deepEqual(Object.keys(JSON.parse(blocks[0].text).candidates),['color','style']);
    assert(!blocks[0].text.includes('品牌方'));
    assert.equal(blocks[1].type,'image_url');
    assert.equal(blocks.length,2);
    var gate = wait();
    calls.push(gate);
    return gate.promise;
  },function () {});
  var good = '{"color":["blue","brand","daily"],"style":["daily","self","unknown"]}';
  var first = d.photo(asset().small);
  calls.shift().resolve(good);
  await first;
  assert.deepEqual(plain(d.selected()),['blue','daily']);
  d.toggle('blue'); d.undo(); d.toggle('self');
  first = d.recognize();
  calls.shift().resolve(good);
  await first;
  assert.deepEqual(plain(d.selected()),['self']);
  d.close();
  d = W.draft(C.initial(),function () { var p = wait(); calls.push(p); return p.promise; },function () {});
  var old = d.photo(asset().small);
  var before = calls.shift();
  var recent = d.photo(asset().small);
  calls.shift().resolve(good);
  await recent;
  assert.deepEqual(plain(d.selected()),['blue','daily']);
  var stale = d.photo(asset().small);
  assert.deepEqual(plain(d.selected()),[]);
  var fail = calls.shift();
  d.reconcile(C.apply(C.initial(),{ type:'tag',id:'blue',name:'蓝' }));
  calls.shift().resolve('{"color":[],"style":[]}');
  before.resolve(good); fail.resolve(good);
  await Promise.all([stale,old,later()]);
  assert.deepEqual(plain(d.selected()),[]);
  var closing = d.photo(asset().small);
  d.close();
  calls.shift().resolve(good);
  await closing;
  assert.deepEqual(plain(d.selected()),[]);
  var error = mark + asset().small;
  el('apiKey').value = mark;
  el('baseUrl').value = 'https://api.deepseek.com/v1';
  el('model').value = 'text';
  var received = [];
  for (var response of [
    function () { throw Error(error); },
    function () { return { ok: false, statusText: error }; },
    function () { return { ok: true, json: function () { return { error: error }; } }; },
    function () { return { ok: true, json: function () { throw Error(error); } }; },
    function () { return { ok: true, json: function () { return { choices:[{message:{content:error}}] }; } }; }
  ]) {
    box.fetch = async function (url,o) { received.push(JSON.parse(o.body)); return response(); };
    d = W.draft(C.initial(),function (messages) {
      return box.tagCore(messages,0.2,900,{ model:'vision',tagging:true,webSearch:true });
    },function () {});
    await d.photo(asset().small);
    assert.equal(d.status,'failed');
    assert(!V.tagState(d).includes(mark));
    assert(V.tagState(d).includes('改为手动保存'));
    d.manualMode();
    assert.deepEqual(plain(d.selected()),[]);
    d.close();
  }
  assert.equal(received.length,5);
  received.forEach(function (req) {
    assert.equal(req.model,'vision');
    assert(!req.tools && !req.tool_choice && !req.web_search_options);
    assert.equal(req.messages[1].content[1].image_url.url,asset().small);
  });
}
// 模拟浏览器已产出小图，实际画布、方向和封面交给真机页。
async function editor() {
  var sync = S.client(S.memory()), requests = 0, submits = [], real = M.prepare;
  await sync.read();
  var api = { tag: async function (messages, photo) {
    requests++;
    if (!photo || JSON.stringify(messages).includes('fixtureName')) throw Error(mark);
    return '{"color":["blue"],"style":["daily"]}';
  } };
  var screen = { sync:sync, icons:icons, data:sync.current, ready:function () { return true; }, show:function () {},
    active:function () { return true; }, submit:function (op,edit) { submits.push(sync.save(op,edit)); } };
  M.prepare = async function (file) { return file.data; };
  function choose(data) {
    var input = el('localFile');
    input.files = [{ name: 'fixtureName', data:data }];
    input.onchange();
    return later();
  }
  for (var kind of ['image','video','template','template']) {
    var video = kind === 'video' || submits.length === 3;
    var e = W.createEditor(api,screen);
    e.add(kind);
    await choose(asset(video));
    assert(!el('.cta').disabled);
    e.handle('saveItem');
    status(await submits[submits.length - 1],'saved');
    var item = sync.current().items[0];
    assert.deepEqual(plain(item.tags),video ? [] : ['blue','daily']);
    assert.equal(item.kind,kind);
    assert.equal(item.name,'fixtureName');
    e.dispose();
  }
  assert.equal(requests,2);
  assert.equal(C.filtered(sync.current(),['blue','daily']).length,2);
  e = W.createEditor(api,screen);
  e.add('template');
  await choose(asset());
  var big = asset(true);
  big.source = { size:M.limit + 1 };
  await choose(big);
  assert.equal(requests,3);
  assert(el('.cta').disabled);
  assert.match(el('shortVideo').innerHTML,/另选短片.*仍要保存原件/);
  assert(!el('draftTags').innerHTML.includes('aria-pressed="true"'));
  el('allowOriginal').checked = true;
  el('allowOriginal').onchange();
  assert(!el('.cta').disabled);
  el('clipFile').files = [{ data:asset(true) }];
  el('clipFile').onchange();
  await later();
  assert.match(el('shortVideo').innerHTML,/已配短预览/);
  assert.equal(requests,3);
  e.dispose();
  M.prepare = real;
}
async function upload() {
  var parts = [], writes = 0, lost = true, progress = [], reads = [];
  var store = S.memory(null,function (method,detail,run) {
    if (method === 'part') {
      parts.push(detail.index);
      if (detail.index === 1 && lost) { lost = false; throw Error(mark); }
    }
    if (method === 'finish') { run(); return run(); }
    if (method === 'create') writes++;
    return run();
  });
  var c = S.client(store,function (r) { progress.push(r); });
  await c.read();
  var a = asset(true), original = a.source = blob('video/mp4',2 * M.block + 1);
  var slice = original.slice.bind(original);
  original.arrayBuffer = function () { assert.fail('whole file'); };
  original.slice = function (start,end) { reads.push([start,end]); return slice(start,end); };
  var t = next(c,a), op = t.op;
  var pending = c.save(op,t.edit);
  status(await c.save(op,t.edit),'uploading');
  status(await pending,'paused');
  assert.equal(op.result.sentBytes,M.block);
  assert.equal(writes,0);
  assert((await c.inventory())[0].pending);
  pending = c.retry(op);
  status(await c.retry(op),'uploading');
  status(await pending,'saved');
  assert.equal(writes,1);
  assert.deepEqual(parts,[0,1,1,2,0]);
  assert.equal(reads.length,3);
  assert(reads.every(function (r) { return r[1]-r[0] <= M.block; }));
  assert.equal(new Set([op.operationId,op.itemIds[0]].concat(op.fileIds)).size,4);
  assert.equal(op.sentBytes,op.totalBytes);
  var at100 = progress.findIndex(function (r) { return r.state === 'uploading' && r.sentBytes === r.totalBytes; });
  assert(at100 >= 0 && progress[at100+1].state === 'registering');
  assert.equal(c.blob(c.current().items[0].files.source),original);
  assert(!JSON.stringify(c.current()).includes('blob:'));
  status(await c.save(op,t.edit),'saved');
  assert.equal(writes,1);
  assert.equal((await c.inventory()).length,0);
  var invalid = plain(c.current());
  invalid.items[0].files.source.checksum = 'wrong';
  assert(!C.valid(invalid,1));
}
async function cancellation() {
  for (var stage of ['part','finish','create']) {
    var gate = wait(), entered = wait(), hold = true, finishes = [], writes = 0;
    var store = S.memory(null,async function (method,id,run) {
      if (method === 'finish') finishes.push(id);
      if (method === 'create') writes++;
      if (method === stage && hold) {
        hold = false;
        if (stage !== 'part') run();
        entered.resolve();
        await gate.promise;
        if (stage === 'part') return run();
        throw Error(mark);
      }
      return run();
    });
    var c = S.client(store,null,0);
    await c.read();
    var t = next(c,asset()), op = t.op, initial = c.save(op,t.edit);
    await entered.promise;
    var result = await c.cancel(op);
    var newer = c.begin(c.current(),[W.uid()]);
    if (stage === 'part') {
      status(result,'cancelled');
      status(await c.retry(op),'cancelled');
      assert.equal((await c.inventory()).length,0);
    } else if (stage === 'finish') {
      status(result,'unregistered');
      var other = S.client(store);
      await other.read();
      var rows = await other.inventory();
      assert.equal(rows.length,1);
      assert.deepEqual(plain(rows[0].missing),['thumb']);
      assert(!rows[0].pending);
      var found = await other.recover(rows[0]);
      assert.equal(found.op.operationId,op.operationId);
      assert.equal(found.asset.source,op.payload.source);
      found.asset.thumb = blob('image/jpeg',12);
      assert(other.attach(found.op,found.asset));
      status(await other.save(found.op,change(found.kind,found.op.itemIds[0],['brand'])),'saved');
      assert.equal(finishes.filter(function (id) { return id === op.fileIds[0]; }).length,1);
      assert.equal((await other.recover(rows[0])).item.id,op.itemIds[0]);
      status(await c.retry(op),'saved');
      assert.equal(op.registered,op.itemIds[0]);
      assert.equal(c.current().items[0].files.thumb.size,12);
      assert.equal((await c.inventory()).length,0);
      assert.equal(writes,1);
    } else {
      status(result,'uncertain');
      status(await c.check(op),'saved');
      assert.equal(writes,1);
    }
    gate.resolve();
    await initial;
    status(newer.result,'editable');
    assert.equal(writes,stage === 'part' ? 0 : 1);
  }
}
// 甲的原件和小图都已传完。乙从盘点找回，可能在甲补传检查期间抢先登记。
async function registeredElsewhere() {
  for (var stage of ['before','during','create','check']) {
    var fail = true, finishes = 0, writes = 0, held, gate = wait(), entered = wait(), wrong = false;
    var store = S.memory(null,async function (method,id,run) {
      if (method === 'finish') finishes++;
      if (method === 'create') writes++;
      if (method === 'list' && finishes === 2 && fail) { fail = false; throw 'offline'; }
      if (method === (stage === 'create' ? 'create' : 'inspect') && held) {
        held = false;
        entered.resolve();
        await gate.promise;
      }
      var value = run();
      if (wrong && method === 'get' && id === 1) value.items[0].files.source.checksum = 'ffffffff';
      return value;
    });
    var a = S.client(store,null,0), b = S.client(store,null,0);
    await a.read();
    var t = next(a,asset()), op = t.op;
    status(await a.save(op,t.edit),'unregistered');
    var row = (await b.inventory())[0], found = await b.recover(row);
    assert.deepEqual(plain(found.missing),[]);
    assert(b.attach(found.op,found.asset));
    var other = plain(t.edit), resumed = null;
    // 找回表单创建对象的字段次序与首次提交可能不同。
    other.item = { kind: other.item.kind, id: other.item.id, tags: [], name: other.item.name };
    if (stage === 'during' || stage === 'create') {
      other.item.tags = ['brand'];
      other.item.name = '乙补录';
      held = true;
      resumed = a.retry(op);
      await entered.promise;
    }
    status(await b.save(found.op,other),'saved');
    wrong = stage === 'check';
    gate.resolve();
    var result = await (resumed || a.retry(op));
    if (wrong) {
      status(result,'uncertain');
      assert(!op.target);
      wrong = false;
      result = await a.check(op);
    }
    status(result,'saved');
    assert.equal(result.version,1);
    assert.equal(result.sentBytes,result.totalBytes);
    assert.equal(a.current().items.length,1);
    assert.equal(a.current().items[0].id,t.edit.item.id);
    assert.equal(a.current().items[0].name,other.item.name);
    assert.equal(op.registered,t.edit.item.id);
    assert(a.blob(a.current().items[0].files.source));
    assert.deepEqual(plain(a.current().items[0].tags),other.item.tags);
    status(await a.retry(op),'saved');
    assert.equal(finishes,2);
    assert.equal(writes,stage === 'create' ? 2 : 1);
    assert.equal((await store.list(0,10)).length,2);
  }
}
async function pauseAndResume() {
  var ack = wait(), entered = wait(), count = 0, writes = 0, results = [];
  var store = S.memory(null,async function (method,key,run) {
    if (method === 'create') writes++;
    if (method === 'part' && ++count === 1) {
      run();
      entered.resolve();
      await ack.promise;
      throw Error(mark);
    }
    return run();
  });
  var c = S.client(store,function (r) { results.push(r); });
  await c.read();
  var t = next(c,asset(true)), job = c.save(t.op,t.edit);
  await entered.promise;
  var ids = t.op.result.fileIds.slice();
  status(c.pause(t.op),'paused');
  assert.equal(writes,0);
  status(await c.retry(t.op),'saved');
  var sent = results.length;
  ack.resolve();
  status(await job,'saved');
  assert.equal(results.length,sent);
  assert.equal(count,2);
  assert.deepEqual(t.op.result.fileIds,ids);
  assert.equal(writes,1);

  // 合并已写成而回执仍在途，连点取消也只能中止未完成块。
  var held = wait(), merged = wait(), aborts = 0, source = 0;
  store = S.memory(null,async function (method,key,run) {
    if (method === 'abort') aborts++;
    if (method === 'finish' && key === t.op.fileIds[0]) {
      source++;
      run(); merged.resolve(); await held.promise; return;
    }
    return run();
  });
  c = S.client(store);
  await c.read();
  t = next(c,asset());
  job = c.save(t.op,t.edit);
  await merged.promise;
  var one = c.cancel(t.op), two = c.cancel(t.op);
  assert.equal(one,two);
  status(await one,'unregistered');
  status(await c.retry(t.op),'saved');
  held.resolve();
  status(await job,'saved');
  assert.equal(aborts,1);
  assert.equal(source,1);
  assert.equal(c.current().items.length,1);
  assert.equal((await c.inventory()).length,0);
}
async function failures() {
  var denied = true, finalized = 0, inspect = 0, wrong = false;
  var store = S.memory(null,function (method,id,run) {
    if (method === 'finish' && !finalized++) throw 'timeout';
    if (method === 'inspect' && finalized) {
      inspect++;
      if (denied) throw 'denied';
      if (wrong) return { id:id, operationId:'other',checksum:'00000000' };
    }
    return run();
  });
  var c = S.client(store,null,1);
  await c.read();
  var t = next(c,asset(true));
  status(await c.save(t.op,t.edit),'uncertain');
  status(await c.check(t.op),'uncertain');
  status(await c.retry(t.op),'uncertain');
  assert.equal(finalized,1);
  denied = false; wrong = true;
  status(await c.check(t.op),'uncertain');
  wrong = false; inspect = 0;
  status(await c.check(t.op),'paused');
  assert.equal(inspect,2);
  status(await c.retry(t.op),'saved');
  assert.equal(finalized,3);
  var stop = false;
  store = S.memory(null,function (method,id,run) {
    if (method === 'finish') stop = true;
    if (method === 'list' && stop) { stop = false; throw Error(mark); }
    return run();
  });
  c = S.client(store);
  await c.read();
  t = next(c,asset());
  status(await c.save(t.op,t.edit),'unregistered');
  assert.equal(c.current().version,0);
  status(await c.retry(t.op),'saved');
  assert.equal(c.current().version,1);
}
async function markedMedia() {
  var c = S.client(S.memory()), urls = [], resolver = { get:function (m) { if (m) urls.push(m.role); return m && m.id; } };
  await c.read();
  var video = asset(true,30 * MB + 1);
  video.clip = blob('video/mp4');
  var t = next(c,video,'template'), image = next(c,asset());
  status(await c.save(t.op,t.edit),'saved');
  status(await c.save(image.op,image.edit),'saved');
  var data = c.current(), ids = { source:image.op.itemIds[0],template:t.op.itemIds[0] };
  ['title','body'].forEach(function (kind) {
    var text = kind === 'title' ? '标题' : '第一行\n第二行';
    ids[kind] = W.uid();
    data = C.apply(data,{type:'item',create:true,item:{ id:ids[kind],kind:kind,tags:[],text:text,original:text }});
  });
  var marks = W.marks.store();
  marks.reconcile(data);
  Object.values(ids).forEach(marks.toggle);
  var item = C.byId(data.items,ids.template);
  var card = V.tile(data,item,marks.marked,icons,resolver);
  assert(!card.includes('<video') && !card.includes('<图>'));
  assert.deepEqual(urls,['cover']);
  assert(V.detail(data,item,icons,resolver).includes('复制封面'));
  var a = W.marks.panel(marks.rows(),icons,resolver,false);
  assert(a.content.includes('短预览') && a.content.includes('复制全部文字'));
  assert.equal((a.content.match(/class="mark-row"/g)||[]).length,4);
  assert(!urls.includes('source') && !urls.includes('clip'));
  var b = W.marks.panel(marks.rows(),icons,resolver,true);
  assert(b.content.includes('原片') && b.content.includes('成品模版'));
  assert(b.content.includes('第一行\n第二行') && a.content.includes('第一行\n第二行'));
  assert.equal(W.marks.text(marks.rows()),'标题\n\n第一行\n第二行');
  assert(V.detail(data,C.byId(data.items,ids.source),icons,resolver).includes('复制图片'));
  delete item.files.cover;
  delete item.files.clip;
  var view = V.detail(data,item,icons,resolver);
  assert(!view.includes('复制封面') && !view.includes('data-do="play"') && view.includes('下载原件'));
  assert(!W.marks.panel([item],icons,resolver,false).content.includes('复制全部文字'));
  var urlSet = W.mediaView.urls(c);
  await urlSet.copy(C.byId(data.items,ids.source),function () {});
  assert.match(el('mediaFallback').innerHTML,/保存图片/);
  urlSet.clear();
}
var deadline = setTimeout(function () { throw Error('媒体流程未完成'); },30000);
(async function () {
  await protection();
  await tags();
  await editor();
  await upload();
  await cancellation();
  await registeredElsewhere();
  await pauseAndResume();
  await failures();
  await markedMedia();
  await require('./workspace-upload')(box,asset,next,wait,later);
  await require('./workspace-frames')(box,later);
  assert.deepEqual(logs,[]);
  assert.deepEqual(stored,[]);
  console.log('workspace media tests passed');
})().catch(function (e) { console.error(e); process.exitCode = 1; }).finally(function () { clearTimeout(deadline); });

// 由 workspace-flow.test.js 调用。只模拟网格节点、媒体解码和接口，点击与保存走正式页面。
var assert = require('assert').strict;
function grids(p) {
  // 重画列表会替换旧网格，定时续画则在当前网格后追加。
  var names = ['grid','[data-group="title"] .tile-grid','[data-group="body"] .tile-grid','[data-group="template"] .tile-grid'];
  Object.defineProperty(p.el('listing'),'innerHTML',{
    set:function (s) { this.html = s; names.forEach(function (name) { p.el(name).innerHTML = ''; }); },
    get:function () { return this.html; }
  });
  return function (group) {
    var grid = p.el(group ? '[data-group="' + group + '"] .tile-grid' : 'grid');
    return Array.from(grid.innerHTML.matchAll(/data-do="detail" data-id="([^"]+)"/g),function (m) { return m[1]; });
  };
}
function selected(node) {
  return Array.from(node.innerHTML.matchAll(/data-do="tag" data-id="([^"]+)"[^>]*aria-pressed="true"/g),
    function (m) { return m[1]; });
}
async function add(c,kind,text,tags,asset) {
  var id = require('crypto').randomUUID();
  var item = { id:id,kind:kind,tags:tags }, op = c.begin(c.current(),[id]);
  if (asset) {
    assert(c.attach(op,asset));
    item.name = text;
  } else item.text = item.original = text;
  var r = await c.save(op,{type:'item',create:true,item:item});
  assert.equal(r.state,'saved');
  return id;
}
async function enter(p) {
  p.tabs[1].click();
  await p.later();
}
function pictures(p) {
  var W = p.box.Workspace;
  W.media.prepare = async function (file) {
    return {small:'data:image/jpeg;base64,'+file.mark,thumb:new Blob(['thumb'],{type:'image/jpeg'})};
  };
  return async function (mark,color) {
    p.replies.push(JSON.stringify({color:[color],style:['daily']}));
    p.el('queryFile').files = [{mark:mark}];
    p.el('queryFile').onchange();
    await p.later();
  };
}

async function changePhoto(page) {
  for (var action of ['blue','pink']) {
    var p = page(), click = p.click, pick = pictures(p);
    await enter(p);
    click('match'); await pick('QQ==','blue');
    click('tag',action);
    click('tag','self');
    var expected = action === 'blue' ? ['daily','self'] : ['pink','daily','self'];
    click('runQuery');
    // 调整的是原图，重试时保护用户改过的维度。
    click('editQuery');
    p.replies.push('{"color":["green"],"style":["daily"]}');
    click('recognize'); await p.later();
    assert.deepEqual(selected(p.el('draftTags')),expected);
    click('close');

    // 从结果页换图。旧图的取消、手选和来源都不能沿用。
    click('match'); await pick('Qg==','green');
    assert.deepEqual(selected(p.el('draftTags')),['green','daily']);
    assert.match(p.el('tagState').innerHTML,/已自动填入 2 项/);
    click('tag','green'); click('tag','pink'); click('runQuery');
    assert.match(p.el('browseTools').innerHTML,/粉色.*日常/);
    // 在调整抽屉内换图、再次改选文件也要重新开始。取消后还原原查询。
    click('editQuery'); await pick('Qw==','blue');
    assert.deepEqual(selected(p.el('draftTags')),['blue','daily']);
    click('tag','blue'); click('tag','brand'); await pick('RA==','green');
    assert.deepEqual(selected(p.el('draftTags')),['green','daily']);
    click('close');
    assert.match(p.el('browseTools').innerHTML,/粉色.*日常/);
    click('quitQuery');
    assert.equal(p.items().length,0);
    assert.equal(p.requests.length,5);
  }
}

async function retryPicture(page) {
  var p=page(), click=p.click;
  await enter(p);
  pictures(p);
  click('match');
  p.replies.push({ok:false,status:503});
  p.el('queryFile').files=[{mark:'QQ=='}];
  p.el('queryFile').onchange();
  await p.later();
  assert.match(p.el('tagState').innerHTML,/data-do="recognize"[^>]*>重试</);
  assert.deepEqual(selected(p.el('draftTags')),[]);
  click('tag','self');
  p.replies.push('{"color":["blue"],"style":["daily"]}');
  click('recognize');await p.later();
  assert.equal(p.requests.length,2);
  assert.deepEqual(p.requests[1],p.requests[0]);
  assert.deepEqual(selected(p.el('draftTags')),['blue','daily','self']);
  assert.doesNotMatch(p.el('tagState').innerHTML,/>重试</);
  click('runQuery');
  assert.match(p.el('browseTools').innerHTML,/自己做的.*蓝色.*日常/);
  assert.equal(p.items().length,0);
}

async function mergedFilter(page) {
  var p=page(),ids=grids(p),remote=p.otherClient();
  await remote.read();
  var first=await add(remote,'title','单选',['blue']);
  var second=await add(remote,'title','合并目标',['green']);
  await add(remote,'title','无关',['pink']);
  await enter(p);
  p.click('tag','blue');
  assert.deepEqual(ids(),[first]);
  assert.equal((await remote.save(remote.begin(remote.current()),{type:'tag',id:'blue',target:'green'})).state,'saved');
  p.click('refresh');await p.later();
  assert.deepEqual(selected(p.el('browseTools')),['green']);
  assert.deepEqual(ids(),[second,first]);
  p.click('tag','green');
  assert.deepEqual(selected(p.el('browseTools')),[]);
  assert.equal(ids().length,3);
}

async function order(page) {
  var p = page(), ids = grids(p), c = p.otherClient(), pick = pictures(p);
  await c.read();
  // 同一时钟下按实际登记顺序交错写入，刻意让分数、标签顺序、编辑顺序不同。
  var daily = await add(c,'title','只日常标题',['daily']);
  var firstBody = await add(c,'body','早蓝正文',['blue']);
  var both = await add(c,'title','双标签旧标题',['daily','blue']);
  var blue = await add(c,'title','只蓝标题',['blue']);
  await add(c,'title','不匹配',['pink']);
  var lastBody = await add(c,'body','晚日常正文',['daily']);
  var newer = await add(c,'title','双标签新标题',['blue','daily']);
  var last = await add(c,'title','晚日常标题',['daily']);
  var old = c.current().items.find(function (r) { return r.id === daily; });
  var edited = Object.assign({},old,{tags:['daily','self']});
  assert.equal((await c.save(c.begin(c.current(),[daily]),{type:'item',item:edited})).state,'saved');
  await enter(p);
  for (var i = 0; i < 3; i++) {
    p.click('match'); await pick('QQ==','blue');
    p.click('runQuery');
    assert.deepEqual(ids('title'),[newer,both,last,blue,daily]);
    assert.deepEqual(ids('body'),[lastBody,firstBody]);
    p.click('editQuery'); p.click('runQuery');
    assert.deepEqual(ids('title'),[newer,both,last,blue,daily]);
    p.click('quitQuery');
  }
}

async function categories(page) {
  var visible;
  var p = page({beforeApp:function (box) {
    var doc = box.document, listen = doc.addEventListener;
    doc.addEventListener = function (name,fn) {
      if (name === 'visibilitychange') visible = fn;
      listen(name,fn);
    };
  }});
  var ids = grids(p), c = p.otherClient(), click = p.click, el = p.el;
  await c.read();
  var blue = await add(c,'title','首条',['blue']);
  var pink = await add(c,'title','另一条',['pink']);
  var body = await add(c,'body','多行\n正文',['green']);
  await enter(p);
  assert.deepEqual(ids(),[body,pink,blue]);
  click('type','title');
  assert.deepEqual(ids(),[pink,blue]);
  click('type','body');
  assert.deepEqual(ids(),[body]);
  click('mark',body);
  assert.match(el('bar').innerHTML,/标记 1/);
  click('openMarks');
  assert(el('marks').innerHTML.includes('多行\n正文'));
  click('close');
  click('mark',body);
  assert.match(el('bar').innerHTML,/标记 0/);
  click('openMarks');
  assert.doesNotMatch(el('marks').innerHTML+el('sheetFoot').innerHTML,/多行|data-do="copyMarks"/);
  click('close');
  assert.deepEqual(ids(),[body]);

  // 抽屉打开期间，另一端把蓝合并到绿。应用时草稿里的旧编号也要迁移、去重。
  click('type','title'); click('filter'); click('tag','blue'); click('tag','green');
  assert.equal((await c.save(c.begin(c.current()),{type:'tag',id:'blue',target:'green'})).state,'saved');
  p.box.document.hidden = false;
  visible(); await p.later();
  click('applyFilter');
  assert.deepEqual(ids(),[blue]);
  assert.deepEqual(selected(el('browseTools')),['green']);
  assert.match(el('browseTools').innerHTML,/标签筛选 · 1/);
  click('filter');
  assert.deepEqual(selected(el('sheetBody')),['green']);
  click('close');

  click('add');
  el('entryName').value = '未打标新标题'; el('entryName').oninput();
  click('manual'); click('saveItem'); await p.later();
  assert.equal(p.items()[0].text,'未打标新标题');
  assert.match(el('browseTools').innerHTML,/data-id="all"[^>]*aria-selected="true"/);
  assert.deepEqual(selected(el('browseTools')),[]);
  assert.deepEqual(ids(),[p.items()[0].id,body,pink,blue]);
  assert.equal(el('barNote').textContent,'本页暂存');
  assert(el('notice').hidden && el('sheetNote').hidden);

  click('detail',blue); click('copyItem',blue); await p.later();
  assert.equal(p.clipboard[0],'首条');
  assert.equal(el('sheetNote').hidden,false);
  assert.equal(el('sheetNote').textContent,'已复制');
  assert.equal(el('barNote').textContent,'');
  assert.equal(el('notice').hidden,true);
  p.tick(2400);
  assert(el('sheetNote').hidden);
  click('close');
}

async function batches(page) {
  var p = page(), ids = grids(p), c = p.otherClient(), all = [];
  await c.read();
  for (var i = 0; i < 99; i++) all.unshift(await add(c,i === 0 ? 'body' : 'title','测试'+i,['blue']));
  await enter(p);
  assert.deepEqual(ids(),all.slice(0,48));
  p.tick(16);
  assert.deepEqual(ids(),all.slice(0,96));
  p.tick(16);
  assert.deepEqual(ids(),all);
  p.click('type','title');
  assert.deepEqual(ids(),all.slice(0,48));
  p.click('type','body');
  p.click('type','all');
  p.tick(16);
  assert.deepEqual(ids(),all.slice(0,96),'切分类应取消上一份列表的定时续画');
  p.tick(16);
  assert.deepEqual(ids(),all);
}

async function markedPhoto(page) {
  var p = page(), c = p.otherClient(), reads = [], released = [], el = p.el;
  await c.read();
  var source = new Blob(['source'],{type:'image/png'}), thumb = new Blob(['thumb'],{type:'image/jpeg'});
  var id = await add(c,'image','试用图',[],{source:source,thumb:thumb});
  var blob = p.sync.blob;
  p.sync.blob = function (meta) { reads.push(meta.role); return blob(meta); };
  p.box.Workspace.media.url = function (b) { return b === source ? 'blob:full' : 'blob:thumb'; };
  p.box.URL = {revokeObjectURL:function (url) { released.push(url); }};
  await enter(p);
  p.click('mark',id);
  assert.match(el('bar').innerHTML,/标记 1/);
  assert(!reads.includes('source'),'底栏只读小图');
  assert(!el('marks').innerHTML.includes('blob:full'));
  p.click('openMarks');
  assert.equal(el('marks').parentNode,el('sheetBody'));
  assert.match(el('marks').innerHTML,/blob:thumb/);
  assert(!reads.includes('source'),'面板只读小图');
  p.click('markDetail',id);
  assert.match(el('sheetBody').innerHTML,/blob:full/);
  assert.equal(reads.filter(function (r) { return r === 'source'; }).length,1);
  p.click('close');
  assert.equal(el('marks').parentNode,el('sheetBody'));
  p.click('close');
  assert.equal(el('marks').parentNode,el('marksDock'));
  assert(released.includes('blob:full'));
  assert.equal(reads.filter(function (r) { return r === 'source'; }).length,1);
  assert.match(el('bar').innerHTML,/标记 1/);
  p.click('mark',id);
  assert.match(el('bar').innerHTML,/标记 0/);
}

module.exports = async function (page) {
  await changePhoto(page);
  await retryPicture(page);
  await mergedFilter(page);
  await order(page);
  await categories(page);
  await batches(page);
  await markedPhoto(page);
};

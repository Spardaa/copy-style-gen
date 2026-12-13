var assert = require('assert').strict, fs = require('fs'), page = require('./workspace-app');
var flagged = '# 同题\n> 9573r 14.2mm 半年抛\n> 定轴 近视300度\n> 清仓 原相机';
var clean = '# 同题\n> [占位]\n> 一\n> 二';
var normal = '# 新标题\n> 第一行\n> 第二行\n> 第三行';
var response = JSON.stringify({title:{color:['blue','blue','bad','self','daily'],style:['daily']},
  body:{color:['lilac','brand'],style:['daily','green']}});
var photo = '{"color":["blue","self"],"style":["daily","unknown"]}';
function plain(v) { return JSON.parse(JSON.stringify(v)); }
function gate() {
  var resolve, promise = new Promise(function (r) { resolve = r; });
  return {resolve:resolve,hold:function () { return promise; }};
}
async function generate(p,raw) {
  p.replies.push(raw || normal);
  await p.el('genBtn').onclick();
  assert(p.card(), '生成后有卡片');
}
async function checkReceipt(p, index) {
  var before = p.items(), requests = p.requests.length, version = p.sync.current().version;
  var main = p.action('store',index), edit = p.action('editTags',index);
  assert(main.disabled && edit.disabled && edit.hidden);
  assert.equal(main.querySelector('span').textContent,'已存入');
  assert(!p.action('viewPair',index).hidden);
  // 即使调用已经绑定的旧处理器，也不能再发请求或创建第二对。
  await edit.onclick();
  await main.onclick();
  assert(p.el('sheet').hidden);
  assert.equal(p.requests.length,requests);
  assert.equal(p.sync.current().version,version);
  assert.deepEqual(p.items(),before);
}
function tagging(r) {
  assert(!('tools' in r || 'tool_choice' in r || 'web_search_options' in r));
  assert.equal(r.messages.length,2);
  var content = r.messages[1].content;
  var input = JSON.parse(Array.isArray(content) ? content[0].text : content);
  assert.deepEqual(Object.keys(input.candidates),['color','style']);
  Object.values(input.candidates).flat().forEach(function (v) {
    assert.deepEqual(Object.keys(v),['id','name']);
    assert(!['self','brand'].includes(v.id));
  });
  return input;
}
async function pairs() {
  var writes = [], p = page({intercept:function (method,v,run) {
    if (method === 'create') writes.push(v);
    return run();
  }}), el = p.el, click = p.click;
  el('count').value = '3';
  var batch = flagged + '\n---\n' + clean;
  p.replies.push(batch); // 条数不足，修复后仍为两条
  await generate(p,batch);
  assert.equal(p.card().factNotices.length,7);
  assert.match(p.card(1).innerHTML,/标题重复/);
  assert.match(p.card(1).innerHTML,/占位符/);
  assert.deepEqual(plain(p.card(1).factNotices),[]);
  p.radio.checked = true; p.radio.change();
  assert.equal(p.storage.style,'daily');
  var before = p.storage.evolve_lib_v4;
  p.card().innerHTML += '资料里没有的假提示';
  var hold = gate();
  p.replies.push(hold.hold);
  var save = p.action('store').onclick();
  p.action('store').onclick(); p.action('editTags').onclick();
  await p.later();
  assert.equal(p.requests.length,3);
  assert(p.action('store').disabled && p.action('editTags').disabled && el('sheet').hidden);
  assert(p.action('viewPair').hidden);
  var req = tagging(p.requests[2]);
  assert.deepEqual(Object.keys(req),['title','body','candidates']);
  assert.equal(req.title,'同题');
  assert.equal(req.body,'9573r 14.2mm 半年抛\n定轴 近视300度\n清仓 原相机');
  assert.equal(p.requests[2].model,'deepseek-chat');
  var oldFacts = plain(p.card().factNotices);
  p.card().factNotices.length = 0;
  hold.resolve(response);
  await save;
  assert.deepEqual(writes,[1]);
  assert.equal(p.items().length,2);
  var rows = p.items();
  assert.notEqual(rows[0].id,rows[1].id);
  assert.equal(rows[0].origin.operationId,p.sync.current().operation);
  assert.deepEqual(rows[0].origin,rows[1].origin);
  assert.deepEqual(rows[1].origin.facts,oldFacts);
  assert.deepEqual(rows.map(function (i) { return i.tags; }),[['vivid','blue'],['vivid','lilac']]);
  assert(el('sheet').hidden && !p.action('viewPair').hidden);
  assert.equal(p.box.document.activeElement,p.action('viewPair'),'直存成功后聚焦原卡的查看');
  assert.equal(p.action('store').querySelector('span').textContent,'已存入');
  assert.equal(p.storage.evolve_lib_v4,before);
  await checkReceipt(p,0);
  p.replies.push(response);
  var draft = p.action('editTags',1).onclick();
  p.action('editTags',1).onclick(); await draft;
  assert(!el('sheet').hidden);
  assert.equal(p.requests.length,4);
  assert.equal(p.items().length,2);
  click('close');
  assert.equal(p.items().length,2);
  p.replies.push(response);
  await p.action('editTags',1).onclick();
  assert.match(el('pair-title').innerHTML,/data-id="blue"[^>]*aria-pressed="true"/);
  click('tag','blue','title'); click('tag','green','title');
  click('tag','vivid','title'); click('tag','daily','title');
  assert.equal(p.items().length,2);
  click('savePair'); click('savePair'); await p.later();
  rows = p.items();
  assert.deepEqual(rows[0].tags,['green','daily']);
  assert.equal(rows[0].origin.style,'vivid');
  assert.deepEqual(rows[1].tags,['vivid','lilac']);
  assert.deepEqual(rows.slice(0,2).map(function (i) { return i.origin.facts; }),[[],[]]);
  assert.deepEqual(writes,[1,2]);
  assert.equal(p.box.document.activeElement,p.action('viewPair',1),'草稿保存后聚焦对应卡片的查看');
  await checkReceipt(p,1);
  p.replies.push(normal,response);
  await p.action('redo').onclick();
  assert(p.action('viewPair').hidden);
  await p.action('store').onclick();
  assert.deepEqual(p.items().slice(0,2).map(function (r) { return r.origin.facts; }),[[],[]]);
  p.replies.push(flagged,response);
  await p.action('redo',1).onclick();
  await p.action('store',1).onclick();
  assert.deepEqual(writes,[1,2,3,4]);
  rows = p.items();
  assert.deepEqual(rows.map(function (r) { return r.origin.facts.length; }),[7,7,0,0,0,0,7,7]);
  p.action('viewPair',1).onclick();
  await p.later();
  assert(!el('library').hidden);
  var id = rows[0].id;
  click('detail',id);
  assert.match(el('sheetBody').innerHTML,/原卡有事实提示.*9573r/);
  click('phrase'); el('pattern').value = '今天{颜色}'; click('savePhrase'); await p.later();
  assert.match(el('sheetBody').innerHTML,/原卡有事实提示.*9573r/);
  click('close');
  click('mark',id); click('mark',rows[1].id);
  click('openMarks');
  assert.equal(((el('marks').innerHTML+el('sheetFoot').innerHTML).match(/原卡有事实提示/g)||[]).length,3);
  before = p.storage.evolve_lib_v4;
  click('copyItem',id); await p.later(); click('copyMarks'); await p.later();
  assert.deepEqual(p.clipboard,['今天{颜色}','今天{颜色}\n\n'+req.body]);
  assert.equal(before,p.storage.evolve_lib_v4);
  var latest = await p.store.get(5);
  assert.equal(latest.items[0].origin.facts.length,7);
  assert.equal(latest.items[0].original,'同题');
  var V = p.box.Workspace.views;
  assert.match(V.tile(latest,latest.items[0],{},{}),/复制句式.*原卡有事实提示/);
  assert(!V.facts({origin:{facts:['<b>']}}).includes('<b>'));
  assert.deepEqual(p.logs,[]);
}
async function failures() {
  for (var action of ['store','editTags']) {
    var p = page(), el = p.el, click = p.click;
    await generate(p);
    el('apiKey').value = '';
    await p.action(action).onclick();
    assert.match(el('tagState').innerHTML,/设置 → 模型接口/);
    assert.equal(p.requests.length,1);
    click('savePair'); assert.equal(p.items().length,0);
    click('configure'); assert(el('sheet').hidden && !el('settingsModal').hidden);
    el('settingsClose').click();
    assert(!el('sheet').hidden && el('settingsModal').hidden);
    el('apiKey').value = 'fixture';
    var marker = p.box.Workspace.uid();
    for (var bad of [
      function () { return {ok:false,statusText:marker}; },
      function () { throw Error(marker); },
      function () { return {ok:true,json:async function () { return {choices:[{message:{error:marker,content:response}}]}; }}; },
      '',marker,JSON.stringify({title:{color:['blue'],style:[]},body:{error:marker}})]) {
      p.replies.push(bad);
      click('recognize'); await p.later();
      assert.match(el('tagState').innerHTML,/重试.*改为手动保存/);
      assert(!JSON.stringify([p.logs,p.storage,el('tagState').innerHTML]).includes(marker));
      assert.equal(p.items().length,0);
    }
    click('tag','brand','body');
    if (action === 'store') {
      click('manual');
    } else {
      p.replies.push(response);
      click('recognize'); await p.later();
      click('tag','blue','title'); click('tag','green','title');
      click('undo');
      p.replies.push(response); click('recognize'); await p.later();
    }
    click('savePair'); await p.later();
    assert.deepEqual(p.items().map(function (r) { return r.tags; }),
      action === 'store' ? [['vivid'],['vivid','brand']] : [['vivid','green'],['vivid','brand']]);
    assert.equal(p.items()[0].original,'新标题');
    assert(!p.action('viewPair').hidden);
    await checkReceipt(p);
  }
}
async function races() {
  var hold = gate(), p = page(), el = p.el, click = p.click;
  await generate(p);
  p.replies.push(hold.hold);
  var task = p.action('editTags').onclick();
  await p.later(); click('close');
  p.replies.push(response); await p.action('editTags').onclick();
  click('tag','green','title');
  var current = el('pair-title').innerHTML;
  hold.resolve('bad'); await task;
  assert.equal(el('pair-title').innerHTML,current);
  assert(!el('tagState').innerHTML.includes('重试'));
  click('close');
  hold = gate(); p.replies.push(hold.hold,flagged);
  task = p.action('store').onclick(); await p.later();
  await p.action('redo').onclick();
  hold.resolve(response); await task;
  assert.equal(p.items().length,0);
  assert(el('sheet').hidden && p.action('viewPair').hidden);
  var block = gate(), calls = 0;
  p = page({intercept:function (m,v,run) {
    if (m === 'create') { calls++; return block.hold().then(run); }
    return run();
  }});
  await generate(p); p.replies.push(response,flagged);
  task = p.action('store').onclick(); await p.later();
  assert.equal(calls,1);
  var registering = p.reports[p.reports.length-1];
  assert.equal(registering.state,'registering');
  var replaced = p.card();
  p.action('editTags').onclick();
  await p.action('redo').onclick();
  assert.notEqual(p.card(),replaced);
  assert.equal(p.items().length,0);
  p.el('keywords').focus();
  block.resolve(); await task;
  assert.equal(p.box.document.activeElement,p.el('keywords'),'旧卡回执不抢新页面焦点');
  assert.equal(calls,1);
  assert.deepEqual(p.items().map(function (r) { return r.id; }), plain(registering.itemIds));
  assert.equal(p.items()[1].text,'第一行\n第二行\n第三行');
  assert.equal(p.items()[1].origin.operationId,registering.operationId);
  assert.equal(p.items()[0].text,'新标题');
  assert.equal(p.items()[0].origin.facts.length,0);
  assert(p.action('viewPair').hidden && !p.action('store').disabled);
  assert.equal(p.card().factNotices.length,7);
  p.replies.push(response);
  await p.action('store').onclick();
  assert.equal(calls,2);
  assert.deepEqual(p.items().map(function (r) { return r.origin.facts.length; }),[7,7,0,0]);
  await checkReceipt(p);

  var deny = true;
  p = page({intercept:function (m,v,run) {
    if (m === 'get' && v === 1 && deny) throw 'denied';
    return run();
  }});
  await generate(p); p.replies.push(response); await p.action('store').onclick();
  assert.match(p.el('sheetFoot').innerHTML,/待确认/);
  assert(p.action('viewPair').hidden);
  deny = false;
  p.click('check'); await p.later();
  assert(!p.action('viewPair').hidden);
  assert.equal(p.sync.current().version,1);
  assert.equal(p.items().length,2);
  var W = p.box.Workspace, data = W.catalog.initial();
  var invalid = p.items();
  invalid[1].text = '';
  assert.throws(function () { W.catalog.apply(data,{type:'pair',items:invalid}); },/invalid/);
  assert.equal(data.items.length,0);
  var next = W.catalog.apply(data,{type:'tag',id:'lilac',name:'紫'});
  assert(W.catalog.differences(data,next,{type:'pair',items:p.items()}));
}
async function registration() {
  for (var entry of ['store','editTags']) {
    for (var exit of ['retry','remote']) {
      var reads = 0, writes = 0;
      var p = page({intercept:function (m,v,run) {
        if (m === 'list' && ++reads === 2) throw 'offline';
        if (m === 'create') writes++;
        return run();
      }});
      await generate(p);
      p.replies.push(response);
      await p.action(entry).onclick();
      if (entry === 'editTags') {
        p.click('tag','self','body');
        p.click('savePair');
        await p.later();
      }
      var failed = p.reports[p.reports.length-1];
      assert.equal(failed.state,'failed');
      assert.equal(failed.error,'read');
      assert.match(p.el('sheetFoot').innerHTML,/保存失败.*data-do="remote".*取消.*data-do="retry".*重试/);
      assert(!p.el('sheet').hidden && p.action('viewPair').hidden);
      assert.equal(p.items().length,0);
      assert.equal(writes,0);
      p.click(exit);
      if (exit === 'retry') p.click('retry');
      await p.later();
      assert(p.el('sheet').hidden);
      assert.equal(p.requests.length,2);
      var result = p.reports[p.reports.length-1];
      assert.equal(result.operationId,failed.operationId);
      if (exit === 'retry') {
        assert.equal(writes,1);
        assert.equal(result.state,'saved');
        assert.deepEqual(p.items().map(function (r) { return r.id; }),plain(failed.itemIds));
        assert.equal(p.items()[1].tags.includes('self'),entry === 'editTags');
        await checkReceipt(p);
      } else {
        assert.equal(result.state,'cancelled');
        assert.equal(writes,0);
        assert.equal(p.items().length,0);
        assert(!p.action('store').disabled && !p.action('editTags').disabled && p.action('viewPair').hidden);
      }
    }
  }

  // 编辑期间另一端改了所选颜色。按新版重做必须保留手选和原文，不能沿用旧机器标签。
  p = page();
  await generate(p,flagged);
  p.replies.push(response);
  await p.action('editTags').onclick();
  p.click('tag','self','body');
  var other = p.otherClient();
  await other.read();
  var renamed = await other.save(other.begin(other.current()),{type:'tag',id:'blue',name:'新蓝'});
  assert.equal(renamed.state,'saved');
  p.click('savePair'); await p.later();
  assert.match(p.el('sheetFoot').innerHTML,/新蓝[\s\S]*用最新版.*按新版重做/);
  assert.equal(p.items().length,0);
  p.click('redo');
  assert.match(p.el('sheetBody').innerHTML,/同题[\s\S]*近视300度/);
  assert.match(p.el('tagState').innerHTML,/标签已变动/);
  assert.match(p.el('pair-body').innerHTML,/data-id="self"[^>]*aria-pressed="true"/);
  assert.match(p.el('pair-title').innerHTML,/data-id="blue"[^>]*aria-pressed="false"[^>]*>.*新蓝/);
  assert.equal(p.requests.length,2);
  p.replies.push(response);
  p.click('recognize'); await p.later();
  assert(tagging(p.requests[2]).candidates.color.some(function (v) { return v.id === 'blue' && v.name === '新蓝'; }));
  p.click('savePair'); await p.later();
  assert.equal(p.sync.current().version,2);
  assert.deepEqual(p.items().map(function (r) { return r.tags; }),[['vivid','blue'],['vivid','self','lilac']]);
  assert.equal(p.items()[0].origin.facts.length,7);
  await checkReceipt(p);
}
async function pendingPair() {
  for (var entry of ['store','editTags']) {
    var deny = true, writes = 0, reads = 0;
    var p = page({intercept:function (m,v,run) {
      if (m === 'create') writes++;
      if (m === 'get' && v === 1) {
        reads++;
        if (deny) throw 'denied';
      }
      return run();
    }});
    await generate(p);
    p.replies.push(response);
    await p.action(entry).onclick();
    if (entry === 'editTags') { p.click('savePair'); await p.later(); }
    var op = p.reports[p.reports.length-1], el = p.el;
    assert.equal(op.state,'uncertain');
    assert.match(el('sheetFoot').innerHTML,/先离开/);
    p.click('later');
    var main = p.action('store');
    assert(el('sheet').hidden && !main.disabled && p.action('editTags').disabled);
    assert.equal(p.box.document.activeElement,main,'先离开后回到原卡的继续核对');
    assert.equal(main.querySelector('span').textContent,'继续核对');
    assert.match(p.card().querySelector('.pair-actions .field-help').textContent,/待确认/);
    assert(el('libraryState').innerHTML.includes(op.operationId));
    assert(p.action('viewPair').hidden);
    p.action('editTags').onclick();
    assert(el('sheet').hidden);
    main.onclick(); main.onclick();
    await p.later();
    assert(!el('sheet').hidden && main.disabled);
    assert.match(el('sheetFoot').innerHTML,/重新核对/);
    assert(!el('libraryState').innerHTML.includes(op.operationId));
    assert.equal(reads,1);
    p.click('check'); await p.later();
    assert.equal(reads,2);
    assert.equal(p.reports[p.reports.length-1].operationId,op.operationId);
    p.click('close');
    assert.equal(main.querySelector('span').textContent,'继续核对');
    assert.equal(p.box.document.activeElement,main);
    if (entry === 'editTags') {
      p.tabs[1].click(); await p.later();
      p.click('resume',op.operationId);
    } else main.onclick();
    assert(!el('sheet').hidden && main.disabled);
    deny = false;
    p.click('check'); await p.later();
    assert.equal(writes,1);
    assert.equal(p.requests.length,2);
    assert.equal(p.sync.current().operation,op.operationId);
    assert.deepEqual(p.items().map(function (r) { return r.id; }),plain(op.itemIds));
    assert(!el('libraryState').innerHTML.includes(op.operationId));
    await checkReceipt(p);
  }
}
// 使用正式切换、捕获监听与结果卡处理器，只替代 SVG 路径、动画对象和原生事件派发。
async function flightClicks() {
  for (var action of ['store','editTags']) {
    var capture = {}, animations = 0, cancelled = 0, opens = 0, clicks = 0;
    var p = page({beforeApp:function (box) {
      var doc = box.document, el = doc.getElementById, query = doc.querySelector;
      doc.querySelector = function (s) { return s.startsWith('.brand-logo.') ? el(s) : query(s); };
      box.getComputedStyle = function () { return {getPropertyValue:function (name) {
        return name === '--theme-wave-duration' ? '680ms' : 'linear';
      }}; };
      ['daily','styleSeg','.brand-logo.logo-pink','.brand-logo.logo-blue','flight','flightPath',
        'leftWing','rightWing','butterfly'].forEach(function (key) {
        el(key).getBoundingClientRect = function () {
          var top = action === 'store' ? -820 : 20;
          return {left:30,top:top,width:70,height:40,bottom:top+40};
        };
        el(key).animate = function () {
          animations++;
          return {cancel:function () { cancelled++; }};
        };
      });
      el('flightPath').getTotalLength = function () { return 150; };
      el('flightPath').getPointAtLength = function (n) { return {x:200-n,y:50}; };
      var add = box.addEventListener, remove = box.removeEventListener;
      box.addEventListener = function (name,fn,early) {
        if (!early) return add(name,fn);
        assert(!capture[name]);
        capture[name] = fn;
      };
      box.removeEventListener = function (name,fn,early) {
        if (!early) return remove(name,fn);
        assert.equal(capture[name],fn);
        delete capture[name];
      };
      var focus = el('sheetTitle').focus;
      el('sheetTitle').focus = function () { opens++; focus.call(this); };
    }});
    await generate(p);
    p.replies.push(response);
    p.radio.checked = true; p.radio.change();
    assert.equal(p.box.document.documentElement['data-switching'],'flight');
    assert.equal(p.el('flight').height,action === 'store' ? 0 : 140);
    assert(animations > 0 && capture.pointerdown && capture.click);
    var button = p.action(action), event = {target:button,preventDefault:function () { assert.fail('点击被拦截'); }};
    button.click = function () { clicks++; return button.onclick(); };
    capture.pointerdown(event);
    assert.equal(p.el('flight').hidden,'');
    assert.equal(cancelled,animations);
    assert(!capture.click && !capture.pointerdown);
    button.focus();
    await button.click();
    assert.equal(clicks,1);
    assert.equal(p.requests.length,2);
    assert.equal(p.reports.filter(function (r) { return r.state === 'tagging'; }).length,1);
    if (action === 'store') {
      assert.equal(opens,0);
      assert.equal(p.items().length,2);
      assert.equal(p.sync.current().version,1);
      await checkReceipt(p);
    } else {
      assert.equal(opens,1);
      assert(!p.el('sheet').hidden);
      assert.match(p.el('sheetFoot').innerHTML,/data-do="savePair"/);
      assert.equal(p.items().length,0);
      p.click('close');
      assert.equal(p.sync.current().version,0);
    }
  }
}
async function reference() {
  var p = page(), el = p.el, click = p.click, W = p.box.Workspace, C = W.catalog;
  var data = C.initial(), urlCount = 0, released = [];
  data.items = [
    ['template','晚蓝',['blue']],['template','早蓝',['blue']],['template','双',['blue','daily']],
    ['title','日常标题',['daily']],['image','跳过',['blue']],['body','不匹配',['lilac']]
  ].map(function (r) { return {kind:r[0],text:r[1],tags:r[2]}; });
  var groups = W.reference.groups(data,['blue','blue','daily']);
  assert.deepEqual(plain(groups.map(function (g) { return g.rows.map(function (r) { return r.item.text; }); })),
    [['双','晚蓝','早蓝'],['日常标题'],[]]);
  assert.deepEqual(plain(groups[0].rows[0].hits),['blue','daily']);
  p.tabs[1].click(); await p.later();
  click('add'); click('addType','title');
  el('entryName').value = '日常标题'; el('entryName').oninput();
  p.replies.push('{"color":[],"style":["daily"]}');
  await p.tick(600); click('saveItem'); await p.later();
  var title = p.items()[0];
  click('mark',title.id); click('type','body'); click('tag','lilac');
  var before = el('browseTools').innerHTML, stored = JSON.stringify(p.storage);
  p.box.URL = {revokeObjectURL:function (url) { released.push(url); }};
  W.media.url = function () { return 'blob:' + ++urlCount; };
  W.media.prepare = async function (f,kind) {
    assert.equal(kind,'image');
    return { small:'data:image/jpeg;base64,' + f.payload, thumb:{} };
  };
  function pick(name) {
    el('queryFile').files = [{payload:name,name:'private'}];
    el('queryFile').onchange();
    return p.later();
  }
  click('match');
  assert.match(el('sheetBody').innerHTML,/可能产生模型费用/);
  var old = gate();
  p.replies.push(old.hold, photo);
  await pick('one'); await pick('two');
  old.resolve('{"color":["green"],"style":[]}'); await p.later();
  var request = p.requests[2];
  assert.equal(request.model,'deepseek-flash');
  assert.deepEqual(Object.keys(tagging(request)),['candidates']);
  assert.equal(request.messages[1].content.length,2);
  assert.equal(request.messages[1].content[1].image_url.url,'data:image/jpeg;base64,two');
  assert(!JSON.stringify(request).includes('private'));
  click('runQuery');
  assert.match(el('browseTools').innerHTML,/蓝色.*日常/);
  assert(!el('browseTools').innerHTML.includes('标签筛选'));
  assert.match(el('listing').innerHTML,/暂时没有相同标签的成品模版.*标题.*暂时没有相同标签的文案/);
  assert.match(el('[data-group="title"] .tile-grid').innerHTML,/命中 日常/);
  assert.match(el('browseTools').innerHTML,/blob:2" alt="找参考用的图片"/);
  assert.match(el('bar').innerHTML,/标记 1/);
  assert.match(el('[data-group="title"] .tile-grid').innerHTML,/已标记/);
  assert.equal(p.items().length,1);
  click('mark',title.id);
  assert.match(el('bar').innerHTML,/标记 0/);
  click('mark',title.id);
  click('editQuery'); click('undo'); click('runQuery');
  assert(!el('sheet').hidden);
  click('tag','blue'); click('runQuery');
  assert.match(el('listing').innerHTML,/没有相同标签.*调整标签.*换张图/);
  el('apiKey').value = '';
  click('match'); await pick('three');
  assert.match(el('tagState').innerHTML,/手选一项.*设置 → 模型接口/);
  assert(!/data-id="daily"[^>]*aria-pressed="true"/.test(el('draftTags').innerHTML));
  click('tag','daily'); click('runQuery'); click('quitQuery');
  assert.equal(el('browseTools').innerHTML,before);
  assert.match(el('bar').innerHTML,/标记 1/);
  click('openMarks');
  assert.match(el('marks').innerHTML,/日常标题/);
  click('close');
  assert.deepEqual(released,['blob:1','blob:2','blob:3']);
  el('apiKey').value = 'fixture';
  click('match');
  var late = gate(); p.replies.push(late.hold);
  await pick('four'); click('tag','green'); click('runQuery');
  late.resolve(photo); await p.later();
  assert.match(el('browseTools').innerHTML,/绿色/);
  assert(!el('browseTools').innerHTML.includes('蓝色'));
  click('quitQuery'); click('match'); p.replies.push('bad');
  await pick('five');
  assert.match(el('tagState').innerHTML,/手选一项/);
  click('runQuery'); assert(!el('sheet').hidden);
  click('close');
  assert.deepEqual(released,['blob:1','blob:2','blob:3','blob:4','blob:5']);
  assert.equal(JSON.stringify(p.storage),stored);
  assert.equal(el('imageElements').value,'');
  assert.equal(p.items().length,1);
  assert.deepEqual(p.logs,[]);
}
(async function () {
  ['pairs','reference','marks','browse'].forEach(function (file) {
    assert(!/state\.images|imageElements|localStorage|console\.|EVOLVE/.test(fs.readFileSync('workspace/'+file+'.js','utf8')));
  });
  await pairs(); await failures(); await races(); await registration(); await pendingPair(); await flightClicks(); await reference();
  await require('./workspace-browse')(page);
  console.log('workspace-flow 通过，找参考、工坊双入口、原卡提示、取消、重试和回执隔离');
})().catch(function (e) { console.error(e); process.exitCode = 1; });

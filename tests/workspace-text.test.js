var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var logs = [], storage = {}, ids = {}, pending = [];
var sandbox = { crypto: require('crypto').webcrypto, URL: URL, AbortController: AbortController,
  console: {}, setTimeout: setTimeout, clearTimeout: clearTimeout,
  localStorage: { setItem: function (k, v) { storage[k] = v; }, getItem: function (k) { return storage[k]; } },
  document: { getElementById: function (id) { return ids[id] || (ids[id] = { value: '' }); } } };
['log','error','warn','info','debug'].forEach(function (key) {
  sandbox.console[key] = function () { logs.push(Array.from(arguments).map(String).join(' ')); };
});
sandbox.window = sandbox;
vm.createContext(sandbox);
function read(path) { return fs.readFileSync(path, 'utf8'); }
function load(path) { vm.runInContext(read(path), sandbox, { filename: path }); }
function plain(v) { return JSON.parse(JSON.stringify(v)); }

var html = read('index.html'), prototype = read('原型/文案工坊-重设计.html');
function style(s) {
  assert.strictEqual(s.match(/<style\b/gi).length, 1);
  assert.strictEqual(s.match(/<\/style>/gi).length, 1);
  assert.ok(!s.includes('class="theme-wave"') && !s.includes('::view-transition'));
  assert.ok(s.includes('<svg id="flight"'));
  assert.deepStrictEqual(s.match(/--theme-wave-duration: \d+ms/g),
    ['--theme-wave-duration: 900ms','--theme-wave-duration: 680ms']);
  [940,779,610,370].forEach(function (width) {
    assert.strictEqual(s.split('@media(max-width:' + width + 'px)').length, 2);
  });
  assert.ok(!/html\s*\{[^}]*overflow:\s*hidden|body\s*\{[^}]*overflow:\s*auto/.test(s));
  return s.match(/<style>[\s\S]*?<\/style>/)[0];
}
assert.strictEqual(style(html), style(prototype));
var scripts = Array.from(html.matchAll(/<script src="([^"]+)"/g), function (m) { return m[1]; });
assert.strictEqual(new Set(scripts.map(function (s) { return s.split('?v=')[1]; })).size, 1);
assert.ok(scripts.every(function (s) { return /\?v=\d{8}(-\d+)?$/.test(s); }));
var labScripts = Array.from(read('media-lab/index.html').matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g), function (m) { return m[1]; });
assert.deepStrictEqual(labScripts, scripts.slice(6,8).map(function (s) { return '../' + s; }));
var allNames = scripts.map(function (s) { return s.split('?')[0]; });
var vendor = 'assets/cos/cos-js-sdk-v5.min.js';
var cloudFiles = ['cos','cos-files','cos-store','cloud','cloud-history'].map(function (s) { return 'workspace/' + s + '.js'; });
assert.strictEqual(allNames.length,27);
assert.deepStrictEqual(allNames.slice(19,25),[vendor].concat(cloudFiles));
var names = allNames.slice(0,19).concat(allNames.slice(25));
assert.deepStrictEqual(names.filter(function (s) { return !s.startsWith('workspace/'); }),
  ['styles/common.js','styles/vivid.js','styles/daily.js','evolve.js','prompt.js','auth.js','app.js']);
assert.strictEqual(names[5], 'auth.js');
assert.strictEqual(names.length, 21);
assert.deepStrictEqual(names.slice(6, -1), ['catalog','media','files','sync','tagging','views','media-view','editor','submission','reference','pairs','marks','browse','ui']
  .map(function (key) { return 'workspace/' + key + '.js'; }));
assert.ok(names.indexOf('workspace/editor.js') > names.indexOf('workspace/views.js'));
assert.ok(names.indexOf('workspace/editor.js') < names.indexOf('workspace/ui.js'));
assert.strictEqual(names[names.length-1], 'app.js');
assert.ok(html.indexOf('id="appWrap"') < html.indexOf('id="library"'));
assert.ok(html.includes('id="library" class="library-layout" hidden'));
assert.ok(html.includes('class="columns" id="studio"'));
assert.ok(!/mediaData|brandData|data:image\/|离线演示/.test(html));
assert.ok(html.includes('id="settingsModal"') && html.includes('id="sheet"'));
names.slice(0, 3).forEach(load);
load('prompt.js');
allNames.slice(6, -1).filter(function (name) { return name !== vendor; }).forEach(function (name) {
  var src = read(name);
  assert.ok(name.startsWith('workspace/'));
  assert.ok(src.trim().split('\n').length <= 500);
  assert.ok(!/\?\.|\?\?|localStorage|EVOLVE|console\.|=>|\b(?:let|const)\b/.test(src));
  load(name);
});
var W = sandbox.Workspace, C = W.catalog, V = W.views, P = sandbox.PromptEngine;
function request(messages) {
  return new Promise(function (resolve, reject) { pending.push({ resolve: resolve, reject: reject, messages: messages }); });
}
function draft(data) { return W.draft(data, request, function () {}); }
function row(kind, text, tags) { return { id: W.uid(), kind: kind, tags: tags, text: text, original: text }; }
function add(data, item) { return C.apply(data, { type: 'item', item: item, create: true }); }
var blue = JSON.stringify({ color: ['blue','blue','unknown','daily','brand'], style: ['daily','blue','self'] });
async function text() {
  var data = C.initial(), ids = [], marks = W.marks.store();
  function markedText(snapshot) {
    marks.reconcile(snapshot);
    return W.marks.text(marks.rows());
  }
  assert.strictEqual(data.items.length, 0);
  assert.ok(!C.validText('title', '  ') && !C.validText('title', '一\n二'));
  assert.ok(!C.validText('body', ' \n '));
  for (var kind of ['title','body']) {
    var d = draft(data), value = kind === 'title' ? '  测试蓝  ' : '正文\n\n换行';
    d.input(value);
    assert.strictEqual(d.status, 'tagging');
    var task = d.recognize(), call = pending.shift();
    var message = JSON.parse(call.messages[1].content);
    assert.deepStrictEqual(Object.keys(message), ['text','candidates']);
    assert.strictEqual(message.text, value);
    assert.deepStrictEqual(Object.keys(message.candidates), ['color','style']);
    assert.ok(!call.messages[1].content.includes('品牌方'));
    call.resolve(blue);
    await task;
    assert.strictEqual(d.status, 'editable');
    assert.deepStrictEqual(plain(d.selected()), ['blue','daily']);
    var item = row(kind, d.text, d.selected());
    data = add(data, item);
    ids.push(item.id);
    marks.reconcile(data);
    marks.toggle(item.id);
    assert.strictEqual(C.byId(data.items, item.id).text, value);
    assert.strictEqual((V.picker(data, item.tags).match(/aria-pressed="true"/g) || []).length, 2);
    d.toggle('blue');
    d.toggle('self');
    d.undo();
    task = d.recognize();
    pending.shift().resolve(blue);
    await task;
    assert.deepStrictEqual(plain(d.selected()), ['self']);
    d.close();
  }
  assert.strictEqual(markedText(data), '  测试蓝  \n\n正文\n\n换行');
  assert.strictEqual(W.marks.text(marks.rows().slice(1)), '正文\n\n换行');
  assert.strictEqual(C.filtered(data, ['blue','daily']).length, 2);
  data = add(data, row('body','又一条',['lilac','daily']));
  data = add(data, row('title','另一条',['blue','vivid']));
  assert.strictEqual(C.filtered(data, ['blue','lilac','daily']).length, 3);
  assert.strictEqual(C.filtered(data, ['blue','brand']).length, 0);
  assert.strictEqual(C.filtered(data, []).length, 4);
  assert.ok(C.phrase('试试{颜色}\n再试{妆容}'));
  ['{}','{　}','{{颜色}}','{颜色{妆}}','{颜\n色}','{a} {','{颜\r色}','无空位'].forEach(function (x) {
    assert.ok(!C.phrase(x));
  });
  var title = C.copy(C.byId(data.items, ids[0]));
  title.text = '今天试试{颜色}';
  var saved = C.apply(data, { type: 'item', item: title });
  assert.notStrictEqual(markedText(data), markedText(saved));
  assert.strictEqual(markedText(saved), '今天试试{颜色}\n\n正文\n\n换行');
  saved = C.apply(saved, { type: 'dim', id: 'color', name: '色调' });
  assert.strictEqual(C.byId(saved.items, title.id).text, '今天试试{颜色}');
  title.text = title.original;
  assert.strictEqual(markedText(C.apply(saved, { type: 'item', item: title })), markedText(data));
  assert.throws(function () { C.apply(saved, { type: 'dim', id: 'color', name: '风格' }); }, /duplicate/);
  assert.throws(function () { C.apply(saved, { type: 'tag', id: W.uid(), dim: 'color', create: true, name: ' 蓝色 ' }); }, /duplicate/);
  assert.throws(function () { C.apply(saved, { type: 'tag', id: 'blue', target: 'self' }); });
  var x = W.uid(), y = W.uid();
  data = C.apply(data, { type: 'dim', id: x, create: true, name: '<b>自定</b>' });
  data = C.apply(data, { type: 'tag', id: y, dim: x, create: true, name: '蓝色' });
  assert.ok(!V.picker(data, []).includes('<b>'));
  assert.ok(!V.words('<img src=x onerror=alert(1)>').includes('<img'));
  assert.ok(!V.tile(data, row('title','"><script>',['blue']), {}, {}).includes('<script>'));
  data = add(data, row('title','同时选中',['blue',y]));
  assert.deepStrictEqual(plain(C.impact(data, x, 'color').repeated), ['蓝色']);
  var merged = C.apply(data, { type: 'dim', id: x, target: 'color' });
  assert.strictEqual(C.resolve(merged, y), 'blue');
  assert.strictEqual(C.resolve(merged, x), 'color');
  assert.deepStrictEqual(plain(merged.items[0].tags), ['blue']);
  assert.ok(!JSON.stringify(C.candidates(merged)).includes('blue'));
  assert.strictEqual(C.candidates(merged).color.length, 4);
  merged = C.apply(merged, { type: 'tag', id: 'blue', target: 'green' });
  assert.deepStrictEqual(plain(C.migrate(merged, [y,'blue','green'])), ['green']);
  assert.strictEqual(C.filtered(merged, [y]).length, 4);
  merged = C.apply(merged, { type: 'tag', id: 'vivid', target: 'daily' });
  assert.strictEqual(merged.styles.vivid, 'daily');
  assert.strictEqual(markedText(merged), markedText(data));
  var renamed = C.apply(data, { type: 'dim', id: 'source', name: '色系' });
  assert.deepStrictEqual(plain(C.candidates(renamed)), plain(C.candidates(data)));
  var moved = C.apply(data, { type: 'dim', id: 'color', target: 'source' });
  assert.deepStrictEqual(plain(C.candidates(moved)), plain(C.candidates(data)));
  var z = W.uid();
  moved = C.apply(moved, { type: 'tag', id: z, dim: 'source', name: '含义不明', create: true });
  assert.ok(!JSON.stringify(C.candidates(moved)).includes(z));

  d = draft(data);
  d.input('旧');
  var old = d.recognize(), previous = pending.shift();
  d.input('新');
  task = d.recognize();
  d.toggle('lilac');
  pending.shift().resolve(blue);
  await task;
  previous.resolve('{"color":["green"],"style":["vivid"]}');
  await old;
  assert.deepStrictEqual(plain(d.selected()), ['lilac','daily']);
  d.input('再改');
  assert.deepStrictEqual(plain(d.selected()), ['lilac']);
  task = d.recognize();
  pending.shift().reject('network');
  await task;
  assert.strictEqual(d.status, 'failed');
  d.manualMode();
  assert.deepStrictEqual(plain(d.selected()), ['lilac']);
  d.close();
  d = draft(data);
  d.input('文字');
  d.toggle(y);
  old = d.recognize();
  previous = pending.shift();
  d.reconcile(merged);
  previous.resolve(blue);
  await old;
  assert.deepStrictEqual(plain(d.selected()), ['green']);
  task = d.recognize();
  pending.shift().resolve('{"color":[],"style":[]}');
  await task;
  assert.strictEqual(d.status, 'editable');
  assert.deepStrictEqual(plain(d.selected()), ['green']);
  old = d.recognize();
  previous = pending.shift();
  d.close();
  previous.resolve(blue);
  await old;
  assert.deepStrictEqual(plain(d.selected()), ['green']);
  var renamedValue = C.apply(data, { type: 'tag', id: 'blue', name: '新名称' });
  d = draft(data);
  d.input('文字');
  old = d.recognize();
  previous = pending.shift();
  d.reconcile(renamedValue);
  previous.resolve(blue);
  await old;
  assert.deepStrictEqual(plain(d.selected()), []);
  d.close();
  assert.throws(function () { P.parseTags('{}', C.candidates(data)); }, /parse/);
}

async function privacy() {
  var script = read('app.js').replace('  bindAndInit();', '  window.core = callLLMCore;');
  vm.runInContext(script, sandbox);
  var markers = ['fixture-' + W.uid(), Buffer.from(W.uid()).toString('base64'), '独有文案' + W.uid()];
  var secret = markers.join('|');
  function call(messages) { return sandbox.core(messages, 0.2, 900, { tagging: true, webSearch: true, timeoutMs: 20 }); }
  ids.apiKey = { value: '' };
  ids.model = { value: 'deepseek-flash' };
  ids.baseUrl = { value: 'https://api.deepseek.com/v1' };
  await assert.rejects(call([]), function (e) { return e === 'config'; });
  ids.apiKey.value = markers[0];
  var requests = [];
  function response(data) { return { ok: true, json: async function () { return data; } }; }
  var cases = {
    http: function () { return { ok: false, statusText: secret, json: function () { throw Error(secret); } }; },
    service: function () { return response({ error: { message: secret }, choices: [{ message: { content: blue } }] }); },
    empty: function () { return response({ choices: [], diagnostic: secret }); },
    network: function () { throw Error(secret); },
    parse: function () { return { ok: true, json: function () { throw Error(secret); } }; },
    timeout: function (signal) { return new Promise(function (_, reject) {
      signal.addEventListener('abort', function () { reject(Error(secret)); });
    }); }
  };
  for (var code of Object.keys(cases)) {
    sandbox.fetch = function (url, options) {
      requests.push(JSON.parse(options.body));
      return cases[code](options.signal);
    };
    await assert.rejects(call([]), function (e) { return e === code; });
    var d = draftViaModel();
    await d.recognize();
    assert.strictEqual(d.error, code);
    assert.strictEqual(d.text, markers[2]);
    assert.ok(V.tagState(d).includes('改为手动保存') && V.tagState(d).includes('重试'));
    markers.forEach(function (s) {
      assert.ok(!JSON.stringify([V.tagState(d), d.error, logs, storage]).includes(s));
    });
    d.manualMode();
    d.toggle('self');
    assert.deepStrictEqual(plain(d.selected()), ['self']);
    d.close();
  }
  sandbox.fetch = function () { return response({ choices: [{ message: { content: secret } }] }); };
  var invalid = draftViaModel();
  await invalid.recognize();
  assert.strictEqual(invalid.error, 'parse');
  assert.ok(!V.tagState(invalid).includes(markers[0]));
  requests.forEach(function (body) {
    assert.strictEqual(body.model, 'deepseek-flash');
    assert.ok(!('tools' in body) && !('tool_choice' in body) && !('web_search_options' in body));
  });
  assert.deepStrictEqual(logs, []);
  assert.deepStrictEqual(storage, {});
  function draftViaModel() {
    var t = W.draft(C.initial(), call, function () {});
    t.input(markers[2]);
    return t;
  }
}
// 只模拟模块和抽屉实际用到的 DOM，验证切换不替换工坊节点。
async function modules() {
  var dom = {}, events = {}, apiCalls = 0, doc = sandbox.document;
  function el(id) {
    return dom[id] || (dom[id] = {
      id: id, dataset: {}, style: {}, hidden: false, innerHTML: '', textContent: '',
      getClientRects: function () { return [1]; },
      insertAdjacentHTML: function (_, v) { this.innerHTML += v; },
      addEventListener: function (key, fn) { this[key] = fn; },
      setAttribute: function (key, value) { this[key] = value; },
      removeAttribute: function (key) { delete this[key]; },
      focus: function () { doc.activeElement = this; },
      querySelector: function (s) { return el(s); },
      querySelectorAll: function () { return []; },
      contains: function () { return true; },
      closest: function () { return null; },
      appendChild: function (n) { n.parentNode = this; }
    });
  }
  var buttons = [el('first'), el('second')];
  buttons[0].dataset.go = 'studio';
  buttons[1].dataset.go = 'library';
  doc.getElementById = el;
  doc.querySelector = el;
  doc.querySelectorAll = function () { return buttons; };
  doc.body = el('body');
  doc.body.style.overflow = '';
  doc.addEventListener = sandbox.addEventListener = function (key, fn) { events[key] = fn; };
  sandbox.visualViewport = { scale: 1, offsetTop: 10, height: 420, addEventListener: sandbox.addEventListener };
  var studio = el('studio');
  studio.innerHTML = '保留输入与图片';
  studio.result = [];
  el('appWrap').style.display = 'none';
  el('settingsModal').hidden = el('library').hidden = el('sheet').hidden = true;
  var resume, fault, writes = [], client = W.sync.client;
  var store = W.sync.memory(null, function (method, version, run) {
    if (method === 'create') writes.push(version);
    return fault ? fault(method, version, run) : run();
  });
  var reports = [];
  W.sync.client = function () { return client(store, function (r) { reports.push(r); }, 0); };
  doc.scrollingElement = { scrollTop: 120 };
  el('listing').firstChild = el('grid');
  var content = el('sheetBody');
  Object.defineProperty(content, 'innerHTML', { get: function () { return this.html; }, set: function (value) {
    this.html = value; this.childNodes = [];
    delete dom.entryName;
    if (value.includes('id="entryName"')) this.childNodes.push(el('entryName'));
  } });
  content.appendChild = function (node) { dom[node.id] = node; this.childNodes.push(node); node.parentNode = this; };
  W.mount({ icons: { x: '', copy: '' },
    tag: function () { apiCalls++; return Promise.reject('config'); },
    configure: function (fn) { assert.ok(el('sheet').hidden); resume = fn; }
  });
  W.sync.client = client;
  buttons[1].click();
  assert.ok(el('library').hidden);
  el('appWrap').style.display = '';
  buttons[1].click();
  studio.result.push('在途生成');
  assert.ok(studio.hidden && !el('library').hidden);
  assert.strictEqual(doc.scrollingElement.scrollTop, 0);
  assert.match(el('libraryState').innerHTML, /读取中/);
  await new Promise(setImmediate);
  assert.match(el('libraryState').innerHTML, /本页暂存，刷新即清空/);
  assert.match(el('listing').innerHTML, /存入第一条/);
  var b = el('marksEntry');
  b.dataset.do = 'openMarks';
  b.closest = function () { return b; };
  el('library').click({ target: b });
  assert.strictEqual(el('marks').parentNode, el('sheetBody'));
  assert.strictEqual(el('sheet').style.height, '420px');
  assert.strictEqual(doc.activeElement, el('sheetTitle'));
  buttons[0].click();
  assert.ok(studio.hidden);
  var prevented = false;
  el('sheet').keydown({ key: 'Escape', preventDefault: function () { prevented = true; } });
  assert.ok(prevented && el('sheet').hidden);
  assert.strictEqual(doc.activeElement, b);
  assert.strictEqual(el('marks').parentNode, el('marksDock'));
  buttons[0].click();
  assert.strictEqual(el('studio'), studio);
  assert.ok(!studio.hidden && el('library').hidden);
  assert.strictEqual(studio.innerHTML, '保留输入与图片');
  assert.deepStrictEqual(studio.result, ['在途生成']);
  assert.strictEqual(apiCalls, 0);
  buttons[1].click();
  await new Promise(setImmediate);
  b.dataset.do = 'add';
  el('library').click({ target: b });
  assert.match(el('sheetBody').innerHTML, /上传图片/);
  b.dataset.do = 'addType';
  b.dataset.id = 'title';
  el('sheet').click({ target: b });
  el('entryName').value = '设置往返';
  el('entryName').oninput();
  b.dataset.do = 'recognize';
  el('sheet').click({ target: b });
  await new Promise(setImmediate);
  assert.ok(el('tagState').innerHTML.includes('设置模型接口'));
  b.dataset.do = 'configure';
  el('sheet').click({ target: b });
  assert.ok(el('sheet').hidden);
  resume();
  assert.ok(!el('sheet').hidden);
  assert.strictEqual(el('entryName').value, '设置往返');
  assert.strictEqual(apiCalls, 1);
  b.dataset.do = 'close';
  el('sheet').click({ target: b });
  // 经实际委托事件提交。只控制存储回复，状态机与按钮渲染均使用正式实现。
  var sheet = el('sheet'), foot = el('sheetFoot'), libraryState = el('libraryState');
  function click(act, id) {
    var target = el('action-' + act);
    target.dataset = { do: act, id: id || '' };
    target.closest = function () { return target; };
    (sheet.hidden ? el('library') : sheet).click({ target: target });
  }
  function draftEntry(text) {
    click('add');
    click('addType','title');
    el('entryName').value = text;
    el('entryName').oninput();
    click('manual');
    click('tag', 'blue');
    assert.strictEqual(el('.cta').disabled, false);
    return el('entryName');
  }
  function action(name) { assert.ok(foot.innerHTML.includes('data-do="' + name + '"'), name); }
  function idle() { return new Promise(setImmediate); }
  function resumePending(id) {
    assert.ok(libraryState.innerHTML.includes('data-do="resume" data-id="' + id + '"'));
    click('resume', id);
    assert.strictEqual(sheet.hidden, false);
    assert.strictEqual(content.inert, '');
    action('check');
  }

  // 失败保留原文，重试和连点只写一次。
  var failed = draftEntry('读取前失败');
  fault = function () { throw Error('private-marker'); };
  click('saveItem');
  await idle();
  action('retry');
  assert.match(foot.innerHTML, /保存失败/);
  assert.ok(!foot.innerHTML.includes('private-marker'));
  assert.strictEqual(el('entryName'), failed);
  fault = null;
  click('retry'); click('retry'); click('saveItem');
  await idle();
  assert.ok(sheet.hidden);
  assert.deepStrictEqual(writes, [1]);
  assert.strictEqual((await store.get(1)).items.length, 1);

  // 在另一端改名后，两种冲突出口都不偷偷覆盖。
  var other = client(store);
  for (var exit of ['redo','remote']) {
    var before = draftEntry('冲突草稿');
    await other.read();
    await other.save(other.begin(other.current()), { type: 'tag', id: 'blue', name: '改名' + exit });
    var count = writes.length;
    click('saveItem');
    await idle();
    assert.match(foot.innerHTML, /编辑时.*\n最新版/);
    action('redo'); action('remote');
    assert.strictEqual(el('entryName'), before);
    click(exit);
    if (exit === 'redo') {
      assert.strictEqual(el('entryName').value, '冲突草稿');
      assert.match(el('draftTags').innerHTML, /改名redo/);
      click('close');
    }
    assert.ok(sheet.hidden);
    assert.strictEqual(writes.length, count);
  }

  // 登记中取消，首次读取一直被拒。抽屉可先离开，回来核对原稿，不自动重交。
  var original = draftEntry('保留这份草稿'), finish;
  fault = function (method, v, run) {
    if (method === 'create') return new Promise(function (resolve) { finish = resolve; });
    return run();
  };
  click('saveItem'); click('saveItem');
  await idle();
  action('cancelOp');
  click('cancelOp');
  await idle();
  var id = reports[reports.length - 1].operationId;
  var submitted = writes.length;
  fault = function () { throw 'denied'; };
  click('check');
  await idle();
  assert.match(foot.innerHTML, /取消待确认/);
  assert.ok(!foot.innerHTML.includes('data-do="retry"'));
  action('later'); click('later');
  assert.ok(sheet.hidden && !('inert' in el('appWrap')));
  assert.strictEqual(doc.body.style.overflow, '');
  buttons[0].click();
  assert.ok(!studio.hidden);
  buttons[1].click();
  await idle();
  assert.match(libraryState.innerHTML, /读取失败/);
  resumePending(id);
  assert.strictEqual(el('entryName'), original);
  sheet.keydown({ key: 'Escape', preventDefault: function () {} });
  assert.ok(sheet.hidden);
  resumePending(id);
  click('close');
  assert.ok(sheet.hidden);
  fault = null;
  click('refresh');
  await idle();
  var fresh = draftEntry('另一份草稿');
  finish();
  await idle();
  assert.strictEqual(el('entryName'), fresh);
  assert.strictEqual(el('entryName').value, '另一份草稿');
  action('saveItem');
  click('close');
  resumePending(id);
  assert.strictEqual(el('entryName').value, '保留这份草稿');
  click('check');
  await idle();
  await new Promise(function (done) { setTimeout(done, 5); });
  assert.ok(sheet.hidden);
  assert.strictEqual(el('notice').textContent, '已取消');
  assert.ok(!libraryState.innerHTML.includes('data-do="resume"'));
  assert.strictEqual(writes.length, submitted);
  assert.strictEqual(reports[reports.length - 1].operationId, id);

  var itemId = (await store.get(1)).items[0].id;
  fault = function (method, v, run) { if (method === 'get' && v === 4) throw 'denied'; return run(); };
  click('detail', itemId); click('saveTags'); await idle();
  var savedId = reports[reports.length - 1].operationId;
  action('later'); click('later'); click('detail', itemId);
  action('check'); click('saveTags');
  fault = null;
  click('check'); await idle();
  assert.ok(sheet.hidden && writes.length === submitted + 1);
  assert.strictEqual(reports[reports.length - 1].operationId, savedId);
  await require('./workspace-labels')(W, el, click, store);
}
text().then(privacy).then(modules).then(function () { console.log('workspace text tests passed'); })
  .catch(function (e) { console.error(e); process.exitCode = 1; });

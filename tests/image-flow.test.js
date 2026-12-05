var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

function element() {
  var html = '';
  var listeners = {};
  var selectors = {};
  var classes = new Set();
  return {
    value: '', textContent: '', placeholder: '', title: '', disabled: false, style: {}, children: [],
    get innerHTML() { return html; },
    set innerHTML(value) { html = value; this.children = []; },
    classList: {
      add: function (name) { classes.add(name); },
      remove: function (name) { classes.delete(name); },
      contains: function (name) { return classes.has(name); }
    },
    addEventListener: function (type, handler) { listeners[type] = handler; },
    emit: function (type, event) { return listeners[type].call(this, event); },
    setAttribute: function (name, value) { this[name] = value; },
    getAttribute: function (name) { return this[name]; },
    appendChild: function (child) { this.children.push(child); },
    replaceChild: function (child, old) { this.children[this.children.indexOf(old)] = child; },
    querySelector: function (selector) {
      if (['.callout', '.error', '.card-issues'].indexOf(selector) !== -1) return null;
      if (!selectors[selector]) selectors[selector] = element();
      return selectors[selector];
    },
    querySelectorAll: function () { return []; }
  };
}

function setup(saved) {
  var ids = {};
  [
    'results', 'baseUrl', 'apiKey', 'model', 'count', 'temperature', 'tempVal',
    'resultsCount', 'copyAllBtn', 'genBtn', 'genBtnLabel', 'pastCopies', 'keywords',
    'styleSeg', 'styleNote', 'apiStatus', 'apiStatusText', 'setupCallout', 'setupGo',
    'settingsBtn', 'settingsClose', 'settingsModal', 'appWrap',
    'tab-api', 'tab-lib', 'tab-about', 'pane-api', 'pane-lib', 'pane-about',
    'libRefresh', 'libReset', 'libCat', 'libOnlyCand',
    'actionRow', 'memeToggle', 'memeRefresh', 'memeMeta', 'memeChips', 'sceneToggle',
    'imagePick', 'imageFile', 'imageStrip', 'imageThumbs', 'imageElements', 'imageRedo', 'imageStatus',
    'visionModel', 'fixedVivid', 'fixedDaily'
  ].forEach(function (id) { ids[id] = element(); });
  ids.imageStrip.hidden = true;
  ids.imageStatus.classList.add('sr-only');
  var storage = Object.assign({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'writer', count: '1' }, saved);
  var daily = element();
  daily.value = 'daily';
  daily.closest = function () { return null; };
  var panel = element();
  var icon = element();
  var requests = [];
  var responses = [];
  var timers = [];
  var context = {
    console: console, URL: URL, AbortController: AbortController,
    setTimeout: function (fn, ms) { var timer = { fn: fn, ms: ms }; timers.push(timer); return timer; },
    clearTimeout: function () {},
    localStorage: {
      getItem: function (key) { return storage[key] || null; },
      setItem: function (key, value) { storage[key] = value; }
    },
    document: {
      documentElement: element(), body: element(),
      getElementById: function (id) { return ids[id] || null; },
      addEventListener: function () {},
      querySelector: function (selector) {
        if (selector === '.panel-input') return panel;
        return selector === 'link[rel="icon"]' ? icon : null;
      },
      querySelectorAll: function (selector) { return selector === 'input[name="style"]' ? [daily] : []; },
      createElement: element
    },
    fetch: async function (url, options) {
      requests.push({ url: url, headers: options.headers, body: JSON.parse(options.body) });
      var response = responses.shift();
      if (typeof response === 'function') response = await response(options.signal);
      assert.ok(response, '未计划的接口调用');
      return { ok: true, json: async function () { return response; } };
    }
  };
  context.window = context;
  vm.createContext(context);
  ['styles/common.js', 'styles/vivid.js', 'styles/daily.js', 'prompt.js', 'app.js'].forEach(function (file) {
    var code = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
    if (file === 'app.js') {
      code = code.replace(/\}\)\(\);\s*$/, [
        'window.imageTest = {',
        '  state: state, analyze: analyzeImages, add: addImageFiles, request: callLLMCore,',
        '  replaceCompression: function () {',
        '    compressImageFile = async function (file) { return file.dataUrl; };',
        '  }',
        '};',
        '})();'
      ].join('\n'));
    }
    vm.runInContext(code, context, { filename: file });
  });
  context.imageTest.replaceCompression();
  return {
    ids: ids, api: context.imageTest, context: context, storage: storage, daily: daily, panel: panel,
    requests: requests, responses: responses, timers: timers
  };
}

function image(data, type, name) {
  return { type: type || 'image/jpeg', name: name || 'lens.jpg', size: 4000, dataUrl: 'data:image/jpeg;base64,' + data };
}

function reply(text) {
  return { choices: [{ message: { content: text } }] };
}

function visualReply(color) {
  return reply(JSON.stringify({ colorWords: [color, '虹彩'], pattern: ['细黑锁边'], light: [], vibe: ['仙气'] }));
}

function draft(title, firstLine) {
  return reply('# ' + title + '\n> ' + (firstLine || '一') + '\n> 二\n> 三');
}

function hold(app) {
  var release;
  var pending = new Promise(function (resolve) { release = resolve; });
  app.responses.push(function () { return pending; });
  return release;
}

async function flush() {
  await new Promise(function (resolve) { setImmediate(resolve); });
}

function testHelpers(app) {
  var fit = app.context.ImageTools.fitSize;
  var validate = app.context.ImageTools.validateImageFile;
  assert.deepStrictEqual(Object.assign({}, fit(2000, 1500, 1280)), { w: 1280, h: 960 });
  assert.deepStrictEqual(Object.assign({}, fit(800, 2000, 1280)), { w: 512, h: 1280 });
  var small = fit(100, 50, 1280);
  assert.ok(Math.max(small.w, small.h) <= 1280);
  assert.strictEqual(small.w / small.h, 2);
  assert.deepStrictEqual(Object.assign({}, fit(10000, 1, 1280)), { w: 1280, h: 1 });
  ['jpeg', 'png', 'webp', 'gif'].forEach(function (type) {
    assert.strictEqual(validate(image('', 'image/' + type)).ok, true);
    assert.strictEqual(validate({ type: '', name: 'lens.' + type.toUpperCase(), size: 4 }).ok, true);
  });
  assert.strictEqual(validate({ type: 'text/plain', name: 'notes.txt', size: 1 }).ok, false);
  var jpeg = image('');
  assert.strictEqual(validate(jpeg, 3).ok, false);
  assert.strictEqual(validate(jpeg, 1, 8000, 6000).ok, false);
  jpeg.size = 15 * 1024 * 1024 + 1;
  assert.strictEqual(validate(jpeg).ok, false);
}

async function testRequestAndResponse() {
  var app = setup();
  var ids = app.ids;
  var file = image('AAAA');
  var other = image('AAAB', 'image/webp', 'lens.webp');
  testHelpers(app);
  assert.strictEqual(ids.visionModel.value, 'deepseek-flash');
  assert.strictEqual(ids.fixedVivid.value, '');
  assert.strictEqual(ids.fixedDaily.value, '');
  ['visionModel', 'fixedVivid', 'fixedDaily'].forEach(function (id, i) {
    ids[id].value = ['vision-test', '定轴', '半年抛'][i];
    ids[id].emit('input');
    assert.strictEqual(app.storage[id], ids[id].value);
  });
  ids.model.value = '';
  var release = hold(app);
  await app.api.add([file, other]);
  assert.strictEqual(ids.imageStrip.hidden, false);
  assert.strictEqual(ids.imageStrip.classList.contains('is-loading'), true);
  assert.strictEqual(ids.imageRedo.disabled, true);
  assert.strictEqual(ids.imageElements.disabled, false);
  assert.strictEqual(ids.imageElements.placeholder, '正在看图…');
  assert.strictEqual(ids.imageThumbs.children[0].children[0].alt, '美瞳图 1');
  assert.strictEqual(app.requests[0].body.model, 'vision-test');
  var content = app.requests[0].body.messages[1].content;
  assert.ok(Array.isArray(content));
  assert.strictEqual(content[0].type, 'text');
  assert.deepStrictEqual(content.slice(1), [file, other].map(function (item) {
    return { type: 'image_url', image_url: { url: item.dataUrl } };
  }));
  assert.ok(app.timers.some(function (timer) { return timer.ms === 30000; }));
  release(visualReply('紫贝壳'));
  await flush();
  assert.strictEqual(ids.imageElements.value, '紫贝壳 虹彩 细黑锁边 仙气');
  assert.ok(ids.imageStatus.textContent.includes('看图完成'));
  assert.strictEqual(ids.imageRedo.disabled, false);
  assert.ok(Object.keys(app.storage).every(function (key) { return !app.storage[key].includes('data:image/'); }));

  app.responses.push(visualReply('紫贝壳'));
  await app.api.request([], 0.2, 900, { model: ' deepseek-flash ' });
  assert.strictEqual(app.requests[1].body.model, 'deepseek-flash');
  assert.deepStrictEqual(app.requests[1].body.thinking, { type: 'disabled' });
}

async function testFailuresAndGenerationInputs() {
  var app = setup({ fixedVivid: '定轴', fixedDaily: '半年抛' });
  var ids = app.ids;
  app.responses.push({ error: { message: 'bad' } });
  await app.api.add([image('AAAA')]);
  await flush();
  assert.strictEqual(ids.imageElements.placeholder, '看图失败，点右侧按钮重试（也可以手动填）');
  assert.strictEqual(ids.imageRedo.title, 'bad');
  assert.strictEqual(ids.imageRedo.disabled, false);
  assert.ok(ids.imageStatus.textContent.includes('看图失败'));
  assert.strictEqual(ids.results.innerHTML, '');

  // 看图在途时点生成：先等看图，回来后才发主请求；请求里带的是元素框当时的内容
  var release = hold(app);
  var vision = ids.imageRedo.emit('click');
  var generating = ids.genBtn.onclick();
  await flush();
  assert.strictEqual(app.requests.length, 2, '看图没回来之前不发主请求');
  assert.strictEqual(ids.genBtn.disabled, true);
  ids.imageElements.value = '我的观察';
  ids.imageElements.emit('input');
  app.responses.push(draft('初稿', '29r'));
  release(visualReply('烟灰紫'));
  await generating;
  await vision;
  assert.strictEqual(app.requests.length, 3);
  assert.strictEqual(app.requests[2].body.model, 'writer');
  assert.ok(ids.results.children[0].innerHTML.includes('29r 不是你资料里写的价格，发布前删掉或改成你填的价格。'));
  assert.strictEqual(ids.imageElements.value, '我的观察', '等待期间手改的内容不被看图结果覆盖');

  // 「换一条」沿用生成时的快照：之后改输入框和设置都不影响
  ids.imageElements.value = '青绿';
  ids.fixedVivid.value = '半年抛';
  app.responses.push(draft('替换后'));
  await ids.results.children[0].querySelector('.act-ghost:nth-child(2)').onclick();
  [app.requests[2], app.requests[3]].forEach(function (request) {
    var user = request.body.messages[1].content;
    var all = JSON.stringify(request.body.messages);
    assert.ok(user.includes('固定卖点（每款产品都成立）：定轴'));
    assert.ok(user.includes('图中元素：我的观察'));
    assert.ok(!all.includes('图中元素：青绿'));
    assert.ok(!all.includes('半年抛'), '「换一条」不该读到生成后才改的固定卖点');
  });
  assert.ok(!app.requests[2].body.messages[0].content.includes('JSON 字符串'), '资料只在 user 消息里出现一次');

  // 等待期间看图失败：照常生成，元素框是空的就不带图中元素
  ids.imageElements.value = '';
  release = hold(app);
  vision = ids.imageRedo.emit('click');
  generating = ids.genBtn.onclick();
  await flush();
  assert.strictEqual(app.requests.length, 5, '第 5 个请求是在途的看图，主请求还没发');
  release({ error: { message: 'timeout' } });
  app.responses.push(draft('初稿二'));
  await generating;
  await vision;
  assert.strictEqual(app.requests.length, 6, '看图失败后仍然发出主请求');
  assert.ok(!JSON.stringify(app.requests[5].body.messages).includes('图中元素：'));
  assert.strictEqual(ids.genBtn.disabled, false);
  assert.ok(ids.imageStatus.textContent.includes('看图失败'));

  app.responses.push(reply('无法解析'));
  await ids.imageRedo.emit('click');
  assert.ok(ids.imageStatus.textContent.includes('看图失败'));
  app.responses.push(reply('{"colorWords":[],"pattern":[],"light":[],"vibe":[]}'));
  await ids.imageRedo.emit('click');
  assert.strictEqual(ids.imageElements.placeholder, '没看出可用的元素，可以手动填');
  assert.ok(ids.imageStatus.textContent.includes('得到 0 个元素'));
}

async function testConcurrentAnalysis() {
  var app = setup();
  var ids = app.ids;
  var finishA = hold(app);
  await app.api.add([image('AAAA'), image('AAAB')]);
  var finishB = hold(app);
  await app.api.add([image('AAAC')]);
  assert.deepStrictEqual(app.requests.map(function (request) { return request.body.messages[1].content.length - 1; }), [2, 3]);
  finishB(visualReply('宝石蓝'));
  await flush();
  finishA(visualReply('紫贝壳'));
  await flush();
  assert.strictEqual(ids.imageElements.value, '宝石蓝 虹彩 细黑锁边 仙气');

  var finishC = hold(app);
  var analysis = ids.imageRedo.emit('click');
  ids.imageElements.value = '我的观察';
  ids.imageElements.emit('input');
  finishC(visualReply('紫贝壳'));
  await analysis;
  assert.strictEqual(ids.imageElements.value, '我的观察');

  app.daily.checked = true;
  app.daily.emit('change');
  assert.strictEqual(app.requests.length, 3, '切档保留手动输入');
  assert.strictEqual(ids.imageElements.value, '我的观察');

  // 手改之后移除一张、再加一张：都不自动重新看图，不覆盖手改的内容
  ids.imageThumbs.children[0].children[1].onclick();
  assert.strictEqual(app.requests.length, 3, '手改之后移除图片不自动重新看图');
  assert.strictEqual(ids.imageElements.value, '我的观察');
  assert.ok(ids.imageStatus.textContent.includes('手改'), '移除图片后也提醒没有重新看图');
  await app.api.add([image('AAAD')]);
  assert.strictEqual(app.requests.length, 3, '手改之后加图不自动重新看图');
  assert.strictEqual(ids.imageElements.value, '我的观察', '加图不覆盖手改的内容');
  assert.ok(ids.imageStatus.textContent.includes('手改'));
  assert.strictEqual(ids.imageThumbs.children.length, 3);
  // 这句提醒要让人看得见：警示色、显示 3 秒后收回给读屏软件
  assert.strictEqual(ids.imageStatus.classList.contains('sr-only'), false, '提醒对视觉用户可见');
  assert.strictEqual(ids.imageStatus.classList.contains('is-note'), true);
  app.timers.filter(function (timer) { return timer.ms === 3000; }).pop().fn();
  assert.strictEqual(ids.imageStatus.classList.contains('sr-only'), true);
  assert.strictEqual(ids.imageStatus.classList.contains('is-note'), false);

  for (var removed = 0; removed < 3; removed++) ids.imageThumbs.children[0].children[1].onclick();
  assert.strictEqual(ids.imageStrip.hidden, true);
  assert.strictEqual(ids.imageElements.value, '');
  var count = app.requests.length;
  await app.api.analyze();
  assert.strictEqual(app.requests.length, count);
}

async function testStyleAndSettingsInvalidateRequests() {
  var app = setup();
  var setupReply = hold(app);
  await app.api.add([image('AAAA')]);
  var dailyReply = hold(app);
  app.daily.checked = true;
  app.daily.emit('change');
  assert.notStrictEqual(app.requests[0].body.messages[1].content[0].text, app.requests[1].body.messages[1].content[0].text);
  setupReply(visualReply('前一风格'));
  await flush();
  assert.strictEqual(app.ids.imageElements.value, '');
  assert.strictEqual(app.ids.imageRedo.disabled, true);
  app.ids.apiKey.value = 'new-key';
  app.ids.apiKey.emit('input');
  dailyReply(visualReply('旧接口'));
  await flush();
  assert.strictEqual(app.requests.length, 2, '修改接口设置不自动请求');
  assert.strictEqual(app.ids.imageRedo.disabled, false);
  assert.strictEqual(app.ids.imageElements.value, '');
  assert.notStrictEqual(app.ids.imageElements.placeholder, '正在看图…');

  app.ids.apiKey.value = '';
  await app.ids.imageRedo.emit('click');
  assert.strictEqual(app.requests.length, 2, '缺 Key 不请求接口');
  assert.ok(app.ids.imageRedo.title.includes('API Key'));
}

async function testRejectedUploadAndNonFileDrag() {
  var app = setup();
  var ids = app.ids;
  await app.api.add([{ type: 'text/plain', name: 'notes.txt', size: 1 }]);
  assert.ok(ids.imageStatus.textContent.includes('JPEG'));
  assert.strictEqual(ids.imageElements.placeholder, ids.imageStatus.textContent);
  app.timers.find(function (timer) { return timer.ms === 3000; }).fn();
  assert.notStrictEqual(ids.imageElements.placeholder, ids.imageStatus.textContent);
  assert.strictEqual(app.requests.length, 0);

  var prevented = false;
  app.panel.emit('dragover', { dataTransfer: { types: ['text/plain'] }, preventDefault: function () { prevented = true; } });
  assert.strictEqual(prevented, false);
  assert.strictEqual(app.panel.classList.contains('is-dropping'), false);
}

// 这份测试全是异步流程：某个等待没有结束时 Node 会以退出码 0 静默退出，所以加一个看门狗
var watchdog = setTimeout(function () {
  console.error('image flow tests 超时：有等待没有结束');
  process.exit(1);
}, 15000);

async function run() {
  await testRequestAndResponse();
  await testFailuresAndGenerationInputs();
  await testConcurrentAnalysis();
  await testStyleAndSettingsInvalidateRequests();
  await testRejectedUploadAndNonFileDrag();
  clearTimeout(watchdog);
  console.log('image flow tests passed');
}

run().catch(function (error) {
  clearTimeout(watchdog);
  console.error(error);
  process.exitCode = 1;
});

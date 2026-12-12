var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

function element(id, events) {
  return {
    id: id,
    value: '',
    textContent: '',
    innerHTML: '',
    disabled: false,
    style: {},
    options: [],
    addEventListener: function () {},
    setAttribute: function () {},
    querySelector: function () {
      return { textContent: '', addEventListener: function () {} };
    },
    querySelectorAll: function () { return []; },
    children: [],
    appendChild: function (child) {
      this.children.push(child);
      if (id === 'results') events.push('render');
    },
    classList: { add: function () {}, remove: function () {} }
  };
}

async function testStringApiError(context) {
  context.fetch = async function () {
    return { ok: true, json: async function () { return { error: '账户受限' }; } };
  };
  await assert.rejects(context.api.callLLMCore([], 0.3, 1200), function (error) {
    return error.message === '账户受限';
  });
}

async function testCopyCleanup(context) {
  var doc = context.document, text = '测试标题\n\n测试正文', mounted = [], selected, calls = [];
  context.isSecureContext = true;
  context.navigator = { clipboard: { writeText: async function (value) { calls.push(value); } } };
  doc.body.appendChild = function (node) { mounted.push(node); node.parentNode = this; };
  doc.body.removeChild = function (node) {
    assert.strictEqual(mounted.pop(), node);
    node.parentNode = null;
  };
  doc.createElement = function (tag) {
    assert.strictEqual(tag, 'textarea');
    return { style: {}, focus: function () {}, select: function () { selected = this.value; } };
  };
  assert.strictEqual(await context.api.copyText(text), true);
  assert.deepStrictEqual(calls, [text]);
  assert.strictEqual(selected, undefined);
  context.navigator.clipboard.writeText = async function () { throw Error('denied'); };
  for (var mode of ['success', 'refused', 'throw', 'missing']) {
    var command = undefined;
    selected = null;
    if (mode === 'missing') delete doc.execCommand;
    else doc.execCommand = function (name) {
      command = name;
      if (mode === 'throw') throw Error('denied');
      return mode === 'success';
    };
    assert.strictEqual(await context.api.copyText(text), mode === 'success');
    assert.strictEqual(command, mode === 'missing' ? undefined : 'copy');
    assert.strictEqual(selected, text);
    assert.strictEqual(mounted.length, 0, '复制结束不能残留含原文的临时输入框');
  }
}

async function run() {
  var events = [];
  var requests = [];
  var ids = {};
  [
    'results', 'baseUrl', 'apiKey', 'model', 'count', 'temperature', 'tempVal',
    'resultsCount', 'copyAllBtn', 'genBtn', 'genBtnLabel', 'pastCopies', 'keywords',
    'styleSeg', 'styleNote', 'apiStatus', 'apiStatusText', 'setupCallout', 'setupGo',
    'settingsBtn', 'settingsClose', 'settingsModal', 'appWrap',
    'tab-api', 'tab-lib', 'tab-about', 'pane-api', 'pane-lib', 'pane-about',
    'libRefresh', 'libReset', 'libCat', 'libOnlyCand',
    'actionRow', 'sceneToggle',
    'visionModel', 'fixedVivid', 'fixedDaily', 'imagePick', 'imageFile', 'imageElements', 'imageRedo'
  ].forEach(function (id) { ids[id] = element(id, events); });
  ids.baseUrl.value = 'https://example.test/v1';
  ids.apiKey.value = 'test-key';
  ids.model.value = 'deepseek-v4-flash';
  ids.count.value = '1';
  ids.temperature.value = '0.95';
  var icon = {
    getAttribute: function (name) { return this[name]; },
    setAttribute: function (name, value) { this[name] = value; }
  };

  var context = {
    console: console,
    URL: URL,
    AbortController: AbortController,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    localStorage: {
      getItem: function (key) {
        return { baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'deepseek-v4-flash', count: '1', temperature: '0.95' }[key] || null;
      },
      setItem: function () {}
    },
    document: {
      documentElement: { setAttribute: function () {} },
      activeElement: null,
      addEventListener: function () {},
      getElementById: function (id) { return ids[id] || null; },
      querySelector: function (selector) { return selector === 'link[rel="icon"]' ? icon : null; },
      querySelectorAll: function () { return []; },
      createElement: function (tag) { return element(tag, events); },
      body: { style: {}, appendChild: function () {}, removeChild: function () {} }
    },
    fetch: async function (url, options) {
      events.push('main-request');
      var body = JSON.parse(options.body);
      requests.push({ url: url, body: body });
      assert.deepStrictEqual(body.thinking, { type: 'disabled' }, 'DeepSeek V4 应显式关闭 thinking');
      return {
        ok: true,
        json: async function () { return { choices: [{ message: { content: '# 标题\n> 一\n> 二\n> 三' } }] }; }
      };
    }
  };
  context.window = context;
  context.PromptEngine = {
    STYLES: { vivid: {} },
    buildPrompt: function () { return { messages: [], facts: {}, count: 1 }; },
    parseCopies: function () { return [{ title: '标题', lines: ['一', '二', '三'] }]; },
    validateCopies: function () { return ['第 1 条出现未授权价格：29r']; },
    classifyIssues: function () { return { format: [], safety: ['第 1 条出现未授权价格：29r'], quality: [] }; },
    buildFormatRepairMessages: function () { return []; }
  };
  context.EVOLVE = {
    bumpEpoch: function () {},
    expand: function () { events.push('expand'); }
  };

  vm.createContext(context);
  var app = fs.readFileSync(path.resolve(__dirname, '..', 'app.js'), 'utf8');
  app = app.replace(/\}\)\(\);\s*$/, 'window.api = { copyText: copyText, callLLMCore: callLLMCore, httpStatusHint: httpStatusHint };\n})();');
  vm.runInContext(app, context, { filename: 'app.js' });
  await ids.genBtn.onclick();
  await new Promise(function (resolve) { setTimeout(resolve, 10); });

  assert.ok(events.indexOf('main-request') !== -1);
  assert.ok(events.indexOf('render') !== -1);
  assert.ok(ids.results.innerHTML.indexOf('已阻止展示') === -1, '参数提示不应再阻止结果展示');
  assert.strictEqual(ids.resultsCount.textContent, '1 条 · 有提示');
  assert.strictEqual(ids.copyAllBtn.disabled, false);
  assert.strictEqual(ids.results.children[0].id, 'article');
  assert.ok(events.indexOf('expand') !== -1);
  assert.ok(events.indexOf('render') < events.indexOf('expand'), '扩库必须在结果渲染之后启动');
  assert.ok(ids.results.children[0].innerHTML.includes('29r 不是你资料里写的价格，发布前删掉或改成你填的价格。'));
  assert.strictEqual(ids.genBtnLabel.textContent, '生成 1 条文案');

  ids.baseUrl.value = 'https://api.deepseek.com/v1';
  ids.model.value = 'deepseek-flash';
  await context.api.callLLMCore([], 0.3, 1200, { webSearch: true });
  assert.deepStrictEqual(requests[1].body.tools, [{ type: 'deepseek_web_search' }]);
  ids.baseUrl.value = 'https://api.deepseek.com.example.test/v1';
  await context.api.callLLMCore([], 0.3, 1200, { webSearch: true });
  assert.strictEqual(requests[2].body.tools, undefined);
  ids.baseUrl.value = '  ';
  await context.api.callLLMCore([], 0.3, 1200);
  assert.strictEqual(requests[3].url, 'https://api.deepseek.com/v1/chat/completions');
  assert.strictEqual(requests[3].body.tools, undefined);
  assert.ok(context.api.httpStatusHint(401).includes('API Key'));
  assert.ok(context.api.httpStatusHint(500).includes('暂时不可用'));
  assert.strictEqual(context.api.httpStatusHint(418), '');
  context.fetch = async function () {
    return { ok: true, json: async function () { return { error: { message: 'x' } }; } };
  };
  await assert.rejects(context.api.callLLMCore([], 0.3, 1200), /x/);
  await testStringApiError(context);
  await testCopyCleanup(context);

  console.log('app flow tests passed');
}

run().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});

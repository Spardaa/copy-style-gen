var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

function element() {
  var html = '';
  var selectors = {};
  var classes = {};
  var listeners = {};
  return {
    value: '', textContent: '', style: {}, disabled: false, children: [],
    get innerHTML() { return html; },
    set innerHTML(value) {
      html = value;
      this.children = [];
      var cardSections = /<(div|ul) class="(card-lines|card-issues|card-actions)">([\s\S]*?)<\/\1>/g;
      var match;
      while ((match = cardSections.exec(value))) {
        var child = element();
        child.className = match[2];
        child.innerHTML = match[3];
        this.children.push(child);
      }
    },
    get firstChild() { return this.children[0] || null; },
    classList: {
      add: function (name) { classes[name] = true; },
      remove: function (name) { delete classes[name]; },
      contains: function (name) { return !!classes[name]; }
    },
    addEventListener: function (event, listener) { listeners[event] = listener; },
    dispatchEvent: function (event) { if (listeners[event]) listeners[event].call(this); },
    focus: function () { this.focused = true; },
    setAttribute: function (name, value) { this[name] = value; },
    getAttribute: function (name) { return this[name]; },
    querySelector: function (selector) {
      if (['.error', '.callout', '.card-issues', '.card-lines', '.card-actions'].indexOf(selector) !== -1) {
        return this.querySelectorAll(selector)[0] || null;
      }
      if (!selectors[selector]) selectors[selector] = element();
      return selectors[selector];
    },
    querySelectorAll: function (selector) {
      return this.children.filter(function (child) { return '.' + child.className === selector; });
    },
    appendChild: function (child) { this.children.push(child); },
    insertBefore: function (child, next) {
      if (next === null) { this.appendChild(child); return; }
      var index = this.children.indexOf(next);
      assert.ok(index >= 0, '参考节点应属于当前元素');
      this.children.splice(index, 0, child);
    },
    removeChild: function (child) { this.children.splice(this.children.indexOf(child), 1); },
    replaceChild: function (child, old) { this.children[this.children.indexOf(old)] = child; }
  };
}

function createApp(saved, schedule) {
  var ids = {};
  [
    'results', 'baseUrl', 'apiKey', 'model', 'count', 'temperature', 'tempVal',
    'resultsCount', 'copyAllBtn', 'genBtn', 'genBtnLabel', 'pastCopies', 'keywords',
    'styleSeg', 'styleNote', 'apiStatus', 'apiStatusText', 'setupCallout', 'setupGo',
    'settingsBtn', 'settingsClose', 'settingsModal', 'appWrap',
    'tab-api', 'tab-lib', 'tab-about', 'pane-api', 'pane-lib', 'pane-about',
    'libRefresh', 'libReset', 'libCat', 'libOnlyCand',
    'actionRow', 'memeToggle', 'memeRefresh', 'memeMeta', 'memeChips', 'sceneToggle', 'errSetupGo',
    'visionModel', 'fixedVivid', 'fixedDaily', 'imagePick', 'imageFile', 'imageElements', 'imageRedo'
  ].forEach(function (id) { ids[id] = element(); });
  ids.resultsCount.textContent = '0 条';
  ids.actionRow.classList.add('is-off');
  var icon = element();
  var storage = Object.assign({ apiKey: 'test-key', model: 'deepseek-v4-flash', count: '2' }, saved);
  var responses = [];
  var requests = [];
  var context = {
    console: console, URL: URL, AbortController: AbortController,
    setTimeout: schedule || setTimeout, clearTimeout: clearTimeout,
    localStorage: {
      getItem: function (key) { return storage[key] || null; },
      setItem: function (key, value) { storage[key] = value; }
    },
    document: {
      documentElement: element(), body: element(), activeElement: null,
      addEventListener: function () {},
      getElementById: function (id) { return ids[id] || null; },
      querySelector: function (selector) { return selector === 'link[rel="icon"]' ? icon : null; },
      querySelectorAll: function () { return []; },
      createElement: element
    },
    fetch: async function (url, options) {
      requests.push(JSON.parse(options.body));
      assert.ok(responses.length, '未计划的接口调用');
      var data = responses.shift();
      if (typeof data === 'function') return data(options.signal);
      return { ok: true, json: async function () { return data; } };
    }
  };
  context.window = context;
  vm.createContext(context);
  ['styles/common.js', 'styles/vivid.js', 'styles/daily.js', 'prompt.js', 'app.js'].forEach(function (file) {
    var code = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
    if (file === 'app.js') code = code.replace(/\}\)\(\);\s*$/, 'window.ensureMemes = ensureMemes;\n})();');
    vm.runInContext(code, context, { filename: file });
  });
  return { ids: ids, storage: storage, responses: responses, requests: requests, context: context };
}

function assistantReply(content) {
  return { choices: [{ message: { content: content } }] };
}

function copiesReply(titles) {
  return assistantReply(titles.map(function (title) { return '# ' + title + '\n> 一\n> 二\n> 三'; }).join('\n---\n'));
}

async function testDuplicateTitleAppearsOnLaterCard() {
  var app = createApp();
  app.responses.push(copiesReply(['相同标题', '相同标题']));
  await app.ids.genBtn.onclick();
  var cards = app.ids.results.querySelectorAll('.copy-card');
  assert.strictEqual(cards[0].querySelector('.card-issues'), null);
  var issues = cards[1].querySelector('.card-issues');
  assert.ok(issues, '第二张卡应有标题重复提示');
  assert.ok(issues.innerHTML.includes('这条文案与第 1 条标题重复。发布前改一下，或点「换一条」。'));
  assert.strictEqual(app.ids.resultsCount.textContent, '2 条 · 有提示');
  assert.strictEqual(app.requests.length, 1, '标题重复不应触发格式修复');
}

async function testCountMismatchStaysVisibleAfterRepair() {
  var app = createApp({ count: '5' });
  var reply = copiesReply(['甲', '乙', '丙', '丁']);
  app.responses.push(reply, reply);
  await app.ids.genBtn.onclick();
  assert.strictEqual(app.requests.length, 2);
  assert.ok(app.requests[1].messages[0].content.includes('纯文本格式整理器'));
  var callout = app.ids.results.querySelector('.callout');
  assert.ok(callout, '格式修复后仍缺条数应显示整批提示');
  assert.strictEqual(app.ids.results.children[0], callout);
  assert.ok(callout.innerHTML.includes('要求 5 条，模型只给出了 4 条，少的部分可以再生成一次补上。'));
  assert.strictEqual(app.ids.results.querySelectorAll('.copy-card').length, 4);
  assert.strictEqual(app.ids.resultsCount.textContent, '4 条 · 有提示');
}

async function testRegenerateUpdatesOtherCardsAndBatchNotice() {
  var app = createApp({ count: '4' });
  var reply = copiesReply(['相同标题', '第二条', '相同标题']);
  app.responses.push(reply, reply);
  await app.ids.genBtn.onclick();
  var results = app.ids.results;
  var original = results.querySelectorAll('.copy-card');
  assert.ok(original[2].querySelector('.card-issues').innerHTML.includes('与第 1 条标题重复'));
  var copyButton = original[2].querySelector('[data-action="copy"]');
  var initialNotice = results.querySelector('.callout').innerHTML;
  app.ids.count.value = '3';
  app.responses.push(copiesReply(['新标题']));
  await original[0].querySelector('[data-action="redo"]').onclick();
  var updated = results.querySelectorAll('.copy-card');
  assert.notStrictEqual(updated[0], original[0]);
  assert.strictEqual(updated[1], original[1]);
  assert.strictEqual(updated[2], original[2]);
  assert.strictEqual(updated[2].querySelector('[data-action="copy"]'), copyButton);
  assert.strictEqual(updated[2].querySelector('.card-issues'), null);
  assert.strictEqual(results.querySelector('.callout').innerHTML, initialNotice, '换一条沿用原批预期条数');
  assert.strictEqual(app.ids.resultsCount.textContent, '3 条 · 有提示');

  app.responses.push(copiesReply(['第二条']));
  await updated[0].querySelector('[data-action="redo"]').onclick();
  var siblingIssues = original[1].querySelector('.card-issues');
  assert.ok(siblingIssues.innerHTML.includes('与第 1 条标题重复'));
  assert.strictEqual(original[1].children[1], siblingIssues, '提示插在正文和按钮之间');
}

async function testCleanBatchHasNoNotice() {
  var app = createApp();
  app.responses.push(copiesReply(['第一条', '第二条']));
  await app.ids.genBtn.onclick();
  assert.strictEqual(app.ids.results.querySelector('.callout'), null);
  assert.strictEqual(app.ids.resultsCount.textContent, '2 条');
}

function testRegenerateErrorContext(card) {
  assert.strictEqual(card.querySelector('.error').textContent, '换一条没成功：替换失败');
}

async function testStartupDefersMemeFetch() {
  var app = createApp({ meme: '1' });
  await new Promise(function (resolve) { setTimeout(resolve, 0); });
  assert.strictEqual(app.requests.length, 0);
  assert.strictEqual(app.ids.memeToggle.checked, true);
  assert.strictEqual(app.ids.actionRow.classList.contains('is-off'), false);
  assert.strictEqual(app.ids.memeMeta.textContent, '生成时联网搜热梗。');
  assert.strictEqual(app.ids.memeChips.innerHTML, '');
  assert.strictEqual(app.ids.memeChips.children.length, 0);
}

async function testMemeFailureCooldown() {
  var app = createApp();
  vm.runInContext('var mockedNow = Date.now(); Date.now = function () { return mockedNow; };', app.context);
  app.responses.push({ error: '搜索服务不可用' });
  assert.strictEqual((await app.context.ensureMemes(false)).length, 0);
  assert.strictEqual((await app.context.ensureMemes(false)).length, 0);
  assert.strictEqual(app.requests.length, 1, '立即重试应走冷却');
  assert.strictEqual(app.ids.memeMeta.textContent, '联网获取失败，这次不加梗。');

  vm.runInContext('mockedNow += 6 * 60 * 1000;', app.context);
  app.responses.push({ error: '仍不可用' });
  assert.strictEqual((await app.context.ensureMemes(false)).length, 0);
  assert.strictEqual(app.requests.length, 2, '六分钟后自动重试');

  app.responses.push({ error: '仍不可用' });
  assert.strictEqual((await app.ids.memeRefresh.onclick()).length, 0);
  assert.strictEqual(app.requests.length, 3, '手动刷新绕过冷却');

  app.ids.model.value = 'deepseek-v4-pro';
  app.ids.model.dispatchEvent('input');
  app.responses.push(assistantReply('[{"meme":"好耶"}]'));
  assert.strictEqual((await app.context.ensureMemes(false)).length, 1);
  assert.strictEqual(app.requests.length, 4, '设置变更清除冷却');
  assert.strictEqual(app.requests[3].model, 'deepseek-v4-pro');

  var changed = createApp();
  var finishOldRequest;
  changed.responses.push(function () {
    return new Promise(function (resolve) { finishOldRequest = resolve; });
  });
  var oldRequest = changed.context.ensureMemes(false);
  changed.ids.apiKey.value = 'updated-key';
  changed.ids.apiKey.dispatchEvent('input');
  finishOldRequest({ ok: true, json: function () { return { error: '旧请求失败' }; } });
  await oldRequest;
  changed.responses.push(assistantReply('[{"meme":"好耶"}]'));
  assert.strictEqual((await changed.context.ensureMemes(false)).length, 1, '旧配置的迟到失败不能给新配置设冷却');
  assert.strictEqual(changed.requests.length, 2);
}

async function testSceneToggleAndRegeneration() {
  var app = createApp({ scene: '1' });
  var ids = app.ids;
  assert.strictEqual(ids.sceneToggle.checked, true);
  assert.strictEqual(ids.actionRow.classList.contains('is-scene'), true);
  assert.strictEqual(ids.actionRow.classList.contains('is-off'), true, '实用场景不会打开热梗');
  ids.sceneToggle.checked = false;
  ids.sceneToggle.onchange();
  assert.strictEqual(app.storage.scene, '0');
  assert.strictEqual(ids.actionRow.classList.contains('is-scene'), false);
  app.responses.push(copiesReply(['第一条', '第二条']));
  await ids.genBtn.onclick();
  assert.ok(!app.requests[0].messages[0].content.includes('这次从实用场景出发'));

  ids.sceneToggle.checked = true;
  ids.sceneToggle.onchange();
  assert.strictEqual(app.storage.scene, '1');
  assert.strictEqual(ids.actionRow.classList.contains('is-scene'), true);
  app.responses.push(copiesReply(['新第一条', '新第二条']));
  await ids.genBtn.onclick();
  var system = app.requests[1].messages[0].content;
  assert.ok(system.includes('这次从实用场景出发'));
  var scenes = /^# 本次内容角度（每条文案写指定的这个场景）\n1\. (.+)\n2\. (.+)$/m.exec(system);
  assert.ok(scenes);
  var sceneNames = ['早八通勤', '上课或学生党', '约会或见朋友', '拍照出片', '妆容搭配', '穿搭造型', '谁最适合', '连赶几个场合', '什么情况值得入', '特定场合'];
  assert.ok(sceneNames.includes(scenes[2].split('：')[0]));

  ids.sceneToggle.checked = false;
  ids.sceneToggle.onchange();
  app.responses.push(copiesReply(['换个写法']));
  var secondCard = ids.results.querySelectorAll('.copy-card')[1];
  await secondCard.querySelector('[data-action="redo"]').onclick();
  var replacement = app.requests[2].messages;
  assert.ok(replacement[0].content.includes('这次从实用场景出发'));
  assert.ok(replacement[0].content.includes('\n1. ' + scenes[2] + '\n'));
  assert.ok(replacement[1].content.includes('场景保持为：' + scenes[2] + '（换一种切入和措辞，不要换场景）'));
}

async function testMemesDropWearingFeel() {
  var raw = JSON.stringify([
    { meme: '不舒服文学', meaning: '温和表达真实感受', usage: '当时以为是我敏感了，但戴上这副确实舒服，眼睛没在硬撑。' },
    { meme: '想躺平', meaning: '累到不想动', usage: '戴上它眼睛水润一整天' },
    { meme: 'colorfit', meaning: '适配', usage: '和今天的穿搭很 colorfit' }
  ]);
  var names = function (items) { return Array.from(items, function (item) { return [item.meme, item.usage]; }); };
  // 联网取回的新梗：梗名讲佩戴感受的整条不要，只有例句讲的去掉例句
  var fetched = createApp();
  fetched.ids.memeToggle.checked = true;
  fetched.responses.push(assistantReply('```json\n' + raw + '\n```'));
  assert.deepStrictEqual(names(await fetched.context.ensureMemes(true)), [['想躺平', ''], ['colorfit', '和今天的穿搭很 colorfit']]);
  assert.strictEqual(JSON.parse(fetched.storage.meme_cache_v1).items.length, 2);
  // 旧版留下的缓存里还有这种梗，读出来时同样被过滤，写文案时拿不到那句例句
  var stored = createApp({ meme: '1', meme_cache_v1: JSON.stringify({ fetchedAt: Date.now(), items: JSON.parse(raw) }) });
  assert.deepStrictEqual(stored.ids.memeChips.children.map(function (chip) { return chip.getAttribute('aria-label'); }), ['移除热梗「想躺平」', '移除热梗「colorfit」']);
  assert.deepStrictEqual(names(await stored.context.ensureMemes(false)), [['想躺平', ''], ['colorfit', '和今天的穿搭很 colorfit']]);
  assert.strictEqual(stored.requests.length, 0, '读缓存不发请求');
}

async function run() {
  var app = createApp();
  var ids = app.ids;
  assert.strictEqual(ids.resultsCount.textContent, '');
  assert.strictEqual(ids.memeToggle.disabled, false);
  assert.strictEqual(ids.sceneToggle.checked, false);
  assert.strictEqual(ids.actionRow.classList.contains('is-scene'), false);
  ids.memeToggle.checked = true;
  app.responses.push(assistantReply('```json\n[{"meme":"哇塞","meaning":"惊喜"},{"meme":"太会了","usage":"这氛围太会了"}]\n```'));
  var items = await app.context.ensureMemes(true);
  assert.strictEqual(items.length, 2);
  assert.strictEqual(ids.memeChips.children.filter(function (chip) { return chip.className === 'chip'; }).length, 2);
  assert.deepStrictEqual(app.requests[0].tools, [{ type: 'deepseek_web_search' }]);
  var cache = JSON.parse(app.storage.meme_cache_v1);
  assert.strictEqual(cache.items.length, 2);
  assert.ok(cache.fetchedAt > 0);
  assert.ok(ids.memeMeta.textContent.includes('已联网取到 2 个梗'));
  ids.memeChips.children[0].onclick();
  assert.strictEqual((await app.context.ensureMemes(false)).length, 1);
  assert.strictEqual(app.requests.length, 1);
  ids.baseUrl.value = 'https://example.test/v1';
  assert.strictEqual((await app.context.ensureMemes(true)).length, 1);
  assert.ok(ids.memeMeta.textContent.includes('用的是缓存的热梗'));

  ids.keywords.value = '29r 棕色';
  app.responses.push(assistantReply('# 第一条\n> 一\n> 二\n> 三\n---\n# 第二条\n> 一\n> 二\n> 三'));
  var generating = ids.genBtn.onclick();
  assert.strictEqual(ids.genBtnLabel.textContent, '正在生成…');
  await generating;
  assert.ok(app.requests[1].messages[0].content.includes('- 太会了：'));
  assert.ok(!app.requests[1].messages[0].content.includes('- 哇塞：'));
  var first = ids.results.children[0];
  var second = ids.results.children[1];
  var redo = second.querySelector('[data-action="redo"]');
  ids.keywords.value = '19r';
  app.responses.push(assistantReply('# 重新切入\n> 19r'), assistantReply('# 重新切入\n> 19r\n> 二\n> 三'));
  var replacing = redo.onclick();
  assert.strictEqual(redo.disabled, true);
  assert.strictEqual(redo.querySelector('span').textContent, '生成中…');
  await replacing;
  assert.strictEqual(app.requests[2].temperature, 0.9);
  assert.ok(app.requests[2].messages[0].content.includes('- 太会了：'));
  assert.ok(app.requests[2].messages[1].content.includes('- 第一条'));
  assert.ok(app.requests[3].messages[0].content.includes('纯文本格式整理器'));
  assert.strictEqual(ids.results.children[0], first);
  assert.strictEqual(app.context._lastCopies[1].title, '重新切入');
  assert.ok(ids.results.children[1].innerHTML.includes('19r 不是你资料里写的价格，发布前删掉或改成你填的价格。'));
  assert.strictEqual(ids.resultsCount.textContent, '2 条 · 有提示');
  assert.strictEqual(ids.genBtn.disabled, false);

  second = ids.results.children[1];
  app.responses.push({ error: { message: '替换失败' } });
  await second.querySelector('[data-action="redo"]').onclick();
  assert.strictEqual(ids.results.children[1], second);
  assert.ok(second.querySelector('.error').textContent.includes('替换失败'));
  testRegenerateErrorContext(second);
  assert.strictEqual(second.querySelector('[data-action="redo"]').disabled, false);

  ids.memeChips.children[0].onclick();
  assert.deepStrictEqual(Array.from(await app.context.ensureMemes(false)), []);
  assert.ok(ids.memeChips.innerHTML.includes('热梗都移除了'));
  ids.baseUrl.value = 'https://api.deepseek.com/v1';
  app.responses.push({ error: { message: 'x' } });
  assert.deepStrictEqual(Array.from(await app.context.ensureMemes(true)), []);
  assert.strictEqual(ids.memeMeta.textContent, '联网获取失败，这次不加梗。');
  assert.ok(ids.memeChips.innerHTML.includes('可以点右侧按钮重试'));
  assert.strictEqual(ids.memeRefresh.disabled, false);

  ids.apiKey.value = '';
  await ids.genBtn.onclick();
  assert.ok(ids.results.innerHTML.includes('还没填 API Key。'));
  ids.errSetupGo.onclick();
  assert.strictEqual(ids['tab-api']['aria-selected'], 'true');
  assert.strictEqual(ids.apiKey.focused, true);
  ids.apiKey.value = 'test-key';
  ids.model.value = '   ';
  await ids.genBtn.onclick();
  assert.ok(ids.results.innerHTML.includes('还没填模型名。'));
  ids.errSetupGo.onclick();
  assert.strictEqual(ids.model.focused, true);
  assert.strictEqual(ids.genBtn.disabled, false);
  assert.strictEqual(app.requests.length, 6, '缺配置时不应发请求');

  var stored = createApp({ meme: '1', meme_cache_v1: JSON.stringify(cache) });
  assert.strictEqual(stored.ids.memeToggle.checked, true);
  assert.strictEqual(stored.ids.actionRow.classList.contains('is-off'), false);
  assert.strictEqual(stored.ids.memeChips.children.length, 2);
  assert.strictEqual(stored.requests.length, 0, '重开页面直接使用未过期缓存');
  stored.ids.memeToggle.checked = false;
  stored.ids.memeToggle.onchange();
  assert.strictEqual(stored.storage.meme, '0');
  assert.strictEqual(stored.ids.actionRow.classList.contains('is-hiding'), true);
  await new Promise(function (resolve) { setTimeout(resolve, 160); });
  assert.strictEqual(stored.ids.actionRow.classList.contains('is-hiding'), false);
  assert.strictEqual(stored.ids.actionRow.classList.contains('is-off'), true);
  stored.ids.memeToggle.checked = true;
  await stored.ids.memeToggle.onchange();
  assert.strictEqual(stored.storage.meme, '1');
  assert.strictEqual(stored.ids.actionRow.classList.contains('is-off'), false);

  var unsupported = createApp({ baseUrl: 'https://example.test/v1' });
  assert.deepStrictEqual(Array.from(await unsupported.ids.memeRefresh.onclick()), []);
  assert.strictEqual(unsupported.ids.memeMeta.textContent, '当前接口不支持联网取梗。');
  assert.ok(unsupported.ids.memeChips.innerHTML.includes('换用 DeepSeek 官方接口'));
  assert.strictEqual(unsupported.requests.length, 0);

  var oldCache = { fetchedAt: Date.now() - 25 * 60 * 60 * 1000, items: cache.items };
  var delays = [];
  var timedOut = createApp({ meme_cache_v1: JSON.stringify(oldCache) }, function (callback, delay) {
    delays.push(delay);
    return setTimeout(callback, delay === 20000 ? 0 : delay);
  });
  timedOut.ids.memeToggle.checked = true;
  timedOut.responses.push(function (signal) {
    return {
      ok: true,
      json: function () {
        return new Promise(function (resolve, reject) {
          signal.addEventListener('abort', function () { reject(signal.reason); });
        });
      }
    };
  });
  timedOut.responses.push(assistantReply('# 超时后继续生成\n> 一\n> 二\n> 三\n---\n# 第二条\n> 一\n> 二\n> 三'));
  var loading = timedOut.ids.memeToggle.onchange();
  var afterTimeout = timedOut.ids.genBtn.onclick();
  assert.strictEqual(timedOut.ids.memeRefresh.disabled, true);
  assert.strictEqual(timedOut.ids.results.querySelector('.status span:last-child').textContent, '正在联网搜热梗…');
  await loading;
  await afterTimeout;
  assert.deepStrictEqual(delays.filter(function (delay) { return delay === 20000; }), [20000]);
  assert.strictEqual(timedOut.requests.length, 2, '开关和生成共用一轮取梗，超时后正常生成');
  assert.ok(!timedOut.requests[1].messages[0].content.includes('本次要融入的热梗'), '取梗超时后主请求里不该有热梗');
  assert.strictEqual(timedOut.ids.resultsCount.textContent, '2 条');
  assert.strictEqual(timedOut.ids.memeMeta.textContent, '联网获取失败，这次不加梗。');
  await testStartupDefersMemeFetch();
  await testMemeFailureCooldown();
  await testMemesDropWearingFeel();
  await testSceneToggleAndRegeneration();
  await testDuplicateTitleAppearsOnLaterCard();
  await testCountMismatchStaysVisibleAfterRepair();
  await testRegenerateUpdatesOtherCardsAndBatchNotice();
  await testCleanBatchHasNoNotice();
  console.log('meme flow tests passed');
}

run().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});

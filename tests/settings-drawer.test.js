var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

function setup(savedKey, locked, withTransitions) {
  var ids = {};
  var observer;
  var transitions = [];
  var animations = [];
  var cancelled = [];
  var finishers = [];
  var motion = { matches: false };
  var styleTokens = {};
  var icon = element();
  var wave = element();
  var hitTarget = null;
  var inputs = [element(), element()];
  var items = [element(), element()];
  var doc = {
    documentElement: element(),
    activeElement: null,
    body: { style: { overflow: '' } },
    addEventListener: function (type, handler) { this[type] = handler; },
    removeEventListener: function (type, handler) { if (this[type] === handler) delete this[type]; },
    getElementById: function (id) { return ids[id] || null; },
    querySelector: function (selector) {
      if (selector === 'link[rel="icon"]') return icon;
      if (selector === '.theme-wave') return wave;
      return null;
    },
    elementFromPoint: function () { return hitTarget; },
    querySelectorAll: function (selector) {
      if (selector === 'input[name="style"]') return inputs;
      if (selector === '.seg-item') return items;
      return [];
    }
  };
  function element() {
    var attrs = {};
    return {
      style: {},
      tagName: 'DIV',
      value: '',
      tabIndex: 0,
      hidden: false,
      classList: { toggle: function () {}, add: function () {}, remove: function () {} },
      addEventListener: function (type, handler) { this[type] = handler; },
      setAttribute: function (key, value) { attrs[key] = value; },
      getAttribute: function (key) { return attrs[key]; },
      getClientRects: function () { return [1]; },
      click: function () { this.clicks = (this.clicks || 0) + 1; },
      focus: function () { doc.activeElement = this; }
    };
  }
  icon.setAttribute('href', 'assets/ssorcon-icon-64.png');
  inputs.forEach(function (input, i) {
    input.value = i === 0 ? 'vivid' : 'daily';
    input.closest = function (selector) { return selector === '.seg-item' ? items[i] : null; };
  });
  items[0].getBoundingClientRect = function () { return { left: 120, top: 64, width: 80, height: 32 }; };
  if (withTransitions) {
    doc.startViewTransition = function (update) {
      // 过渡前后各记一次主题和光环的大小；skipped 表示这次过渡被点击打断。
      // ready 立刻兑现，finished 不自动兑现，由测试调 finish(序号) 来结束这一段，这样才能摆出「上一段还在播就开始下一段」
      var call = { before: doc.documentElement.getAttribute('data-theme'), waveBefore: wave.style.width, skipped: false };
      transitions.push(call);
      update();
      call.after = doc.documentElement.getAttribute('data-theme');
      call.waveAfter = wave.style.width;
      var resolveFinished, done = false;
      // 结束这一段只能算一次，和真的 finished 一样
      finishers.push(function () { if (done) return; done = true; resolveFinished(); });
      return {
        ready: Promise.resolve(),
        finished: new Promise(function (resolve) { resolveFinished = resolve; }),
        skipTransition: function () { call.skipped = true; }
      };
    };
    doc.documentElement.animate = function (frames, options) {
      // 和真的一样：收过一次的动画再收不重复计数
      var anim = { frames: frames, options: options, cancel: function () { if (anim.cancelled) return; anim.cancelled = true; cancelled.push(anim); } };
      animations.push(anim);
      return anim;
    };
  }
  [
    'appWrap', 'settingsBtn', 'apiStatus', 'apiStatusText', 'setupCallout', 'setupGo',
    'settingsModal', 'settingsClose', 'tab-api', 'tab-lib', 'tab-about',
    'pane-api', 'pane-lib', 'pane-about', 'baseUrl', 'apiKey', 'model',
    'styleSeg', 'styleNote', 'count', 'genBtn', 'genBtnLabel', 'tempVal',
    'temperature', 'copyAllBtn', 'libRefresh', 'libReset', 'libCat', 'libOnlyCand', 'actionRow', 'sceneToggle',
    'visionModel', 'fixedVivid', 'fixedDaily', 'imagePick', 'imageFile', 'imageElements', 'imageRedo'
  ].forEach(function (id) { ids[id] = element(); });
  // 转发点击时按钮不抢焦点，输入框要
  ids.genBtn.tagName = 'BUTTON';
  ids.apiKey.tagName = 'INPUT';
  var backdrop = element();
  var modelLabel = element();
  var statusLabel = element();
  ids.apiStatusText.querySelector = function (selector) {
    return { '.pill-model': modelLabel, '.pill-state': statusLabel }[selector];
  };
  ids.settingsModal.querySelector = function (selector) {
    if (selector === '.drawer-backdrop') return backdrop;
  };
  ids.settingsModal.querySelectorAll = function () {
    var controls = [ids.settingsClose, ids['tab-api'], ids['tab-lib'], ids['tab-about']];
    return ids['pane-api'].hidden ? controls : controls.concat([ids.baseUrl, ids.apiKey, ids.model, ids.visionModel, ids.fixedVivid, ids.fixedDaily]);
  };
  ids.settingsModal.hidden = true;
  ids['pane-lib'].hidden = true;
  ids['pane-about'].hidden = true;
  ids['tab-lib'].tabIndex = -1;
  ids['tab-about'].tabIndex = -1;
  ids.appWrap.style.display = locked ? 'none' : '';

  var storage = { apiKey: savedKey, style: 'sakura_red' };
  var context = {
    console: console,
    document: doc,
    innerWidth: 800, innerHeight: 560,
    matchMedia: function (query) {
      assert.strictEqual(query, '(prefers-reduced-motion: reduce)');
      return motion;
    },
    getComputedStyle: function () {
      return { getPropertyValue: function (name) { return styleTokens[name] || ''; } };
    },
    PromptEngine: { STYLES: { vivid: {}, daily: {} } },
    localStorage: {
      getItem: function (key) { return storage[key] || null; },
      setItem: function (key, value) { storage[key] = value; }
    },
    MutationObserver: function (callback) {
      this.observe = function () { observer = callback; };
      this.disconnect = function () { observer = null; };
    }
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '..', 'app.js'), 'utf8'), context, { filename: 'app.js' });
  return {
    ids: ids, doc: doc, backdrop: backdrop, storage: storage, statusLabel: statusLabel,
    icon: icon, inputs: inputs, items: items, transitions: transitions, animations: animations, motion: motion, tokens: styleTokens,
    wave: wave, cancelled: cancelled, setHitTarget: function (el) { hitTarget = el; },
    finish: function (i) { finishers[i](); },
    unlock: function () {
      ids.appWrap.style.display = '';
      if (observer) observer();
    }
  };
}

function press(target, key, shiftKey) {
  var prevented = false;
  target.keydown({
    key: key, shiftKey: !!shiftKey,
    preventDefault: function () { prevented = true; }
  });
  return prevented;
}

var app = setup('test-key', false);
var ids = app.ids;
var doc = app.doc;
assert.strictEqual(doc.documentElement.getAttribute('data-theme'), 'luxe');
assert.strictEqual(ids.styleSeg.getAttribute('data-active'), '1');
assert.strictEqual(app.storage.style, 'daily');
assert.strictEqual(ids.settingsModal.hidden, true);

ids.settingsBtn.click();
assert.strictEqual(ids.settingsModal.hidden, false);
assert.strictEqual(doc.body.style.overflow, 'hidden');
assert.strictEqual(doc.activeElement, ids['tab-api']);

assert.strictEqual(press(ids['tab-api'], 'ArrowRight'), true);
assert.strictEqual(doc.activeElement, ids['tab-lib']);
assert.strictEqual(ids['tab-lib'].getAttribute('aria-selected'), 'true');
assert.strictEqual(ids['tab-api'].getAttribute('aria-selected'), 'false');
assert.strictEqual(ids['tab-lib'].tabIndex, 0);
assert.strictEqual(ids['tab-api'].tabIndex, -1);
assert.strictEqual(ids['pane-lib'].hidden, false);
assert.strictEqual(ids['pane-api'].hidden, true);

press(ids['tab-lib'], 'ArrowLeft');
press(ids['tab-api'], 'ArrowLeft');
assert.strictEqual(doc.activeElement, ids['tab-about'], '向左应从首个标签绕回末尾');
assert.strictEqual(ids['pane-about'].hidden, false);

press(doc, 'Escape');
assert.strictEqual(ids.settingsModal.hidden, true);
assert.strictEqual(doc.body.style.overflow, '');
assert.strictEqual(doc.activeElement, ids.settingsBtn);

ids.apiStatus.click();
assert.strictEqual(doc.activeElement, ids['tab-api']);
ids.model.focus();
assert.strictEqual(press(doc, 'Tab'), false);
ids.fixedDaily.focus();
assert.strictEqual(press(doc, 'Tab'), true);
assert.strictEqual(doc.activeElement, ids.settingsClose);
assert.strictEqual(press(doc, 'Tab', true), true);
assert.strictEqual(doc.activeElement, ids.fixedDaily);
app.backdrop.click();
assert.strictEqual(ids.settingsModal.hidden, true);
assert.strictEqual(doc.activeElement, ids.apiStatus);

var firstUse = setup('', true);
ids = firstUse.ids;
doc = firstUse.doc;
assert.strictEqual(ids.settingsModal.hidden, true, '密码门显示时应保持抽屉关闭');
assert.strictEqual(ids.apiStatus.getAttribute('data-state'), 'missing');
assert.strictEqual(ids.setupCallout.hidden, false);
firstUse.unlock();
assert.strictEqual(ids.settingsModal.hidden, false, '无 Key 时登录后应自动打开模型接口');
assert.strictEqual(doc.activeElement, ids['tab-api']);
ids.apiKey.value = 'new-key';
ids.apiKey.change();
assert.strictEqual(firstUse.storage.apiKey, 'new-key');
assert.strictEqual(ids.apiStatus.getAttribute('data-state'), 'ok');
assert.strictEqual(firstUse.statusLabel.textContent, '接口已就绪');
assert.strictEqual(ids.setupCallout.hidden, true);
ids.settingsClose.click();
assert.strictEqual(doc.activeElement, ids.settingsBtn);

function chooseStyle(app, i) {
  app.inputs.forEach(function (input, index) { input.checked = index === i; });
  app.inputs[i].change();
}

async function testStyleTransition() {
  var animated = setup('test-key', false, true);
  assert.strictEqual(animated.transitions.length, 0, '初始化不播放动画');
  assert.strictEqual(animated.animations.length, 0);
  assert.strictEqual(animated.wave.style.width, undefined, '初始化不动光环');
  assert.strictEqual(animated.icon.getAttribute('href'), 'assets/ssorcon-icon-blue-64.png');
  chooseStyle(animated, 0);
  // 没读到令牌时用默认值：柔边 48px、1300ms。到四角最远 800px，加上柔边是 848px
  assert.deepStrictEqual(animated.transitions, [{ before: 'luxe', after: 'y2k', waveBefore: '96px', waveAfter: '1696px', skipped: false }], '光环过渡前是柔边那么大的小圆，过渡后是长到四角的大圆');
  assert.strictEqual(animated.icon.getAttribute('href'), 'assets/ssorcon-icon-64.png');
  assert.strictEqual(typeof animated.doc.click, 'function', '过渡期间挂着转发点击的监听');
  await Promise.resolve();
  assert.strictEqual(animated.animations.length, 2, '新主题晕开一层，光环一层');
  var bloom = animated.animations[0];
  var ring = animated.animations[1];
  assert.strictEqual(bloom.options.pseudoElement, '::view-transition-new(root)');
  assert.strictEqual(bloom.options.duration, 1300);
  assert.strictEqual(bloom.options.easing, 'cubic-bezier(0.42, 0, 0.58, 1)');
  assert.deepStrictEqual(Array.from(bloom.frames.clipPath), ['circle(48px at 160px 80px)', 'circle(848px at 160px 80px)']);
  assert.deepStrictEqual(Array.from(bloom.frames.maskSize), ['96px 96px', '1696px 1696px']);
  assert.deepStrictEqual(Array.from(bloom.frames.maskPosition), ['112px 32px', '-688px -768px']);
  assert.strictEqual(ring.options.pseudoElement, '::view-transition-group(theme-wave)');
  assert.strictEqual(ring.options.duration, 1300);
  assert.deepStrictEqual(Array.from(ring.frames.opacity), [1, 1, 0], '光环前段一直在，后段淡出');
  assert.deepStrictEqual(Array.from(ring.frames.offset), [0, 0.78, 1]);
  assert.ok(animated.animations.every(function (a) { return a.options.pseudoElement !== '::view-transition-old(root)'; }), '旧主题一直留到圆走过去，不单独淡出');
  // 过渡还在播：动画没收，监听还挂着，光环还摆开着
  assert.deepStrictEqual(animated.cancelled, [], '动画还在播，没有收');
  assert.strictEqual(animated.wave.style.width, '1696px');
  assert.strictEqual(typeof animated.doc.click, 'function');
  animated.finish(0);
  await Promise.resolve();
  assert.deepStrictEqual(animated.cancelled, [bloom, ring], '过渡结束后把这一段脚本挂的动画收掉');
  assert.strictEqual(animated.wave.style.width, '0px', '过渡结束后光环收起');
  assert.strictEqual(animated.wave.style.left, '160px');
  assert.strictEqual(animated.doc.click, undefined, '过渡结束后摘掉转发点击的监听');

  // 令牌跟着样式走：窄屏那组（更短、柔边更窄）
  animated.items[1].getBoundingClientRect = function () { return { left: 400, top: 64, width: 160, height: 32 }; };
  animated.tokens['--theme-wave-feather'] = ' 36px';
  animated.tokens['--theme-wave-duration'] = ' 950ms';
  animated.tokens['--theme-wave-ease'] = ' cubic-bezier(0.3, 0, 0.2, 1)';
  chooseStyle(animated, 1);
  await Promise.resolve();
  assert.strictEqual(animated.transitions.length, 2);
  assert.strictEqual(animated.animations.length, 4);
  var narrow = animated.animations[2];
  var narrowRing = animated.animations[3];
  assert.strictEqual(narrow.options.duration, 950);
  assert.strictEqual(narrow.options.easing, 'cubic-bezier(0.3, 0, 0.2, 1)');
  assert.strictEqual(narrow.frames.clipPath[0], 'circle(36px at 480px 80px)');
  assert.strictEqual(narrow.frames.clipPath[1], 'circle(715px at 480px 80px)');
  assert.deepStrictEqual(Array.from(narrow.frames.maskSize), ['72px 72px', '1430px 1430px']);
  assert.strictEqual(narrowRing.options.pseudoElement, '::view-transition-group(theme-wave)');
  assert.strictEqual(animated.transitions[1].waveBefore, '72px');
  assert.strictEqual(animated.transitions[1].waveAfter, '1430px');
  // 过渡还在播：这时点击落到了根节点上（浏览器在过渡期间拦点击）。动画应被截断，点击转给那个位置上真正的元素
  animated.setHitTarget(animated.ids.genBtn);
  animated.doc.click({ target: animated.doc.documentElement, clientX: 480, clientY: 80 });
  assert.strictEqual(animated.transitions[1].skipped, true, '过渡中的点击把动画截断');
  assert.strictEqual(animated.doc.click, undefined, '转发一次后就摘掉监听');
  assert.strictEqual(animated.ids.genBtn.clicks, undefined, '动画还没走到头，点击先不转发');
  animated.finish(1);
  await Promise.resolve();
  assert.strictEqual(animated.ids.genBtn.clicks, 1, '动画走到头之后，点击转给了那个位置上真正的元素');
  assert.strictEqual(animated.doc.activeElement, null, '按钮不抢焦点');
  assert.strictEqual(animated.wave.style.width, '0px');
  assert.deepStrictEqual(animated.cancelled, [bloom, ring, narrow, narrowRing], '被点击截断的那一段，动画也收掉');

  // 点击真的到了页面元素上（没被拦）就不转发、不截断
  chooseStyle(animated, 0);
  animated.setHitTarget(animated.ids.apiKey);
  animated.doc.click({ target: animated.items[1], clientX: 480, clientY: 80 });
  assert.strictEqual(animated.transitions[2].skipped, false, '到达页面的点击不截断动画');
  assert.strictEqual(typeof animated.doc.click, 'function');
  // 被拦住的点击落在输入框上：转发后把焦点也放进去
  animated.doc.click({ target: animated.doc.documentElement, clientX: 480, clientY: 80 });
  animated.finish(2);
  await Promise.resolve();
  assert.strictEqual(animated.ids.apiKey.clicks, 1);
  assert.strictEqual(animated.doc.activeElement, animated.ids.apiKey);
  assert.strictEqual(animated.ids.genBtn.clicks, 1, '生成按钮没有被多点一次');
  assert.strictEqual(animated.transitions[2].skipped, true);

  // 上一段还在播就开始下一段（比如用键盘连着切两次）。新的一段一开始就要收掉上一段脚本挂的动画：
  // 留着它们的话，两段挨得近时新版 Chrome 会整页崩溃
  var overlap = setup('test-key', false, true);
  overlap.items[1].getBoundingClientRect = function () { return { left: 400, top: 64, width: 160, height: 32 }; };
  chooseStyle(overlap, 0);
  await Promise.resolve();
  var running = overlap.animations.slice();
  assert.strictEqual(running.length, 2);
  assert.deepStrictEqual(overlap.cancelled, [], '上一段的动画还在播');
  var staleForward = overlap.doc.click;
  assert.strictEqual(overlap.wave.style.width, '1696px');
  chooseStyle(overlap, 1);
  assert.deepStrictEqual(overlap.cancelled, running, '新一段开始时，先把上一段还在播的动画收掉');
  assert.strictEqual(overlap.transitions.length, 2);
  assert.strictEqual(overlap.transitions[1].waveBefore, '96px', '新的一段截图之前，光环重新摆回小圆');
  assert.strictEqual(overlap.transitions[1].waveAfter, '1454px');
  assert.notStrictEqual(overlap.doc.click, staleForward, '挂上的是新一段的监听，上一段的还在等它自己的收尾');
  await Promise.resolve();
  assert.strictEqual(overlap.animations.length, 4);
  var next = overlap.animations.slice(2);
  // 上一段的收尾来晚了：正常情况下浏览器一跳过它就兑现，这里故意拖到下一段的动画挂上之后。
  // 它只收得到自己那一段的动画，不摘下一段的监听，也不动下一段摆好的光环
  overlap.finish(0);
  await Promise.resolve();
  assert.deepStrictEqual(overlap.cancelled, running, '上一段迟到的收尾不碰下一段的动画');
  assert.strictEqual(typeof overlap.doc.click, 'function', '上一段的收尾不摘下一段的监听');
  assert.notStrictEqual(overlap.doc.click, staleForward, '挂着的是下一段自己的监听');
  assert.strictEqual(overlap.wave.style.width, '1454px', '光环还是下一段摆开的大小');
  overlap.finish(1);
  await Promise.resolve();
  assert.deepStrictEqual(overlap.cancelled, running.concat(next), '下一段结束时收掉自己的动画');
  assert.strictEqual(overlap.doc.click, undefined);
  assert.strictEqual(overlap.wave.style.width, '0px', '最新的一段结束时才把光环归零');

  animated.motion.matches = true;
  chooseStyle(animated, 1);
  assert.strictEqual(animated.transitions.length, 3, '每次切换重新读取减少动态效果设置');
  assert.strictEqual(animated.doc.documentElement.getAttribute('data-theme'), 'luxe');
  assert.strictEqual(animated.icon.getAttribute('href'), 'assets/ssorcon-icon-blue-64.png');

  var unsupported = setup('test-key', false);
  chooseStyle(unsupported, 0);
  assert.strictEqual(unsupported.doc.documentElement.getAttribute('data-theme'), 'y2k');
  assert.strictEqual(unsupported.icon.getAttribute('href'), 'assets/ssorcon-icon-64.png');
}

testStyleTransition().then(function () {
  console.log('settings drawer tests passed');
}).catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});

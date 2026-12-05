var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

function setup(savedKey, locked, withTransitions) {
  var ids = {};
  var observer;
  var transitions = [];
  var animations = [];
  var motion = { matches: false };
  var icon = element();
  var inputs = [element(), element()];
  var items = [element(), element()];
  var doc = {
    documentElement: element(),
    activeElement: null,
    body: { style: { overflow: '' } },
    addEventListener: function (type, handler) { this[type] = handler; },
    getElementById: function (id) { return ids[id] || null; },
    querySelector: function (selector) { return selector === 'link[rel="icon"]' ? icon : null; },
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
      value: '',
      tabIndex: 0,
      hidden: false,
      classList: { toggle: function () {}, add: function () {}, remove: function () {} },
      addEventListener: function (type, handler) { this[type] = handler; },
      setAttribute: function (key, value) { attrs[key] = value; },
      getAttribute: function (key) { return attrs[key]; },
      getClientRects: function () { return [1]; },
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
      var call = { before: doc.documentElement.getAttribute('data-theme') };
      transitions.push(call);
      update();
      call.after = doc.documentElement.getAttribute('data-theme');
      return { ready: Promise.resolve() };
    };
    doc.documentElement.animate = function (frames, options) {
      animations.push({ frames: frames, options: options });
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
    icon: icon, inputs: inputs, transitions: transitions, animations: animations, motion: motion,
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
  assert.strictEqual(animated.icon.getAttribute('href'), 'assets/ssorcon-icon-blue-64.png');
  chooseStyle(animated, 0);
  assert.deepStrictEqual(animated.transitions, [{ before: 'luxe', after: 'y2k' }]);
  assert.strictEqual(animated.icon.getAttribute('href'), 'assets/ssorcon-icon-64.png');
  await Promise.resolve();
  assert.strictEqual(animated.animations.length, 1);
  var animation = animated.animations[0];
  assert.strictEqual(animation.options.pseudoElement, '::view-transition-new(root)');
  assert.strictEqual(animation.options.duration, 460);
  assert.strictEqual(animation.options.easing, 'cubic-bezier(0.2, 0, 0, 1)');
  assert.strictEqual(animation.frames.clipPath[0], 'circle(0px at 160px 80px)');
  assert.strictEqual(animation.frames.clipPath[1], 'circle(800px at 160px 80px)');

  animated.motion.matches = true;
  chooseStyle(animated, 1);
  assert.strictEqual(animated.transitions.length, 1, '每次切换重新读取减少动态效果设置');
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

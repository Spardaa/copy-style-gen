var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

function setup(savedKey, locked) {
  var ids = {};
  var observer;
  var doc = {
    documentElement: element(),
    activeElement: null,
    body: { style: { overflow: '' } },
    addEventListener: function (type, handler) { this[type] = handler; },
    getElementById: function (id) { return ids[id] || null; },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; }
  };
  function element() {
    var attrs = {};
    return {
      style: {},
      value: '',
      tabIndex: 0,
      hidden: false,
      addEventListener: function (type, handler) { this[type] = handler; },
      setAttribute: function (key, value) { attrs[key] = value; },
      getAttribute: function (key) { return attrs[key]; },
      getClientRects: function () { return [1]; },
      focus: function () { doc.activeElement = this; }
    };
  }
  [
    'appWrap', 'settingsBtn', 'apiStatus', 'apiStatusText', 'setupCallout', 'setupGo',
    'settingsModal', 'settingsClose', 'tab-api', 'tab-lib', 'tab-about',
    'pane-api', 'pane-lib', 'pane-about', 'baseUrl', 'apiKey', 'model',
    'styleSeg', 'styleNote', 'count', 'genBtn', 'genBtnLabel', 'tempVal',
    'temperature', 'copyAllBtn', 'libRefresh', 'libReset', 'libCat', 'libOnlyCand',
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

console.log('settings drawer tests passed');

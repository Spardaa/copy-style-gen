var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

// 两个遮罩同名。检查它们各自的隐藏容器和面板顺序，真实坐标命中交给浏览器验。
var page = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
assert.match(page, /\[hidden\]\s*\{\s*display:\s*none\s*!important/);
var drawers = Array.from(page.matchAll(/<div class="drawer" id="([^"]+)" hidden>\s*<div class="drawer-backdrop"[^>]*><\/div>\s*<section class="drawer-card"/g));
assert.deepStrictEqual(drawers.map(function (match) { return match[1]; }), ['sheet', 'settingsModal']);
assert.match(page, /id="settingsModal"[\s\S]*id="settingsClose"[\s\S]*id="initialSetupHint" hidden>[\s\S]*id="setupLater">稍后配置/);
assert.match(page, /id="library" class="library-layout" hidden>[\s\S]*?data-do="manage">标签管理<\/button>/);
assert.doesNotMatch(page, /添加维度|addDimension|newDim/);
assert.doesNotMatch(fs.readFileSync('原型/文案工坊-重设计.html', 'utf8'), /添加维度|addDimension|newDim/);

function setup(savedKey, locked, withTransitions, width) {
  var ids = {};
  var observer;
  var listeners = {}, timers = [], logos = [element(), element()];
  var animations = [];
  var cancelled = [];

  var motion = { matches: false };
  var styleTokens = { '--theme-wave-duration': '900ms', '--theme-wave-ease': 'cubic-bezier(0.42, 0, 0.58, 1)' };
  var icon = element();
  function add(type, fn) { assert.ok(!listeners[type], '上一段监听应先清除'); listeners[type] = fn; }
  function remove(type, fn) { assert.strictEqual(listeners[type], fn); delete listeners[type]; }
  motion.addEventListener = add;
  motion.removeEventListener = remove;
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
      if (selector === '.brand-logo.logo-pink') return logos[0];
      if (selector === '.brand-logo.logo-blue') return logos[1];
      return null;
    },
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
      removeAttribute: function (key) { delete attrs[key]; },
      getBoundingClientRect: function () { return { left: 4, top: 60, width: 100, height: 50, bottom: 110 }; },
      querySelector: function () { return null; },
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
  items[1].getBoundingClientRect = function () { return { left: 400, top: 64, width: 160, height: 32 }; };
  function animate(frames, options) {
    var anim = { el: this, frames: frames, options: options, cancel: function () {
      assert.ok(!anim.cancelled); anim.cancelled = true; cancelled.push(anim);
    } };
    animations.push(anim);
    return anim;
  }
  var stars = [element(), element(), element(), element(), element()];
  ['flight','flightPath','leftWing','rightWing','butterfly'].forEach(function (id) { ids[id] = element(); });
  ids.flight.setAttribute('hidden', '');
  ids.flight.querySelectorAll = function (selector) { assert.strictEqual(selector, '.flight-stars use'); return stars; };
  ids.flightPath.getTotalLength = function () { return 500; };
  ids.flightPath.getPointAtLength = function (distance) {
    var coords = this.getAttribute('d').match(/-?[0-9.]+/g).map(Number);
    var t = distance / 500;
    return { x: coords[0] * (1-t) + coords[coords.length-2] * t, y: coords[1] * (1-t) + coords[coords.length-1] * t };
  };
  if (withTransitions) {
    stars.concat(logos, Object.values(ids)).forEach(function (el) { el.animate = animate; });
  }
  [
    'appWrap', 'settingsBtn', 'apiStatus', 'apiStatusText', 'setupCallout', 'setupGo',
    'settingsModal', 'settingsClose', 'initialSetupHint', 'setupLater', 'tab-api', 'tab-lib', 'tab-cloud', 'tab-about',
    'pane-api', 'pane-lib', 'pane-cloud', 'pane-about', 'baseUrl', 'apiKey', 'model',
    'styleSeg', 'styleNote', 'count', 'genBtn', 'genBtnLabel', 'tempVal',
    'temperature', 'copyAllBtn', 'libRefresh', 'libReset', 'libCat', 'libOnlyCand', 'actionRow', 'sceneToggle',
    'visionModel', 'fixedVivid', 'fixedDaily', 'imagePick', 'imageFile', 'imageElements', 'imageRedo'
  ].forEach(function (id) { ids[id] = element(); });
  // 原生目标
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
    var controls = [ids.settingsClose, ids['tab-api'], ids['tab-lib'], ids['tab-cloud'], ids['tab-about']];
    if (!ids['pane-api'].hidden && !ids.initialSetupHint.hidden) controls.push(ids.setupLater);
    return ids['pane-api'].hidden ? controls : controls.concat([ids.baseUrl, ids.apiKey, ids.model, ids.visionModel, ids.fixedVivid, ids.fixedDaily]);
  };
  ids.settingsModal.hidden = true;
  ids.initialSetupHint.hidden = true;
  ids['pane-lib'].hidden = ids['pane-cloud'].hidden = true;
  ids['pane-about'].hidden = true;
  ids['tab-lib'].tabIndex = -1;
  ids['tab-about'].tabIndex = ids['tab-cloud'].tabIndex = -1;
  ids.appWrap.style.display = locked ? 'none' : '';

  var storage = { apiKey: savedKey, style: 'sakura_red' };
  var context = {
    console: console,
    document: doc,
    addEventListener: add, removeEventListener: remove,
    setTimeout: function (fn, ms) { var timer = { fn: fn, ms: ms }; timers.push(timer); return timer; },
    clearTimeout: function (t) { if (t) t.cleared = true; },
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
  var work;
  if (width) {
    var settingsQuery = ids.settingsModal.querySelector, settingsAll = ids.settingsModal.querySelectorAll;
    work = require('./workspace-dom')(context,width);
    ids.settingsModal.querySelectorAll = settingsAll;
    ids.settingsModal.querySelector = function (s) { return settingsQuery(s) || work.el(s); };
    context.crypto = require('crypto').webcrypto;
    Array.from(page.matchAll(/<script src="(workspace\/[^"?]+)\?v=/g)).forEach(function (m) {
      vm.runInContext(fs.readFileSync(m[1],'utf8'),context,{filename:m[1]});
    });
  }
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '..', 'app.js'), 'utf8'), context, { filename: 'app.js' });
  return {
    work: work, ids: ids, doc: doc, backdrop: backdrop, storage: storage, statusLabel: statusLabel,
    icon: icon, inputs: inputs, items: items, listeners: listeners, logos: logos, timers: timers, animations: animations, motion: motion, tokens: styleTokens,
    cancelled: cancelled, stars: stars,
    native: function (type, target) {
      listeners[type]({ target: target });
      assert.strictEqual(ids.flight.getAttribute('hidden'), '');
      if (type === 'pointerdown') target.focus();
      target.click();
    },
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

assert.deepStrictEqual(Array.from(page.matchAll(/id="tab-([a-z]+)"/g),m=>m[1]),['api','lib','cloud','about']);
press(ids['tab-lib'],'ArrowRight');
assert.strictEqual(doc.activeElement,ids['tab-cloud']);
assert.strictEqual(ids['pane-cloud'].hidden,false);
assert.strictEqual(ids['tab-cloud'].tabIndex,0);
press(ids['tab-cloud'],'ArrowRight');
assert.strictEqual(doc.activeElement,ids['tab-about']);
press(ids['tab-about'],'ArrowRight');
assert.strictEqual(doc.activeElement,ids['tab-api']);
press(ids['tab-api'],'ArrowRight');
press(ids['tab-lib'], 'ArrowLeft');
press(ids['tab-api'], 'ArrowLeft');
assert.strictEqual(doc.activeElement, ids['tab-about'], '向左应从首个标签绕回末尾');
assert.strictEqual(ids['pane-about'].hidden, false);
assert.strictEqual(press(ids['tab-about'], 'Home'), true);
assert.strictEqual(doc.activeElement, ids['tab-api']);
assert.strictEqual(ids['pane-api'].hidden, false);
assert.strictEqual(ids['tab-about'].tabIndex, -1);
assert.strictEqual(press(ids['tab-api'], 'End'), true);
assert.strictEqual(doc.activeElement, ids['tab-about']);
assert.strictEqual(ids['tab-about'].getAttribute('aria-selected'), 'true');
assert.strictEqual(ids['pane-api'].hidden, true);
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
assert.strictEqual(ids.initialSetupHint.hidden, false);
assert.strictEqual(doc.activeElement, ids['tab-api']);
ids.apiKey.value = 'new-key';
ids.apiKey.change();
assert.strictEqual(firstUse.storage.apiKey, 'new-key');
assert.strictEqual(ids.apiStatus.getAttribute('data-state'), 'ok');
assert.strictEqual(firstUse.statusLabel.textContent, '接口已就绪');
assert.strictEqual(ids.setupCallout.hidden, true);
assert.strictEqual(ids.initialSetupHint.hidden, true);
ids.settingsClose.click();
assert.strictEqual(doc.activeElement, ids.settingsBtn);

// 未配模型时也能走完首次登录，抽屉关闭后不重新弹出、不继续锁滚动。
['settingsClose', 'setupLater', 'backdrop', 'Escape'].forEach(function (exit) {
  var fresh = setup('', true);
  fresh.unlock();
  assert.strictEqual(fresh.ids.settingsModal.hidden, false);
  assert.strictEqual(fresh.ids.initialSetupHint.hidden, false);
  if (exit === 'Escape') assert.ok(press(fresh.doc, 'Escape'));
  else if (exit === 'backdrop') fresh.backdrop.click();
  else fresh.ids[exit].click();
  assert.strictEqual(fresh.ids.settingsModal.hidden, true);
  assert.strictEqual(fresh.doc.body.style.overflow, '');
  assert.strictEqual(fresh.doc.activeElement, fresh.ids.settingsBtn);
  assert.strictEqual(fresh.storage.apiKey, '');
  fresh.ids.settingsBtn.click();
  assert.strictEqual(fresh.ids.initialSetupHint.hidden, true);
});
// 真实的 app.js 首开设置与 Workspace.mount 共用页签。只在自动打开时放行。
[1000,390].forEach(function (width) {
  var current = setup('',true,false,width), work = current.work, el = work.el;
  current.unlock();
  assert.strictEqual(el('settingsModal').hidden,false);
  assert.strictEqual(el('appWrap').getAttribute('data-initial'),'');
  assert.strictEqual(el('.drawer-card').style.top,width === 390 ? '182px' : '');
  current.ids.settingsClose.focus();
  assert.ok(press(current.doc,'Tab',true));
  assert.strictEqual(current.doc.activeElement,work.buttons[1]);
  work.buttons[1].click();
  assert.strictEqual(el('settingsModal').hidden,true);
  assert.strictEqual(el('library').hidden,false);
  assert.strictEqual(el('studio').hidden,true);
  assert.strictEqual(current.doc.activeElement,work.buttons[1]);
  assert.strictEqual(current.doc.body.style.overflow,'');
  assert.strictEqual(el('.drawer-card').style.top,'');
  assert.strictEqual(el('appWrap').getAttribute('data-initial'),undefined);
  current.ids.settingsBtn.click();
  work.buttons[0].click();
  assert.strictEqual(el('settingsModal').hidden,false);
  assert.strictEqual(el('studio').hidden,true);
});
var returning = setup('', false);
assert.strictEqual(returning.ids.initialSetupHint.hidden, false);
returning.ids.setupLater.click();
assert.strictEqual(returning.ids.settingsModal.hidden, true);

function chooseStyle(app, i) {
  app.inputs.forEach(function (input, index) { input.checked = index === i; });
  app.inputs[i].change();
}


function clean(a) {
  assert.deepStrictEqual(a.cancelled, a.animations);
  assert.deepStrictEqual(Object.keys(a.listeners), []);
  assert.ok(a.timers.every(function (t) { return t.cleared; }));
  assert.strictEqual(a.ids.flight.getAttribute('hidden'), '');
  assert.strictEqual(a.doc.documentElement.getAttribute('data-switching'), undefined);
  a.logos.forEach(function (logo) { assert.strictEqual(logo.getAttribute('aria-hidden'), undefined); });
}

function opacity(anim, time) {
  var frames = anim.frames, from = frames[0];
  for (var i = 1; i < frames.length; i++) {
    var to = frames[i], start = from.offset || 0, end = to.offset || 1;
    if (time <= end) return from.opacity + (to.opacity - from.opacity) * (time - start) / (end - start);
    from = to;
  }
}

function flight(a, index, duration, start, end) {
  var group = a.animations.slice(-11);
  assert.strictEqual(group.length, 11);
  var trail = group[0], previous = group[8], logo = group[9], butterfly = group[10];
  assert.strictEqual(trail.el, a.ids.flightPath);
  assert.strictEqual(trail.options.duration, duration);
  assert.strictEqual(trail.frames.length, 49);
  assert.strictEqual(trail.frames[0].opacity, 0);
  assert.strictEqual(trail.frames[24].opacity, .7);
  assert.strictEqual(trail.frames[48].opacity, 0);
  assert.strictEqual(trail.frames[0].strokeDashoffset, '185px');
  assert.strictEqual(trail.frames[48].strokeDashoffset, '-500px');
  assert.strictEqual(trail.el.getAttribute('stroke-dasharray'), '185 685');
  assert.strictEqual(butterfly.el, a.ids.butterfly);
  assert.strictEqual(butterfly.options.duration, duration);
  assert.strictEqual(butterfly.frames.length, 49);
  assert.ok(butterfly.frames[0].transform.startsWith('translate(' + start + ')'));
  assert.ok(butterfly.frames[48].transform.startsWith('translate(' + end + ')'));
  assert.ok(butterfly.frames[48].transform.endsWith('scale(0)'));
  assert.ok(!butterfly.frames[24].transform.endsWith('scale(0)'));
  assert.strictEqual(group[1].el, a.ids.leftWing);
  assert.strictEqual(group[2].el, a.ids.rightWing);
  group.slice(1, 3).forEach(function (wing) {
    assert.strictEqual(wing.options.iterations, index ? 3 : 4);
    assert.strictEqual(wing.options.duration, duration * .86 / (index ? 3 : 4));
    assert.strictEqual(wing.options.easing, a.tokens['--theme-wave-ease'].trim());
    assert.notStrictEqual(wing.frames[0].transform, wing.frames[1].transform);
    assert.strictEqual(wing.frames[0].transform, wing.frames[2].transform);
  });
  group.slice(3, 8).forEach(function (star, i) {
    assert.strictEqual(star.el, a.stars[i]);
    assert.deepStrictEqual(Array.from(star.frames, function (f) { return f.opacity; }), [0, 1, 0]);
  });
  assert.strictEqual(previous.el, a.logos[1-index]);
  assert.strictEqual(logo.el, a.logos[index]);
  assert.strictEqual(previous.el.getAttribute('aria-hidden'), 'true');
  assert.strictEqual(logo.options.duration, duration);
  assert.deepStrictEqual([0, .5, .86, 1].map(function (t) {
    return [opacity(previous, t), opacity(logo, t)];
  }), [[1,0],[1,0],[0,1],[0,1]]);
  assert.ok(opacity(logo, .75) > 0 && opacity(logo, .75) < 1);
  assert.strictEqual(a.ids.flight.getAttribute('hidden'), undefined);
  assert.strictEqual(a.doc.documentElement.getAttribute('data-switching'), 'flight');
  assert.strictEqual(a.doc.documentElement.getAttribute('data-theme'), index ? 'luxe' : 'y2k');
  assert.strictEqual(a.ids.styleSeg.getAttribute('data-active'), String(index));
  assert.strictEqual(a.icon.getAttribute('href'), index ? 'assets/ssorcon-icon-blue-64.png' : 'assets/ssorcon-icon-64.png');
  assert.strictEqual(typeof a.listeners.click, 'function');
  assert.strictEqual(typeof a.listeners.pointerdown, 'function');
  assert.strictEqual(a.timers[a.timers.length-1].ms, duration + 150);
  return butterfly.onfinish;
}

async function testStyleTransition() {
  var animated = setup('test-key', false, true);
  assert.strictEqual(animated.animations.length, 0, '初始化不播放动画');
  clean(animated);
  assert.strictEqual(animated.icon.getAttribute('href'), 'assets/ssorcon-icon-blue-64.png');
  chooseStyle(animated, 0);
  var done = flight(animated, 0, 900, '160px,80px', '50px,80px');
  var vivid = animated.ids.flightPath.getAttribute('d');
  assert.ok(vivid.startsWith('M160 80 C95 163') && vivid.endsWith('125 150 50 80'));
  assert.deepStrictEqual(animated.cancelled, []);
  done();
  clean(animated);

  animated.tokens['--theme-wave-duration'] = ' 680ms';
  animated.tokens['--theme-wave-ease'] = ' cubic-bezier(0.3, 0, 0.2, 1)';
  chooseStyle(animated, 1);
  flight(animated, 1, 680, '480px,80px', '50px,80px');
  assert.ok(animated.ids.flightPath.getAttribute('d').startsWith('M480 80 C415 163'));
  animated.native('click', animated.ids.genBtn);
  assert.strictEqual(animated.ids.genBtn.clicks, 1);
  assert.strictEqual(animated.doc.activeElement, null, '按钮未被脚本补焦点');
  assert.strictEqual(animated.doc.documentElement.getAttribute('data-theme'), 'luxe');
  clean(animated);
  animated.items[0].querySelector = function () {
    return { clientWidth: 20, getBoundingClientRect: function () { return { left: 52, top: 128, width: 20, height: 20 }; } };
  };
  chooseStyle(animated, 0);
  flight(animated, 0, 680, '62px,138px', '50px,80px');
  assert.ok(animated.ids.flightPath.getAttribute('d').startsWith('M62 138 C62 110'));
  animated.native('pointerdown', animated.ids.apiKey);
  animated.ids.apiKey.value = 'typing';
  assert.strictEqual(animated.doc.activeElement, animated.ids.apiKey);
  assert.strictEqual(animated.doc.activeElement.value, 'typing');
  assert.strictEqual(animated.ids.apiKey.clicks, 1);
  assert.strictEqual(animated.ids.genBtn.clicks, 1);
  assert.strictEqual(animated.doc.documentElement.getAttribute('data-theme'), 'y2k');
  clean(animated);

  var overlap = setup('test-key', false, true);
  overlap.items[1].getBoundingClientRect = overlap.items[0].getBoundingClientRect;
  var stale, last;
  for (var i = 0; i < 30; i++) {
    var running = overlap.animations.slice(), oldListener = overlap.listeners.click;
    chooseStyle(overlap, i % 2);
    assert.strictEqual(overlap.animations.length, (i + 1) * 11);
    assert.deepStrictEqual(overlap.cancelled, running, '新一段开始时先收干净上一段');
    last = flight(overlap, i % 2, 900, '160px,80px', '50px,80px');
    var route = overlap.ids.flightPath.getAttribute('d');
    if (i % 2) assert.notStrictEqual(route, vivid, '同样起终点也要区分起伏与滑翔');
    else assert.strictEqual(route, vivid);
    if (stale) {
      stale();
      oldListener();
      overlap.timers[i - 1].fn();
      assert.deepStrictEqual(overlap.cancelled, running, '迟到的回调不取消新动画');
      assert.notStrictEqual(overlap.listeners.click, oldListener);
      assert.strictEqual(overlap.ids.flightPath.getAttribute('d'), route);
      assert.strictEqual(overlap.ids.flight.getAttribute('hidden'), undefined);
      assert.strictEqual(overlap.listeners.click, overlap.listeners.scroll);
    }
    stale = last;
  }
  last();
  clean(overlap);
  assert.strictEqual(overlap.doc.documentElement.getAttribute('data-theme'), 'luxe');

  animated.motion.matches = true;
  chooseStyle(animated, 1);
  assert.strictEqual(animated.animations.length, 33, '每次切换重新读取减少动态效果设置');
  assert.strictEqual(animated.doc.documentElement.getAttribute('data-theme'), 'luxe');
  assert.strictEqual(animated.icon.getAttribute('href'), 'assets/ssorcon-icon-blue-64.png');
  clean(animated);
  ['resize','scroll','orientationchange','pagehide','visibilitychange','change','timer'].forEach(function (event) {
    var a = setup('test-key', false, true);
    chooseStyle(a, 0);
    if (event === 'timer') a.timers[0].fn();
    else a.listeners[event]();
    clean(a);
    assert.strictEqual(a.doc.documentElement.getAttribute('data-theme'), 'y2k');
  });
  ['animate','getTotalLength','getPointAtLength','throw'].forEach(function (missing) {
    var unsupported = setup('test-key', false, missing !== 'animate');
    if (missing === 'throw') unsupported.ids.leftWing.animate = function () { throw Error('animation'); };
    else delete unsupported.ids.flightPath[missing];
    chooseStyle(unsupported, 0);
    assert.strictEqual(unsupported.animations.length, missing === 'throw' ? 1 : 0);
    assert.strictEqual(unsupported.doc.documentElement.getAttribute('data-theme'), 'y2k');
    assert.strictEqual(unsupported.icon.getAttribute('href'), 'assets/ssorcon-icon-64.png');
    clean(unsupported);
  });
}

testStyleTransition().then(function () {
  console.log('settings drawer tests passed');
}).catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});

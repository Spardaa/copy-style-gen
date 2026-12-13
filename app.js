// app.js — UI 逻辑 + OpenAI 兼容调用 + 解析渲染
// 用 IIFE 包裹，避免 ES2020 语法以兼容更多浏览器内核。
(function () {
  'use strict';

  // ---- 守卫：prompt.js 必须先于 app.js 加载并挂载 window.PromptEngine ----
  if (!window.PromptEngine) {
    var errBox = document.getElementById('results');
    if (errBox) errBox.innerHTML = '<div class="error">prompt.js 未加载，请确认 prompt.js 与 index.html 在同一目录，然后刷新页面。</div>';
    console.error('[app.js] window.PromptEngine 缺失，脚本终止。');
    return;
  }
  var buildPrompt = window.PromptEngine.buildPrompt;
  var parseCopies = window.PromptEngine.parseCopies;
  var validateCopies = window.PromptEngine.validateCopies;
  var classifyIssues = window.PromptEngine.classifyIssues;
  var buildFormatRepairMessages = window.PromptEngine.buildFormatRepairMessages;
  var buildEmptyRecoveryMessages = window.PromptEngine.buildEmptyRecoveryMessages;
  var buildRegenerateMessages = window.PromptEngine.buildRegenerateMessages;
  var buildImageAnalysisMessages = window.PromptEngine.buildImageAnalysisMessages;
  var parseImageElements = window.PromptEngine.parseImageElements;
  var buildMemeFetchMessages = window.PromptEngine.buildMemeFetchMessages;
  var parseMemes = window.PromptEngine.parseMemes;
  var VALID_STYLES = Object.keys(window.PromptEngine.STYLES);
  var DEFAULT_BASE_URL = 'https://api.deepseek.com/v1';
  var DEFAULT_VISION_MODEL = 'deepseek-flash';
  var IMAGE_LIMIT = 3;
  var IMAGE_FILE_LIMIT = 15 * 1024 * 1024;
  var IMAGE_PIXEL_LIMIT = 40000000;
  var IMAGE_BATCH_LIMIT = 1.2 * 1024 * 1024;
  var IMAGE_LOADING_PLACEHOLDER = '正在看图…';
  var IMAGE_EDIT_PLACEHOLDER = '可以手动填图中元素';
  var IMAGE_MANUAL_PLACEHOLDER = '没看出可用的元素，可以手动填';
  var MEME_CACHE_KEY = 'meme_cache_v1';
  var MEME_CACHE_TTL = 24 * 60 * 60 * 1000;
  var MEME_FAILURE_COOLDOWN = 5 * 60 * 1000;

  var $ = function (id) { return document.getElementById(id); };
  var LS = {
    get: function (k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  var moduleKey = 'ssorcon.module', closedKey = 'ssorcon.settingsClosed';
  function readTab(key) {
    try { return window.sessionStorage.getItem(key); } catch (e) { return null; }
  }
  function rememberTab(key, value) {
    try { window.sessionStorage.setItem(key, value); } catch (e) {}
  }
  function rememberModule(page) {
    if (page === 'studio' || page === 'library') rememberTab(moduleKey, page);
  }

  var THEME = { vivid: 'y2k', daily: 'luxe' };
  var STYLE_NOTES = {
    vivid: '适合 cosplay、万圣节和高显色款：幻彩流，仙气与鬼感两极切换。',
    daily: '适合通勤淡妆与自然融瞳：古早旧漫的 doll 感，和亚裔老钱的棕灰调。'
  };
  var ICONS = {
    copy: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    redo: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>',
    x: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
    down: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17"/></svg>',
    alert: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
  };
  var state = { style: 'vivid', resultStyle: 'vivid', images: [] }, workspace;
  var imageAnalysisVersion = 0;
  var imageAnalysis;
  var imageAnalysisPromise;
  var imageElementsEdited = false;
  var imageUploadQueue = Promise.resolve();
  var imageUploadPending = 0;
  var imageErrorTimer;
  var imagePlaceholder = IMAGE_LOADING_PLACEHOLDER;
  var memeCache;
  var memePending;
  var memeRemoved = Object.create(null);
  var memeFetchFailedAt = null;
  var memeSettingsVersion = 0;
  var memeHideTimer;

  var drawer = $('settingsModal');
  var settingsTabs = [
    { tab: $('tab-api'), pane: $('pane-api') },
    { tab: $('tab-lib'), pane: $('pane-lib') },
    { tab: $('tab-cloud'), pane: $('pane-cloud') },
    { tab: $('tab-about'), pane: $('pane-about') }
  ].filter(function (entry) { return entry.tab && entry.pane; });
  var activeTab = 0;
  var settingsTrigger, resumeWorkspace, initialModules;
  var previousOverflow;

  function readCount() {
    var n = parseInt($('count').value, 10);
    if (!isFinite(n)) n = 5;
    return Math.max(1, Math.min(10, n));
  }

  function updateCountLabel() {
    $('genBtnLabel').textContent = state.generating ? '正在生成…' : '生成 ' + readCount() + ' 条文案';
  }

  function readTemperature() {
    var el = $('temperature');
    var n = parseFloat(el && el.value);
    if (!isFinite(n)) n = 0.95;
    return Math.max(0, Math.min(1.5, n));
  }

  // ---- 风格选择 ----
  function applyStyle(style) {
    var changed = state.style !== style;
    state.style = style;
    document.documentElement.setAttribute('data-theme', THEME[style]);
    $('styleSeg').setAttribute('data-active', style === 'daily' ? '1' : '0');
    Array.prototype.forEach.call(document.querySelectorAll('.seg-item'), function (item, i) {
      item.classList.toggle('is-active', i === (style === 'daily' ? 1 : 0));
    });
    $('styleNote').textContent = STYLE_NOTES[style];
    var icon = document.querySelector('link[rel="icon"]');
    var iconPath = style === 'daily' ? 'assets/ssorcon-icon-blue-64.png' : 'assets/ssorcon-icon-64.png';
    if (icon && icon.getAttribute('href') !== iconPath) icon.setAttribute('href', iconPath);
    if (changed) {
      invalidateImageAnalysis();
      if (state.images.length && !imageElementsEdited) analyzeImages();
    }
  }

  var root = document.documentElement;
  /* 飞行期间不创建页面快照。原生事件直接到达按钮、标签和输入框，
     捕获阶段只负责先停动画，不拦截也不再合成第二次点击。 */
  var currentFlight = null;
  var flight = $('flight');
  var path = $('flightPath');

  function settleTheme(key) {
    // 直接切换或中途打断时也收掉面板本身尚未结束的颜色、圆角过渡。
    root.setAttribute('data-switching', 'direct');
    if (key) applyStyle(key);
    if (root.getBoundingClientRect) root.getBoundingClientRect();
    if (root.removeAttribute) root.removeAttribute('data-switching');
  }

  function stopWave(run, finished) {
    if (!run || currentFlight !== run) return;
    currentFlight = null;
    clearTimeout(run.timer);
    run.animations.forEach(function (a) { try { a.onfinish = null; a.cancel(); } catch (e) {} });
    run.events.forEach(function (name) { window.removeEventListener(name, run.stop, true); });
    if (run.motion && run.motion.removeEventListener) run.motion.removeEventListener('change', run.stop);
    flight.setAttribute('hidden', '');
    run.previous.removeAttribute('aria-hidden');
    // 正常落定时保留此刻其他控件（例如悬停按钮）的过渡。
    if (finished) root.removeAttribute('data-switching');
    else settleTheme();
  }

  // 桌面从导航下沿掠过，双排页头走两排之间的留白。手机左侧选项离字标很近，先向右折返。
  function route(x, y, endX, endY, bottom, vivid) {
    var span = x - endX;
    var start = 'M' + x + ' ' + y;
    if (y - endY > 32) {
      var gap = y - 33;
      if (span < 90) {
        return start + ' C' + x + ' ' + (y - 28) + ' ' + (endX + 58) + ' ' + (gap + 16) + ' ' + (endX + 55) + ' ' + gap +
          ' S' + (endX + 20) + ' ' + (gap + 10) + ' ' + endX + ' ' + endY;
      }
      return start + ' C' + (x - 32) + ' ' + (y - 52) + ' ' + (x - span * .32) + ' ' + gap + ' ' + (x - span * .5) + ' ' + gap +
        ' S' + (endX + 20) + ' ' + (gap + 5) + ' ' + endX + ' ' + endY;
    }
    var low = bottom + 15;
    var mid = x - span * (vivid ? .38 : .5);
    return start + ' C' + (x - 65) + ' ' + (low + 38) + ' ' + (x - span * .22) + ' ' + (vivid ? y - 61 : y - 18) +
      ' ' + mid + ' ' + (low - 10) + ' C' + (mid - 62) + ' ' + (low + (vivid ? 48 : 26)) +
      ' ' + (endX + 75) + ' ' + (low + 25) + ' ' + endX + ' ' + endY;
  }

  function fly(run, origin, logo, vivid) {
    var source = origin.querySelector('.seg-icon');
    var from = (source && source.clientWidth ? source : origin).getBoundingClientRect();
    var to = logo.getBoundingClientRect();
    var x = from.left + from.width / 2;
    var y = from.top + from.height / 2;
    var endX = to.left + to.width * .46;
    var endY = to.top + to.height * .4;
    var narrow = y - endY > 32;
    var style = getComputedStyle(root);
    var duration = parseFloat(style.getPropertyValue('--theme-wave-duration'));
    var ease = style.getPropertyValue('--theme-wave-ease').trim();
    var size = narrow ? .68 : 1.06;
    var bottom = $('styleSeg').getBoundingClientRect().bottom;
    // 滚到结果卡后仍可用键盘切换风格，此时页头可能已在视口上方。
    flight.setAttribute('height', Math.max(0, Math.ceil(bottom + 80)));
    path.setAttribute('d', route(x, y, endX, endY, bottom, vivid));
    flight.removeAttribute('hidden');
    var length = path.getTotalLength();
    if (!(length > 0 && duration > 0)) throw 'geometry';
    var tail = Math.min(length * .38, 185);
    path.setAttribute('stroke-dasharray', tail + ' ' + (length + tail));
    function play(el, frames, options) {
      var a = el.animate(frames, options || { duration: duration, fill: 'both' });
      run.animations.push(a);
      return a;
    }

    // 按时间取样，用同一段弧长驱动飞行与尾迹。采样只在起飞时做一次。
    var positions = [], trail = [];
    for (var i = 0; i <= 48; i++) {
      var t = i / 48;
      var u = Math.min(1, t / .86);
      var distance = length * u * u * (3 - 2 * u);
      var at = path.getPointAtLength(distance);
      var ahead = path.getPointAtLength(Math.min(length, distance + 2));
      var angle = Math.atan2(ahead.x - at.x, at.y - ahead.y) * 180 / Math.PI;
      var tilt = Math.max(-65, Math.min(65, angle * .63)) * Math.sin(u * Math.PI);
      var scale = size * Math.max(0, Math.min(1, t / .15, (.87 - t) / .16));
      positions.push({ transform: 'translate(' + at.x + 'px,' + at.y + 'px) rotate(' + tilt + 'deg) scale(' + scale + ')' });
      var trailing = tail - distance - tail * Math.max(0, (t - .7) / .3);
      trail.push({ strokeDashoffset: trailing + 'px', opacity: Math.max(0, Math.min(.7, t * 5, (.88 - t) * 5)) });
    }
    play(path, trail);
    var beats = vivid ? 4 : 3;
    ['leftWing', 'rightWing'].forEach(function (id, i) {
      var folded = 'scaleX(' + (i ? .48 : .57) + ') skewY(14deg)';
      play($(id), [
        { transform: folded }, { transform: 'scaleX(1) skewY(0deg)', offset: .42 }, { transform: folded }
      ], { duration: duration * .86 / beats, iterations: beats, easing: ease });
    });
    Array.prototype.forEach.call(flight.querySelectorAll('.flight-stars use'), function (star, i) {
      var fraction = .15 + i * .15;
      var dot = path.getPointAtLength(length * fraction);
      var offset = (i % 2 ? -10 : 8) * size;
      var move = 'translate(' + dot.x + 'px,' + (dot.y + offset) + 'px) ';
      play(star, [
        { transform: move + 'scale(0)', opacity: 0 },
        { transform: move + 'scale(' + (i % 2 ? 1.16 : .82) * size + ')', opacity: 1, offset: .35 },
        { transform: move + 'scale(0)', opacity: 0 }
      ], { delay: duration * (.175 + i * .091), duration: duration * .34, fill: 'both', easing: ease });
    });
    play(run.previous, [
      { opacity: 1 }, { opacity: 1, offset: .69 }, { opacity: 0, offset: .81 }, { opacity: 0 }
    ]);
    play(logo, [
      { opacity: 0, transform: 'scale(.96)' },
      { opacity: 0, transform: 'scale(.96)', offset: .69 },
      { opacity: 1, transform: 'scale(1.04)', offset: .82 },
      { opacity: 1, transform: 'scale(1)' }
    ]);
    play($('butterfly'), positions).onfinish = function () { stopWave(run, true); };
    // 后台标签页可能暂停时间轴。
    run.timer = setTimeout(run.stop, duration + 150);
  }

  function switchStyle(key, origin) {
    stopWave(currentFlight);
    if (state.style === key) return;
    var motion;
    try { motion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)'); }
    catch (e) { return settleTheme(key); }
    var dest = document.querySelector('.brand-logo.' + (key === 'vivid' ? 'logo-pink' : 'logo-blue'));
    var previous = document.querySelector('.brand-logo.' + (key === 'vivid' ? 'logo-blue' : 'logo-pink'));
    if ((motion && motion.matches) || !origin || !dest || !previous || !flight || !path ||
        typeof flight.animate !== 'function' || typeof path.getTotalLength !== 'function' ||
        typeof path.getPointAtLength !== 'function') return settleTheme(key);

    var run = {
      previous: previous,
      animations: [], motion: motion,
      events: ['pointerdown', 'click', 'resize', 'orientationchange', 'scroll', 'pagehide', 'visibilitychange'],
      stop: function () { stopWave(run); }
    };
    currentFlight = run;
    run.previous.setAttribute('aria-hidden', 'true');
    root.setAttribute('data-switching', 'flight');
    applyStyle(key);
    try {
      run.events.forEach(function (name) { window.addEventListener(name, run.stop, true); });
      if (motion && motion.addEventListener) motion.addEventListener('change', run.stop);
      fly(run, origin, dest, key === 'vivid');
    } catch (error) { stopWave(run); }
  }

  function initStyleRadios() {
    var inputs = document.querySelectorAll('input[name="style"]');
    Array.prototype.forEach.call(inputs, function (inp) {
      inp.checked = inp.value === state.style;
      inp.addEventListener('change', function () {
        if (!inp.checked) return;
        LS.set('style', inp.value);
        switchStyle(inp.value, inp.closest('.seg-item'));
      });
    });
    applyStyle(state.style);
  }

  function loadSettings() {
    $('baseUrl').value = LS.get('baseUrl', '').trim() || DEFAULT_BASE_URL;
    $('apiKey').value = LS.get('apiKey', '');
    $('model').value = LS.get('model', 'deepseek-chat');
    $('visionModel').value = LS.get('visionModel', DEFAULT_VISION_MODEL);
    $('fixedVivid').value = LS.get('fixedVivid', '');
    $('fixedDaily').value = LS.get('fixedDaily', '');
    var saved = LS.get('style', 'vivid');
    var migrated = saved;
    if (saved === 'sakura_blue' || saved === 'ssorcon') migrated = 'vivid';
    else if (saved === 'sakura_red') migrated = 'daily';
    if (migrated !== saved) LS.set('style', migrated);
    state.style = VALID_STYLES.indexOf(migrated) !== -1 ? migrated : 'vivid';
    $('count').value = LS.get('count', '5');
    $('count').value = String(readCount());
    $('temperature').value = LS.get('temperature', '0.95');
    $('tempVal').textContent = $('temperature').value;
    updateCountLabel();
    updateApiStatus();
  }

  function updateApiStatus() {
    var model = $('model').value.trim();
    var ready = !!($('apiKey').value.trim() && model);
    var label = $('apiStatusText');
    $('apiStatus').setAttribute('data-state', ready ? 'ok' : 'missing');
    label.querySelector('.pill-model').textContent = ready && model ? model + ' · ' : '';
    label.querySelector('.pill-state').textContent = ready ? '接口已就绪' : '接口未配置';
    $('setupCallout').hidden = ready;
    if (ready && $('initialSetupHint')) $('initialSetupHint').hidden = true;
  }

  function bindSettingsInputs() {
    ['baseUrl', 'apiKey', 'model', 'visionModel', 'fixedVivid', 'fixedDaily'].forEach(function (id) {
      var input = $(id);
      var previousValue = input.value;
      function save() {
        LS.set(id, input.value);
        if (input.value !== previousValue && (id === 'baseUrl' || id === 'apiKey' || id === 'visionModel')) {
          invalidateImageAnalysis();
        }
        previousValue = input.value;
        if (id === 'baseUrl' || id === 'apiKey' || id === 'model') {
          memeFetchFailedAt = null;
          memeSettingsVersion++;
          updateApiStatus();
        }
      }
      input.addEventListener('input', save);
      input.addEventListener('change', save);
    });
    $('count').addEventListener('input', updateCountLabel);
    $('count').addEventListener('change', function () {
      this.value = String(readCount());
      LS.set('count', this.value);
      updateCountLabel();
    });
    $('temperature').addEventListener('input', function () {
      $('tempVal').textContent = this.value;
      LS.set('temperature', this.value);
    });
  }

  // ---- 设置抽屉 ----
  function selectTab(index) {
    activeTab = index;
    var scroll = drawer.querySelector('.drawer-body');
    if (scroll) scroll.scrollTop = 0;
    settingsTabs.forEach(function (entry, i) {
      var selected = i === index;
      entry.tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      entry.tab.tabIndex = selected ? 0 : -1;
      entry.pane.hidden = !selected;
    });
    if (!settingsTabs[1].pane.hidden) renderLibPanel();
    if (workspace && workspace.showCloud && settingsTabs[index].tab === $('tab-cloud')) workspace.showCloud();
  }

  // 自动提示时只放行模块页签。若抽屉会压住页签，就从页签下方开始。
  function fitInitialSettings() {
    if (!initialModules) return;
    var card = drawer.querySelector('.drawer-card');
    var last = initialModules[initialModules.length - 1].getBoundingClientRect();
    card.style.top = last.right > window.innerWidth - card.offsetWidth ? Math.ceil(last.bottom) + 'px' : '';
  }
  function fitSettingsViewport() {
    var view = window.visualViewport;
    if (!view || view.scale !== 1 || drawer.hidden) return;
    drawer.style.top = view.offsetTop + 'px';
    drawer.style.height = view.height + 'px';
  }
  function openSettings(trigger, index, initial) {
    if ($('sheet') && !$('sheet').hidden && window.Workspace) return;
    if ($('initialSetupHint')) $('initialSetupHint').hidden = !initial;
    settingsTrigger = trigger || document.activeElement;
    previousOverflow = document.body.style.overflow;
    drawer.hidden = false;
    fitSettingsViewport();
    document.body.style.overflow = 'hidden';
    if (initial && window.Workspace) {
      var modules = document.querySelectorAll('.modules [data-go]');
      if (modules.length) {
        initialModules = Array.prototype.slice.call(modules);
        $('appWrap').setAttribute('data-initial', '');
        drawer.querySelector('.drawer-card').setAttribute('aria-modal', 'false');
        fitInitialSettings();
        window.addEventListener('resize', fitInitialSettings);
      }
    }
    selectTab(index);
    settingsTabs[index].tab.focus();
  }

  function closeSettings() {
    rememberTab(closedKey, '1');
    drawer.hidden = true;
    if (drawer.style) drawer.style.top = drawer.style.height = '';
    if (workspace && workspace.hideSettings) workspace.hideSettings();
    if (initialModules) {
      initialModules = null;
      window.removeEventListener('resize', fitInitialSettings);
      $('appWrap').removeAttribute('data-initial');
      var card = drawer.querySelector('.drawer-card');
      card.style.top = '';
      card.setAttribute('aria-modal', 'true');
    }
    document.body.style.overflow = previousOverflow;
    if (resumeWorkspace) {
      var resume = resumeWorkspace;
      resumeWorkspace = null;
      resume();
      return;
    }
    var target = settingsTrigger;
    if (!target || target === document.body || (target === $('setupGo') && $('setupCallout').hidden)) {
      target = $('settingsBtn');
    }
    if (target.isConnected === false) target = $('libraryState').querySelector('[data-do="cloud"]') || $('settingsBtn');
    target.focus();
  }

  function handleDrawerKeydown(e) {
    if (drawer.hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeSettings();
      return;
    }
    if (e.key !== 'Tab') return;
    var focusable = Array.prototype.filter.call(drawer.querySelectorAll('button, input, select, [tabindex]'), function (el) {
      return !el.disabled && el.tabIndex >= 0 && el.getClientRects().length;
    });
    if (initialModules) {
      focusable = initialModules.concat(focusable);
      var position = focusable.indexOf(document.activeElement);
      e.preventDefault();
      focusable[(position + focusable.length + (e.shiftKey ? -1 : 1)) % focusable.length].focus();
      return;
    }
    var current = focusable.indexOf(document.activeElement);
    var edge = e.shiftKey ? 0 : focusable.length - 1;
    if (focusable.length && (current === -1 || current === edge)) {
      e.preventDefault();
      focusable[e.shiftKey ? focusable.length - 1 : 0].focus();
    }
  }

  function bindSettingsDrawer() {
    if (window.visualViewport && window.visualViewport.addEventListener) {
      window.visualViewport.addEventListener('resize',fitSettingsViewport);
      window.visualViewport.addEventListener('scroll',fitSettingsViewport);
    }
    $('settingsBtn').addEventListener('click', function () { openSettings(this, activeTab); });
    $('apiStatus').addEventListener('click', function () { openSettings(this, 0); });
    $('setupGo').addEventListener('click', function () { openSettings(this, 0); });
    $('settingsClose').addEventListener('click', closeSettings);
    if ($('setupLater')) $('setupLater').addEventListener('click', closeSettings);
    drawer.querySelector('.drawer-backdrop').addEventListener('click', closeSettings);
    settingsTabs.forEach(function (entry, i) {
      entry.tab.addEventListener('click', function () {
        selectTab(i);
        entry.tab.focus();
      });
      entry.tab.addEventListener('keydown', function (e) {
        if (['ArrowLeft','ArrowRight','Home','End'].indexOf(e.key) < 0) return;
        e.preventDefault();
        var length = settingsTabs.length;
        var next = e.key === 'Home' ? 0 : e.key === 'End' ? length - 1 :
          (i + (e.key === 'ArrowRight' ? 1 : length - 1)) % length;
        selectTab(next);
        settingsTabs[next].tab.focus();
      });
    });
    document.addEventListener('keydown', handleDrawerKeydown);
  }

  function openInitialSetup() {
    var app = $('appWrap');
    function start() {
      var page = readTab(moduleKey);
      if (page === 'library' && workspace) return workspace.openLibrary();
      // 初次进工坊也记下模块，设置尚未关就重载时不会再次自动弹出。
      rememberModule('studio');
      if (page !== 'studio' && readTab(closedKey) !== '1' && !$('apiKey').value.trim()) {
        openSettings($('settingsBtn'), 0, true);
      }
    }
    if (app.style.display !== 'none') return start();
    // auth.js 放行时会清除 appWrap 的内联 display。
    var observer = new MutationObserver(function () {
      if (app.style.display === 'none') return;
      observer.disconnect();
      start();
    });
    observer.observe(app, { attributes: true, attributeFilter: ['style'] });
  }

  // ---- 拼接请求 URL ----
  function buildUrl(baseUrl) {
    var u = ((baseUrl || '').trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');
    if (!u) throw new Error('请在「设置」里填写有效的 Base URL');
    if (/\/chat\/completions$/.test(u)) return u;
    if (/\/v\d+$/.test(u)) return u + '/chat/completions';
    return u + '/v1/chat/completions';
  }

  function shouldUseWebSearch(baseUrl, want) {
    if (!want) return false;
    try { return new URL(buildUrl(baseUrl)).hostname === 'api.deepseek.com'; } catch (e) { return false; }
  }

  function httpStatusHint(status) {
    if (status === 401 || status === 403) return 'API Key 无效或没有权限。';
    if (status === 402) return '账户余额不足。';
    if (status === 404) return '接口地址或模型名不对。';
    if (status === 429) return '请求太频繁或额度已用完，稍后再试。';
    if (status >= 500 && status < 600) return '模型服务暂时不可用，稍后再试。';
    return '';
  }

  // ---- 调用 LLM ----
  function textFromContent(content) {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    return content.map(function (part) {
      if (typeof part === 'string') return part;
      if (!part || typeof part !== 'object') return '';
      if (typeof part.text === 'string') return part.text;
      if (typeof part.content === 'string') return part.content;
      return '';
    }).join('');
  }

  // OpenAI 兼容厂商的正文位置并不完全一致，兼容常见的字符串、内容数组和旧式 text。
  function extractResponseText(data) {
    var choice = data && data.choices && data.choices[0];
    var message = choice && choice.message;
    var text = textFromContent(message && message.content);
    if (!text && choice && typeof choice.text === 'string') text = choice.text;
    if (!text && data && typeof data.output_text === 'string') text = data.output_text;
    if (!text && data && Array.isArray(data.output)) {
      text = data.output.map(function (item) {
        return textFromContent(item && item.content);
      }).join('');
    }
    return typeof text === 'string' ? text.trim() : '';
  }

  function emptyResponseDiagnostic(data) {
    var choice = data && data.choices && data.choices[0];
    var message = choice && choice.message;
    var reasoning = message && (message.reasoning_content || message.reasoning);
    return {
      finishReason: choice && choice.finish_reason ? String(choice.finish_reason) : '',
      hasChoices: !!(data && data.choices && data.choices.length),
      hasReasoning: !!(reasoning && String(reasoning).trim()),
      hasToolCalls: !!(message && message.tool_calls && message.tool_calls.length),
      responseKeys: data && typeof data === 'object' ? Object.keys(data).slice(0, 8) : []
    };
  }

  function makeEmptyResponseError(data) {
    var diagnostic = emptyResponseDiagnostic(data);
    var reason = diagnostic.finishReason ? 'finish_reason=' + diagnostic.finishReason : '接口未提供 finish_reason';
    var err = new Error('模型返回为空（' + reason + '）');
    err.code = 'EMPTY_LLM_RESPONSE';
    err.diagnostic = diagnostic;
    return err;
  }

  function emptyFailureAdvice(firstError, retryError) {
    var a = firstError && firstError.diagnostic ? firstError.diagnostic : {};
    var b = retryError && retryError.diagnostic ? retryError.diagnostic : {};
    var finish = b.finishReason || a.finishReason || '';
    var reason;
    var advice;
    if (finish === 'content_filter') {
      reason = '接口的内容安全过滤拦截了可见正文。';
      advice = '删减可能触发过滤的过往文案或关键词，或改用允许该营销场景的模型。';
    } else if (finish === 'length') {
      reason = '模型在输出最终正文前已达到长度上限。';
      advice = '减少生成条数、缩短过往文案，或换用上下文/输出额度更大的模型。';
    } else if (b.hasToolCalls || a.hasToolCalls) {
      reason = '模型返回了工具调用，而不是普通文本正文。';
      advice = '改用普通聊天模型，并确认接口未强制启用工具调用。';
    } else if (b.hasReasoning || a.hasReasoning) {
      reason = '接口只返回了推理内容，没有返回最终可见正文。';
      advice = '改用非推理型聊天模型，或提高该模型的输出额度后重试。';
    } else if (!b.hasChoices || !a.hasChoices) {
      reason = '接口响应缺少 OpenAI 兼容的 choices 正文结构。';
      advice = '检查 Base URL 是否为 /chat/completions、模型名是否正确，并确认服务商兼容 Chat Completions。';
    } else {
      reason = '接口连续两次返回了成功响应，但都没有可见文本。';
      advice = '先重试；若持续出现，请更换模型，并检查服务商额度、内容过滤记录与接口日志。';
    }
    return '模型连续两次返回为空，自动恢复未成功。\n\n错误原因：' + reason + '\n修改建议：' + advice;
  }

  // 核心：接收显式 max_tokens，供生成流程与 evolve.js 扩库复用同一套 buildUrl/auth/超时
  async function callLLMCore(messages, temperature, maxTokens, options) {
    var tagging = options && options.tagging;
    var apiKey = $('apiKey').value.trim();
    var model = ((options && options.model) || '').trim() || $('model').value.trim();
    if (tagging && (!apiKey || !model)) throw 'config';
    if (!apiKey) throw new Error('请先在「设置」里填写 API Key');
    if (!model) throw new Error('请填写模型名');

    var url;
    try { url = buildUrl($('baseUrl').value); }
    catch (e) { if (tagging) throw 'config'; throw e; }
    var timeoutMs = (options && options.timeoutMs) || 90000;
    var requestBody = { model: model, messages: messages, temperature: temperature, max_tokens: maxTokens, stream: false };
    // DeepSeek V4 默认开启高强度思考；本应用的创作/格式整理/恢复/扩库均为短任务，显式关闭以降低延迟并避免推理耗尽输出额度。
    if (/^deepseek-(?:v4-)?(?:flash|pro)$/i.test(model)) requestBody.thinking = { type: 'disabled' };
    if (!tagging && shouldUseWebSearch(url, options && options.webSearch)) requestBody.tools = [{ type: 'deepseek_web_search' }];

    if (tagging && typeof AbortController !== 'function') throw 'service';
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    try {
      var resp;
      try {
        resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
          body: JSON.stringify(requestBody),
          signal: ctrl.signal
        });
      } catch (e) {
        if (tagging) throw ctrl.signal.aborted || (e && e.name === 'AbortError') ? 'timeout' : 'network';
        if (e && e.name === 'AbortError') throw e;
        throw new Error('网络/跨域错误：' + (e && e.message ? e.message : e) + '\n\n常见原因：\n• 该厂商不支持浏览器跨域(CORS)调用 → 换 DeepSeek/OpenAI 或自建代理\n• Base URL 填错\n• 网络/代理问题');
      }
      // 在工坊拼接响应详情之前分流，异常、失败正文和诊断都不离开这里。
      if (tagging) {
        if (!resp.ok) throw 'http';
        var payload;
        try { payload = await resp.json(); } catch (err) { throw 'parse'; }
        var first = payload && payload.choices && payload.choices[0];
        if ((payload && payload.error) || (first && (first.error || (first.message && first.message.error)))) throw 'service';
        var answer = extractResponseText(payload);
        if (!answer) throw 'empty';
        return answer;
      }
      if (!resp.ok) {
        var detail = '';
        try { detail = JSON.stringify(await resp.json()); } catch (e1) { try { detail = await resp.text(); } catch (e2) {} }
        var hint = httpStatusHint(resp.status);
        throw new Error((hint ? hint + '\n' : '') + 'HTTP ' + resp.status + ' ' + resp.statusText + '\n' + detail);
      }
      var data = await resp.json();
      if (data && data.error && !(data.choices && data.choices.length)) {
        var apiError = data.error;
        throw new Error(typeof apiError === 'string' ? apiError : apiError.message || JSON.stringify(apiError));
      }
      var text = extractResponseText(data);
      if (!text) throw makeEmptyResponseError(data);
      return text;
    } catch (e) {
      if (tagging) {
        if (ctrl.signal.aborted) throw 'timeout';
        throw ['timeout','network','parse','empty','http'].indexOf(e) >= 0 ? e : 'service';
      }
      if (ctrl.signal.aborted || (e && e.name === 'AbortError')) {
        throw new Error('请求超时（' + (timeoutMs / 1000) + 's），模型可能响应过慢或网络异常');
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  // 生成流程专用：按生成数量推导 max_tokens
  async function callLLM(messages, temperature, requestedCount) {
    var count = requestedCount || readCount();
    var maxTokens = Math.min(8000, count * 600 + 200);
    return callLLMCore(messages, temperature, maxTokens);
  }
  // 格式修复只做结构整理：短提示词、低温度、较小输出预算，避免再次跑完整创作链路
  async function callFormatRepair(messages, requestedCount) {
    var count = requestedCount || readCount();
    var maxTokens = Math.min(5000, count * 450 + 200);
    return callLLMCore(messages, 0, maxTokens);
  }
  // 暴露给 evolve.js 做异步扩库（显式 max_tokens，默认 800）
  window.callLLM = function (messages, temperature, maxTokens) {
    return callLLMCore(messages, temperature, maxTokens || 800);
  };

  // ---- 工具 ----
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }

  // ---- 上传美瞳图 ----
  function validateImageFile(file, count, width, height) {
    if (count >= IMAGE_LIMIT) return { ok: false, reason: '最多上传 3 张美瞳图。' };
    if (!file || !(/^image\/(?:jpeg|png|webp|gif)$/i.test(file.type || '') ||
        /\.(?:jpe?g|png|webp|gif)$/i.test(file.name || ''))) {
      return { ok: false, reason: '请选择 JPEG、PNG、WebP 或 GIF 图片。' };
    }
    if (file.size > IMAGE_FILE_LIMIT) return { ok: false, reason: '单张原图不能超过 15 MB。' };
    if ((width || file.width) * (height || file.height) > IMAGE_PIXEL_LIMIT) {
      return { ok: false, reason: '单张图片不能超过 4000 万像素。' };
    }
    return { ok: true };
  }

  function fitSize(w, h, max) {
    var scale = Math.min(1, max / Math.max(w, h));
    return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
  }

  window.ImageTools = { validateImageFile: validateImageFile, fitSize: fitSize };

  function loadImage(url) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.onload = function () { resolve(image); };
      image.onerror = function () { reject(new Error('这张图无法读取，请换一张。')); };
      image.src = url;
    });
  }

  function encodeImage(image, width, height, maxEdge, quality) {
    if (!width || !height) throw new Error('这张图无法读取，请换一张。');
    var size = fitSize(width, height, maxEdge);
    var canvas = document.createElement('canvas');
    canvas.width = size.w;
    canvas.height = size.h;
    try {
      var ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('当前浏览器无法压缩图片。');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size.w, size.h);
      ctx.drawImage(image, 0, 0, size.w, size.h);
      var dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.indexOf('data:image/jpeg;base64,') !== 0) throw new Error('这张图无法压缩，请换一张。');
      return dataUrl;
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  async function compressImageFile(file) {
    var image;
    var objectUrl;
    try {
      if (typeof createImageBitmap === 'function') {
        try { image = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) {}
      }
      if (!image) {
        objectUrl = URL.createObjectURL(file);
        image = await loadImage(objectUrl);
      }
      var width = image.naturalWidth || image.width;
      var height = image.naturalHeight || image.height;
      var validation = validateImageFile(file, 0, width, height);
      if (!validation.ok) throw new Error(validation.reason);
      // Canvas 使用动图的默认帧，未定义默认帧时取第一帧。
      return encodeImage(image, width, height, 1280, 0.85);
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (image && typeof image.close === 'function') image.close();
    }
  }

  function imageBatchSize(images) {
    return images.reduce(function (bytes, image) {
      var base64 = image.dataUrl.slice(image.dataUrl.indexOf(',') + 1);
      var padding = /=+$/.exec(base64);
      return bytes + base64.length * 3 / 4 - (padding ? padding[0].length : 0);
    }, 0);
  }

  async function reduceImageBatch(images) {
    var reduced = [];
    for (var i = 0; i < images.length; i++) {
      var image = await loadImage(images[i].dataUrl);
      reduced.push({
        dataUrl: encodeImage(image, image.naturalWidth, image.naturalHeight, 1024, 0.7),
        name: images[i].name
      });
    }
    return reduced;
  }

  function setImagePlaceholder(message) {
    imagePlaceholder = message;
    if (!imageErrorTimer) $('imageElements').placeholder = message;
  }

  // 在状态行和输入框的占位符里写一句原因，3 秒后收起。isNote 为真时是提醒（警示色），否则是错误（错误色）。
  function reportImageNotice(reason, isNote) {
    var status = $('imageStatus');
    var input = $('imageElements');
    status.textContent = reason;
    status.classList[isNote ? 'add' : 'remove']('is-note');
    if ($('imageStrip').hidden || input.value) status.classList.remove('sr-only');
    input.placeholder = reason;
    clearTimeout(imageErrorTimer);
    imageErrorTimer = setTimeout(function () {
      imageErrorTimer = null;
      input.placeholder = imagePlaceholder;
      status.classList.add('sr-only');
      status.classList.remove('is-note');
    }, 3000);
  }

  function renderThumbs() {
    var box = $('imageThumbs');
    box.innerHTML = '';
    $('imageStrip').hidden = !state.images.length;
    state.images.forEach(function (item, i) {
      var thumb = document.createElement('div');
      thumb.className = 'image-thumb';
      var img = document.createElement('img');
      img.src = item.dataUrl;
      img.alt = '美瞳图 ' + (i + 1);
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'thumb-remove';
      remove.setAttribute('aria-label', '移除第 ' + (i + 1) + ' 张图');
      remove.innerHTML = ICONS.x;
      remove.onclick = function () {
        var restoreFocus = document.activeElement === remove;
        state.images.splice(i, 1);
        invalidateImageAnalysis();
        renderThumbs();
        if (!state.images.length) {
          $('imageElements').value = '';
          $('imageRedo').title = '重新看图';
          setImagePlaceholder(IMAGE_LOADING_PLACEHOLDER);
          imageElementsEdited = false;
        }
        if (restoreFocus) {
          var nextThumb = box.children[Math.min(i, state.images.length - 1)];
          (nextThumb ? nextThumb.querySelector('.thumb-remove') : $('imagePick')).focus();
        }
        $('imageStatus').textContent = '已移除，还剩 ' + state.images.length + ' 张图';
        if (!state.images.length) return;
        if (imageElementsEdited) reportImageNotice('已移除，还剩 ' + state.images.length + ' 张图。图中元素是你手改的，没有重新看图，点右侧按钮可以重新提取', true);
        else analyzeImages();
      };
      thumb.appendChild(img);
      thumb.appendChild(remove);
      box.appendChild(thumb);
    });
  }

  async function processImageFiles(files) {
    var added = [];
    var reason;
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      var validation = validateImageFile(file, state.images.length + added.length);
      if (!validation.ok) {
        reason = validation.reason;
        if (state.images.length + added.length >= IMAGE_LIMIT) break;
        continue;
      }
      try {
        var dataUrl = await compressImageFile(file);
        added.push({ dataUrl: dataUrl, name: file.name });
      } catch (e) {
        reason = e.message;
      }
    }
    if (added.length) {
      var existing = state.images.slice();
      var combined = existing.concat(added);
      if (imageBatchSize(combined) > IMAGE_BATCH_LIMIT) {
        var reduced = await reduceImageBatch(combined);
        // 压缩期间可能移除了已有图片，提交时只保留仍在列的图片。
        combined = reduced.filter(function (item, index) {
          return index >= existing.length || state.images.indexOf(existing[index]) !== -1;
        });
        while (combined.length > state.images.length && imageBatchSize(combined) > IMAGE_BATCH_LIMIT) {
          combined.pop();
          reason = '图片压缩后合计不能超过 1.2 MB，请换一张或减少图片。';
        }
      }
      if (combined.length > state.images.length) {
        state.images = combined;
        invalidateImageAnalysis();
        renderThumbs();
        // 和切风格、移除图片一致：元素框是用户手改的内容时不自动重新看图，想重新提取就点「重新看图」
        if (imageElementsEdited) reportImageNotice('已添加到 ' + state.images.length + ' 张图。图中元素是你手改的，没有重新看图，点右侧按钮可以重新提取', true);
        else analyzeImages();
      }
    }
    if (reason) reportImageNotice(reason);
  }

  function addImageFiles(files) {
    var selected = Array.prototype.slice.call(files || []);
    imageUploadPending++;
    imageUploadQueue = imageUploadQueue.then(function () {
      return processImageFiles(selected);
    }).catch(function (e) {
      reportImageNotice(e.message || '图片处理失败，请换一张。');
    }).then(function () {
      imageUploadPending--;
    });
    return imageUploadQueue;
  }

  // ---- 看图 ----
  function finishImageAnalysis() {
    imageAnalysis = null;
    imageAnalysisPromise = null;
    $('imageStrip').classList.remove('is-loading');
    $('imageRedo').disabled = false;
  }

  function invalidateImageAnalysis() {
    imageAnalysisVersion++;
    if (!imageAnalysis) return;
    var previous = imageAnalysis.placeholder;
    setImagePlaceholder(previous === IMAGE_LOADING_PLACEHOLDER ? IMAGE_EDIT_PLACEHOLDER : previous);
    var status = $('imageStatus');
    if (status.textContent === '正在看图') status.textContent = imageAnalysis.status;
    finishImageAnalysis();
  }

  function readImageElements(raw) {
    var elements = parseImageElements(raw);
    if (elements.length) return elements;
    // 提示词层对合法空结果和格式错误都返回 []。
    var start = raw.indexOf('{');
    var end = raw.lastIndexOf('}');
    var data;
    try { data = JSON.parse(raw.slice(start, end + 1)); } catch (e) {}
    if (data && ['colorWords', 'pattern', 'light', 'vibe'].some(function (key) { return Array.isArray(data[key]); })) {
      return elements;
    }
    throw new Error('看图模型没有返回可识别的元素格式。');
  }

  // 返回的 Promise 在看图结束（成功、失败或过期）后兑现，generate() 用它等待在途的看图
  function analyzeImages() {
    if (!state.images.length) return Promise.resolve();
    imageAnalysisPromise = runImageAnalysis();
    return imageAnalysisPromise;
  }

  async function runImageAnalysis() {
    invalidateImageAnalysis();
    var version = imageAnalysisVersion;
    var dataUrls = state.images.map(function (image) { return image.dataUrl; });
    var style = state.style;
    var model = $('visionModel').value.trim() || DEFAULT_VISION_MODEL;
    var input = $('imageElements');
    var strip = $('imageStrip');
    var redo = $('imageRedo');
    var status = $('imageStatus');
    imageAnalysis = { edited: false, placeholder: imagePlaceholder, status: status.textContent };
    strip.classList.add('is-loading');
    redo.disabled = true;
    redo.title = '重新看图';
    if (!input.value) setImagePlaceholder(IMAGE_LOADING_PLACEHOLDER);
    status.classList.add('sr-only');
    status.textContent = '正在看图';

    try {
      var messages = buildImageAnalysisMessages(dataUrls, style);
      var raw = await callLLMCore(messages, 0.2, 900, { model: model, timeoutMs: 30000 });
      if (version !== imageAnalysisVersion) return;
      var elements = readImageElements(raw);
      var edited = imageAnalysis.edited;
      finishImageAnalysis();
      if (!edited) {
        input.value = elements.join(' ');
        imageElementsEdited = false;
      }
      setImagePlaceholder(elements.length ? IMAGE_EDIT_PLACEHOLDER : IMAGE_MANUAL_PLACEHOLDER);
      status.textContent = '看图完成，得到 ' + elements.length + ' 个元素，可以修改';
    } catch (e) {
      if (version !== imageAnalysisVersion) return;
      finishImageAnalysis();
      setImagePlaceholder('看图失败，点右侧按钮重试（也可以手动填）');
      redo.title = String(e && e.message ? e.message : e).slice(0, 80);
      status.textContent = '看图失败，可以点重新看图，也可以手动填';
    }
  }

  function bindImages() {
    var file = $('imageFile');
    $('imagePick').addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () {
      addImageFiles(this.files);
      this.value = '';
    });
    $('imageRedo').addEventListener('click', analyzeImages);
    $('imageElements').addEventListener('input', function () {
      imageElementsEdited = true;
      if (imageAnalysis) imageAnalysis.edited = true;
    });
    var panel = document.querySelector('.panel-input');
    if (!panel) return;
    var depth = 0;
    function hasFiles(e) {
      return e.dataTransfer && (Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') !== -1 ||
        (e.dataTransfer.files && e.dataTransfer.files.length > 0));
    }
    ['dragenter', 'dragover'].forEach(function (type) {
      panel.addEventListener(type, function (e) {
        if (!hasFiles(e)) return;
        e.preventDefault();
        if (type === 'dragenter') depth++;
        panel.classList.add('is-dropping');
      });
    });
    panel.addEventListener('dragleave', function () {
      depth = Math.max(0, depth - 1);
      if (!depth) panel.classList.remove('is-dropping');
    });
    panel.addEventListener('drop', function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      panel.classList.remove('is-dropping');
      addImageFiles(e.dataTransfer.files);
    });
  }

  // ---- 热梗 ----
  function loadMemeCache() {
    if (memeCache !== undefined) return memeCache;
    memeCache = null;
    try {
      var saved = JSON.parse(LS.get(MEME_CACHE_KEY, 'null'));
      if (saved && typeof saved.fetchedAt === 'number' && isFinite(saved.fetchedAt) && Array.isArray(saved.items)) {
        var items = parseMemes(JSON.stringify(saved.items));
        if (items.length) memeCache = { fetchedAt: saved.fetchedAt, items: items };
      }
    } catch (e) {}
    return memeCache;
  }

  function memeTime(timestamp) {
    var date = new Date(timestamp);
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function isFreshMemeCache(cache) {
    return cache && Date.now() - cache.fetchedAt < MEME_CACHE_TTL;
  }

  function renderMemes(items, message, emptyMessage) {
    var available = items.filter(function (item) { return !memeRemoved[item.meme]; });
    var meta = $('memeMeta');
    var chips = $('memeChips');
    if (meta) meta.textContent = message;
    if (!chips) return available;
    chips.innerHTML = '';
    if (!available.length) {
      var text = emptyMessage || (items.length ? '热梗都移除了，这次生成不会用梗。' : '');
      if (text) chips.innerHTML = '<p class="meme-empty">' + escapeHtml(text) + '</p>';
    }
    available.forEach(function (item) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.setAttribute('aria-label', '移除热梗「' + item.meme + '」');
      chip.innerHTML = '<span>' + escapeHtml(item.meme) + '</span>' + ICONS.x;
      chip.onclick = function () {
        memeRemoved[item.meme] = true;
        renderMemes(items, message, emptyMessage);
      };
      chips.appendChild(chip);
    });
    return available;
  }

  function renderMemeFailure() {
    return renderMemes([], '联网获取失败，这次不加梗。', '可以点右侧按钮重试；这次生成不会用梗。');
  }

  function renderMemeCache(cache) {
    return renderMemes(cache.items, '用的是缓存的热梗（' + memeTime(cache.fetchedAt) + ' 更新）· ' + cache.items.length + ' 个。');
  }

  async function fetchMemes() {
    var settingsVersion = memeSettingsVersion;
    try {
      var raw = await callLLMCore(buildMemeFetchMessages(), 0.3, 1200, { webSearch: true, timeoutMs: 20000 });
      var items = parseMemes(raw);
      if (!items.length) throw new Error('未找到可用热梗');
      memeCache = { fetchedAt: Date.now(), items: items };
      memeRemoved = Object.create(null);
      memeFetchFailedAt = null;
      LS.set(MEME_CACHE_KEY, JSON.stringify(memeCache));
      return memeCache;
    } catch (e) {
      if (settingsVersion === memeSettingsVersion) memeFetchFailedAt = Date.now();
      return null;
    }
  }

  async function ensureMemes(force, onLoading) {
    var baseUrl = $('baseUrl').value;
    var official = shouldUseWebSearch(baseUrl, true);
    var cache = loadMemeCache();
    if (official && !force && !memePending && memeFetchFailedAt !== null &&
        Date.now() - memeFetchFailedAt < MEME_FAILURE_COOLDOWN) {
      return renderMemeFailure();
    }
    if (cache && (!official || (!force && !memePending && isFreshMemeCache(cache)))) {
      return renderMemeCache(cache);
    }
    if (!official) {
      return renderMemes([], '当前接口不支持联网取梗。', '换用 DeepSeek 官方接口后可联网获取热梗；这次生成不会用梗。');
    }

    var refresh = $('memeRefresh');
    var loading = '正在联网搜热梗…';
    if (onLoading) onLoading(loading);
    if (!memePending) {
      if (refresh) refresh.disabled = true;
      renderMemes([], loading);
      memePending = fetchMemes();
    }
    var pending = memePending;
    var fetched = await pending;
    if (memePending === pending) {
      memePending = null;
      if (refresh) refresh.disabled = false;
    }
    if (!shouldUseWebSearch($('baseUrl').value, true)) return ensureMemes(false);
    if (!fetched) return renderMemeFailure();
    return renderMemes(fetched.items, '已联网取到 ' + fetched.items.length + ' 个梗（' + memeTime(fetched.fetchedAt) + '）。');
  }

  function bindMemes() {
    var toggle = $('memeToggle');
    var refresh = $('memeRefresh');
    var row = $('actionRow');
    if (refresh) {
      refresh.disabled = false;
      refresh.onclick = function () { return ensureMemes(true); };
    }
    if (!toggle) return;
    toggle.disabled = false;
    toggle.checked = LS.get('meme', '0') === '1';
    toggle.onchange = function () {
      LS.set('meme', toggle.checked ? '1' : '0');
      clearTimeout(memeHideTimer);
      if (toggle.checked) {
        if (row) {
          row.classList.remove('is-off');
          row.classList.remove('is-hiding');
        }
        return ensureMemes(false);
      }
      if (!row) return;
      row.classList.add('is-hiding');
      memeHideTimer = setTimeout(function () {
        row.classList.remove('is-hiding');
        row.classList.add('is-off');
      }, 150);
    };
    if (toggle.checked) {
      if (row) row.classList.remove('is-off');
      var cache = loadMemeCache();
      if (isFreshMemeCache(cache)) renderMemeCache(cache);
      else renderMemes([], '生成时联网搜热梗。');
    }
  }

  async function selectedMemes(onLoading) {
    var toggle = $('memeToggle');
    if (!toggle || !toggle.checked) return [];
    var items = await ensureMemes(false, onLoading);
    return toggle.checked ? items : [];
  }

  function bindScene() {
    var toggle = $('sceneToggle');
    var row = $('actionRow');
    if (!toggle || !row) return;
    toggle.checked = LS.get('scene', '0') === '1';
    row.classList[toggle.checked ? 'add' : 'remove']('is-scene');
    toggle.onchange = function () {
      LS.set('scene', toggle.checked ? '1' : '0');
      row.classList[toggle.checked ? 'add' : 'remove']('is-scene');
    };
  }

  // ---- 结果卡片 ----
  var factIssue = /未授权(价格|直径|抛型|规格|度数|促销信息|效果声明)：([\s\S]+)$/;
  function describeIssue(issue) {
    var count = /^应输出 (\d+) 条，实际解析到 (\d+) 条$/.exec(issue);
    if (count) {
      var required = '要求 ' + count[1] + ' 条，模型';
      if (Number(count[2]) < Number(count[1])) {
        return required + '只给出了 ' + count[2] + ' 条，少的部分可以再生成一次补上。';
      }
      return required + '给出了 ' + count[2] + ' 条，多出的可以不用。';
    }
    var match = factIssue.exec(issue);
    if (match) {
      var label = match[1];
      if (label === '价格') return match[2] + ' 不是你资料里写的价格，发布前删掉或改成你填的价格。';
      var details = { 规格: '规格（定轴/高光）', 效果声明: '效果声明（实拍、显色等）' };
      return '资料里没有的' + (details[label] || label) + '：' + match[2] + '。发布前请核对，或改成素材里的' + label + '。';
    }
    if (/错误输出了参考占位符/.test(issue)) return '输出里混进了占位符，发布前请删掉。';
    var description = issue.replace(/^第 \d+ 条/, '这条文案');
    if (/^第 \d+ 条与第 \d+ 条标题重复$/.test(issue)) {
      return description + '。发布前改一下，或点「换一条」。';
    }
    return description;
  }

  function describeIssues(copies, facts, expectedCount, validatedIssues) {
    var cards = copies.map(function () { return []; });
    var batch = [], factNotices = copies.map(function () { return []; });
    var issues = validatedIssues || collectIssues(copies, facts, expectedCount);
    issues.forEach(function (issue) {
      var match = /^第 (\d+) 条/.exec(issue);
      var card = match && cards[Number(match[1]) - 1];
      var text = describeIssue(issue);
      (card || batch).push(text);
      if (card && factIssue.test(issue)) factNotices[Number(match[1]) - 1].push(text);
    });
    return { cards: cards, batch: batch, factNotices: factNotices };
  }

  function cardIssueItems(issues) {
    return issues.map(function (issue) {
      return '<li>' + ICONS.alert + '<span>' + escapeHtml(issue) + '</span></li>';
    }).join('');
  }

  function updateCardIssues(card, issues) {
    var list = card.querySelector('.card-issues');
    if (!issues.length) {
      if (list) card.removeChild(list);
      return;
    }
    if (!list) {
      list = document.createElement('ul');
      list.className = 'card-issues';
      card.insertBefore(list, card.querySelector('.card-actions'));
    }
    list.innerHTML = cardIssueItems(issues);
  }

  function renderBatchIssues(box, issues, callout) {
    if (!issues.length) {
      if (callout) box.removeChild(callout);
      return;
    }
    if (!callout) {
      callout = document.createElement('div');
      callout.className = 'callout';
      box.insertBefore(callout, box.firstChild);
    }
    callout.innerHTML = ICONS.alert + '<span>' + escapeHtml(issues.join('；')) + '</span>';
  }

  function renderResults(copies, notices, replacement) {
    var box = $('results');
    var resultStyle = state.resultStyle;
    var hasIssues = notices.batch.length || notices.cards.some(function (issues) { return issues.length > 0; });
    $('resultsCount').textContent = copies.length || hasIssues ? copies.length + ' 条' + (hasIssues ? ' · 有提示' : '') : '';
    $('copyAllBtn').disabled = !copies.length;
    if (!replacement) {
      box.innerHTML = copies.length ? '' : '<div class="status">未能解析出文案，请检查模型输出或重试。</div>';
    }
    renderBatchIssues(box, notices.batch, replacement && box.querySelector('.callout'));
    var existingCards = replacement && box.querySelectorAll('.copy-card');
    copies.forEach(function (c, i) {
      var issues = notices.cards[i];
      if (replacement && i !== replacement.index) {
        existingCards[i].factNotices = notices.factNotices[i];
        updateCardIssues(existingCards[i], issues);
        return;
      }
      var card = document.createElement('article');
      card.className = 'copy-card';
      var number = (i < 9 ? '0' : '') + (i + 1);
      var linesHtml = c.lines.map(function (line) { return '<p>' + escapeHtml(line) + '</p>'; }).join('');
      var issuesHtml = issues.length ? '<ul class="card-issues">' + cardIssueItems(issues) + '</ul>' : '';
      card.innerHTML = '<div class="card-head"><span class="card-no">' + number + '</span>' +
        '<h3 class="card-title">' + escapeHtml(c.title) + '</h3></div>' +
        '<div class="card-lines">' + linesHtml + '</div>' + issuesHtml +
        '<div class="card-actions">' +
        '<button type="button" data-action="copy" class="act act-solid">' + ICONS.copy + '<span>复制</span></button>' +
        '<button type="button" data-action="redo" class="act act-ghost" title="只重新生成这一条，其余不动">' +
        ICONS.redo + '<span>换一条</span></button>' +
        '<button type="button" data-action="reduce" class="act act-ghost" title="降低这条文案所用词句的出现频率，累计两次才拉黑">' +
        ICONS.down + '<span>少来点</span></button></div>';
      card.querySelector('[data-action="copy"]').onclick = function () { copyOne(c, this, resultStyle); };
      card.querySelector('[data-action="redo"]').onclick = function () { return regenerate(i, card, this); };
      card.querySelector('[data-action="reduce"]').onclick = function () { reduceCard(c, this); };
      card.factNotices = notices.factNotices[i];
      if (workspace) workspace.bindCard(card, c, resultStyle);
      if (replacement) box.replaceChild(card, replacement.card);
      else box.appendChild(card);
    });
  }

  function reduceCard(c, btn) {
    btn.disabled = true;
    btn.querySelector('span').textContent = '下次少见';
    if (window.EVOLVE && window.EVOLVE.banCard) {
      try { window.EVOLVE.banCard(toText(c)); } catch (e) {}
    }
    if (!drawer.hidden && activeTab === 1) renderLibPanel();
  }

  function toText(c) {
    // 复制为纯文本：去掉 # 和 > 标记，标题与正文之间空一行
    return c.title + '\n\n' + (c.lines || []).join('\n');
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.focus(); ta.select();
      return !!(document.execCommand && document.execCommand('copy'));
    } catch (e) { return false; }
    finally { if (ta && ta.parentNode) ta.parentNode.removeChild(ta); }
  }
  function flash(btn, ok, label) {
    var text = btn.querySelector('span');
    clearTimeout(btn.flashTimer);
    text.textContent = ok ? '已复制' : '复制失败';
    btn.flashTimer = setTimeout(function () { text.textContent = label; }, 1200);
  }
  async function copyOne(c, btn, style) {
    var text = toText(c);
    var ok = await copyText(text);
    flash(btn, ok, '复制');
    // 复制成功后归因本轮暴露的词项。
    if (ok && window.EVOLVE && window.EVOLVE.recordCopy) {
      try { window.EVOLVE.recordCopy(text, style); } catch (e) {}
    }
  }
  async function copyAll(copies) {
    if (!copies.length) return;
    var style = state.resultStyle;
    var text = copies.map(toText).join('\n\n');
    var ok = await copyText(text);
    flash($('copyAllBtn'), ok, '复制全部');
    if (ok && window.EVOLVE && window.EVOLVE.recordCopy) {
      try { window.EVOLVE.recordCopy(text, style); } catch (e) {}
    }
  }

  // ---- 词库状态面板 ----
  function tierBadge(tier, banned) {
    if (banned) return '<span class="tier tier-ban">已拉黑</span>';
    if (tier === 'seed') return '<span class="tier tier-seed">种子</span>';
    if (tier === 'active') return '<span class="tier tier-active">转正</span>';
    if (tier === 'candidate') return '<span class="tier tier-cand">AI新增</span>';
    return escapeHtml(tier || '');
  }
  function renderLibPanel() {
    if (!window.EVOLVE || !window.EVOLVE.inspect) return;
    var data;
    try { data = window.EVOLVE.inspect(); } catch (e) { return; }
    var onlyCand = $('libOnlyCand') && $('libOnlyCand').checked;
    var totalItems = 0, totalCand = 0, totalActive = 0, totalSeed = 0;
    data.categories.forEach(function (c) {
      totalItems += c.total; totalCand += c.candidate; totalActive += c.active; totalSeed += c.seed;
    });
    $('libEpoch').textContent = '第 ' + data.epoch + ' 轮';
    $('libTotal').textContent = '共 ' + totalItems + ' 条';
    $('libCand').textContent = 'AI 新增 ' + totalCand + ' · 转正 ' + totalActive + ' · 种子 ' + totalSeed;
    $('libBan').textContent = '黑名单 ' + data.blacklist.length;

    var sel = $('libCat');
    var selected = sel.value;
    var cat = data.categories[0];
    sel.innerHTML = '';
    data.categories.forEach(function (category) {
      var option = document.createElement('option');
      option.value = category.catKey;
      option.textContent = category.catKey + ' (' + category.total + ')';
      sel.appendChild(option);
      if (category.catKey === selected) cat = category;
    });
    if (cat) sel.value = cat.catKey;
    var rows = cat ? cat.items : [];
    if (onlyCand) rows = rows.filter(function (x) { return x.tier === 'candidate' || x.banned; });

    var html = '<table class="lib-table"><thead><tr><th scope="col">词句</th><th scope="col">状态</th>' +
      '<th scope="col">出现</th><th scope="col">被复制</th><th scope="col">被踩</th><th scope="col">权重</th>' +
      '<th scope="col"><span class="sr-only">操作</span></th></tr></thead><tbody>';
    if (!rows.length) {
      html += '<tr><td colspan="7" class="lib-empty">（无）</td></tr>';
    } else {
      rows.forEach(function (it) {
        var esc = escapeHtml(it.sig || '');
        html += '<tr>' +
          '<td class="lib-word">' + esc + '</td>' +
          '<td>' + tierBadge(it.tier, it.banned) + '</td>' +
          '<td class="num">' + it.shown + '</td>' +
          '<td class="num">' + it.copy + '</td>' +
          '<td class="num">' + (it.dislike || 0) + '</td>' +
          '<td class="num">' + it.weight + '</td>' +
          '<td><button type="button" class="lib-del" data-sig="' + esc + '">删除</button></td>' +
          '</tr>';
      });
    }
    html += '</tbody></table>';
    $('libTable').innerHTML = html;
    Array.prototype.forEach.call($('libTable').querySelectorAll('.lib-del'), function (btn) {
      btn.onclick = function () {
        if (window.EVOLVE && window.EVOLVE.removeItem) { try { window.EVOLVE.removeItem(cat.catKey, btn.dataset.sig); } catch (e) {} }
        renderLibPanel();
      };
    });

    $('libBanCount').textContent = data.blacklist.length;
    var banHtml = '';
    if (!data.blacklist.length) {
      banHtml = '<span class="lib-empty">还没有拉黑的词句</span>';
    } else {
      data.blacklist.forEach(function (sig) {
        var esc = escapeHtml(sig);
        banHtml += '<span class="lib-ban-item">' + esc + ' <button type="button" class="lib-unban" data-sig="' + esc + '">解封</button></span>';
      });
    }
    $('libBanList').innerHTML = banHtml;
    Array.prototype.forEach.call($('libBanList').querySelectorAll('.lib-unban'), function (btn) {
      btn.onclick = function () {
        if (window.EVOLVE && window.EVOLVE.unban) { try { window.EVOLVE.unban(btn.dataset.sig); } catch (e) {} }
        renderLibPanel();
      };
    });
  }

  // ---- 主流程 ----
  function collectIssues(copies, facts, count) {
    return validateCopies ? validateCopies(copies, facts, count) : [];
  }

  function formatIssues(issues) {
    return classifyIssues ? classifyIssues(issues).format : issues;
  }

  function setRedoDisabled(disabled) {
    Array.prototype.forEach.call($('results').querySelectorAll('[data-action="redo"]'), function (button) {
      button.disabled = disabled;
    });
  }

  async function regenerate(index, card, btn) {
    var genBtn = $('genBtn');
    if (genBtn.disabled) return;
    var copies = window._lastCopies;
    var previousError = card.querySelector('.error');
    if (previousError) card.removeChild(previousError);
    var label = btn.querySelector('span');
    genBtn.disabled = true;
    setRedoDisabled(true);
    btn.disabled = true;
    label.textContent = '生成中…';

    try {
      var temperature = Math.min(readTemperature(), 0.9);
      var memes = await selectedMemes();
      var opts = {
        style: state.resultStyle,
        pastCopies: state.resultInputs.pastCopies,
        keywords: state.resultInputs.keywords,
        fixedFacts: state.resultInputs.fixedFacts,
        imageElements: state.resultInputs.imageElements,
        scene: state.resultInputs.scene,
        sceneOffset: state.resultInputs.sceneOffset,
        index: index,
        others: copies.filter(function (copy, i) { return i !== index; }),
        replaced: copies[index]
      };
      if (memes.length) opts.memes = memes;
      var built = buildRegenerateMessages(opts);
      var raw = await callLLM(built.messages, temperature, 1);
      var replacements = parseCopies(raw);
      var issues = formatIssues(collectIssues(replacements, built.facts, 1));
      if (issues.length && buildFormatRepairMessages) {
        raw = await callFormatRepair(buildFormatRepairMessages(raw, issues, 1), 1);
        replacements = parseCopies(raw);
        issues = formatIssues(collectIssues(replacements, built.facts, 1));
      }
      if (issues.length || !replacements.length) throw new Error('没有得到格式合格的文案，请重试。');
      var next = copies.slice();
      next[index] = replacements[0];
      renderResults(next, describeIssues(next, built.facts, state.resultInputs.count), { index: index, card: card });
      window._lastCopies = next;
    } catch (e) {
      var error = document.createElement('div');
      error.className = 'error';
      error.textContent = '换一条没成功：' + (e && e.message ? e.message : String(e));
      card.appendChild(error);
    } finally {
      label.textContent = '换一条';
      btn.disabled = false;
      setRedoDisabled(false);
      genBtn.disabled = false;
    }
  }

  function showSetupError(field, message) {
    $('resultsCount').textContent = '';
    $('copyAllBtn').disabled = true;
    window._lastCopies = [];
    $('results').innerHTML = '<div class="error">' + message +
      '<button type="button" class="link-btn" id="errSetupGo">去配置</button></div>';
    var go = $('errSetupGo');
    if (go) {
      go.onclick = function () {
        openSettings(this, 0);
        $(field).focus();
      };
    }
  }

  async function generate() {
    var btn = $('genBtn');
    if (btn.disabled) return;
    if (!$('apiKey').value.trim()) {
      showSetupError('apiKey', '还没填 API Key。');
      return;
    }
    if (!$('model').value.trim()) {
      showSetupError('model', '还没填模型名。');
      return;
    }
    var box = $('results');
    btn.disabled = true;
    state.generating = true;
    updateCountLabel();
    $('copyAllBtn').disabled = true;
    $('resultsCount').textContent = '';
    window._lastCopies = [];
    box.innerHTML = '<div class="status"><span class="spin" aria-hidden="true"></span><span>正在生成，请稍候…</span></div>';
    var spinner = box.querySelector('.spin');
    var status = box.querySelector('.status span:last-child');
    var longWait = false;
    var waitTimer;
    var stopSpinTimer;
    try {
      var count = readCount();
      var temperature = readTemperature();
      var memes = await selectedMemes(function (message) { status.textContent = message; });
      // 图片还在压缩、或看图结果还没回来时先等一下：看图请求最长 30 秒，失败也照常生成
      for (var uploadRound = 0; imageUploadPending && uploadRound < 5; uploadRound++) await imageUploadQueue;
      for (var imageRound = 0; imageAnalysisPromise && imageRound < 5; imageRound++) {
        var pendingImages = imageAnalysisPromise;
        status.textContent = '正在看图，看完就开始生成…';
        await pendingImages;
      }
      var style = state.style;
      var sceneToggle = $('sceneToggle');
      var opts = {
        style: style, count: count, intensity: 'mid',
        pastCopies: $('pastCopies').value, keywords: $('keywords').value,
        fixedFacts: $(style === 'daily' ? 'fixedDaily' : 'fixedVivid').value,
        imageElements: $('imageElements').value.trim(),
        scene: !!(sceneToggle && sceneToggle.checked)
      };
      if (memes.length) opts.memes = memes;
      status.textContent = '正在生成，请稍候…';
      waitTimer = setTimeout(function () {
        longWait = true;
        status.textContent = '仍在生成，最长等待 90 秒…';
      }, 45000);
      stopSpinTimer = setTimeout(function () {
        spinner.classList.add('is-stopped');
        status.textContent = '耗时较久，可以继续等待或刷新页面';
      }, 60000);
      if (window.EVOLVE && window.EVOLVE.bumpEpoch) { try { window.EVOLVE.bumpEpoch(); } catch (e) {} }
      var built = buildPrompt(opts);
      var raw;
      try {
        raw = await callLLM(built.messages, temperature, count);
      } catch (firstError) {
        if (!firstError || firstError.code !== 'EMPTY_LLM_RESPONSE' || !buildEmptyRecoveryMessages) throw firstError;
        if (!longWait) status.textContent = '首次未收到正文，正在进行一次恢复审查…';
        var recoveryMessages = buildEmptyRecoveryMessages(built.messages, count, firstError.diagnostic);
        try {
          raw = await callLLM(recoveryMessages, Math.min(temperature, 0.4), count);
        } catch (retryError) {
          if (retryError && retryError.code === 'EMPTY_LLM_RESPONSE') {
            throw new Error(emptyFailureAdvice(firstError, retryError));
          }
          throw retryError;
        }
      }
      var copies = parseCopies(raw);
      var issues = collectIssues(copies, built.facts, count);
      var defects = formatIssues(issues);
      if (defects.length && buildFormatRepairMessages) {
        if (!longWait) status.textContent = '文案已生成，正在整理输出格式…';
        var repairMessages = buildFormatRepairMessages(raw, defects, count);
        raw = await callFormatRepair(repairMessages, count);
        copies = parseCopies(raw);
        issues = collectIssues(copies, built.facts, count);
      }
      state.resultStyle = style;
      state.resultInputs = {
        pastCopies: opts.pastCopies, keywords: opts.keywords, count: count,
        fixedFacts: opts.fixedFacts, imageElements: opts.imageElements,
        scene: opts.scene, sceneOffset: built.sceneOffset
      };
      renderResults(copies, describeIssues(copies, built.facts, count, issues));
      window._lastCopies = copies;
      // 先让结果完成渲染，再异步扩库；不占用主生成与格式修复阶段的模型并发
      setTimeout(function () {
        if (window.EVOLVE && window.EVOLVE.expand) { try { window.EVOLVE.expand(style); } catch (e) {} }
      }, 0);
    } catch (e) {
      box.innerHTML = '<div class="error">' + escapeHtml(e && e.message ? e.message : String(e)) + '</div>';
    } finally {
      clearTimeout(waitTimer);
      clearTimeout(stopSpinTimer);
      btn.disabled = false;
      state.generating = false;
      updateCountLabel();
    }
  }

  function bindLibPanel() {
    $('libRefresh').onclick = renderLibPanel;
    $('libReset').onclick = function () {
      if (confirm('确定重置词库？会清空所有学习到的权重/候选/黑名单，从原始词表重新种子。')) {
        if (window.EVOLVE && window.EVOLVE.reset) { try { window.EVOLVE.reset(); } catch (e) {} }
        $('libCat').innerHTML = '';
        renderLibPanel();
      }
    };
    $('libCat').onchange = renderLibPanel;
    $('libOnlyCand').onchange = renderLibPanel;
  }

  // ---- 绑定 + 初始化 ----
  function bindAndInit() {
    $('genBtn').onclick = generate;
    $('copyAllBtn').onclick = function () { return copyAll(window._lastCopies || []); };
    var resultsCount = $('resultsCount');
    if (resultsCount) resultsCount.textContent = '';
    try { loadSettings(); } catch (e) { console.error('[app.js] loadSettings 失败：', e); }
    try { initStyleRadios(); } catch (e) { console.error('[app.js] initStyleRadios 失败：', e); }
    bindSettingsInputs();
    bindLibPanel();
    bindSettingsDrawer();
    bindMemes();
    bindScene();
    bindImages();
    if (window.Workspace && window.Workspace.mount) {
      workspace = window.Workspace.mount({
        icons: ICONS, copy: copyText,
        rememberModule: rememberModule,
        marks: {
          read: function () { return localStorage.getItem('ssorcon.marks'); },
          write: function (raw) {
            if (raw == null) localStorage.removeItem('ssorcon.marks');
            else localStorage.setItem('ssorcon.marks', raw);
          }
        },
        cloud: {
          read: function () { return localStorage.getItem('ssorcon.cos.config'); },
          write: function (raw) {
            if (raw == null) localStorage.removeItem('ssorcon.cos.config');
            else localStorage.setItem('ssorcon.cos.config',raw);
          },
          open: function (trigger) { openSettings(trigger,2); },
          close: closeSettings,
          detach: function () { resumeWorkspace = null; previousOverflow = ''; }
        },
        dismissSetup: function (button) {
          if (!initialModules || initialModules.indexOf(button) < 0) return;
          settingsTrigger = button;
          closeSettings();
        },
        configure: function (resume) {
          resumeWorkspace = resume;
          openSettings($('settingsBtn'), 0);
        },
        tag: function (messages, photo) {
          var options = { tagging: true, timeoutMs: 30000 };
          if (photo) options.model = $('visionModel').value.trim() || DEFAULT_VISION_MODEL;
          return callLLMCore(messages, 0.2, 900, options);
        }
      });
    }
    openInitialSetup();
  }
  bindAndInit();
})();

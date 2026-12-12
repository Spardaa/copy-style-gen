(function () {
  'use strict';
  var W = window.Workspace, C = W.catalog, V = W.views, btn = V.btn;
  function $(id) { return document.getElementById(id); }
  function each(nodes, fn) { Array.prototype.forEach.call(nodes, fn); }
  function toggle(ids, id) {
    if (ids.indexOf(id) < 0) ids.push(id);
    else ids.splice(ids.indexOf(id), 1);
  }
  W.mount = function (api) {
    var sheet = $('sheet'), body = $('sheetBody'), foot = $('sheetFoot'), library = $('library');
    var icons = { copy: api.icons.copy, x: api.icons.x, plus: api.icons.x.replace('class="icon"', 'class="icon plus"'),
      pen: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/></svg>' };
    var sync = W.sync.client(W.sync.memory()), data, ready = false, readTicket = 0, updated;
    var tab = 'all', filters = [], filterDraft, chosen = {}, mode = '', trigger, overflow, timer, renderTimer;
    var editor, submission, pending = [], readMessage, saveTicket = 0, copyTicket = 0;
    var manageButton = library.querySelector('[data-do="manage"]');
    $('sheetClose').innerHTML = icons.x;
    $('storeBtn').insertAdjacentHTML('afterbegin', icons.plus);
    $('findBtn').insertAdjacentHTML('afterbegin', $('imagePick').querySelector('svg').outerHTML);
    function note(text) {
      clearTimeout(timer);
      $('notice').textContent = text;
      $('notice').hidden = false;
      timer = setTimeout(function () { $('notice').hidden = true; }, 2400);
    }
    function focus(target) {
      if (!target || !target.getClientRects().length) return;
      try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
    }
    function refocus(el) {
      if (!el || !el.dataset || !el.dataset.do) return;
      var replacement = document.querySelector('[data-do="' + el.dataset.do + '"][data-id="' + (el.dataset.id || '') + '"]');
      focus(replacement || (el.getClientRects().length ? el : $('storeBtn')));
    }
    // 移动键盘可能只缩小可视区域，固定操作栏需跟随可视区域。
    function fitSheet() {
      var view = window.visualViewport;
      if (!view || !mode || view.scale !== 1) return;
      sheet.style.top = view.offsetTop + 'px';
      sheet.style.height = view.height + 'px';
    }
    function show(name, title, html, actions) {
      copyTicket++;
      if (!mode) {
        trigger = document.activeElement;
        overflow = document.body.style.overflow;
      }
      if (mode === 'peek') $('previewDock').appendChild($('composition'));
      mode = name;
      $('notice').hidden = true;
      $('sheetTitle').textContent = title;
      body.innerHTML = html;
      foot.innerHTML = actions || '';
      sheet.hidden = false;
      fitSheet();
      document.body.style.overflow = 'hidden';
      $('appWrap').setAttribute('inert', '');
      $('sheetTitle').focus();
      body.scrollTop = 0;
    }
    function close() {
      copyTicket++;
      if (mode === 'peek') $('previewDock').appendChild($('composition'));
      if (editor) editor.dispose();
      editor = null;
      filterDraft = null;
      unlock();
      mode = '';
      sheet.hidden = true;
      sheet.style.top = sheet.style.height = '';
      body.innerHTML = foot.innerHTML = '';
      document.body.style.overflow = overflow;
      $('appWrap').removeAttribute('inert');
      if (trigger && trigger.getClientRects().length && !trigger.disabled) focus(trigger);
      else if (trigger && trigger.dataset && trigger.dataset.do) refocus(trigger);
      else focus($('storeBtn'));
    }
    async function copy(text) {
      var ticket = ++copyTicket, ok;
      try { ok = await api.copy(text); } catch (e) { ok = false; }
      if (ticket !== copyTicket || !$('settingsModal').hidden) return;
      if (ok) return note('已复制');
      if (!mode) show('copy', '手动复制', '', btn('close', '完成', 'cta'));
      if (!$('manualCopy')) body.insertAdjacentHTML('afterbegin',
        '<label class="field-label" for="manualCopy">请选中文字手动复制</label><textarea id="manualCopy" class="control" rows="5" readonly></textarea>');
      $('manualCopy').hidden = false;
      body.querySelector('label[for="manualCopy"]').hidden = false;
      $('manualCopy').value = text;
      $('manualCopy').focus();
      $('manualCopy').select();
    }

    function drawList() {
      clearTimeout(renderTimer);
      var list = $('listing'), matches = C.filtered(data, filters), at = 0;
      var rows = matches.filter(function (a) { return tab === 'all' || tab === a.kind; });
      $('total').textContent = data.items.length + ' 条';
      $('browseTools').innerHTML = V.tools(data, tab, filters, matches);
      if (!rows.length) {
        var blank = !data.items.length && !filters.length && tab === 'all';
        list.innerHTML = blank ? (ready ? '<div class="empty"><p class="empty-title">还没有存入素材</p>' +
          btn('add', '存入第一条') + '</div>' : '') : '<div class="empty"><p class="empty-title">这里还没有匹配的素材</p>' +
          btn('reset', '查看全部') + '</div>';
        return;
      }
      list.innerHTML = '<div class="tile-grid"></div>';
      function batch() {
        var group = rows.slice(at, at + 48);
        list.firstChild.insertAdjacentHTML('beforeend', group.map(function (a) { return V.tile(data, a, chosen, icons); }).join(''));
        at += group.length;
        if (at < rows.length) renderTimer = setTimeout(batch, 16);
      }
      batch();
    }
    function drawMix() {
      if (mode === 'peek' && $('manualCopy')) {
        copyTicket++;
        $('manualCopy').hidden = true;
        body.querySelector('label[for="manualCopy"]').hidden = true;
      }
      var view = V.preview(data, chosen, icons);
      $('composition').innerHTML = view.content;
      $('bar').innerHTML = view.bar;
      if (mode === 'peek') foot.innerHTML = view.foot;
      each($('listing').querySelectorAll('[data-do="choose"]'), function (b) {
        var picked = chosen.title === b.dataset.id || chosen.body === b.dataset.id;
        if (picked === (b.getAttribute('aria-pressed') === 'true')) return;
        b.setAttribute('aria-pressed', String(picked));
        b.setAttribute('aria-label', (picked ? '移出组合' : '加入组合') + ' ' + C.byId(data.items, b.dataset.id).text);
        b.innerHTML = picked ? '已加入' : icons.plus + '加入';
        b.closest('.tile').classList.toggle('selected', picked);
      });
    }
    function choose(a) {
      if (chosen[a.kind] === a.id) delete chosen[a.kind];
      else chosen[a.kind] = a.id;
      drawMix();
    }
    function status(message) {
      if (message) readMessage = message;
      $('storeBtn').disabled = !ready;
      manageButton.disabled = !ready;
      $('addDimension').disabled = !ready;
      $('libraryState').innerHTML = '本页暂存，刷新即清空 · ' + readMessage + (updated ? ' · 上次更新 ' + updated : '') +
        btn('refresh', '刷新', 'mini-action') + pending.map(function (task, i) {
          var number = pending.length > 1 ? ' ' + (i + 1) : '';
          return btn('resume', task.title + number + '待确认，继续核对', 'mini-action', task.op.operationId);
        }).join('');
    }
    function paint() {
      data = sync.current();
      filters = C.migrate(data, filters);
      Object.keys(chosen).forEach(function (k) { if (!C.byId(data.items, chosen[k])) delete chosen[k]; });
      if (editor && !submission) editor.reconcile();
      updated = new Date().toLocaleTimeString();
      drawList();
      drawMix();
    }
    async function refresh() {
      if (library.hidden || submission) return;
      var ticket = ++readTicket;
      ready = false;
      status('读取中…');
      if (!data) $('listing').textContent = '';
      var result = await sync.read();
      if (ticket !== readTicket) return;
      ready = result.state === 'ready';
      if (sync.current() && (sync.current() !== data || (ready && !data.items.length))) paint();
      else if (ready) updated = new Date().toLocaleTimeString();
      else if (data && !data.items.length) $('listing').textContent = '';
      var messages = { ready: '可用', disconnected: '未连接，请重新读取', failed: '读取失败，请重试',
        readonly: result.error === 'random' ? '只读，请使用支持安全随机编号的浏览器' : '只读，请检查目录版本' };
      status(messages[result.state] || '读取中断，请刷新');
    }
    function go(page) {
      if (mode || !$('settingsModal').hidden || $('appWrap').style.display === 'none') return;
      copyTicket++;
      $('notice').hidden = true;
      $('studio').hidden = page !== 'studio';
      library.hidden = page !== 'library';
      document.body.setAttribute('data-page', page);
      each(document.querySelectorAll('.modules [data-go]'), function (b) { b.setAttribute('aria-selected', String(b.dataset.go === page)); });
      document.title = 'Ssorcon 工作台 · ' + (library.hidden ? '文案工坊' : '创作积累库');
      (document.scrollingElement || document.documentElement || document.body).scrollTop = 0;
      if (!library.hidden) refresh();
    }

    function openEditor(act, item) {
      if (act !== 'detail' && !ready) return;
      if (act === 'detail') {
        for (var i = 0; i < pending.length; i++) {
          if (pending[i].op.itemIds.indexOf(item.id) >= 0) return resume(pending[i].op.operationId);
        }
      }
      editor = W.createEditor(api, {
        sync: sync, icons: icons, show: show, close: close, submit: submit, note: note, focus: focus,
        choose: choose, toggle: toggle, fitSheet: fitSheet,
        data: function () { return data; },
        ready: function () { return ready; },
        chosen: function (a) { return chosen[a.kind] === a.id; },
        active: function (session) { return editor === session && !submission; }
      });
      if (act === 'add') editor.add(tab === 'body' ? 'body' : 'title');
      if (act === 'detail') editor.detail(item);
      if (act === 'manage') editor.manage();
      if (act === 'addDimension') editor.addDimension();
    }

    // 先离开仅解除抽屉占用。原控件、编辑基线和已提交的内容都跟着原操作暂存在本页。
    function leave() {
      pending.push({ op: submission.op, done: submission.done, editor: editor, mode: mode,
        title: $('sheetTitle').textContent, nodes: Array.prototype.slice.call(body.childNodes), scroll: body.scrollTop });
      editor = null;
      status();
      close();
    }
    function resume(id) {
      for (var i = 0; i < pending.length; i++) {
        if (pending[i].op.operationId !== id) continue;
        var task = pending.splice(i, 1)[0];
        editor = task.editor;
        submission = { op: task.op, done: task.done };
        show(task.mode, task.title, '');
        task.nodes.forEach(function (n) { body.appendChild(n); });
        body.scrollTop = task.scroll;
        body.setAttribute('inert', '');
        status();
        showResult(task.op.result);
        return;
      }
    }
    function unlock() {
      saveTicket++;
      submission = null;
      body.removeAttribute('inert');
    }
    function showResult(result) {
      if (result.state === 'conflict') {
        ready = true;
        paint();
        status('可用');
        foot.innerHTML = V.diffText(result.differences) + btn('remote', '用最新版') + btn('redo', '按新版重做', 'cta');
      } else if (result.state === 'uncertain') {
        foot.innerHTML = '<span role="status">' + (submission.op.cancelRequested ? '取消待确认' : '待确认') +
          '</span>' + btn('check', '重新核对') + btn('later', '先离开') +
          (result.next.indexOf('retry') >= 0 ? btn('retry', '按原编号重试', 'cta') : '');
      } else {
        foot.innerHTML = '<span role="status">' + (result.state === 'readonly' ? '只读，请刷新' :
          result.state === 'paused' ? '已暂停' : '保存失败') + '</span>' + btn('remote', '取消') +
          (result.next.indexOf('retry') >= 0 ? btn('retry', '重试', 'cta') : '');
      }
      focus(foot.querySelector('button'));
    }
    async function settle(promise) {
      var current = submission, ticket = ++saveTicket;
      body.setAttribute('inert', '');
      foot.innerHTML = '<span role="status">登记中…</span>' + btn('cancelOp', '取消');
      focus(foot.querySelector('button'));
      var result = await promise;
      if (ticket !== saveTicket || current !== submission || result !== current.op.result) return;
      if (result.state === 'cancelled') {
        close();
        note('已取消');
      } else if (result.state === 'saved') {
        if (mode === 'add') { tab = 'all'; filters = []; }
        ready = true;
        paint();
        status('可用');
        unlock();
        current.done();
        var change = current.op.change;
        if (change.create && change.type === 'dim') note('已添加维度，点「添加值」继续');
        else if (change.create && change.type === 'tag') note('已添加值，可用于录入和筛选');
        else note('本页暂存');
      } else showResult(result);
    }
    function submit(op, change, done) {
      if (!ready || submission) return note('请等待读取完成或刷新后重试');
      submission = { op: op, done: done || close };
      settle(sync.save(op, change));
    }
    function saveAction(act) {
      var op = submission.op, state = op.result.state;
      if (act === 'close') {
        if (state === 'uncertain') return leave();
        if (state !== 'registering') return close();
        act = 'cancelOp';
      }
      if (act === 'later' && state === 'uncertain') return leave();
      if (act === 'cancelOp' && state === 'registering') return settle(Promise.resolve(sync.cancel(op)));
      if (act === 'remote' && state !== 'uncertain' && state !== 'registering') return close();
      if (op.result.next.indexOf(act) < 0) return;
      if (act === 'retry') settle(sync.retry(op));
      if (act === 'check') settle(sync.check(op));
      if (act === 'redo') { unlock(); editor.redo(); }
    }

    function handle(e) {
      if ($('appWrap').style.display === 'none' || library.hidden) return;
      var b = e.target.closest('[data-do]');
      if (!b || b.disabled || !$('settingsModal').hidden || (mode && !sheet.contains(b))) return;
      var act = b.dataset.do, id = b.dataset.id, a = data && C.byId(data.items, id);
      if (submission) return saveAction(act);
      if (!mode && ['add','detail','filter','manage','addDimension','peek','copyItem','copyMix','resume'].indexOf(act) >= 0) focus(b);
      if (act === 'close') return close();
      if (act === 'copyItem') return copy(a.text);
      if (editor) return editor.handle(act, id, b);
      switch (act) {
        case 'resume': resume(id); break;
        case 'detail': case 'add': case 'manage': case 'addDimension': openEditor(act, a); break;
        case 'refresh': refresh(); break;
        case 'type': tab = id; drawList(); refocus(b); break;
        case 'reset': tab = 'all'; filters = []; drawList(); break;
        case 'filter':
          filterDraft = filters.slice();
          show('filter', '标签筛选', '<p class="field-help">同一维度满足任一个即可，跨维度同时满足。</p>' +
            V.picker(data, filterDraft), btn('resetTags', '清空') + btn('applyFilter', '查看结果', 'cta'));
          break;
        case 'resetTags':
          filterDraft = [];
          each(body.querySelectorAll('[data-do="tag"]'), function (n) { n.setAttribute('aria-pressed', 'false'); });
          break;
        case 'applyFilter': filters = C.migrate(data, filterDraft); drawList(); close(); break;
        case 'tag':
          if (!mode) { toggle(filters, id); drawList(); refocus(b); }
          else if (mode === 'filter') {
            toggle(filterDraft, id);
            b.setAttribute('aria-pressed', String(filterDraft.indexOf(id) >= 0));
          }
          break;
        case 'choose': choose(a); break;
        case 'peek': show('peek', '组合预览', ''); body.appendChild($('composition')); drawMix(); break;
        case 'drop': delete chosen[id]; drawMix(); break;
        case 'clearMix': chosen = {}; drawMix(); break;
        case 'copyMix': copy(C.mix(data, chosen)); break;
        case 'jump':
          if (mode) close();
          tab = id; filters = []; drawList();
          if ($('browseTools').scrollIntoView) $('browseTools').scrollIntoView();
          break;
      }
    }
    function keyboard(e) {
      if (!$('settingsModal').hidden) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        var list = e.target.closest('.type-tabs, .modules');
        if (!list || submission) return;
        var tabs = Array.prototype.slice.call(list.querySelectorAll('button:not(:disabled)'));
        var index = tabs.indexOf(e.target);
        if (index < 0) return;
        e.preventDefault();
        var next = tabs[(index + (e.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length];
        next.focus();
        next.click();
      }
      if (!mode) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (submission) saveAction('close');
        else close();
        return;
      }
      if (e.key !== 'Tab') return;
      var nodes = Array.prototype.filter.call(sheet.querySelectorAll('button,input,textarea,select'), function (n) {
        return !n.disabled && n.tabIndex >= 0 && n.getClientRects().length && (!submission || foot.contains(n) || n === $('sheetClose'));
      });
      var current = nodes.indexOf(document.activeElement);
      if (nodes.length && (current < 0 || current === (e.shiftKey ? 0 : nodes.length - 1))) {
        e.preventDefault();
        nodes[e.shiftKey ? nodes.length - 1 : 0].focus();
      }
    }
    each(document.querySelectorAll('.modules [data-go]'), function (b) {
      b.addEventListener('click', function () { go(b.dataset.go); });
    });
    library.addEventListener('click', handle);
    sheet.addEventListener('click', handle);
    sheet.addEventListener('keydown', keyboard);
    $('appWrap').addEventListener('keydown', keyboard);
    window.addEventListener('resize', function () {
      if (window.innerWidth >= 780 && (mode === 'peek' || mode === 'filter')) {
        if (mode === 'filter') { filters = C.migrate(data, filterDraft); drawList(); }
        close();
      }
    });
    if (window.visualViewport && window.visualViewport.addEventListener) {
      window.visualViewport.addEventListener('resize', fitSheet);
      window.visualViewport.addEventListener('scroll', fitSheet);
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  };
})();

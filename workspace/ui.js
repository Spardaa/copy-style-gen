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
    icons.picture = $('imagePick').querySelector('svg').outerHTML;
    var sync = W.sync.client(W.sync.memory(), function (r) { saves.progress(r); }), data, ready = false, readTicket = 0, updated;
    var tab = 'all', filters = [], filterDraft, chosen = {}, mode = '', trigger, overflow, timer, renderTimer;
    var active = 'source', listUrls = W.mediaView.urls(sync), mixUrls = W.mediaView.urls(sync), detailUrls = W.mediaView.urls(sync);
    var editor, pending = [], readMessage, copyTicket = 0;
    var saves = W.createSubmission(sync, {
      close: close, leave: leave, note: note, focus: focus,
      ready: function () { return ready; },
      redo: function () { editor.redo(); },
      detail: function (id) { openEditor('detail', C.byId(data.items,id)); },
      refresh: function (saved) {
        if (saved && mode === 'add') { tab = 'all'; filters = []; }
        ready = true;
        paint();
        status('可用');
      }
    });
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
      mixUrls.pause();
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
      mixUrls.pause();
      var peek = mode === 'peek';
      if (peek) $('previewDock').appendChild($('composition'));
      detailUrls.clear();
      if (editor) editor.dispose();
      editor = null;
      filterDraft = null;
      saves.unlock();
      mode = '';
      if (peek) drawMix();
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
      listUrls.clear();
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
        list.firstChild.insertAdjacentHTML('beforeend', group.map(function (a) { return V.tile(data, a, chosen, icons, listUrls); }).join(''));
        at += group.length;
        if (at < rows.length) renderTimer = setTimeout(batch, 16);
      }
      batch();
    }
    function drawMix(onlyVisual) {
      if (mode === 'peek' && $('manualCopy')) {
        copyTicket++;
        $('manualCopy').hidden = true;
        body.querySelector('label[for="manualCopy"]').hidden = true;
      }
      mixUrls.clear();
      if (!chosen[active]) active = chosen.source ? 'source' : 'template';
      var hidden = (window.innerWidth < 780 && mode !== 'peek') || library.hidden;
      var view = V.preview(data, chosen, icons, hidden ? {
        get: function (meta) { return meta && meta.role !== 'source' ? mixUrls.get(meta) : ''; }
      } : mixUrls, active);
      if (onlyVisual && $('mixVisual')) $('mixVisual').innerHTML = view.frame;
      else $('composition').innerHTML = view.content;
      $('bar').innerHTML = view.bar;
      if (mode === 'peek') foot.innerHTML = view.foot;
      each($('listing').querySelectorAll('[data-do="choose"]'), function (b) {
        var picked = Object.keys(chosen).some(function (k) { return chosen[k] === b.dataset.id; });
        if (picked === (b.getAttribute('aria-pressed') === 'true')) return;
        b.setAttribute('aria-pressed', String(picked));
        var a = C.byId(data.items, b.dataset.id);
        b.setAttribute('aria-label', (picked ? '移出组合' : '加入组合') + ' ' + (a.name || a.text));
        b.innerHTML = picked ? '已加入' : icons.plus + '加入';
        b.closest('.tile').classList.toggle('selected', picked);
      });
    }
    function choose(a) {
      var key = C.slot(a.kind);
      if (chosen[key] === a.id) delete chosen[key];
      else { chosen[key] = a.id; if (a.files) active = key; }
      drawMix();
    }
    function status(message) {
      if (message) readMessage = message;
      $('storeBtn').disabled = !ready;
      manageButton.disabled = !ready;
      $('addDimension').disabled = !ready;
      $('libraryState').innerHTML = '本页暂存，刷新即清空 · ' + readMessage + (updated ? ' · 上次更新 ' + updated : '') +
        btn('refresh', '刷新', 'mini-action') + (ready ? btn('inventory','未登记文件','mini-action') : '') + pending.map(function (task, i) {
          var number = pending.length > 1 ? ' ' + (i + 1) : '';
          return btn('resume', task.title + number + (task.op.result.state === 'unregistered' ? '未登记，继续登记' : '待确认，继续核对'), 'mini-action', task.op.operationId);
        }).join('');
    }
    function paint() {
      data = sync.current();
      filters = C.migrate(data, filters);
      Object.keys(chosen).forEach(function (k) { if (!C.byId(data.items, chosen[k])) delete chosen[k]; });
      if (editor && !saves.busy()) editor.reconcile();
      updated = new Date().toLocaleTimeString();
      drawList();
      drawMix();
    }
    async function refresh() {
      if (library.hidden || saves.busy()) return;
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
    function go(button) {
      if (mode || $('appWrap').style.display === 'none') return;
      if (!$('settingsModal').hidden && api.dismissSetup) api.dismissSetup(button);
      if (!$('settingsModal').hidden) return;
      var page = button.dataset.go;
      copyTicket++;
      $('notice').hidden = true;
      mixUrls.pause();
      $('studio').hidden = page !== 'studio';
      library.hidden = page !== 'library';
      document.body.setAttribute('data-page', page);
      each(document.querySelectorAll('.modules [data-go]'), function (b) { b.setAttribute('aria-selected', String(b.dataset.go === page)); });
      document.title = 'Ssorcon 工作台 · ' + (library.hidden ? '文案工坊' : '创作积累库');
      (document.scrollingElement || document.documentElement || document.body).scrollTop = 0;
      if (data) drawMix();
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
        sync: sync, icons: icons, urls: detailUrls, show: show, close: close, submit: saves.submit, note: note, focus: focus,
        choose: choose, toggle: toggle, fitSheet: fitSheet,
        data: function () { return data; },
        ready: function () { return ready; },
        chosen: function (a) { return chosen[C.slot(a.kind)] === a.id; },
        active: function (session) { return editor === session && !saves.busy(); }
      });
      if (act === 'add') editor.add(tab === 'all' ? 'image' : tab);
      if (act === 'recover') editor.recover(item);
      if (act === 'detail') editor.detail(item);
      if (act === 'manage') editor.manage();
      if (act === 'addDimension') editor.addDimension();
    }

    var inventory = [];
    async function missing(id) {
      var ticket = ++copyTicket;
      if (id) {
        var task = pending.filter(function (t) { return t.op.operationId === id; })[0];
        if (task) { close(); return resume(id); }
      }
      try {
        if (id) {
          var group = inventory.filter(function (g) { return g.operationId === id; })[0];
          var result = await sync.recover(group);
          if (ticket !== copyTicket) return;
          paint();
          openEditor(result.item ? 'detail' : 'recover', result.item || result);
        } else {
          var rows = await sync.inventory();
          if (ticket !== copyTicket) return;
          inventory = rows;
          show('inventory','未登记文件',W.mediaView.inventory(rows),btn('close','完成'));
        }
      } catch (e) { if (ticket === copyTicket) note('暂时无法核对，请刷新后重试'); }
    }
    // 先离开仅解除抽屉占用。原控件、编辑基线和已提交的内容都跟着原操作暂存在本页。
    function leave(submission) {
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
        show(task.mode, task.title, '');
        task.nodes.forEach(function (n) { body.appendChild(n); });
        body.scrollTop = task.scroll;
        saves.resume(task);
        status();
        return;
      }
    }
    function handle(e) {
      if ($('appWrap').style.display === 'none' || library.hidden) return;
      var b = e.target.closest('[data-do]');
      if (!b || b.disabled || !$('settingsModal').hidden || (mode && !sheet.contains(b))) return;
      var act = b.dataset.do, id = b.dataset.id, a = data && C.byId(data.items, id);
      if (saves.busy()) return saves.action(act);
      if (!mode && ['add','detail','filter','manage','addDimension','peek','copyItem','copyMix','resume'].indexOf(act) >= 0) focus(b);
      if (act === 'close') return close();
      if (act === 'inventory') return missing();
      if (act === 'recover') return missing(id);
      if (act === 'copyItem') return copy(a.text);
      if (act === 'play') return (editor ? detailUrls : mixUrls).play(a,b,note);
      if (act === 'download' || act === 'saveImage') return detailUrls.download(a,act === 'saveImage' && W.mediaView.movie(a),note);
      if (act === 'copyMedia') return detailUrls.copy(a,note);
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
        case 'showVisual':
          if (id !== active) {
            active = id;
            drawMix(true);
            refocus(b);
          }
          break;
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
        if (!list || saves.busy()) return;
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
        if (saves.busy()) saves.action('close');
        else close();
        return;
      }
      if (e.key !== 'Tab') return;
      var nodes = Array.prototype.filter.call(sheet.querySelectorAll('button,input,textarea,select,video'), function (n) {
        return !n.disabled && n.tabIndex >= 0 && n.getClientRects().length && (!saves.busy() || foot.contains(n) || n === $('sheetClose'));
      });
      var current = nodes.indexOf(document.activeElement);
      if (nodes.length && (current < 0 || current === (e.shiftKey ? 0 : nodes.length - 1))) {
        e.preventDefault();
        nodes[e.shiftKey ? nodes.length - 1 : 0].focus();
      }
    }
    each(document.querySelectorAll('.modules [data-go]'), function (b) {
      b.addEventListener('click', function () { go(b); });
    });
    library.addEventListener('click', handle);
    sheet.addEventListener('click', handle);
    sheet.addEventListener('keydown', keyboard);
    $('appWrap').addEventListener('keydown', keyboard);
    var narrow = window.innerWidth < 780;
    window.addEventListener('resize', function () {
      if (narrow !== (window.innerWidth < 780)) {
        narrow = !narrow;
        if (data && mode !== 'peek') drawMix();
      }
      if (window.innerWidth >= 780 && (mode === 'peek' || mode === 'filter')) {
        if (mode === 'filter') { filters = C.migrate(data, filterDraft); drawList(); }
        close();
      }
    });
    if (window.visualViewport && window.visualViewport.addEventListener) {
      window.visualViewport.addEventListener('resize', fitSheet);
      window.visualViewport.addEventListener('scroll', fitSheet);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        mixUrls.pause();
        detailUrls.pause();
        saves.pause();
      } else refresh();
    });
    window.addEventListener('offline',function () {
      saves.pause();
    });
  };
})();

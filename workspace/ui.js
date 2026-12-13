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
    var epoch = 0, cards = [], review, replacing, store;
    var cloud = api.cloud && W.cloud && W.cloud.setup(api.cloud,{
      replace:replace, refresh:function () { return refresh(true); },
      hold:function () {
        readTicket++;
        ready = false;
        saves.pause();
        status('云配置已更改，本页草稿已保留。请到云端存储应用当前配置。');
        note('旧连接已停用，本页草稿已保留。');
      },
      busy:function () { return !!(pending.length || mode || saves.busy() || cards.some(function (c) { return c.busy(); }) ||
        (data && !sync.cloud && data.version)); },
      history:function () { if (review) review.open(); },
      inventory:function () {
        api.cloud.close();
        go(document.querySelector('.modules [data-go="library"]'));
        missing();
      }
    });
    function client(next) {
      store = next;
      var id = epoch;
      return W.sync.client(next,function (r) { if (epoch === id) saves.progress(r); });
    }
    var sync = client(cloud ? cloud.current() : W.sync.memory()), data, ready = false, readTicket = 0, updated;
    var mode = '', trigger, overflow, timer, loading, detailUrls, redraw;
    var browseUI = {
      show: show, close: close, focus: focus, refocus: refocus, toggle: toggle, copy: copy, paint: paint,
      trial:function () { return cloud && !sync.cloud; }, ready: function () { return ready; }, mode: function () { return mode; },
      marks: W.marks.store(api.marks), invalidateCopy: function () { copyTicket++; }
    };
    var browse = W.createBrowse(sync,icons,browseUI);
    detailUrls = W.mediaView.urls(sync,browse.thumbnails);
    var editor, pending = [], readMessage, copyTicket = 0;
    var submissionUI = {
      close: close, leave: leave, note: note, focus: focus,
      ready: function () { return ready; },
      redo: function () { editor.redo(); },
      detail: function (id) { openEditor('detail', C.byId(data.items,id)); },
      refresh: function (saved, done) {
        var adding = saved && (mode === 'add' || mode === 'pair');
        if (saved && mode === 'add' && !browse.query()) browse.reset();
        readTicket++;
        ready = true;
        updated = new Date().toLocaleTimeString();
        if (cloud) cloud.status({state:'ready'});
        status('可用');
        if (adding) done();
        paint(saved);
        if (done && !adding) done();
      }
    };
    var saves = W.createSubmission(sync, submissionUI);
    function resetReview() {
      if (review) review.dispose();
      review = sync.cloud && !store.blocked && W.cloud.history(sync,function () { return refresh(true); });
    }
    resetReview();
    function replace(next) {
      epoch++;
      readTicket++;
      copyTicket++;
      loading = null;
      replacing = true;
      if (mode) { api.cloud.detach(); close(); }
      pending.forEach(function (t) { if (t.editor) t.editor.dispose(); });
      pending = [];
      inventory = [];
      browse.dispose();
      detailUrls.clear();
      cards = cards.filter(function (c) { return c.reset(next.scope); });
      ['listing','browseTools','marks','bar','total','libraryState'].forEach(function (id) { $(id).innerHTML = ''; });
      data = updated = redraw = null;
      ready = false;
      sync = flow.sync = client(next);
      browse = W.createBrowse(sync,icons,browseUI);
      detailUrls = W.mediaView.urls(sync,browse.thumbnails);
      flow.search = browse.search;
      saves = W.createSubmission(sync,submissionUI);
      flow.submit = saves.submit;
      flow.resume = saves.resume;
      replacing = false;
      resetReview();
      refresh(true);
    }
    var manageButton = library.querySelector('[data-do="manage"]');
    $('sheetClose').innerHTML = icons.x;
    $('storeBtn').insertAdjacentHTML('afterbegin', icons.plus);
    $('findBtn').insertAdjacentHTML('afterbegin', $('imagePick').querySelector('svg').outerHTML);
    function clearNote() {
      clearTimeout(timer);
      $('notice').hidden = $('sheetNote').hidden = true;
      if ($('barNote')) $('barNote').textContent = '';
    }
    function note(text) {
      clearNote();
      $('notice').textContent = text;
      var inline = window.innerWidth < 780 && (mode ? $('sheetNote') : !library.hidden && $('barNote'));
      $('notice').hidden = !!inline;
      if (inline) { inline.textContent = text; inline.hidden = false; }
      timer = setTimeout(clearNote, 2400);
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
        if (name !== 'pair') trigger = document.activeElement;
        overflow = document.body.style.overflow;
      }
      if (mode === 'marks') browse.marks.dock(name === 'detail');
      sheet.dataset.mode = mode = name;
      clearNote();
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
      clearNote();
      var panel = mode === 'marks';
      if (panel) browse.marks.dock(false);
      detailUrls.clear();
      if (editor) editor.dispose();
      editor = null;
      browse.clearDraft();
      saves.unlock();
      if (!replacing && !panel && browse.marks.back()) return;
      sheet.dataset.mode = mode = '';
      if (panel) browse.marks.draw();
      sheet.hidden = true;
      sheet.style.top = sheet.style.height = '';
      body.innerHTML = foot.innerHTML = '';
      if (replacing) {
        $('appWrap').removeAttribute('inert');
        if ($('settingsModal').hidden) document.body.style.overflow = overflow;
        return;
      }
      document.body.style.overflow = overflow;
      $('appWrap').removeAttribute('inert');
      if (trigger && trigger.getClientRects().length && !trigger.disabled) focus(trigger);
      else if (trigger && trigger.dataset && trigger.dataset.do) refocus(trigger);
      else focus($('storeBtn'));
    }
    async function copy(text, warning) {
      var ticket = ++copyTicket, ok;
      try { ok = await api.copy(text); } catch (e) { ok = false; }
      if (ticket !== copyTicket || !$('settingsModal').hidden) return;
      if (ok) return note('已复制');
      if (!mode) show('copy', '手动复制', warning || '', btn('close', '完成', 'cta'));
      if (!$('manualCopy')) body.insertAdjacentHTML('afterbegin',
        '<label class="field-label" for="manualCopy">请选中文字手动复制</label><textarea id="manualCopy" class="control" rows="5" readonly></textarea>');
      $('manualCopy').hidden = false;
      body.querySelector('label[for="manualCopy"]').hidden = false;
      $('manualCopy').value = text;
      $('manualCopy').focus();
      $('manualCopy').select();
    }

    function status(message) {
      if (message) readMessage = message;
      $('findBtn').disabled = !data;
      $('storeBtn').disabled = !ready;
      manageButton.disabled = !ready;
      $('libraryState').innerHTML = (sync.cloud ? '云端 · ' : '本页暂存，刷新即清空 · ') + readMessage + (updated ? ' · 上次更新 ' + updated : '') +
        btn('refresh', '刷新', 'mini-action') + (cloud ? btn('cloud','云端存储','mini-action') : '') + (ready && !sync.cloud ? btn('inventory','未登记文件','mini-action') : '') + pending.map(function (task, i) {
          var number = pending.length > 1 ? ' ' + (i + 1) : '';
          return btn('resume', task.title + number + (task.op.result.state === 'unregistered' ? '未登记，继续登记' : '待确认，继续核对'), 'mini-action', task.op.operationId);
        }).join('');
    }
    function paint(saved, ids) {
      data = sync.current();
      browse.reconcile(data);
      if (!saved && editor && !saves.busy()) editor.reconcile(mode);
      redraw = sync.cloud && library.hidden;
      if (redraw) return;
      browse.drawList(ids && (C.byId(data.items,ids[0]) ? ids[0] : ids[1]));
      browse.marks.draw();
    }
    async function refresh(force, ids) {
      if ((!force && library.hidden) || saves.busy() || (cloud && cloud.waiting())) return;
      var ticket = ++readTicket;
      ready = false;
      status('读取中…');
      if (cloud) cloud.status({state:'reading'});
      if (!data || !data.items.length) $('listing').textContent = '正在读取目录…';
      var result = await sync.read();
      if (ticket !== readTicket) return;
      ready = result.state === 'ready';
      if (ready || result.error === 'review') updated = new Date().toLocaleTimeString();
      if (sync.current() && (redraw || ids || sync.current() !== data || (ready && !data.items.length))) paint(false,ids);
      else if (!ready && data && !data.items.length) $('listing').textContent = '';
      var messages = { ready: '可用', disconnected: '未连接，请重新读取', failed: '读取失败，请重试',
        readonly: result.error === 'random' ? '只读，请使用支持安全随机编号的浏览器' : '只读，请检查目录版本' };
      if (cloud) cloud.status(result);
      if (sync.cloud && mode && editor && !saves.busy()) {
        var retry = $('cloudRetryRead');
        if (retry && retry.parentNode) retry.parentNode.removeChild(retry);
        if (!ready) foot.insertAdjacentHTML('beforeend',btn('retryRead','重新读取目录','ghost-btn','','id="cloudRetryRead"'));
      }
      if (sync.cloud && !ready && result.error !== 'random') {
        messages[result.state] = W.cos.hint(result.error);
        if (!data || !data.items.length) $('listing').innerHTML = '<div class="empty"><p class="empty-title">' +
          messages[result.state] + '</p>' + btn('cloud','云端存储') + btn('refresh','重新读取') + '</div>';
      }
      status(messages[result.state] || '读取中断，请刷新');
    }
    function go(button, ids) {
      if (mode || $('appWrap').style.display === 'none') return;
      if (!$('settingsModal').hidden && api.dismissSetup) api.dismissSetup(button);
      if (!$('settingsModal').hidden) return;
      var page = button.dataset.go;
      if (api.rememberModule) api.rememberModule(page);
      if (browse.query() && page === 'studio') browse.quitQuery();
      copyTicket++;
      clearNote();
      $('studio').hidden = page !== 'studio';
      library.hidden = page !== 'library';
      document.body.setAttribute('data-page', page);
      each(document.querySelectorAll('.modules [data-go]'), function (b) { b.setAttribute('aria-selected', String(b.dataset.go === page)); });
      document.title = 'Ssorcon 工作台 · ' + (library.hidden ? '文案工坊' : '创作积累库');
      (document.scrollingElement || document.documentElement || document.body).scrollTop = 0;
      if (data && sync.cloud && library.hidden) browse.hide();
      else if (data && !redraw && !ids) {
        if (sync.cloud) browse.drawList();
        browse.marks.draw();
      }
      if (!library.hidden) refresh(false,ids);
    }

    function configure() {
      sheet.hidden = true;
      api.configure(function () {
        sheet.hidden = false;
        fitSheet();
        focus(body.querySelector('[data-do="recognize"]'));
      });
    }
    var flow = {
      scope:function () { return store.scope; }, epoch:function () { return epoch; }, sync: sync, icons: icons, show: show, close: close, focus: focus, search: browse.search, configure: configure, resumePending: resume,
      data: function () { return data; }, submit: saves.submit, refresh: submissionUI.refresh, resume: saves.resume,
      active: function (s) { return editor === s && !saves.busy(); },
      ensure: async function () {
        if (!ready && !loading) loading = refresh(true);
        if (loading) { await loading; loading = null; }
        return ready && data;
      },
      open: function (s, button) {
        if (mode) return editor === s;
        if (!$('settingsModal').hidden || !library.hidden) return false;
        editor = s;
        trigger = button;
        return true;
      },
      view: function (ids) {
        browse.reset();
        go(libraryTab,ids);
      }
    };
    function openEditor(act, item) {
      if (act !== 'detail' && !ready) return;
      if (act === 'detail') {
        if (!item) return note('这一条已在另一台设备上移除');
        for (var i = 0; i < pending.length; i++) {
          if (pending[i].op.itemIds.indexOf(item.id) >= 0) {
            if (mode === 'marks') close();
            return resume(pending[i].op.operationId);
          }
        }
      }
      editor = W.createEditor(api, {
        sync: sync, icons: icons, urls: detailUrls, show: show, close: close, submit: saves.submit, note: note, focus: focus,
        marked: browseUI.marks.marked, toggle: toggle, fitSheet: fitSheet,
        data: function () { return data; },
        ready: function () { return ready; },
        active: function (session) { return editor === session && !saves.busy(); }
      });
      if (act === 'add') editor.add(browse.addKind());
      if (act === 'recover') editor.recover(item);
      if (act === 'detail') editor.detail(item);
      if (act === 'manage') editor.manage();
    }

    var inventory = [];
    function reselect(id) {
      if (!window.confirm('请先确认其他设备已停止这次上传。选择同一份原件，核对内容和分块后才能继续。')) return;
      var input = document.createElement('input'), ticket = copyTicket;
      input.type = 'file';
      input.accept = 'image/*,video/*';
      input.onchange = function () {
        if (ticket === copyTicket && input.files[0]) missing(id,input.files[0]);
      };
      input.click();
    }
    async function missing(id,file) {
      var ticket = ++copyTicket;
      if (id) {
        var task = pending.filter(function (t) { return t.op.operationId === id; })[0];
        if (task) { close(); return resume(id); }
      }
      try {
        if (id) {
          var group = inventory.filter(function (g) { return g.operationId === id; })[0];
          if (group && group.cloud && !file && !window.confirm('请确认其他设备已停止提交。将核对最新目录与原件，可能产生下载费用。')) return;
          var result = await sync.recover(group,file);
          if (ticket !== copyTicket) return;
          paint();
          openEditor(result.item ? 'detail' : 'recover', result.item || result);
        } else {
          var rows = await sync.inventory();
          if (ticket !== copyTicket) return;
          inventory = rows;
          var recent = sync.cloud ? '<h3 class="card-title">最近入库</h3>' + (sync.current().items.slice(0,5).map(function (a) {
            return '<p class="field-help">' + V.safe(a.name || a.text) + '</p>';
          }).join('') || '<p class="field-help">暂无记录</p>') + '<h3 class="field card-title">未登记文件</h3>' : '';
          show('inventory','未登记文件',recent + W.mediaView.inventory(rows),btn('close','完成'));
        }
      } catch (e) { if (ticket === copyTicket) note('暂时无法核对，请刷新后重试'); }
    }
    // 先离开仅解除抽屉占用。原控件、编辑基线和已提交的内容都跟着原操作暂存在本页。
    function leave(submission) {
      var removing = submission.op.change && submission.op.change.type === 'remove';
      pending.push({ op: submission.op, done: submission.done, editor: editor, mode: mode,
        title: removing ? '移除条目' : $('sheetTitle').textContent, nodes: Array.prototype.slice.call(body.childNodes), scroll: body.scrollTop });
      if (editor && editor.suspend) {
        var entry = editor.suspend();
        if (library.hidden && entry) trigger = entry;
      }
      editor = null;
      status();
      close();
    }
    function resume(id, button) {
      if (mode || !$('settingsModal').hidden) return;
      for (var i = 0; i < pending.length; i++) {
        if (pending[i].op.operationId !== id) continue;
        var task = pending.splice(i, 1)[0];
        editor = task.editor;
        if (editor && editor.reopen) {
          trigger = button || document.activeElement;
          editor.reopen();
        }
        show(task.mode, task.title, '');
        task.nodes.forEach(function (n) { body.appendChild(n); });
        body.scrollTop = task.scroll;
        saves.resume(task);
        status();
        return;
      }
    }
    function handle(e) {
      if ($('appWrap').style.display === 'none' || (library.hidden && mode !== 'pair')) return;
      var b = e.target.closest('[data-do]');
      if (!b && !mode && !e.target.closest('button')) {
        var tile = e.target.closest('.tile');
        if (tile) b = tile.querySelector('[data-do="detail"]');
      }
      if (!b || b.disabled || !$('settingsModal').hidden || (mode && !sheet.contains(b))) return;
      var act = b.dataset.do, id = b.dataset.id, a = data && C.byId(data.items, id);
      if (saves.busy()) return saves.action(act);
      if (!mode && ['add','detail','filter','manage','openMarks','copyItem','copyMarks','resume','match','editQuery'].indexOf(act) >= 0) focus(b);
      if (act === 'close') return close();
      if (act === 'retryRead') return refresh(true);
      if (act === 'cloud' && cloud) return api.cloud.open(b);
      if (act === 'inventory') return missing();
      if (act === 'reselect') return reselect(id);
      if (act === 'recover') return missing(id);
      if (act === 'copyItem') return copy(a.text,V.flag(a));
      if (act === 'play') return detailUrls.play(a,b,note);
      if (act === 'mark') return browse.marks.handle(act,id,a,b);
      if (act === 'markDetail') {
        focus(b);
        openEditor('detail', a);
        if (mode === 'detail' && !saves.busy() && a.files && W.mediaView.movie(a) && W.mediaView.playable(a)) {
          detailUrls.play(a,body.querySelector('[data-do="play"]'),note);
        }
        return;
      }
      if (act === 'download' || act === 'saveImage') return detailUrls.download(a,act === 'saveImage' && W.mediaView.movie(a),note,b);
      if (act === 'copyMedia') return detailUrls.copy(a,note);
      if (editor) return editor.handle(act, id, b);
      switch (act) {
        case 'resume': resume(id); break;
        case 'match': case 'editQuery': editor = W.reference.editor(api,flow,browse.query(),act === 'editQuery'); break;
        case 'detail': case 'add': case 'manage': openEditor(act, a); break;
        case 'refresh': refresh(); break;
        default: browse.handle(act,id,a,b);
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
      var nodes = Array.prototype.filter.call(sheet.querySelectorAll('button,input,textarea,select,video,[tabindex="0"]'), function (n) {
        return !n.disabled && n.tabIndex >= 0 && n.getClientRects().length && (!saves.busy() || foot.contains(n) || n === $('sheetClose'));
      });
      var current = nodes.indexOf(document.activeElement);
      if (nodes.length && (current < 0 || current === (e.shiftKey ? 0 : nodes.length - 1))) {
        e.preventDefault();
        nodes[e.shiftKey ? nodes.length - 1 : 0].focus();
      }
    }
    var libraryTab;
    each(document.querySelectorAll('.modules [data-go]'), function (b) {
      if (b.dataset.go === 'library') libraryTab = b;
      b.addEventListener('click', function () { go(b); });
    });
    library.addEventListener('click', handle);
    sheet.addEventListener('click', handle);
    sheet.addEventListener('keydown', keyboard);
    $('appWrap').addEventListener('keydown', keyboard);
    // 选文件后上传按钮会被预览替换，避免焦点退回 body，导致 Esc 和 Tab 失效。
    sheet.addEventListener('change', function (e) {
      if (e.target.type === 'file' && !sheet.contains(document.activeElement)) focus($('sheetClose'));
    });
    var narrow = window.innerWidth < 780;
    window.addEventListener('resize', function () {
      if (narrow !== (window.innerWidth < 780)) {
        narrow = !narrow;
        clearNote();
        if (data && mode !== 'marks') browse.marks.draw();
      }
      if (window.innerWidth >= 780 && (mode === 'marks' || mode === 'filter')) {
        if (mode === 'filter') browse.applyFilter();
        close();
      }
    });
    if (window.visualViewport && window.visualViewport.addEventListener) {
      window.visualViewport.addEventListener('resize', fitSheet);
      window.visualViewport.addEventListener('scroll', fitSheet);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        detailUrls.pause();
        saves.pause();
      } else refresh(sync.cloud && !!data && $('appWrap').style.display !== 'none');
    });
    window.addEventListener('offline',function () {
      saves.pause();
    });
    return { openLibrary: function () { go(libraryTab); },
      showCloud:cloud && cloud.show, hideSettings:cloud && cloud.hide, bindCard: function (card,c,style) {
      cards = cards.filter(function (r) { return r.live(); });
      cards.push(W.bindPair(api,flow,card,c,style));
    } };
  };
})();

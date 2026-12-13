// 标记只记编号与时间。目录读回后才核对编号，文字和媒体始终从当前条目取。
(function () {
  'use strict';
  var W = window.Workspace, V = W.views, btn = V.btn;
  function $(id) { return document.getElementById(id); }

  function store(storage) {
    var entries = [], marked = Object.create(null), items, loaded = false;
    function save() {
      if (!storage) return;
      try { storage.write(entries.length ? JSON.stringify(entries) : null); }
      catch (e) { /* 本页仍可继续标记。 */ }
    }
    function reconcile(data) {
      items = Object.create(null);
      data.items.forEach(function (a) { items[a.id] = a; });
      var raw, source = entries;
      if (!loaded && storage) {
        try {
          raw = storage.read();
          if (raw != null) source = JSON.parse(raw);
        } catch (e) { source = []; }
      }
      loaded = true;
      // 数组顺序就是点击顺序，同一毫秒内的操作也能原样恢复。
      Object.keys(marked).forEach(function (id) { delete marked[id]; });
      entries = [];
      if (Array.isArray(source)) source.forEach(function (row) {
        if (!row || typeof row.id !== 'string' || !items[row.id] || marked[row.id] ||
            typeof row.at !== 'number' || !(row.at >= 0) || row.at % 1 !== 0) return;
        marked[row.id] = true;
        entries.push({ id:row.id, at:row.at });
      });
      if (raw != null) {
        if (!entries.length || raw !== JSON.stringify(entries)) save();
      } else if (entries.length !== source.length) save();
    }
    function toggle(id) {
      if (!items[id]) return;
      if (marked[id]) {
        entries = entries.filter(function (entry) { return entry.id !== id; });
        delete marked[id];
      } else {
        entries.push({ id:id, at:Date.now() });
        marked[id] = true;
      }
      save();
    }
    function clear() {
      entries.forEach(function (entry) { delete marked[entry.id]; });
      entries = [];
      save();
    }
    function rows() { return entries.map(function (entry) { return items[entry.id]; }); }
    return { marked:marked, reconcile:reconcile, toggle:toggle, clear:clear, rows:rows };
  }

  function text(rows) {
    return rows.filter(function (a) { return a.kind === 'title' || a.kind === 'body'; })
      .map(function (a) { return a.text; }).join('\n\n');
  }
  function warning(rows) {
    for (var i = 0; i < rows.length; i++) {
      var flag = V.flag(rows[i]);
      if (flag) return flag;
    }
    return '';
  }
  function row(a, icons, urls) {
    var name = V.safe(a.name || a.text), video = a.files && W.mediaView.movie(a);
    var action = video && W.mediaView.playable(a) ? '播放' : '查看';
    var sample = a.files ? '<span class="mark-thumb">' + W.mediaView.art(a,urls,false) + '</span>' +
      '<span class="grow"><span class="mark-name">' + name + '</span><span class="opt">' +
      (video ? a.files.clip ? '短预览' : action === '播放' ? '视频' : '仅可下载原件' : '图片') + '</span></span>' :
      '<span class="words">' + V.words(a.text) + V.flag(a) + '</span>';
    return '<div class="mark-row">' + btn('markDetail',sample,'mark-open grow',a.id,'aria-label="' + action + ' ' + name + '"') +
      (a.files ? '' : btn('copyItem','复制','mini-action',a.id,'aria-label="复制 ' + name + '"')) +
      btn('unmark',icons.x,'icon-btn',a.id,'aria-label="取消标记 ' + name + '" title="取消标记"') + '</div>';
  }
  function panel(rows, icons, urls, mobile, confirming) {
    var groups = { original:[], template:[], title:[], body:[] };
    rows.forEach(function (a) {
      groups[a.kind === 'image' || a.kind === 'video' ? 'original' : a.kind].push(a);
    });
    var list = Object.keys(groups).map(function (kind) {
      var group = groups[kind];
      if (!group.length) return '';
      return '<section class="mark-group" data-kind="' + kind + '"><h3>' + (V.kinds[kind] || '原片') +
        '<span class="count">' + group.length + '</span></h3>' +
        group.map(function (a) { return row(a, icons, urls); }).join('') + '</section>';
    }).join('');
    var n = rows.length, clear = n ? btn('clearMarks','清空','mini-action') : '';
    var confirm = '<div class="marks-confirm" role="group" aria-label="清空标记"><strong>清空全部 ' + n + ' 条标记？素材会保留。</strong>' +
      btn('cancelClear','取消','mini-action') + btn('confirmClear','确认清空','act act-ghost') + '</div>';
    var copy = groups.title.length || groups.body.length ? warning(rows) + btn('copyMarks',icons.copy + '复制全部文字','act act-solid') : '';
    var head = '<header class="marks-head"><h2 class="panel-title">' + V.bookmark + '标记<span class="count">' + n +
      '</span></h2>' + (confirming ? confirm : clear) + '</header>';
    var empty = '<p class="mark-empty">' + V.bookmark + '点卡片上的「标记」，把喜欢的素材放在一起看。</p>';
    return {
      content: (mobile ? '' : head) + '<div class="mark-list">' + (list || empty) + '</div>' +
        (!mobile && copy ? '<div class="marks-actions">' + copy + '</div>' : ''),
      foot: confirming ? confirm : clear + copy + btn('close','收起','cta')
    };
  }

  function create(ui, icons, urls) {
    var model = ui.marks, root = $('marks'), body = $('sheetBody'), foot = $('sheetFoot');
    var confirming = false, previous, count;
    function resetCopy() {
      ui.invalidateCopy();
      if (ui.mode() === 'marks' && $('manualCopy')) {
        $('manualCopy').hidden = true;
        $('manualCopy').value = '';
        body.querySelector('label[for="manualCopy"]').hidden = true;
      }
    }
    function draw() {
      var rows = model.rows(), mobile = ui.mode() === 'marks', title = '标记 ' + rows.length;
      var list = root.querySelector('.mark-list'), scroll = list && list.scrollTop;
      if (count !== rows.length) {
        count = rows.length;
        $('bar').innerHTML = btn('openMarks',V.bookmark + title + '<span id="barNote" class="grow ell bar-note" role="status"></span>' +
          '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>','act act-solid','','aria-haspopup="dialog"');
      }
      if (!mobile && (window.innerWidth < 780 || $('library').hidden)) {
        urls.clear();
        root.innerHTML = '';
        return;
      }
      var view = panel(rows, icons, urls, mobile, confirming);
      root.innerHTML = view.content;
      if (mobile) {
        $('sheetTitle').textContent = title;
        foot.innerHTML = view.foot;
      } else if (scroll) root.querySelector('.mark-list').scrollTop = scroll;
    }
    function open() {
      ui.show('marks','标记','');
      body.appendChild(root);
      draw();
    }
    function dock(returning) {
      confirming = false;
      if (returning) previous = { top:body.scrollTop, button:document.activeElement };
      $('marksDock').appendChild(root);
    }
    function back() {
      var saved = previous;
      previous = null;
      if (!saved || window.innerWidth >= 780) return false;
      open();
      body.scrollTop = saved.top;
      if (saved.button) ui.refocus(saved.button);
      return true;
    }
    function updateButtons() {
      Array.prototype.forEach.call($('listing').querySelectorAll('[data-do="mark"]'), function (b) {
        var on = !!model.marked[b.dataset.id];
        if (on === (b.getAttribute('aria-pressed') === 'true')) return;
        b.setAttribute('aria-pressed',String(on));
        b.setAttribute('aria-label',b.getAttribute('aria-label').replace(/^(取消)?标记 /,on ? '取消标记 ' : '标记 '));
        b.innerHTML = V.markLabel(on);
        b.closest('.tile').classList.toggle('selected',on);
      });
    }
    function handle(act, id, a, b) {
      var controls = ui.mode() === 'marks' ? foot : root;
      if (act === 'openMarks') return open();
      if (act === 'copyMarks') {
        var rows = model.rows(), value = text(rows);
        if (value) ui.copy(value,warning(rows));
        return;
      }
      if (act === 'clearMarks' || act === 'cancelClear') {
        confirming = act === 'clearMarks' && model.rows().length > 0;
        draw();
        ui.focus(controls.querySelector(confirming ? '[data-do="cancelClear"]' : '[data-do="clearMarks"]'));
        return;
      }
      if (act === 'confirmClear' && confirming) model.clear();
      else if (act === 'mark' || (act === 'unmark' && model.marked[id])) {
        if (!a) return;
        model.toggle(id);
        if (ui.mode() === 'detail') {
          var on = !!model.marked[id];
          b.setAttribute('aria-pressed',String(on));
          b.setAttribute('aria-label',(on ? '取消标记 ' : '标记 ') + (a.name || a.text));
          b.innerHTML = V.markLabel(on,true);
        }
      } else return;
      confirming = false;
      if (!model.marked[id] && (!a || a.files)) urls.clear();
      resetCopy();
      draw();
      updateButtons();
      if (act !== 'mark') ui.focus(root.querySelector('[data-do="markDetail"]') || (ui.mode() ? $('sheetClose') : $('storeBtn')));
    }
    function reconcile(data) {
      confirming = false;
      urls.clear();
      if (ui.mode() === 'marks') resetCopy();
      model.reconcile(data);
    }
    return { draw:draw, dock:dock, back:back, handle:handle, reconcile:reconcile };
  }
  W.marks = { store:store, text:text, panel:panel, create:create };
})();

// 每次挂载独立保留分类、筛选、试搭与临时预览地址。换列表时停止上一轮分批绘制。
(function () {
  'use strict';
  var W = window.Workspace, C = W.catalog, V = W.views, btn = V.btn;
  function $(id) { return document.getElementById(id); }
  W.createBrowse = function (sync, icons, ui) {
    var library = $('library'), body = $('sheetBody'), foot = $('sheetFoot');
    var show = ui.show, close = ui.close, focus = ui.focus, refocus = ui.refocus, toggle = ui.toggle, copy = ui.copy;
    var data, tab = 'all', filters = [], filterDraft, chosen = {}, active = 'source';
    var query, previous, reference = W.reference, renderTimer;
    var listUrls = W.mediaView.urls(sync), mixUrls = W.mediaView.urls(sync,listUrls);

    function reconcile(next) {
      data = next;
      filters = C.migrate(data, filters);
      if (query) {
        ['tags','manual','automatic','touched'].forEach(function (k) { query[k] = C.migrate(data,query[k]); });
      }
      Object.keys(chosen).forEach(function (k) {
        if ((!query || chosen[k] !== query.id) && !C.byId(data.items, chosen[k])) delete chosen[k];
      });
    }
    function reset() { tab = 'all'; filters = []; }
    function applyFilter() {
      filters = C.migrate(data, filterDraft);
      drawList();
    }
    function drawList(reveal) {
      var ready = ui.ready();
      clearTimeout(renderTimer);
      if (!sync.fetchBlob) listUrls.clear();
      var list = $('listing'), at = 0;
      $('total').textContent = data.items.length + ' 条';
      $('findBtn').innerHTML = icons.picture + (query ? '换张图' : '以图找参考');
      if (query) {
        return reference.render(data, query, chosen, icons, listUrls, function (next) {
          renderTimer = setTimeout(next,16);
        });
      }
      var matches = C.filtered(data, filters);
      var rows = matches.filter(function (a) { return tab === 'all' || tab === a.kind; });
      $('browseTools').innerHTML = V.tools(data, tab, filters, matches);
      if (!rows.length) {
        var blank = !data.items.length && !filters.length && tab === 'all';
        list.innerHTML = blank && ui.trial && ui.trial() && ready ? '<div class="empty"><p class="empty-title">尚未连接云端</p>' +
          '<p class="field-help">本页暂存，刷新即清空。可到设置连接云端存储。</p>' +
          btn('cloud','云端存储') + btn('add','暂存素材') + '</div>' : blank ? (ready ? '<div class="empty"><p class="empty-title">还没有存入素材</p>' +
          btn('add', '存入第一条') + '</div>' : '') : '<div class="empty"><p class="empty-title">这里还没有匹配的素材</p>' +
          btn('reset', '查看全部') + '</div>';
        return;
      }
      list.innerHTML = '<div class="tile-grid"></div>';
      function batch() {
        var group = rows.slice(at, at + 48);
        list.firstChild.insertAdjacentHTML('beforeend', group.map(function (a) { return V.tile(data, a, chosen, icons, listUrls); }).join(''));
        if (reveal && C.byId(group,reveal)) {
          var first = list.querySelector('[data-do="detail"][data-id="' + reveal + '"]');
          if (first && first.scrollIntoView) { first.scrollIntoView({block:'nearest'}); focus(first); }
        }
        at += group.length;
        if (at < rows.length) renderTimer = setTimeout(batch, 16);
      }
      batch();
    }
    function drawMix(onlyVisual) {
      var mode = ui.mode();
      if (mode === 'peek' && $('manualCopy')) {
        ui.invalidateCopy();
        $('manualCopy').hidden = true;
        body.querySelector('label[for="manualCopy"]').hidden = true;
      }
      mixUrls.clear();
      if (!chosen[active]) active = chosen.source ? 'source' : 'template';
      var hidden = (window.innerWidth < 780 && mode !== 'peek') || library.hidden;
      var view = V.preview(data, chosen, icons, hidden ? {
        image:mixUrls.image && function (meta,attrs) {
          return meta.role === 'source' ? '' : mixUrls.image(meta,attrs);
        },
        get: function (meta) { return meta && meta.role !== 'source' ? mixUrls.get(meta) : ''; }
      } : mixUrls, active, query);
      if (onlyVisual && $('mixVisual')) $('mixVisual').innerHTML = view.frame;
      else $('composition').innerHTML = view.content;
      $('bar').innerHTML = view.bar;
      if (mode === 'peek') foot.innerHTML = view.foot;
      Array.prototype.forEach.call($('listing').querySelectorAll('[data-do="choose"]'), function (b) {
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
    function search(next) {
      close();
      if (!query) previous = { chosen: chosen, active: active, tab: tab, filters: filters,
        scroll: (document.scrollingElement || document.documentElement).scrollTop };
      if (query !== next) reference.release(query);
      query = next;
      chosen = { source: query.id };
      active = 'source';
      reset();
      ui.paint();
      (document.scrollingElement || document.documentElement).scrollTop = 0;
    }
    function quitQuery() {
      reference.release(query);
      query = null;
      chosen = previous.chosen;
      active = previous.active;
      tab = previous.tab;
      filters = previous.filters;
      ui.paint();
      (document.scrollingElement || document.documentElement).scrollTop = previous.scroll;
      previous = null;
      focus($('findBtn'));
    }
    function handle(act, id, a, b) {
      var mode = ui.mode();
      switch (act) {
        case 'quitQuery': quitQuery(); break;
        case 'type': tab = id; drawList(); refocus(b); break;
        case 'reset': reset(); drawList(); break;
        case 'filter':
          filterDraft = filters.slice();
          show('filter', '标签筛选', '<p class="field-help">同一维度满足任一个即可，跨维度同时满足。</p>' +
            V.picker(data, filterDraft), btn('resetTags', '清空') + btn('applyFilter', '查看结果', 'cta'));
          break;
        case 'resetTags':
          filterDraft = [];
          Array.prototype.forEach.call(body.querySelectorAll('[data-do="tag"]'), function (n) { n.setAttribute('aria-pressed', 'false'); });
          break;
        case 'applyFilter': applyFilter(); close(); break;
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
        case 'copyMix': copy(C.mix(data, chosen),V.flag(C.byId(data.items,chosen.title)) || V.flag(C.byId(data.items,chosen.body))); break;
        case 'jump':
          if (mode) close();
          if (query) {
            if (id === 'image' || id === 'all') { chosen.source = query.id; active = 'source'; drawMix(); break; }
            var target = $('listing').querySelector('[data-group="' + id + '"]') || $('browseTools');
            if (target.scrollIntoView) target.scrollIntoView();
            break;
          }
          tab = id; filters = []; drawList();
          if ($('browseTools').scrollIntoView) $('browseTools').scrollIntoView();
          break;
      }
    }
    return {
      reconcile: reconcile, drawList: drawList, drawMix: drawMix, handle: handle, choose: choose,
      search: search, quitQuery: quitQuery, query: function () { return query; },
      chosen: function (a) { return chosen[C.slot(a.kind)] === a.id; },
      addKind: function () { return tab === 'all' ? 'image' : tab; },
      reset: reset, applyFilter: applyFilter, clearDraft: function () { filterDraft = null; },
      hide:function () { clearTimeout(renderTimer); listUrls.clear(); mixUrls.clear(); },
      dispose:function () {
        clearTimeout(renderTimer);
        reference.release(query);
        mixUrls.clear();
        listUrls.clear();
      },
      thumbnails:listUrls, urls: mixUrls
    };
  };
})();

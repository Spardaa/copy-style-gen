// 每次挂载独立保留分类、筛选、标记与临时预览地址。换列表时停止上一轮分批绘制。
(function () {
  'use strict';
  var W = window.Workspace, C = W.catalog, V = W.views, btn = V.btn;
  function $(id) { return document.getElementById(id); }
  W.createBrowse = function (sync, icons, ui) {
    var body = $('sheetBody');
    var show = ui.show, close = ui.close, focus = ui.focus, refocus = ui.refocus, toggle = ui.toggle;
    var data, tab = 'all', filters = [], filterDraft, marked = ui.marks.marked;
    var query, previous, reference = W.reference, renderTimer;
    var listUrls = W.mediaView.urls(sync), markUrls = W.mediaView.urls(sync,listUrls);
    var marks = W.marks.create(ui, icons, markUrls);

    function reconcile(next) {
      data = next;
      filters = C.migrate(data, filters);
      if (query) {
        ['tags','manual','automatic','touched'].forEach(function (k) { query[k] = C.migrate(data,query[k]); });
      }
      marks.reconcile(data);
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
        return reference.render(data, query, marked, icons, listUrls, function (next) {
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
        list.firstChild.insertAdjacentHTML('beforeend', group.map(function (a) { return V.tile(data, a, marked, icons, listUrls); }).join(''));
        if (reveal && C.byId(group,reveal)) {
          var first = list.querySelector('[data-do="detail"][data-id="' + reveal + '"]');
          if (first && first.scrollIntoView) { first.scrollIntoView({block:'nearest'}); focus(first); }
        }
        at += group.length;
        if (at < rows.length) renderTimer = setTimeout(batch, 16);
      }
      batch();
    }
    function search(next) {
      close();
      if (!query) previous = { tab: tab, filters: filters,
        scroll: (document.scrollingElement || document.documentElement).scrollTop };
      if (query !== next) reference.release(query);
      query = next;
      reset();
      ui.paint();
      (document.scrollingElement || document.documentElement).scrollTop = 0;
    }
    function quitQuery() {
      reference.release(query);
      query = null;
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
        case 'viewQuery':
          focus(b);
          show('viewQuery','参考图','<img class="query-photo" alt="找参考用的图片" src="' +
            V.safe(query.picture) + '">',btn('close','返回匹配结果','cta'));
          break;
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
        default: marks.handle(act, id, a, b);
      }
    }
    return {
      reconcile: reconcile, drawList: drawList, marks: marks, handle: handle,
      search: search, quitQuery: quitQuery, query: function () { return query; },
      addKind: function () { return tab === 'all' ? 'image' : tab; },
      reset: reset, applyFilter: applyFilter, clearDraft: function () { filterDraft = null; },
      hide:function () { clearTimeout(renderTimer); listUrls.clear(); markUrls.clear(); },
      dispose:function () {
        clearTimeout(renderTimer);
        reference.release(query);
        markUrls.clear();
        listUrls.clear();
      },
      thumbnails:listUrls
    };
  };
})();

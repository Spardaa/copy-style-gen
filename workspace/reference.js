// 查询图只保留压缩副本和预览地址，不分配目录编号，也不进入上传队列。
(function () {
  'use strict';
  var W = window.Workspace, C = W.catalog, V = W.views, M = W.media, btn = V.btn;
  function $(id) { return document.getElementById(id); }
  function release(q) {
    if (!q) return;
    if (q.temporary && q.temporary !== q.picture) URL.revokeObjectURL(q.temporary);
    q.temporary = q.picture = '';
  }
  function groups(data, selected) {
    var keys = C.migrate(data, selected);
    return ['template','title','body'].map(function (kind) {
      var rows = [];
      data.items.forEach(function (item, index) {
        if (item.kind !== kind) return;
        var hits = keys.filter(function (id) { return item.tags.indexOf(id) >= 0; });
        if (hits.length) rows.push({ item: item, hits: hits, index: index });
      });
      // 目录由新到旧，改标签和转句式都不改变存入顺序。
      rows.sort(function (a,b) { return b.hits.length - a.hits.length || a.index - b.index; });
      return { kind: kind, rows: rows };
    });
  }
  function tools(data, q) {
    return '<div class="match-box">' + btn('viewQuery','<img src="' + V.safe(q.temporary) + '" alt="找参考用的图片">',
      'query-thumb','','aria-label="放大参考图"') +
      '<div class="grow"><div class="row"><strong>以图找参考</strong>' + btn('editQuery','调整标签','mini-action') +
      '</div><div class="tag-list">' + q.tags.map(function (k) {
        return '<span class="stat">' + V.safe(C.byId(data.values,k).name) + '</span>';
      }).join('') + '</div><p class="field-help">至少一个标签相同，匹配多的在前。</p></div>' +
      btn('quitQuery','返回积累库','label-action') + '</div>';
  }
  function listing(groups) {
    if (!groups.some(function (g) { return g.rows.length; })) {
      return '<div class="empty match-empty"><p class="empty-title">没有相同标签的参考</p><div class="row">' +
        btn('editQuery','调整标签') + btn('match','换张图') + '</div></div>';
    }
    return groups.map(function (g) {
      var name = V.kinds[g.kind], count = g.rows.length;
      return '<section class="match-group" data-group="' + g.kind + '"><h3 class="card-title">' + name +
        '<span class="count">' + count + ' 条</span></h3>' + (count ? '<div class="tile-grid"></div>' :
          '<p class="field-help">暂时没有相同标签的' + name + '</p>') + '</section>';
    }).join('');
  }
  function render(data, query, marked, icons, urls, schedule) {
    var result = groups(data,query.tags), at = 0, list = $('listing');
    $('browseTools').innerHTML = tools(data,query);
    list.innerHTML = listing(result);
    function more() {
      var remains = false;
      result.forEach(function (g) {
        if (at >= g.rows.length) return;
        list.querySelector('[data-group="' + g.kind + '"] .tile-grid').insertAdjacentHTML('beforeend',
          g.rows.slice(at,at+48).map(function (row) {
            return V.tile(data,row.item,marked,icons,urls,row.hits);
          }).join(''));
        if (at + 48 < g.rows.length) remains = true;
      });
      at += 48;
      if (remains) schedule(more);
    }
    more();
  }
  function editor(api, ui, current, adjust) {
    var job, picture, disposed, draft = W.draft(ui.data(), api.tag, update);
    var session = { handle: handle, dispose: dispose, reconcile: reconcile };
    function update() {
      if (disposed || !picture) return;
      var state = draft.status === 'failed' ? V.errors[draft.error] + ' 手选一项即可查找。' +
        btn('recognize','重试','mini-action') + (api.configure ? btn('configure','设置 → 模型接口','mini-action') : '') : V.tagState(draft);
      $('tagState').innerHTML = state;
      $('draftTags').innerHTML = V.picker(ui.data(),draft.selected());
      $('sheetFoot').querySelector('[data-do="runQuery"]').disabled = !draft.selected().length;
    }
    function dispose() {
      disposed = true;
      M.cancel(job);
      if (picture !== current) release(picture);
      picture = null;
      draft.close();
    }
    function reconcile() {
      if (draft.remap(ui.data()) && picture) {
        draft.status = 'failed';
        draft.error = 'changed';
        update();
      }
    }
    function choose() {
      $('sheetTitle').textContent = '确认图片标签';
      $('queryArea').innerHTML = '<div class="asset-file"><div class="hero-img"><img class="art" alt="参考原图" src="' +
        V.safe(picture.temporary) + '"></div><div class="grow"><strong>图片标签</strong>' +
        '<p class="field-help">颜色与风格可以改，来源由你选。</p>' + btn('queryFile','换张图','label-action') + '</div></div>';
      $('queryOptions').hidden = false;
      $('sheetFoot').innerHTML = btn('close','取消') + btn('runQuery','查看匹配','cta','','disabled');
    }
    function start() {
      ui.show('match','以图找参考',
        '<p class="field-help">图片仅用于在本库找参考，不会入库。选图后会将缩小副本和颜色、风格候选发给看图模型，可能产生模型费用。</p>' +
        '<input id="queryFile" type="file" accept="image/*" hidden><div id="queryArea"></div>' +
        '<p id="queryState" class="field-help" role="status"></p><div id="queryOptions" hidden>' +
        '<div id="tagState" class="field-help" role="status"></div><div id="draftTags"></div>' +
        '<p class="pane-note">至少选一个标签。命中任一标签就保留，按成品模版、标题和文案分别查看。</p></div>');
      var area = $('queryArea');
      area.innerHTML = btn('queryFile',ui.icons.picture + '<strong>上传一张图</strong><span>点击选择或拖到这里，最多 50 MB</span>','slot pick-area');
      $('queryFile').onchange = function () { pick(this.files[0]); this.value = ''; };
      area.ondragover = function (e) { e.preventDefault(); area.firstChild.classList.add('is-dropping'); };
      area.ondragleave = function () { area.firstChild.classList.remove('is-dropping'); };
      area.ondrop = function (e) {
        e.preventDefault();
        area.ondragleave();
        if (e.dataTransfer && e.dataTransfer.files) pick(e.dataTransfer.files[0]);
      };
      if (adjust) {
        picture = current;
        draft.picture = picture.picture;
        draft.manual = C.migrate(ui.data(), current.manual);
        draft.touched = C.migrate(ui.data(), current.touched);
        draft.automatic = current.automatic.slice();
        draft.status = 'editable';
        choose();
        update();
      }
    }
    async function pick(file) {
      if (disposed || !file) return;
      M.cancel(job);
      var pending = job = {};
      if (picture !== current) release(picture);
      picture = null;
      // 换图（包括在调整标签时换图）重新建稿。只有同图重试才保留手选与明确取消。
      draft.close();
      draft = W.draft(ui.data(), api.tag, update);
      $('queryOptions').hidden = true;
      $('sheetFoot').innerHTML = btn('close','取消');
      $('queryArea').innerHTML = btn('queryFile','换张图','slot pick-area');
      $('queryState').textContent = '正在检查图片…';
      try {
        var asset = await M.prepare(file,'image',pending);
        if (disposed || job !== pending) return;
        var src;
        try { src = M.url(asset.thumb); } catch (e) { src = asset.small; }
        picture = { temporary: src, picture: asset.small };
        $('queryState').textContent = '';
        choose();
        draft.photo(asset.small);
      } catch (e) {
        if (!disposed && job === pending) $('queryState').textContent = e === 'format' ?
          '请选择 JPEG、PNG、WebP 或 GIF 图片。' : M.message(e);
      }
    }
    function handle(act, id) {
      if (act === 'queryFile') return $('queryFile').click();
      if (!picture) return;
      if (act === 'configure') return ui.configure();
      if (act === 'recognize') return draft.recognize();
      if (act === 'undo') return draft.undo();
      if (act === 'tag') {
        draft.toggle(id);
        ui.focus($('draftTags').querySelector('[data-id="' + id + '"]'));
      }
      if (act === 'runQuery' && draft.selected().length) {
        var confirmed = picture;
        confirmed.tags = draft.selected();
        confirmed.manual = draft.manual.slice();
        confirmed.touched = draft.touched.slice();
        confirmed.automatic = draft.automatic.slice();
        picture = null;
        ui.search(confirmed);
      }
    }
    start();
    return session;
  }
  W.reference = { editor: editor, release: release, groups: groups, render: render };
})();

(function () {
  'use strict';
  var W = window.Workspace, C = W.catalog;
  var kinds = { all: '全部', image: '图片', video: '视频', template: '成品模版', title: '标题', body: '文案' };
  var colors = { blue: '#99c7e5', lilac: '#c1a3da', brown: '#ae7956', pink: '#eda8b9', green: '#9cb496' };
  var errors = {
    changed: '标签已变动，请重新识别或手选。',
    config: '请先在设置的「模型接口」里填写密钥和模型名。',
    timeout: '填标签超时，请重试。', http: '模型接口请求失败，请检查设置。',
    network: '无法连接模型，请检查网络。', service: '模型暂时不可用，请检查设置。',
    empty: '模型没有返回内容。', parse: '无法读取模型的标签。'
  };
  function safe(v) {
    return String(v).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }
  function btn(action, name, cls, id, attrs) {
    return '<button type="button" class="' + (cls || 'ghost-btn') + '" data-do="' + action +
      '" data-id="' + safe(id || '') + '" ' + (attrs || '') + '>' + name + '</button>';
  }
  function words(text) {
    return safe(text).replace(/\{([^{}\r\n]+)\}/g, '<span class="blank">{$1}</span>');
  }
  function tagsText(data, ids) {
    return ids.map(function (k) { return (C.byId(data.values, k) || {}).name; }).filter(Boolean).join(' · ');
  }
  function picker(data, ids) {
    return data.dims.map(function (d) {
      var tags = C.values(data, d.id);
      if (!tags.length) return '<div class="tag-line"><span class="tag-name">' + safe(d.name) +
        '</span><span class="opt">还没有值，可在「标签管理」中添加</span></div>';
      return '<div class="tag-line"><span class="tag-name">' + safe(d.name) + '</span><div class="tag-list">' +
        tags.map(function (v) {
          var dot = colors[v.id] ? '<i class="swatch" style="background:' + colors[v.id] + '"></i>' : '';
          return btn('tag', dot + '<span>' + safe(v.name) + '</span>', 'chip pick', v.id,
            'aria-pressed="' + (ids.indexOf(v.id) !== -1) + '"');
        }).join('') + '</div></div>';
    }).join('');
  }
  function tabs(current, items) {
    return '<div class="tabs type-tabs" role="tablist" aria-label="' + (items ? '素材类型' : '存入类型') + '">' +
      Object.keys(kinds).map(function (k) {
        if (!items && k === 'all') return '';
        var n = items && items.filter(function (a) { return k === 'all' || a.kind === k; }).length;
        return btn(items ? 'type' : 'addType', kinds[k] + (items ? '<span class="count">' + n + '</span>' : ''),
          'tab', k, 'role="tab" aria-selected="' + (k === current) + '" tabindex="' + (k === current ? 0 : -1) + '"' +
          (items ? ' aria-label="' + kinds[k] + ' ' + n + ' 条"' : ''));
      }).join('') + '</div>';
  }
  function tools(data, tab, filters, items) {
    return tabs(tab, items) + '<div class="filter-row">' +
      btn('filter', '标签筛选' + (filters.length ? ' · ' + filters.length : ''), 'ghost-btn filter-trigger') +
      '<span class="count filter-trigger ell">' + (filters.length ? safe(tagsText(data, filters)) :
        '共 ' + items.filter(function (a) { return tab === 'all' || tab === a.kind; }).length + ' 条') + '</span>' +
      (filters.length ? btn('reset', '清除筛选', 'mini-action filter-trigger') : '') + '</div>' +
      '<div class="filters">' + picker(data, filters) + (filters.length ? btn('reset', '清除筛选', 'mini-action') : '') + '</div>';
  }
  function flagged(item) { return !!(item && item.origin && item.origin.facts.length); }
  function flag(item) { return flagged(item) ? '<span class="fact-flag">原卡有事实提示</span>' : ''; }
  function facts(item) {
    return flagged(item) ? '<div class="fact-detail"><strong>原卡有事实提示</strong>' +
      item.origin.facts.map(function (s) { return '<p>' + safe(s) + '</p>'; }).join('') + '</div>' : '';
  }
  function tile(data, a, chosen, icons, urls, hits) {
    var picked = chosen[C.slot(a.kind)] === a.id, phrase = !a.files && C.phrase(a.text);
    var kind = kinds[a.kind] + (phrase ? ' · 句式' : '');
    if (a.kind === 'template' && W.mediaView.movie(a)) kind += ' · 视频';
    var meta = (hits ? '命中 ' : '') + safe(tagsText(data, hits || a.tags)), name = safe(a.files ? a.name : a.text);
    var sample = a.files ? W.mediaView.art(a,urls,false) : '<span class="text-sample ' + (a.kind === 'title' ? 'headline' : '') +
      '"><span class="excerpt">' + words(a.text) + '</span></span>';
    return '<article class="tile' + (picked ? ' selected' : '') + '">' +
      btn('detail', '<span class="visual">' + sample + '<span class="tile-kind">' + kind + '</span></span>',
        'tile-open', a.id, 'aria-label="查看' + kind + ' ' + name + '"') +
      '<div class="tile-bottom"><div class="grow">' +
      (a.files ? '<span class="tile-title ell" title="' + name + '">' + name + '</span>' :
        btn('copyItem', icons.copy + '复制' + (phrase ? '句式' : kind), 'mini-action', a.id)) +
      flag(a) + '<span class="tile-meta' + (hits ? '' : ' ell') + '" title="' + meta + '">' + (meta || '未加标签') + '</span></div>' +
      btn('choose', picked ? '已加入' : icons.plus + '加入', 'label-action', a.id,
        'aria-pressed="' + picked + '" aria-label="' + (picked ? '移出组合' : '加入组合') + ' ' + name + '"') + '</div></article>';
  }
  function preview(data, chosen, icons, urls, active, query) {
    var source = query && chosen.source === query.id ? query : C.byId(data.items,chosen.source);
    var visual = (active === 'source' ? source : C.byId(data.items,chosen[active])) || source || C.byId(data.items,chosen.template);
    var thumb = visual && (visual.temporary || (urls && urls.get(visual.files.cover || visual.files.thumb)));
    var barImage = thumb ? '<img alt="" src="' + safe(thumb) + '">' : '';
    if (visual && visual.files && urls && urls.image && (visual.files.cover || visual.files.thumb)) {
      barImage = urls.image(visual.files.cover || visual.files.thumb,'alt=""');
    }
    var frame = W.mediaView.visual(visual,chosen,icons,urls,source);
    var n = Object.keys(chosen).length, first, warning;
    var out = '<header class="preview-head"><h2 class="panel-title">组合预览</h2>' +
      (n ? btn('clearMix', '清空', 'mini-action') : '') + '</header>' +
      '<div id="mixVisual">' + frame + '</div>';
    ['title','body'].forEach(function (k) {
      var a = C.byId(data.items, chosen[k]);
      first = first || a;
      warning = warning || flag(a);
      out += '<div class="compose-line">' + (a ? '<div class="words grow ' + (k === 'title' ? 'card-title' : 'card-lines') +
        '">' + words(a.text) + flag(a) + '</div>' + btn('drop', icons.x, 'icon-btn remove-item', k, 'aria-label="移出' + kinds[k] + '"') :
        btn('jump', icons.plus + '选' + kinds[k], 'slot', k)) + '</div>';
    });
    return {
      frame: frame, content: out + '<div class="copy-row">' + (warning || '<span class="opt">' + (n ? '再选同类可替换' : '点素材下方的「加入」开始组合') +
        '</span>') + (first ? btn('copyMix', icons.copy + '复制文字', 'act act-solid') : '') + '</div>',
      bar: barImage + '<div class="grow"><strong class="ell">已选 ' + n + ' 项</strong><span id="barNote" class="ell bar-note" role="status"></span><span class="ell opt">' +
        (first ? safe(first.text) : visual ? safe(visual.name) : '点「加入」试搭素材') + '</span></div>' + btn('peek', '组合预览', 'act act-solid'),
      foot: (n ? btn('clearMix', '清空') : '') + btn('close', '继续挑选', 'cta')
    };
  }
  function add(kind, icon) {
    return tabs(kind) + (C.media(kind) ? W.mediaView.input(kind,icon) : '<label class="field-label" for="entryName">' + (kind === 'title' ? '标题' : '正文') + '</label>' +
      '<p class="field-help">停笔后，这段文字和可选的颜色、风格标签会发给设置中的模型自动填标，可能产生模型费用。原文会按输入保存。</p>' +
      (kind === 'title' ? '<input class="control" id="entryName" placeholder="写一句标题">' :
        '<textarea class="control" id="entryName" rows="5" placeholder="写一段文案"></textarea>')) +
      '<div class="field-help" id="tagState" role="status"></div><h3 class="field card-title">标签 <span class="opt">可选</span></h3>' +
      '<div id="draftTags"></div>';
  }
  function tagState(d) {
    if (d.video) return '视频标签由你手选';
    if (d.status === 'empty') return '';
    if (d.status === 'tagging') return '填标签中…';
    if (d.status === 'manual') return '手动选择标签' + btn('recognize', '重新识别', 'mini-action');
    if (d.status === 'failed') return errors[d.error] + btn('recognize', '重试', 'mini-action') +
      btn('manual', '改为手动保存', 'mini-action');
    return (d.automatic.length ? '已自动填入 ' + d.automatic.length + ' 项，可修改' +
      btn('undo', '撤销自动填入', 'mini-action') : '没有自动填入的标签，可手选') + btn('recognize', '重新识别', 'mini-action');
  }
  function detail(data, a, icons, urls) {
    if (a.files) return W.mediaView.detail(data,a,icons,urls);
    return '<div class="sheet-text words ' + (a.kind === 'title' ? 'card-title' : '') + '">' + words(a.text) + '</div>' +
      (a.origin ? '<p class="field-help">生成风格 · ' + (a.origin.style === 'vivid' ? '显色' : '日常') + '</p>' : '') +
      facts(a) + '<div class="pane-actions">' + btn('copyItem', icons.copy + '复制', 'act act-solid', a.id) +
      btn('phrase', icons.pen + (C.phrase(a.text) ? '编辑句式' : '转为句式'), 'act act-ghost', a.id) +
      (a.original !== a.text ? btn('restoreText', '恢复原文', 'act act-ghost', a.id) : '') + '</div>' +
      '<h3 class="field card-title">标签</h3>' + picker(data, a.tags);
  }
  function pattern(data) {
    return '<label for="pattern" class="field-label">选中要替换的字，再点下方空位</label>' +
      '<textarea class="control" id="pattern" rows="5"></textarea><div class="meme-chips">' +
      data.dims.map(function (d) { return btn('insert', '{' + safe(d.name) + '}', 'chip pick', d.id); }).join('') +
      '</div><div class="row field"><input class="control grow" id="fieldName" placeholder="自定义空位，如妆容" aria-label="自定义空位">' +
      btn('insert', '插入空位', 'ghost-btn', 'custom') + '</div><h3 class="field card-title">句式预览</h3>' +
      '<div id="phrasePreview" class="sheet-text words"></div><p class="field-help">保存会更新这一条，组合里也会同步。</p>';
  }
  function manage(data, icons) {
    return '<div class="row dim-tools"><p class="field-help">例如，「场合」是维度，「通勤」是值。</p>' +
      btn('newDim', icons.plus + '添加维度', 'cta') + '</div>' +
      '<p class="field-help">点已有的值可改名或合并。数字表示使用次数。</p>' +
      data.dims.map(function (d) {
        var tags = C.values(data, d.id);
        return '<section class="dim"><header class="row"><h3 class="card-title">' + safe(d.name) +
          ' <span class="opt">' + C.impact(data, d.id).items.length + '</span></h3>' +
          btn('changeDim', '编辑维度', 'mini-action', d.id) +
          btn('newTag', icons.plus + '添加值', 'label-action', d.id, 'aria-label="给「' + safe(d.name) + '」添加值"') +
          '</header><div class="tag-list">' + (tags.map(function (v) {
            return btn('changeTag', safe(v.name) + ' <span class="opt">' + C.impact(data, v.id).items.length +
              '</span>', 'chip pick', v.id);
          }).join('') || '<span class="opt">添加第一个值后，就能在录入和筛选时选择它。</span>') + '</div></section>';
      }).join('');
  }
  function label(data, change) {
    var dim = change.type === 'dim', label = dim ? '维度名称' : '标签值';
    var list = dim ? data.dims : C.values(data, change.dim);
    var others = list.filter(function (o) { return o.id !== change.id; });
    var html = '<label class="field-label" for="newName">' +
      (dim ? '' : safe(C.byId(data.dims, change.dim).name) + ' · ') + label + '</label>' +
      '<input class="control" id="newName" aria-describedby="labelError" value="' + safe(change.name) +
      '" placeholder="' + (dim ? '例如 场合、产品' : '填写标签值') + '">' +
      '<p id="labelError" class="callout" role="alert" hidden></p>';
    if (!change.create && others.length) {
      html += '<div class="field"><label class="field-label" for="dest">将「' + safe(change.name) +
        '」合并到</label><select class="control" id="dest"><option value="">不合并</option>' +
        others.map(function (v) { return '<option value="' + safe(v.id) + '">' + safe(v.name) + '</option>'; }).join('') +
        '</select><p id="mergeHint" class="callout" hidden></p></div>';
    }
    return html;
  }
  function diffText(diff) {
    var draft = diff.draft;
    if (draft && draft.create && diff.remote.named && diff.remote.named.length && !diff.before.named.length) {
      var where = draft.type === 'dim' ? '维度' : '「' + safe(diff.remote.dims[0].name) + '」下的值';
      return '<p class="field-help words">开始编辑后，另一端已添加' + where + '「' + safe(draft.name) +
        '」。用最新版保留已有项，或按新版重做，换个名称保存。</p>';
    }
    function summary(s) {
      var names = (s.dims || []).concat(s.tags || [], s.named || []).map(function (v) { return v.name; });
      return [s.item && (s.item.files ? kinds[s.item.kind] : s.item.text), s.selected && ('已选 ' + (s.selected.join('、') || '无')),
        names.filter(function (v, i) { return names.indexOf(v) === i; }).join('、'),
        s.target && '目标 ' + s.target.name, s.impact && '影响 ' + s.impact.items.length + ' 条',
        s.impact && s.impact.repeated.length && '同名 ' + s.impact.repeated.join('、')].filter(Boolean).join(' · ') || '无';
    }
    return '<p class="field-help words">编辑时为「' + safe(summary(diff.before)) + '」\n最新版为「' +
      safe(summary(diff.remote)) + '」</p>';
  }
  W.views = { safe: safe, btn: btn, words: words, kinds: kinds, picker: picker, tools: tools, tile: tile, preview: preview,
    facts: facts, flag: flag, errors: errors,
    add: add, tagState: tagState, detail: detail, pattern: pattern, manage: manage, label: label, diffText: diffText };
})();

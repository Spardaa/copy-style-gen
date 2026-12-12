(function () {
  'use strict';
  var W = window.Workspace, M = W.media, V = W.views, btn = V.btn, safe = V.safe;
  var play = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4l13 8-13 8z"/></svg>';
  function movie(a) { return a.files.source.type.indexOf('video/') === 0; }
  function playable(a) { return a.files.clip || (a.files.source.size <= M.limit && a.files.source); }
  function art(a, urls, full) {
    if (a.temporary) return '<img class="art" alt="参考原图" src="' + safe(a.picture) + '">';
    var video = movie(a), meta = video ? a.files.cover : full ? a.files.source : a.files.thumb;
    var src = meta && urls && urls.get(meta);
    var img = src ? '<img class="art" alt="' + safe(a.name) + '" src="' + safe(src) + '"' + (!full ? ' loading="lazy"' : '') + '>' :
      '<span class="art video-placeholder">' + (video ? '视频' : '图片暂不可用') + '</span>';
    if (!video) return img;
    if (!playable(a)) return img + (full ? '<span class="tile-kind">仅可下载原件</span>' : '');
    if (!full) return img + '<span class="play">' + play + '</span>';
    return img + btn('play', play, 'play', a.id, 'aria-label="播放' + (a.files.clip ? '短预览' : '视频') + '"') +
      (a.files.clip ? '<span class="tile-kind">短预览</span>' : '');
  }
  function detail(data, a, icons, urls) {
    var video = movie(a);
    return '<div class="hero-img detail">' + art(a,urls,true) + '</div><h3 class="card-title field">' + safe(a.name) +
      '</h3><div class="pane-actions">' + (!video || a.files.cover ?
        btn('copyMedia',icons.copy + (video ? '复制封面' : '复制图片'),'act act-solid',a.id) : '') +
      btn('download','下载原件','act act-ghost',a.id) + '</div><div class="field-help" id="mediaFallback" role="status"></div>' +
      '<h3 class="field card-title">标签</h3>' + V.picker(data,a.tags);
  }
  function visual(a, chosen, icons, urls, source) {
    if (!a) return btn('jump', icons.plus + '选图片、视频或成品模版', 'slot visual-slot', 'all');
    function tab(k) {
      var template = k === 'template';
      if (!chosen[k]) return btn('jump',icons.plus + (template ? '选模版' : '选原片'),'label-action',template ? k : 'image');
      return btn('showVisual',template ? '成品模版' : source && source.temporary ? '参考原图' : source && movie(source) ? '视频' : '图片','chip pick',k,
        'aria-pressed="' + (chosen[k] === a.id) + '"');
    }
    var key = W.catalog.slot(a.kind);
    return '<div class="hero-img">' + art(a,urls,true) + '</div><div class="compose-line">' +
      tab('source') + tab('template') + '<span class="grow"></span>' +
      btn('drop',icons.x,'icon-btn remove-item',key,'aria-label="移出' + (key === 'source' ? '原片' : '成品模版') + '"') + '</div>';
  }
  function urlSet(sync) {
    var urls = {}, player, copyNumber = 0;
    function get(meta) {
      if (!meta) return '';
      try {
        if (!urls[meta.id]) urls[meta.id] = M.url(sync.blob(meta));
        return urls[meta.id];
      } catch (e) { return ''; }
    }
    function clear() {
      copyNumber++;
      if (player) { M.release(player); player = null; }
      Object.keys(urls).forEach(function (id) { URL.revokeObjectURL(urls[id]); });
      urls = {};
    }
    function start(a, button, note) {
      var src = get(playable(a));
      if (!src) return note('本机无法播放，请在详情中下载原件');
      var box = button.parentNode;
      if (player) M.release(player);
      player = document.createElement('video');
      player.className = 'art';
      player.controls = true;
      player.playsInline = true;
      player.src = src;
      player.onerror = function () { if (player === this) note('播放失败，请在详情中下载原件'); };
      box.removeChild(button);
      box.insertBefore(player,box.firstChild.nextSibling);
      var promise = player.play();
      if (promise && promise.catch) promise.catch(function () { /* 保留原生播放控件。 */ });
    }
    function download(a, cover, note) {
      var meta = cover ? a.files.cover : a.files.source, link = document.createElement('a');
      var src = get(meta);
      if (!src) return note('暂时无法下载，请稍后重试');
      link.href = src;
      var suffix = meta.type.split('/')[1].replace('quicktime','mov');
      link.download = a.name + (cover ? '-封面' : '') + '.' + suffix;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
    async function copy(a, note) {
      var number = ++copyNumber, meta = movie(a) ? a.files.cover : a.files.source;
      if (!meta) return;
      var area = document.getElementById('mediaFallback'), pending;
      try {
        if (!window.isSecureContext || !navigator.clipboard || !navigator.clipboard.write ||
            typeof ClipboardItem !== 'function') throw 'clipboard';
        pending = M.png(sync.blob(meta));
        pending.catch(function () {});
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pending })]);
        if (number === copyNumber) { area.textContent = ''; note('已复制'); }
      } catch (e) {
        if (number !== copyNumber) return;
        area.innerHTML = '设备未允许复制，可保存后使用。' + btn('saveImage',movie(a) ? '保存封面' : '保存图片','mini-action',a.id);
      }
    }
    return { get: get, clear: clear, play: start, download: download, copy: copy,
      pause: function () { if (player) player.pause(); } };
  }

  function input(kind, icon) {
    var accept = kind === 'template' ? 'image/*,video/*' : kind + '/*';
    var help = kind === 'template' ? '选择做好的图片或视频，也可以拖到这里' : '点击选择文件，或拖到这里';
    return '<p class="field-help">' + (kind === 'video' ? '' :
      '选图后将缩小副本与颜色、风格候选发给看图模型，可能产生费用。图片限 50 MB。') +
      (kind === 'image' ? '' : '视频限 2 GB，标签手选，视频和封面不发给模型。') +
      '</p><input type="file" id="localFile" accept="' + accept + '" hidden>' +
      '<input type="file" id="clipFile" accept="video/*" hidden>' +
      '<div id="fileArea">' + btn('file',icon + '<strong>上传' + V.kinds[kind] + '</strong><span>' + help + '</span>', 'slot pick-area') + '</div>' +
      '<div id="fileState" role="status" class="field-help"></div><div id="shortVideo"></div>' +
      '<label class="field field-label" for="entryName">素材名称</label><input class="control" id="entryName" placeholder="默认使用文件名">';
  }
  function selected(entry) {
    var a = entry.asset, src = entry.url;
    var content = src ? '<img class="art" alt="" src="' + safe(src) + '">' :
      '<span class="art video-placeholder">' + (a ? a.video ? '视频' : '图片' : '') + '</span>';
    if (entry.playUrl) content = '<video class="art" controls playsinline preload="none" src="' + safe(entry.playUrl) +
      '"' + (src ? ' poster="' + safe(src) + '"' : '') + '></video>';
    var big = a && a.video && a.source.size > M.limit;
    document.getElementById('fileArea').innerHTML = '<div class="asset-file"><div class="hero-img">' + content +
      '</div><div class="grow"><p class="field-help">' + safe(entry.filename) + '</p>' +
      (entry.recovered ? '' : btn('file','换一个文件')) + '</div></div>';
    document.getElementById('fileState').textContent = entry.message || '';
    document.getElementById('shortVideo').innerHTML = big && !entry.busy ?
      '<div class="field-help">' + (a.clip ? '已配短预览 · ' + (a.clip.size / 1048576).toFixed(2) + ' MB' :
        '没有短预览，存入后只能' + (a.cover ? '看封面和' : '') + '下载原件。') + '</div>' +
      (entry.recovered && a.clip ? '' : btn('clip',a.clip ? '换短预览' : '另选短片（最多 30 MB）','mini-action')) +
      (a.clip ? '' : '<label class="field-help"><input id="allowOriginal" type="checkbox"' +
        (entry.allow ? ' checked' : '') + '> 仍要保存原件</label>') : '';
  }
  function inventory(rows) {
    var labels = { source: '原件', thumb: '小图', cover: '封面', clip: '短预览' };
    return rows.map(function (g) {
      return '<section class="dim"><h3 class="card-title">' + V.kinds[g.kind] + ' · ' +
        (g.plan[0].size / 1048576).toFixed(2) + ' MB</h3><p class="field-help">' +
        safe(new Date(g.created).toLocaleString()) + ' · ' + (g.missing.length ?
          '缺少' + g.missing.map(function (k) { return labels[k]; }).join('、') : '文件齐全') + '</p>' +
        (g.pending ? '待核对' : btn('recover','继续登记','label-action',g.operationId)) + '</section>';
    }).join('') || '<p class="field-help">本页暂无未登记文件。</p>';
  }
  W.mediaView = { inventory: inventory, urls: urlSet, art: art, detail: detail, visual: visual, input: input, selected: selected, movie: movie };
})();

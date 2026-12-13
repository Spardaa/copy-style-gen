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
    if (meta && urls && urls.image) img = urls.image(meta,'class="art" alt="' + safe(a.name) + '"');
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
        btn('copyMedia',icons.copy + (video ? '复制封面' : '复制图片'),'act act-solid',a.id,'id="mediaCopy"') : '') +
      btn('download','下载原件','act act-ghost',a.id,'id="mediaDownload"') + '</div><div class="field-help" id="mediaFallback" role="status"></div>' +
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
  var imageNumber = 0;
  function urlSet(sync,thumbs) {
    var urls = {}, player, copyNumber = 0, generation = 0, fetching = {};
    var requests = {}, loaded = {}, prepared;
    function shared(meta) {
      return thumbs && sync.fetchBlob && (meta.role === 'thumb' || meta.role === 'cover');
    }
    function ready(meta) {
      if (shared(meta)) return thumbs.ready(meta);
      return sync.fetchBlob ? loaded[meta.id] : sync.blob(meta);
    }
    function obtain(meta) {
      if (shared(meta)) return thumbs.obtain(meta);
      var current = generation;
      if (!sync.fetchBlob) return Promise.resolve(sync.blob(meta));
      if (!fetching[meta.id]) {
        var controller = typeof AbortController === 'function' && new AbortController();
        if (controller) requests[meta.id] = controller;
        fetching[meta.id] = sync.fetchBlob(meta,controller && controller.signal).then(function (blob) {
          if (generation === current) delete requests[meta.id];
          if (generation !== current) throw 'cancelled';
          loaded[meta.id] = blob;
          return blob;
        },function () {
          if (generation === current) { delete requests[meta.id]; delete fetching[meta.id]; }
          throw 'read';
        });
      }
      return fetching[meta.id];
    }
    function image(meta,attrs) {
      if (shared(meta)) return thumbs.image(meta,attrs);
      var key = 'cos-img-' + (++imageNumber), current = generation;
      obtain(meta).then(function (blob) {
        var node = document.getElementById(key);
        if (current !== generation || !node) return;
        if (!urls[meta.id]) urls[meta.id] = M.url(blob);
        node.src = urls[meta.id];
      }).catch(function () {
        var node = document.getElementById(key);
        if (current === generation && node) node.alt = '取回失败，请刷新重试';
      });
      return '<img id="' + key + '" ' + attrs + '>';
    }
    function get(meta) {
      if (!meta || sync.fetchBlob) return '';
      try {
        if (!urls[meta.id]) urls[meta.id] = M.url(sync.blob(meta));
        return urls[meta.id];
      } catch (e) { return ''; }
    }
    function clear() {
      generation++;
      Object.keys(requests).forEach(function (id) { requests[id].abort(); });
      requests = {};
      fetching = {};
      loaded = {};
      prepared = null;
      copyNumber++;
      if (player) { M.release(player); player = null; }
      Object.keys(urls).forEach(function (id) { URL.revokeObjectURL(urls[id]); });
      urls = {};
    }
    async function start(a, button, note) {
      var meta = playable(a), src = get(meta), current = generation;
      if (sync.fetchBlob && meta && !button.disabled) {
        button.disabled = true;
        try {
          var blob = await obtain(meta);
          if (current !== generation) return;
          src = urls[meta.id] = M.url(blob);
        } catch (e) {
          if (current !== generation) return;
          button.disabled = false;
          return note('视频取回失败，请检查网络和云端授权后重试。');
        }
      }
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
    function canCopy() {
      try {
        return window.isSecureContext && typeof ClipboardItem === 'function' &&
          navigator.clipboard && typeof navigator.clipboard.write === 'function' &&
          (typeof ClipboardItem.supports !== 'function' || ClipboardItem.supports('image/png'));
      } catch (e) { return false; }
    }
    function canShare() {
      try { return window.isSecureContext && typeof File === 'function' && typeof navigator.share === 'function'; }
      catch (e) { return false; }
    }
    function asPNG(blob) {
      return blob.type === 'image/png' ? blob : M.png(blob);
    }
    // 仅在详情准备图片或封面。复用正在取回的同一份文件，兼容只接受 Blob 的剪贴板。
    function prepare(a) {
      var video = movie(a), meta = video ? a.files.cover : a.files.source, current = generation;
      if (!meta) return;
      if (!video && sync.fetchBlob && canShare()) {
        var downloadButton = document.getElementById('mediaDownload');
        downloadButton.disabled = true;
        var enable = function () { if (current === generation) downloadButton.disabled = false; };
        obtain(meta).then(enable,enable);
      }
      if (!canCopy()) return;
      var button = document.getElementById('mediaCopy');
      button.disabled = true;
      prepared = { id: meta.id };
      return obtain(meta).then(function (blob) {
        if (current === generation) return asPNG(blob);
      }).then(function (png) {
        if (current !== generation) return;
        prepared.blob = png;
        button.disabled = false;
      }, function () {
        if (current === generation) button.disabled = false;
      });
    }
    function saveLink(meta, name, note) {
      var link;
      try {
        var src = sync.download ? sync.download(meta) : get(meta);
        if (!src) throw 'download';
        link = document.createElement('a');
        link.referrerPolicy = 'no-referrer';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.href = src;
        link.download = name;
        document.body.appendChild(link);
        link.click();
      } catch (e) { note('暂时无法下载，请稍后重试'); }
      finally { if (link && link.parentNode) link.parentNode.removeChild(link); }
    }
    async function download(a, cover, note, button) {
      var meta = cover ? a.files.cover : a.files.source, current = generation;
      var suffix = meta.type.split('/')[1].replace('quicktime','mov');
      var name = a.name + (cover ? '-封面' : '') + '.' + suffix;
      if (!canShare() || (button && button.directDownload)) return saveLink(meta,name,note);
      try {
        var blob = ready(meta);
        if (!blob) {
          // 不预取视频，也不把大原片整份读入内存。短视频按需取回后由下一次点击发起分享。
          if (!sync.fetchBlob || !button || !movie(a) || cover || meta.size > M.limit) return saveLink(meta,name,note);
          button.disabled = true;
          button.textContent = '正在取回原件…';
          await obtain(meta);
          if (current !== generation) return;
          button.disabled = false;
          button.textContent = '分享原件';
          return note('原件已就绪，点「分享原件」选择存储位置');
        }
        var data = { files: [new File([blob],name,{ type:meta.type })] };
        if (typeof navigator.canShare === 'function' && !navigator.canShare(data)) return saveLink(meta,name,note);
        await navigator.share(data);
      } catch (e) {
        if (current !== generation || (e && e.name === 'AbortError')) return;
        // 分享可能已消耗本次点击授权。保留直接下载入口，便于弹窗被拦时再点。
        if (button) {
          button.disabled = false;
          button.directDownload = true;
          button.textContent = cover ? '直接下载封面' : '直接下载原件';
        }
        saveLink(meta,name,note);
      }
    }
    async function showImage(a, meta, area, number) {
      var save = btn('saveImage',movie(a) ? '保存封面' : '保存图片','mini-action',a.id);
      area.textContent = '正在准备大图…';
      try {
        var blob = await obtain(meta);
        if (number !== copyNumber) return;
        if (!urls[meta.id]) urls[meta.id] = M.url(blob);
        area.innerHTML = '长按图片可以拷贝或存储' + save +
          '<img class="press-image" alt="' + (movie(a) ? '视频封面' : '原图') + '" src="' + safe(urls[meta.id]) + '">';
        if (area.scrollIntoView) area.scrollIntoView({block:'start'});
      } catch (e) {
        if (number === copyNumber) area.innerHTML = '图片暂时无法显示，请重试。' + save;
      }
    }
    async function copy(a, note) {
      var number = ++copyNumber, meta = movie(a) ? a.files.cover : a.files.source;
      if (!meta) return;
      var area = document.getElementById('mediaFallback');
      if (!canCopy()) return showImage(a,meta,area,number);
      try {
        var png = prepared && prepared.id === meta.id ? prepared.blob : ready(meta);
        if (!png || png.type !== 'image/png') throw 'clipboard';
        // 调用 write 前不能等待解码、网络或其他异步工作。
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        if (number === copyNumber) { area.textContent = ''; note('已复制'); }
      } catch (e) {
        if (number === copyNumber) return showImage(a,meta,area,number);
      }
    }
    return { obtain:obtain, ready:ready, prepare:prepare, get: get, image:sync.fetchBlob && image, clear: clear, play: start, download: download, copy: copy,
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
      var size = g.plan[0].size, when = isFinite(g.created) ? new Date(g.created).toLocaleString() : '时间未知';
      return '<section class="dim"><h3 class="card-title">' + (g.unknown ? '类型未知' : V.kinds[g.kind]) + ' · ' +
        (isFinite(size) ? (size / 1048576).toFixed(2) + ' MB' : '大小未知') + '</h3><p class="field-help">' +
        safe(when) + ' · ' + (g.unknown ? '缺件情况未知' : g.missing.length ?
          '缺少' + g.missing.map(function (k) { return labels[k]; }).join('、') : '文件齐全') + '</p>' +
        (g.cloud && !g.pending ? '尚未登记，其他设备的提交状态待核对。' : '') +
        (g.pending ? '待核对' + (g.reselect ? btn('reselect','重选原件并核对','label-action',g.operationId) : '') : btn('recover','继续登记','label-action',g.operationId)) + '</section>';
    }).join('') || '<p class="field-help">暂无未登记文件。</p>';
  }
  W.mediaView = { inventory: inventory, urls: urlSet, art: art, detail: detail, visual: visual, input: input, selected: selected, movie: movie };
})();

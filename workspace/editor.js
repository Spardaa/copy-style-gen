// 一个编辑抽屉对应一份会话。暂离时保留该会话，后来的草稿不复用它的操作编号。
(function () {
  'use strict';
  var W = window.Workspace, C = W.catalog, V = W.views, btn = V.btn;
  function $(id) { return document.getElementById(id); }

  W.createEditor = function (api, ui) {
    var sync = ui.sync, icons = ui.icons, body = $('sheetBody'), foot = $('sheetFoot');
    var M = W.media, drafts = {}, entry, item, labelForm, op;

    function tagView(d) {
      if (!ui.active(session) || !entry || d !== entry.draft) return;
      $('tagState').innerHTML = V.tagState(d) +
        (api.configure && d.status === 'failed' ? btn('configure', '设置模型接口', 'mini-action') : '');
      $('draftTags').innerHTML = V.picker(ui.data(), d.selected());
      foot.querySelector('.cta').disabled = (C.media(entry.kind) ? !selectable(entry) : !C.validText(entry.kind, d.text)) || ['editable','manual'].indexOf(d.status) < 0;
      if (op.result.state === 'readonly') return;
      if (d.status === 'failed') sync.progress(op, 'failed');
      else {
        if (op.result.state === 'failed') sync.retry(op);
        sync.progress(op, d.status === 'tagging' ? 'tagging' : 'editable');
      }
    }
    function selectable(e) {
      return e.asset && !e.busy && (!e.asset.video || e.asset.source.size <= M.limit || e.asset.clip || e.allow);
    }
    function releasePlayer(e) {
      if (e.player) { M.release(e.player); e.player = null; }
      if (e.playUrl) URL.revokeObjectURL(e.playUrl);
      e.playUrl = '';
    }
    function display(e) {
      if (!ui.active(session) || e !== entry) return;
      var playable = e.asset && e.asset.video && (e.asset.clip || (e.asset.source.size <= M.limit && e.asset.source));
      releasePlayer(e);
      if (playable && !e.busy) {
        try { e.playUrl = M.url(playable); } catch (err) {}
      }
      W.mediaView.selected(e);
      if (e.playUrl) e.player = $('fileArea').querySelector('video');
      if ($('allowOriginal')) $('allowOriginal').onchange = function () {
        e.allow = this.checked;
        tagView(e.draft);
      };
      tagView(e.draft);
    }
    function removePreview(e) {
      M.cancel(e.job);
      e.job = null;
      releasePlayer(e);
      if (e.url) URL.revokeObjectURL(e.url);
      e.url = '';
    }
    function preview(e) {
      var blob = e.asset.thumb || e.asset.cover;
      if (blob) {
        try { e.url = M.url(blob); } catch (err) {}
      }
    }
    async function pick(e, file, clip) {
      if (!file || !ui.active(session) || entry !== e || (e.recovered && !clip)) return;
      if (clip) M.cancel(e.job);
      else {
        removePreview(e);
        e.asset = null;
        e.allow = false;
        e.filename = file.name || V.kinds[e.kind];
        e.draft.video = false;
        e.draft.photo('');
        if (!e.customName) $('entryName').value = e.name = e.filename.replace(/\.[^.]+$/,'');
      }
      var job = e.job = {};
      e.busy = true;
      e.message = '正在检查文件…';
      display(e);
      try {
        var asset = await M.prepare(file,clip ? 'clip' : e.kind,job,function (text) {
          if (e.job === job) { e.message = text; display(e); }
        });
        if (e.job !== job) return;
        e.busy = false;
        e.message = '';
        if (clip) {
          e.asset.clip = asset.source;
          e.allow = false;
        } else {
          e.asset = asset;
          preview(e);
          e.draft.video = asset.video;
          if (asset.video) e.draft.manualMode();
          else e.draft.photo(asset.small);
        }
      } catch (err) {
        if (e.job !== job) return;
        e.busy = false;
        e.message = M.message(err);
      }
      display(e);
    }
    function bindFile(e) {
      var input = $('entryName');
      input.value = e.name || '';
      input.oninput = function () { e.customName = !!this.value.trim(); e.name = this.value; };
      ['localFile','clipFile'].forEach(function (id) {
        $(id).onchange = function () { pick(e,this.files[0],id === 'clipFile'); this.value = ''; };
      });
      var area = $('fileArea');
      area.ondragover = function (event) {
        event.preventDefault();
        if (area.firstChild) area.firstChild.classList.add('is-dropping');
      };
      area.ondragleave = function () { if (area.firstChild) area.firstChild.classList.remove('is-dropping'); };
      area.ondrop = function (event) {
        event.preventDefault();
        area.ondragleave();
        pick(e,event.dataTransfer.files[0],false);
      };
      if (e.filename) display(e);
      else tagView(e.draft);
    }
    async function recover(result) {
      var e = entry = drafts[result.kind] = { kind: result.kind, id: result.op.itemIds[0],
        op: result.op, draft: W.draft(ui.data(),api.tag,tagView), asset: result.asset, recovered: true,
        filename: result.op.hasSource ? '已上传原件' : '已核对原件，保存时补传缺块', name: V.kinds[result.kind], busy: true, message: '核对原件和缺件中…' };
      op = e.op;
      add(e.kind);
      var job = e.job = {};
      if (result.missing.length) {
        try {
          var built = await M.prepare(e.asset.source,e.kind,job);
          if (job.cancelled) return;
          result.missing.forEach(function (key) { if (built[key]) e.asset[key] = built[key]; });
        } catch (err) {
          if (job.cancelled) return;
          if (!e.asset.video) { e.message = M.message(err); display(e); return; }
        }
      }
      e.message = '请补充名称和标签，确认后继续登记。';
      e.busy = false;
      preview(e);
      e.draft.video = e.asset.video;
      e.draft.manualMode();
      display(e);
    }
    function saveFile(e) {
      if (!selectable(e)) return;
      if (!ui.ready()) return ui.note('请等待读取完成或刷新后重试');
      if (op.result.state === 'readonly' || (!op.plan && !sync.attach(op,e.asset))) return ui.note('无法生成安全编号，已停止写入');
      if (e.player) e.player.pause();
      var name = (e.name || '').trim() || e.filename || V.kinds[e.kind];
      ui.submit(op,{ type: 'item', create: true, item: { kind: e.kind, id: e.id, tags: e.draft.selected(),
        name: name.replace(/[\r\n\u2028\u2029]/g,' ') } });
    }
    function add(kind) {
      if (!ui.ready()) return;
      if (!drafts[kind]) {
        var id = W.uid();
        drafts[kind] = { kind: kind, id: id, op: sync.begin(ui.data(), [id]), draft: W.draft(ui.data(), api.tag, tagView) };
      }
      if (entry) releasePlayer(entry);
      entry = drafts[kind];
      op = entry.op;
      ui.show('add', '存入素材', V.add(kind,icons.picture), btn('close', '取消') + btn('saveItem', '存入积累库', 'cta'));
      if (C.media(kind)) return bindFile(entry);
      var draft = entry.draft;
      $('entryName').value = draft.text;
      $('entryName').oninput = function () { draft.input(this.value); };
      tagView(draft);
    }
    function saveItem() {
      var d = entry.draft;
      if (['editable','manual'].indexOf(d.status) < 0) return;
      if (C.media(entry.kind)) return saveFile(entry);
      if (!C.validText(entry.kind, d.text)) return;
      ui.submit(op, { type: 'item', create: true, item: { id: entry.id, kind: entry.kind, tags: d.selected(),
        text: d.text, original: d.text } });
    }
    function configure() {
      $('sheet').hidden = true;
      api.configure(function () {
        $('sheet').hidden = false;
        ui.fitSheet();
        ui.focus(body.querySelector('[data-do="recognize"]'));
      });
    }
    function showIfRemoved() {
      if (C.byId(ui.data().items, item.id)) return false;
      ui.urls.clear();
      ui.show('removed', '条目已移除', '<p role="status">这一条已在另一台设备上移除。</p>', btn('close', '关闭'));
      return true;
    }
    function detail(a) {
      if (a) {
        item = C.copy(a);
        op = sync.begin(ui.data(), [a.id]);
      } else if (showIfRemoved()) return;
      ui.urls.clear();
      ui.show('detail', V.kinds[item.kind] + '详情', V.detail(op.base, item, icons, ui.urls),
        btn('removeItem', '移除') + btn('saveTags', '保存标签') +
        btn('chooseDetail', ui.chosen(item) ? '移出组合' : '加入组合', 'cta'));
      if (item.files) ui.urls.prepare(item);
    }
    function removeItem() {
      if (!ui.ready()) return ui.note('请等待读取完成或刷新后重试');
      var scope = sync.cloud ? '同步后，这一条会从所有设备的积累库中消失。云端的文件会保留，不会删除。' :
        '只从本页暂存中移除，不影响其他设备，也不会删除云端文件。';
      if (window.confirm('确认移除这条' + V.kinds[item.kind] + '吗？' + scope)) {
        ui.submit(op, { type: 'remove', id: item.id });
      }
    }
    function saveDetail(text, chooseAfter, pattern) {
      var change = C.copy(item);
      change.text = text;
      if (chooseAfter && C.same(change, C.byId(op.base.items, item.id))) { ui.close(); ui.choose(change); return; }
      ui.submit(op, { type: 'item', item: change }, function () {
        if (showIfRemoved()) return;
        if (chooseAfter) ui.choose(change);
        if (!chooseAfter && (text !== item.text || pattern)) detail(C.byId(ui.data().items, item.id));
        else ui.close();
      });
    }
    function phrase() {
      ui.show('phrase', V.kinds[item.kind] + '转句式', V.pattern(op.base),
        btn('backDetail', '取消') + btn('savePhrase', '保存句式', 'cta'));
      var area = $('pattern');
      area.value = item.text;
      area.oninput = function () { $('phrasePreview').innerHTML = V.words(area.value); };
      area.oninput();
      area.focus();
    }
    function insert(id) {
      var value = id === 'custom' ? $('fieldName').value.trim() : C.byId(op.base.dims, id).name;
      if (!value || /[{}\r\n]/.test(value)) return ui.note('请填入空位名称，不需要花括号');
      var area = $('pattern'), start = area.selectionStart, str = '{' + value + '}';
      area.value = area.value.slice(0, start) + str + area.value.slice(area.selectionEnd);
      area.focus();
      if (area.setSelectionRange) area.setSelectionRange(start + str.length, start + str.length);
      area.oninput();
    }
    function savePhrase() {
      var text = $('pattern').value;
      if (!C.phrase(text)) return ui.note('请插入完整的空位，例如 {颜色}');
      if (!C.validText(item.kind, text)) return ui.note('标题请保持一行');
      saveDetail(text, false, true);
    }

    function manage(created) {
      labelForm = null;
      ui.show('manage', '标签管理', V.manage(ui.data(), icons), btn('close', '完成'));
      if (created) {
        // 长列表中也直接回到新建项。建好维度后可以接着为它添加第一个值。
        var action = created.type === 'dim' ? 'newTag' : 'changeTag';
        var target = body.querySelector('[data-do="' + action + '"][data-id="' + created.id + '"]');
        if (target) {
          if (target.scrollIntoView) target.scrollIntoView({ block: 'nearest' });
          ui.focus(target);
        }
      }
    }
    function labelError(message) {
      $('labelError').textContent = message;
      $('labelError').hidden = !message;
      $('newName').setAttribute('aria-invalid', String(!!message));
      if (message) $('newName').focus();
    }
    function label(action, id) {
      var data = ui.data(), dim = /Dim$/.test(action), fresh = /^new/.test(action);
      var old = fresh ? null : C.byId(dim ? data.dims : data.values, id);
      var c = { type: dim ? 'dim' : 'tag', create: fresh, id: fresh ? W.uid() : id,
        dim: dim ? null : fresh ? id : old.dim, name: fresh ? '' : old.name };
      op = sync.begin(data);
      labelForm = { change: c, action: action, id: id };
      ui.show('label', (fresh ? '添加' : '编辑') + (dim ? '维度' : '值'), V.label(data, c),
        btn('manage', '返回') + btn('saveLabel', '保存', 'cta'));
      $('newName').oninput = function () { labelError(''); };
      if (fresh) $('newName').onkeydown = function (e) {
        if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.repeat || !ui.active(session)) return;
        e.preventDefault();
        saveLabel();
      };
      $('newName').focus();
      if ($('dest')) $('dest').onchange = function () {
        var key = this.value, hint = $('mergeHint');
        labelError('');
        $('newName').disabled = !!key;
        hint.hidden = !key;
        foot.querySelector('.cta').textContent = key ? '确认合并' : '保存';
        if (!key) return;
        var impact = C.impact(op.base, id, key);
        hint.textContent = '将「' + old.name + '」合并到「' + this.options[this.selectedIndex].text +
          '」，影响 ' + impact.items.length + ' 条素材。重名项' + (impact.repeated.length ? '将归一为 ' + impact.repeated.join('、') : '无') + '。';
      };
    }
    function saveLabel() {
      var c = labelForm.change;
      c.name = $('newName').value.trim();
      c.target = $('dest') && $('dest').value;
      if (!c.target && !c.name) return labelError(c.type === 'dim' ? '请填写维度名称' : '请填写标签值');
      if (!c.id) return ui.note('无法生成安全编号，已停止写入');
      try { C.apply(op.base, c); }
      catch (e) {
        if (e !== 'duplicate') return ui.note('请检查名称和合并目标');
        var message = c.type === 'dim' ? '已有同名维度' : '这个维度下已有同名值';
        return labelError(message + (c.create ? '，请换个名称或使用已有项。' : '，请改名或选择合并。'));
      }
      ui.submit(op, c, function () { manage(c.create ? c : null); });
    }
    function reconcile(mode) {
      if (mode === 'detail' && item) showIfRemoved();
      Object.keys(drafts).forEach(function (k) { drafts[k].draft.reconcile(ui.data()); });
    }
    function redo() {
      var data = ui.data();
      if (op.change.type === 'remove') {
        if (!op.result.differences.remote.item) return ui.close();
        op = sync.begin(op.conflictBase, [item.id], null, false, op.operationId);
        ui.submit(op, { type: 'remove', id: item.id });
      } else if (labelForm) {
        var name = labelForm.change.name;
        label(labelForm.action, C.resolve(data, labelForm.id));
        $('newName').value = name;
      } else if (entry) {
        if (entry.op.plan) {
          sync.rebase(entry.op,data);
          entry.recovered = true;
        } else entry.op = sync.begin(data, [entry.id]);
        add(entry.kind);
        reconcile();
      } else {
        var latest = C.byId(data.items, item.id);
        if (latest) detail(latest);
        else ui.close();
      }
    }
    function dispose() {
      if (op && (op.result.next.indexOf('cancel') >= 0 || (op.plan && op.result.state === 'conflict'))) sync.cancel(op);
      Object.keys(drafts).forEach(function (k) { removePreview(drafts[k]); drafts[k].draft.close(); });
    }
    function handle(act, id, b) {
      switch (act) {
        case 'file': $('localFile').click(); break;
        case 'clip': $('clipFile').click(); break;
        case 'tag':
          if (entry) {
            entry.draft.toggle(id);
            ui.focus(body.querySelector('[data-do="tag"][data-id="' + id + '"]'));
          } else {
            ui.toggle(item.tags, id);
            b.setAttribute('aria-pressed', String(item.tags.indexOf(id) >= 0));
          }
          break;
        case 'addType':
          if (id !== entry.kind) { add(id); ui.focus(body.querySelector('[aria-selected="true"]')); }
          break;
        case 'configure': configure(); break;
        case 'recognize': entry.draft.recognize(); break;
        case 'manual': entry.draft.manualMode(); break;
        case 'undo': entry.draft.undo(); break;
        case 'saveItem': saveItem(); break;
        case 'backDetail': detail(); break;
        case 'removeItem': removeItem(); break;
        case 'chooseDetail': saveDetail(item.text, true); break;
        case 'saveTags': saveDetail(item.text); break;
        case 'restoreText': saveDetail(item.original); break;
        case 'phrase': phrase(); break;
        case 'insert': insert(id); break;
        case 'savePhrase': savePhrase(); break;
        case 'manage': manage(); break;
        case 'newDim': case 'changeDim': case 'newTag': case 'changeTag': label(act, id); break;
        case 'saveLabel': saveLabel(); break;
      }
    }
    var session = { add: add, recover: recover, detail: detail, manage: manage, handle: handle, dispose: dispose, redo: redo, reconcile: reconcile,
      addDimension: function () { label('newDim', ''); } };
    return session;
  };
})();

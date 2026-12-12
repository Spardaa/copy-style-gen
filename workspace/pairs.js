// 一张结果卡的一次点击只创建一份快照。直存不占用抽屉，失败和手改复用原提交会话。
(function () {
  'use strict';
  var W = window.Workspace, C = W.catalog, V = W.views, btn = V.btn;
  function $(id) { return document.getElementById(id); }
  var kinds = ['title','body'];
  function part(kind, text) {
    return '<section class="pair-part" data-part="' + kind + '"><h3 class="card-title">' +
      (kind === 'title' ? '标题' : '正文') + '</h3><div class="words sheet-text">' + V.words(text) +
      '</div><div id="pair-' + kind + '"></div></section>';
  }
  function bind(api, ui, card, copy, style) {
    card.insertAdjacentHTML('beforeend','<div class="pair-actions">' +
      '<button class="act act-ghost" type="button" data-action="store">' + ui.icons.plus + '<span>存入积累库</span></button>' +
      '<button class="mini-action" type="button" data-action="editTags" aria-haspopup="dialog">先改标签</button>' +
      '<button class="mini-action" type="button" data-action="viewPair" hidden>查看</button>' +
      '<span class="field-help" role="status"></span></div>');
    var main = card.querySelector('[data-action="store"]'), edit = card.querySelector('[data-action="editTags"]');
    var view = card.querySelector('[data-action="viewPair"]'), hint = card.querySelector('.pair-actions .field-help');
    var label = main.querySelector('span'), busy, receipt, resume, receipts = Object.create(null);
    var fee = '两种存法都会将标题和正文发给模型打标，可能产生模型费用。';
    function live() { return $('results').contains(card); }
    function reset() {
      busy = false;
      resume = null;
      main.disabled = !!receipt;
      label.textContent = receipt ? '已存入' : '存入积累库';
      edit.hidden = edit.disabled = !!receipt;
      view.hidden = !receipt;
      hint.textContent = receipt ? (ui.sync.cloud ? '已存入云端。' : '本页暂存，刷新即清空。') + '可在积累库的条目详情中修改标签。' : fee;
    }
    function open(direct, button) {
      if (receipt || busy || !live() || button.disabled) return;
      if (resume) return resume();
      var snapshot = { title: copy.title, body: copy.lines.slice().join('\n'), style: style, facts: card.factNotices.slice() };
      if (!C.validText('title',snapshot.title) || !C.validText('body',snapshot.body)) {
        hint.textContent = '标题和正文需要都有内容，请换一条再存。';
        return;
      }
      ui.focus(button);
      busy = main.disabled = edit.disabled = true;
      hint.textContent = '读取中…';
      return begin(snapshot, direct, button);
    }
    main.onclick = function () { return open(true,main); };
    edit.onclick = function () { return open(false,edit); };
    view.onclick = function () { if (receipt && live()) ui.view(receipt); };
    reset();

    async function begin(snap, direct, button) {
      var epoch = ui.epoch(), data = await ui.ensure();
      if (epoch !== ui.epoch()) return;
      if (!live()) return;
      if (!data) { reset(); hint.textContent = '读取失败，请刷新积累库后重试。'; return; }
      var sync = ui.sync, ids = [W.uid(), W.uid()], op = sync.begin(data,ids);
      if (op.result.state === 'readonly') { reset(); hint.textContent = '无法生成安全编号，已停止写入。'; return; }
      var status, error, revision = 0, closed = false, drafts = {};
      var session = { handle: handle, dispose: dispose, reconcile: reconcile, redo: redo,
        suspend: suspend, reopen: reopen };
      kinds.forEach(function (kind) {
        var d = drafts[kind] = W.draft(data,api.tag,function () {});
        d.manual = [data.styles[snap.style]];
      });
      // 两个返回入口共用工作台暂存的同一笔提交，只有重新核对才读取结果。
      function suspend() {
        if (!live()) return;
        busy = main.disabled = false;
        label.textContent = '继续核对';
        hint.textContent = '标题和正文的存入结果待确认。';
        resume = function () { ui.resumePending(op.operationId, main); };
        return main;
      }
      function reopen() {
        resume = null;
        busy = main.disabled = true;
      }
      function dispose() {
        closed = true;
        revision++;
        kinds.forEach(function (k) { drafts[k].close(); });
        if (op.result.next.indexOf('cancel') >= 0) sync.cancel(op);
        if (live()) reset();
      }
      function saved() {
        receipt = ids.slice();
        if (ui.scope()) receipts[ui.scope()] = receipt;
        if (ui.active(session)) ui.close();
        else dispose();
        if (live()) ui.focus(view);
      }
      function change() {
        return { type: 'pair', items: kinds.map(function (kind,i) {
          return { id: ids[i], kind: kind, text: snap[kind], original: snap[kind], tags: drafts[kind].selected(),
            origin: { style: snap.style, operationId: op.operationId, facts: snap.facts.slice() } };
        }) };
      }
      function update() {
        if (!ui.active(session)) return;
        var machine = drafts.title.automatic.length + drafts.body.automatic.length;
        var msg = '填标签中…';
        if (status === 'failed') {
          msg = V.errors[error] + (api.configure ? btn('configure','设置 → 模型接口','mini-action') : '') +
            btn('recognize','重试','mini-action') + btn('manual','改为手动保存','mini-action');
        } else if (status === 'editable' || status === 'manual') {
          msg = status === 'manual' ? '手动选择标签' : '没有自动填入的颜色，可手选';
          if (machine) msg = '已自动填入 ' + machine + ' 项' + btn('undo','撤销自动填入','mini-action');
          msg += btn('recognize','重新识别','mini-action');
        }
        $('tagState').innerHTML = msg;
        kinds.forEach(function (k) {
          $('pair-' + k).innerHTML = V.picker(data, drafts[k].selected());
        });
        $('sheetFoot').querySelector('[data-do="savePair"]').disabled = status !== 'editable' && status !== 'manual';
      }
      function display(submitted) {
        if (ui.epoch() !== epoch || !live() || closed) return;
        if (!ui.open(session,button)) {
          // 用户已经去做别的事，保留原任务供回来继续，不能挤掉另一个抽屉。
          busy = main.disabled = false;
          label.textContent = submitted ? '继续核对' : '继续编辑';
          hint.textContent = '标题和正文尚待处理。';
          resume = function () { busy = main.disabled = true; resume = null; display(submitted); };
          return;
        }
        ui.show('pair','存入积累库','<p class="field-help">生成风格 · ' + (snap.style === 'vivid' ? '显色' : '日常') +
          '。两条一起保存' + (sync.cloud ? '到云端。' : '，仅在本页暂存，刷新即清空。') + '</p>' + V.facts({origin:snap}) +
          '<div id="tagState" class="field-help" role="status"></div>' + part('title',snap.title) + part('body',snap.body),
          btn('close','取消') + btn('savePair','保存','cta','','disabled'));
        if (submitted) {
          update();
          return ui.resume({ op:op, done:saved });
        }
        reconcile();
        update();
      }
      function reconcile() {
        var next = ui.data();
        if (!next || C.same([data.dims,data.values],[next.dims,next.values])) return false;
        revision++;
        data = next;
        kinds.forEach(function (k) { drafts[k].remap(data); });
        status = 'failed';
        error = 'changed';
        sync.progress(op,'failed');
        update();
        return true;
      }
      function redo() {
        op = sync.begin(ui.data(),ids);
        display(false);
      }
      async function recognize(autoSave) {
        var ticket = ++revision, candidates = C.candidates(data), engine = window.PromptEngine, result;
        kinds.forEach(function (k) { drafts[k].automatic = []; });
        status = 'tagging';
        if (op.result.state === 'failed') sync.retry(op);
        sync.progress(op,'tagging');
        hint.textContent = '填标签中…';
        update();
        try {
          var raw = await api.tag(engine.buildPairTagMessages(snap.title,snap.body,candidates),false);
          if (closed || ticket !== revision) return;
          result = engine.parsePairTags(raw,candidates);
        } catch (e) {
          if (closed || ticket !== revision) return;
          error = typeof e === 'string' && Object.prototype.hasOwnProperty.call(V.errors,e) ? e : 'service';
        }
        if (ui.epoch() !== epoch) return;
        if (!live()) {
          if (ui.active(session)) ui.close();
          else dispose();
          return;
        }
        if (reconcile()) { if (autoSave) display(false); return; }
        if (!result) {
          status = 'failed';
          sync.progress(op,'failed');
          if (autoSave) display(false);
          else update();
          return;
        }
        kinds.forEach(function (k) { drafts[k].fill(result[k]); });
        status = 'editable';
        sync.progress(op,'editable');
        if (!autoSave) { hint.textContent = '待保存'; update(); return; }
        hint.textContent = '登记中…';
        var report = await sync.save(op,change());
        if (ui.epoch() !== epoch) return;
        if (report.state === 'saved') {
          ui.refresh();
          saved();
        } else display(true);
      }
      function handle(act, id, b) {
        if (closed) return;
        if (act === 'configure') return ui.configure();
        if (act === 'recognize' && status !== 'tagging') return recognize(false);
        if (act === 'manual' && status === 'failed') {
          sync.retry(op);
          status = 'manual';
        }
        if (act === 'undo') kinds.forEach(function (k) { drafts[k].undo(); });
        if (act === 'tag') {
          var kind = b.closest('[data-part]').dataset.part;
          drafts[kind].toggle(id);
          update();
          return ui.focus($('pair-' + kind).querySelector('[data-id="' + id + '"]'));
        }
        if (act === 'savePair' && (status === 'manual' || status === 'editable')) {
          return ui.submit(op,change(),saved);
        }
        update();
      }
      if (!direct) display(false);
      return recognize(direct);
    }
    return { live:live, busy:function () { return busy || !!resume; }, reset:function (scope) {
      receipt = scope && receipts[scope];
      reset();
      return live();
    } };
  }
  W.bindPair = bind;
})();

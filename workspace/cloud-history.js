// 恢复入口不借普通编辑绕过只读。核对途中离开，保留仍在待确认的那次提交。
(function () {
  'use strict';
  var W = window.Workspace, C = W.catalog;
  function $(id) { return document.getElementById(id); }
  W.cloud.history = function (sync,refresh) {
    var area = $('cosHistory'), busy = false, disposed = false, draft, versions;
    function button(id,text) { return '<button type="button" class="ghost-btn" id="' + id + '">' + text + '</button>'; }
    function render(html) {
      if (disposed) return;
      area.innerHTML = html;
      if (area.scrollIntoView) area.scrollIntoView({block:'nearest'});
    }
    function bind(id,fn) {
      $(id).onclick = function () { run(fn); };
    }
    async function run(fn) {
      if (disposed || busy) return;
      busy = true;
      try { await fn(); }
      catch (e) { render(e === 'stale' ? W.cos.hint(e) : '暂时无法完成核对，仍为只读。请检查连接后重试。'); }
      finally { busy = false; }
    }
    function review() {
      render('第 ' + sync.highest() + ' 版已读回。请在另一台设备打开同一库，核对条目后取得复查码。' +
        button('cosAudit','在第二台设备复查') +
        '<label class="field-label" for="cosCode">另一台设备的复查码</label><input class="control" id="cosCode" autocomplete="off">' +
        button('cosUnlock','核对并解除只读'));
      bind('cosAudit',async function () {
        if (!window.confirm('请确认本机是第二台设备，已核对恢复版条目。现在重新读取目录并核对引用文件清单。')) return;
        render('正在复查目录与文件…');
        var value = await sync.audit();
        render('复查通过。请在恢复设备输入复查码 ' + value + '。');
      });
      bind('cosUnlock',async function () {
        var code = $('cosCode').value.trim();
        if (!code) return;
        render('核对中…');
        await sync.audit(code);
        if (disposed) return;
        await refresh();
        render('本页已完成复查。');
      });
    }
    async function settle(promise) {
      render('正在核对恢复结果…');
      var r = await promise;
      if (disposed) return;
      if (r.state === 'uncertain') {
        render('恢复结果待确认。' + (r.error === 'stale' ? W.cos.hint(r.error) : '') + button('cosCheck','重新核对') +
          (r.next.indexOf('retry') >= 0 ? button('cosCancel','取消') + button('cosRetry','按原编号重试') : ''));
        bind('cosCheck',function () { return settle(sync.check(draft)); });
        if (r.next.indexOf('retry') >= 0) {
          bind('cosRetry',function () { return settle(sync.retry(draft)); });
          bind('cosCancel',function () { return settle(Promise.resolve(sync.cancel(draft))); });
        }
        return;
      }
      draft = null;
      await refresh();
      if (disposed) return;
      if (r.state === 'cancelled') render('已停止重试，请刷新核对最新目录。');
      else if (r.state === 'saved') review();
      else if (r.error === 'stale') render(W.cos.hint(r.error));
      else render('恢复已停止。请刷新目录，重新核对最高版号和历史版本。');
    }
    function list() {
      render('请先暂停各设备写入并备份全部目录，包括损坏版。预览只核对文件路径和大小，确认恢复才逐段读回文件，可能产生下载费用。' +
        '<label class="field-label" for="cosVersions">选择最近的可用版本</label><select id="cosVersions" class="control">' +
        versions.map(function (v) { return '<option value="' + v + '">第 ' + v + ' 版</option>'; }).join('') +
        '</select>' + button('cosInspect','核验并预览'));
      bind('cosInspect',async function () {
        var version = Number($('cosVersions').value);
        render('核对目录与引用文件中…');
        var op = await sync.restore(version);
        if (disposed) return;
        if (!op.restore) {
          render('此版未通过核验，仍为只读。' + button('cosBack','重选版本'));
          bind('cosBack',list);
          return;
        }
        var d = op.base, current = sync.current(), diff = '与上次读取内容的差异未知。';
        if (current) {
          var count = current.items.filter(function (a) { return !C.same(C.byId(d.items,a.id),a); }).length;
          diff = '上次读取的条目中有 ' + count + ' 条会变更或缺失。';
        }
        render('第 ' + version + ' 版有 ' + d.items.length + ' 条、' + d.dims.length + ' 个维度、' + d.values.length +
          ' 个标签。' + diff + '损坏版差异未知，可能遗漏第 ' + (version+1) + ' 至 ' + op.restore +
          ' 版的改动。恢复将新建第 ' + (op.restore+1) + ' 版。' + button('cosCancel','取消') + button('cosCommit','确认恢复'));
        bind('cosCancel',function () { sync.cancel(op); render('已取消，未写入。'); });
        bind('cosCommit',function () {
          if (!window.confirm('已暂停写入并备份目录，确认按所选版本新建恢复目录吗？')) return;
          draft = op;
          return settle(sync.confirmRestore(op));
        });
      });
    }
    async function open() {
      if (draft) return settle(Promise.resolve(draft.result));
      var state = await sync.read();
      if (disposed) return;
      if (state.error === 'review') return review();
      if (state.error === 'stale') return render(W.cos.hint(state.error));
      if (state.error !== 'corrupt') return render('仅在确认目录损坏后可恢复。请刷新查看当前状态。');
      versions = (await sync.history()).filter(function (n) { return n < sync.highest(); });
      if (disposed) return;
      if (versions.length) list();
      else render('没有更早的目录，保持只读。');
    }
    return {open:function () { return run(open); },dispose:function () { disposed = true; }};
  };
})();

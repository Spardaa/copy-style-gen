// 提交期间锁定当前表单。每次暂停、取消、核对都会使上一次等待的回信失效。
(function () {
  'use strict';
  var W = window.Workspace, V = W.views, btn = V.btn;
  function $(id) { return document.getElementById(id); }
  W.createSubmission = function (sync, ui) {
    var body = $('sheetBody'), foot = $('sheetFoot'), submission, saveTicket = 0;
    var close = ui.close, note = ui.note, focus = ui.focus;
    function unlock() {
      saveTicket++;
      submission = null;
      body.removeAttribute('inert');
    }
    function showResult(result) {
      if (result.state === 'unregistered') {
        foot.innerHTML = '<span role="status">文件已上传，尚未入库</span>' + btn('later','稍后处理') + btn('resume','继续登记','cta');
      } else if (result.state === 'conflict') {
        var diff = result.differences;
        if (submission.op.change.type === 'remove') {
          foot.innerHTML = diff.remote.item ?
            '<p class="field-help" role="alert">这一条在另一台设备上改过。</p>' +
            '<div class="remove-diff" tabindex="0" role="region" aria-label="条目改动">' + V.diffText(diff) + '</div>' +
            btn('remote', '取消') + btn('redo', '仍然移除', 'cta') :
            '<p role="status">这一条已在另一台设备上移除。</p>' + btn('remote', '关闭');
        } else foot.innerHTML = V.diffText(diff) + btn('remote', '用最新版') + btn('redo', '按新版重做', 'cta');
      } else if (result.state === 'uncertain') {
        foot.innerHTML = '<span role="status">' + (submission.op.cancelRequested ? '取消待确认' : '待确认') +
          '</span>' + btn('check', '重新核对') + btn('later', '先离开') +
          (result.next.indexOf('cancel') >= 0 ? btn('cancelOp','取消') : '') +
          (result.next.indexOf('retry') >= 0 ? btn('retry', '按原编号重试', 'cta') : '');
      } else {
        foot.innerHTML = '<span role="status">' + (result.error === 'stale' && sync.cloud ? W.cos.hint('stale') :
          result.state === 'readonly' ? '只读，请刷新' :
          result.state === 'paused' && submission.op.clashes >= 2 ? '连续两次有其他操作先保存，已暂停，请重试。' :
          result.state === 'paused' ? '已暂停' : '保存失败') + '</span>' + btn('remote', '取消') +
          (result.next.indexOf('retry') >= 0 ? btn('retry', '重试', 'cta') : '');
      }
      if (sync.cloud && ['offline','denied','bucket','corrupt','upgrade','mismatch','missing','review','mergeRejected'].indexOf(result.error) >= 0) {
        var prefix = submission.op.plan && result.error === 'denied' && result.state === 'paused' ? '上传或合并被拒。' : '';
        foot.insertAdjacentHTML('afterbegin','<span class="field-help">' + prefix + W.cos.hint(result.error) + '</span>');
      }
      focus(foot.querySelector('button'));
    }
    function progress(r) {
      if (!submission || submission.op.operationId !== r.operationId || !submission.op.plan) return;
      if (r.state === 'uploading') {
        if (!foot.querySelector('#byteProgress')) {
          foot.innerHTML = '<span role="status" id="byteProgress"></span>' + btn('pause','暂停') + btn('cancelOp','取消');
        }
        $('byteProgress').textContent = '上传中 ' + Math.floor(100 * r.sentBytes / r.totalBytes) + '%';
      } else if (r.state === 'registering') {
        foot.innerHTML = '<span role="status">登记中…</span>' + btn('cancelOp','取消');
      }
    }
    async function settle(promise) {
      var current = submission, ticket = ++saveTicket;
      body.setAttribute('inert', '');
      if (current.op.result.state === 'uploading') progress(current.op.result);
      else foot.innerHTML = '<span role="status">登记中…</span>' + btn('cancelOp', '取消');
      focus(foot.querySelector('button'));
      var result = await promise;
      if (ticket !== saveTicket || current !== submission || result !== current.op.result) return;
      if (result.state === 'cancelled') {
        close();
        note('已取消');
      } else if (result.state === 'saved') {
        unlock();
        ui.refresh(true,current.done);
        if (current.op.registered) return ui.detail(current.op.registered);
        var change = current.op.change;
        if (change.type === 'remove') note(sync.cloud ? '已从积累库移除' : '已从本页暂存移除');
        else if (change.create && change.type === 'dim') note('已添加维度，点「添加值」继续');
        else if (change.create && change.type === 'tag') note('已添加值，可用于录入和筛选');
        else note(sync.cloud ? '已存入云端' : '本页暂存');
      } else showResult(result);
    }
    function submit(op, change, done) {
      if (!ui.ready() || submission) return note('请等待读取完成或刷新后重试');
      submission = { op: op, done: done || close };
      settle(sync.save(op, change));
    }
    function saveAction(act) {
      var op = submission.op, state = op.result.state;
      if (op.aborting) return;
      if (state === 'conflict' && ['remote','close','redo'].indexOf(act) >= 0) ui.refresh(false);
      if (act === 'close') {
        if (state === 'uncertain' || state === 'unregistered') return ui.leave(submission);
        if (op.plan && (state === 'uploading' || state === 'paused')) return settle(Promise.resolve(sync.cancel(op)));
        if (state !== 'registering') return close();
        act = 'cancelOp';
      }
      if (act === 'later' && (state === 'uncertain' || state === 'unregistered')) return ui.leave(submission);
      if (act === 'resume' && state === 'unregistered') return settle(sync.retry(op));
      if (act === 'pause' && state === 'uploading') return settle(Promise.resolve(sync.pause(op)));
      if ((act === 'cancelOp' || act === 'remote') && (state === 'uploading' || state === 'paused') && op.plan) {
        return settle(Promise.resolve(sync.cancel(op)));
      }
      if (act === 'cancelOp' && (state === 'registering' || (state === 'uncertain' && op.retryable))) return settle(Promise.resolve(sync.cancel(op)));
      if (act === 'remote' && state !== 'uncertain' && state !== 'registering') return close();
      if (op.result.next.indexOf(act) < 0) return;
      if (act === 'retry') settle(sync.retry(op));
      if (act === 'check') settle(sync.check(op));
      if (act === 'redo') { unlock(); ui.redo(); }
    }

    function resume(task) {
      submission = { op: task.op, done: task.done };
      body.setAttribute('inert', '');
      if (task.op.result.state === 'unregistered') return saveAction('resume');
      showResult(task.op.result);
    }
    return { submit: submit, action: saveAction, progress: progress, unlock: unlock, resume: resume,
      busy: function () { return !!submission; },
      pause: function () { if (submission && submission.op.result.state === 'uploading') saveAction('pause'); } };
  };
})();

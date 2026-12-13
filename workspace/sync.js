// 存储只负责按版号列、读、新建。把请求和回信分开，测试可分别延迟或中断。
(function () {
  'use strict';
  var W = window.Workspace, C = W.catalog;
  function filename(version) {
    return ('000000000000' + (999999999999 - version)).slice(-12) + '.json';
  }
  function memory(seed, intercept) {
    var files = Object.create(null), versions = [];
    function put(version, data) {
      var key = filename(version);
      if (key in files) throw 409;
      files[key] = C.copy(data);
      if (!versions.length || version > versions[0]) versions.unshift(version);
      else {
        versions.push(version);
        versions.sort(function (a, b) { return b - a; });
      }
    }
    (seed || [C.initial()]).forEach(function (data) { put(data.version, data); });
    function request(method, version, run) {
      return Promise.resolve().then(function () {
        return intercept ? intercept(method, version, run) : run();
      });
    }
    return {
      files: W.files && W.files.memory(request),
      list: function (offset, limit) {
        return request('list', offset, function () { return versions.slice(offset, offset + limit); });
      },
      get: function (v) {
        return request('get', v, function () {
          if (!(filename(v) in files)) throw 'missing';
          return C.copy(files[filename(v)]);
        });
      },
      create: function (v, data) {
        return request('create', v, function () { put(v, data); });
      }
    };
  }

  var actions = {
    reading: ['cancel'], ready: ['refresh'], tagging: ['cancel'], editable: ['save','cancel'],
    uploading: ['pause','cancel'], registering: ['cancel'], saved: [], paused: ['retry','cancel'],
    uncertain: ['check'], conflict: ['useRemote','redo'], unregistered: ['resume','later'],
    cancelled: [], failed: ['retry','cancel'], readonly: ['refresh'], disconnected: ['refresh']
  };
  function client(store, notify, interval) {
    var data = null, highest = -1, readonly = false, readNumber = 0, reading, review, reviewed, author, evidence;
    function category(error,fallback) {
      return store.cloud && ['offline','denied','bucket','empty','sdk','disconnected','storage','badConfig','config','stale','missing'].indexOf(error) >= 0 ? error : fallback;
    }
    function begin(base, itemIds, files, reading, existingId) {
      files = files || [];
      var op = { base: base, attempt: 0, clashes: 0, operationId: existingId || W.uid(),
        itemIds: itemIds || [], fileIds: files.map(function () { return W.uid(); }),
        totalBytes: files.reduce(function (n, f) { return n + f.size; }, 0), sentBytes: 0 };
      if (reading) op.read = true;
      else if (!op.operationId || op.fileIds.concat(op.itemIds).indexOf(null) >= 0) state(op, 'readonly', 'random');
      else state(op, 'editable');
      return op;
    }
    function state(op, name, error, diff) {
      // 核对重读可能修正了同版中此前不相符的原件信息，不能回退更高版本。
      if (name === 'saved' && op.registered && op.base.version === highest) data = op.base;
      var next = actions[name].slice();
      if (name === 'uncertain' && op.retryable) {
        next.push('retry');
        if (store.cloud) next.push('cancel');
      }
      if (name === 'readonly' && error === 'corrupt') next.push('restore');
      if (name === 'saved' && op.restore) next = ['review'];
      if (op.read && name === 'failed') next = ['refresh'];
      if (name === 'failed' && op.tagging) next = ['retry','manual','cancel'];
      op.result = { operationId: op.operationId, state: name, sentBytes: op.sentBytes,
        totalBytes: op.totalBytes, itemIds: op.itemIds.slice(), fileIds: op.fileIds.slice(),
        version: op.target ? op.target.version : (op.base ? op.base.version : null),
        next: next, error: error || null, differences: diff || null };
      if (op.plan) store.files.active(op.operationId, ['uploading','registering','uncertain','paused','conflict'].indexOf(name) >= 0);
      if (notify) notify(op.result);
      return op.result;
    }
    function accept(d) {
      if (!data || data.version < d.version) data = d;
      highest = Math.max(highest, d.version);
    }
    async function head(allowKnown, op, ticket) {
      var list = await store.list(0, 1);
      if (op && ticket !== op.attempt) throw 'stale';
      if (list.length && list[0] >= highest) return list[0];
      if (op && highest >= 0) {
        // 写前等列表追上。409 后重做仍用本轮的剩余时间，手动重试才重新计时。
        var delays = [200,400,700,900], wait = op.listWait;
        if (!wait || wait.ticket !== ticket) wait = op.listWait = { ticket:ticket, index:0, end:Date.now()+2200 };
        while (ticket === op.attempt && wait.index < delays.length) {
          var ms = Math.min(delays[wait.index++], wait.end - Date.now());
          if (ms <= 0) break;
          await new Promise(function (done) { setTimeout(done,ms); });
          if (ticket !== op.attempt) throw 'stale';
          list = await store.list(0, 1);
          if (ticket !== op.attempt) throw 'stale';
          if (list.length && list[0] >= highest) return list[0];
        }
        throw 'stale';
      }
      list = await store.list(0, 1);
      if (!list.length && store.empty && store.empty() && highest < 0) throw 'empty';
      if (list.length && list[0] >= highest) return list[0];
      // 只借用版号，下面仍须从存储读回并校验。恢复和复查必须由列表确认最高版。
      if (allowKnown && highest >= 0) return highest;
      throw 'stale';
    }
    async function latest(readTicket, op, ticket) {
      var v = await head(!op,op,ticket), d;
      for (var attempt = 0; ; attempt++) {
        d = await store.get(v);
        if (readTicket && readTicket !== readNumber) throw 'stale';
        if (v >= highest && store.cloud && !C.valid(d,v) && !(d && d.format > 1)) {
          // 同一路径绕过缓存复查，拒读或超时不能提供恢复入口。
          d = await store.get(v);
          if (readTicket && readTicket !== readNumber) throw 'stale';
        }
        if (v >= highest) break;
        // 旧读取在另一笔保存之后才返回，改查新版本，不能用旧回信覆盖它。
        if (attempt) throw 'stale';
        v = op ? await head(false,op,ticket) : highest;
      }
      if (!C.valid(d, v)) {
        highest = v;
        readonly = d && d.format > 1 ? 'upgrade' : 'corrupt';
        throw readonly;
      }
      if (store.cloud && data && data.version === v && !C.same(data,d)) {
        readonly = 'mismatch';
        throw readonly;
      }
      accept(d);
      if (store.cloud && d.restoredFrom != null && reviewed !== d.operation) {
        review = d;
        readonly = 'review';
      }
      return d;
    }
    async function read() {
      var ticket = ++readNumber;
      var op = reading = begin(data, [], [], true);
      state(op, 'reading');
      try {
        op.base = await latest(ticket);
        if (ticket !== readNumber) return op.result.state === 'cancelled' ? op.result : state(op, 'cancelled');
        if (review && op.base.version > review.version) review = null;
        if (review) return state(op, 'readonly', 'review');
        if (readonly && op.base.version === highest) readonly = false;
        return state(op, op.operationId ? 'ready' : 'readonly', op.operationId ? null : 'random');
      } catch (e) {
        if (ticket !== readNumber) return op.result.state === 'cancelled' ? op.result : state(op, 'cancelled');
        if (store.cloud && ['corrupt','upgrade','mismatch'].indexOf(e) < 0) {
          return state(op,'failed',category(e,'unknown'));
        }
        if (readonly) return state(op, 'readonly', readonly);
        return state(op, e === 'offline' ? 'disconnected' : 'failed', e === 'denied' ? 'denied' : 'read');
      }
    }
    async function history() {
      if (store.history) return store.history(highest);
      var page, all = [];
      do {
        page = await store.list(all.length, 1000);
        all = all.concat(page);
      } while (page.length === 1000);
      return all;
    }
    function uncertain(op, retryable, reason) {
      op.retryable = !!retryable;
      return state(op, 'uncertain', category(reason || op.writeError,'verify'));
    }
    function cancelled(op) { return state(op, op.completeFile || op.hasSource ? 'unregistered' : 'cancelled'); }
    function cancel(op) {
      if (op.aborting) return op.aborting;
      if (op.fileCheck && op.result.state === 'registering') {
        op.cancelRequested = true;
        op.attempt++;
        return uncertain(op);
      }
      if (op.plan && ['uploading','paused','conflict'].indexOf(op.result.state) >= 0) {
        op.aborting = transfers.cancel(op).then(function (r) { op.aborting = null; return r; });
        return op.aborting;
      }
      if (op.read && op === reading && op.result.state === 'reading') readNumber++;
      if (op.result.state === 'uncertain' || (op.result.state === 'registering' && op.target)) {
        op.cancelRequested = true;
        op.attempt++;
        if (op.retryable && highest < op.target.version) return cancelled(op);
        return uncertain(op);
      }
      if (op.result.next.indexOf('cancel') < 0) return op.result;
      op.attempt++;
      return cancelled(op);
    }
    function progress(op, phase, bytes) {
      if (op.result.state !== 'editable' && op.result.state !== 'uploading' && op.result.state !== 'tagging') return op.result;
      if (['tagging','editable','uploading','uploaded','paused','failed'].indexOf(phase) < 0) return op.result;
      if (phase === 'uploaded' && (op.result.state !== 'uploading' || op.sentBytes !== op.totalBytes)) return op.result;
      if (phase === 'uploading') op.sentBytes = Math.min(op.totalBytes, Math.max(op.sentBytes, bytes || 0));
      if (phase === 'uploaded') { op.completeFile = true; phase = 'editable'; }
      if (phase === 'paused') op.attempt++;
      op.tagging = phase === 'tagging' || (op.tagging && phase === 'failed');
      return state(op, phase, phase === 'failed' ? 'tag' : null);
    }
    // 写成功、409、超时和丢回信一律读本次具体文件。只接受完整一致的快照。
    async function verify(op, ticket, checking) {
      var target = op.target, found;
      try {
        found = await store.get(target.version);
      } catch (error) {
        if (ticket !== op.attempt) return op.result;
        // 只有存储明确返回 missing 才算缺失。权限、网络、仍在合并等均不能据此取消或重发。
        if (error !== 'missing' || !checking) return uncertain(op,false,error === 'missing' ? op.writeError : error);
        try {
          var newest, top;
          if (store.cloud && op.restore) {
            top = await head();
            if (top >= target.version) found = await store.get(target.version);
            else {
              if (top !== op.restore || await store.get(op.restore) !== null ||
                  !C.same(await store.get(op.base.version),op.base)) return uncertain(op);
              if (await store.files.verify(op.base) !== op.evidence) return uncertain(op);
              newest = op.base;
            }
          } else {
            newest = await latest();
            // 两次读取之间有人占号。先精读原目标，下面统一认领或进入 prepare 比较冲突。
            if (newest.version >= target.version) {
              found = newest.version === target.version ? newest : await store.get(target.version);
            }
          }
          if (ticket !== op.attempt) return op.result;
          if (found === undefined) {
            if (op.plan && newest.operations[op.operationId]) return transfers.recognized(op,newest);
            if (newest.operations[op.operationId]) return uncertain(op);
            await new Promise(function (done) { setTimeout(done, interval == null ? 600 : interval); });
            if (ticket !== op.attempt) return op.result;
            try { found = await store.get(target.version); }
            catch (second) {
              if (ticket !== op.attempt) return op.result;
              if (second !== 'missing' || highest >= target.version) return uncertain(op,false,second);
              return op.cancelRequested ? cancelled(op) : uncertain(op, true);
            }
          }
        } catch (e) { return ticket === op.attempt ? uncertain(op,false,e) : op.result; }
      }
      if (ticket !== op.attempt) return op.result;
      if (!C.valid(found, target.version)) return uncertain(op);
      if (found.operation === op.operationId) {
        // 同一原件被另一端从盘点找回且抢先建版时，以读回的登记为准。
        if (op.plan && op.occupied && !store.cloud) {
          accept(found);
          return transfers.recognized(op,found);
        }
        if (!C.same(found, target)) return uncertain(op);
        accept(found);
        if (op.restore) {
          readonly = 'review';
          review = found;
          author = found.operation;
          evidence = op.evidence;
        }
        return state(op, 'saved');
      }
      accept(found);
      if (found.operations[op.operationId]) return op.plan ? transfers.recognized(op,found) : uncertain(op);
      if (op.restore) return state(op, 'conflict', null, { before: op.base, remote: found });
      if (op.cancelRequested) return cancelled(op);
      op.clashes++;
      return prepare(op, ticket);
    }
    async function write(op, ticket) {
      var target = op.target;
      op.occupied = false;
      op.writeError = null;
      try { await store.create(target.version, target); }
      catch (e) { if (ticket === op.attempt) { op.occupied = e === 409; op.writeError = category(e,null); } }
      if (ticket !== op.attempt) return op.result;
      return verify(op, ticket, false);
    }
    function stamp(op, d, parent) {
      if (!op.restore) delete d.restoredFrom;
      d.parent = parent;
      d.version = parent + 1;
      d.operation = op.operationId;
      d.operations[op.operationId] = d.version;
      op.target = d;
    }
    async function prepare(op, ticket) {
      var d;
      try { d = await latest(null,op,ticket); }
      catch (e) {
        if (ticket !== op.attempt) return op.result;
        // 此时还未写入，或原目标已精读确认属于另一笔。重试必须重新查新、比较差异。
        if (e === 'stale' && !readonly) {
          op.target = null;
          return state(op,'paused','stale');
        }
        if (op.target) return uncertain(op);
        if (readonly) return state(op, 'readonly', readonly);
        return state(op, op.completeFile ? 'unregistered' : 'failed', category(e,'read'));
      }
      if (ticket !== op.attempt) return op.result;
      if (d.operations[op.operationId]) return op.plan ? transfers.recognized(op,d) : uncertain(op);
      op.target = null;
      if (readonly) return state(op, 'readonly', readonly);
      if (!op.base || !C.valid(op.base, op.base.version)) return state(op, 'failed', 'read');
      var diff = C.differences(op.base, d, op.change);
      if (diff) {
        // 用户确认重做时，只能以本次展示的版本为起点，后续改动仍要重新比较。
        op.conflictBase = d;
        return state(op, 'conflict', null, diff);
      }
      if (op.clashes >= 2) return state(op, 'paused');
      try { stamp(op, C.apply(d, op.change), d.version); }
      catch (error) { return state(op, 'failed', error === 'duplicate' ? 'duplicate' : 'invalid'); }
      return write(op, ticket);
    }
    function save(op, change) {
      if (op.result.state === 'editable' && op.plan && !op.completeFile) {
        if (readonly) return Promise.resolve(state(op,'readonly',readonly));
        op.change = C.copy(change);
        op.change.item.files = {};
        return transfers.upload(op);
      }
      if (change.create && change.item && C.media(change.item.kind) && !op.plan && op.result.state === 'editable') {
        return Promise.resolve(state(op,'failed','invalid'));
      }
      if (op.result.state !== 'editable' || (op.fileIds.length && !op.completeFile)) return Promise.resolve(op.result);
      op.change = C.copy(change);
      state(op, 'registering');
      return prepare(op, ++op.attempt);
    }
    async function check(op) {
      if (op.result.state !== 'uncertain') return op.result;
      // 上传或登记前的核对尚未选定目录版号，仍能按原件和操作编号查最新目录。
      if (op.plan && (op.fileCheck || !op.target)) return transfers.check(op);
      if (!op.target) return op.result;
      op.retryable = false;
      var ticket = ++op.attempt;
      state(op, 'registering');
      return verify(op, ticket, true);
    }
    async function retry(op) {
      if (op.result.state === 'uncertain') {
        if (!op.retryable || !op.target || op.cancelRequested) return op.result;
        if (highest >= op.target.version) return check(op);
        op.retryable = false;
        state(op, 'registering');
        return write(op, ++op.attempt);
      }
      if (['failed','paused','unregistered'].indexOf(op.result.state) < 0) return op.result;
      if (!op.change) return state(op, 'editable');
      if (op.plan) {
        op.cancelRequested = false;
        op.clashes = 0;
        op.target = null;
        return transfers.upload(op);
      }
      op.clashes = 0;
      state(op, 'registering');
      return prepare(op, ++op.attempt);
    }
    // 单独的只读恢复路径，预览时不写。
    async function restore(version) {
      var op = begin(data);
      if (!op.operationId) return op;
      if (readonly !== 'corrupt' || version >= highest) {
        state(op, 'readonly', readonly || 'invalid');
        return op;
      }
      try {
        var good = await store.get(version);
        if (!C.valid(good, version)) throw 'invalid';
        if (store.files && store.files.verify) await store.files.verify(good);
        else if (good.items.some(function (item) {
          return item.files && Object.keys(item.files).some(function (k) { return !store.files || !store.files.blob(item.files[k]); });
        })) throw 'invalid';
        op.base = good;
        op.restore = highest;
        op.itemIds = good.items.map(function (a) { return a.id; });
        state(op, 'editable');
      } catch (e) { state(op, 'readonly', 'invalid'); }
      return op;
    }
    async function confirmRestore(op) {
      if (!op.restore || op.result.state !== 'editable') return op.result;
      var ticket = ++op.attempt;
      state(op, 'registering');
      try {
        var v = await head();
        if (ticket !== op.attempt) return op.result;
        if (v !== op.restore || readonly !== 'corrupt') return state(op, 'conflict', null, { before: op.restore, remote: v });
        if (store.cloud) {
          if (!C.same(await store.get(op.base.version),op.base)) throw 'verify';
          op.evidence = await store.files.verify(op.base,true);
          var now = await head();
          if (ticket !== op.attempt) return op.result;
          if (now !== v) return state(op,'conflict',null,{before:v,remote:now});
        }
        var d = C.copy(op.base);
        d.restoredFrom = d.version;
        stamp(op, d, v);
        return write(op, ticket);
      } catch (e) { return ticket === op.attempt ? state(op, 'readonly', e === 'stale' ? e : 'read') : op.result; }
    }
    async function reviewRestore(other) {
      if (store.cloud || !review || other === api) return false;
      var check = await other.read();
      if (check.state !== 'ready' || !C.same(review, other.current())) return false;
      review = null;
      readonly = false;
      return true;
    }
    // 复查码只在独立重读并核实所有引用后显示。写恢复版的会话不能给自己出码。
    async function audit(code) {
      var expected = review;
      if (!store.cloud || !expected || (!code && expected.operation === author)) throw 'review';
      var found = await latest();
      if (!C.same(expected,found)) throw 'review';
      var currentEvidence = await store.files.verify(found);
      if (author === found.operation && currentEvidence !== evidence) throw 'review';
      if (await head() !== expected.version || !C.same(expected,review)) throw 'review';
      var value = window.COS.util.md5(JSON.stringify(found) + currentEvidence).slice(0,10);
      if (!code) return value;
      if (code !== value) throw 'review';
      reviewed = found.operation;
      readonly = false;
      review = null;
      return true;
    }
    var api = { cloud:!!store.cloud, audit:audit, highest:function () { return highest; },
      locked:function () { return readonly; }, current: function () { return data; }, read: read, cancelRead: function () {
      return reading && cancel(reading);
    }, begin: begin, save: save, check: check, reviewRestore: reviewRestore,
      retry: retry, cancel: cancel, progress: progress, history: history, restore: restore, confirmRestore: confirmRestore };
    var transfers = store.files && W.files.client(store.files,api,state,prepare,latest,interval);
    return api;
  }
  W.sync = { client: client, memory: memory, filename: filename };
})();
